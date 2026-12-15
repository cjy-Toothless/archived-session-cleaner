import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const registered = []
let loaderDefinition = null
globalThis.window = { __ModuleLoader__: { load(definition) { loaderDefinition = definition } } }
globalThis.document = { addEventListener() {}, removeEventListener() {} }
await import('../client.js')
globalThis.window = undefined

const fakeReact = {
  createElement(type, props, ...children) {
    return { type, props: { ...(props ?? {}), children } }
  },
  Fragment: 'Fragment',
  useSyncExternalStore: () => { throw new Error('rendering is covered by the live desktop verification') },
  useEffect: () => {},
  useRef: () => ({ current: null }),
  useId: () => 'id',
}

async function mount(t, callRpc) {
  let dictionaries = null
  let disposeState = null
  const cleanups = []
  const ctx = {
    connection: { rpc: { call: callRpc } },
    locale: {
      register(ns, values) {
        dictionaries = { ns, values }
        return () => {}
      },
    },
    effect(fn) {
      const disposer = fn()
      if (typeof disposer === 'function') cleanups.push(disposer)
    },
    slots: {
      inject(name, callback) { callback() },
      register(options, component) {
        registered.push({ options, component })
        return () => {}
      },
    },
  }
  assert.equal(loaderDefinition.id, packageJson.name)
  const plugin = loaderDefinition.factory(name => {
    assert.equal(name, 'react')
    return fakeReact
  })
  assert.deepEqual(plugin.inject, ['slots', 'locale', 'connection'])
  const before = registered.length
  plugin.apply(ctx)
  t.after(() => {
    for (const dispose of cleanups) dispose()
  })
  const created = registered.slice(before)
  const menu = created.find(entry => entry.options.name === 'sidebar.workspaces.session.menu.item')
  const overlay = created.find(entry => entry.options.name === 'shell.overlay')
  assert.ok(menu)
  assert.ok(overlay)
  const menuElement = menu.component({
    sessionId: 'session-a', displayTitle: '测试会话', useWorkspaces: () => true, useMenuOpenState: () => [false, () => {}], t: key => key,
  })
  const overlayElement = overlay.component({ t: key => key })
  return {
    controller: menuElement.props.controller,
    overlayController: overlayElement.props.controller,
    dictionaries,
    menu,
    overlay,
  }
}

const tick = async (turns = 6) => {
  for (let i = 0; i < turns; i++) await Promise.resolve()
}

