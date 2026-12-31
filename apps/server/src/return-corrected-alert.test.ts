import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { addDish } from "./testing/added-dish.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it, onTestFinished, vi } from "vitest";
import { listOpenIncidents, markIncidentHandled } from "@waitron/core";
import { stampDeployment } from "@waitron/db";
import { recordFailedRefund } from "@waitron/payments";
import { decimal } from "@waitron/shared";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { attestBillCardRefundIn, attestTenderRefundIn } from "./tender-refund-sends.js";
import { advanceBills, provisionAdvanceVenue } from "./testing/advance-bills.js";
import { inTx, seatedWith, send, type BillVenue } from "./testing/bill-venue.js";
import { refundAsManager } from "./testing/bill-venue.js";
import * as cancel from "./testing/cancel-line.js";
import { replaceRefused } from "./testing/customer-fix.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import * as sale from "./testing/full-invoice-give-back.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { letTheTillPrintReceipts } from "./testing/receipt-printing-till.js";
import {
  payByCard,
  printed,
  printReopened,
  reopenInPlace,
} from "./testing/split-after-print-fixture.js";
import {
  first,
  manager,
  comp,
  sold,
  sell,
  rename,
  ok,
  answerNotPaid,
  order,
  takeOver,
  refund,
  comesBack,
  admission,
  check,
  alerts,
} from "./testing/return-both-corrected.test-support.js";

/** `box` sends a card refund the provider makes, and never hears so until its next check. */
async function sendUnheard(box: BillVenue, saleId: string, amount: string) {
  box.card.scriptNextRefund({ made: "completed", answer: "throw" });
  const [card] = box.db.all<{ id: string }>(sql`select id from tenders where method = 'card'`);
  await refund(box, saleId, amount, card!.id);
}

/** What Alerts shows on `now` once both boxes have asked the provider and `old` is back. */
async function raised(old: BillVenue, now: BillVenue) {
  for (const box of [old, now]) await check(box);
  await comesBack(old, now);
  return (await alerts(now)).map(({ params }) => params.invoice);
}

it.each([true, false])(
  "names the document both boxes corrected (shared replacement %s)",
  async (shared) => {
    const { venue, saleId } = await sold("receipt", { reader: "25.00" });
    if (shared) await replaceRefused(venue, saleId, "corrective");
    await sendUnheard(venue, saleId, "12.00");
    const spare = await takeOver(venue, "N");
    if (!shared) for (const box of [venue, spare]) await replaceRefused(box, saleId, "corrective");
    expect(await raised(venue, spare)).toContain(shared ? "R/1" : "A/1");
  },
);

it.each([
  ["A/1", "25.00", "once"],
  ["F/1", "5.00", "once"],
  ["F/1", "5.00", "by each"],
])("%s, %s sent %s: two of three boxes corrected it", async (invoice, amount, how) => {
  const { venue, saleId } = await sold("receipt", { reader: "25.00" });
  const full = invoice === "F/1" && (await sale.makeFullInvoice(venue.app, venue.cookie, saleId));
  const target = full ? full.invoiceSaleId : saleId;
  if (how === "once") await sendUnheard(venue, target, amount);
  const second = await takeOver(venue, "N");
  const third = await takeOver(second, "M");
  const card = sale.tenderOf(venue, saleId, "card");
  for (const box of how === "once" ? [] : [second, third]) await refund(box, target, amount, card);
  expect(await raised(second, third)).toEqual([invoice]);
});

it("names the receipt the old box made a full invoice, had replaced and then corrected", async () => {
  const { venue, saleId } = await sold("receipt");
  const spare = await takeOver(venue, "N");
  const { invoiceSaleId } = await sale.makeFullInvoice(venue.app, venue.cookie, saleId);
  await replaceRefused(venue, invoiceSaleId);
  for (const box of [venue, spare]) await refund(box, saleId, "5.00");
  expect(await raised(venue, spare)).toEqual(["A/1"]);
});

it("says nothing when only the old box corrected a receipt, twice", async () => {
  const { venue, saleId } = await sold("receipt");
  const spare = await takeOver(venue, "N");
  for (const amount of ["5.00", "3.00"]) await refund(venue, saleId, amount);
  expect(await raised(venue, spare)).toEqual([]);
});

it("says nothing when the customer changes here once the old box's refund is back", async () => {
  const { venue, saleId } = await sold("invoice");
  const spare = await takeOver(venue, "N");
  await refund(venue, saleId, "5.00");
  await comesBack(venue, spare);
  await rename(spare, saleId, "Dock SL");
  expect(await alerts(spare)).toEqual([]);
});

it("also speaks when this box only changed the customer, which filed no amount", async () => {
  const { venue, saleId } = await sold("invoice");
  const spare = await takeOver(venue, "N");
  await refund(venue, saleId, "5.00");
  await rename(spare, saleId, "Dock SL");
  expect(await raised(venue, spare)).toEqual(["F/1"]);
});

