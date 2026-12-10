import { isBoxUnreachable, isNetworkFailure, type TillApi } from "../api/client.js";
import type { FloorZone, TableParty, TableState } from "../api/floor-api.js";
import { limited } from "./draft-request.js";
import { firstReadFailed, startFirstRead, type FirstReadView } from "./first-read.js";
import type { TablesRead } from "./floor-table-opening.js";
import { nextFloorMoment } from "./floor-today.js";

interface FloorReadHost {
  api(): TillApi;
  operatorSession(): number;
  isConnected(): boolean;
  routerOffline(): boolean;
  redraw(): void;
  tablesAnswered(number: number): void;
  setTables(tables: TableState[]): void;
  setZones(zones: FloorZone[]): void;
  keepAnsweredTables(tables: TableState[]): void;
  orderParty(): TableParty | null;
  activeTableId(): string | undefined;
  setOrderParty(party: TableParty): void;
}

export class FloorRead {
  #lastAnswer?: number;
  #offline = false;
  #poll?: AbortController;
  #retry?: object;

  #loaded = false;
  #floorZonesRead = 0;
  #zonesAnswered = false;
  #tablesRead = 0;
  #tablesApplied = 0;
  #tablesReadAt = 0;
  #tablesAnswered = false;
  #tablesJson = "[]";
  #failed = false;
  #firstView?: FirstReadView;
  #firstFloorRead?: { result: Promise<boolean>; cancel: () => void };

  constructor(
    private readonly limitMs: number,
    private readonly host: FloorReadHost,
  ) {}

  get loaded(): boolean {
    return this.#loaded;
  }

  get failed(): boolean {
    return this.#failed;
  }

  get tablesAnswered(): boolean {
    return this.#tablesAnswered;
  }

  get tablesReadAt(): number {
    return this.#tablesReadAt;
  }

  get latestStarted(): number {
    return this.#tablesRead;
  }

  get firstView(): FirstReadView | undefined {
    return this.#firstView;
  }

  get firstPending(): boolean {
    return this.#firstFloorRead !== undefined;
  }

  #setFailed(failed: boolean): void {
    if (failed === this.#failed) return;
    this.#failed = failed;
    this.host.redraw();
  }

  #setFirstView(view: FirstReadView | undefined): void {
    if (view === this.#firstView) return;
    this.#firstView = view;
    this.host.redraw();
  }

  beginOperator(): void {
    this.stopFirst();
    this.#loaded = false;
  }

  signedOut(): void {
    this.#loaded = false;
    this.#setFailed(false);
  }

  stopFirst(): void {
    this.#firstFloorRead?.cancel();
    this.#firstFloorRead = undefined;
    this.#setFirstView(undefined);
  }

  get offlineAt(): number | undefined {
    return this.#offline ? this.#lastAnswer : undefined;
  }

  get retrying(): boolean {
    return this.#retry !== undefined;
  }

  async retry(refresh: () => Promise<void>): Promise<void> {
    if (this.#retry !== undefined) return;
    const pending = (this.#retry = {});
    this.host.redraw();
    try {
      await refresh();
    } finally {
      if (this.#retry === pending) {
        this.#retry = undefined;
        this.host.redraw();
      }
    }
  }

  #answered(routerOffline: boolean): void {
    this.#lastAnswer = Date.now();
    this.#setOffline(routerOffline);
  }

  #noteConnectionFailure(error: unknown): void {
    if (isBoxUnreachable(error) || isNetworkFailure(error)) this.lostConnection();
  }

