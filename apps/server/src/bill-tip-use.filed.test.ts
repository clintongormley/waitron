import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, expect, it, vi } from "vitest";
import { BOOKINGS_PERMISSIONS } from "@waitron/bookings";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedInvoiceXml } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { registerModulePermissions } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { centsToDecimal } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { bookedParty } from "./testing/booked-party.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { filedOf, pressClose, sentCounterOrder } from "./testing/exactly-paid-fixture.js";
import { confineTo } from "./testing/session-holding.js";
import { provisionOldBox } from "./testing/taken-over-box.js";
import { TORTE } from "./testing/venue-dessert.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

registerModulePermissions(BOOKINGS_PERMISSIONS);
const database = () =>
  useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null), timeoutMs: 120_000 });
const databases = { tip: database(), cash: database() };
type Way = keyof typeof databases;
afterEach(() => void vi.useRealTimers());

const RIGHTS = ["payment.take", "sale.refund", "sale.rectify", "order.take", "sale.create"];
const READER = { method: "card", entry: "reader", tendered: undefined };
const PAYMENTS = {
  "ordinary payment": {},
  "separate receipt in cash": { ownReceipt: true },
  "separate receipt by card": { ownReceipt: true, ...READER },
  booking: undefined,
};
const MOMENTS = ["before closing", "reopened", "the next day"] as const;
/** At 10% and 21%. */
const DISHES = ["Juice", "Beer"] as const;
type Case = [keyof typeof PAYMENTS, (typeof MOMENTS)[number], (typeof DISHES)[number]];
const cases = (Object.keys(PAYMENTS) as Case[0][]).flatMap((payment) =>
  MOMENTS.flatMap((moment) => DISHES.map((dish): Case => [payment, moment, dish])),
);

/** The steps of one box, and its bill's last payment: €`amount` from the tip or in cash. */
function stepsOn(box: AdvanceVenue) {
  const { venue } = box;
  const steps = dayCloseReopenedSteps(() => box);
  const post = async (path: string, body: object) =>
    steps.ok(
      await send(venue.app, venue.cookie, "POST", path, { submissionId: randomUUID(), ...body }),
    );
  const balance = (id: string) => inTx(venue, (tx) => readBillBalance(tx, id, { now: new Date() }));
  const close = async (id: string) => {
    if ((await balance(id)).status === "open") steps.ok(await pressClose(venue, venue.cookie, id));
  };
  async function payLast(id: string, amount: string, way: Way) {
    if (way === "cash") await steps.settled.pay(id, "cash", amount);
    else
      await post(`/api/working-orders/${id}/use-tip`, {
        amount,
        outstanding: amount,
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, id)),
        shownInvoice: null,
      });
    await close(id);
  }
  return { ...steps, post, balance, close, payLast };
}

/** €10.00 paid for a €6.00 dish, €4.00 of it kept as a tip, then the €3.00 `dish` paid `way`. */
async function filed([payment, moment, dish]: Case, way: Way) {
  vi.setSystemTime(new Date("2027-02-02T20:30:00Z"));
  const box = await provisionOldBox(databases[way].db);
  const { venue } = box;
  const { ok, advances, onAdvance, settled, ...steps } = stepsOn(box);
  const pay = PAYMENTS[payment];
  let billId: string;
  if (pay === undefined) {
    const party = { dishes: ["Side"], amount: "10.00", invoice: "ticket", dining: "takeaway" };
    const made = await bookedParty(box, "Set dinner", party as Parameters<typeof bookedParty>[2]);
    billId = made.billId;
    const { advanceSaleId } = made;
    await steps.post(`/api/working-orders/${billId}/booking-payments`, { advanceSaleId });
  } else {
    billId = await advances.seatedTakeaway("Side", "Wine");
    ok(await advances.cash(billId, "10.00", pay));
    await onAdvance.cancel(billId, "Wine");
  }
  await steps.post(`/api/working-orders/${billId}/overpaid/keep-as-tip`, { overpaid: "4.00" });
  const add = () =>
    addDish(venue, { partyId: steps.partyOf(billId), tabId: billId }, box.offerFor(dish), "fire");
  if (moment === "the next day") {
    await add();
    const first = await settled.pay(billId, "cash", "3.00");
    await steps.close(billId);
    await confineTo(venue.db, venue.operatorId, RIGHTS);
    vi.setSystemTime(new Date("2027-02-03T12:00:00Z"));
    ok(await settled.refund(billId, first, "3.00"));
    await steps.reopen(billId);
  } else {
    if (moment === "reopened") {
      await steps.close(billId);
      await steps.reopen(billId);
    }
    await add();
  }
  await steps.payLast(billId, "3.00", way);
  const sales = venue.db.all<{ id: string; total: number }>(
    sql`select id, total from sales order by rowid`,
  );
  return {
    tips: (await steps.balance(billId)).tips,
    total: centsToDecimal(sales.reduce((sum, { total }) => sum + total, 0)),
    xml: sales.map(({ id }) => filedInvoiceXml(venue.db, id)),
  };
}

it.each(cases)(
  "files for a dish paid from a kept tip what cash files: %s, %s, %s",
  async (...one) => {
    const tip = await filed(one, "tip");
    const cash = await filed(one, "cash");
    expect([tip.tips, cash.tips]).toEqual(["1.00", "4.00"]);
    expect(tip.total).toBe("9.00");
    expect(tip.xml).toEqual(cash.xml);
  },
);

it.each([
  ["an ordinary payment", false],
  ["a separate receipt", true],
])("carries the day of %s on a Counter order closed after midnight", async (_from, ownReceipt) => {
  vi.setSystemTime(new Date("2027-03-31T21:50:00Z"));
  const box = await provisionOldBox(databases.tip.db);
  const { venue } = box;
  const { ok, advances, payLast } = stepsOn(box);
  const { zoneId } = await inTx(venue, (tx) =>
    offerProducts(tx, { zone: "counter", orderStart: "counter" }),
  );
  const id = await sentCounterOrder(venue, zoneId, [TORTE]);
  const tip = { tip: "5.00", addedTip: "5.00" };
  ok(await advances.cash(id, "13.00", { ...READER, ...tip, ownReceipt }));
  vi.setSystemTime(new Date("2027-03-31T22:20:00Z"));
  await payLast(id, "5.00", "tip");
  expect(filedOf(venue, id).at(-1)).toMatchObject({
    total: ownReceipt ? 500 : 1800,
    operationDate: "2027-03-31",
    issueDate: "2027-04-01",
  });
});
