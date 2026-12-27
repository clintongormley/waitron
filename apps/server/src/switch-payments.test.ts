import { collectionSchedule, incidents, ticketItems } from "@waitron/db";
import { failBillPayment } from "./bill-payment-settlement.js";
import { addDish } from "./testing/added-dish.js";
import { answerCopiedBill } from "./copied-bill-answer.js";
import { readBillEditState } from "./bill-editing.js";
import { readPaymentDifferences } from "./return-payment-differences.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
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
import { comesBack, provisionOldBox, takeOverOnCopy } from "./testing/taken-over-box.js";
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
async function charge({ venue }: AdvanceVenue, billId: string, applied: number, tip: number) {
  const id = await strandedPending(venue, billId, applied, tip);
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
  const ids = await billsSoldOnOldBox(venue.db, quiet);
  await inTx(venue, (tx) =>
    closeBillsSoldOnOldBox(tx, { ...venue.cfg, origin: jobOrigin("handover_return") }, ids, quiet),
  );
}
async function confirm(box: AdvanceVenue) {
  expect(await settlePendingBillPayments(deps(box))).toMatchObject({ received: 1, errors: [] });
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
    if (!changed) {
      const expectedRevision = await billRevisionOf(copy.venue, id);
      const { cfg, operatorId } = copy.venue;
      await inTx(copy.venue, async (tx) => {
        const expectedEdit = await readBillEditState(tx, id);
        const answer = "paid_on_old_box" as const;
        const request = { expectedEdit, expectedRevision, answer, oldInvoiceNumber: null };
        await answerCopiedBill(tx, deps(copy), cfg, id, request, operatorId);
      });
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

it("lets staff answer Paid on the old box after a full refund there", async () => {
  const old = await provisionOldBox(main.db);
  const { venue } = old;
  const { tabId } = await seatedWith(venue, "Octopus");
  await charge(old, tabId, 2000, 200);
  const copy = await takeOverOnCopy(old);
  await confirm(old);
  const saleId = await saleOf(venue, tabId);
  const reason = await inTx(venue, (tx) => reasonIdOf(tx, GIVE_AWAY_REASON));
  const request = ask("goodwill", "20.00", {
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
