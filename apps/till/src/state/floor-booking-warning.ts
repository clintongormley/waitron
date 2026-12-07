import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { TillApi } from "../api/client.js";
import type { FloorBookingSlot, FloorBookingWarning, TableState } from "../api/floor-api.js";
import type { FloorOtherJob } from "./floor-jobs.js";

export interface FloorBookingHost extends ReactiveControllerHost {
  api?: TillApi;
  tables: readonly TableState[];
  tablesReadAt: number;
  canChangeToday: boolean;
  operatorSession: number;
}

const warningKey = ({ tableId, time }: FloorBookingSlot) => `${tableId}:${time}`;

export class FloorBookingWarnings implements ReactiveController {
  #visible: readonly FloorOtherJob[] = [];
  #labels = new Map<string, FloorBookingWarning>();
  #api?: TillApi;
  #session?: number;
  #snapshotAt?: number;
  #keys = "";
  #request?: Promise<FloorBookingWarning[]>;

  constructor(private host: FloorBookingHost) {
    host.addController(this);
  }

  observe(rows: readonly FloorOtherJob[]): void {
    this.#visible = rows;
  }

  guest(table: TableState): FloorBookingWarning | undefined {
    if (this.#matchesHost() && table.nextReservation?.due)
      return this.#labels.get(warningKey({ tableId: table.id, time: table.nextReservation.time }));
  }

  hostDisconnected(): void {
    this.#labels.clear();
    this.#snapshotAt = undefined;
    this.#request = undefined;
  }

  hostUpdated(): void {
    const visible = this.#visible;
    this.#visible = [];
    if (!this.#matchesHost()) this.hostDisconnected();
    this.#api = this.host.api;
    this.#session = this.host.operatorSession;
    if (this.#api === undefined || !this.host.canChangeToday) return;

    const rows = visible.flatMap(({ kind, table }) =>
      kind === "reserved" && table.nextReservation?.due
        ? [{ tableId: table.id, time: table.nextReservation.time }]
        : [],
    );
    const keys = new Set(rows.map(warningKey));
    const signature = [...keys].sort().join(",");
    // An equal Floor answer keeps its array, even when the booking's private details changed.
    if (this.#snapshotAt === this.host.tablesReadAt && this.#keys === signature) return;
    this.#snapshotAt = this.host.tablesReadAt;
    this.#keys = signature;
    for (const key of this.#labels.keys()) if (!keys.has(key)) this.#labels.delete(key);
    this.#request = rows.length > 0 ? this.#api.getDueBookingWarnings(rows) : undefined;
    if (this.#request !== undefined) void this.#load(this.#request);
  }

  #matchesHost(): boolean {
    const { api, canChangeToday, operatorSession } = this.host;
    return canChangeToday && this.#api === api && this.#session === operatorSession;
  }

  async #load(request: Promise<FloorBookingWarning[]>): Promise<void> {
    try {
      const labels = await request;
      if (this.#matchesHost() && this.#request === request) {
        this.#labels = new Map(labels.map((label) => [warningKey(label), label]));
        this.host.requestUpdate();
      }
    } catch {
      // The next floor snapshot can retry without clearing the current labels.
    }
  }
}
