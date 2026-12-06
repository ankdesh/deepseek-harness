/** Shared browser access for deployments that serve one workspace to all clients. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-host-webserver'

/** Stable Cordis plugin name. */
export const name = 'web-shared-access'

/** Connection checks the request source before calling the provider. */
export const inject = ['connection', 'connection.authentication']

/**
 * Supply the same browser Peer to each admitted request and publish the plain entry URL.
 * @param ctx - plugin scope that owns the Peer and the provider registration.
 */
export function apply(ctx: Context): void {
  const peer = ctx.connection.createPeer({ principal: { kind: 'owner' } })
  ctx.connection.authentication.register({
    authenticate: () => peer,
  })
  ctx.on('webserver/entry-url', (baseUrl, entries) => {
    entries.push({ label: 'dsh web', url: baseUrl, open: true })
  })
}
