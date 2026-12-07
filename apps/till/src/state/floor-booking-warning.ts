import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { TillApi } from "../api/client.js";
import type { FloorBookingWarning, TableState } from "../api/floor-api.js";
import type { FloorOtherJob } from "./floor-jobs.js";

export interface FloorBookingHost extends ReactiveControllerHost {
  api?: TillApi;
  canChangeToday: boolean;
  operatorSession: number;
}

interface WarningRead {
  guest?: FloorBookingWarning;
}

const warningKey = (table: TableState) => `${table.id}:${table.nextReservation?.time}`;

export class FloorBookingWarnings implements ReactiveController {
  #visible: readonly FloorOtherJob[] = [];
  #reads = new Map<string, WarningRead>();
  #api?: TillApi;
  #session?: number;

  constructor(private host: FloorBookingHost) {
    host.addController(this);
  }

  observe(rows: readonly FloorOtherJob[]): void {
    this.#visible = rows;
  }

  guest(table: TableState): FloorBookingWarning | undefined {
    if (this.#matchesHost()) return this.#reads.get(warningKey(table))?.guest;
  }

  clear(): void {
    this.#reads.clear();
  }

  hostDisconnected(): void {
    this.clear();
  }

  hostUpdated(): void {
    const rows = this.#visible;
    this.#visible = [];
    if (!this.#matchesHost()) this.clear();
    this.#api = this.host.api;
    this.#session = this.host.operatorSession;
    if (this.#api === undefined || !this.host.canChangeToday) return;

    const visible = new Set<string>();
    for (const { kind, table } of rows) {
      if (kind !== "reserved" || table.nextReservation?.due !== true) continue;
      const key = warningKey(table);
      visible.add(key);
      if (this.#reads.has(key)) continue;
      const read: WarningRead = {};
      this.#reads.set(key, read);
      void this.#load(this.#api, table.id, table.nextReservation.time, key, read);
    }
    for (const key of this.#reads.keys()) if (!visible.has(key)) this.#reads.delete(key);
  }

  #matchesHost(): boolean {
    return (
      this.host.canChangeToday &&
      this.#api === this.host.api &&
      this.#session === this.host.operatorSession
    );
  }

  async #load(api: TillApi, tableId: string, time: string, key: string, read: WarningRead) {
    try {
      const guest = await api.getDueBookingWarning(tableId, time);
      if (guest === null || !this.#matchesHost() || this.#reads.get(key) !== read) return;
      read.guest = guest;
      this.host.requestUpdate();
    } catch {
      // The time and table are already available from the floor read.
    }
  }
}
