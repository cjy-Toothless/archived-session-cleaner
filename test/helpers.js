/** Disposable filesystem fixtures and observable fakes for Host tests. */

import { createHash } from 'node:crypto'
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ArchivedSessionCleaner } from '../src/cleaner.js'
import { JournalStore } from '../src/journal.js'
import { projectKey, statePathsForRoot } from '../src/path-safety.js'

export const TEST_ROOT = join(
  dirname(fileURLToPath(import.meta.url)), '..', '..', 'DataCache', 'archived-session-cleaner-tests',
)

export const IDS = Object.freeze({
  a: '11111111-1111-4111-8111-111111111111',
  b: '22222222-2222-4222-8222-222222222222',
  c: '33333333-3333-4333-8333-333333333333',
  d: '44444444-4444-4444-8444-444444444444',
})

export function digest(value) {
  return createHash('sha256').update(value).digest('hex')
}

export async function exists(path) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

class FakeWorkspace {
  constructor(fixture, id, sessionIds) {
    this.fixture = fixture
    this.id = id
    this.path = `/work/${id}`
    this.title = id
    this.sessionIds = [...sessionIds]
  }

  async detachSession(sessionId) {
    this.fixture.calls.push(`detach:${this.id}:${sessionId}`)
    await this.fixture.nextTurn()
    await this.fixture.failIfRequested('detach')
    if (this.sessionIds.includes(sessionId)) this.sessionIds = this.sessionIds.filter(id => id !== sessionId)
  }
}

class FakeRegistry {
  constructor(fixture, { workspaces = [], archived = [], pinned = [] } = {}) {
    this.fixture = fixture
    this.workspaces = workspaces.map(([id, ids]) => new FakeWorkspace(fixture, id, ids))
    this.archivedSessionIds = [...archived]
    this.pinnedSessionIds = [...pinned]
  }

  list() { return this.workspaces }

  async unarchiveSession(sessionId) {
    this.fixture.calls.push(`unarchive:${sessionId}`)
    await this.fixture.nextTurn()
    await this.fixture.failIfRequested('unarchive')
    this.archivedSessionIds = this.archivedSessionIds.filter(id => id !== sessionId)
  }

  async unpinSession(sessionId) {
    this.fixture.calls.push(`unpin:${sessionId}`)
    await this.fixture.nextTurn()
    await this.fixture.failIfRequested('unpin')
    this.pinnedSessionIds = this.pinnedSessionIds.filter(id => id !== sessionId)
  }
}

class FakePersistence {
  constructor(fixture) {
    this.fixture = fixture
    this.config = { root: fixture.root }
  }

  async stat(sessionId) {
    await this.fixture.nextTurn()
    const snapshot = this.fixture.snapshots.get(sessionId)
    if (snapshot === undefined) return undefined
    if (snapshot.location === undefined) return structuredClone(snapshot)
    if (await exists(snapshot.location.path)) return structuredClone(snapshot)
    return undefined
  }
}

/**
 * Create a realistic JSONL-shaped tree and live-looking Host dependencies.
 * The root, project directory, encoded session directory and generation file
 * all have the same containment relation as the shipped JSONL backend.
 */
