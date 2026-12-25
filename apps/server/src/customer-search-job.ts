import { getCountryPack } from "@waitron/country-packs";
import { readTaxpayer, withTransaction, type Database } from "@waitron/db";
import type { ModuleSearchSource } from "@waitron/module";
import { codeOf, type Logger } from "@waitron/server-kit";
import { createCustomerSearchList, type CustomerSearchList } from "./customer-search-list.js";
import type { JobDefinition, JobRunner } from "./job-runner.js";

const LONGEST_WAIT_MS = 10 * 60_000;

/** The venue's list, which `customerSearchJob` still has to build. */
export async function venueCustomerSearch(deps: {
  db: Database;
  moduleSources: readonly ModuleSearchSource[];
  runner: Pick<JobRunner, "wake">;
  log: Logger;
}): Promise<CustomerSearchList> {
  const { db, moduleSources, runner, log } = deps;
  const country = (await withTransaction(db, readTaxpayer))?.country;
  return createCustomerSearchList({
    db,
    moduleSources,
    callingCode:
      country === undefined ? undefined : getCountryPack(country)?.telephone?.callingCode,
    searchFailed: (error) => {
      log("error", "customer_search.failed", { errorCode: codeOf(error) });
      runner.wake("customer.search");
    },
  });
}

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
