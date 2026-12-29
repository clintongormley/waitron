import type { AlertView } from "../api/servers-api.js";

type Arrival = Pick<AlertView, "key"> & Partial<Pick<AlertView, "code" | "params" | "since">>;

function arrivalKeys(alert: Arrival): string[] {
  // A changed list replaces this alert under a new key but keeps its time, and is not news.
  if (alert.code === "fiscal.reconcile_not_checked") return [`${alert.code}:${alert.since}`];
  const ids = alert.params?.billIds;
  return alert.code === "bill.overpaid" && Array.isArray(ids)
    ? ids.map((id: string) => `bill.overpaid:${id}`)
    : [alert.key];
}

/** The told alerts that `alerts` still holds, as they were told; one that lost part of what it told
 * is given as it is now. */
export function stillOpen<T extends Arrival>(told: readonly T[], alerts: readonly T[]): T[] {
  return told.flatMap((alert) => {
    const keys = arrivalKeys(alert);
    for (const now of alerts) {
      const left = arrivalKeys(now);
      if (keys.every((key) => left.includes(key))) return [alert];
      if (keys.some((key) => left.includes(key))) return [now];
    }
    return [];
  });
}

/** The first read raises nothing, so opening the dashboard does not pop up everything already open. */
export class AlertArrivals {
  #previous: ReadonlySet<string> | null = null;
  #hold: { reading: boolean } | null = null;

  /** Whether what has arrived is kept from being told. */
  get held(): boolean {
    return this.#hold !== null;
  }

  /** Holds what has arrived until `readAgain`, called once `change` has ended, brings a list: an
   * earlier list can hold an alert that `change` ends. */
  async holdUntil(change: Promise<unknown> | undefined, readAgain: () => void): Promise<void> {
    const hold = { reading: false };
    this.#hold = hold;
    await change;
    if (this.#hold !== hold) return;
    hold.reading = true;
    readAgain();
  }

  next<T extends Arrival>(alerts: readonly T[]): T[] {
    if (this.#hold?.reading) this.#hold = null;
    const previous = this.#previous;
    const current = new Set<string>();
    const arrivals = alerts.filter((alert) => {
      const keys = arrivalKeys(alert);
      for (const key of keys) current.add(key);
      return previous !== null && keys.some((key) => !previous.has(key));
    });
    this.#previous = current;
    return arrivals;
  }

  reset(): void {
    this.#hold = null;
    this.#previous = null;
  }
}
