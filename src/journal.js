/** Owner-only atomic journal files for resumable session deletion. */

import { chmod, lstat, mkdir, open, readdir, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { MAX_JOURNAL_BYTES } from './constants.js'
import { validateJournalRecord } from './path-safety.js'

/** Durable intent records live outside the JSONL root, one small file per confirmed deletion. */
export class JournalStore {
  /**
   * @param {{ root: string, stateDir: string, journalsDir: string, trashDir: string }} paths canonical root state.
   */
  constructor(paths) {
    this.paths = paths
  }

  async ensureDirectories() {
    for (const dir of [this.paths.stateDir, this.paths.journalsDir, this.paths.trashDir]) {
      await mkdir(dir, { recursive: true, mode: 0o700 })
      try {
        await chmod(dir, 0o700)
      } catch {
        // Mode bits are best-effort on filesystems that do not implement POSIX modes.
      }
    }
  }

  fileName(opId) {
    return join(this.paths.journalsDir, `${opId}.json`)
  }

  /**
   * Persist and fsync intent before the caller renames the log directory.
   * @param {{ version: 1, opId: string, sessionId: string, root: string, projectDirName: string, sessionDirName: string, createdAt: number }} record journal record.
   */
  async write(record) {
    await this.ensureDirectories()
    const finalPath = this.fileName(record.opId)
    const tempPath = `${finalPath}.tmp-${process.pid}`
    const handle = await open(tempPath, 'wx', 0o600)
    try {
      await handle.writeFile(JSON.stringify(record) + '\n', 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    try {
      await rename(tempPath, finalPath)
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => {})
      throw error
    }
    try {
      const dir = await open(this.paths.journalsDir, 'r')
      try {
        await dir.sync()
      } finally {
        await dir.close()
      }
    } catch {
      // Directory fsync is unavailable on some Windows filesystems; the file itself was already synced.
    }
  }

  async remove(opId) {
    await rm(this.fileName(opId), { force: true })
  }

  /**
   * Read and validate records without modifying invalid files. Invalid names are
   * reported to the caller so recovery can warn without following untrusted data.
   * @returns {Promise<{ records: any[], invalid: string[] }>}
   */
  async list() {
    let names
    try {
      names = await readdir(this.paths.journalsDir)
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        return { records: [], invalid: [] }
      }
      throw error
    }
    const records = []
    const invalid = []
    for (const name of names.sort()) {
      const filePath = join(this.paths.journalsDir, name)
      try {
        const info = await lstat(filePath)
        if (!name.endsWith('.json') || !info.isFile() || info.size > MAX_JOURNAL_BYTES) {
          invalid.push(name)
          continue
        }
        const parsed = JSON.parse(await readFile(filePath, 'utf8'))
        const record = validateJournalRecord(parsed, this.paths.root)
        if (record === null || `${record.opId}.json` !== name) {
          invalid.push(name)
          continue
        }
        records.push(record)
      } catch {
        invalid.push(name)
      }
    }
    return { records, invalid }
  }
}
