import assert from 'node:assert/strict'
import test from 'node:test'
import { createResidentController } from '../src/resident.js'

const META = Symbol.for('cordis.effect')
const ID = 'session-11111111-1111-4111-8111-111111111111'

function effect(label, action) {
  const fn = async () => { await action() }
  fn[META] = { label, children: [] }
  return fn
}

function makeContext({ resident = true, effects = [], registry = true } = {}) {
  const agents = new Map(resident ? [[ID, { id: ID }]] : [])
  const sessions = new Map(resident ? [[ID, { id: ID }]] : [])
  const raw = {
    get(name) {
      if (name === 'agents') return agents
      if (name === 'sessions') return sessions
      return undefined
    },
  }
  if (registry) {
    raw.registry = {
      _internal: new Map([[function SessionController() {}, {
        fibers: [{ _disposables: effects }],
      }]]),
    }
  }
  return { ctx: raw, agents, sessions }
}

test('releases only the exact pinned lifecycle and verifies both registries are clear', async () => {
  const calls = []
  const { ctx, agents, sessions } = makeContext({
    effects: [
      effect('agentLoop.lifecycle(session-other)', async () => { calls.push('other') }),
      effect(`agentLoop.lifecycle(${ID})`, async () => {
        calls.push(ID)
        agents.delete(ID)
        sessions.delete(ID)
      }),
      effect(`agentLoop.scope(${ID})`, async () => { calls.push('scope-only') }),
    ],
  })
  const controller = createResidentController(ctx)
  assert.equal(controller.isResident(ID), true)
  assert.equal(controller.canEvict(ID), true)
  await controller.evict(ID)
  assert.deepEqual(calls, [ID])
  assert.equal(controller.isResident(ID), false)
  await controller.evict(ID)
  assert.deepEqual(calls, [ID], 'a cold session is a no-op')
})
test('an absent, ambiguous or structurally unavailable lifecycle fails closed', async (t) => {
  let calls = 0
  for (const [name, effects, registry] of [
    ['no pinned label', [effect('agentLoop.lifecycle(session-other)', async () => { calls++ })], true],
    ['duplicate lifecycles', [
      effect(`agentLoop.lifecycle(${ID})`, async () => { calls++ }),
      effect(`agentLoop.lifecycle(${ID})`, async () => { calls++ }),
    ], true],
    ['no accessible registry', [], false],
  ]) {
    await t.test(name, async () => {
      const { ctx } = makeContext({ effects, registry })
      const controller = createResidentController(ctx)
      assert.equal(controller.isResident(ID), true)
      assert.equal(controller.canEvict(ID), false)
      await assert.rejects(controller.evict(ID), e => e.code === 'session-live' && e.retryable === false)
    })
  }
  assert.equal(calls, 0)
})

test('teardown rejection and a lifecycle that leaves residents behind are reportable retryable failures', async () => {
  const throwing = makeContext({ effects: [effect(`agentLoop.lifecycle(${ID})`, async () => { throw new Error('quiescence failed') })] })
  await assert.rejects(createResidentController(throwing.ctx).evict(ID), e => e.code === 'cleanup-failed' && e.retryable === true)

  const stuck = makeContext({ effects: [effect(`agentLoop.lifecycle(${ID})`, async () => {})] })
  await assert.rejects(createResidentController(stuck.ctx).evict(ID), e => e.code === 'cleanup-failed' && e.retryable === true)
})

test('a cold session is evictable without any registry internals', async () => {
  const { ctx } = makeContext({ resident: false, registry: false })
  const controller = createResidentController(ctx)
  assert.equal(controller.isResident(ID), false)
  assert.equal(controller.canEvict(ID), true)
  await controller.evict(ID)
})
