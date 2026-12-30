import { READ_LIMIT_MS } from "../api/till-request.js";
import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import { liveGate } from "./live-gate.js";
import type { DeviceEquipment } from "../api/device-session-api.js";

/** How often a till or handheld reads its equipment. */
const POLL_MS = 15_000;

/** `T` is what a read answers: the equipment, or the equipment with whatever the caller needs to
 * judge how fresh it is. */
export interface EquipmentPollOptions<T = DeviceEquipment> {
  live?(): TillLiveConnection | undefined;
  read(signal: AbortSignal): Promise<T>;
  onEquipment(equipment: T): void;
  /** Called when the poll stops on `device.unauthorized`. */
  onRefused?(): void;
}

/**
 * Reads the device's equipment every {@link POLL_MS}, between {@link start} and {@link stop}. The
 * read needs the device, not a session, so it stops on `device.unauthorized`: the device was
 * switched off or this browser no longer proves it. It makes no activity of its own: a till's
 * inactivity is counted from pointer and key presses.
 */
export class EquipmentPoll<T = DeviceEquipment> {
  readonly #options: EquipmentPollOptions<T>;
  #timer?: { stop(): void };
  readonly #reads = new Set<AbortController>();
  #requested = 0;
  #applied = 0;

  constructor(options: EquipmentPollOptions<T>) {
    this.#options = options;
  }

  get running(): boolean {
    return this.#timer !== undefined;
  }

  start(immediate = false, refreshIfUp = true): void {
    if (this.#timer !== undefined) return;
    const live = this.#options.live?.();
    this.#timer = liveGate(live, {
      types: TILL_LIVE_TYPES.equipment!,
      intervalMs: POLL_MS,
      run: () => void this.#read(++this.#requested),
      quietWhileConnected: false,
      refreshIfUp,
    });
    if (immediate && !live?.up) this.refresh();
  }

  refresh(): void {
    if (this.running) void this.#read(++this.#requested);
  }

  stop(): void {
    this.#timer?.stop();
    this.#timer = undefined;
    this.cancelReads();
  }

  cancelReads(): void {
    for (const read of this.#reads) read.abort();
    this.#reads.clear();
  }

  async #read(request: number): Promise<void> {
    const read = new AbortController();
    const limit = setTimeout(() => read.abort(), READ_LIMIT_MS);
    this.#reads.add(read);
    try {
      const equipment = await this.#options.read(read.signal);
      if (read.signal.aborted || request < this.#applied) return;
      this.#applied = request;
      this.#options.onEquipment(equipment);
    } catch (error) {
      if (read.signal.aborted || request < this.#applied) return;
      if ((error as { code?: string } | undefined)?.code === "device.unauthorized") {
        this.stop();
        this.#options.onRefused?.();
      }
    } finally {
      clearTimeout(limit);
      this.#reads.delete(read);
    }
  }
}
