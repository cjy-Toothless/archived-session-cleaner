/** Thin owner-only adapter from the Connection channel to the cleaner. */

import { CleanupError, toRpcFailure } from './errors.js'
import { validateSessionId } from './path-safety.js'

/** @param {unknown} payload untrusted request payload. */
function readSessionId(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new CleanupError('invalid-request', 'The request payload must be an object')
  }
  const record = /** @type {Record<string, unknown>} */ (payload)
  const keys = Object.keys(record)
  if (keys.length !== 1 || keys[0] !== 'sessionId') {
    throw new CleanupError('invalid-request', 'The request payload must contain only sessionId')
  }
  return validateSessionId(record.sessionId)
}
/**
 * Build the handler passed to ctx.connection.rpc.handle. It never throws for
 * business or unexpected failures, and it authorizes every call independently.
 * @param {{ preview: Function, delete: Function }} cleaner host operation owner.
 * @param {{ logger?: any }} [options] diagnostics.
 */
export function createRpcHandler(cleaner, options = {}) {
  const logger = options.logger
  return async function handleArchivedSessionCleaner(endpoint, payload, signal, peer) {
    if (peer?.principal?.kind !== 'owner') return toRpcFailure(new CleanupError('forbidden'), logger)
    try {
      if (signal?.aborted) throw new CleanupError('cancelled')
      if (endpoint === 'preview') {
        const sessionId = readSessionId(payload)
        return { ok: true, value: await cleaner.preview(sessionId, { signal }) }
      }
      if (endpoint === 'delete') {
        const sessionId = readSessionId(payload)
        return { ok: true, value: await cleaner.delete(sessionId, { signal }) }
      }
      throw new CleanupError('invalid-request', 'Unknown operation')
    } catch (error) {
      return toRpcFailure(error, logger)
    }
  }
}
