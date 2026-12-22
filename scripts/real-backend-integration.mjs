/**
 * Opt-in integration with the real JsonlSessionPersistence shipped in the
 * installed DSH. Requires ELECTRON_RUN_AS_NODE=1 and DSH_INSTALL_DIR; launch it
 * through scripts/run-real-backend.mjs. All artifacts are disposable.
 */

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { access, mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { ArchivedSessionCleaner } from '../src/cleaner.js'
import { resolveRoot, statePathsForRoot } from '../src/path-safety.js'

const require = createRequire(import.meta.url)
const project = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const workspace = resolve(project, '..')
const installDir = process.env.DSH_INSTALL_DIR
if (!installDir) throw new Error('DSH_INSTALL_DIR is required')

function packageEntry(name) {
  const packageDir = dirname(require.resolve(`${name}/package.json`, { paths: [installDir] }))
  return pathToFileURL(join(packageDir, 'lib', 'index.js')).href
}

const { Context } = await import(packageEntry('@deepseek-ai/cordis'))
const { JsonlSessionPersistence } = await import(packageEntry('@deepseek-ai/dsh-session-persistence-jsonl'))

const cacheRoot = join(workspace, 'DataCache')
await mkdir(cacheRoot, { recursive: true })
// Own a unique parent for this run so cleanup can never touch another clone or test.
const base = await mkdtemp(join(cacheRoot, 'archived-session-cleaner-real-'))

async function exists(path) {
  try { await access(path); return true } catch { return false }
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

const tick = () => new Promise(resolveTurn => setImmediate(resolveTurn))

async function runCompression(compression) {
  const root = await mkdtemp(join(base, `real-${compression}-`))
  const ctx = new Context()
  const persistence = new JsonlSessionPersistence(ctx, { root, compression })
  const ids = {
    target: `session-11111111-1111-4111-8111-${compression === 'zstd' ? '111111111111' : '333333333333'}`,
    neighbor: `session-22222222-2222-4222-8222-${compression === 'zstd' ? '222222222222' : '444444444444'}`,
  }
  try {
    const handles = []
    for (const id of Object.values(ids)) {
      const handle = await persistence.create({ version: 4, id, createdAt: Date.now(), cwd: workspace, isSeeded: false })
      await handle.flush()
      await handle.close()
      handles.push(handle)
    }
    const targetSnapshot = await persistence.stat(ids.target)
    const neighborSnapshot = await persistence.stat(ids.neighbor)
    assert.equal(targetSnapshot.location.kind, 'jsonl')
    assert.equal(neighborSnapshot.location.kind, 'jsonl')
    assert.equal(basename(targetSnapshot.location.path), compression === 'zstd' ? 'session.v4.jsonl.zstd' : 'session.v4.jsonl')
    const targetDir = dirname(targetSnapshot.location.path)
    const neighborDir = dirname(neighborSnapshot.location.path)
    const neighborBefore = sha256(await readFile(neighborSnapshot.location.path))

    const events = []
    const makeWorkspace = () => ({
      id: 'ws-real',
      title: 'fixture',
      sessionIds: [ids.target, ids.neighbor],
      async detachSession(id) {
        await tick()
        events.push(`detach:${id}`)
        this.sessionIds = this.sessionIds.filter(value => value !== id)
      },
    })
    const workspaceEntity = makeWorkspace()
    const registry = {
      workspaces: [workspaceEntity],
      archivedSessionIds: [ids.target],
      pinnedSessionIds: [],
      list() { return this.workspaces },
      async unarchiveSession(id) {
        await tick()
        events.push(`unarchive:${id}`)
        this.archivedSessionIds = this.archivedSessionIds.filter(value => value !== id)
      },
      async unpinSession(id) { this.pinnedSessionIds = this.pinnedSessionIds.filter(value => value !== id) },
    }
    const cleaner = new ArchivedSessionCleaner({
      persistence,
      registry,
      activity: async () => [],
      residents: { isResident: () => false, canEvict: () => true, evict: async () => {} },
    })
    const canonicalRoot = await resolveRoot(persistence)
    assert.deepEqual(statePathsForRoot(canonicalRoot).root, canonicalRoot)
    const preview = await cleaner.preview(ids.target)
    assert.equal(preview.sessionId, ids.target)
    assert.equal(typeof preview.createdAt, 'number')
    const result = await cleaner.delete(ids.target)
    assert.deepEqual(result, { sessionId: ids.target, resumed: false })

    assert.equal(await exists(targetDir), false, 'real session directory was not removed')
    assert.equal(await persistence.stat(ids.target), undefined, 'real persistence still finds the target')
    const neighborAfter = await persistence.stat(ids.neighbor)
    assert.ok(neighborAfter, 'real neighbor disappeared')
    assert.equal(sha256(await readFile(neighborAfter.location.path)), neighborBefore, 'real neighbor bytes changed')
    assert.equal((await readdir(dirname(neighborDir))).length, 1, 'unexpected project directory membership')
    assert.deepEqual(registry.archivedSessionIds, [])
    assert.deepEqual(registry.pinnedSessionIds, [])
    assert.deepEqual(workspaceEntity.sessionIds, [ids.neighbor])
    assert.deepEqual(events, [`detach:${ids.target}`, `unarchive:${ids.target}`])
    const state = statePathsForRoot(canonicalRoot)
    assert.deepEqual(await readdir(state.journalsDir), [])
    assert.deepEqual(await readdir(state.trashDir), [])
    const listed = await persistence.list()
    assert.deepEqual(listed.map(snapshot => snapshot.header.id), [ids.neighbor])
    console.log(JSON.stringify({
      compression,
      result: 'PASS',
      location: relative(canonicalRoot, targetSnapshot.location.path).replaceAll('\\', '/'),
      neighborBytesUnchanged: true,
      targetStatRemoved: true,
      journalEntries: 0,
      quarantineEntries: 0,
    }))
  } finally {
    try { await ctx.stop?.() } catch {}
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

try {
  await runCompression('zstd')
  await runCompression('none')
  console.log('real JSONL backend integration: PASS (2/2 storage encodings)')
} finally {
  await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {})
}
