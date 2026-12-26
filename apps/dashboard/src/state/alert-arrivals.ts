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

/** The first read raises nothing, so opening the dashboard does not pop up everything already open. */
export class AlertArrivals {
  #previous: ReadonlySet<string> | null = null;

  next<T extends Arrival>(alerts: readonly T[]): T[] {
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
    this.#previous = null;
  }
}
