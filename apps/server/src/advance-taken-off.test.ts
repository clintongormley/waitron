import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { parkOrder } from "./working-order-open.js";
import { listAdjustmentReasons } from "@waitron/adjustments";
import {
  advancesTakenOff,
  refusePlainRefundOfAdvance,
  refuseTakenOffAdvance,
} from "./advance-taken-off.js";
import "./errors.js";

let advanceVenue: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
  },
});

const venue = () => advanceVenue.venue;
const {
  advance,
  restId,
  correctivesAgainst,
  exampleTable,
  giveBack,
  previewGiveBack,
  press,
  refundsOf,
} = advanceBills(() => advanceVenue);

/** §1's table, S/90's €22.00 and S/101's €49.50 both in cash, with S/101's own €49.50 then given
 * back: S/101 is settled and holds nothing, and still takes S/90 off. */
async function emptiedTable() {
  const table = await exampleTable("cash");
  await giveBack(table.saleId, "49.50");
  return table;
}

/** `advance.taken_off_final_invoice` on the deposit `advanceId`, naming the ticket `saleId`. */
const takenOff = (advanceId: string, saleId: string) => ({
  code: "advance.taken_off_final_invoice",
  params: expect.objectContaining({
    saleId: advanceId,
    finalSaleId: saleId,
    finalMoneyLeft: "0.00",
  }),
});

/** A Counter order for the Grill for two, a €22.00 deposit taken on it, its ticket issued taking
 * the deposit off and the order placed; the order's, the ticket's and the deposit's ids. */
async function placedWithDeposit() {
  const id = randomUUID();
  const v = venue();
  const deps = { db: v.db, backend: v.backend, clock: v.clock, admission: testTradingAdmission() };
  await parkOrder(deps, v.cfg, {
    id,
    lines: [{ menuItemId: advanceVenue.offerFor("Grill for two"), quantity: "1" }],
    zoneId: v.zoneId,
    operatorId: v.operatorId,
  });
  await placeOrder(deps, v.cfg, id, v.operatorId);
  const advanceId = await advance(id, "22.00");
  await issueOrderInvoice(deps, v.cfg, id, v.operatorId);
  return { id, saleId: await restId(id), advanceId };
}

describe("a placed order whose ticket took a deposit off", () => {
  it("cannot be cancelled while the deposit's money is on it: no credit is filed and the ticket still takes the deposit off", async () => {
    const { id, saleId, advanceId } = await placedWithDeposit();

    const cancelled = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${id}/cancel`,
      { reason: "Customer left", override: { personId: venue().adminId, pin: "1234" } },
    );

    expect(cancelled).toEqual({
      status: 409,
      json: expect.objectContaining({
        code: "bill.payments_received",
        params: { workingOrderId: id },
      }),
    });
    expect(await correctivesAgainst(saleId)).toEqual([]);
    expect(
      (await inTx(venue(), (tx) => advancesTakenOff(tx, [advanceId]))).get(advanceId),
    ).toMatchObject({ saleId });
  });
});

describe("a deposit the table's ticket took off, once that ticket is settled and holds nothing", () => {
  it("is refused by refuseTakenOffAdvance, naming the table's ticket", async () => {
    const { saleId, advanceId } = await emptiedTable();
    await expect(inTx(venue(), (tx) => refuseTakenOffAdvance(tx, advanceId))).rejects.toMatchObject(
      takenOff(advanceId, saleId),
    );
  });

  it("has a plain refund of its money refused by refusePlainRefundOfAdvance, naming the table's ticket", async () => {
    const { saleId, advanceId } = await emptiedTable();
    await expect(
      inTx(venue(), (tx) => refusePlainRefundOfAdvance(tx, advanceId, { tenderId: "any" })),
    ).rejects.toMatchObject(takenOff(advanceId, saleId));
  });

  it("is refused by Give money back on its own ticket, its view, preview and press alike, giving nothing back", async () => {
    const { saleId, advanceId } = await emptiedTable();
    const ask = { purpose: "goodwill", amount: "5.50", extra: "0.00", way: "cash" };

    const view = await send(
      venue().app,
      venue().cookie,
      "GET",
      `/api/transactions/${advanceId}/give-back`,
    );
    expect(view.json).toMatchObject({
      choices: { goodwill: { available: false, reason: takenOff(advanceId, saleId) } },
    });
    expect(await previewGiveBack(advanceId, ask)).toMatchObject({
      status: 409,
      json: takenOff(advanceId, saleId),
    });
    const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
    const pressed = await press(advanceId, {
      ...ask,
      reasonId: reason!.id,
      note: "Money given back",
      expected: [{ kind: "correction", amount: "5.50", way: "cash", lineIds: [] }],
      submissionIds: {
        refund: randomUUID(),
        extra: randomUUID(),
        correction: randomUUID(),
        leg: randomUUID(),
      },
      override: { personId: venue().adminId, pin: "1234" },
    });

    expect(pressed).toMatchObject({ status: 409, json: takenOff(advanceId, saleId) });
    expect(await refundsOf(advanceId)).toEqual([]);
    expect(await correctivesAgainst(advanceId)).toEqual([]);
  });
});
