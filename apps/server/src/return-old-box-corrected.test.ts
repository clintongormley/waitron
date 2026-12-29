import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { latestVersionOf, listOpenIncidents } from "@waitron/core";
import { kitchenCourses, stampDeployment } from "@waitron/db";
import * as records from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { addSetMenuDishes } from "@waitron/menu";
import { saleId as brandSaleId } from "@waitron/shared";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { deferredCloseVenue } from "./testing/deferred-close-fixture.js";
import { returnMoney, warnMissingMoney } from "./return-money-alert.js";
import { reopenedBillMoney } from "./reopened-bill-money.js";
import { readBillEditState } from "./bill-editing.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { advanceBills, provisionAdvanceVenue } from "./testing/advance-bills.js";
import {
  inTx,
  partyRevisionOf,
  seatedWith,
  send,
  tabWith,
  type BillVenue,
} from "./testing/bill-venue.js";
import { refundAsManager } from "./testing/bill-venue.js";
import { clearOldActivityLog } from "./housekeeping.js";
import { closingEditsForTest } from "./testing/party-close-fixture.js";
import { holdTenPercent } from "./testing/bill-discounts.js";
import * as cancel from "./testing/cancel-line.js";
import * as sale from "./testing/full-invoice-give-back.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { letTheTillPrintReceipts } from "./testing/receipt-printing-till.js";
import { priceSetMenuDish, setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import {
  billRevisionOf,
  dishesOf,
  finishTable,
  payByCard,
  printed,
  printReopened,
  reopenInPlace,
  reopeningsOf,
} from "./testing/split-after-print-fixture.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import {
  first,
  manager,
  comp,
  sold,
  rename,
  ok,
  answerNotPaid,
  order,
  takeOver,
  refund,
  comesBack,
} from "./testing/return-both-corrected.test-support.js";

