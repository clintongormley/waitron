import { collectionSchedule, incidents, ticketItems } from "@waitron/db";
import { raiseCorrectedTwice } from "./bill-refund-alerts.js";
import { failBillPayment } from "./bill-payment-settlement.js";
import { addDish } from "./testing/added-dish.js";
import { answerCopiedBill } from "./copied-bill-answer.js";
import { getBillBalance } from "./bill-balance.js";
import { readFindBills } from "./find-bill-bills.js";
import { parseBillsQuery } from "./find-bill-query.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { readBillEditState } from "./bill-editing.js";
import { readPaymentDifferences } from "./return-payment-differences.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { insertCapturedPayment } from "@waitron/payments";
import { centsToDecimal, jobOrigin, workingOrderId } from "@waitron/shared";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { billsSoldOnOldBox, closeBillsSoldOnOldBox } from "./copied-bill-return.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import {
  cashPayment,
  inTx,
  seatedWith,
  seatedHeldWith,
  send,
  strandedPending,
  takeCashContribution,
} from "./testing/bill-venue.js";
import { billRevisionOf, printed, reopenInPlace } from "./testing/split-after-print-fixture.js";
import {
  answerNotPaid,
  comesBack,
  provisionOldBox,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { createOpenOrder, parkOrder } from "./working-order-open.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { ask, giveBackBody, saleOf, tenderOf } from "./testing/full-invoice-give-back.js";
import { GIVE_AWAY_REASON, reasonIdOf } from "./testing/cancel-line.js";
import "./errors.js";

const main = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const quiet = () => {};
function deps({ venue }: AdvanceVenue) {
  const { db, cfg, backend, clock } = venue;
  return { db, cfg, backend, clock, admission: testTradingAdmission() };
}
async function charge(
  { venue }: AdvanceVenue,
  billId: string,
  applied: number,
  tip: number,
  ownReceipt = false,
) {
  const id = await strandedPending(venue, billId, applied, tip, undefined, ownReceipt);
  await inTx(venue, (tx) =>
    insertCapturedPayment(tx, {
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      workingOrderId: workingOrderId(billId),
      provider: "fake",
      paymentRef: randomUUID(),
      amount: centsToDecimal(applied + tip),
      settledAt: new Date(),
      billPaymentId: id,
    }),
  );
  return id;
}
async function back(old: AdvanceVenue, copy: AdvanceVenue) {
  await comesBack(old, copy);
  const { venue } = copy;
  const ids = await billsSoldOnOldBox(venue.db, venue.cfg.nodeId, quiet);
  await inTx(venue, (tx) =>
    closeBillsSoldOnOldBox(tx, { ...venue.cfg, origin: jobOrigin("handover_return") }, ids, quiet),
  );
}
async function confirm(box: AdvanceVenue) {
  expect(await settlePendingBillPayments(deps(box))).toMatchObject({ received: 1, errors: [] });
}
let agency: ReturnType<typeof standInAgency>;
beforeEach(() => {
  agency = standInAgency();
});
async function filed(box: AdvanceVenue) {
  await agency.file(box);
  return agency.holds(box);
}
const statusOn = ({ venue: { db } }: AdvanceVenue, id: string) =>
  db.get<{ status: string }>(sql`select status from working_orders where id = ${id}`)!.status;
const dueOn = async ({ venue }: AdvanceVenue, id: string) =>
  (await getBillBalance(venue, id, { now: new Date() })).outstanding;
function contribution(amount: string, method: "cash" | "card") {
  return {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    applied: amount,
    tip: "0.00",
    method,
    ...(method === "cash" ? { tendered: amount } : { entry: "manual" }),
  };
}
/** Pays what the bill still owes; a card is keyed by hand, as the test reader writes to the old box. */
async function payRest(box: AdvanceVenue, id: string, method: "cash" | "card") {
  const { app, cookie } = box.venue;
  const body = contribution(await dueOn(box, id), method);
  const paid = await send(app, cookie, "POST", `/api/working-orders/${id}/payments`, body);
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
}
async function answer(box: AdvanceVenue, id: string, how: "paid_on_old_box") {
  const { cfg, operatorId } = box.venue;
  const expectedRevision = await billRevisionOf(box.venue, id);
  await inTx(box.venue, async (tx) => {
    const expectedEdit = await readBillEditState(tx, id);
    const request = { expectedEdit, expectedRevision, answer: how, oldInvoiceNumber: null };
    await answerCopiedBill(tx, deps(box), cfg, id, request, operatorId);
  });
}
it.each(["table", "printed", "cash", "Counter"])(
  "records first, then the reader confirms on a %s bill",
  async (kind) => {
    const old = await provisionOldBox(main.db);
    const { venue } = old;
    let id: string;
    if (kind === "Counter") {
      id = randomUUID();
      const { zoneId, operatorId, cfg } = venue;
      const lines = [{ menuItemId: venue.offerFor("Octopus"), quantity: "1" }];
      await parkOrder(deps(old), cfg, { id, lines, zoneId, operatorId });
      await placeOrder(deps(old), venue.cfg, id, venue.operatorId);
    } else {
      const party = await seatedWith(venue, "Octopus");
      id = party.tabId;
      if (kind === "printed") await printed(venue, party);
      if (kind === "cash") await takeCashContribution(venue, id, "8.00");
    }
    const payment = await charge(old, id, kind === "cash" ? 1200 : 2000, 200);
    const copy = await takeOverOnCopy(old);
    const { db } = copy.venue;
    const drawer = () => db.all(sql`select id from drawer_entries`);
    const before = drawer();
    await confirm(old);
    await back(old, copy);
    const differences = () => db.all(sql`select sale_id from handover_payment_differences`);
    expect(differences()).toEqual([]);
    await confirm(copy);
    expect(await settlePendingBillPayments(deps(copy))).toMatchObject({ received: 0, errors: [] });
    expect(
      db.all(sql`select w.status,a.answer,p.sale_id=s.id as linked from working_orders w
 join copied_bill_answers a on a.working_order_id=w.id join sales s on s.id=a.sale_id
 join payments p on p.bill_payment_id=${payment} where w.id=${id}`),
    ).toEqual([{ status: "abandoned", answer: "sold_on_old_box", linked: 1 }]);
    expect(db.all(sql`select total from sales`)).toEqual([{ total: 2000 }]);
    expect(db.all(sql`select id from refunds`)).toEqual([]);
    expect(drawer()).toEqual(before);
    expect(differences()).toEqual([]);
  },
);

it.each(["records first", "payment first", "different tip"])(
  "keeps the money and reports the difference once, %s",
  async (order) => {
    const old = await provisionOldBox(main.db);
    const { venue } = old;
    const party = await seatedWith(venue, "Octopus");
    const id = party.tabId;
    const changed = order === "different tip";
    await charge(old, id, changed ? 2000 : 1000, 200);
    const copy = await takeOverOnCopy(old);
    const { db } = copy.venue;
    await confirm(old);
    if (changed) db.run(sql`update payments set amount=2300`);
    else {
      await addDish(venue, party, venue.offerFor("Croquettes"), "fire");
      expect((await cashPayment(venue, venue.cookie, id, "20.00")).status).toBe(200);
    }
    if (order === "payment first") await confirm(copy);
    await back(old, copy);
    if (order !== "payment first") await confirm(copy);
    expect(db.all(sql`select status from working_orders where id=${id}`)).toEqual([
      { status: "open" },
    ]);
    expect(db.all(sql`select total from sales`)).toEqual([{ total: changed ? 2000 : 3000 }]);
    expect(await readPaymentDifferences(db)).toMatchObject([
      {
        oldBox: expect.arrayContaining([
          expect.objectContaining({ method: "card", amount: changed ? 2000 : 1000, tip: 200 }),
        ]),
        newBox: [{ method: "card", amount: changed ? 2000 : 1000, tip: changed ? 300 : 200 }],
      },
    ]);
    await back(old, copy);
    expect(db.all(sql`select code from incidents`)).toEqual([
      { code: "handover.payment_difference" },
    ]);
    if (changed)
      await expect(answer(copy, id, "paid_on_old_box")).rejects.toMatchObject({
        code: "bill.payments_received",
      });
    if (!changed) {
      await answer(copy, id, "paid_on_old_box");
      expect(db.all(sql`select answer from copied_bill_answers`)).toEqual([
        { answer: "paid_on_old_box" },
      ]);
    }
  },
);

it("links a part payment checked before the old box returns the rest in cash", async () => {
  const old = await provisionOldBox(main.db);
  const { venue } = old;
  const { tabId } = await seatedWith(venue, "Octopus");
  const id = await charge(old, tabId, 1000, 200);
  const copy = await takeOverOnCopy(old);
  await confirm(copy);
  await confirm(old);
  expect((await cashPayment(venue, venue.cookie, tabId, "10.00")).status).toBe(200);
  await back(old, copy);
  const { db } = copy.venue;
  expect(
    db.all(
      sql`select a.answer from copied_bill_answers a join payments p on p.sale_id=a.sale_id where p.bill_payment_id=${id}`,
    ),
  ).toEqual([{ answer: "sold_on_old_box" }]);
  expect(await readPaymentDifferences(db)).toEqual([]);
});

it("retries confirmation if saving the old receipt link fails", async () => {
  const old = await provisionOldBox(main.db);
  const { tabId } = await seatedWith(old.venue, "Octopus");
  await charge(old, tabId, 2000, 0);
  const copy = await takeOverOnCopy(old);
  await confirm(old);
  await back(old, copy);
  const { db } = copy.venue;
  expect(await getBillBalance(copy.venue, tabId, { now: new Date() })).toMatchObject({
    reserved: "20.00",
    payments: [{ state: "pending" }],
  });
  db.run(sql`create temp trigger refuse_link before update of sale_id on payments
 begin select raise(abort,'cannot save link'); end`);
  const pass = await settlePendingBillPayments(deps(copy));
  expect(pass.errors).toMatchObject([{ error: expect.stringContaining("cannot save link") }]);
  db.run(sql`drop trigger refuse_link`);
  await confirm(copy);
  expect(db.all(sql`select answer from copied_bill_answers`)).toEqual([
    { answer: "sold_on_old_box" },
  ]);
});

it("keeps a different payment of the same amount held on the copy", async () => {
  const old = await provisionOldBox(main.db);
  const { tabId } = await seatedWith(old.venue, "Octopus");
  const copy = await takeOverOnCopy(old);
  await charge(old, tabId, 1000, 0);
  await confirm(old);
  expect((await cashPayment(old.venue, old.venue.cookie, tabId, "10.00")).status).toBe(200);
  const other = await charge(copy, tabId, 1000, 0);
  await confirm(copy);
  await back(old, copy);
  const { db } = copy.venue;
  expect(db.all(sql`select status from working_orders where id=${tabId}`)).toEqual([
    { status: "open" },
  ]);
  expect(db.all(sql`select sale_id from payments where bill_payment_id=${other}`)).toEqual([
    { sale_id: null },
  ]);
});

it.each(["cash only", "another card", "closure refused"])(
  "closes when the last card fails (%s)",
  async (kind) => {
    const refused = kind === "closure refused";
    const cashOnly = kind === "cash only";
    const old = await provisionOldBox(main.db);
    const { venue } = old;
    const { tabId } = await seatedWith(venue, "Octopus");
    if (!cashOnly) await charge(old, tabId, 1000, 0);
    const second = await strandedPending(venue, tabId, cashOnly ? 2000 : 1000);
    const fail = (box: AdvanceVenue) =>
      inTx(box.venue, (tx) =>
        failBillPayment(tx, deps(box), box.venue.cfg, second, box.venue.clock.now().instant),
      );
    const copy = await takeOverOnCopy(old);
    await fail(old);
    if (!cashOnly) await confirm(old);
    expect(
      (await cashPayment(venue, venue.cookie, tabId, cashOnly ? "20.00" : "10.00")).status,
    ).toBe(200);
    await back(old, copy);
    if (!cashOnly) await confirm(copy);
    const answers = () => copy.venue.db.all(sql`select answer from copied_bill_answers`);
    expect(answers()).toEqual([]);
    const { db } = copy.venue;
    if (refused)
      db.run(sql`create temp trigger refuse_answer before insert on copied_bill_answers
  begin select raise(abort,'cannot close'); end`);
    await fail(copy);
    expect(db.get(sql`select state from bill_payments where id=${second}`)).toEqual({
      state: "failed",
    });
    if (refused) {
      expect(answers()).toEqual([]);
      db.run(sql`drop trigger refuse_answer`);
      await back(old, copy);
    }
    expect(answers()).toEqual([{ answer: "sold_on_old_box" }]);
    expect(await readPaymentDifferences(copy.venue.db)).toEqual([]);
  },
);

it.each(["Counter", "later collection", "held dish"])(
  "warns about unsent dishes without sending them for %s",
  async (kind) => {
    const old = await provisionOldBox(main.db);
    const { venue } = old;
    const lines = [{ menuItemId: venue.offerFor("Octopus"), quantity: "1" }];
    const id = kind === "held dish" ? (await seatedHeldWith(venue, "Octopus")).tabId : randomUUID();
    if (kind === "Counter") {
      const { zoneId, operatorId, cfg } = venue;
      await parkOrder(deps(old), cfg, { id, lines, zoneId, operatorId });
    } else if (kind === "later collection") {
      const now = venue.clock.now().instant;
      const later = new Date(now.getTime() + 3600000).toISOString();
      const origin = { source: "customer", deviceId: null } as const;
      const cfg = { ...venue.cfg, origin };
      await inTx(venue, (tx) => createOpenOrder(tx, cfg, id, lines, null));
      await venue.db.insert(collectionSchedule).values({
        orderId: id,
        prepareAt: later,
        wantedAt: later,
        countedAt: now.toISOString(),
        name: "Guest",
        language: "en",
        email: "guest@example.org",
      });
    }
    await charge(old, id, 2000, 0);
    const copy = await takeOverOnCopy(old);
    const { db } = copy.venue;

    await confirm(old);
    await back(old, copy);
    await confirm(copy);
    const items = await db.select().from(ticketItems);
    if (kind === "held dish") expect(items).toMatchObject([{ state: "queued", firedAt: null }]);
    else expect(items).toEqual([]);
    expect(await db.select().from(incidents)).toMatchObject([
      {
        code: "route.dish_not_sent",
        params: { workingOrderId: id, dishes: "Octopus", paidOnOldBox: true },
      },
    ]);
  },
);

it("reports no payment difference when a bill was reopened before the switch", async () => {
  const old = await provisionOldBox(main.db);
  const { venue } = old;
  const { tabId } = await seatedWith(venue, "Octopus");
  expect((await cashPayment(venue, venue.cookie, tabId, "20.00")).status).toBe(200);
  expect((await reopenInPlace(venue, tabId)).status).toBe(200);
  const copy = await takeOverOnCopy(old);
  await back(old, copy);
  expect(await readPaymentDifferences(copy.venue.db)).toEqual([]);
});

async function giveBackCard(venue: AdvanceVenue["venue"], saleId: string, amount: string) {
  const reason = await inTx(venue, (tx) => reasonIdOf(tx, GIVE_AWAY_REASON));
  const request = ask("goodwill", amount, {
    way: tenderOf(venue, saleId, "card"),
    cashInstead: true,
  });
  const body = await giveBackBody(venue, venue.cookie, saleId, request, reason);
  const result = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/transactions/${saleId}/give-back`,
    {
      ...body,
      override: { personId: venue.adminId, pin: "1234" },
    },
  );
  expect(result.status).toBe(200);
}

it("lets staff answer Paid on the old box after a full refund there", async () => {
  const old = await provisionOldBox(main.db);
  const { venue } = old;
  const { tabId } = await seatedWith(venue, "Octopus");
  await charge(old, tabId, 2000, 200);
  const copy = await takeOverOnCopy(old);
  await confirm(old);
  const saleId = await saleOf(venue, tabId);
  await giveBackCard(venue, saleId, "20.00");
  await back(old, copy);
  await confirm(copy);
  const { db, cfg, operatorId } = copy.venue;
  expect(await readPaymentDifferences(db)).toHaveLength(1);
  const expectedRevision = await billRevisionOf(copy.venue, tabId);
  await inTx(copy.venue, async (tx) => {
    const expectedEdit = await readBillEditState(tx, tabId);
    await answerCopiedBill(
      tx,
      deps(copy),
      cfg,
      tabId,
      {
        expectedEdit,
        expectedRevision,
        answer: "paid_on_old_box",
        oldInvoiceNumber: null,
      },
      operatorId,
    );
  });
  expect(db.all(sql`select answer from copied_bill_answers`)).toEqual([
    { answer: "paid_on_old_box" },
  ]);
  expect(db.all(sql`select total from sales order by total`)).toEqual([
    { total: -2000 },
    { total: 2000 },
  ]);
});

async function addedDishOnOldBox(ownReceipt: boolean) {
  const old = await provisionOldBox(main.db);
  const party = await seatedWith(old.venue, "Octopus");
  await charge(old, party.tabId, 1000, 200, ownReceipt);
  const copy = await takeOverOnCopy(old);
  await confirm(old);
  await addDish(old.venue, party, old.venue.offerFor("Croquettes"), "fire");
  await payRest(old, party.tabId, "cash");
  await agency.file(old);
  return { old, copy, party };
}
describe("a part payment with a receipt of its own, the records back first", () => {
  it.each([
    { waiting: 1, method: "cash", oldBoxFinished: false },
    { waiting: 1, method: "card", oldBoxFinished: false },
    { waiting: 2, method: "cash", oldBoxFinished: false },
    { waiting: 1, method: "cash", oldBoxFinished: true },
    { waiting: 2, method: "cash", oldBoxFinished: true },
  ] as const)(
    "$waiting waiting, the rest by $method, finished on the old box: $oldBoxFinished",
    async ({ waiting, method, oldBoxFinished }) => {
      const old = await provisionOldBox(main.db);
      const dishes = waiting === 1 ? ["Octopus"] : ["Octopus", "Croquettes"];
      const { tabId } = await seatedWith(old.venue, ...dishes);
      for (let n = 0; n < waiting; n++) await charge(old, tabId, 1000, 200, true);
      const copy = await takeOverOnCopy(old);
      const { db } = copy.venue;
      const settle = (box: AdvanceVenue) => settlePendingBillPayments(deps(box));
      expect(await settle(old)).toMatchObject({ received: waiting, errors: [] });
      if (oldBoxFinished) await payRest(old, tabId, "cash");
      await agency.file(old);
      await back(old, copy);
      expect(await settle(copy)).toMatchObject({ received: waiting, errors: [] });
      if (!oldBoxFinished) {
        expect(await dueOn(copy, tabId)).toBe("10.00");
        await answerNotPaid(copy, tabId);
        await payRest(copy, tabId, method);
      }
      expect(statusOn(copy, tabId)).toBe(oldBoxFinished ? "abandoned" : "settled");
      expect(await filed(copy)).toBe(waiting === 1 ? "20.00" : "30.00");
      expect(db.all(sql`select id from sales`)).toHaveLength(waiting + 1);
      expect(
        db.all(sql`select p.bill_payment_id as id from payments p
          join bill_advances a on a.advance_sale_id = p.sale_id and a.bill_payment_id = p.bill_payment_id`),
      ).toHaveLength(waiting);
      expect(db.all(sql`select code from incidents`)).toEqual([]);
    },
  );

  it("can be closed as paid on the old box when it added a dish there", async () => {
    const { old, copy, party } = await addedDishOnOldBox(true);
    await back(old, copy);
    await confirm(copy);
    expect(statusOn(copy, party.tabId)).toBe("open");
    await answer(copy, party.tabId, "paid_on_old_box");
    expect(statusOn(copy, party.tabId)).toBe("abandoned");
    expect(await filed(copy)).toBe("30.00");
  });
});

describe("Not paid on a bill whose card is on the old box's receipt", () => {
  async function answeredNotPaid(order: "records first" | "answer first") {
    const { old, copy, party } = await addedDishOnOldBox(false);
    if (order === "records first") await back(old, copy);
    await confirm(copy);
    await answerNotPaid(copy, party.tabId);
    if (order === "answer first") await back(old, copy);
    return { copy, id: party.tabId, party };
  }

  it("warns when a returned receipt takes the card off a bill printed here", async () => {
    const { old, copy, party } = await addedDishOnOldBox(false);
    await confirm(copy);
    await answerNotPaid(copy, party.tabId);
    await printed(copy.venue, party);
    expect(await dueOn(copy, party.tabId)).toBe("10.00");
    await back(old, copy);
    expect(await dueOn(copy, party.tabId)).toBe("20.00");
    await raiseCorrectedTwice(copy.venue.db, new Date());
    expect(copy.venue.db.all(sql`select code from incidents`)).toEqual([
      { code: "bill.corrected_twice" },
    ]);
  });

  it("prints without moving the old card or counting its tip", async () => {
    const { copy, id, party } = await answeredNotPaid("records first");
    const balance = await getBillBalance(copy.venue, id, { now: new Date() });
    expect.soft(balance.tips).toBe("0.00");
    await printed(copy.venue, party);
  });

  it.each(["records first", "answer first"] as const)(
    "owes the whole bill, and Cancel ends it with nothing more filed, %s",
    async (order) => {
      const { copy, id } = await answeredNotPaid(order);
      expect(await dueOn(copy, id)).toBe("20.00");
      const [found] = (
        await inTx(copy.venue, (tx) => readFindBills(tx, parseBillsQuery(new URLSearchParams())))
      ).rows;
      expect(found).toMatchObject({ workingOrderId: id, paid: "0.00" });
      expect(copy.venue.db.all(sql`select code from incidents`)).toEqual([
        { code: "handover.payment_difference" },
      ]);
      const override = { personId: copy.venue.adminId, pin: "1234" };
      expect((await cancelBillOnTill(copy.venue, id, { override })).status).toBe(200);
      expect(statusOn(copy, id)).toBe("abandoned");
      expect(await filed(copy)).toBe("30.00");
    },
  );

  it.each(["cash", "card"] as const)("takes the whole bill by %s", async (method) => {
    const { copy, id } = await answeredNotPaid("records first");
    await payRest(copy, id, method);
    expect(statusOn(copy, id)).toBe("settled");
    expect(await filed(copy)).toBe("50.00");
  });
});

it("keeps the advance receipt out of the held dish alert", async () => {
  const old = await provisionOldBox(main.db);
  const { tabId } = await seatedHeldWith(old.venue, "Octopus");
  await charge(old, tabId, 1000, 0, true);
  const copy = await takeOverOnCopy(old);
  await confirm(old);
  await back(old, copy);
  await confirm(copy);
  expect(await readPaymentDifferences(copy.venue.db)).toEqual([]);
  await answer(copy, tabId, "paid_on_old_box");
  expect(copy.venue.db.all(sql`select code, sale_id from incidents`)).toEqual([
    { code: "route.dish_not_sent", sale_id: null },
  ]);
});

it("compares only the meal card when another card has its own receipt", async () => {
  const old = await provisionOldBox(main.db);
  const party = await seatedWith(old.venue, "Octopus");
  await charge(old, party.tabId, 1000, 0, true);
  await charge(old, party.tabId, 500, 0);
  const copy = await takeOverOnCopy(old);
  expect(await settlePendingBillPayments(deps(old))).toMatchObject({ received: 2, errors: [] });
  await addDish(old.venue, party, old.venue.offerFor("Croquettes"), "fire");
  await payRest(old, party.tabId, "cash");
  await back(old, copy);
  expect(await settlePendingBillPayments(deps(copy))).toMatchObject({ received: 2, errors: [] });
  const differences = await readPaymentDifferences(copy.venue.db);
  expect(differences).toMatchObject([{ newBox: [{ amount: 500 }] }]);
});

it("replays the cash payment even after its old receipt comes back", async () => {
  const old = await provisionOldBox(main.db);
  const { tabId } = await seatedWith(old.venue, "Octopus");
  const body = contribution("8.00", "cash");
  const pay = ({ venue }: AdvanceVenue) =>
    send(venue.app, venue.cookie, "POST", `/api/working-orders/${tabId}/payments`, body);
  const first = await pay(old);
  expect(first.status).toBe(200);
  const copy = await takeOverOnCopy(old);
  await payRest(old, tabId, "cash");
  await back(old, copy);
  const again = await pay(copy);
  expect(again.status).toBe(200);
  const { move, refundNeeds, ...facts } = first.json.payment as Record<string, unknown>;
  expect(move).toEqual({ allowed: true });
  expect(refundNeeds).toBeDefined();
  expect(again.json.payment).toEqual({ ...facts, move: { refusal: "bill.payment_settled" } });
});

it.each(["refund before copy", "refund after copy", "short", "tip"])(
  "checks an advance after a switch: %s",
  async (kind) => {
    const old = await provisionOldBox(main.db);
    const { venue } = old;
    const { tabId } = await seatedWith(venue, "Octopus");
    const payment = await charge(old, tabId, 1000, 0, true);
    const early = kind === "refund before copy";
    const pending = early ? null : await takeOverOnCopy(old);
    await confirm(old);
    if (kind.startsWith("refund")) {
      const sale = venue.db.get<{ id: string }>(
        sql`select advance_sale_id as id from bill_advances`,
      )!.id;
      await giveBackCard(venue, sale, "10.00");
    }
    const copy = pending ?? (await takeOverOnCopy(old));
    if (early) await payRest(old, tabId, "cash");
    if (kind === "short" || kind === "tip")
      copy.venue.db.run(sql`update payments set amount=${kind === "short" ? 800 : 1100}`);
    await back(old, copy);
    if (early) {
      expect(statusOn(copy, tabId)).toBe("abandoned");
      return;
    }
    await settlePendingBillPayments(deps(copy));
    const { db } = copy.venue;
    expect(db.get(sql`select state from bill_payments where id=${payment}`)).toEqual({
      state: "pending",
    });
    expect(db.all(sql`select code from incidents`)).toEqual([
      { code: "payment.bill_settle_failed" },
    ]);
  },
);
