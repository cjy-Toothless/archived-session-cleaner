/**
 * Version-pinned adapter for releasing one quiescent, archived resident Agent.
 *
 * The supported DSH 0.3.0-rc.3 keeps a Web-resumed Agent alive after its
 * Session is archived. Its public Agent registry exposes no per-Agent release
 * method, and AgentHandle belongs to its creator, but AgentLoop registers the
 * exact teardown as a labeled SessionController effect:
 * `agentLoop.lifecycle(<sessionId>)`. Disposing that one effect runs the normal
 * AgentLoop teardown (quiescence, scope unwind, write-handle drain/close,
 * registry detach, ownership untrack). This adapter fails closed when the
 * pinned shape is absent or ambiguous; it never touches another lifecycle.
 */

import { CleanupError } from './errors.js'

const ORIGINAL = Symbol.for('cordis.original')
const EFFECT_META = Symbol.for('cordis.effect')

/** @param {unknown} value possibly traced Cordis value. */
function raw(value) {
  return value && typeof value === 'object' && ORIGINAL in value ? value[ORIGINAL] : value
}
/**
 * Build the lifecycle adapter from the owning plugin context.
 * @param {any} ctx Host plugin context.
 * @param {(sessionId: string) => string} labelFor lifecycle effect label.
 */
export function createResidentController(ctx, labelFor = sessionId => `agentLoop.lifecycle(${sessionId})`) {
  const rawCtx = raw(ctx)

  function findLifecycleEffects(sessionId) {
    const matches = new Set()
    const registry = raw(rawCtx.registry)
    const internal = registry?._internal
    if (internal === null || internal === undefined || typeof internal[Symbol.iterator] !== 'function') return matches
    const wanted = labelFor(sessionId)
    for (const runtime of internal.values()) {
      const fibers = runtime?.fibers
      if (fibers === null || fibers === undefined || typeof fibers[Symbol.iterator] !== 'function') continue
      for (const candidate of fibers) {
        const fiber = raw(candidate)
        const disposables = fiber?._disposables
        if (disposables === null || disposables === undefined || typeof disposables[Symbol.iterator] !== 'function') continue
        for (const effect of disposables) {
          if (typeof effect !== 'function') continue
          const meta = effect[EFFECT_META]
          if (meta?.label === wanted) matches.add(effect)
        }
      }
    }
    return matches
  }

  function isResident(sessionId) {
    return rawCtx.get('agents')?.get(sessionId) !== undefined || rawCtx.get('sessions')?.get(sessionId) !== undefined
  }

  return {
    isResident,

    /**
     * Whether the pinned lifecycle can release this resident without guessing.
     * @param {string} sessionId validated session id.
     */
    canEvict(sessionId) {
      if (!isResident(sessionId)) return true
      return findLifecycleEffects(sessionId).size === 1
    },

    /**
     * Release one idle resident Agent through its own lifecycle. A cold session
     * is a no-op. Ambiguous or failed teardown rejects before any file is moved.
     * @param {string} sessionId validated session id.
     */
    async evict(sessionId) {
      if (!isResident(sessionId)) return
      const matches = findLifecycleEffects(sessionId)
      if (matches.size !== 1) {
        throw new CleanupError(
          'session-live',
          `Expected one pinned AgentLoop lifecycle for ${sessionId}, found ${matches.size}`,
        )
      }
      const [disposeLifecycle] = matches
      try {
        await disposeLifecycle()
      } catch (error) {
        throw new CleanupError('cleanup-failed', 'The resident Agent could not be released', { cause: error, retryable: true })
      }
      if (isResident(sessionId)) {
        throw new CleanupError('cleanup-failed', 'The resident Agent lifecycle did not leave both registries', { retryable: true })
      }
    },
  }
}
