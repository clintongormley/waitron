import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import { readRows } from "./adjustment-rows.js";
import { applyAdjustment } from "./adjustments-apply.js";
import { readBillEditState } from "./bill-editing.js";
import {
  billWith,
  inTx,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
} from "./testing/adjustment-venue.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readOrderRevision } from "./working-order-context.js";
import "./errors.js";

// How often a request calls `@waitron/adjustments`'s `workOutBillDiscounts` and
// `readPendingDiscounts`, and `@waitron/menu`'s `grossLockedLines`, which prices a bill's stored
// lines, from outside those packages; calls made inside them are not counted.
const { calls, counted } = vi.hoisted(() => {
  const calls = new Map<string, number>();
  const counted =
    <A extends unknown[], R>(name: string, fn: (...args: A) => R) =>
    (...args: A): R => {
      calls.set(name, (calls.get(name) ?? 0) + 1);
      return fn(...args);
    };
  return { calls, counted };
});
vi.mock("@waitron/adjustments", async (original) => {
  const real = await original<typeof import("@waitron/adjustments")>();
  return {
    ...real,
    workOutBillDiscounts: counted("workOutBillDiscounts", real.workOutBillDiscounts),
    readPendingDiscounts: counted("readPendingDiscounts", real.readPendingDiscounts),
  };
});
vi.mock("@waitron/menu", async (original) => {
  const real = await original<typeof import("@waitron/menu")>();
  return { ...real, grossLockedLines: counted("grossLockedLines", real.grossLockedLines) };
});

let venue: AdjustmentVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
  },
});

const dishIds = async (billId: string) =>
  (await withTransaction(venue.db, (tx) => readRows(tx, billId)))
    .filter(({ parentLineId }) => parentLineId === null)
    .map(({ id }) => id);

describe("the one-dish route", () => {
  it.each([
    [null, 1, 4, "a dish"],
    [null, 1, 3, "the whole bill"],
    [decimal("3000.00"), 3, 6, "a dish"],
    [decimal("3000.00"), 2, 4, "the whole bill"],
  ] as const)(
    "with the simplified-invoice limit %s, prices the bill %i times and reads its held discounts at most %i times, taking a tenth off %s",
    async (limit, pricings, reads, target) => {
      venue.cfg.simplifiedInvoiceLimit = limit;
      const { billId } = await billWith(venue, [{ name: "Soup" }, { name: "Pizza" }]);
      const [lineId] = await dishIds(billId);
      await inTx(venue, async (tx) => {
        const args = {
          orderId: billId,
          expectedEdit: await readBillEditState(tx, billId),
          expectedRevision: await readOrderRevision(tx, billId),
          submissionId: randomUUID(),
          lineId: target === "a dish" ? lineId! : null,
          reasonId: venue.reasonId.house,
          action: "discount_percent" as const,
          percentBp: 1000,
          note: null,
          operatorId: venue.staffId,
          admission: testTradingAdmission(),
        };
        calls.clear();
        await applyAdjustment(tx, venue.cfg, args, "en");
      });
      const counts = {
        grossLockedLines: calls.get("grossLockedLines"),
        readPendingDiscounts: calls.get("readPendingDiscounts"),
      };
      expect(counts).toEqual({
        grossLockedLines: pricings,
        readPendingDiscounts: Math.min(reads, counts.readPendingDiscounts!),
      });
    },
  );
});