it.each([
  ["bill.corrected_twice", "bill.excess_refund"],
  ["bill.excess_refund", "bill.corrected_twice"],
])("a refused %s alert still lets %s be raised", async (refused, other) => {
  const { venue, saleId } = await sold("receipt", { reader: "25.00" });
  await sendUnheard(venue, saleId, "5.00");
  const spare = await takeOver(venue, "N");
  for (const box of [venue, spare]) await check(box);
  // Each also gives back 15.00 the other knows nothing of: 35.00 of the 25.00 paid.
  const card = sale.tenderOf(venue, saleId, "card");
  for (const box of [venue, spare]) await refund(box, saleId, "15.00", card);
  await comesBack(venue, spare);
  spare.db.run(sql`create trigger refuse before insert on incidents
    when new.code = ${sql.raw(`'${refused}'`)} begin select raise(abort, 'refused'); end`);
  await expect(check(spare)).rejects.toThrow("Card refund recovery failed");
  expect(await inTx(spare, listOpenIncidents)).toMatchObject([{ code: other }]);
});

it("names the bill's receipt and its deposit's when boxes corrected both, and each only once", async () => {
  const { venue, offerFor } = await provisionAdvanceVenue(first.db);
  await stampDeployment(first.db, "preproduction");
  const table = advanceBills(() => ({ venue, offerFor }));
  const billId = await table.seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
  const deposit = await table.cardDeposit(billId, "22.00", "reader");
  await table.payRest(billId, "49.50");
  const saleId = await table.restId(billId);
  await refund(venue, saleId, "49.50");
  const second = await takeOver(venue, "N");
  await refund(venue, saleId, "2.00", sale.tenderOf(venue, deposit, "card"));
  await sendUnheard(second, saleId, "2.00");
  const third = await takeOver(second, "M");
  expect((await raised(venue, third)).sort()).toEqual(["A/1", "A/2"]);
  expect((await raised(second, third)).sort()).toEqual(["A/1", "A/2"]);
});

it("still says its own correction of a deposit printed, once the old box's is back", async () => {
  const { venue, offerFor } = await provisionAdvanceVenue(first.db);
  await stampDeployment(first.db, "preproduction");
  await letTheTillPrintReceipts(venue);
  const table = advanceBills(() => ({ venue, offerFor }));
  const billId = await table.seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
  const deposit = await table.cardDeposit(billId, "22.00", "reader");
  await table.payRest(billId, "49.50");
  const saleId = await table.restId(billId);
  await refund(venue, saleId, "49.50");
  const spare = await takeOver(venue, "N");
  const card = sale.tenderOf(venue, deposit, "card");
  for (const box of [venue, spare]) {
    await refund(box, saleId, "2.00", card);
    box.db.run(sql`update print_jobs set status = 'done'`);
  }
  const [filed] = spare.db.all<{ id: string }>(
    sql`select id from invoice_corrections order by rowid desc`,
  );
  const url = `/api/invoice-corrections/${filed!.id}`;
  const printed = async () =>
    (await send(spare.app, spare.cookie, "GET", url)).json.receiptPrint as unknown;
  expect(await printed()).toEqual({ status: "done", thisDevice: true });
  await comesBack(venue, spare);
  expect(await printed()).toEqual({ status: "done", thisDevice: true });
});

async function close(box: BillVenue, billId: string) {
  ok(await pressClose(box, box.cookie, billId));
}

it("alerts on a refund both corrected after the old box gave a dish's money back", async () => {
  const { venue, saleId, billId, paid } = await sold("receipt", { reader: "37.00" }, "House salad");
  await reopenInPlace(venue, billId);
  const allowed = { reasonId: await inTx(venue, cancel.cancelReasonId), approver: manager(venue) };
  await cancel.cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2, undefined, allowed);
  const back = await refundAsManager(venue, billId, paid, "12.00", { overpaid: true });
  expect(back.status, JSON.stringify(back.json)).toBe(200);
  await close(venue, billId);
  await sendUnheard(venue, saleId, "5.00");
  expect(await raised(venue, await takeOver(venue, "N"))).toEqual(["A/1"]);
});

it("names the receipt when less was given back than was asked for", async () => {
  const { venue, saleId } = await sold("receipt", { reader: "25.00" });
  const press = { submissionId: crypto.randomUUID(), override: manager(venue) };
  const vat = (gross: string) => previewedSplit(venue, saleId, { gross });
  const file = { ...press, expectedSplit: await vat("3.00") };
  const ask = { gross: "5.00", expectedSplit: await vat("5.00"), reasonId: await comp(venue) };
  const id = await openedCorrection(venue, saleId, { ...press, ...ask }, venue.cookie);
  const tenderId = sale.tenderOf(venue, saleId, "card");
  const money = { tenderId, appliedAmount: "3.00", tipAmount: "0.00", reason: "Cold" };
  const sent = { ...press, ...money, invoiceCorrectionId: id };
  await send(venue.app, venue.cookie, "POST", `/api/transactions/${saleId}/refunds`, sent);
  const spare = await takeOver(venue, "N");
  for (const { app, cookie } of [venue, spare])
    await send(app, cookie, "POST", `/api/invoice-corrections/${id}/file`, file);
  expect(await raised(venue, spare)).toEqual(["A/1"]);
});

