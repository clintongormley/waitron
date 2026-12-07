import type { ResourceIdentity } from "@waitron/shared";
export type { ResourceIdentity } from "@waitron/shared";

export interface ResourceQuery<T> {
  key: string;
  dependencies: readonly ResourceIdentity[];
  read: () => Promise<T>;
  refreshMs?: number;
  quietWhileConnected?: boolean;
}

export interface ResourceSnapshot<T> {
  value: T | undefined;
  error: unknown;
  loading: boolean;
  status: "pending" | "ready" | "error";
}

export interface ObservedResource<T> {
  readonly snapshot: ResourceSnapshot<T>;
  unsubscribe(): void;
}

interface Entry {
  query: ResourceQuery<unknown>;
  snapshot: ResourceSnapshot<unknown>;
  listeners: Set<() => void>;
  dirty: boolean;
  retryOnFailure: boolean;
  scheduled: boolean;
  active: boolean;
  timer?: ReturnType<typeof setInterval>;
  waiters: (() => void)[];
}

/** Session-owned snapshots shared by mounted observers. A key identifies one read contract, including
 * its parameters, dependencies and refresh interval; every observer of that key shares its first read. */
export class LiveData {
  #entries = new Map<string, Entry>();
  #paused = false;
  #connected = false;
  #interestListeners = new Set<() => void>();

  get interests(): ResourceIdentity[] {
    return [...this.#interests().values()];
  }

  get interestKeys(): string[] {
    return [...this.#interests().keys()].sort();
  }

  #interests(): Map<string, ResourceIdentity> {
    const interests = new Map<string, ResourceIdentity>();
    for (const entry of this.#entries.values()) {
      for (const identity of entry.query.dependencies)
        interests.set(JSON.stringify(identity), identity);
    }
    return interests;
  }

  subscribeToInterests(changed: () => void): () => void {
    this.#interestListeners.add(changed);
    return () => {
      this.#interestListeners.delete(changed);
    };
  }

  #interestsChanged(): void {
    for (const listener of this.#interestListeners) listener();
  }

  observe<T>(query: ResourceQuery<T>, changed: () => void): ObservedResource<T> {
    let entry = this.#entries.get(query.key);
    if (entry === undefined) {
      entry = {
        query,
        snapshot: { value: undefined, error: undefined, loading: false, status: "pending" },
        listeners: new Set(),
        dirty: true,
        retryOnFailure: false,
        scheduled: false,
        active: true,
        waiters: [],
      };
      this.#entries.set(query.key, entry);
      this.#interestsChanged();
      if (query.refreshMs !== undefined) {
        const timed = entry;
        timed.timer = setInterval(() => {
          if (this.#connected && timed.query.quietWhileConnected) return;
          timed.dirty = true;
          this.#schedule(timed);
        }, query.refreshMs);
      }
    }
    const held = entry;
    // Each observation owns its subscription, even when two observations share a callback.
    const listener = (): void => changed();
    held.listeners.add(listener);
    this.#schedule(held);
    return {
      get snapshot() {
        return held.snapshot as ResourceSnapshot<T>;
      },
      unsubscribe: () => {
        held.listeners.delete(listener);
        if (held.listeners.size === 0) {
          held.active = false;
          clearInterval(held.timer);
          this.#release(held);
          if (this.#entries.get(query.key) === held) {
            this.#entries.delete(query.key);
            this.#interestsChanged();
          }
        }
      },
    };
  }

  pause(): void {
    this.#paused = true;
  }

  get connected(): boolean {
    return this.#connected;
  }

  setConnected(up: boolean): void {
    this.#connected = up;
  }

  resume(): boolean {
    const paused = this.#paused;
    this.#paused = false;
    return paused;
  }

  refresh(): void {
    for (const entry of this.#entries.values()) {
      entry.dirty = true;
      this.#schedule(entry);
    }
  }

  clear(): void {
    const entries = [...this.#entries.values()];
    this.#entries.clear();
    this.#interestsChanged();
    for (const entry of entries) {
      entry.active = false;
      clearInterval(entry.timer);
      entry.snapshot = { value: undefined, error: undefined, loading: false, status: "pending" };
      for (const listener of entry.listeners) listener();
      entry.listeners.clear();
      this.#release(entry);
    }
  }

  /** Waits for each key separately: not at all if it is not observed or has no read due or in
   * flight; otherwise until one of its reads ends, after its observers have been told the answer or
   * failure, with no further read due then, or until it is no longer observed. A paused read keeps
   * it waiting. A key already done is not watched again, so another read of it can be in flight
   * when this resolves. */
  settled(keys: readonly string[]): Promise<void> {
    return Promise.all(
      keys.map((key) => {
        const entry = this.#entries.get(key);
        if (entry === undefined || this.#idle(entry)) return undefined;
        return new Promise<void>((resolve) => entry.waiters.push(resolve));
      }),
    ).then(() => undefined);
  }

  #idle(entry: Entry): boolean {
    return !entry.active || (!entry.dirty && !entry.scheduled && !entry.snapshot.loading);
  }

  #release(entry: Entry): void {
    const waiters = entry.waiters;
    entry.waiters = [];
    for (const resolve of waiters) resolve();
  }

  invalidate(resources: readonly ResourceIdentity[]): void {
    for (const entry of this.#entries.values()) {
      if (
        entry.query.dependencies.some((dependency) =>
          resources.some(
            (resource) =>
              dependency.type === resource.type &&
              (dependency.id === undefined ||
                resource.id === undefined ||
                dependency.id === resource.id),
          ),
        )
      ) {
        entry.dirty = true;
        this.#schedule(entry);
      }
    }
  }

  /** Bring reads up to date from what changed while no stream was open; failed reads are read again. */
  catchUp(missed: readonly ResourceIdentity[]): void {
    this.invalidate(missed);
    for (const entry of this.#entries.values()) {
      if (entry.snapshot.loading) {
        entry.retryOnFailure = true;
        continue;
      }
      if (entry.snapshot.status !== "error") continue;
      entry.dirty = true;
      this.#schedule(entry);
    }
  }

  #schedule(entry: Entry): void {
    if (this.#paused || !entry.active || !entry.dirty || entry.scheduled || entry.snapshot.loading)
      return;
    entry.scheduled = true;
    queueMicrotask(() => {
      entry.scheduled = false;
      if (entry.active && !this.#paused) void this.#read(entry);
    });
  }

  async #read(entry: Entry): Promise<void> {
    entry.dirty = false;
    entry.snapshot = { ...entry.snapshot, loading: true };
    for (const listener of entry.listeners) listener();
    try {
      const value = await entry.query.read();
      if (!entry.active) return;
      entry.snapshot = { value, error: undefined, loading: false, status: "ready" };
    } catch (error) {
      if (!entry.active) return;
      entry.snapshot = { ...entry.snapshot, error, loading: false, status: "error" };
      entry.dirty ||= entry.retryOnFailure;
    }
    entry.retryOnFailure = false;
    for (const listener of entry.listeners) listener();
    this.#schedule(entry);
    if (this.#idle(entry)) this.#release(entry);
  }
}
