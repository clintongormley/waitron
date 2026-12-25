import type { CustomerSearchList } from "./customer-search-list.js";
import type { JobDefinition } from "./job-runner.js";

const LONGEST_WAIT_MS = 10 * 60_000;

export function customerSearchJob(deps: {
  list: Pick<CustomerSearchList, "tables" | "refresh" | "close">;
  isPrimary: () => boolean;
}): JobDefinition {
  return {
    name: "customer.search",
    applies: deps.isPrimary,
    wakeOn: deps.list.tables,
    minSleepMs: 1_000,
    maxSleepMs: LONGEST_WAIT_MS,
    backoff: { firstMs: 5_000, maxMs: LONGEST_WAIT_MS },
    async pass({ signal }) {
      await deps.list.refresh(signal);
      return { nextDueAt: null };
    },
    onStop: async () => deps.list.close(),
  };
}
