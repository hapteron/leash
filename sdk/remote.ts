/** Keys in another process. This is a file of its own, because it needs sockets, which browsers do not have. */
import { Remote as Shared } from 'hapteron/remote'

/**
 * The same as `Remote` of Hapteron, but every request gets a signature of its own. Otherwise requests that wait at the same time
 * share one, and the chain cannot check that.
 */
export const Remote = {
  /** The key that a hapterond keeps under this name. */
  open: (socket: string, name: string): Promise<Shared> => Shared.open(socket, name, { alone: true }),
  /** The names and authorities of all keys that it keeps. */
  keys: (socket: string): Promise<Map<string, Uint8Array>> => Shared.keys(socket),
}
