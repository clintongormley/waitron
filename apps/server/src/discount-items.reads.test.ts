import { and, asc, eq, isNull } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { workingOrderLines } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import {
  billWith,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";
import { send } from "./testing/bill-venue.js";
import { discountItemsRequest, previewOf } from "./testing/discount-items.js";
import "./errors.js";

// How often one several-dish request works out the bill's held discounts and reads them, both
// through `@waitron/adjustments`, so a mock of that package counts every one.
const calls = vi.hoisted(() => new Map<string, number>());
vi.mock("@waitron/adjustments", async (original) => {
  const real = await original<typeof import("@waitron/adjustments")>();
  const counted =
    <A extends unknown[], R>(name: string, fn: (...args: A) => R) =>
    (...args: A): R => {
      calls.set(name, (calls.get(name) ?? 0) + 1);
      return fn(...args);
    };
  return {
    ...real,
    workOutBillDiscounts: counted("workOutBillDiscounts", real.workOutBillDiscounts),
    readPendingDiscounts: counted("readPendingDiscounts", real.readPendingDiscounts),
  };
});

const COUNTED = ["workOutBillDiscounts", "readPendingDiscounts"];
const DISHES = 20;
/** Two for each dish, two for the request. */
const BOUND = 2 * DISHES + 2;

let venue: AdjustmentVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
  },
});

async function dishIds(billId: string) {
  const rows = await venue.db
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(
      and(eq(workingOrderLines.workingOrderId, billId), isNull(workingOrderLines.parentLineId)),
    )
    .orderBy(asc(workingOrderLines.lineNo));
  return rows.map(({ id }) => id);
}

const BILLS: Record<string, RoundLine[]> = {
  "separate dishes": Array.from({ length: DISHES }, (_, at) => ({
    name: at % 2 === 0 ? "Soup" : "Pizza",
  })),
  "one line's portions, each named": [{ name: "Soup", quantity: String(DISHES) }],
};

describe.each([
  ["set", decimal("3000.00")],
  ["unset", null],
])("with the simplified-invoice limit %s", (_, limit) => {
  it.each(Object.entries(BILLS))(
    "works out and reads the held discounts at most twice a dish: %s",
    { timeout: 120_000 },
    async (_shape, lines) => {
      venue.cfg.simplifiedInvoiceLimit = limit;
      const { billId } = await billWith(venue, lines);
      const ids = await dishIds(billId);
      expect(ids).toHaveLength(DISHES);
      const request = await discountItemsRequest(venue.db, billId, ids, {
        reasonId: venue.reasonId.house,
        action: "discount_percent",
        percentBp: 1000,
      });
      const counts: Record<string, Record<string, number>> = {};
      for (const [step, { path, body }] of [
        ["preview", previewOf(request)],
        ["save", request],
      ] as const) {
        calls.clear();
        const answer = await send(venue.app, venue.cookie.staff, "POST", path, body);
        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
        counts[step] = Object.fromEntries(COUNTED.map((name) => [name, calls.get(name) ?? 0]));
      }
      // Each count capped at the bound, so a failure prints every count beside its cap.
      const capped = Object.fromEntries(
        Object.entries(counts).map(([step, of]) => [
          step,
          Object.fromEntries(COUNTED.map((name) => [name, Math.min(BOUND, of[name]!)])),
        ]),
      );
      expect(counts).toEqual(capped);
    },
  );
});
