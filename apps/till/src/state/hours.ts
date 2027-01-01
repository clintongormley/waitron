import { READ_LIMIT_MS } from "../api/till-request.js";
import { ownBalanceMonth, type HoursSelection } from "@waitron/workforce/attendance-contract";
import type { MyShift, PersonHours } from "../api/attendance-api.js";
import type { TillApi } from "../api/client.js";
import { watchFirstRead, type FirstReadStage } from "./first-read.js";

export interface HoursSnapshot {
  view: PersonHours | null;
  shifts?: MyShift[];
  reading: boolean;
  firstRead?: FirstReadStage;
  readError: { code: string; params?: Record<string, unknown> } | null;
}
type HoursReader = Pick<TillApi, "getHours" | "listMyShifts">;
const empty = (): HoursSnapshot => ({ view: null, reading: false, readError: null });
function sameSelection(a: HoursSelection, b: HoursSelection): boolean {
  return a.kind === b.kind && a.date === b.date;
}
function failure(error: unknown): NonNullable<HoursSnapshot["readError"]> {
  if (error === null || typeof error !== "object") return { code: "attendance.read_failed" };
  // The client spreads the refusal's params onto what it throws, beside `code` and `status`.
  const { code, ...params } = error as Record<string, unknown>;
  delete params.status;
  if (typeof code !== "string") return { code: "attendance.read_failed" };
  return Object.keys(params).length === 0 ? { code } : { code, params };
}
export class HoursController {
  #snapshot = empty();
  #personId: string | null = null;
  #selection: HoursSelection = { kind: "week" };
  #version = 0;
  #totalsOpen = false;
  setTotalsOpen(open: boolean) {
    this.#totalsOpen = open;
    if (open) void this.refresh();
  }
  #request?: AbortController;
  constructor(
    private readonly api: HoursReader,
    private readonly changed: (snapshot: HoursSnapshot) => void,
  ) {}
  #publish(): void {
    this.changed({ ...this.#snapshot });
  }
  stop(): void {
    ++this.#version;
    this.#request?.abort();
    this.#request = undefined;
    this.#personId = null;
    this.#totalsOpen = false;
    this.#snapshot = empty();
    this.#publish();
  }
  async start(personId: string, selection: HoursSelection): Promise<void> {
    this.stop();
    this.#personId = personId;
    await this.select(selection);
  }
  async select(selection: HoursSelection): Promise<void> {
    if (!sameSelection(selection, this.#selection)) {
      this.#totalsOpen = false;
      this.#snapshot = empty();
    }
    this.#selection = { ...selection };
    await this.refresh();
  }
  async refresh(): Promise<void> {
    if (this.#personId === null) return;
    const version = ++this.#version;
    this.#request?.abort();
    const personId = this.#personId,
      selection = { ...this.#selection };
    const request = new AbortController();
    this.#request = request;
    const current = () => version === this.#version;
    const { view: previous, shifts, readError: failed } = this.#snapshot;
    this.#snapshot = {
      view: failed ? null : previous,
      ...(shifts && { shifts }),
      readError: null,
      reading: true,
    };
    this.#publish();
    if (!current()) return;
    let abort!: () => void;
    const aborted = new Promise<never>((_resolve, reject) => {
      abort = () => reject(new DOMException("Hours read stopped or timed out", "AbortError"));
      request.signal.addEventListener("abort", abort, { once: true });
    });
    const stopWatching = this.#snapshot.view
      ? undefined
      : watchFirstRead((firstRead) => {
          if (!current()) return;
          this.#snapshot = { ...this.#snapshot, firstRead };
          this.#publish();
        });
    const timer = setTimeout(() => request.abort(), READ_LIMIT_MS);
    try {
      const view = await Promise.race([
        this.api.getHours(selection, {
          signal: request.signal,
          ...(this.#totalsOpen && { tips: true }),
        }),
        aborted,
      ]);
      if (!current()) return;
      if (
        view.personId !== personId ||
        view.totals.personId !== personId ||
        view.totals.month.month !== ownBalanceMonth(view) ||
        !sameSelection(view.selection, selection)
      )
        throw new TypeError("Hours belongs to another selection");
      const samePeriod =
        previous?.period.start === view.period.start && previous.period.end === view.period.end;
      this.#snapshot = {
        view,
        ...(samePeriod && shifts && { shifts }),
        reading: false,
        readError: null,
      };
    } catch (error) {
      if (!current()) return;
      this.#totalsOpen = false;
      this.#snapshot = {
        view: previous,
        ...(shifts && { shifts }),
        reading: false,
        readError: failure(error),
      };
    } finally {
      stopWatching?.();
      clearTimeout(timer);
      request.signal.removeEventListener("abort", abort);
    }
    if (!current()) return;
    this.#publish();
    const { view, readError } = this.#snapshot;
    if (view && !readError && current()) void this.#readRota(view, request.signal);
  }
  async #readRota(view: PersonHours, hoursSignal: AbortSignal): Promise<void> {
    const signal = AbortSignal.any([hoursSignal, AbortSignal.timeout(READ_LIMIT_MS)]);
    try {
      const shifts = await this.api.listMyShifts(view.period.start, view.period.end, { signal });
      if (hoursSignal.aborted) return;
      if (signal.aborted) this.#clearRota();
      else {
        this.#snapshot = { ...this.#snapshot, shifts };
        this.#publish();
      }
    } catch {
      if (!hoursSignal.aborted) this.#clearRota();
    }
  }
  #clearRota(): void {
    if (!this.#snapshot.shifts) return;
    delete this.#snapshot.shifts;
    this.#publish();
  }
}
