// A few seconds of memory for lookups every request repeats (who is signed in, their menus).
// The middleware, the layout and the page each check the account, and every query is a round trip to Supabase
// (~85 ms from the store PC), so one page view used to spend half a second on the same two lookups.
// Kept on globalThis so the middleware and page bundles share it; saves that change accounts clear it at once.

type Entry = { at: number; ttl: number; value: Promise<unknown> };
const g = globalThis as unknown as { __shortCache?: Map<string, Entry> };
const store = () => (g.__shortCache ??= new Map());

/** The value for key, loaded at most once per ttlMs. A failed load is not kept. */
export function shortCached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const m = store();
  const now = Date.now();
  const hit = m.get(key);
  if (hit && now - hit.at < hit.ttl) return hit.value as Promise<T>;
  if (m.size > 500) for (const [k, e] of m) if (now - e.at >= e.ttl) m.delete(k);
  const value = load();
  m.set(key, { at: now, ttl: ttlMs, value });
  value.catch(() => {
    if (m.get(key)?.value === value) m.delete(key);
  });
  return value;
}

/** Forget every cached value whose key starts with prefix. */
export function forgetShortCached(prefix: string) {
  const m = store();
  for (const k of [...m.keys()]) if (k.startsWith(prefix)) m.delete(k);
}
