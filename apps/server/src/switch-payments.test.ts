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
  withTablePayFirst,
  strandedPending,
  takeCashContribution,
} from "./testing/bill-venue.js";
import { billRevisionOf, printed, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { comesBack, provisionOldBox, takeOverOnCopy } from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { createOpenOrder, insertTabRound, priceTabRound, parkOrder } from "./working-order-open.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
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
      await parkOrder(deps(old), venue.cfg, {
        id,
        lines: [{ menuItemId: venue.offerFor("Octopus"), quantity: "1" }],
        zoneId: venue.zoneId,
        operatorId: venue.operatorId,
      });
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
      await markPaid(copy, id);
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

it("closes against the returned receipt when the last card fails", async () => {
  const old = await provisionOldBox(main.db);
  const { venue } = old;
  const { tabId } = await seatedWith(venue, "Octopus");
  await charge(old, tabId, 1000, 0);
  const second = await strandedPending(venue, tabId, 1000);
  const fail = (box: AdvanceVenue) =>
    inTx(box.venue, (tx) =>
      failBillPayment(tx, deps(box), box.venue.cfg, second, box.venue.clock.now().instant),
    );
  const copy = await takeOverOnCopy(old);
  await fail(old);
  await confirm(old);
  expect((await cashPayment(venue, venue.cookie, tabId, "10.00")).status).toBe(200);
  await back(old, copy);
  await confirm(copy);
  const answers = () => copy.venue.db.all(sql`select answer from copied_bill_answers`);
  expect(answers()).toEqual([]);
  await fail(copy);
  expect(answers()).toEqual([{ answer: "sold_on_old_box" }]);
  expect(await readPaymentDifferences(copy.venue.db)).toEqual([]);
});

async function markPaid(copy: AdvanceVenue, id: string) {
  const expectedRevision = await billRevisionOf(copy.venue, id);
  await inTx(copy.venue, async (tx) =>
    answerCopiedBill(
      tx,
      deps(copy),
      copy.venue.cfg,
      id,
      {
        expectedRevision,
        expectedEdit: await readBillEditState(tx, id),
        answer: "paid_on_old_box",
        oldInvoiceNumber: null,
      },
      copy.venue.operatorId,
    ),
  );
}

it.each(["Counter", "Pay first", "later collection"])(
  "warns about unsent dishes without sending them for %s",
  async (kind) => {
    const old = await provisionOldBox(main.db);
    const { venue } = old;
    const lines = [{ menuItemId: venue.offerFor("Octopus"), quantity: "1" }];
    let id = randomUUID() as string;
    if (kind === "Pay first") {
      await withTablePayFirst(venue, async () => {
        id = (await seatedWith(venue)).tabId;
        await inTx(venue, async (tx) => {
          const round = await priceTabRound(tx, venue.cfg, id, lines);
          await insertTabRound(tx, venue.cfg, round, round.rows);
        });
      });
    } else if (kind === "Counter") {
      await parkOrder(deps(old), venue.cfg, {
        id,
        lines,
        zoneId: venue.zoneId,
        operatorId: venue.operatorId,
      });
    } else {
      const now = venue.clock.now().instant;
      const later = new Date(now.getTime() + 3600000).toISOString();
      await inTx(venue, (tx) =>
        createOpenOrder(
          tx,
          { ...venue.cfg, origin: { source: "customer", deviceId: null } },
          id,
          lines,
          null,
        ),
      );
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
    if (kind !== "Pay first") await charge(old, id, 2000, 0);
    const copy = await takeOverOnCopy(old);
    const { db } = copy.venue;
    if (kind === "Pay first") await markPaid(copy, id);
    else {
      await confirm(old);
      await back(old, copy);
      await confirm(copy);
    }
    expect(await db.select().from(ticketItems)).toEqual([]);
    expect(await db.select().from(incidents)).toMatchObject([
      {
        code: "route.dish_not_sent",
        params: { workingOrderId: id, dishes: "Octopus", paidOnOldBox: true },
      },
    ]);
  },
);

it("does not report the same payment twice when a bill was reopened before the switch", async () => {
  const old = await provisionOldBox(main.db);
  const { venue } = old;
  const { tabId } = await seatedWith(venue, "Octopus");
  expect((await cashPayment(venue, venue.cookie, tabId, "20.00")).status).toBe(200);
  expect((await reopenInPlace(venue, tabId)).status).toBe(200);
  const copy = await takeOverOnCopy(old);
  await back(old, copy);
  expect(await readPaymentDifferences(copy.venue.db)).toEqual([]);
});
