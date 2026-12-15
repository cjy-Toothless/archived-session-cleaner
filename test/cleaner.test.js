import assert from 'node:assert/strict'
import { lstat, mkdir, readFile, readdir, rename, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { ArchivedSessionCleaner } from '../src/cleaner.js'
import { CleanupError, toRpcFailure } from '../src/errors.js'
import { JournalStore } from '../src/journal.js'
import {
  createDefaultFixture, createFixture, digest, exists, IDS, stateFor, writePreparedJournal,
} from './helpers.js'

test('deletes only the archived target, preserves neighbor order and never touches project files', async (t) => {
  const f = await createDefaultFixture(t)
  const beforeB = digest(await readFile(join(f.temp, 'sessions', f.projectDirName, IDS.b, 'session.v4.jsonl.zstd')))
  const preview = await f.cleaner.preview(IDS.a)
  assert.deepEqual(preview, { sessionId: IDS.a, createdAt: f.snapshots.get(IDS.a).header.createdAt, sizeBytes: f.snapshots.get(IDS.a).sizeBytes, resumable: false })

  assert.deepEqual(await f.cleaner.delete(IDS.a), { sessionId: IDS.a, resumed: false })
  const state = stateFor(f)
  assert.equal(await exists(join(f.root, f.projectDirName, IDS.a)), false)
  assert.equal(await exists(join(f.root, f.projectDirName, IDS.b, 'session.v4.jsonl.zstd')), true)
  assert.equal(await exists(join(f.root, f.projectDirName, IDS.c, 'session.v4.jsonl.zstd')), true)
  assert.equal(digest(await readFile(join(f.root, f.projectDirName, IDS.b, 'session.v4.jsonl.zstd'))), beforeB)
  assert.equal(digest(await readFile(f.projectFile)), f.projectHash)
  assert.deepEqual(f.registry.workspaces[0].sessionIds, [IDS.c, IDS.b])
  assert.deepEqual(f.registry.workspaces[1].sessionIds, [IDS.d])
  assert.deepEqual(f.registry.archivedSessionIds, [IDS.b, IDS.d])
  assert.deepEqual(f.registry.pinnedSessionIds, [])
  assert.deepEqual(f.registry.workspaces.map(w => w.id), ['ws-1', 'ws-2'])
  assert.deepEqual(f.calls, [`detach:ws-1:${IDS.a}`, `unarchive:${IDS.a}`])
  assert.deepEqual(f.notifications, [IDS.a])
  assert.deepEqual(await new JournalStore(state).list(), { records: [], invalid: [] })
  assert.deepEqual(await readdir(state.trashDir), [])
  assert.equal(f.logs.length, 0)
})

test('preview rejects missing, unarchived and busy sessions, while an idle resident agent is still eligible', async (t) => {
  const f = await createDefaultFixture(t)
  const c = f.cleaner
  await assert.rejects(c.preview('99999999-9999-4999-8999-999999999999'), e => e instanceof CleanupError && e.code === 'not-found')
  await assert.rejects(c.preview(IDS.c), e => e.code === 'not-archived')
  // Archiving does not evict a recently used Session/Agent from memory. Its open
  // JSONL handle is quiescent; the composed activity providers decide whether work runs.
  f.sessions.set(IDS.a, { id: IDS.a })
  assert.equal((await c.preview(IDS.a)).sessionId, IDS.a)
  f.sessions.clear()
  f.agents.set(IDS.a, { id: IDS.a })
  assert.equal((await c.preview(IDS.a)).sessionId, IDS.a)
  f.agents.clear()
  f.activity = async () => [{ kind: 'turn' }]
  f.cleaner = f.make()
  await assert.rejects(f.cleaner.preview(IDS.a), e => e.code === 'session-busy')
  await assert.rejects(f.cleaner.delete(IDS.a), e => e.code === 'session-busy')
  await assert.rejects(c.preview('bad\nid'), e => e.code === 'invalid-request')
  await assert.rejects(c.preview('x'.repeat(513)), e => e.code === 'invalid-request')
  await assert.rejects(c.preview(null), e => e.code === 'invalid-request')
  assert.equal(await exists(join(f.root, f.projectDirName, IDS.a)), true)
  assert.deepEqual(f.registry.archivedSessionIds, [IDS.a, IDS.b, IDS.d])
  assert.equal(f.calls.length, 0)
  assert.deepEqual(await readdir(stateFor(f).journalsDir).catch(() => []), [])
})

test('a session unarchived while its activity is being checked is not deleted', async (t) => {
  const f = await createDefaultFixture(t)
  let calls = 0
  f.activity = async () => {
    calls++
    if (calls === 1) f.registry.archivedSessionIds = f.registry.archivedSessionIds.filter(id => id !== IDS.a)
    return []
  }
  f.cleaner = f.make()
  await assert.rejects(f.cleaner.delete(IDS.a), e => e.code === 'not-archived')
  assert.equal(calls, 1)
  assert.equal(await exists(join(f.root, f.projectDirName, IDS.a)), true)
  assert.deepEqual(await readdir(stateFor(f).journalsDir).catch(() => []), [])
})

test('an idle resident Agent is released through its own lifecycle before the log is quarantined', async (t) => {
  const f = await createDefaultFixture(t)
  f.sessions.set(IDS.a, { id: IDS.a })
  f.agents.set(IDS.a, { id: IDS.a })
  let residentAtRename = null
  class ObservedCleaner extends ArchivedSessionCleaner {
    async renameSource(source, destination) {
      residentAtRename = f.sessions.has(IDS.a) || f.agents.has(IDS.a)
      return super.renameSource(source, destination)
    }
  }
  f.cleaner = f.make(ObservedCleaner)
  assert.equal(f.cleaner.residents.isResident(IDS.a), true)
  assert.equal(f.cleaner.residents.canEvict(IDS.a), true)
  assert.deepEqual(await f.cleaner.delete(IDS.a), { sessionId: IDS.a, resumed: false })
  assert.equal(residentAtRename, false)
  assert.equal(f.sessions.has(IDS.a), false)
  assert.equal(f.agents.has(IDS.a), false)
  assert.equal(await exists(join(f.root, f.projectDirName, IDS.a)), false)
  assert.deepEqual(await readdir(stateFor(f).journalsDir).catch(() => []), [])
})

test('resident release failure or an unavailable lifecycle aborts before writing intent', async (t) => {
  const f = await createDefaultFixture(t)
  f.sessions.set(IDS.a, { id: IDS.a })
  f.failAt.add('evict')
  const first = f.cleaner
  await assert.rejects(first.delete(IDS.a), e => e.code === 'cleanup-failed' && e.retryable === true)
  assert.equal(await exists(join(f.root, f.projectDirName, IDS.a)), true)
  assert.equal(f.calls.length, 0)
  assert.deepEqual(await readdir(stateFor(f).journalsDir).catch(() => []), [])

  const g = await createDefaultFixture(t)
  g.sessions.set(IDS.a, { id: IDS.a })
  g.cleaner = g.make(ArchivedSessionCleaner, {
    residents: { isResident: () => true, canEvict: () => false, evict: async () => { throw new Error('must not evict') } },
  })
  await assert.rejects(g.cleaner.preview(IDS.a), e => e.code === 'session-live')
  await assert.rejects(g.cleaner.delete(IDS.a), e => e.code === 'session-live')
  assert.equal(await exists(join(g.root, g.projectDirName, IDS.a)), true)
  assert.equal(g.calls.length, 0)
})

test('refuses unsupported or redirected locations before writing a journal or mutating metadata', async (t) => {
  const f = await createDefaultFixture(t)
  const target = f.snapshots.get(IDS.a)
  const realA = target.location.path
  target.location.kind = 'sqlite'
  await assert.rejects(f.cleaner.delete(IDS.a), e => e.code === 'unsupported-storage')
  target.location.kind = 'jsonl'
  target.location.path = join(f.root, f.projectDirName, IDS.b, 'session.v4.jsonl.zstd')
  await assert.rejects(f.cleaner.delete(IDS.a), e => e.code === 'unsupported-storage')
  target.location.path = realA
  const outside = await createFixture(t)
  await outside.addSession(IDS.a, { archived: true })
  const outsideSession = outside.snapshots.get(IDS.a)
  target.location.path = outsideSession.location.path
  await assert.rejects(f.cleaner.delete(IDS.a), e => e.code === 'unsupported-storage')
  delete target.location
  await assert.rejects(f.cleaner.preview(IDS.a), e => e.code === 'not-materialized')
  target.location = { kind: 'jsonl', path: f.snapshots.get(IDS.c).location.path }
  await assert.rejects(f.cleaner.delete(IDS.a), e => e.code === 'unsupported-storage')
  assert.equal(await exists(join(f.root, f.projectDirName, IDS.a)), true)
  assert.equal(await exists(join(f.root, f.projectDirName, IDS.b)), true)
  assert.equal(f.calls.length, 0)
  assert.deepEqual(await readdir(stateFor(f).journalsDir).catch(() => []), [])
})

test('refuses a directory junction instead of deleting its target', async (t) => {
  const f = await createFixture(t)
  const real = await f.addSession(IDS.a, { archived: true })
  const outside = join(f.temp, 'outside')
  await mkdir(outside, { recursive: true })
  await writeFile(join(outside, 'precious.txt'), 'precious', 'utf8')
  await writeFile(join(outside, 'session.v4.jsonl.zstd'), 'redirected log', 'utf8')
  await rename(real.dir, join(f.temp, 'original-session'))
  try {
    await symlink(outside, real.dir, 'junction')
  } catch (error) {
    t.skip(`directory junction creation unavailable: ${error.message}`)
    return
  }
  f.make()
  await assert.rejects(f.cleaner.delete(IDS.a), e => e.code === 'unsupported-storage')
  assert.equal(await readFile(join(outside, 'precious.txt'), 'utf8'), 'precious')
  assert.deepEqual(f.registry.archivedSessionIds, [IDS.a])
  assert.equal(f.calls.length, 0)
})

test('serializes concurrent deletes of different targets and does not double-apply the same target', async (t) => {
  const f = await createDefaultFixture(t)
  let active = 0
  let maxActive = 0
  f.activity = async (id) => {
    active++
    maxActive = Math.max(maxActive, active)
    await new Promise(resolve => setImmediate(resolve))
    active--
    return []
  }
  f.cleaner = f.make()
  const results = await Promise.allSettled([
    f.cleaner.delete(IDS.a),
    f.cleaner.delete(IDS.b),
    f.cleaner.delete(IDS.a),
  ])
  assert.equal(results[0].status, 'fulfilled')
  assert.equal(results[1].status, 'fulfilled')
  assert.equal(results[2].status, 'rejected')
  assert.equal(results[2].reason.code, 'not-found')
  assert.equal(maxActive, 1)
  assert.equal(await exists(join(f.root, f.projectDirName, IDS.a)), false)
  assert.equal(await exists(join(f.root, f.projectDirName, IDS.b)), false)
  assert.deepEqual(f.registry.archivedSessionIds, [IDS.d])
  assert.deepEqual(f.registry.workspaces[0].sessionIds, [IDS.c])
  assert.deepEqual(await readdir(stateFor(f).journalsDir).catch(() => []), [])
})

test('a failed rename removes intent and leaves the source untouched', async (t) => {
  class RenameFailure extends ArchivedSessionCleaner {
    async renameSource() { throw new Error('disk busy') }
  }
  const f = await createDefaultFixture(t)
  f.cleaner = f.make(RenameFailure)
  await assert.rejects(f.cleaner.delete(IDS.a), e => e.code === 'cleanup-failed' && e.retryable === true)
  assert.equal(await exists(join(f.root, f.projectDirName, IDS.a, 'session.v4.jsonl.zstd')), true)
  assert.deepEqual(f.registry.archivedSessionIds, [IDS.a, IDS.b, IDS.d])
  assert.equal(f.calls.length, 0)
  assert.deepEqual(f.notifications, [])
  assert.deepEqual(await new JournalStore(stateFor(f)).list(), { records: [], invalid: [] })
  assert.equal(f.logs.some(line => line.includes('disk busy')), false)
})

test('a cold archived deletion tells connected clients to remove the cached summary after catalog cleanup', async (t) => {
  const f = await createDefaultFixture(t)
  f.calls.length = 0
  f.notifications.length = 0
  f.cleaner = f.make(ArchivedSessionCleaner, {
    notifyRemoved: (id) => {
      f.calls.push(`removed:${id}`)
      f.notifications.push(id)
    },
  })
  assert.equal(f.sessions.has(IDS.a) || f.agents.has(IDS.a), false, 'the target is cold')
  await f.cleaner.delete(IDS.a)
  assert.deepEqual(f.calls, [`detach:ws-1:${IDS.a}`, `unarchive:${IDS.a}`, `removed:${IDS.a}`])
  assert.deepEqual(f.notifications, [IDS.a])
})

test('a notification failure leaves retryable cleanup state and a retry delivers removal', async (t) => {
  const f = await createDefaultFixture(t)
  f.notifications.length = 0
  let fail = true
  f.cleaner = f.make(ArchivedSessionCleaner, {
    notifyRemoved: (id) => {
      if (fail) {
        fail = false
        throw new Error('client event bus unavailable')
      }
      f.notifications.push(id)
    },
  })
  await assert.rejects(f.cleaner.delete(IDS.a), e => e.code === 'cleanup-failed' && e.retryable === true)
  assert.deepEqual(f.registry.archivedSessionIds, [IDS.b, IDS.d])
  assert.deepEqual(f.notifications, [])
  assert.equal((await new JournalStore(stateFor(f)).list()).records.length, 1)
  assert.deepEqual(await f.cleaner.delete(IDS.a), { sessionId: IDS.a, resumed: true })
  assert.deepEqual(f.notifications, [IDS.a])
  assert.deepEqual(await new JournalStore(stateFor(f)).list(), { records: [], invalid: [] })
})

test('a failure after quarantine is resumable and retry finishes the same deletion', async (t) => {
  let fail = true
  class MetadataFailure extends ArchivedSessionCleaner {
    async cleanupMetadata(id) {
      if (fail) { fail = false; throw new Error('catalog temporarily unavailable') }
      return super.cleanupMetadata(id)
    }
  }
  const f = await createDefaultFixture(t)
  f.cleaner = f.make(MetadataFailure)
  await assert.rejects(f.cleaner.delete(IDS.a), e => e.code === 'cleanup-failed' && e.retryable === true)
  const state = stateFor(f)
  assert.equal(await exists(join(f.root, f.projectDirName, IDS.a)), false)
  const listed = await new JournalStore(state).list()
  assert.equal(listed.records.length, 1)
  assert.equal(listed.records[0].sessionId, IDS.a)
  assert.equal(await exists(join(state.trashDir, listed.records[0].opId, 'payload', 'session.v4.jsonl.zstd')), true)
  assert.deepEqual(f.registry.archivedSessionIds, [IDS.a, IDS.b, IDS.d])
  assert.equal((await f.cleaner.preview(IDS.a)).resumable, true)
  assert.deepEqual(await f.cleaner.delete(IDS.a), { sessionId: IDS.a, resumed: true })
  assert.deepEqual(f.registry.archivedSessionIds, [IDS.b, IDS.d])
  assert.deepEqual(await new JournalStore(state).list(), { records: [], invalid: [] })
  assert.deepEqual(await readdir(state.trashDir), [])
})

test('startup recovery finishes a quarantined deletion after a simulated crash', async (t) => {
  let crash = true
  class CrashAfterQuarantine extends ArchivedSessionCleaner {
    async cleanupMetadata(id) {
      if (crash) { crash = false; throw new Error('process would stop here') }
      return super.cleanupMetadata(id)
    }
  }
  const f = await createDefaultFixture(t)
  f.cleaner = f.make(CrashAfterQuarantine)
  await assert.rejects(f.cleaner.delete(IDS.a))
  assert.equal((await new JournalStore(stateFor(f)).list()).records.length, 1)

  f.cleaner = f.make()
  const summary = await f.cleaner.recoverPending()
  assert.deepEqual(summary.completed, [IDS.a])
  assert.deepEqual(summary.failed, [])
  assert.deepEqual(f.registry.archivedSessionIds, [IDS.b, IDS.d])
  assert.deepEqual(f.registry.workspaces[0].sessionIds, [IDS.c, IDS.b])
  assert.deepEqual(await new JournalStore(stateFor(f)).list(), { records: [], invalid: [] })
  assert.deepEqual(await readdir(stateFor(f).trashDir), [])
})

test('recovery resumes a prepared intent only while it is still archived and idle', async (t) => {
  const f = await createFixture(t)
  await f.addSession(IDS.a, { archived: true })
  f.make()
  await writePreparedJournal(f, IDS.a)
  const pendingPreview = await f.cleaner.preview(IDS.a)
  assert.equal(pendingPreview.resumable, true)
  assert.equal(pendingPreview.createdAt, f.snapshots.get(IDS.a).header.createdAt)
  assert.equal((await new JournalStore(stateFor(f)).list()).records.length, 1, 'preview must stay read-only')
  assert.deepEqual((await f.cleaner.recoverPending()).completed, [IDS.a])
  assert.equal(await exists(join(f.root, f.projectDirName, IDS.a)), false)
  assert.deepEqual(f.registry.archivedSessionIds, [])

  const g = await createFixture(t)
  await g.addSession(IDS.a, { archived: false })
  g.make()
  await writePreparedJournal(g, IDS.a)
  const summary = await g.cleaner.recoverPending()
  assert.deepEqual(summary.skipped, [IDS.a])
  assert.equal(await exists(join(g.root, g.projectDirName, IDS.a, 'session.v4.jsonl.zstd')), true)
  assert.deepEqual(await new JournalStore(stateFor(g)).list(), { records: [], invalid: [] })
  assert.equal(g.calls.length, 0)
})

test('a pending delete that recovery skips never reports success or drops its source', async (t) => {
  for (const reason of ['session-busy', 'not-archived']) {
    await t.test(reason, async () => {
      const f = await createDefaultFixture(t)
      f.registry.archivedSessionIds = [IDS.a]
      f.registry.workspaces[0].sessionIds = [IDS.a]
      f.registry.workspaces[1].sessionIds = []
      if (reason === 'session-busy') f.activity = async () => [{ kind: 'job', items: [{ id: 'job-1' }] }]
      else f.registry.archivedSessionIds = []
      f.cleaner = f.make()
      await writePreparedJournal(f, IDS.a)
      const before = f.calls.length
      await assert.rejects(f.cleaner.preview(IDS.a), e => e.code === reason && e.retryable === false)
      await assert.rejects(f.cleaner.delete(IDS.a), e => e.code === reason && e.retryable === false)
      assert.equal(await exists(join(f.root, f.projectDirName, IDS.a, 'session.v4.jsonl.zstd')), true)
      assert.equal(f.calls.length, before, 'a skipped resume must not clean archived or workspace membership')
      assert.deepEqual(await new JournalStore(stateFor(f)).list(), { records: [], invalid: [] })
    })
  }
})

test('recovery refuses conflicting quarantine, missing source and relocated intents without deleting real data', async (t) => {
  const f = await createFixture(t)
  const target = await f.addSession(IDS.a, { archived: true })
  f.make()
  const { journal, paths, record } = await writePreparedJournal(f, IDS.a)
  await mkdir(join(paths.trashDir, record.opId, 'payload'), { recursive: true })
  const summary = await f.cleaner.recoverPending()
  assert.deepEqual(summary.failed, [IDS.a])
  assert.equal(await exists(target.path), true)
  assert.equal(await exists(join(paths.trashDir, record.opId, 'payload')), true)
  assert.equal((await journal.list()).records.length, 1)

  const relocated = await createFixture(t)
  const real = await relocated.addSession(IDS.a, { archived: true })
  relocated.make()
  await writePreparedJournal(relocated, IDS.a, { projectDirName: '--another-project--' })
  const result = await relocated.cleaner.recoverPending()
  assert.deepEqual(result.failed, [IDS.a])
  assert.equal(await exists(real.path), true)
  assert.deepEqual(relocated.registry.archivedSessionIds, [IDS.a])
  assert.equal(relocated.calls.length, 0)
  assert.equal((await new JournalStore(stateFor(relocated)).list()).records.length, 1)
})

test('corrupt, foreign-root and tampered journals are ignored without touching their named paths', async (t) => {
  const f = await createDefaultFixture(t)
  const state = stateFor(f)
  await mkdir(state.journalsDir, { recursive: true })
  await writeFile(join(state.journalsDir, 'notes.txt'), 'not a journal', 'utf8')
  await writeFile(join(state.journalsDir, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.json'), '{broken', 'utf8')
  await writeFile(join(state.journalsDir, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.json'), JSON.stringify({
    version: 1, opId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', sessionId: IDS.a, root: f.root,
    projectDirName: '..', sessionDirName: IDS.a, createdAt: 1,
  }), 'utf8')
  await writeFile(join(state.journalsDir, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc.json'), JSON.stringify({
    version: 1, opId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', sessionId: IDS.a, root: f.root,
    projectDirName: f.projectDirName, sessionDirName: IDS.a, createdAt: 1, extra: true,
  }), 'utf8')
  const summary = await f.cleaner.recoverPending()
  assert.equal(summary.invalid.length, 4)
  assert.deepEqual(summary.completed, [])
  assert.deepEqual(summary.failed, [])
  assert.equal(await exists(join(f.root, f.projectDirName, IDS.a)), true)
  assert.deepEqual(f.registry.archivedSessionIds, [IDS.a, IDS.b, IDS.d])
  assert.equal(f.calls.length, 0)
  assert.equal((await readdir(state.journalsDir)).length, 4)
})

test('retry completes when physical removal fails after metadata was already cleaned', async (t) => {
  let fail = true
  class RemoveFailure extends ArchivedSessionCleaner {
    async removeQuarantine(path) {
      if (fail) { fail = false; throw new Error('file is busy') }
      return super.removeQuarantine(path)
    }
  }
  const f = await createDefaultFixture(t)
  f.cleaner = f.make(RemoveFailure)
  await assert.rejects(f.cleaner.delete(IDS.a), e => e.code === 'cleanup-failed' && e.retryable === true)
  assert.deepEqual(f.registry.archivedSessionIds, [IDS.b, IDS.d])
  assert.deepEqual(f.calls, [`detach:ws-1:${IDS.a}`, `unarchive:${IDS.a}`])
  const state = stateFor(f)
  assert.equal((await new JournalStore(state).list()).records.length, 1)
  assert.deepEqual(await f.cleaner.delete(IDS.a), { sessionId: IDS.a, resumed: true })
  assert.deepEqual(await new JournalStore(state).list(), { records: [], invalid: [] })
  assert.deepEqual(await readdir(state.trashDir), [])
  // The metadata cleanup is idempotent on resumed attempts.
  assert.ok(f.calls.length >= 2)
})

test('a partial metadata failure stays pending and retry removes only the target membership', async (t) => {
  const f = await createDefaultFixture(t)
  f.failAt.add('unarchive')
  await assert.rejects(f.cleaner.delete(IDS.a), e => e.code === 'cleanup-failed')
  assert.deepEqual(f.registry.workspaces[0].sessionIds, [IDS.c, IDS.b])
  assert.deepEqual(f.registry.archivedSessionIds, [IDS.a, IDS.b, IDS.d])
  assert.equal((await new JournalStore(stateFor(f)).list()).records.length, 1)
  assert.deepEqual(await f.cleaner.delete(IDS.a), { sessionId: IDS.a, resumed: true })
  assert.deepEqual(f.registry.archivedSessionIds, [IDS.b, IDS.d])
  assert.deepEqual(f.registry.workspaces[0].sessionIds, [IDS.c, IDS.b])
  assert.equal(f.logs.length, 0)
})

test('a leftover completed journal is cleared and stale metadata cleaned on recovery', async (t) => {
  const f = await createDefaultFixture(t)
  const targetDir = join(f.root, f.projectDirName, IDS.a)
  await import('node:fs/promises').then(fs => fs.rm(targetDir, { recursive: true }))
  const { journal, paths } = await writePreparedJournal(f, IDS.a)
  const summary = await f.cleaner.recoverPending()
  assert.deepEqual(summary.completed, [IDS.a])
  assert.deepEqual(f.registry.archivedSessionIds, [IDS.b, IDS.d])
  assert.deepEqual(f.registry.workspaces[0].sessionIds, [IDS.c, IDS.b])
  assert.deepEqual((await journal.list()), { records: [], invalid: [] })
  assert.deepEqual(await readdir(paths.trashDir), [])
})

test('unexpected errors are mapped to a generic internal error without leaking host paths', async (t) => {
  const f = await createDefaultFixture(t)
  f.persistence = { config: f.persistence.config, stat: async () => { throw new Error('EACCES C:\\secret\\file') } }
  f.cleaner = f.make()
  const failure = toRpcFailure(await f.cleaner.preview(IDS.a).catch(error => error), f.logger)
  assert.equal(failure.error.code, 'archived-session-cleaner/internal')
  assert.equal(failure.error.message.includes('secret'), false)
  assert.equal(failure.error.details.retryable, true)
  assert.ok(f.logs.some(line => line.includes('unexpected failure')))
})
