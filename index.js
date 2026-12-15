/** Host half: owns the private RPC channel and the resumable archived-session cleaner. */

import { ArchivedSessionCleaner } from './src/cleaner.js'
import { CHANNEL } from './src/constants.js'
import { createResidentController } from './src/resident.js'
import { createRpcHandler } from './src/rpc.js'

export const name = 'archived-session-cleaner'
export const inject = ['connection', 'sessionPersistence', 'workspaceRegistry']

/**
 * Register a deletion service available only over its own authenticated channel.
 * @param {any} ctx Cordis context of this plugin.
 */
export function apply(ctx) {
  const residents = createResidentController(ctx)
  const cleaner = new ArchivedSessionCleaner({
    persistence: ctx.sessionPersistence,
    registry: ctx.workspaceRegistry,
    activity: sessionId => ctx.waterfall('workspace/session-activity', { sessionId }, () => Promise.resolve([])),
    residents,
    notifyRemoved: sessionId => { ctx.emit('api-session/removed', sessionId) },
    logger: ctx.logger,
  })
  const handler = createRpcHandler(cleaner, { logger: ctx.logger })
  ctx.effect(() => ctx.connection.rpc.handle(CHANNEL, handler), 'archived-session-cleaner: owner RPC channel')
  ctx.effect(() => () => cleaner.dispose(), 'archived-session-cleaner: coordinator disposal')
  void cleaner.recoverPending().catch((error) => {
    ctx.logger?.warn?.('archived-session-cleaner: startup recovery could not run: %s', error)
  })
}
