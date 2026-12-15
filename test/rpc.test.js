import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import test from 'node:test'
import { createRpcHandler } from '../src/rpc.js'
import { createDefaultFixture, IDS, stateFor } from './helpers.js'

const owner = { principal: { kind: 'owner' } }
const apiPeer = { principal: { kind: 'api', id: 'remote-client' } }

test('owner RPC exposes only preview and delete with the strict sessionId shape', async (t) => {
  const f = await createDefaultFixture(t)
  const handler = createRpcHandler(f.cleaner, { logger: f.logger })
  const preview = await handler('preview', { sessionId: IDS.a }, new AbortController().signal, owner)
  assert.equal(preview.ok, true)
  assert.equal(preview.value.sessionId, IDS.a)
  const deleted = await handler('delete', { sessionId: IDS.a }, new AbortController().signal, owner)
  assert.deepEqual(deleted, { ok: true, value: { sessionId: IDS.a, resumed: false } })
  assert.deepEqual(f.registry.archivedSessionIds, [IDS.b, IDS.d])
})

test('non-owner peers, malformed bodies, unknown methods and aborts are rejected before mutation', async (t) => {
  const f = await createDefaultFixture(t)
  const handler = createRpcHandler(f.cleaner, { logger: f.logger })
  const signal = new AbortController().signal
  for (const [name, payload, peer, endpoint] of [
    ['remote peer', { sessionId: IDS.a }, apiPeer, 'delete'],
    ['missing peer', { sessionId: IDS.a }, undefined, 'delete'],
    ['array payload', [IDS.a], owner, 'delete'],
    ['null payload', null, owner, 'preview'],
    ['string payload', IDS.a, owner, 'delete'],
    ['extra key', { sessionId: IDS.a, force: true }, owner, 'delete'],
    ['missing key', {}, owner, 'preview'],
    ['unknown key', { sessionId: IDS.a, title: 'x' }, owner, 'preview'],
    ['non-string id', { sessionId: 7 }, owner, 'delete'],
    ['empty id', { sessionId: '' }, owner, 'delete'],
    ['control char', { sessionId: 'x\u0000y' }, owner, 'delete'],
    ['unknown endpoint', { sessionId: IDS.a }, owner, 'execute'],
  ]) {
    const result = await handler(endpoint, payload, signal, peer)
    assert.equal(result.ok, false, name)
    assert.equal(result.error.code, 'archived-session-cleaner/' + (name === 'remote peer' || name === 'missing peer' ? 'forbidden' : 'invalid-request'), name)
    assert.equal(result.error.details.retryable, false, name)
  }
  const aborted = new AbortController()
  aborted.abort()
  const cancelled = await handler('delete', { sessionId: IDS.a }, aborted.signal, owner)
  assert.equal(cancelled.ok, false)
  assert.equal(cancelled.error.code, 'archived-session-cleaner/cancelled')
  assert.equal(f.calls.length, 0)
  assert.deepEqual(await readdir(stateFor(f).journalsDir).catch(() => []), [])
  assert.deepEqual(f.registry.archivedSessionIds, [IDS.a, IDS.b, IDS.d])
})

test('business failures are stable and retryable only when recovery is meaningful', async (t) => {
  const f = await createDefaultFixture(t)
  const handler = createRpcHandler(f.cleaner, { logger: f.logger })
  const signal = new AbortController().signal
  const unarchived = await handler('delete', { sessionId: IDS.c }, signal, owner)
  assert.equal(unarchived.error.code, 'archived-session-cleaner/not-archived')
  assert.equal(unarchived.error.details.retryable, false)
  f.activity = async () => [{ kind: 'job', items: [{ id: 'j1' }] }]
  f.cleaner = f.make()
  const busyHandler = createRpcHandler(f.cleaner, { logger: f.logger })
  const result = await busyHandler('preview', { sessionId: IDS.a }, signal, owner)
  assert.equal(result.ok, false)
  assert.equal(result.error.code, 'archived-session-cleaner/session-busy')
  assert.equal(result.error.message.includes('C:'), false)
  assert.equal(f.calls.length, 0)
  assert.equal(result.error.details.retryable, false)
})
