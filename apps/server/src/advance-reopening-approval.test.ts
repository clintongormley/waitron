import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { FiscalBackend } from "@waitron/fiscal";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { cancelBillRequest, closeWithoutPayingPath } from "./testing/cancel-bill.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { printed } from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { parkOrder } from "./working-order-open.js";
import "./errors.js";

// Who may refund an advance whose unpaid bill's ticket is printed, and what waits while its filing
// is refused: EUR 71.50 of dishes with a EUR 22.00 advance taken off, on real Veri*Factu records.
// The signed-in person takes payments and may not correct receipts.
let advanceVenue: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const venue = () => advanceVenue.venue;
const steps = advanceBills(() => advanceVenue);
const { advance, cardDeposit, cash, pressBody, tenderOf, correctivesAgainst, filedAs, numberOf } =
  steps;

type Where = "Counter" | "table";
type How = "cash" | "reader";
const DISHES = ["Burger", "Salad", "Bottle of wine", "Bottle of wine"] as const;
const BOTH = ["17.00", "54.50"];

const deps = () => ({
  db: venue().db,
  backend: venue().backend,
  clock: venue().clock,
  admission: testTradingAdmission(),
});

const partyOf = (billId: string) =>
  venue().db.all<{ partyId: string }>(
    sql`select party_id as partyId from working_orders where id = ${billId}`,
  )[0]!.partyId;

/** The bill with its EUR 22.00 advance, its ticket not printed. */
async function openBill(where: Where, how: How) {
  let billId = randomUUID() as string;
  const { cfg, zoneId, operatorId } = venue();
  if (where === "table") billId = await steps.seated(...DISHES);
  else {
    await parkOrder(deps(), cfg, {
      id: billId,
      lines: DISHES.map((name) => ({ menuItemId: advanceVenue.offerFor(name), quantity: "1" })),
      zoneId,
      operatorId,
    });
    await placeOrder(deps(), cfg, billId, operatorId);
  }
  const advanceId =
    how === "cash" ? await advance(billId, "22.00") : await cardDeposit(billId, "22.00", how);
  return { billId, advanceId };
}

/** The bill printed with the advance taken off, asking EUR 49.50. */
async function printedBill(where: Where, how: How) {
  const opened = await openBill(where, how);
  const { billId } = opened;
  if (where === "table") await printed(venue(), { partyId: partyOf(billId), tabId: billId });
  else await issueOrderInvoice(deps(), venue().cfg, billId, venue().operatorId);
  return opened;
}

/** The totals filed by the advance's correctives, then by the bill's ticket's. */
async function filed(billId: string, advanceId: string): Promise<string[]> {
  const correctives = [
    ...(await correctivesAgainst(advanceId)),
    ...(await correctivesAgainst(await steps.restId(billId))),
  ];
  return Promise.all(correctives.map(async ({ id }) => (await filedAs(id)).total));
}

async function asks(billId: string) {
  const now = venue().clock.now().instant;
  return (await inTx(venue(), (tx) => readBillBalance(tx, billId, { now }))).outstanding;
}

/** The till's routes on a box whose records refuse every corrective. */
const refusingCorrectives = () =>
  venue().appWith({
    backend: new Proxy(venue().backend, {
      get(target, property) {
        const value: unknown = Reflect.get(target, property, target);
        if (typeof value !== "function") return value;
        if (property !== ("recordCorrection" satisfies keyof FiscalBackend))
          return value.bind(target) as unknown;
        return () => {
          throw new AppError("sale.correction_breakdown_invalid", {});
        };
      },
    }),
  });

const giveBackPath = (saleId: string) => `/api/transactions/${saleId}/give-back`;

/** EUR 5.00 of the advance back on its card, the filing refused after the money moved. */
async function refundedUnfiled(where: Where) {
  const bill = await printedBill(where, "reader");
  const { billId, advanceId } = bill;
  const body = await pressBody(advanceId, "5.00", await tenderOf(advanceId));
  const given = await send(
    refusingCorrectives(),
    venue().cookie,
    "POST",
    giveBackPath(advanceId),
    body,
  );
  expect(given.status, JSON.stringify(given.json)).toBe(200);
  expect(await steps.refundsOf(advanceId)).toEqual([{ appliedAmount: 500, state: "completed" }]);
  expect(await filed(billId, advanceId)).toEqual([]);
  return bill;
}

/** Closes the bill over Close without paying, every dish served, as the till does. */
async function closeUnpaid(billId: string) {
  const { app, cookie, db, adminId } = venue();
  db.run(
    sql`update working_order_lines set served_quantity = quantity where working_order_id = ${billId}`,
  );
  const path = closeWithoutPayingPath(billId);
  const read = await send(app, cookie, "GET", path);
  const request = await cancelBillRequest(db, billId, read.json.shown ?? "", {
    personId: adminId,
    pin: "1234",
  });
  return { read, ...(await send(app, cookie, "POST", path, { ...request, ending: "unpaid" })) };
}

/** Records that the bill's party left without paying. */
async function leftUnpaid(billId: string) {
  const { app, cookie, db, adminId } = venue();
  const partyId = partyOf(billId);
  const [party] = db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  );
  return send(app, cookie, "POST", `/api/parties/${partyId}/unpaid-departure`, {
    billId,
    expectedPartyRevision: party!.revision,
    reason: "Left without paying",
    override: { personId: adminId, pin: "1234" },
  });
}

const correcting = async (billId: string, advanceId: string) => ({
  code: "advance.correction_open",
  params: {
    workingOrderId: billId,
    saleId: advanceId,
    invoiceNumber: await numberOf(advanceId),
  },
});

it.each(["Counter", "table"] as const)(
  "%s: Close without paying waits while the refunded advance's filing is refused; the retry files both and the bill closes",
  async (where) => {
    const { billId, advanceId } = await refundedUnfiled(where);

    const refused = await closeUnpaid(billId);

    expect(refused.status, JSON.stringify(refused.json)).toBe(409);
    expect(refused.json).toEqual(await correcting(billId, advanceId));
    expect({ ...refused.read }).toEqual({ status: 409, json: refused.json });

    await steps.sweep();
    expect(await filed(billId, advanceId)).toEqual(BOTH);
    expect(await asks(billId)).toBe("54.50");
    const closed = await closeUnpaid(billId);
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    expect(closed.json.departures).toMatchObject([{ amount: "54.50" }]);
    expect(await filed(billId, advanceId)).toEqual(BOTH);
  },
);

it("Left unpaid waits while the refunded advance's filing is refused; the retry files both and the bill is paid", async () => {
  const { billId, advanceId } = await refundedUnfiled("table");

  const refused = await leftUnpaid(billId);

  expect(refused.status, JSON.stringify(refused.json)).toBe(409);
  expect(refused.json).toEqual(await correcting(billId, advanceId));

  await steps.sweep();
  expect(await filed(billId, advanceId)).toEqual(BOTH);
  expect((await cash(billId, "54.50")).status).toBe(200);
  expect(await asks(billId)).toBe("0.00");
});
