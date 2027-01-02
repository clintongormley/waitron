import { sql, type SQL } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import type { VerifactuClient } from "@waitron/verifactu";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedPendingEnvios } from "../test/drain-fixtures.js";
import { staticResolver } from "../test/write-path-fixtures.js";
import { DEFAULT_SKIP_RETRY_MS, drain } from "./drain.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

interface Step {
  id: number;
  parent: number;
  detail: string;
}

// With no connection a pass runs again and again, and the whole box waits while each query runs.
it("scans no table of records or bills, and finds what holds later records back once, with no connection", async () => {
  await seedPendingEnvios(suite.db, { count: 2 });
  const execute = vi.spyOn(suite.db, "execute");
  const offline = { submit: () => Promise.reject(new Error("offline")) };
  const deps = {
    db: suite.db,
    resolveClient: staticResolver(offline as unknown as VerifactuClient),
    skipRetryMs: DEFAULT_SKIP_RETRY_MS,
    environment: "production" as const,
  };
  // The first pass fails to send; the second finds nothing due and looks for the next time.
  for (let pass = 0; pass < 2; pass += 1) await drain(deps, new Date("2026-07-21T00:01:00Z"));
  const sent = execute.mock.calls.map(([query]) => query as SQL);
  execute.mockRestore();

  const plans = sent.map((query) => suite.db.all<Step>(sql`explain query plan ${query}`));
  const steps = plans.flat().map((step) => step.detail);
  const records = "r|e|earlier|prior|verifactu_records|verifactu_submissions";
  const bills = "s|ri|sales|returned_sale_bills|bill_advances|bill_payments";
  const scans = new RegExp(`^SCAN (${records}|${bills})\\b`);
  expect(steps.filter((step) => scans.test(step))).toEqual([]);

  const claims = plans.filter((plan) =>
    plan.some((step) => step.detail === "MATERIALIZE candidate"),
  );
  expect(claims).toHaveLength(1);
  const [claim] = claims;
  const readBy = (step: Step): string => {
    const parent = claim!.find((other) => other.id === step.parent);
    if (parent === undefined) return "the claim itself";
    return /^(MATERIALIZE|CORRELATED)/.exec(parent.detail)?.[0] ?? readBy(parent);
  };
  const reads = claim!.filter((step) => step.detail.startsWith("SEARCH earlier")).map(readBy);
  expect(new Set(reads)).toEqual(new Set(["MATERIALIZE"]));
});

it("sends nothing past a chain's first waiting record when a later one waits too", async () => {
  const { registroIds } = await seedPendingEnvios(suite.db, { count: 4 });
  const now = new Date("2026-07-21T00:01:00Z");
  const later = new Date("2026-07-21T00:30:00Z");
  await suite.db.execute(sql`
    update verifactu_submissions set proximo_intento_en = ${later.toISOString()}
    where registro_id in ${[registroIds[0], registroIds[2]]}
  `);
  const aeat = createFakeAeat({ serverNow: now });
  const deps = {
    db: suite.db,
    resolveClient: staticResolver(aeat.client()),
    skipRetryMs: DEFAULT_SKIP_RETRY_MS,
    environment: "production" as const,
  };

  expect((await drain(deps, now)).recordsSubmitted).toBe(0);
  expect((await drain(deps, later)).recordsSubmitted).toBe(4);
  expect(aeat.stored().map((record) => record.refExterna)).toEqual(registroIds);
});
