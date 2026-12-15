import type { DeviceStationScreen } from "../api/kitchen-api.js";
import { kitchenDeviceStorageKey, type ColumnScope } from "./kitchen-columns.js";
import { localStorageOrNull } from "./local-storage.js";

export type StationRole = "control" | "watch" | "off";
export type StationLayout = "tabs" | "merged";

type Station = DeviceStationScreen["stations"][number];

export interface StationChoice {
  station: Station;
  role: StationRole;
}

export class StationScreenSettings {
  #key: string | null = null;
  #roles = new Map<string, StationRole>();
  layout: StationLayout = "tabs";
  selectedTab?: string;

  restoreView(deviceId: string | undefined, scope: ColumnScope | null): void {
    this.layout = readSetting(layoutKey(deviceId)) === "merged" ? "merged" : "tabs";
    this.selectedTab = readSetting(tabKey(scope)) ?? undefined;
  }

  chooseLayout(deviceId: string | undefined, layout: StationLayout): void {
    this.layout = layout;
    writeSetting(layoutKey(deviceId), layout);
  }

  chooseTab(scope: ColumnScope | null, id: string): void {
    this.selectedTab = id;
    writeSetting(tabKey(scope), id);
  }

  readFilters(choices: StationChoice[] | undefined): { control?: string[]; watch?: string[] } {
    if (choices === undefined) return {};
    const control = stationIds(choices, "control");
    const watch = stationIds(choices, "watch");
    // A nonempty watch filter asks the box to include related work for the profile's station set.
    return {
      control,
      watch: this.layout === "tabs" && control.length > 1 ? [...watch, ...control] : watch,
    };
  }

  resolve(scope: ColumnScope | null, stations: Station[], canControl: boolean): StationChoice[] {
    const key = scope === null ? null : kitchenDeviceStorageKey("stationSettings", scope);
    if (key !== this.#key) {
      this.#key = key;
      this.#roles = this.#read();
    }
    const fallback = canControl ? "control" : "watch";
    const offered = stations.filter((station) => station.available || station.switchedOff);
    const ids = new Set(offered.map(({ id }) => id));
    const saved = new Map([...this.#roles].filter(([id]) => ids.has(id)));
    if (saved.size !== this.#roles.size) {
      this.#roles = saved;
      this.#save();
    }
    const choices = offered
      .filter((station) => station.available || (station.switchedOff && station.queue.length > 0))
      .map((station): StationChoice => {
        const role = saved.get(station.id) ?? fallback;
        return { station, role: !canControl && role === "control" ? fallback : role };
      });
    if (choices.length > 0 && choices.every(({ role }) => role === "off"))
      choices[0]!.role = fallback;
    return choices;
  }

  choose(id: string, role: StationRole): void {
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

function readSetting(key: string | null): string | null {
  try {
    return key === null ? null : (localStorageOrNull()?.getItem(key) ?? null);
  } catch {
    return null;
  }
}

function writeSetting(key: string | null, value: string): void {
  if (key === null) return;
  try {
    localStorageOrNull()?.setItem(key, value);
  } catch {
    // The current screen still holds the choice.
  }
}

const layoutKey = (id?: string) => (id ? `waitron.stationScreenView.${id}` : null);
const tabKey = (scope: ColumnScope | null) => scope && kitchenDeviceStorageKey("stationTab", scope);

export function stationIds(choices: StationChoice[] | undefined, role: StationRole): string[] {
  return choices?.filter((choice) => choice.role === role).map(({ station }) => station.id) ?? [];
}
