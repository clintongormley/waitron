import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { billDiscounts, withTransaction, workingOrderLines } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import { readRows } from "./adjustment-rows.js";
import { applyAdjustment } from "./adjustments-apply.js";
import { readBillEditState } from "./bill-editing.js";
import {
  billWith,
  inTx,
  PINS,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";
import { send } from "./testing/bill-venue.js";
import { discountItemsRequest, previewOf } from "./testing/discount-items.js";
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

const DISHES = 20;
/** Each dish's, and two for the request. A dish held while it is judged, whose held rows are then
 * approved, hands the next dish nothing, so the next one reads the bill's figures again. */
const bound = (dishes: number, approving: boolean) => {
  const again = approving ? dishes : 0;
  return {
    workOutBillDiscounts: 2 * dishes + again + 2,
    readPendingDiscounts: 2 * dishes + again + 2,
    grossLockedLines: dishes + again + 2,
  };
};
const COUNTED = Object.keys(bound(0, false)) as (keyof ReturnType<typeof bound>)[];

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

/** Each bill's lines, and the dishes a request names from its dish lines' ids in line order. */
const BILLS: Record<string, [RoundLine[], (ids: string[]) => (string | string[])[]]> = {
  "separate dishes": [
    Array.from({ length: DISHES }, (_, at) => ({ name: at % 2 === 0 ? "Soup" : "Pizza" })),
    (ids) => ids,
  ],
  "one line's portions, each named": [[{ name: "Soup", quantity: String(DISHES) }], (ids) => ids],
  // A till row is held while it is judged.
  "till rows of two portions": [
    [
      "Steak",
      "Bottle",
      "Croquettes",
      "Bread",
      "Water",
      "Salad",
      "Tortilla",
      "Peppers",
      "Pizza",
      "Soup",
    ].map((name) => ({ name, quantity: "2" })),
    (ids) => ids.flatMap((id, at) => (at % 2 === 0 ? [[id, ids[at + 1]!]] : [])),
  ],
};

const ASKS: Record<string, () => Record<string, unknown>> = {
  "10% off": () => ({
    reasonId: venue.reasonId.house,
    action: "discount_percent",
    percentBp: 1000,
  }),
  // Past the complaint reason's 30.00, a dish needs an approver.
  "half off, past the reason's limit under a manager's PIN": () => ({
    reasonId: venue.reasonId.complaint,
    action: "discount_percent",
    percentBp: 5000,
    approver: { personId: venue.managerId, pin: PINS.manager },
  }),
};

const approvers = async (billId: string) =>
  (
    await venue.db
      .select({ approvedBy: billDiscounts.approvedBy })
      .from(billDiscounts)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, billDiscounts.lineId))
      .where(eq(workingOrderLines.workingOrderId, billId))
  ).map(({ approvedBy }) => approvedBy);

describe.each([
  ["set", decimal("3000.00")],
  ["unset", null],
])("with the simplified-invoice limit %s", (_, limit) => {
  it.each([
    ...Object.keys(BILLS).map((bill) => [bill, "10% off"]),
    ["till rows of two portions", "half off, past the reason's limit under a manager's PIN"],
  ])(
    "works out and reads the held discounts, and prices the bill, within a bound a dish: %s, %s",
    { timeout: 120_000 },
    async (bill, asked) => {
      const [lines, named] = BILLS[bill]!;
      venue.cfg.simplifiedInvoiceLimit = limit;
      const { billId } = await billWith(venue, lines);
      const ids = await dishIds(billId);
      expect(ids).toHaveLength(DISHES);
      const dishes = named(ids);
      const terms = ASKS[asked]!();
      const request = await discountItemsRequest(venue.db, billId, dishes, terms);
      // Each count capped at the bound, so a failure prints every count beside its cap.
      const counts: Record<string, Record<string, number>> = {};
      const capped: typeof counts = {};
      for (const [step, { path, body }] of [
        ["preview", previewOf(request)],
        ["save", request],
      ] as const) {
        const cap = bound(dishes.length, step === "save" && "approver" in terms);
        calls.clear();
        const answer = await send(venue.app, venue.cookie.staff, "POST", path, body);
        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
        counts[step] = Object.fromEntries(COUNTED.map((name) => [name, calls.get(name) ?? 0]));
        capped[step] = Object.fromEntries(
          COUNTED.map((name) => [name, Math.min(cap[name], counts[step]![name]!)]),
        );
      }
      expect(counts).toEqual(capped);
      if ("approver" in terms) expect(await approvers(billId)).toContain(venue.managerId);
    },
  );
});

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