it("says once that boxes corrected one invoice, and not again after a person marks it handled", async () => {
  const { venue: oldest, saleId } = await sold("invoice", { reader: "25.00" });
  const way = sale.tenderOf(oldest, saleId, "card");
  const bothFinish = async (box: BillVenue, amount: string, code: string) => {
    await sendUnheard(box, saleId, amount);
    const next = await takeOver(box, code);
    await rename(box, saleId, `Pier ${code} SL`);
    await comesBack(box, next);
    expect(await alerts(next)).toEqual([]);
    await check(box);
    return next;
  };
  const venue = await takeOver(oldest, "N");
  await refund(oldest, saleId, "5.00", way);
  await refund(venue, saleId, "5.00", way);
  const spare = await bothFinish(venue, "5.00", "M");
  // Each also gives back 5.00 of its own, which the other knows nothing of; so does the oldest.
  for (const box of [venue, spare]) await refund(box, saleId, "5.00", way);
  const last = await bothFinish(spare, "4.00", "O");
  const handle = async () => {
    const open = await alerts(last);
    const params = { invoice: "F/1", receipt: false, orderId: expect.any(String) };
    expect(open).toMatchObject([{ code: "bill.corrected_twice", severity: "error", params }]);
    const mark = { id: open[0]!.id, personId: last.adminId, handledAt: new Date() };
    await inTx(last, (tx) => markIncidentHandled(tx, mark));
  };
  await comesBack(oldest, last);
  await handle();
  for (const old of [venue, venue, spare]) {
    await comesBack(old, last);
    expect(await alerts(last)).toEqual([]);
  }
  const later = await takeOver(last, "P");
  for (const old of [oldest, venue, spare, last]) await comesBack(old, later);
  expect(await alerts(later)).toEqual([]);
});

