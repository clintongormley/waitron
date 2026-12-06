import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import { liveGate } from "./live-gate.js";
import type { MenuStateAnswer } from "../api/menu-api.js";

function keepOpenMoved(
  next: MenuStateAnswer["service"]["keepOpen"],
  current: MenuStateAnswer["service"]["keepOpen"] | undefined,
): boolean {
  return (
    next?.periodId !== current?.periodId ||
    next?.periodName !== current?.periodName ||
    next?.endsAt !== current?.endsAt ||
    next?.running !== current?.running
  );
}

function nextPeriodMoved(
  next: MenuStateAnswer["service"]["nextPeriod"],
  current: MenuStateAnswer["service"]["nextPeriod"],
): boolean {
  // A missing next period and a null one both read as undefined here.
  return (
    next?.name !== current?.name ||
    next?.startsAt !== current?.startsAt ||
    next?.endsAt !== current?.endsAt
  );
}

/** Whether a polled service differs from the one the till holds, so its offers are read again. */
export function menuServiceChanged(
  next: MenuStateAnswer["service"],
  current: MenuStateAnswer["service"] | null,
): boolean {
  return (
    next.open !== current?.open ||
    next.zoneOpen !== current?.zoneOpen ||
    next.periodName !== current?.periodName ||
    next.periodOccurrenceKey !== current?.periodOccurrenceKey ||
    next.closedZoneName !== current?.closedZoneName ||
    keepOpenMoved(next.keepOpen, current?.keepOpen) ||
    nextPeriodMoved(next.nextPeriod, current?.nextPeriod)
  );
}

/** How often a signed-in till reads its zones' menu state (plan decision D11). */
const POLL_MS = 15_000;

/**
 * How long a read may stay out before it is cancelled: longer than {@link POLL_MS}, so a slow
 * server's answer still lands, and due well before the tick after next.
 */
const READ_LIMIT_MS = 25_000;

export interface MenuStatePollOptions {
  live?(): TillLiveConnection | undefined;
  read(zoneId: string, signal: AbortSignal): Promise<MenuStateAnswer>;
  /** The zones whose offers the till holds now, read afresh at every tick. */
  zones(): readonly string[];
  onState(zoneId: string, state: MenuStateAnswer): void;
  onTick?(signal: AbortSignal): void | Promise<void>;
}

/**
 * Reads each zone's live menu versions, and what cannot be sold now, every {@link POLL_MS},
 * between {@link start} and {@link stop}. A `session.required` answer stops it as a sign-out does.
 * It makes no activity of its own: a till's inactivity is counted from pointer and key presses.
 */
export class MenuStatePoll {
  readonly #options: MenuStatePollOptions;
  #timer?: { stop(): void };
  readonly #reads = new Set<AbortController>();
  #tickRead?: AbortController;
  #requested = 0;
  /** Per zone, the newest request whose answer has been reported. */
  readonly #applied = new Map<string, number>();

  constructor(options: MenuStatePollOptions) {
    this.#options = options;
  }

  get running(): boolean {
    return this.#timer !== undefined;
  }

  start(): void {
    if (this.#timer === undefined)
      this.#timer = liveGate(this.#options.live?.(), {
        types: TILL_LIVE_TYPES.menu!,
        intervalMs: POLL_MS,
        run: () => this.#tick(),
        quietWhileConnected: false,
      });
  }

  readNow(zoneId: string): Promise<void> {
    return this.running ? this.#readZone(zoneId, ++this.#requested) : Promise.resolve();
  }

  stop(): void {
    this.#timer?.stop();
    this.#timer = undefined;
    for (const read of this.#reads) read.abort();
    this.#reads.clear();
  }

  refreshContext(): void {
    if (this.running && this.#options.onTick && !this.#tickRead) void this.#readTick();
  }

  #tick(): void {
    this.refreshContext();
    for (const zoneId of this.#options.zones()) void this.#readZone(zoneId, ++this.#requested);
  }

  async #readTick(): Promise<void> {
    const read = new AbortController();
    const release = () => {
      clearTimeout(limit);
      this.#reads.delete(read);
      if (this.#tickRead === read) this.#tickRead = undefined;
    };
    const limit = setTimeout(() => read.abort(), READ_LIMIT_MS);
    read.signal.addEventListener("abort", release, { once: true });
    this.#tickRead = read;
    this.#reads.add(read);
    try {
      await this.#options.onTick!(read.signal);
    } catch (error) {
      if (
        !read.signal.aborted &&
        this.#tickRead === read &&
        (error as { code?: string } | undefined)?.code === "session.required"
      )
        this.stop();
    } finally {
      read.signal.removeEventListener("abort", release);
      release();
    }
  }

  async #readZone(zoneId: string, request: number): Promise<void> {
    const read = new AbortController();
    const limit = setTimeout(() => read.abort(), READ_LIMIT_MS);
    this.#reads.add(read);
    try {
      const state = await this.#options.read(zoneId, read.signal);
      if (read.signal.aborted || request < (this.#applied.get(zoneId) ?? 0)) return;
      this.#applied.set(zoneId, request);
      this.#options.onState(zoneId, state);
    } catch (error) {
      if (read.signal.aborted || request < (this.#applied.get(zoneId) ?? 0)) return;
      if ((error as { code?: string } | undefined)?.code === "session.required") this.stop();
    } finally {
      clearTimeout(limit);
      this.#reads.delete(read);
    }
  }
}
