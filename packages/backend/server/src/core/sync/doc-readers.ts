// EclipSes: doc updates and awareness only reach the browsers that may read
// the doc. Upstream sends every update of a workspace to every socket in the
// workspace room, so the pages of one brand (closed to the members of the
// other brands by the brand access) still reached their browsers. The root
// doc and the data tables (db$…) stay shared with the whole workspace.

/** Docs every member of the workspace keeps receiving. */
export function isWorkspaceSharedDoc(spaceId: string, docId: string) {
  return docId === spaceId || docId.startsWith('db$');
}

/**
 * Short-lived cache of "user can read doc", so a burst of updates does not
 * check the permissions of every socket again. Grant changes clear the
 * workspace; anything else (roles, policies) expires with the TTL.
 */
export class DocReadCache {
  private readonly entries = new Map<
    string,
    { value: Promise<boolean>; at: number }
  >();

  constructor(
    private readonly ttlMs = 15_000,
    private readonly maxEntries = 20_000
  ) {}

  get(
    spaceId: string,
    docId: string,
    userId: string,
    load: () => Promise<boolean>,
    now = Date.now()
  ): Promise<boolean> {
    const key = `${spaceId}\u0000${docId}\u0000${userId}`;
    const hit = this.entries.get(key);
    if (hit && now - hit.at < this.ttlMs) return hit.value;

    if (this.entries.size >= this.maxEntries) this.entries.clear();
    const value = load().catch(() => {
      // a failed check is not cached: deny now, ask again next time
      this.entries.delete(key);
      return false;
    });
    this.entries.set(key, { value, at: now });
    return value;
  }

  clearWorkspace(spaceId: string) {
    const prefix = `${spaceId}\u0000`;
    for (const key of this.entries.keys()) {
      if (key.startsWith(prefix)) this.entries.delete(key);
    }
  }

  get size() {
    return this.entries.size;
  }
}

/**
 * Runs tasks one after the other per key (a doc), so the updates of a doc
 * keep their order even though deciding who receives them is async.
 */
export class KeyedSerialQueue {
  private readonly tails = new Map<string, Promise<void>>();

  run(key: string, task: () => Promise<void>) {
    const previous = this.tails.get(key) ?? Promise.resolve();
    const next = previous.then(task, task);
    const tail = next.catch(() => {});
    this.tails.set(key, tail);
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return next;
  }

  get pending() {
    return this.tails.size;
  }
}
