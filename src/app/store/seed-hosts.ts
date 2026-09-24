/**
 * Hosts where destructive test setup may run: the local dev and `vite preview`
 * servers the browser tests use. Every `?seed=` corpus (and the persistence
 * harness's `?seed=1`) begins by replacing the whole database, so on a real
 * deployment such a link must never be able to erase someone's data.
 *
 * Its own module so the developer harness can share it without pulling the
 * seed corpora into a chunk shared with the application.
 */

const SEED_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

/** True only on a loopback host, where destructive test setup is allowed. */
export function seedAllowedOn(hostname: string): boolean {
  return SEED_HOSTS.has(hostname);
}