export async function createFixture(t, options = {}) {
  await mkdir(TEST_ROOT, { recursive: true })
  const temp = await mkdtemp(join(TEST_ROOT, 'case-'))
  t.after(async () => { await rm(temp, { recursive: true, force: true }) })
  const cwd = options.cwd ?? 'C:\\Work\\Demo Project'
  const root = join(temp, 'sessions')
  const projectDirName = projectKey(cwd)
  const projectDir = join(root, projectDirName)
  const project = join(temp, 'workspace-project')
  await mkdir(projectDir, { recursive: true })
  await mkdir(project, { recursive: true })
  const projectFile = join(project, 'keep-me.txt')
  await writeFile(projectFile, 'workspace files are never part of session deletion\n', 'utf8')

  const fixture = {
    temp, cwd, root, projectDirName, projectDir, project, projectFile,
    projectHash: digest(await readFile(projectFile)),
    snapshots: new Map(),
    calls: [],
    failAt: new Set(),
    failOnce: new Map(),
    async nextTurn() { await new Promise(resolve => setImmediate(resolve)) },
    async failIfRequested(stage) {
      if (this.failAt.has(stage)) {
        this.failAt.delete(stage)
        throw new Error(`injected ${stage} failure`)
      }
      if (this.failOnce.get(stage) > 0) {
        this.failOnce.set(stage, this.failOnce.get(stage) - 1)
        throw new Error(`injected ${stage} failure`)
      }
    },
  }

  /**
   * Add one materialized session directory and snapshot.
   * @param {string} id session id.
   * @param {{ archived?: boolean, cwd?: string, files?: Record<string,string>, kind?: string }} [config] fixture options.
   */
  fixture.addSession = async (id, config = {}) => {
    const sessionCwd = config.cwd ?? cwd
    const dir = join(root, projectKey(sessionCwd), id)
    await mkdir(dir, { recursive: true })
    const files = config.files ?? { 'session.v4.jsonl.zstd': `log for ${id}`, 'session-local-extra.bin': 'owned extra' }
    for (const [name, contents] of Object.entries(files)) await writeFile(join(dir, name), contents, 'utf8')
    const fileName = Object.keys(files)[0]
    const path = join(dir, fileName)
    const snapshot = {
      header: { version: 4, id, createdAt: Date.parse('2026-01-02T03:04:05Z'), cwd: sessionCwd, isSeeded: false },
      revision: `revision-${id}`,
      sizeBytes: Buffer.byteLength(files[fileName]),
      location: { kind: config.kind ?? 'jsonl', path },
    }
    fixture.snapshots.set(id, snapshot)
    if (config.archived === true) fixture.initialArchived.push(id)
    return { id, dir, path, snapshot }
  }
  fixture.initialArchived = []

  fixture.make = (Cleaner = ArchivedSessionCleaner, overrides = {}) => {
    const persistence = overrides.persistence ?? fixture.persistence ?? new FakePersistence(fixture)
    const registry = overrides.registry ?? fixture.registry ?? new FakeRegistry(fixture, {
      workspaces: [
        ['ws-1', [IDS.c, IDS.a, IDS.b]],
        ['ws-2', [IDS.d]],
      ],
      archived: fixture.initialArchived,
      pinned: [],
    })
    fixture.persistence = persistence
    fixture.registry = registry
    fixture.sessions = overrides.sessions ?? fixture.sessions ?? new Map()
    fixture.agents = overrides.agents ?? fixture.agents ?? new Map()
    fixture.activity = overrides.activity ?? fixture.activity ?? (async () => [])
    if (!Array.isArray(fixture.notifications)) fixture.notifications = []
    fixture.logs = []
    fixture.logger = { warn: (...args) => fixture.logs.push(args.map(String).join(' ')) }
    fixture.cleaner = new Cleaner({
      persistence,
      registry,
      activity: fixture.activity,
      residents: overrides.residents ?? {
        isResident: id => fixture.sessions.has(id) || fixture.agents.has(id),
        canEvict: () => true,
        evict: async (id) => {
          await fixture.nextTurn()
          await fixture.failIfRequested('evict')
          fixture.sessions.delete(id)
          fixture.agents.delete(id)
        },
      },
      notifyRemoved: overrides.notifyRemoved ?? (id => fixture.notifications.push(id)),
      logger: fixture.logger,
      now: () => Date.parse('2026-12-15T00:00:00Z'),
      ...overrides.dependencies,
    })
    return fixture.cleaner
  }
  return fixture
}

/** Default fixture: A and B archived, C active; D archived in another workspace. */
export async function createDefaultFixture(t) {
  const fixture = await createFixture(t)
  await fixture.addSession(IDS.a, { archived: true })
  await fixture.addSession(IDS.b, { archived: true })
  await fixture.addSession(IDS.c, { archived: false })
  await fixture.addSession(IDS.d, { archived: true })
  fixture.make()
  return fixture
}

export function stateFor(fixture, root = fixture.root) {
  return statePathsForRoot(root)
}

export async function writePreparedJournal(fixture, sessionId, overrides = {}) {
  const paths = stateFor(fixture)
  const journal = new JournalStore(paths)
  const record = {
    version: 1,
    opId: overrides.opId ?? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    sessionId,
    root: fixture.root,
    projectDirName: fixture.projectDirName,
    sessionDirName: sessionId,
    createdAt: 1_700_000_000_000,
    ...overrides,
  }
  await journal.write(record)
  return { journal, paths, record }
}
