import { READ_LIMIT_MS } from "../api/till-request.js";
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
    next.hasPublishedMenu !== current?.hasPublishedMenu ||
    next.zoneOpen !== current?.zoneOpen ||
    next.periodName !== current?.periodName ||
    next.periodOccurrenceKey !== current?.periodOccurrenceKey ||
    next.closedZoneName !== current?.closedZoneName ||
    next.closedOrder?.occurrenceKey !== current.closedOrder?.occurrenceKey ||
    next.closedOrder?.mainMenuId !== current.closedOrder?.mainMenuId ||
    next.closedOrder?.menuIds.length !== current.closedOrder?.menuIds.length ||
    next.closedOrder?.menuIds.some((id, i) => id !== current.closedOrder?.menuIds[i]) ||
    keepOpenMoved(next.keepOpen, current?.keepOpen) ||
    nextPeriodMoved(next.nextPeriod, current?.nextPeriod)
  );
}

/** How often a signed-in till reads its zones' menu state (plan decision D11). */
const POLL_MS = 15_000;

export interface MenuStatePollOptions {
  live?(): TillLiveConnection | undefined;
  read(zoneId: string, signal: AbortSignal): Promise<MenuStateAnswer>;
  /** The zones whose offers the till holds now, read afresh at every tick. */
  zones(): readonly string[];
  onState(zoneId: string, state: MenuStateAnswer): void;
  onTick?(signal: AbortSignal): void | Promise<void>;
}

interface ContextRead {
  controller: AbortController;
  done: Promise<void>;
  finish(): void;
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
  #tickRead?: ContextRead;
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

  refreshContext(): Promise<void> {
    if (!this.running || !this.#options.onTick) return Promise.resolve();
    if (this.#tickRead) return this.#tickRead.done;
    let finish!: () => void;
    const done = new Promise<void>((resolve) => (finish = resolve));
    const read = { controller: new AbortController(), done, finish };
    this.#tickRead = read;
    void this.#readTick(read);
    return done;
  }

  #tick(): void {
    void this.refreshContext();
    for (const zoneId of this.#options.zones()) void this.#readZone(zoneId, ++this.#requested);
  }

  async #readTick(read: ContextRead): Promise<void> {
    const { controller, finish } = read;
    const release = () => {
      clearTimeout(limit);
      this.#reads.delete(controller);
      if (this.#tickRead === read) this.#tickRead = undefined;
      finish();
    };
    const limit = setTimeout(() => controller.abort(), READ_LIMIT_MS);
    controller.signal.addEventListener("abort", release, { once: true });
    this.#reads.add(controller);
    try {
      await this.#options.onTick!(controller.signal);
    } catch (error) {
      if (
        !controller.signal.aborted &&
        this.#tickRead === read &&
        (error as { code?: string } | undefined)?.code === "session.required"
      )
        this.stop();
    } finally {
      controller.signal.removeEventListener("abort", release);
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
