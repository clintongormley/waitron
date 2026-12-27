import { HARDWARE_UNITS, decimal } from "@waitron/shared";
import type { ReactiveControllerHost } from "lit";
import type { MadeHereItem } from "../api/client.js";
import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import { queuedLiveRefresh } from "./live-gate.js";
import { currentVenueMode } from "./venue-mode.js";

export function watchMakeNow(live: TillLiveConnection, run: () => Promise<void>): { stop(): void } {
  return queuedLiveRefresh(live, { types: TILL_LIVE_TYPES.makeNow!, run });
}

export class MakeNowController {
  readonly #host: ReactiveControllerHost;
  #source?: string | symbol;
  #items: MadeHereItem[] = [];
  #unconfirmedItems: MadeHereItem[] = [];

  constructor(host: ReactiveControllerHost) {
    this.#host = host;
  }

  get source(): string | symbol | undefined {
    return this.#source;
  }

  get items(): MadeHereItem[] {
    if (this.#unconfirmedItems.length === 0) return this.#items;
    return [
      ...this.#items,
      ...this.#unconfirmedItems.filter(
        (item) => !this.#items.some((saved) => saved.lineId === item.lineId),
      ),
    ];
  }

  selectDevice(source: string | symbol | undefined): void {
    if (this.#source === source) return;
    // The first confirmation keeps visible instructions, but only the device's own items are saved.
    this.#unconfirmedItems =
      typeof this.#source === "symbol" && typeof source === "string" ? this.#items : [];
    this.#source = source;
    this.#replaceItems(typeof source === "string" ? this.#read(source) : []);
  }

  #replaceItems(items: MadeHereItem[]): void {
    this.#items = items;
    this.#host.requestUpdate();
  }

  /** Devices keep their ids when a practice venue goes live, and its list must not follow them. */
  #key(deviceId: string): string {
    const mode = currentVenueMode();
    return `waitron.makeNow.${mode === undefined ? "" : `${mode}.`}${deviceId}`;
  }

  #save(deviceId: string, items: MadeHereItem[]): void {
    const key = this.#key(deviceId);
    try {
      if (items.length === 0) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(items));
    } catch {
      /* Site data may be blocked; the on-screen list remains in memory. */
    }
  }

  #read(deviceId: string): MadeHereItem[] {
    try {
      const stored = localStorage.getItem(this.#key(deviceId));
      const parsed: unknown = stored === null ? [] : JSON.parse(stored);
      if (!Array.isArray(parsed)) return [];
      const textMap = (value: unknown): value is Record<string, string> =>
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value) &&
        Object.values(value).every((part) => typeof part === "string");
      const plainDecimal = (value: string): boolean => {
        try {
          decimal(value);
          return true;
        } catch {
          return false;
        }
      };
      const readableUnit = (row: object, amount: string): boolean =>
        !("hardwareUnit" in row) ||
        (HARDWARE_UNITS.some((code) => code === row.hardwareUnit) && plainDecimal(amount));
      const optionSnapshot = (value: unknown): boolean =>
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value) &&
        "listName" in value &&
        textMap(value.listName) &&
        "listCustomerName" in value &&
        (value.listCustomerName === null || textMap(value.listCustomerName)) &&
        "listKitchenName" in value &&
        (value.listKitchenName === null || typeof value.listKitchenName === "string") &&
        "labelName" in value &&
        textMap(value.labelName) &&
        "labelCustomerName" in value &&
        (value.labelCustomerName === null || textMap(value.labelCustomerName)) &&
        "labelKitchenName" in value &&
        (value.labelKitchenName === null || typeof value.labelKitchenName === "string");
      return parsed.filter(
        (item): item is MadeHereItem =>
          typeof item === "object" &&
          item !== null &&
          typeof item.lineId === "string" &&
          typeof item.name === "string" &&
          typeof item.quantity === "string" &&
          typeof item.soldInEach === "boolean" &&
          (item.unitName === null || textMap(item.unitName)) &&
          readableUnit(item, item.quantity) &&
          Array.isArray(item.optionSnapshots) &&
          item.optionSnapshots.every(optionSnapshot) &&
          Array.isArray(item.extras) &&
          item.extras.every(
            (extra: unknown) =>
              typeof extra === "object" &&
              extra !== null &&
              "name" in extra &&
              typeof extra.name === "string" &&
              "quantity" in extra &&
              typeof extra.quantity === "string" &&
              "unitName" in extra &&
              (extra.unitName === null || textMap(extra.unitName)) &&
              ("amountPerDish" in extra
                ? typeof extra.amountPerDish === "string" &&
                  readableUnit(extra, extra.amountPerDish)
                : readableUnit(extra, "0")) &&
              "soldInEach" in extra &&
              typeof extra.soldInEach === "boolean" &&
              "perDish" in extra &&
              typeof extra.perDish === "number",
          ) &&
          (item.note === null || typeof item.note === "string"),
      );
    } catch {
      return [];
    }
  }

  readonly receive = (items: MadeHereItem[], source: string | symbol): void => {
    const visible = source === this.#source;
    const existing = visible
      ? this.#items
      : typeof source === "string"
        ? this.#read(source)
        : undefined;
    if (existing === undefined) return;
    const seen = new Set(existing.map((item) => item.lineId));
    const added: MadeHereItem[] = [];
    for (const item of items) {
      if (seen.has(item.lineId)) continue;
      seen.add(item.lineId);
      added.push(item);
    }
    const updated = [...existing, ...added];
    if (visible) this.#replaceItems(updated);
    if (typeof source === "string") this.#save(source, updated);
  };

  readonly dismiss = (): void => {
    this.#unconfirmedItems = [];
    this.#saveVisible([]);
  };

  #saveVisible(items: MadeHereItem[]): void {
    this.#replaceItems(items);
    if (typeof this.#source === "string") this.#save(this.#source, items);
  }

  async refreshCancellations(
    device: string,
    read: (items: readonly MadeHereItem[]) => Promise<string[]>,
    current: () => boolean,
  ): Promise<void> {
    const asked = this.items;
    if (this.#source !== device || asked.length === 0) return;
    const ids = await read(asked).catch(() => []);
    if (ids.length === 0 || this.#source !== device || !current()) return;
    const cancelledIds = new Set(ids);
    const cancelled = new Set(asked.filter(({ lineId }) => cancelledIds.has(lineId)));
    this.#unconfirmedItems = this.#unconfirmedItems.filter((item) => !cancelled.has(item));
    this.#saveVisible(this.#items.filter((item) => !cancelled.has(item)));
  }
}