  lostConnection(): void {
    if (this.#lastAnswer !== undefined) this.#setOffline(true);
  }

  #setOffline(offline: boolean): void {
    if (offline === this.#offline) return;
    this.#offline = offline;
    this.host.redraw();
  }

  async poll(): Promise<void> {
    if (this.#poll !== undefined) return;
    const poll = new AbortController();
    this.#poll = poll;
    const limit = limited(this.limitMs, poll.signal);
    try {
      await this.refresh(limit.signal, poll.signal);
    } finally {
      limit.done();
      if (this.#poll === poll) this.#poll = undefined;
    }
  }

  reset(): void {
    this.#poll?.abort();
    this.#poll = undefined;
    this.#retry = undefined;
    this.#lastAnswer = undefined;
    this.#setOffline(false);
    this.stopFirst();
  }

  /** A full read reports its own outcome even when another read has set or cleared the failure. */
  async load(replaced: () => boolean = () => false, retry = false): Promise<boolean> {
    if (this.#firstFloorRead !== undefined && !retry) return this.#firstFloorRead.result;
    const session = this.host.operatorSession();
    const api = this.host.api();
    const left = () =>
      !this.host.isConnected() ||
      session !== this.host.operatorSession() ||
      api !== this.host.api() ||
      replaced();
    const zonesRead = ++this.#floorZonesRead;
    const tablesRead = this.startTablesRead();
    const apply = ([tables, zones]: [TableState[], FloorZone[]]) => {
      this.applyTables(tablesRead, tables);
      if (zonesRead === this.#floorZonesRead) this.#applyZones(zones);
      this.#loaded = true;
    };
    if (!this.#loaded) {
      this.#firstFloorRead?.cancel();
      if (retry || !firstReadFailed(this.#firstView)) this.#setFirstView("quiet");
      const attempt = startFirstRead(
        (signal) => Promise.all([api.getTablesState({ signal }), api.listZones({ signal })]),
        (stage) => {
          if (!left() && current === this.#firstFloorRead && !firstReadFailed(this.#firstView))
            this.#setFirstView(stage);
        },
        this.limitMs,
      );
      const current = {
        cancel: attempt.cancel,
        result: attempt.result
          .then((answer) => {
            if (!left() && current === this.#firstFloorRead) {
              apply(answer);
              this.#setFirstView(undefined);
            }
            return true;
          })
          .catch((error: unknown) => {
            if (!left() && current === this.#firstFloorRead)
              this.#setFirstView(
                isBoxUnreachable(error)
                  ? "box-unreachable"
                  : isNetworkFailure(error)
                    ? "unreachable"
                    : { failed: "first_read.failed" },
              );
            return false;
          })
          .finally(() => {
            if (current === this.#firstFloorRead) this.#firstFloorRead = undefined;
          }),
      };
      this.#firstFloorRead = current;
      return current.result;
    }
    try {
      const answer = await Promise.all([api.getTablesState(), api.listZones()]);
      if (!left()) apply(answer);
      return true;
    } catch {
      // Non-fatal: the last-known floor stays.
      if (!left()) this.#setFailed(true);
      return false;
    }
  }

  async refreshZones(): Promise<void> {
    const session = this.host.operatorSession();
    const read = ++this.#floorZonesRead;
    try {
      const zones = await this.host.api().listZones();
      if (session === this.host.operatorSession() && read === this.#floorZonesRead)
        this.#applyZones(zones);
    } catch {
      // A failed read must not erase the last known closure.
      if (session === this.host.operatorSession()) this.#setFailed(true);
    }
  }

  #applyZones(zones: FloorZone[]): void {
    this.host.setZones(zones);
    this.#zonesAnswered = true;
    if (this.#tablesAnswered) this.#setFailed(false);
  }

  /** Answers whether this read or a newer one has applied. A failure keeps the last floor. */
  readonly refresh = async (signal?: AbortSignal, cancelled?: AbortSignal): Promise<boolean> => {
    const read = this.startTablesRead();
    const session = this.host.operatorSession();
    const api = this.host.api();
    const current = () =>
      api === this.host.api() && session === this.host.operatorSession() && !cancelled?.aborted;
    try {
      const tables = await (signal === undefined
        ? api.getTablesState()
        : api.getTablesState({ signal }));
      if (current() && !signal?.aborted) this.applyTables(read, tables);
    } catch (error) {
      if (current() && read.number > this.#tablesApplied) {
        this.#noteConnectionFailure(error);
        this.#setFailed(true);
      }
    }
    return this.#tablesApplied >= read.number;
  };

  startTablesRead(): TablesRead {
    return { number: ++this.#tablesRead, startedAt: nextFloorMoment() };
  }

  /** A late poll never replaces an action's newer read. barFloor keeps only answered snapshots. */
  applyTables(read: TablesRead, tables: TableState[], answered = true): void {
    if (read.number <= this.#tablesApplied) return;
    this.#tablesApplied = read.number;
    this.#tablesReadAt = read.startedAt;
    this.#tablesAnswered = answered;
    if (answered && this.#zonesAnswered) this.#setFailed(false);
    if (answered) this.host.tablesAnswered(read.number);
    this.host.redraw();
    const json = JSON.stringify(tables);
    const changed = json !== this.#tablesJson;
    if (changed) {
      this.#tablesJson = json;
      this.host.setTables(tables);
    }
    if (answered) {
      this.#answered(this.host.routerOffline());
      this.host.keepAnsweredTables(tables);
    }
    if (!changed) return;
    const party = this.host.orderParty();
    const latest = tables.find((row) => row.id === this.host.activeTableId())?.party;
    if (
      party &&
      latest?.id === party.id &&
      latest.revision >= party.revision &&
      latest.kitchenNote.revision >= party.kitchenNote.revision
    )
      this.host.setOrderParty({
        ...party,
        outstanding: latest.outstanding,
        kitchenNote: latest.kitchenNote,
        unsentDrafts: latest.unsentDrafts,
      });
  }

  /** The order's occupancy can clear on failure while the bar keeps its last answered snapshot. */
  async reload(
    readTables: (api: TillApi) => Promise<TableState[]>,
    clearsOnFailure: () => boolean,
  ): Promise<void> {
    const read = this.startTablesRead();
    const session = this.host.operatorSession();
    const api = this.host.api();
    try {
      const tables = await readTables(api);
      if (session === this.host.operatorSession() && api === this.host.api())
        this.applyTables(read, tables);
    } catch (error) {
      if (
        session !== this.host.operatorSession() ||
        api !== this.host.api() ||
        read.number <= this.#tablesApplied
      )
        return;
      this.#noteConnectionFailure(error);
      if (clearsOnFailure()) {
        this.applyTables(read, [], false);
        this.#setFailed(true);
      }
    }
  }
}