describe("a bill the old box corrected, whose records came back (A2463)", () => {
  type Bill = { venue: BillVenue; billId: string; saleId: string; paid: string };

  /** A table's bill of `dishes`, printed and paid whole by card. */
  async function paidTable(on: BillVenue, amount: string, ...dishes: string[]): Promise<Bill> {
    const { tabId: billId } = await printed(on, await seatedWith(on, ...dishes));
    const paid = await payByCard(on, billId, amount);
    return { venue: on, billId, paid, saleId: await sale.saleOf(on, billId) };
  }
  /** 37.00 paid by card at a table, and its records' box. */
  async function paid37(kind: "receipt" | "invoice" = "receipt"): Promise<Bill> {
    if (kind === "invoice") return sold(kind, { reader: "37.00" }, "House salad");
    const { venue } = await sold("receipt");
    return paidTable(venue, "37.00", "Steak", "House salad");
  }

  const partyOf = (box: BillVenue, billId: string) =>
    box.db.all<{ partyId: string }>(
      sql`select party_id as partyId from working_orders where id = ${billId}`,
    )[0]!;

  /** 71.50, `amount` of it a card deposit with its own receipt. */
  async function withDeposit(until = "paid", amount = "22.00", rest = "49.50") {
    const { venue, offerFor } = await provisionAdvanceVenue(first.db);
    await stampDeployment(first.db, "preproduction");
    await letTheTillPrintReceipts(venue);
    const table = advanceBills(() => ({ venue, offerFor }));
    const billId = await table.seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    const deposit = await table.cardDeposit(billId, amount, "reader");
    if (until === "paid") await table.payRest(billId, rest);
    else await printed(venue, { ...partyOf(venue, billId), tabId: billId });
    const saleId = await table.restId(billId);
    const [paid] = venue.db.all<{ id: string }>(
      sql`select bill_payment_id as id from bill_advances`,
    );
    return { deposit, bill: { venue, billId, saleId, paid: paid!.id } };
  }
  /** Asks to give `amount` of the sale `saleId` back on its card. */
  async function askRefund(on: BillVenue, saleId: string, amount: string) {
    const way = { way: sale.tenderOf(on, saleId, "card") };
    const asked = sale.ask("goodwill", amount, way);
    const body = await sale.giveBackBody(on, on.cookie, saleId, asked, await comp(on));
    const url = `/api/transactions/${saleId}/give-back`;
    return send(on.app, on.cookie, "POST", url, { ...body, override: manager(on) });
  }

  async function cancelLine(box: BillVenue, billId: string, line: number) {
    const reasonId = await inTx(box, cancel.cancelReasonId);
    const allowed = { reasonId, approver: manager(box) };
    ok(await cancel.cancelItemHttp(box.db, box.app, box.cookie, billId, line, undefined, allowed));
  }
  async function takeOff(box: BillVenue, billId: string, line = 2) {
    ok(await reopenInPlace(box, billId));
    await cancelLine(box, billId, line);
  }
  const giveBack = async ({ venue, billId, paid }: Bill, amount = "12.00") =>
    ok(await refundAsManager(venue, billId, paid, amount, { overpaid: true }));
  const isOpen = (box: BillVenue, billId: string) => reopeningsOf(box, billId).at(-1) === null;
  const reopenIfClosed = async (box: BillVenue, billId: string) => {
    if (!isOpen(box, billId)) ok(await reopenInPlace(box, billId));
  };
  const printIfOpen = async (box: BillVenue, billId: string) => {
    if (isOpen(box, billId)) ok(await printReopened(box, billId));
  };
  const goodwill = ({ venue, saleId }: Bill, amount = "5.00") =>
    refund(venue, saleId, amount, sale.tenderOf(venue, saleId, "card"));

  /** Does `run` with `box`'s clock three hours fast. */
  async function threeHoursAhead(box: BillVenue, run: () => Promise<void>) {
    const now = box.clock.now.bind(box.clock);
    const fast = vi.spyOn(box.clock, "now").mockImplementation(() => {
      const reading = now();
      return { ...reading, instant: new Date(reading.instant.getTime() + 3 * 3_600_000) };
    });
    await run().finally(() => fast.mockRestore());
  }

  const marked = (box: BillVenue) =>
    inTx(box, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
  /** The new box, `bill` as on the last copy; the old one does `last` after it. */
  async function switched(bill: Bill, last = async () => {}, code = "N") {
    const spare = await takeOver(bill.venue, code, last);
    await marked(spare);
    return spare;
  }

  /** Every correction `box` holds, 0.00 too, in the order stored: whose, and what it took off. */
  const corrections = (box: BillVenue) =>
    box.db
      .all<{ own: number; total: number }>(
        sql`select node_id = ${box.cfg.nodeId} as own, total from sales
          where corrects_sale_id is not null order by rowid`,
      )
      .map(({ own, total }) => `${own ? "new" : "old"} ${(total / 100).toFixed(2)}`);
  /** What `box`'s documents of the bill add up to. */
  const documentsTotal = (box: BillVenue, { saleId }: Bill) =>
    box.db.all<{ sum: number }>(sql`select sum(total) as sum from sales
      where id = ${saleId} or corrects_sale_id = ${saleId}`)[0]!.sum / 100;
  const money = async (box: BillVenue, billId: string) => {
    const url = `/api/working-orders/${billId}/payments`;
    const { status, total, received, outstanding, overpaid } = (
      await send(box.app, box.cookie, "GET", url)
    ).json;
    return [status, total, received, outstanding, overpaid].join(" ");
  };
  /** The papers the new box queued: each one's number and total. */
  async function papers(box: BillVenue) {
    const jobs = box.db.all<{ id: string }>(sql`select sale_id as id from print_jobs
      where kind = 'document' and sale_id is not null
        and created_at > (select max(activated_at) from handover_activations) order by rowid`);
    return Promise.all(
      jobs.map(({ id }) =>
        inTx(box, async (tx) => {
          const ticket = await readTransactionReceipt(box.backend, tx, box.cfg, id);
          return `${ticket.invoiceNumber} ${ticket.total}`;
        }),
      ),
    );
  }
  async function latest(box: BillVenue, { saleId }: Bill) {
    const id = await inTx(box, (tx) => latestVersionOf(tx, brandSaleId(saleId)));
    return records.filedInvoiceOf(box.db, id).number;
  }
  /** Forgets every paper of the bill's latest document, and answers that document. */
  async function withoutPaper(box: BillVenue, { saleId }: Bill) {
    const id = await inTx(box, (tx) => latestVersionOf(tx, brandSaleId(saleId)));
    for (const table of ["invoice_deliveries", "print_jobs"])
      box.db.run(sql`delete from ${sql.identifier(table)} where sale_id = ${id}`);
    return id;
  }
  /** Each paper `box` queued of `id`: 1 for a copy, 0 for the original. */
  const copies = (box: BillVenue, id: string) =>
    box.db
      .all<{ copy: number }>(sql`select receipt_copy as copy from print_jobs where sale_id = ${id}`)
      .map(({ copy }) => copy);

  /** The old box took money for its last correction that this box never heard of. */
  async function leaveUnpaid(box: BillVenue, billId: string) {
    const { partyId } = partyOf(box, billId);
    ok(
      await send(box.app, box.cookie, "POST", `/api/parties/${partyId}/unpaid-departure`, {
        billId,
        expectedPartyRevision: await partyRevisionOf(box, billId),
        expectedEdits: await inTx(box, (tx) => closingEditsForTest(tx, partyId)),
        reason: "Paid on the old box",
        override: manager(box),
      }),
    );
  }
  /** Frees the table of a closed bill, by the way staff have for what it says is owed. */
  async function freeTable(box: BillVenue, bill: Bill) {
    const [, , , outstanding, overpaid] = (await money(box, bill.billId)).split(" ");
    if (Number(overpaid) > 0) await giveBack({ ...bill, venue: box }, overpaid);
    if (Number(outstanding) > 0) await leaveUnpaid(box, bill.billId);
    await finishTable(box, partyOf(box, bill.billId));
    const table = sql`select state from parties where id =
      (select party_id from working_orders where id = ${bill.billId})`;
    expect(box.db.all(table)).toEqual([{ state: "closed" }]);
    expect(corrections(box).filter((row) => row.startsWith("new"))).toEqual([]);
  }

  /** Print closes the bill: nothing is filed, the old box's total stands, and the guest gets the
   * latest paper of the old box. */
  async function closesFilingNothing(box: BillVenue, bill: Bill, old: string[], total: number) {
    const already = (await papers(box)).length;
    ok(await printReopened(box, bill.billId));
    expect(corrections(box)).toEqual(old.map((amount) => `old ${amount}`));
    expect(documentsTotal(box, bill)).toBe(total);
    expect(isOpen(box, bill.billId)).toBe(false);
    expect((await money(box, bill.billId)).split(" ").slice(0, 2)).toEqual([
      "settled",
      total.toFixed(2),
    ]);
    // Any paper after it is an earlier one the guest never got.
    const given = await papers(box);
    expect(given[already]).toBe(`${await latest(box, bill)} ${total.toFixed(2)}`);
  }
  /** Print closes the bill, filing `own` after the old box's corrections: the difference to what is
   * on the bill now. */
  async function closesFiling(box: BillVenue, bill: Bill, own: string, total: number) {
    const before = corrections(box);
    ok(await printReopened(box, bill.billId));
    expect(corrections(box)).toEqual([...before, `new ${own}`]);
    expect(documentsTotal(box, bill)).toBe(total);
    expect(isOpen(box, bill.billId)).toBe(false);
  }

  /** What the old box did after the last copy, which shows the bill open with the salad off. */
  const AFTER: Record<string, [(bill: Bill) => Promise<unknown>, string[], number]> = {
    "gave the 12.00 back": [(bill) => giveBack(bill), ["-12.00"], 25],
    "gave it back, then sold a beer": [
      async (bill) => {
        await giveBack(bill);
        await reopenIfClosed(bill.venue, bill.billId);
        await order(bill.venue, bill.billId, "Small beer");
        await sale.payPart(bill.venue, bill.billId, { cash: "3.00" });
      },
      ["-12.00", "3.00"],
      28,
    ],
    "sold a beer in the same correction": [
      async ({ venue, billId }) => {
        await order(venue, billId, "Small beer");
        await printIfOpen(venue, billId);
      },
      ["-9.00"],
      28,
    ],
    "gave it back, then 5.00 more": [
      async (bill) => {
        await giveBack(bill);
        await printIfOpen(bill.venue, bill.billId);
        await goodwill(bill);
      },
      ["-12.00", "-5.00"],
      20,
    ],
    "sold a steak": [
      async ({ venue, billId }) => {
        await order(venue, billId, "Steak");
        await sale.payPart(venue, billId, { cash: "13.00" });
      },
      ["13.00"],
      50,
    ],
  };

  async function tableBalance(box: BillVenue, billId: string) {
    const { partyId } = partyOf(box, billId);
    return (await send(box.app, box.cookie, "GET", `/api/parties/${partyId}/bills`)).json;
  }

  it("A2473 refuses a second payout after a refund from the deposit", async () => {
    const { bill } = await withDeposit();
    const { venue, billId, paid } = bill;
    const spare = await switched(bill, async () => {
      await takeOff(venue, billId);
      await printIfOpen(venue, billId);
    });
    await comesBack(venue, spare);
    ok(await reopenInPlace(spare, billId));
    expect(await money(spare, billId)).toBe("open 60.50 71.50 -11.00 11.00");
    const payout = () => refundAsManager(spare, billId, paid, "11.00", { overpaid: true });
    ok(await payout());
    expect.soft(await money(spare, billId)).toBe("settled 60.50 60.50 0.00 0.00");
    expect(await payout()).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid_changed", params: { overpaid: "0.00" } },
    });
  });

  it("A2473 counts refunds before and after the last copy once", async () => {
    const bill = await paid37();
    await goodwill(bill, "3.00");
    const spare = await switched(bill, () => goodwill(bill));
    await comesBack(bill.venue, spare);
    expect(corrections(spare)).toEqual(["old -3.00", "old -5.00"]);
    ok(await reopenInPlace(spare, bill.billId));
    const url = `/api/working-orders/${bill.billId}/payments`;
    expect((await send(spare.app, spare.cookie, "GET", url)).json).toMatchObject({
      alreadyRefunded: "3.00",
      total: "32.00",
      received: "32.00",
      outstanding: "0.00",
      overpaid: "0.00",
    });
    expect(await tableBalance(spare, bill.billId)).toMatchObject([{ total: "32.00" }]);
    ok(await printReopened(spare, bill.billId));
    expect(await money(spare, bill.billId)).toBe("settled 29.00 29.00 0.00 0.00");
  });

  it("A2473 counts the deposit once after a returned refund on the balance", async () => {
    const { bill } = await withDeposit();
    const { venue, billId, saleId } = bill;
    const spare = await switched(bill, () => refund(venue, saleId, "5.00"));
    await comesBack(venue, spare);
    ok(await reopenInPlace(spare, billId));
    expect.soft(await money(spare, billId)).toBe("open 66.50 66.50 0.00 0.00");
    expect
      .soft(await tableBalance(spare, billId))
      .toMatchObject([{ workingOrderId: billId, total: "66.50", outstanding: "0.00" }]);
    ok(await printReopened(spare, billId));
    expect(await money(spare, billId)).toBe("settled 66.50 66.50 0.00 0.00");
  });

  it("A2473 Pay agrees with close after the other box gave back 5.00", async () => {
    const bill = await paid37();
    const { billId } = bill;
    const spare = await switched(bill, () => goodwill(bill));
    await comesBack(bill.venue, spare);
    ok(await reopenInPlace(spare, billId));
    expect.soft(await money(spare, billId)).toBe("open 32.00 32.00 0.00 0.00");
    expect(await tableBalance(spare, billId)).toMatchObject([
      { workingOrderId: billId, total: "32.00", outstanding: "0.00" },
    ]);
    const grouped = await inTx(spare, (tx) => reopenedBillMoney(tx, [billId]));
    expect(grouped.get(billId)).toEqual({
      due: 3200,
      kept: 3200,
      owed: 0,
      returnedAdjustment: -500,
    });
    const answer = await send(
      spare.app,
      spare.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "5.00",
        method: "cash",
        tendered: "5.00",
        applied: "5.00",
        tip: "0.00",
        expectedEdit: await inTx(spare, (tx) => readBillEditState(tx, billId)),
      },
    );
    expect(answer.json.code).toBe("bill.nothing_outstanding");
    ok(await printReopened(spare, billId));
    expect(await money(spare, billId)).toBe("settled 32.00 32.00 0.00 0.00");
    expect(corrections(spare)).toEqual(["old -5.00"]);
  });

  it.each(["before the last copy", "on the old box after it"])(
    "A2397 takes a returned correction off the deferred part first, the salad taken off %s",
    async (when) => {
      const kit = await deferredCloseVenue(first.db);
      const { venue } = kit;
      await stampDeployment(first.db, "preproduction");
      await letTheTillPrintReceipts(venue);
      const { tabId: billId, partyId } = await seatedWith(venue, "Steak", "House salad");
      await sale.payPart(venue, billId, { cash: "32.00" });
      await kit.close(await kit.requestFor(billId, "37.00", partyId, { partyFinish: null }));
      const bill = { venue, billId, saleId: await sale.saleOf(venue, billId), paid: "" };
      const early = when === "before the last copy";
      if (early) await takeOff(venue, billId);
      const spare = await switched(bill, async () => {
        if (!early) await takeOff(venue, billId);
        await printIfOpen(venue, billId);
      });
      await comesBack(venue, spare);
      expect(
        spare.db.all(sql`select sum(l.line_gross) as gross from sale_lines l
          join sales c on c.id = l.sale_id where c.corrects_sale_id is not null group by c.id`),
      ).toEqual([{ gross: -1200 }]);
      if (early) await answerNotPaid(spare, billId);
      else ok(await reopenInPlace(spare, billId));
      expect.soft(await money(spare, billId)).toBe("open 25.00 32.00 -7.00 7.00");
      expect
        .soft(await tableBalance(spare, billId))
        .toMatchObject([{ total: "25.00", outstanding: "0.00", overpaid: "7.00" }]);
      ok(await printReopened(spare, billId));
      expect(await money(spare, billId)).toBe("settled 25.00 32.00 -7.00 7.00");
      expect(corrections(spare)).toEqual(["old -12.00"]);
    },
  );

  /** Pay and the table show the reopened bill at `total`, all of it paid but `due`; reading it
   * writes nothing. Once `due` is paid, Print closes it there, filing `own` or nothing. */
  async function payAndPrintAgree(
    box: BillVenue,
    { billId }: Bill,
    total: string,
    due: string,
    own?: string,
  ) {
    const paid = (Number(total) - Number(due)).toFixed(2);
    const before = corrections(box);
    const stored = () =>
      box.db.all(sql`select l.*, w.revision from working_order_lines l
        join working_orders w on w.id = l.working_order_id where w.id = ${billId}`);
    const asLeft = stored();
    expect(await money(box, billId)).toBe(`open ${total} ${paid} ${due} 0.00`);
    expect(stored()).toEqual(asLeft);
    expect(await tableBalance(box, billId)).toMatchObject([
      { workingOrderId: billId, total, outstanding: due },
    ]);
    if (Number(due) > 0) await sale.payPart(box, billId, { cash: due });
    else ok(await printReopened(box, billId));
    expect(corrections(box)).toEqual([...before, ...(own === undefined ? [] : [`new ${own}`])]);
    expect(isOpen(box, billId)).toBe(false);
    expect(await money(box, billId)).toBe(`settled ${total} ${total} 0.00 0.00`);
  }

  it("asks only for a beer added after the other box gave back 5.00", async () => {
    const bill = await paid37();
    const spare = await switched(bill, () => goodwill(bill));
    await comesBack(bill.venue, spare);
    ok(await reopenInPlace(spare, bill.billId));
    await order(spare, bill.billId, "Small beer");
    await payAndPrintAgree(spare, bill, "35.00", "3.00", "3.00");
  });

  it("prices in a discount held here at Pay, and can read the bill on a read-only connection", async () => {
    const bill = await paid37();
    const { billId } = bill;
    const spare = await switched(bill, () =>
      takeOff(bill.venue, billId).then(() => giveBack(bill)),
    );
    await comesBack(bill.venue, spare);
    ok(await reopenInPlace(spare, billId));
    const reason = await inTx(spare, (tx) => cancel.reasonIdOf(tx, cancel.COMP_BILL_REASON));
    await holdTenPercent(spare, reason, billId);
    const discounts = () => spare.db.all(sql`select * from bill_discounts`);
    const held = discounts();
    expect(held).not.toEqual([]);
    const pay = await money(spare, billId);
    expect(pay).toBe("open 22.50 25.00 -2.50 2.50");
    expect(discounts()).toEqual(held);
    const listed = await spare.db.withReadTransaction((tx) => reopenedBillMoney(tx, [billId]));
    expect(listed.has(billId)).toBe(true);
    ok(await printReopened(spare, billId));
    expect((await money(spare, billId)).split(" ")[1]).toBe(pay.split(" ")[1]);
  });

  it("owes nothing on a deposit's bill open at the copy: 11.00, then 5.00, given back there", async () => {
    const { bill } = await withDeposit();
    const { venue, billId, saleId } = bill;
    await takeOff(venue, billId);
    const spare = await switched(bill, async () => {
      await giveBack(bill, "11.00");
      await printIfOpen(venue, billId);
      await refund(venue, saleId, "5.00");
    });
    await comesBack(venue, spare);
    await answerNotPaid(spare, billId);
    await payAndPrintAgree(spare, bill, "55.50", "0.00");
  });

  it("offers back no more than it holds when every dish came off after money given back there", async () => {
    const bill = await paid37();
    const spare = await switched(bill, () => goodwill(bill));
    await comesBack(bill.venue, spare);
    await takeOff(spare, bill.billId, 1);
    await cancelLine(spare, bill.billId, 2);
    expect(await money(spare, bill.billId)).toBe("open 0.00 32.00 -32.00 32.00");
  });

  it("shows at Pay what Print leaves when every dish came off here before 5.00 given back there came", async () => {
    const bill = await paid37();
    const { billId } = bill;
    const spare = await switched(bill, () => goodwill(bill));
    await takeOff(spare, billId, 1);
    await cancelLine(spare, billId, 2);
    await printIfOpen(spare, billId);
    await comesBack(bill.venue, spare);
    ok(await reopenInPlace(spare, billId));
    const pay = await money(spare, billId);
    ok(await printReopened(spare, billId));
    expect(await money(spare, billId)).toBe(pay.replace("open", "settled"));
  });

  it("owes nothing where both boxes took off one salad and only this one gave it back", async () => {
    const bill = await paid37();
    await takeOff(bill.venue, bill.billId);
    const spare = await switched(bill, () => printIfOpen(bill.venue, bill.billId));
    await answerNotPaid(spare, bill.billId);
    await giveBack({ ...bill, venue: spare });
    await printIfOpen(spare, bill.billId);
    await comesBack(bill.venue, spare);
    ok(await reopenInPlace(spare, bill.billId));
    await payAndPrintAgree(spare, bill, "25.00", "0.00", "12.00");
  });

  it.each(["before", "after"])(
    "owes nothing on a deposit's bill whose dishes came off %s the copy, given back there",
    async (when) => {
      const { bill } = await withDeposit("paid", "60.00", "11.50");
      const { venue, billId, paid } = bill;
      const off = async () => {
        await takeOff(venue, billId, 1);
        await cancelLine(venue, billId, 2);
      };
      if (when === "before") await off();
      const spare = await switched(bill, async () => {
        if (when === "after") await off();
        ok(await refundAsManager(venue, billId, paid, "27.50", { overpaid: true }));
      });
      await comesBack(venue, spare);
      if (when === "before") await answerNotPaid(spare, billId);
      else ok(await reopenInPlace(spare, billId));
      await payAndPrintAgree(spare, bill, "44.00", "0.00");
    },
  );

  describe("open with a dish off at the last copy, untouched here", () => {
    /** Paid, with a dish off, then `last` done on the old box and its records brought here. */
    const backAfter = async (last: (bill: Bill) => Promise<unknown>) => {
      const bill = await paid37();
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(bill, async () => void (await last(bill)));
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      return { bill, spare };
    };

    it("A2473 Steak shows the missing cash in Alerts and counts only payments held here", async () => {
      const { bill, spare } = await backAfter(AFTER["sold a steak"]![0]);
      const { billId } = bill;
      const returned = await inTx(bill.venue, returnMoney);
      await inTx(spare, (tx) => warnMissingMoney(tx, returned.money, new Date(), () => {}));
      expect.soft(await inTx(spare, listOpenIncidents)).toContainEqual(
        expect.objectContaining({
          code: "bill.returned_payment_conflict",
          params: expect.objectContaining({
            lines: expect.arrayContaining([
              expect.objectContaining({
                orderId: billId,
                cents: 1300,
                method: "cash",
                refunded: false,
              }),
            ]),
          }),
        }),
      );
      expect(await money(spare, billId)).toBe("open 50.00 37.00 13.00 0.00");
      expect(await tableBalance(spare, billId)).toMatchObject([
        { workingOrderId: billId, total: "50.00", outstanding: "13.00" },
      ]);
      await sale.payPart(spare, billId, { cash: "13.00" });
      expect(await money(spare, billId)).toBe("settled 50.00 50.00 0.00 0.00");
      expect(corrections(spare)).toEqual(["old 13.00"]);
    });

    it("asks only for a beer added once the old box's 13.00 steak was paid here", async () => {
      const { bill, spare } = await backAfter(AFTER["sold a steak"]![0]);
      await sale.payPart(spare, bill.billId, { cash: "13.00" });
      ok(await reopenInPlace(spare, bill.billId));
      await order(spare, bill.billId, "Small beer");
      await payAndPrintAgree(spare, bill, "53.00", "3.00", "3.00");
    });

    it("closes by the button that takes 0.00, filing nothing over the old box's correction", async () => {
      const { bill, spare } = await backAfter(giveBack);

      for (let press = 1; press <= 2; press++) {
        const answer = await pressClose(spare, spare.cookie, bill.billId);
        ok(answer);
        expect(answer.json.outcome).toBe("settled");
        expect(answer.json).not.toHaveProperty("correction");
        expect(corrections(spare)).toEqual(["old -12.00"]);
        expect(isOpen(spare, bill.billId)).toBe(false);
        expect(await money(spare, bill.billId)).toBe("settled 25.00 25.00 0.00 0.00");
      }
    });

    it("refuses zero with the beer still owing and answers both presses after Print", async () => {
      const [last, old] = AFTER["gave it back, then sold a beer"]!;
      const { bill, spare } = await backAfter(last);

      expect(await money(spare, bill.billId)).toBe("open 28.00 25.00 3.00 0.00");
      expect(await pressClose(spare, spare.cookie, bill.billId)).toMatchObject({
        status: 400,
        json: { code: "management.request_invalid", params: { field: "amount" } },
      });
      expect(isOpen(spare, bill.billId)).toBe(true);
      expect(corrections(spare)).toEqual(old.map((amount) => `old ${amount}`));
      ok(await printReopened(spare, bill.billId));

      for (let press = 1; press <= 2; press++) {
        const { status, json } = await pressClose(spare, spare.cookie, bill.billId);
        expect({ status, outcome: json.outcome }).toEqual({ status: 200, outcome: "settled" });
        expect(corrections(spare)).toEqual(old.map((amount) => `old ${amount}`));
        expect(await money(spare, bill.billId)).toBe("settled 28.00 25.00 3.00 0.00");
      }
    });

    it.each(Object.keys(AFTER))("closes and files nothing: the old box %s", async (what) => {
      const [last, old, total] = AFTER[what]!;
      const { bill, spare } = await backAfter(last);
      await closesFilingNothing(spare, bill, old, total);
      await comesBack(bill.venue, spare);
      // Reopened later with nothing changed: the same answer.
      ok(await reopenInPlace(spare, bill.billId));
      await closesFilingNothing(spare, bill, old, total);
      await freeTable(spare, bill);
    });

    it.each(["print", "unchanged"])("closes a full invoice by %s, files nothing", async (how) => {
      const bill = await paid37("invoice");
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(bill, () => giveBack(bill));
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      const before = corrections(spare);
      const url = `/api/working-orders/${bill.billId}/close-reopened`;
      const expectedRevision = await billRevisionOf(spare, bill.billId);
      ok(await send(spare.app, spare.cookie, "POST", url, { how, expectedRevision }));
      expect(corrections(spare)).toEqual(before);
      expect(await money(spare, bill.billId)).toBe("settled 25.00 25.00 0.00 0.00");
      expect(await papers(spare)).toEqual(how === "print" ? ["FR/2 25.00"] : []);
    });

    it("prints a copy of a full invoice's correction whose original the old box printed", async () => {
      const bill = await paid37("invoice");
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(bill, () => giveBack(bill));
      const id = await withoutPaper(bill.venue, bill);
      bill.venue.db.run(sql`insert into print_jobs
        (id, printer_id, payload, receipt_copy, sale_id, status, created_at)
        select ${randomUUID()}, id, x'00', 0, ${id}, 'done', ${new Date().toISOString()}
        from printers limit 1`);
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      ok(await printReopened(spare, bill.billId));
      expect(copies(spare, id)).toEqual([1]);
    });

    it("files its own correction when only another table's money was given back there", async () => {
      const bill = await paid37();
      const other = await paidTable(bill.venue, "37.00", "Steak", "House salad");
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(bill, () => goodwill(other));
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      ok(await printReopened(spare, bill.billId));
      expect(corrections(spare)).toEqual(["old -5.00", "new -12.00"]);
    });

    it("closes and files nothing: the old box's correction came to 0.00", async () => {
      const { venue } = await sold("receipt");
      const bill = await paidTable(venue, "20.00", "Octopus");
      ok(await reopenInPlace(venue, bill.billId));
      await order(venue, bill.billId, "Croquettes");
      await cancelLine(venue, bill.billId, 1);
      const spare = await switched(bill, async () => {
        await order(venue, bill.billId, "Croquettes");
        await printIfOpen(venue, bill.billId);
      });
      await comesBack(venue, spare);
      await answerNotPaid(spare, bill.billId);
      await closesFilingNothing(spare, bill, ["0.00"], 20);
    });

    it("closes and files nothing: the whole bill was given back", async () => {
      const { venue } = await sold("receipt");
      const bill = await paidTable(venue, "25.00", "Steak");
      await takeOff(venue, bill.billId, 1);
      const spare = await switched(bill, () => giveBack(bill, "25.00"));
      await comesBack(venue, spare);
      await answerNotPaid(spare, bill.billId);
      ok(await printReopened(spare, bill.billId));
      expect(corrections(spare)).toEqual(["old -25.00"]);
      expect(await money(spare, bill.billId)).toBe("settled 0.00 0.00 0.00 0.00");
    });

    it("closes a bill holding a discount, and again when reopened unchanged", async () => {
      const bill = await paid37();
      await takeOff(bill.venue, bill.billId);
      const reason = await inTx(bill.venue, (tx) => cancel.reasonIdOf(tx, cancel.COMP_BILL_REASON));
      await holdTenPercent(bill.venue, reason, bill.billId);
      const spare = await switched(bill, () => giveBack(bill, "14.50"));
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      await closesFilingNothing(spare, bill, ["-14.50"], 22.5);
      ok(await reopenInPlace(spare, bill.billId));
      await closesFilingNothing(spare, bill, ["-14.50"], 22.5);
    });

    it("closes on the second box, the records coming twice and in two parts, and on a third", async () => {
      const bill = await paid37();
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(bill, async () => {
        await giveBack(bill);
        await printIfOpen(bill.venue, bill.billId);
      });
      await comesBack(bill.venue, spare);
      await comesBack(bill.venue, spare);
      await goodwill(bill);
      await comesBack(bill.venue, spare);
      const third = await switched({ ...bill, venue: spare }, undefined, "M");
      for (const box of [spare, third]) await answerNotPaid(box, bill.billId);
      for (const box of [spare, third])
        await closesFilingNothing(box, bill, ["-12.00", "-5.00"], 20);
    });

    it("closes with a deposit that has its own receipt, files nothing", async () => {
      const { bill } = await withDeposit();
      const { venue, billId } = bill;
      await takeOff(venue, billId);
      const spare = await switched(bill, () => giveBack(bill, "11.00"));
      await comesBack(venue, spare);
      const before = corrections(spare);
      expect(before).toEqual(["old -11.00", "old 0.00"]);
      await answerNotPaid(spare, billId);
      ok(await printReopened(spare, billId));
      expect(corrections(spare)).toEqual(before);
      expect(isOpen(spare, billId)).toBe(false);
    });

    it("closes and files nothing: the old box's day close took off only part of a deposit", async () => {
      const { venue, offerFor } = await provisionAdvanceVenue(first.db);
      await stampDeployment(first.db, "preproduction");
      await letTheTillPrintReceipts(venue);
      const table = advanceBills(() => ({ venue, offerFor }));
      const billId = await table.seated("Salad bowl", "Small plate");
      await table.cardDeposit(billId, "22.00", "reader");
      await table.payRest(billId, "3.00");
      const bill = { venue, billId, saleId: await table.restId(billId), paid: "" };
      await takeOff(venue, billId);
      const at = new Date(Date.now() + 86_400_000);
      const spare = await switched(bill, async () => {
        expect(await newDayCloseJob(venue, { at }).pass()).toBeNull();
        expect(isOpen(venue, billId)).toBe(false);
      });
      await comesBack(venue, spare, false, at);
      await answerNotPaid(spare, billId);
      expect(await money(spare, billId)).toBe("open 20.00 25.00 -5.00 5.00");
      ok(await printReopened(spare, billId));
      expect(corrections(spare)).toEqual(["old -3.00"]);
      expect(await money(spare, billId)).toBe("settled 20.00 23.00 -3.00 5.00");
    });

    it("files a deposit's money given back here once the old box had taken a dish off", async () => {
      const { bill, deposit } = await withDeposit("printed, unpaid");
      const spare = await switched(bill, async () => {
        await takeOff(bill.venue, bill.billId);
        await printIfOpen(bill.venue, bill.billId);
      });
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      ok(await askRefund(spare, deposit, "3.00"));
      expect(corrections(spare)).toEqual(["old -11.00", "new -3.00", "new 3.00"]);
    });

    it.each(["nothing", "a beer it had sold, and corrected, before the copy"])(
      "files its own correction when the old box left the bill open: before it, %s",
      async (before) => {
        const bill = await paid37();
        const own = before === "nothing" ? [] : ["old 3.00"];
        if (own.length > 0) {
          ok(await reopenInPlace(bill.venue, bill.billId));
          await order(bill.venue, bill.billId, "Small beer");
          await sale.payPart(bill.venue, bill.billId, { cash: "3.00" });
        }
        await takeOff(bill.venue, bill.billId);
        const spare = await switched(bill);
        await comesBack(bill.venue, spare);
        await answerNotPaid(spare, bill.billId);
        ok(await printReopened(spare, bill.billId));
        expect(corrections(spare)).toEqual([...own, "new -12.00"]);
      },
    );

    it("charges a dish both boxes had taken off once, when reopened and printed", async () => {
      const bill = await paid37();
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(bill, () => giveBack(bill));
      await answerNotPaid(spare, bill.billId);
      ok(await printReopened(spare, bill.billId));
      await comesBack(bill.venue, spare);
      ok(await reopenInPlace(spare, bill.billId));
      ok(await printReopened(spare, bill.billId));
      expect(corrections(spare)).toEqual(["new -12.00", "old -12.00", "new 12.00"]);
      expect(documentsTotal(spare, bill)).toBe(25);
    });

    it.each(["never", "once, changing nothing"])(
      "closes on a third box: the first gave 5.00 back on the bill it had reopened %s, the second took a dish off",
      async (before) => {
        const bill = await paid37();
        if (before !== "never") {
          ok(await reopenInPlace(bill.venue, bill.billId));
          ok(await printReopened(bill.venue, bill.billId));
        }
        const second = await switched(bill, () => goodwill(bill));
        await comesBack(bill.venue, second);
        await takeOff(second, bill.billId);
        const third = await switched({ ...bill, venue: second }, undefined, "M");
        await answerNotPaid(third, bill.billId);
        await closesFiling(third, bill, "-12.00", 20);
      },
    );

    it("is not taken as closed there when only the customer's details came back", async () => {
      const bill = await paid37("invoice");
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(
        bill,
        async () => void (await rename(bill.venue, bill.saleId, "Pier SL")),
      );
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      await closesFiling(spare, bill, "-12.00", 25);
    });

    it("no box corrects the bill's money while it is reopened", async () => {
      const bill = await paid37();
      await takeOff(bill.venue, bill.billId);
      const refused = await askRefund(bill.venue, bill.saleId, "5.00");
      expect(refused.status).toBe(409);
      expect(refused.json.code).toBe("bill.reopened");
      expect(corrections(bill.venue)).toEqual([]);
    });
  });

  describe("closed at the last copy", () => {
    const LATER = {
      "took the salad off": async (bill: Bill) => {
        await takeOff(bill.venue, bill.billId);
        await giveBack(bill);
      },
      "gave 5.00 back": (bill: Bill) => goodwill(bill),
      "took the salad off, then sold a beer": async (bill: Bill) => {
        await takeOff(bill.venue, bill.billId);
        await giveBack(bill);
        await reopenIfClosed(bill.venue, bill.billId);
        await order(bill.venue, bill.billId, "Small beer");
        await sale.payPart(bill.venue, bill.billId, { cash: "3.00" });
      },
    };
    it.each([
      ["took the salad off", "before", ["-12.00"], 25],
      ["took the salad off", "while", ["-12.00"], 25],
      ["took the salad off", "after", ["-12.00"], 25],
      ["gave 5.00 back", "before", ["-5.00"], 32],
      ["gave 5.00 back", "while", ["-5.00"], 32],
      ["took the salad off, then sold a beer", "before", ["-12.00", "3.00"], 28],
      ["took the salad off, then sold a beer", "while", ["-12.00", "3.00"], 28],
    ] as const)(
      "closes, files nothing: the old box %s, its records back %s it is reopened here",
      async (what, when, old, total) => {
        const bill = await paid37();
        const spare = await switched(bill, () => LATER[what](bill));
        if (when === "before") await comesBack(bill.venue, spare);
        ok(await reopenInPlace(spare, bill.billId));
        if (when === "after") {
          ok(await printReopened(spare, bill.billId));
          expect(corrections(spare)).toEqual([]);
        }
        if (when !== "before") await comesBack(bill.venue, spare);
        if (when === "after") ok(await reopenInPlace(spare, bill.billId));
        await closesFilingNothing(spare, bill, [...old], total);
        await comesBack(bill.venue, spare);
        await freeTable(spare, bill);
      },
    );

    it.each(["closed", "reopened with nothing changed", "reopened with the salad off"])(
      "closes a bill %s at the copy, files nothing: two later corrections, the old box's clock 3 hours ahead",
      async (at) => {
        const bill = await paid37();
        if (at !== "closed")
          await threeHoursAhead(bill.venue, async () => {
            ok(await reopenInPlace(bill.venue, bill.billId));
            if (at.endsWith("off")) await cancelLine(bill.venue, bill.billId, 2);
          });
        const spare = await switched(bill, () =>
          threeHoursAhead(bill.venue, async () => {
            await reopenIfClosed(bill.venue, bill.billId);
            if (!at.endsWith("off")) await cancelLine(bill.venue, bill.billId, 2);
            await giveBack(bill);
            await reopenIfClosed(bill.venue, bill.billId);
            await order(bill.venue, bill.billId, "Small beer");
            await sale.payPart(bill.venue, bill.billId, { cash: "3.00" });
          }),
        );
        // A record dated ahead of the new box is not taken until its time has come.
        const later = new Date(Date.now() + 3 * 3_600_000);
        await comesBack(bill.venue, spare, false, later);
        if (at === "closed") ok(await reopenInPlace(spare, bill.billId));
        else await answerNotPaid(spare, bill.billId);
        const [last] = spare.db.all<{ at: string }>(sql`select max(issued_at) as at from sales`);
        expect(Date.parse(last!.at)).toBeGreaterThan(spare.clock.now().instant.getTime());
        await closesFilingNothing(spare, bill, ["-12.00", "3.00"], 28);
      },
    );
  });

  it("prints the original of a full invoice's correction that never went out, on a box that took over from none", async () => {
    const bill = await paid37("invoice");
    const { venue, billId } = bill;
    await takeOff(venue, billId);
    await giveBack(bill);
    await printIfOpen(venue, billId);
    const id = await withoutPaper(venue, bill);
    const before = corrections(venue);
    expect(before.at(-1)).toBe("new -12.00");
    ok(await reopenInPlace(venue, billId));
    ok(await printReopened(venue, billId));
    expect(copies(venue, id)).toEqual([0]);
    expect(corrections(venue)).toEqual(before);
  });

  it.each(["printed it", "sold a beer on it and printed it"])(
    "keeps a beer sold there: every dish moved to another bill at the copy, the old box %s",
    async (what) => {
      const bill = await paid37();
      ok(await reopenInPlace(bill.venue, bill.billId));
      const other = await tabWith(bill.venue, "Small beer");
      bill.venue.db.run(sql`update working_order_lines set working_order_id = ${other},
        line_no = line_no + 10 where working_order_id = ${bill.billId}`);
      const spare = await switched(bill, async () => {
        if (what.startsWith("sold")) await order(bill.venue, bill.billId, "Small beer");
        await printIfOpen(bill.venue, bill.billId);
      });
      await comesBack(bill.venue, spare);
      const before = corrections(spare);
      await answerNotPaid(spare, bill.billId);
      if (what.startsWith("sold")) return closesFilingNothing(spare, bill, ["-34.00"], 3);
      expect((await printReopened(spare, bill.billId)).status).toBe(409);
      expect(corrections(spare)).toEqual(before);
    },
  );

  describe("changed here", () => {
    it.each([
      ["gave the 12.00 back", "Small beer", "3.00", 28],
      ["sold a beer in the same correction", "Steak", "25.00", 53],
      ["sold a steak", "Steak", "25.00", 75],
    ])("files only its own: the old box %s, a %s sold here", async (what, dish, own, total) => {
      const bill = await paid37();
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(bill, async () => void (await AFTER[what]![0](bill)));
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      await order(spare, bill.billId, dish);
      await closesFiling(spare, bill, own, total);
    });

    it("files only its own: the old box sold a steak, the first one taken off here", async () => {
      const bill = await paid37();
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(bill, async () => void (await AFTER["sold a steak"]![0](bill)));
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      await cancelLine(spare, bill.billId, 1);
      await closesFiling(spare, bill, "-25.00", 25);
    });

    it.each(["", ", with a restore's mark answered there"])(
      "closes and files nothing: a beer added before the copy and paid for there%s, taken off here",
      async (mark) => {
        const { venue } = await sold("receipt");
        const bill = await paidTable(venue, "30.00", "Octopus", "Croquettes");
        ok(await reopenInPlace(venue, bill.billId));
        await order(venue, bill.billId, "Small beer");
        if (mark) await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
        const spare = await switched(bill, async () => {
          if (mark) await answerNotPaid(venue, bill.billId);
          await sale.payPart(venue, bill.billId, { cash: "3.00" });
        });
        await comesBack(venue, spare);
        expect(corrections(spare)).toEqual(["old 3.00"]);
        await answerNotPaid(spare, bill.billId);
        await cancelLine(spare, bill.billId, 3);
        expect(isOpen(spare, bill.billId)).toBe(true);
        const url = `/api/invoice-delivery-options?orderId=${bill.billId}`;
        const due = (await send(spare.app, spare.cookie, "GET", url)).json;
        expect(due.nothingToCorrect).toBe(true);
        expect(due).not.toHaveProperty("correctionDue");
        await closesFilingNothing(spare, bill, ["3.00"], 33);
        // Reopened, it still owes the beer the old box filed, so it closes by Print alone.
        ok(await reopenInPlace(spare, bill.billId));
        expect(await money(spare, bill.billId)).toBe("open 33.00 30.00 3.00 0.00");
        expect(await pressClose(spare, spare.cookie, bill.billId)).toMatchObject({
          status: 400,
          json: { code: "management.request_invalid", params: { field: "amount" } },
        });
        ok(await printReopened(spare, bill.billId));
        expect(corrections(spare)).toEqual(["old 3.00"]);
        expect(isOpen(spare, bill.billId)).toBe(false);
        expect(documentsTotal(spare, bill)).toBe(33);
      },
    );

    it.each([
      ["Small beer", "3.00", 35],
      ["Steak", "25.00", 57],
    ])(
      "files only its own: closed at the copy, 5.00 given back there, a %s sold here",
      async (dish, own, total) => {
        const bill = await paid37();
        const spare = await switched(bill, () => goodwill(bill));
        await comesBack(bill.venue, spare);
        ok(await reopenInPlace(spare, bill.billId));
        await order(spare, bill.billId, dish);
        await closesFiling(spare, bill, own, total);
      },
    );

    it("closes and files nothing: a beer sent before the copy moved here from another bill, into its set menu", async () => {
      const bill = await saladBill(true);
      const other = await tabWith(bill.venue, "Croquettes");
      await order(bill.venue, other, "Small beer");
      bill.venue.db.run(sql`update working_orders set bill_number = 2, party_id =
        (select party_id from working_orders where id = ${bill.billId}) where id = ${other}`);
      const spare = await switched(bill, async () => {
        await takeOff(bill.venue, bill.billId, 1);
        await printIfOpen(bill.venue, bill.billId);
      });
      await comesBack(bill.venue, spare);
      ok(await reopenInPlace(spare, bill.billId));
      await answerNotPaid(spare, other);
      const steps = dayCloseReopenedSteps(() => ({ venue: spare, offerFor: spare.offerFor }));
      await steps.moveDish(other, bill.billId, 2);
      expect((await money(spare, bill.billId)).split(" ")[1]).toBe("10.00");
      await closesFilingNothing(spare, bill, ["-14.00"], 10);
    });

    /** 10.00 croquettes and a 12.00 salad: with `menu`, in a 14.00 set menu that covers a beer too. */
    async function saladBill(menu: boolean, discount?: "bill" | "dish") {
      const { venue } = await sold("receipt");
      if (menu)
        await inTx(venue, async (tx) => {
          const [salad, beer] = ["House salad", "Small beer"].map(
            (dish) =>
              tx.all<{ menu: string; id: string }>(sql`select menu_id as menu, product_id as id
                from menu_items where id = ${venue.offerFor(dish)}`)[0]!,
          );
          const copy = await setMenuOnFullMenu(tx, salad!.menu, salad!.id);
          const course = { name: "Drinks", displayOrder: 5 };
          const [{ id: courseId }] = await tx.insert(kitchenCourses).values(course).returning();
          tx.run(sql`update products set course_id = ${courseId} where id = ${beer!.id}`);
          await addSetMenuDishes(tx, copy.menuId, [
            { productId: beer!.id, excludedVariantIds: [] },
          ]);
          await priceSetMenuDish(tx, copy, { aLaCarte: 2000 });
        });
      const billId = await tabWith(venue, "House salad", "Croquettes");
      if (discount) await giveDiscount(venue, billId, discount);
      const reader = menu ? "24.00" : discount ? "20.00" : "22.00";
      const paid = (await sale.payPart(venue, billId, { reader }))!;
      return { venue, billId, paid, saleId: await sale.saleOf(venue, billId) };
    }
    async function giveDiscount(box: BillVenue, billId: string, on: "bill" | "dish") {
      const { billDiscount, discountDish } = settledBillSteps(() => box);
      if (on === "bill") ok(await billDiscount(billId, "2.00"));
      else ok(await discountDish(billId, "House salad", "2.00"));
    }
    async function removeDiscount(box: BillVenue, billId: string) {
      const [held] = box.db.all<{ id: string }>(sql`select id from bill_discounts`);
      const url = `/api/working-orders/${billId}/discounts/${held!.id}`;
      const expectedEdit = await inTx(box, (tx) => readBillEditState(tx, billId));
      const expectedRevision = await billRevisionOf(box, billId);
      const body = { submissionId: randomUUID(), expectedRevision, expectedEdit };
      ok(await send(box.app, box.cookie, "DELETE", url, { ...body, approver: manager(box) }));
    }
    const GIVEN_AND_REMOVED = "takes 2.00 off a dish, then removes that discount";
    const HERE: Record<string, (box: BillVenue, billId: string) => Promise<unknown>> = {
      "takes its set menu off and orders it again": async (box, billId) => {
        await cancelLine(box, billId, 1);
        await order(box, billId, "House salad");
      },
      "orders a beer its set menu covers": (box, billId) => order(box, billId, "Small beer"),
      "orders a beer its set menu covers, with no time it was sent": async (box, billId) => {
        await order(box, billId, "Small beer");
        box.db.run(sql`update working_order_lines set sent_at = null
          where working_order_id = ${billId} and name = 'Small beer'`);
      },
      "orders a beer, then takes it off, its other dishes in no set menu": async (box, billId) => {
        await order(box, billId, "Small beer");
        await cancelLine(box, billId, 3);
      },
      [GIVEN_AND_REMOVED]: async (box, billId) => {
        await giveDiscount(box, billId, "dish");
        await removeDiscount(box, billId);
      },
      "takes its discount off and gives it again": async (box, billId) => {
        await removeDiscount(box, billId);
        await giveDiscount(box, billId, "bill");
      },
      "takes its discount off and gives it again, the history cleared since": async (
        box,
        billId,
      ) => {
        await HERE["takes its discount off and gives it again"]!(box, billId);
        const later = new Date(Date.now() + 31 * 86_400_000);
        await clearOldActivityLog(box.db, later, new AbortController().signal);
        expect(box.db.all(sql`select id from activity_log`)).toEqual([]);
      },
      "takes its discount on a dish off and gives it again": async (box, billId) => {
        await removeDiscount(box, billId);
        await giveDiscount(box, billId, "dish");
      },
      "moves a dish to another bill and back": async (box, billId) => {
        const steps = dayCloseReopenedSteps(() => ({ venue: box, offerFor: box.offerFor }));
        const other = await steps.moveToNewBill(billId, 2);
        await steps.moveDish(other, billId, (await dishesOf(box, other))[0]!.lineNo);
      },
    };
    const EARLIER = "changes nothing: a discount given and a dish taken off before the copy";
    const COVERED = "changes nothing: a beer its set menu covers added before the copy";
    it.each([...Object.keys(HERE), "changes nothing", EARLIER, COVERED])(
      "closes and files nothing if staff here change it and its total comes to the same, or nothing on it differs: %s",
      async (what) => {
        const menu = !/discount|moves|no set menu/.test(what);
        const on = /discount on a dish/.test(what) ? "dish" : "bill";
        const bill = await saladBill(menu, /its discount|a discount/.test(what) ? on : undefined);
        if (what === EARLIER) {
          await takeOff(bill.venue, bill.billId, 1);
          await giveBack(bill);
          await printIfOpen(bill.venue, bill.billId);
        }
        if (what === COVERED) {
          ok(await reopenInPlace(bill.venue, bill.billId));
          await order(bill.venue, bill.billId, "Small beer");
          await printIfOpen(bill.venue, bill.billId);
        }
        const spare = await switched(bill, async () => {
          if (!menu) return goodwill(bill);
          await takeOff(bill.venue, bill.billId, 1);
          await printIfOpen(bill.venue, bill.billId);
        });
        await comesBack(bill.venue, spare);
        ok(await reopenInPlace(spare, bill.billId));
        if (what === EARLIER) return closesFilingNothing(spare, bill, ["-12.00", "-5.00"], 3);
        if (what === COVERED) return closesFilingNothing(spare, bill, ["-11.00"], 13);
        if (what === "changes nothing") return closesFilingNothing(spare, bill, ["-14.00"], 10);
        await HERE[what]!(spare, bill.billId);
        if (what === GIVEN_AND_REMOVED) return closesFilingNothing(spare, bill, ["-5.00"], 17);
        const total = menu ? 10 : /its discount/.test(what) ? 15 : 17;
        await closesFilingNothing(spare, bill, [menu ? "-14.00" : "-5.00"], total);
      },
    );
  });
});