describe("a reopened bill's refund (A2428)", () => {
  /** 37.00 paid, by card unless `part` says, reopened, and the 12.00 salad taken off: 12.00 to give back. */
  async function saladOff(
    kind: "receipt" | "invoice" = "receipt",
    part: sale.Part = { reader: "37.00" },
  ) {
    const bill = await sold(kind, part, "House salad");
    await takeOff(bill.venue, bill.billId);
    return bill;
  }
  type Bill = Awaited<ReturnType<typeof saladOff>>;

  async function takeOff(box: BillVenue, billId: string, line = 2) {
    expect((await reopenInPlace(box, billId)).status).toBe(200);
    const reasonId = await inTx(box, cancel.cancelReasonId);
    const allowed = { reasonId, approver: manager(box) };
    ok(await cancel.cancelItemHttp(box.db, box.app, box.cookie, billId, line, undefined, allowed));
  }

  const giveBack = async (box: BillVenue, bill: Bill, amount = "12.00") =>
    ok(await refundAsManager(box, bill.billId, bill.paid, amount, { overpaid: true }));

  /** The provider makes the refund and `box` does not hear so until its next check. */
  function giveBackUnheard(box: BillVenue, bill: Bill, amount?: string) {
    box.card.scriptNextRefund({ made: "completed", answer: "throw" });
    return giveBack(box, bill, amount);
  }

  async function keepAsTip(box: BillVenue, billId: string, overpaid = "12.00") {
    const url = `/api/working-orders/${billId}/overpaid/keep-as-tip`;
    const body = { submissionId: randomUUID(), overpaid };
    ok(await send(box.app, box.cookie, "POST", url, body));
  }

  /** The spare after an emergency switch, whose open bills ask "Has this table paid?". */
  async function switched(from: BillVenue, code = "N") {
    const spare = await takeOver(from, code);
    await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
    return spare;
  }

  /** `box` hears of the refund, then staff answer that question and print the bill. */
  async function finish(box: BillVenue, billId: string) {
    await check(box);
    await answerNotPaid(box, billId);
    ok(await printReopened(box, billId));
  }

  /** What each correction of money took off, in cents, in the order stored. */
  const corrected = (box: BillVenue) =>
    box.db
      .all<{ total: number }>(
        sql`select total from sales where corrects_sale_id is not null and total <> 0 order by rowid`,
      )
      .map(({ total }) => total);
  const told = async (box: BillVenue) => (await alerts(box)).map(({ params }) => params.invoice);

  it.each([
    ["receipt", "A/1"],
    ["invoice", "F/1"],
  ] as const)("corrected on a %s by both boxes is said once", async (kind, invoice) => {
    const bill = await saladOff(kind);
    await giveBackUnheard(bill.venue, bill);
    const spare = await switched(bill.venue);
    await check(bill.venue);
    await close(bill.venue, bill.billId);
    await finish(spare, bill.billId);
    for (const box of [bill.venue, spare]) expect(corrected(box)).toEqual([-1200]);
    expect(await alerts(spare)).toEqual([]);
    await comesBack(bill.venue, spare);
    expect(corrected(spare)).toEqual([-1200, -1200]);
    const params = { invoice, receipt: kind === "receipt", orderId: bill.billId };
    const open = await alerts(spare);
    expect(open).toMatchObject([{ code: "bill.corrected_twice", severity: "error", params }]);
    const mark = { id: open[0]!.id, personId: spare.adminId, handledAt: new Date() };
    await inTx(spare, (tx) => markIncidentHandled(tx, mark));
    await comesBack(bill.venue, spare);
    expect(await alerts(spare)).toEqual([]);
  });

  it("warns when this box changes only the VAT split after the correction returns", async () => {
    const { venue, offerFor } = await provisionAdvanceVenue(first.db);
    await stampDeployment(first.db, "preproduction");
    await letTheTillPrintReceipts(venue);
    const table = advanceBills(() => ({ venue, offerFor }));
    const billId = await table.seatedTakeaway("Salad bowl", "Small plate", "Wine");
    await table.payRest(billId, "35.00");
    const { partyId } = venue.db.all<{ partyId: string }>(
      sql`select party_id as partyId from working_orders where id = ${billId}`,
    )[0]!;
    const spare = await takeOver(venue, "N", async () => {
      await takeOff(venue, billId, 3);
      ok(await printReopened(venue, billId));
      await sale.makeFullInvoice(venue.app, venue.cookie, await table.restId(billId));
    });
    await comesBack(venue, spare);
    await takeOff(spare, billId, 1);
    await addDish(spare, { partyId, tabId: billId }, offerFor("Wine"), "fire");
    ok(await printReopened(spare, billId));
    expect(
      spare.db.all(sql`select total, json_array_length(vat_breakdown) as rates from sales
      where node_id = ${spare.cfg.nodeId} and corrects_sale_id is not null`),
    ).toEqual([{ total: 0, rates: 2 }]);
    expect(await alerts(spare)).toMatchObject([
      {
        code: "bill.corrected_twice",
        params: { invoice: "A/1", receipt: true, orderId: billId },
      },
    ]);
  });

  it("names the receipt once when this box corrects the full invoice after the records return", async () => {
    const bill = await sold("receipt", { cash: "37.00" }, "House salad");
    const { venue, billId, saleId } = bill;
    const spare = await takeOver(venue, "N", async () => {
      await takeOff(venue, billId);
      await giveBack(venue, bill);
      await close(venue, billId);
      await sale.makeFullInvoice(venue.app, venue.cookie, saleId);
    });
    await comesBack(venue, spare);
    expect(await alerts(spare)).toEqual([]);

    await takeOff(spare, billId, 1);
    ok(await printReopened(spare, billId));
    expect(await alerts(spare)).toMatchObject([
      {
        code: "bill.corrected_twice",
        params: { invoice: "A/1", receipt: true, orderId: billId },
      },
    ]);
  });

  it("is said by a third box, whether it or the second corrected it", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill);
    const second = await switched(bill.venue);
    const early = await switched(second, "M");
    await check(bill.venue);
    await close(bill.venue, bill.billId);
    for (const box of [second, early]) await finish(box, bill.billId);
    const late = await switched(second, "O");
    await comesBack(second, early);
    expect(await told(early)).toEqual(["A/1"]);
    await comesBack(bill.venue, late);
    expect(await told(late)).toEqual(["A/1"]);
  });

  it("is said once when both boxes finished a part and each gave back the rest itself", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill, "5.00");
    const spare = await switched(bill.venue);
    await check(bill.venue);
    await giveBack(bill.venue, bill, "7.00");
    await close(bill.venue, bill.billId);
    await check(spare);
    await answerNotPaid(spare, bill.billId);
    await giveBack(spare, bill, "7.00");
    await close(spare, bill.billId);
    for (const box of [bill.venue, spare]) expect(corrected(box)).toEqual([-1200]);
    await comesBack(bill.venue, spare);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said once when the dish is then paid for again and given back again", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill);
    const spare = await switched(bill.venue);
    await check(bill.venue);
    await close(bill.venue, bill.billId);
    await finish(spare, bill.billId);
    ok(await reopenInPlace(spare, bill.billId));
    await order(spare, bill.billId, "House salad");
    const again = await sale.payPart(spare, bill.billId, { cash: "12.00" });
    await takeOff(spare, bill.billId, 3);
    await giveBack(spare, { ...bill, paid: again! });
    await close(spare, bill.billId);
    expect(corrected(spare)).toEqual([-1200, 1200, -1200]);
    await comesBack(bill.venue, spare);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it.each([
    ["gave it back", "gave it back", "before"],
    ["gave it back", "gave it back", "after"],
    ["gave it back", "kept it as a tip", "before"],
    ["kept it as a tip", "kept it as a tip", "before"],
  ])("is said when the old box %s and the new box %s itself", async (old, now, reopened) => {
    const bill = await sold("receipt", { reader: "37.00" }, "House salad");
    const settle = (box: BillVenue, how: string) =>
      how === "gave it back" ? giveBack(box, bill) : keepAsTip(box, bill.billId);
    if (reopened === "before") await takeOff(bill.venue, bill.billId);
    // The copy misses what the old box does last, before anybody switches.
    const switching = await takeOver(bill.venue, "N", async () => {
      if (reopened === "after") await takeOff(bill.venue, bill.billId);
      await settle(bill.venue, old);
      await close(bill.venue, bill.billId);
    });
    await inTx(switching, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
    if (reopened === "after") await takeOff(switching, bill.billId);
    else await answerNotPaid(switching, bill.billId);
    await settle(switching, now);
    await close(switching, bill.billId);
    for (const box of [bill.venue, switching]) expect(corrected(box)).toEqual([-1200]);
    await comesBack(bill.venue, switching);
    expect(corrected(switching)).toEqual([-1200, -1200]);
    expect(await told(switching)).toEqual(["A/1"]);
  });

  /** Two boxes whose clocks differ: from the last copy the new box's runs `offset` minutes off the
   * old one's. `old(minute)` and `now(minute)` put a box's clock at that minute after the start. */
  function clocks(offset: number) {
    const start = Date.now();
    vi.useFakeTimers({ toFake: ["Date"], now: start });
    onTestFinished(() => void vi.useRealTimers());
    const old = (minute: number) => void vi.setSystemTime(start + minute * 60_000);
    return { old, now: (minute: number) => old(minute + offset) };
  }

  it.each([-10, 0, 10])(
    "is said of one refund with the new clock %i minutes off",
    async (offset) => {
      const { old, now } = clocks(offset);
      const bill = await saladOff();
      await giveBackUnheard(bill.venue, bill);
      now(2);
      const spare = await switched(bill.venue);
      old(2.5);
      await check(bill.venue);
      await close(bill.venue, bill.billId);
      now(3);
      await finish(spare, bill.billId);
      now(20);
      await comesBack(bill.venue, spare);
      expect(await told(spare)).toEqual(["A/1"]);
    },
  );

  it.each([
    [0, 2, "gave it back"],
    [0, 2, "kept it as a tip"],
    [-10, 11, "gave it back"],
    [10, 2, "gave it back"],
  ])(
    "is said of a refund the copy never held: %i minutes off, switched at %i, and the new box %s",
    async (offset, minute, how) => {
      const { old, now } = clocks(offset);
      const bill = await saladOff();
      const spare = await takeOver(bill.venue, "N", async () => {
        await giveBackUnheard(bill.venue, bill);
        old(3);
        await check(bill.venue);
        await close(bill.venue, bill.billId);
        now(minute);
      });
      await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
      now(minute + 5);
      await answerNotPaid(spare, bill.billId);
      if (how === "gave it back") await giveBack(spare, bill);
      else await keepAsTip(spare, bill.billId);
      await close(spare, bill.billId);
      for (const box of [bill.venue, spare]) expect(corrected(box)).toEqual([-1200]);
      await comesBack(bill.venue, spare);
      expect(await told(spare)).toEqual(["A/1"]);
    },
  );

  /** The salad ordered, paid for and taken off again, which leaves 12.00 to give back. */
  async function saladOffAgain(box: BillVenue, bill: Bill, way = "reader"): Promise<Bill> {
    ok(await reopenInPlace(box, bill.billId));
    await order(box, bill.billId, "House salad");
    const paid = await sale.payPart(box, bill.billId, { [way]: "12.00" } as sale.Part);
    await takeOff(box, bill.billId, 3);
    return { ...bill, paid: paid! };
  }

  it("is said when the old box finished a part before the copy and each gave back the rest itself", async () => {
    const { old, now } = clocks(-10);
    const bill = await saladOff();
    await giveBack(bill.venue, bill, "5.00");
    now(2);
    const spare = await switched(bill.venue);
    old(2.5);
    await giveBack(bill.venue, bill, "7.00");
    await close(bill.venue, bill.billId);
    now(3);
    await answerNotPaid(spare, bill.billId);
    await giveBack(spare, bill, "7.00");
    await close(spare, bill.billId);
    for (const box of [bill.venue, spare]) expect(corrected(box)).toEqual([-1200]);
    now(20);
    await comesBack(bill.venue, spare);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said once when the old box had also corrected an earlier refund", async () => {
    const bill = await saladOff();
    await giveBack(bill.venue, bill);
    await close(bill.venue, bill.billId);
    const again = await saladOffAgain(bill.venue, bill);
    await giveBackUnheard(bill.venue, again);
    const spare = await switched(bill.venue);
    await check(bill.venue);
    await close(bill.venue, bill.billId);
    await finish(spare, bill.billId);
    await comesBack(bill.venue, spare);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  /** A person says how the refund `box` is waiting for ended; it then has no provider reference. */
  async function confirmByHand(box: BillVenue, outcome: "completed" | "failed" = "completed") {
    const waiting = sql`select id, tender_id as tenderId from refunds where state = 'pending'`;
    const [refund] = box.db.all<{ id: string; tenderId: string | null }>(waiting);
    const attest = refund!.tenderId ? attestTenderRefundIn : attestBillCardRefundIn;
    const said = { attestedBy: box.adminId, note: "The provider confirmed it, case 42" };
    const deps = { ...box, admission, refundProviderFor: async () => box.card };
    await inTx(box, async (tx) => void (await attest(tx, deps, refund!.id, outcome, said)));
  }

  it("is said when a person confirmed on each box a refund only that box sent", async () => {
    const bill = await saladOff();
    const sendAndConfirm = async (box: BillVenue) => {
      await giveBackUnheard(box, bill);
      await confirmByHand(box);
      await close(box, bill.billId);
    };
    const spare = await takeOver(bill.venue, "N", () => sendAndConfirm(bill.venue));
    await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
    await answerNotPaid(spare, bill.billId);
    await sendAndConfirm(spare);
    for (const box of [bill.venue, spare]) expect(corrected(box)).toEqual([-1200]);
    await comesBack(bill.venue, spare);
    expect(corrected(spare)).toEqual([-1200, -1200]);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said when the new box sends and confirms its own only once the old box's is back", async () => {
    const bill = await saladOff();
    const spare = await takeOver(bill.venue, "N", async () => {
      await giveBackUnheard(bill.venue, bill);
      await confirmByHand(bill.venue);
      await close(bill.venue, bill.billId);
    });
    await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
    await answerNotPaid(spare, bill.billId);
    await order(spare, bill.billId, "Steak");
    await sale.payPart(spare, bill.billId, { cash: "13.00" });
    await comesBack(bill.venue, spare);
    await takeOff(spare, bill.billId, 3);
    await giveBackUnheard(spare, bill, "13.00");
    await confirmByHand(spare);
    expect(corrected(spare)).toEqual([1300, -1200]);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said for a refund the new box's provider refused", async () => {
    const bill = await saladOff();
    const spare = await takeOver(bill.venue, "N", async () => {
      await giveBackUnheard(bill.venue, bill);
      await confirmByHand(bill.venue);
      await close(bill.venue, bill.billId);
    });
    const [card] = spare.db.all<{ provider: string; paymentRef: string }>(
      sql`select provider, payment_ref as paymentRef from payments`,
    );
    const refused = { ...card!, amount: decimal("12.00") };
    await inTx(spare, (tx) => recordFailedRefund(tx, refused));
    await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
    await answerNotPaid(spare, bill.billId);
    await keepAsTip(spare, bill.billId);
    await close(spare, bill.billId);
    await comesBack(bill.venue, spare);
    expect(corrected(spare)).toEqual([-1200, -1200]);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is not said when the old box only changed the customer after the refund", async () => {
    const bill = await saladOff("invoice");
    await giveBackUnheard(bill.venue, bill, "5.00");
    const spare = await switched(bill.venue);
    for (const box of [bill.venue, spare]) await check(box);
    await rename(bill.venue, bill.saleId, "Pier SL");
    await answerNotPaid(spare, bill.billId);
    await giveBack(spare, bill, "7.00");
    await close(spare, bill.billId);
    await comesBack(bill.venue, spare);
    expect(corrected(spare)).toEqual([-1200]);
    expect(await alerts(spare)).toEqual([]);
  });

  it("is said when the old box then sold the same dish again", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill);
    const spare = await switched(bill.venue);
    await check(bill.venue);
    await close(bill.venue, bill.billId);
    await finish(spare, bill.billId);
    ok(await reopenInPlace(bill.venue, bill.billId));
    await order(bill.venue, bill.billId, "House salad");
    await sale.payPart(bill.venue, bill.billId, { cash: "12.00" });
    expect(corrected(bill.venue)).toEqual([-1200, 1200]);
    await comesBack(bill.venue, spare);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said when the old box's correction came to more to pay", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill, "5.00");
    const spare = await switched(bill.venue);
    for (const box of [bill.venue, spare]) await check(box);
    await order(bill.venue, bill.billId, "Steak");
    await sale.payPart(bill.venue, bill.billId, { cash: "18.00" });
    await answerNotPaid(spare, bill.billId);
    await giveBack(spare, bill, "7.00");
    await close(spare, bill.billId);
    expect([bill.venue, spare].map(corrected)).toEqual([[1300], [-1200]]);
    await comesBack(bill.venue, spare);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it.each(["gave it back", "sold more"])(
    "is said of a refund that came back unfinished, once the new box, which %s, finishes it",
    async (how) => {
      const bill = await saladOff();
      const spare = await takeOver(bill.venue, "N", async () => {
        await giveBack(bill.venue, bill);
        await close(bill.venue, bill.billId);
        await sendUnheard(bill.venue, bill.saleId, "5.00");
      });
      await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
      await answerNotPaid(spare, bill.billId);
      if (how === "gave it back") {
        await giveBack(spare, bill);
        await close(spare, bill.billId);
      } else {
        await order(spare, bill.billId, "Steak");
        await sale.payPart(spare, bill.billId, { cash: "13.00" });
      }
      const own = how === "gave it back" ? [{ amount: 1200 }] : [];
      const finished = () =>
        spare.db.all(
          sql`select amount from payment_refunds where state = 'succeeded' order by rowid`,
        );
      await comesBack(bill.venue, spare);
      expect(finished()).toEqual(own);
      expect(await told(spare)).toEqual(["A/1"]);
      expect(finished()).toEqual([...own, { amount: 500 }]);
      expect(await told(spare)).toEqual(["A/1"]);
    },
  );

  it("is said once when the last box finished two refunds and the box that is back held one", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill, "5.00");
    const second = await switched(bill.venue);
    await check(bill.venue);
    await giveBack(bill.venue, bill, "7.00");
    await close(bill.venue, bill.billId);
    await check(second);
    await answerNotPaid(second, bill.billId);
    await giveBackUnheard(second, bill, "7.00");
    const third = await switched(second, "M");
    await finish(third, bill.billId);
    for (const box of [bill.venue, third]) expect(corrected(box)).toEqual([-1200]);
    await comesBack(bill.venue, third);
    expect(await told(third)).toEqual(["A/1"]);
  });

  it("is said of a refund a person confirmed on each box, whatever else each gave back", async () => {
    const other = await saladOff();
    const next = await sell(other.venue, "receipt", { reader: "37.00" }, "House salad");
    const bill = { ...next, venue: other.venue };
    await takeOff(bill.venue, bill.billId);
    bill.venue.card.scriptNextRefund({ made: false, answer: "throw" });
    await giveBack(bill.venue, bill);
    await confirmByHand(bill.venue, "failed");
    await giveBackUnheard(bill.venue, bill);
    const spare = await switched(bill.venue);
    for (const box of [bill.venue, spare]) await confirmByHand(box);
    await close(bill.venue, bill.billId);
    // Each also sends a refund of its own for the bill reopened first.
    await giveBackUnheard(bill.venue, other);
    await confirmByHand(bill.venue);
    await close(bill.venue, other.billId);
    await answerNotPaid(spare, other.billId);
    await giveBack(spare, other);
    await close(spare, other.billId);
    await answerNotPaid(spare, bill.billId);
    ok(await printReopened(spare, bill.billId));
    for (const box of [bill.venue, spare]) expect(corrected(box)).toEqual([-1200, -1200]);
    await comesBack(bill.venue, spare);
    const said = (await alerts(spare)).map(({ params }) => params.orderId);
    expect(said.sort()).toEqual([other.billId, bill.billId].sort());
  });

  it("is said when a person confirmed on each box a refund of a different card payment", async () => {
    const bill = await saladOff();
    await giveBack(bill.venue, bill);
    await close(bill.venue, bill.billId);
    const again = await saladOffAgain(bill.venue, bill);
    const sendAndConfirm = async (box: BillVenue, of: Bill) => {
      await giveBackUnheard(box, of);
      await confirmByHand(box);
      await close(box, bill.billId);
    };
    const spare = await takeOver(bill.venue, "N", () => sendAndConfirm(bill.venue, bill));
    await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
    await answerNotPaid(spare, bill.billId);
    await sendAndConfirm(spare, again);
    const own = [-1200, 1200, -1200];
    for (const box of [bill.venue, spare]) expect(corrected(box)).toEqual(own);
    await comesBack(bill.venue, spare);
    expect(corrected(spare)).toEqual([...own, -1200]);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said when each box gave back its own cash", async () => {
    const bill = await saladOff("receipt", { cash: "37.00" });
    const spare = await takeOver(bill.venue, "N", async () => {
      await giveBack(bill.venue, bill);
      await close(bill.venue, bill.billId);
    });
    await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
    await answerNotPaid(spare, bill.billId);
    await giveBack(spare, bill);
    await close(spare, bill.billId);
    await comesBack(bill.venue, spare);
    expect(corrected(spare)).toEqual([-1200, -1200]);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said of a kept tip's refund both boxes finished", async () => {
    const bill = await saladOff();
    await keepAsTip(bill.venue, bill.billId);
    await close(bill.venue, bill.billId);
    bill.venue.card.scriptNextRefund({ made: "completed", answer: "throw" });
    const url = `/api/working-orders/${bill.billId}/payments/${bill.paid}/refunds`;
    const body = {
      submissionId: randomUUID(),
      keptTip: true,
      appliedAmount: "0.00",
      reason: "Tip",
    };
    const tip = { ...body, tipAmount: "5.00", override: manager(bill.venue) };
    ok(await send(bill.venue.app, bill.venue.cookie, "POST", url, tip));
    const spare = await switched(bill.venue);
    for (const box of [bill.venue, spare]) {
      await check(box);
      await takeOff(box, bill.billId, 1);
      await keepAsTip(box, bill.billId, "25.00");
      await close(box, bill.billId);
    }
    await comesBack(bill.venue, spare);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said only of the second box's correction when a third corrects the bill again", async () => {
    const { old, now } = clocks(-10);
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill);
    now(2);
    const second = await switched(bill.venue);
    old(2.5);
    await check(bill.venue);
    await close(bill.venue, bill.billId);
    now(3);
    await finish(second, bill.billId);
    old(4);
    const third = await switched(second, "M");
    await giveBack(third, await saladOffAgain(third, bill, "cash"));
    await close(third, bill.billId);
    now(20);
    await comesBack(bill.venue, third);
    expect(await told(third)).toEqual(["A/1"]);
    const said = sql`select sale_id as id from incidents where code = 'bill.corrected_twice'`;
    const own = sql`select id from sales where node_id = ${second.cfg.nodeId}`;
    expect(third.db.all(said)).toEqual(third.db.all(own));
  });

  it.each([0, 1])(
    "is said only of the last box's correction of a refund it shares, %i boxes before",
    async (earlier) => {
      const { old, now } = clocks(-10);
      const bill = await saladOff();
      const closed = earlier ? await switched(bill.venue, "O") : bill.venue;
      if (earlier) await answerNotPaid(closed, bill.billId);
      await giveBack(closed, bill);
      await close(closed, bill.billId);
      now(2);
      const second = await switched(closed);
      await takeOff(second, bill.billId, 1);
      await giveBackUnheard(second, bill, "25.00");
      old(3);
      const third = await switched(second, "M");
      await check(second);
      await close(second, bill.billId);
      await finish(third, bill.billId);
      now(20);
      await comesBack(second, third);
      expect(await told(third)).toEqual(["A/1"]);
    },
  );

  it("is not said when only one box corrected it", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill);
    const spare = await switched(bill.venue);
    for (const box of [bill.venue, spare]) await check(box);
    await close(bill.venue, bill.billId);
    await comesBack(bill.venue, spare);
    expect(corrected(spare)).toEqual([-1200]);
    expect(await alerts(spare)).toEqual([]);
  });

  it("is still said when staff changed the bill further before closing it", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill);
    const spare = await switched(bill.venue);
    for (const box of [bill.venue, spare]) await check(box);
    await close(bill.venue, bill.billId);
    await answerNotPaid(spare, bill.billId);
    await order(spare, bill.billId, "Steak");
    await sale.payPart(spare, bill.billId, { cash: "25.00" });
    expect(corrected(spare)).toEqual([1300]);
    await comesBack(bill.venue, spare);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said of a printed bill's part payment, which no sale holds yet", async () => {
    const { venue } = await sold("receipt");
    const party = await printed(venue, await seatedWith(venue, "Steak", "House salad"));
    const billId = party.tabId;
    const paid = await payByCard(venue, billId, "30.00");
    seedUnserved(venue, billId, 2);
    await takeOff(venue, billId);
    const bill = { venue, billId, paid, saleId: await sale.saleOf(venue, billId) };
    await giveBackUnheard(venue, bill, "5.00");
    const spare = await switched(venue);
    await check(venue);
    await close(venue, billId);
    await finish(spare, billId);
    for (const box of [venue, spare]) expect(corrected(box)).toEqual([-1200]);
    await comesBack(venue, spare);
    expect(await told(spare)).toEqual(["A/2"]);
  });

  it("is said once, of the deposit's receipt, when a deposit's money went back", async () => {
    const { venue, offerFor } = await provisionAdvanceVenue(first.db);
    await stampDeployment(first.db, "preproduction");
    await letTheTillPrintReceipts(venue);
    const table = advanceBills(() => ({ venue, offerFor }));
    const billId = await table.seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    await table.cardDeposit(billId, "22.00", "reader");
    await table.payRest(billId, "49.50");
    const saleId = await table.restId(billId);
    const [deposit] = venue.db.all<{ id: string }>(
      sql`select bill_payment_id as id from bill_advances`,
    );
    await takeOff(venue, billId);
    await giveBackUnheard(venue, { venue, billId, saleId, paid: deposit!.id }, "11.00");
    const spare = await switched(venue);
    await check(venue);
    await close(venue, billId);
    await finish(spare, billId);
    for (const box of [venue, spare]) expect(corrected(box)).toEqual([-1100]);
    await comesBack(venue, spare);
    const said = (await alerts(spare)).filter(({ code }) => code === "bill.corrected_twice");
    expect(said.map(({ params }) => params.invoice)).toEqual(["A/1"]);
  });

  it("is not said when the old box's correction is back first: the new box files none (A2463)", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill);
    const spare = await switched(bill.venue);
    for (const box of [bill.venue, spare]) await check(box);
    await close(bill.venue, bill.billId);
    await comesBack(bill.venue, spare);
    await finish(spare, bill.billId);
    expect(corrected(spare)).toEqual([-1200]);
    expect(await alerts(spare)).toEqual([]);
  });
});