test('browser factory registers both public slots with locale and matching dictionaries', async (t) => {
  const mounted = await mount(t, async () => ({ ok: true, value: {} }))
  assert.equal(mounted.dictionaries.ns, 'archivedSessionCleaner')
  const { zh, en } = mounted.dictionaries.values
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  for (const key of Object.keys(zh)) {
    assert.ok(zh[key].length > 0, `zh.${key}`)
    assert.ok(en[key].length > 0, `en.${key}`)
    const placeholders = value => [...value.matchAll(/\{[a-z]+\}/g)].map(match => match[0]).sort()
    assert.deepEqual(placeholders(zh[key]), placeholders(en[key]), `placeholder mismatch in ${key}`)
  }
  for (const code of ['forbidden', 'invalid-request', 'not-found', 'not-archived', 'session-live', 'session-busy', 'unsupported-storage', 'not-materialized', 'state-changed', 'cleanup-conflict', 'cleanup-failed', 'cancelled', 'unavailable', 'internal']) {
    assert.equal(typeof zh[`errors.${code}`], 'string')
    assert.equal(typeof en[`errors.${code}`], 'string')
  }
  assert.equal(mounted.menu.options.locale, 'archivedSessionCleaner')
  assert.equal(mounted.overlay.options.locale, 'archivedSessionCleaner')
  assert.equal(mounted.menu.options.id, 'archived-session-cleaner.delete')
  assert.equal(mounted.overlay.options.id, 'archived-session-cleaner.overlay')
  assert.equal(mounted.overlay.options.order > 0, true)
  assert.doesNotMatch(zh['dialog.warningHistory'], /关联索引/)
  assert.doesNotMatch(en['dialog.warningHistory'], /associated indexes/)
  assert.doesNotMatch(zh['errors.cleanup-failed'], /继续/)
  assert.doesNotMatch(en['errors.cleanup-failed'], /resumes unfinished/)
  assert.match(source, /aria-describedby': `\$\{descriptionId\} \$\{detailsId\}`/)
  assert.match(source, /phase === 'error' && state\.retryKind === 'preview' \? 'asc-button' : 'asc-button asc-danger-button'/)
})

test('client controller previews strictly by id, confirms once, closes, and raises a success toast', async (t) => {
  const calls = []
  let resolveDelete
  const deleteGate = new Promise(resolve => { resolveDelete = resolve })
  const mounted = await mount(t, async (channel, endpoint, payload, signal) => {
    calls.push({ channel, endpoint, payload, aborted: signal.aborted })
    if (endpoint === 'preview') return { ok: true, value: { sessionId: payload.sessionId, createdAt: 1_789, resumable: false } }
    await deleteGate
    return { ok: true, value: { sessionId: payload.sessionId, resumed: false } }
  })
  const c = mounted.controller
  c.open('session-a', '测试会话')
  await tick()
  assert.equal(c.getSnapshot().phase, 'ready')
  assert.equal(c.getSnapshot().meta.createdAt, 1_789)
  assert.deepEqual(calls[0].payload, { sessionId: 'session-a' })
  assert.equal(calls[0].channel, '/archived-session-cleaner')
  c.confirm()
  assert.equal(c.getSnapshot().phase, 'deleting')
  c.close()
  assert.equal(c.getSnapshot().open, true, 'busy confirmation cannot be dismissed')
  c.confirm()
  await tick()
  assert.equal(calls.filter(call => call.endpoint === 'delete').length, 1, 'repeated confirmation is ignored while deleting')
  resolveDelete()
  await tick(10)
  assert.equal(c.getSnapshot().open, false)
  assert.equal(c.getSnapshot().toast.title, '测试会话')
  assert.deepEqual(calls[1].payload, { sessionId: 'session-a' })
  c.dismissToast(c.getSnapshot().toast.id)
  assert.equal(c.getSnapshot().toast, null)
})

test('client maps business, transport and unknown failures without showing host messages', async (t) => {
  const responses = [
    { ok: false, error: { code: 'archived-session-cleaner/session-busy', message: 'C:\\secret', details: { retryable: false } } },
    { ok: false, error: { code: 'some-other-plugin/code', message: 'stack', details: { retryable: false } } },
    new Error('offline'),
    { ok: false, error: { code: 'archived-session-cleaner/cleanup-failed', message: 'disk', details: { retryable: true } } },
  ]
  let index = 0
  const calls = []
  const mounted = await mount(t, async (channel, endpoint, payload) => {
    calls.push({ channel, endpoint, payload })
    const next = responses[index++]
    if (next instanceof Error) throw next
    return next
  })
  const c = mounted.controller
  c.open('session-a', '')
  await tick()
  assert.equal(c.getSnapshot().phase, 'error')
  assert.deepEqual(c.getSnapshot().error, { code: 'session-busy', retryable: false })
  assert.equal(c.getSnapshot().retryKind, 'preview')
  c.close()
  c.open('session-a', '')
  await tick()
  assert.deepEqual(c.getSnapshot().error, { code: 'internal', retryable: false })
  c.close()
  c.open('session-a', '')
  await tick()
  assert.deepEqual(c.getSnapshot().error, { code: 'unavailable', retryable: true })
  c.retry()
  await tick()
  assert.equal(c.getSnapshot().phase, 'error', 'a retryable preview failure does not confirm deletion')
  assert.ok(calls.every(call => call.endpoint === 'preview'))
  c.close()
})

test('client retry after a committed-but-failed delete resumes, while a failed preflight retries only preview', async (t) => {
  let previewCount = 0
  const calls = []
  const mounted = await mount(t, async (channel, endpoint, payload) => {
    calls.push(endpoint)
    if (endpoint === 'preview') {
      previewCount++
      if (previewCount === 1) return { ok: false, error: { code: 'archived-session-cleaner/cleanup-failed', message: 'x', details: { retryable: true } } }
      return { ok: true, value: { sessionId: payload.sessionId, createdAt: null, resumable: true } }
    }
    return { ok: false, error: { code: 'archived-session-cleaner/cleanup-failed', message: 'busy', details: { retryable: true } } }
  })
  const c = mounted.controller
  c.open('session-a', '')
  await tick()
  assert.equal(c.getSnapshot().error.retryable, true)
  c.retry()
  await tick()
  assert.equal(c.getSnapshot().phase, 'ready')
  assert.equal(c.getSnapshot().meta.resumable, true)
  c.confirm()
  await tick()
  assert.equal(c.getSnapshot().phase, 'error')
  assert.equal(c.getSnapshot().retryKind, 'delete')
  assert.equal(c.getSnapshot().error.retryable, true)
  assert.deepEqual(calls, ['preview', 'preview', 'delete'])
  c.close()
})

test('client only sends the fixed channel, endpoint names and sessionId fields', () => {
  assert.match(source, /const CHANNEL = '\/archived-session-cleaner'/)
  assert.match(source, /request\('preview', \{ sessionId: snapshot\.sessionId \}/)
  assert.match(source, /request\('delete', \{ sessionId: snapshot\.sessionId \}/)
  assert.doesNotMatch(source, /document\.body|document\.head|appendChild|outerHTML|innerHTML|dangerouslySetInnerHTML/)
  assert.doesNotMatch(source, /@deepseek-ai\/dsh-client-ui-primitives|require\(['"]@deepseek-ai\//)
})
