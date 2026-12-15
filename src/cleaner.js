/** Serialized, resumable deletion of archived JSONL sessions and their workspace metadata. */

import { randomUUID } from 'node:crypto'
import { lstat, mkdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { CleanupError, isCleanupError } from './errors.js'
import { JournalStore } from './journal.js'
import {
  encodeSegment, inspectTarget, quarantineParentFor, quarantinePayloadFor, resolveRoot,
  samePath, statePathsForRoot, validateSessionId,
} from './path-safety.js'

/** @param {string} target path to probe. */
async function pathExists(target) {
  try {
    await lstat(target)
    return true
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return false
    throw error
  }
}

/**
 * Coordinates the only destructive operation in this plugin. All persistent
 * mutations run through the existing workspace entity and registry APIs; the
 * session log itself is first moved to a same-volume quarantine directory.
 */
export class ArchivedSessionCleaner {
  /**
   * @param {{
   *   persistence: any,
   *   registry: any,
   *   activity: (sessionId: string) => Promise<readonly any[]>,
   *   residents?: { isResident?: (sessionId: string) => boolean, canEvict?: (sessionId: string) => boolean, evict: (sessionId: string) => Promise<void> },
   *   notifyRemoved?: (sessionId: string) => void,
   *   logger?: { warn?: (...args: unknown[]) => void, info?: (...args: unknown[]) => void },
   *   now?: () => number,
   * }} dependencies live host services and policy callbacks.
   */
  constructor(dependencies) {
    this.persistence = dependencies.persistence
    this.registry = dependencies.registry
    this.activity = dependencies.activity
    this.residents = dependencies.residents ?? { evict: async () => {}, isResident: () => false, canEvict: () => true }
    this.notifyRemoved = dependencies.notifyRemoved
    this.logger = dependencies.logger
    this.now = dependencies.now ?? Date.now
    this.queue = Promise.resolve()
    this.disposed = false
  }

  /** @template T @param {() => Promise<T>} task @returns {Promise<T>} queued work. */
  enqueue(task) {
    if (this.disposed) return Promise.reject(new CleanupError('cleanup-failed', 'The plugin is unloading', { retryable: true }))
    const result = this.queue.then(task)
    this.queue = result.then(() => {}, () => {})
    return result
  }

  dispose() {
    this.disposed = true
  }

  /** @param {string} canonicalRoot */
  journalFor(canonicalRoot) {
    return new JournalStore(statePathsForRoot(canonicalRoot))
  }

  /**
   * Read-only eligibility and display metadata for the confirmation dialog.
   * @param {string} rawSessionId untrusted session id.
   * @param {{ signal?: AbortSignal }} [options] request cancellation.
   */
  async preview(rawSessionId, options = {}) {
    const sessionId = validateSessionId(rawSessionId)
    options.signal?.throwIfAborted()
    const root = await resolveRoot(this.persistence)
    const journal = this.journalFor(root)
    const listed = await journal.list()
    const pending = listed.records.find(record => record.sessionId === sessionId)
    if (pending !== undefined) {
      const pendingMeta = await this.previewPending(pending, statePathsForRoot(root))
      return { sessionId, ...pendingMeta, resumable: true }
    }
    const snapshot = await this.persistence.stat(sessionId, { signal: options.signal })
    options.signal?.throwIfAborted()
    if (snapshot === undefined) throw new CleanupError('not-found')
    await this.assertEligible(sessionId, snapshot, root)
    if (this.residents.isResident?.(sessionId) && !this.residents.canEvict?.(sessionId)) {
      throw new CleanupError('session-live', 'The idle resident session has no unambiguous pinned lifecycle to release')
    }
    return {
      sessionId,
      createdAt: typeof snapshot.header?.createdAt === 'number' ? snapshot.header.createdAt : null,
      sizeBytes: typeof snapshot.sizeBytes === 'number' ? snapshot.sizeBytes : null,
      resumable: false,
    }
  }

  /**
   * Revalidate and permanently delete one archived session. Confirmed operations
   * ignore later transport cancellation so a disconnect cannot strand a half-open journal.
   * @param {string} rawSessionId session id from the confirmation dialog.
   * @param {{ signal?: AbortSignal }} [options] cancellation before the commit point.
   */
  async delete(rawSessionId, options = {}) {
    const sessionId = validateSessionId(rawSessionId)
    return await this.enqueue(async () => {
      const root = await resolveRoot(this.persistence)
      const paths = statePathsForRoot(root)
      const journal = new JournalStore(paths)
      const listed = await journal.list()
      if (listed.invalid.length > 0) this.warn('ignored invalid journal files: %s', listed.invalid.join(', '))
      const pending = listed.records.find(record => record.sessionId === sessionId)
      if (pending !== undefined) {
        const outcome = await this.recoverRecord(pending, paths, journal)
        if (outcome.status === 'skipped') throw new CleanupError(outcome.code ?? 'state-changed')
        return { sessionId, resumed: true }
      }

      options.signal?.throwIfAborted()
      const snapshot = await this.persistence.stat(sessionId, { signal: options.signal })
      if (snapshot === undefined) throw new CleanupError('not-found')
      await this.assertEligible(sessionId, snapshot, root)
      await this.releaseResident(sessionId)
      const freshSnapshot = await this.persistence.stat(sessionId, { signal: options.signal })
      if (freshSnapshot === undefined) throw new CleanupError('not-found')
      const target = await this.assertEligible(sessionId, freshSnapshot, root)
      options.signal?.throwIfAborted()

      const opId = randomUUID()
      /** @type {any} */
      const record = {
        version: 1,
        opId,
        sessionId,
        root,
        projectDirName: target.projectDirName,
        sessionDirName: target.sessionDirName,
        createdAt: this.now(),
      }
      try {
        await journal.write(record)
      } catch (error) {
        throw new CleanupError('cleanup-failed', 'Could not persist the deletion intent', { cause: error, retryable: true })
      }

      // Cancel without touching the source if state changed while the journal was written.
      const latest = await this.assertEligible(sessionId, freshSnapshot, root).catch((error) => {
        if (isCleanupError(error) && !error.retryable) return null
        throw error
      })
      if (latest === null) {
        await this.removeJournalOrWarn(journal, opId)
        throw new CleanupError('state-changed')
      }
      if (!samePath(latest.sourceDir, target.sourceDir)) {
        await this.removeJournalOrWarn(journal, opId)
        throw new CleanupError('state-changed')
      }
      const quarantineParent = quarantineParentFor(paths, opId)
      const quarantine = quarantinePayloadFor(paths, opId)
      try {
        await mkdir(quarantineParent, { recursive: true, mode: 0o700 })
      } catch (error) {
        await this.removeJournalOrWarn(journal, opId)
        throw new CleanupError('cleanup-failed', 'The quarantine directory could not be prepared', { cause: error, retryable: true })
      }
      // No await may sit between this synchronous final guard and the rename call.
      if (!this.isArchived(sessionId)) {
        await this.removeJournalOrWarn(journal, opId)
        throw new CleanupError('state-changed')
      }

      try {
        await this.renameSource(target.sourceDir, quarantine)
      } catch (error) {
        if (await pathExists(quarantine).catch(() => false)) {
          // The rename took effect even though the call reported a late error.
          await this.finishQuarantined(record, paths, journal)
          return { sessionId, resumed: false }
        }
        await this.removeJournalOrWarn(journal, opId)
        throw new CleanupError('cleanup-failed', 'The session log could not be moved into quarantine', { cause: error, retryable: true })
      }
      await this.finishQuarantined(record, paths, journal)
      return { sessionId, resumed: false }
    })
  }

  /**
   * Finish explicit deletions left by an earlier run. Invalid intent files are
   * never acted on; prepared intents that no longer qualify are cancelled.
   * @param {{ signal?: AbortSignal }} [options] optional shutdown cancellation.
   */
  async recoverPending(options = {}) {
    return await this.enqueue(async () => {
      options.signal?.throwIfAborted()
      const root = await resolveRoot(this.persistence)
      const paths = statePathsForRoot(root)
      const journal = new JournalStore(paths)
      const listed = await journal.list()
      if (listed.invalid.length > 0) this.warn('ignored invalid journal files during recovery: %s', listed.invalid.join(', '))
      const summary = { completed: [], skipped: [], failed: [], invalid: [...listed.invalid] }
      for (const record of listed.records) {
        options.signal?.throwIfAborted()
        try {
          const result = await this.recoverRecord(record, paths, journal)
          if (result.status === 'skipped') summary.skipped.push(record.sessionId)
          else summary.completed.push(record.sessionId)
        } catch (error) {
          summary.failed.push(record.sessionId)
          this.warn('could not resume deletion of session %s: %s', record.sessionId, error)
        }
      }
      return summary
    })
  }

  /**
   * @param {any} snapshot persistence snapshot.
   * @param {string} sessionId validated id.
   * @param {string} root canonical sessions root.
   */
  async assertEligible(sessionId, snapshot, root) {
    if (!this.isArchived(sessionId)) throw new CleanupError('not-archived')
    const activity = await this.activity(sessionId)
    if (Array.isArray(activity) && activity.length > 0) throw new CleanupError('session-busy')
    if (!this.isArchived(sessionId)) throw new CleanupError('not-archived')
    return await inspectTarget(snapshot, sessionId, root)
  }

  isArchived(sessionId) {
    return this.registry.archivedSessionIds.includes(sessionId)
  }

  /**
   * Release a quiescent in-memory Agent through the version-pinned adapter.
   * Cold sessions are a no-op; failure happens before any filesystem mutation.
   * @param {string} sessionId target id.
   */
  async releaseResident(sessionId) {
    try {
      if (this.residents.isResident?.(sessionId) && !this.residents.canEvict?.(sessionId)) {
        throw new CleanupError('session-live', 'The idle resident session has no unambiguous pinned lifecycle to release')
      }
      await this.residents.evict(sessionId)
    } catch (error) {
      if (isCleanupError(error)) throw error
      throw new CleanupError('cleanup-failed', 'The resident session could not be released', { cause: error, retryable: true })
    }
  }

  /**
   * Complete one durable intent from disk. With only the source present the
   * operation was interrupted before its atomic quarantine step; it resumes only
   * if the session is still archived, idle, and at the recorded location.
   */
  async recoverRecord(record, paths, journal) {
    const sourceDir = join(paths.root, record.projectDirName, record.sessionDirName)
    const quarantine = quarantinePayloadFor(paths, record.opId)
    const sourceExists = await pathExists(sourceDir)
    const quarantined = await pathExists(quarantine)
    if (sourceExists && quarantined) {
      throw new CleanupError('cleanup-conflict', 'Both the source directory and its quarantine payload exist', { retryable: false })
    }
    if (quarantined) {
      await this.finishQuarantined(record, paths, journal)
      return { status: 'completed' }
    }
    if (!sourceExists) {
      const observed = await this.persistence.stat(record.sessionId)
      if (observed !== undefined) {
        // A live log exists elsewhere under this id. The intent does not name it.
        throw new CleanupError('cleanup-conflict', 'A stored session still exists outside the journaled location')
      }
      await this.cleanupMetadata(record.sessionId)
      await this.removeJournalOrWarnOrThrow(journal, record.opId)
      return { status: 'completed' }
    }
    const snapshot = await this.persistence.stat(record.sessionId)
    if (snapshot === undefined || snapshot.header?.id !== record.sessionId) {
      await this.removeJournalOrWarnOrThrow(journal, record.opId)
      return { status: 'skipped', code: 'state-changed' }
    }
    let target
    try {
      target = await this.assertEligible(record.sessionId, snapshot, paths.root)
    } catch (error) {
      if (isCleanupError(error) && !error.retryable) {
        await this.removeJournalOrWarnOrThrow(journal, record.opId)
        return { status: 'skipped', code: error.code }
      }
      throw error
    }
    if (!samePath(target.sourceDir, sourceDir)) {
      await this.removeJournalOrWarnOrThrow(journal, record.opId)
      return { status: 'skipped', code: 'state-changed' }
    }
    await this.releaseResident(record.sessionId)
    const refreshed = await this.persistence.stat(record.sessionId)
    if (refreshed === undefined) {
      await this.removeJournalOrWarnOrThrow(journal, record.opId)
      return { status: 'skipped', code: 'state-changed' }
    }
    try {
      target = await this.assertEligible(record.sessionId, refreshed, paths.root)
    } catch (error) {
      if (isCleanupError(error) && !error.retryable) {
        await this.removeJournalOrWarnOrThrow(journal, record.opId)
        return { status: 'skipped', code: error.code }
      }
      throw error
    }
    if (!samePath(target.sourceDir, sourceDir)) {
      await this.removeJournalOrWarnOrThrow(journal, record.opId)
      return { status: 'skipped', code: 'state-changed' }
    }
    try {
      await mkdir(quarantineParentFor(paths, record.opId), { recursive: true, mode: 0o700 })
    } catch (error) {
      throw new CleanupError('cleanup-failed', 'The quarantine directory could not be prepared during recovery', { cause: error, retryable: true })
    }
    // No await may sit between this synchronous final guard and the rename call.
    if (!this.isArchived(record.sessionId)) {
      await this.removeJournalOrWarnOrThrow(journal, record.opId)
      return { status: 'skipped', code: 'not-archived' }
    }
    try {
      await this.renameSource(target.sourceDir, quarantine)
    } catch (error) {
      if (!(await pathExists(quarantine).catch(() => false))) {
        throw new CleanupError('cleanup-failed', 'Could not resume the quarantined move', { cause: error, retryable: true })
      }
    }
    await this.finishQuarantined(record, paths, journal)
    return { status: 'completed' }
  }

  /**
   * Read-only classification of one durable pending intent for the preflight.
   * It never evicts, removes a journal, or touches a file. A prepared intent is
   * resumable only while its source still matches the recorded archived, idle
   * session; otherwise the same reason that would make recovery skip it is thrown.
   * @param {any} record validated pending intent.
   * @param {ReturnType<typeof statePathsForRoot>} paths canonical root state.
   */
  async previewPending(record, paths) {
    const sourceDir = join(paths.root, record.projectDirName, record.sessionDirName)
    const quarantine = quarantinePayloadFor(paths, record.opId)
    const sourceExists = await pathExists(sourceDir)
    const quarantined = await pathExists(quarantine)
    if (sourceExists && quarantined) {
      throw new CleanupError('cleanup-conflict', 'Both the source directory and its quarantine payload exist', { retryable: false })
    }
    if (!sourceExists) return { createdAt: null, sizeBytes: null }
    const snapshot = await this.persistence.stat(record.sessionId)
    if (snapshot === undefined || snapshot.header?.id !== record.sessionId) {
      throw new CleanupError('state-changed')
    }
    const target = await this.assertEligible(record.sessionId, snapshot, paths.root)
    if (!samePath(target.sourceDir, sourceDir)) throw new CleanupError('state-changed')
    if (this.residents.isResident?.(record.sessionId) && !this.residents.canEvict?.(record.sessionId)) {
      throw new CleanupError('session-live', 'The idle resident session has no unambiguous pinned lifecycle to release')
    }
    return {
      createdAt: typeof snapshot.header?.createdAt === 'number' ? snapshot.header.createdAt : null,
      sizeBytes: typeof snapshot.sizeBytes === 'number' ? snapshot.sizeBytes : null,
    }
  }

  /** @param {any} record validated intent. */
  async finishQuarantined(record, paths, journal) {
    try {
      await this.cleanupMetadata(record.sessionId)
    } catch (error) {
      throw new CleanupError('cleanup-failed', 'The session log is quarantined but its catalog entry could not be removed', { cause: error, retryable: true })
    }
    const quarantineParent = quarantineParentFor(paths, record.opId)
    const quarantine = quarantinePayloadFor(paths, record.opId)
    try {
      if (await pathExists(quarantine)) {
        await this.removeQuarantine(quarantine)
      }
      if (await pathExists(quarantineParent)) await rm(quarantineParent, { recursive: true, force: false })
    } catch (error) {
      throw new CleanupError('cleanup-failed', 'The session was removed from catalogs but its quarantined files could not be erased', { cause: error, retryable: true })
    }
    await this.removeJournalOrWarnOrThrow(journal, record.opId)
  }

  /**
   * Remove workspace membership first so the archived row disappears, then
   * clear defensive pin and archive memberships. Every method is idempotent.
   * @param {string} sessionId target id.
   */
  async cleanupMetadata(sessionId) {
    for (const workspace of this.registry.list()) {
      if (workspace.sessionIds.includes(sessionId)) await workspace.detachSession(sessionId)
    }
    if (this.registry.pinnedSessionIds.includes(sessionId)) await this.registry.unpinSession(sessionId)
    if (this.registry.archivedSessionIds.includes(sessionId)) await this.registry.unarchiveSession(sessionId)
    // A cold archived session never emits session/disposed. Tell every connected
    // client to drop its cached summary after the Host no longer accounts for it.
    this.notifyRemoved?.(sessionId)
  }

  /** Overridable filesystem hook used by fault-injection tests. */
  async renameSource(source, destination) {
    await rename(source, destination)
  }

  /** Overridable filesystem hook used by fault-injection tests. */
  async removeQuarantine(quarantine) {
    await rm(quarantine, { recursive: true, force: false })
  }

  async removeJournalOrWarn(journal, opId) {
    try {
      await journal.remove(opId)
    } catch (error) {
      this.warn('could not remove a cancelled cleanup journal %s: %s', opId, error)
    }
  }

  async removeJournalOrWarnOrThrow(journal, opId) {
    try {
      await journal.remove(opId)
    } catch (error) {
      throw new CleanupError('cleanup-failed', 'The completed cleanup journal could not be removed', { cause: error, retryable: true })
    }
  }

  warn(message, ...args) {
    try {
      this.logger?.warn?.(message, ...args)
    } catch {
      // Diagnostics never alter the transaction outcome.
    }
  }
}
