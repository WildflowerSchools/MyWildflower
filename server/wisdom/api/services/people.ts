// Who an author is in the MyWildflower network, so a resource's author can link to their profile.
// The host app supplies the lookup; without one (tests, a bare Library) nothing is linked.

type Lookup = (name: string) => Promise<number | null>;
let lookup: Lookup | null = null;
const cache = new Map<string, { id: number | null; at: number }>();

export function setPersonLookup(fn: Lookup | null): void { lookup = fn; cache.clear(); }

/** The network profile id of the one person with this name, or null when there is none or more than one. */
export async function personIdFor(name: string | null | undefined): Promise<number | null> {
  const key = (name ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!lookup || !key) return null;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.id;
  let id: number | null = null;
  try { id = await lookup(key); } catch { id = null; }
  cache.set(key, { id, at: Date.now() });
  return id;
}
