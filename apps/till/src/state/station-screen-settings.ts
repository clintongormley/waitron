import type { DeviceStationScreen } from "../api/kitchen-api.js";
import { kitchenDeviceStorageKey, type ColumnScope } from "./kitchen-columns.js";
import { localStorageOrNull } from "./local-storage.js";

export type StationRole = "control" | "watch" | "off";

type Station = DeviceStationScreen["stations"][number];

export interface StationChoice {
  station: Station;
  role: StationRole;
}

export class StationScreenSettings {
  #key: string | null = null;
  #roles = new Map<string, StationRole>();

  resolve(scope: ColumnScope | null, stations: Station[], canControl: boolean): StationChoice[] {
    const key = scope === null ? null : kitchenDeviceStorageKey("stationSettings", scope);
    if (key !== this.#key) {
      this.#key = key;
      this.#roles = this.#read();
    }
    const fallback = canControl ? "control" : "watch";
    const choices = stations
      .filter((station) => station.available || (station.switchedOff && station.queue.length > 0))
      .map((station): StationChoice => {
        const role = this.#roles.get(station.id) ?? fallback;
        return { station, role: !canControl && role === "control" ? fallback : role };
      });
    if (choices.length > 0 && choices.every(({ role }) => role === "off"))
      choices[0]!.role = fallback;
    const next = new Map(choices.map(({ station, role }) => [station.id, role]));
    if (
      next.size !== this.#roles.size ||
      choices.some(({ station, role }) => this.#roles.get(station.id) !== role)
    ) {
      this.#roles = next;
      this.#save();
    }
    return choices;
  }

  choose(id: string, role: StationRole): void {
    if (!this.#roles.has(id)) return;
    if (
      role === "off" &&
      [...this.#roles].every(([other, value]) => other === id || value === "off")
    )
      return;
    this.#roles.set(id, role);
    this.#save();
  }

  #read(): Map<string, StationRole> {
    try {
      const saved = this.#key === null ? null : localStorageOrNull()?.getItem(this.#key);
      const entries: unknown = saved ? JSON.parse(saved) : [];
      if (!Array.isArray(entries)) return new Map();
      return new Map(
        entries.filter(
          (entry): entry is [string, StationRole] =>
            Array.isArray(entry) &&
            typeof entry[0] === "string" &&
            ["control", "watch", "off"].includes(entry[1]),
        ),
      );
    } catch {
      return new Map();
    }
  }

  #save(): void {
    if (this.#key === null) return;
    try {
      localStorageOrNull()?.setItem(this.#key, JSON.stringify([...this.#roles]));
    } catch {
      // The current screen still holds the choices.
    }
  }
}
