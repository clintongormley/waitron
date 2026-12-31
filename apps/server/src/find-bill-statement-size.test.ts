import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { inTx, refundAsManager, seatedWith, send, type Answer } from "./testing/bill-venue.js";
import { venueToday } from "./testing/booked-party.js";
import { CUSTOMER_SEARCH_VENUE, readyList } from "./testing/customer-search.js";
import { changeThenPress } from "./testing/exactly-paid-fixture.js";
import { onlyCounter, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { payInCash, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { TORTE } from "./testing/venue-dessert.js";
import { handOverOrder } from "./working-order-counter.js";
import { parkOrder } from "./working-order-open.js";

// SQLite refuses a statement as "nested too deep" at 1000. A lower limit here keeps room for the
// next table a read gains.
const LIMIT = 600;

const suite = useVenueDb({ ...CUSTOMER_SEARCH_VENUE, timeoutMs: 60_000 });
let venue: OrderVenue;
beforeEach(async () => {
  venue = await provisionOrderVenue(suite.db);
});
afterEach(() => vi.restoreAllMocks());

const { billDiscount } = settledBillSteps(() => venue);
const ok = (answer: Answer) => {
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json;
};
/** An €18.00 Counter order, paid and reopened with €`off` off it. */
async function reopened(off: string) {
  const id = randomUUID();
  const deps = { db: venue.db, backend: venue.backend, clock: venue.clock };
  const sending = { ...deps, admission: testTradingAdmission() };
  await parkOrder(deps, venue.cfg, {
    id,
    label: "Table s9",
    lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }],
    zoneId: venue.counterZone,
    operatorId: venue.operatorId,
  });
  await placeOrder(sending, venue.cfg, id, venue.operatorId);
  await issueOrderInvoice(sending, venue.cfg, id, venue.operatorId);
  const paymentId = await payInCash(venue, id, "18.00");
  await inTx(venue, (tx) => handOverOrder(tx, venue.cfg, id));
  ok(await reopenInPlace(venue, id));
  ok(await billDiscount(id, off));
  return { id, paymentId };
}

function limitStatements() {
  const prepare = DatabaseSync.prototype.prepare;
  let deep = 0;
  vi.spyOn(DatabaseSync.prototype, "prepare").mockImplementation(function (
    this: DatabaseSync,
    ...args
  ) {
    const kept = this.limits.exprDepth;
    this.limits.exprDepth = LIMIT;
    try {
      if (args[0].includes("invoice_scope")) deep++;
      return prepare.apply(this, args);
    } finally {
      this.limits.exprDepth = kept;
    }
  });
  return () => deep;
}

it.each([
  ["every zone", "ready"],
  ["every zone", "not ready"],
  ["the Counter alone", "ready"],
  ["the Counter alone", "not ready"],
])(
  "searches Paid, Open, Bills and Any kind well inside SQLite's limit, on a till for %s with the word list %s",
  async (zones, list) => {
    const closed = await reopened("3.00");
    await changeThenPress(venue, closed.id, async () =>
      ok(await refundAsManager(venue, closed.id, closed.paymentId, "3.00", { overpaid: true })),
    );
    const open = await reopened("4.00");
    const table = await seatedWith(venue, TORTE);
    await payInCash(venue, table.tabId, "18.00");
    if (zones === "the Counter alone") await onlyCounter(venue);
    const app =
      list === "ready"
        ? venue.appWith({ customerSearch: { find: (await readyList(suite.db)).hits } })
        : venue.app;
    const names = new Map([
      [closed.id, "closed"],
      [open.id, "open"],
      [table.tabId, "table"],
    ]);
    const day = venueToday();
    const statements = limitStatements();
    const found = async (params: Record<string, string>) => {
      const page = ok(
        await send(
          app,
          venue.cookie,
          "GET",
          `/api/transactions?${new URLSearchParams(params).toString()}`,
        ),
      ) as unknown as {
        rows: {
          workingOrderId?: string | null;
          bill?: { workingOrderId: string };
          payment?: { workingOrderId: string };
        }[];
      };
      const orders = page.rows.map(
        (row) => (row.bill ?? row.payment ?? row).workingOrderId ?? "its correction",
      );
      return [...new Set(orders)].map((id) => names.get(id) ?? id).sort();
    };
    const seen = zones === "every zone" ? ["table"] : [];
    const dates: Record<string, string>[] = [
      { preset: "any" },
      { preset: "custom", from: day, to: day },
    ];
    for (const when of dates)
      for (const staffId of ["", venue.operatorId]) {
        const staff: Record<string, string> = staffId ? { staffId } : {};
        const ask = (type: string, q: string) => found({ type, q, ...when, ...staff });
        const at = (type: string, q: string) => `${type} ${q} ${JSON.stringify({ when, staff })}`;
        for (const q of ["table", "18.00"]) {
          expect.soft(await ask("paid", q), at("paid", q)).toEqual(["closed", ...seen]);
          expect.soft(await ask("open", q), at("open", q)).toEqual(["open"]);
          // The correction that closed the first bill is a row of its own.
          const correction = q === "table" ? ["its correction"] : [];
          for (const type of ["bills", "all"])
            expect
              .soft(await ask(type, q), at(type, q))
              .toEqual(["closed", ...correction, "open", ...seen]);
        }
        expect.soft(await ask("paid", "15.00"), at("paid", "15.00")).toEqual(["closed"]);
        expect.soft(await ask("open", "14.00"), at("open", "14.00")).toEqual(["open"]);
        for (const type of ["bills", "all"]) {
          expect.soft(await ask(type, "15.00"), at(type, "15.00")).toEqual(["closed"]);
          expect.soft(await ask(type, "14.00"), at(type, "14.00")).toEqual(["open"]);
        }
      }
    expect(statements()).toBeGreaterThan(0);
  },
);
