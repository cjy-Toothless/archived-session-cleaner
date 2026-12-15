/** Stable business failures returned to the browser without leaking host paths. */

import { ERROR_PREFIX } from './constants.js'

const PUBLIC_MESSAGES = Object.freeze({
  'forbidden': 'Only the local owner can delete a session.',
  'invalid-request': 'The deletion request is not valid.',
  'not-found': 'This session no longer exists.',
  'not-archived': 'Only archived sessions can be deleted.',
  'session-live': 'This session is still open. Close it before deleting it.',
  'session-busy': 'This session still has running work. Stop that work before deleting it.',
  'unsupported-storage': 'This session is not stored in the supported JSONL format.',
  'not-materialized': 'This session has no persisted log to delete.',
  'state-changed': 'The session changed before deletion started. Please try again.',
  'cleanup-conflict': 'The previous deletion needs attention before it can continue.',
  'cancelled': 'The deletion request was cancelled before it committed.',
  'cleanup-failed': 'The session could not be deleted completely. You can retry.',
  'internal': 'The session could not be deleted because of an unexpected host error.',
})

const RETRYABLE_CODES = new Set(['cleanup-failed', 'internal'])

/** A failure whose code controls the localized message and retry affordance in the client. */
export class CleanupError extends Error {
  /**
   * @param {keyof typeof PUBLIC_MESSAGES} code stable public error code.
   * @param {string} [message] internal diagnostic message.
   * @param {{ cause?: unknown, retryable?: boolean }} [options] error options.
   */
  constructor(code, message = PUBLIC_MESSAGES[code] ?? PUBLIC_MESSAGES.internal, options = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'CleanupError'
    this.code = Object.hasOwn(PUBLIC_MESSAGES, code) ? code : 'internal'
    this.retryable = options.retryable ?? RETRYABLE_CODES.has(this.code)
  }
}
/** @param {unknown} error @returns {error is CleanupError} */
export function isCleanupError(error) {
  return error instanceof CleanupError
}

/**
 * Convert any thrown value into the only error shape sent over the private channel.
 * @param {unknown} error failure caught at the RPC boundary.
 * @param {{ warn?: (...args: unknown[]) => void } | undefined} logger host logger.
 * @returns {{ ok: false, error: { code: string, message: string, details: { retryable: boolean } } }}
 */
export function toRpcFailure(error, logger) {
  if (isCleanupError(error)) {
    return {
      ok: false,
      error: {
        code: ERROR_PREFIX + error.code,
        message: PUBLIC_MESSAGES[error.code],
        details: { retryable: error.retryable },
      },
    }
  }
  try {
    logger?.warn?.('archived-session-cleaner: unexpected failure: %s', error instanceof Error ? error.stack ?? error.message : String(error))
  } catch {
    // Logging must never turn a handled failure into a rejected RPC.
  }
  return {
    ok: false,
    error: {
      code: ERROR_PREFIX + 'internal',
      message: PUBLIC_MESSAGES.internal,
      details: { retryable: true },
    },
  }
}
