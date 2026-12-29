import { randomUUID } from "node:crypto";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { cutDownOn, discountsHeldOn, writtenAsItStood } from "./testing/bill-discounts.js";
import { inTx, partyRevisionOf, send, statusOf } from "./testing/bill-venue.js";
import { COMP_BILL_REASON, reasonIdOf } from "./testing/cancel-line.js";
import { openedCorrection } from "./testing/invoice-correction.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { reopenedAdvanceSteps, type Way } from "./testing/reopened-advance-steps.js";
import { dishesOf } from "./testing/split-after-print-fixture.js";
import { tableSnapshot } from "./testing/table-snapshot.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

let current: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    current = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const bills = advanceBills(() => current);
const steps = reopenedAdvanceSteps(() => current);
const WAYS: Way[] = ["cash", "keyed card", "reader"];
const collects = () => current.venue.card.collectCalls.length;

const refused = ({ status, json }: { status: number; json: Record<string, unknown> }) => [
  status,
  json.code,
];
const post = (path: string, body: unknown) =>
  send(current.venue.app, current.venue.cookie, "POST", path, body);

/** Every row of every table, but the sign-in's own. */
const snapshot = () =>
  tableSnapshot(current.venue.db, ["till_sessions", "device_sessions", "devices"]);

/** Starts `paying` and waits until its card is at the reader; `finish` lets the card answer. */
async function atReader<T>(paying: () => Promise<T>) {
  const before = collects();
  const release = current.venue.card.holdNextCollect();
  const answer = paying();
  await vi.waitFor(() => expect(collects()).toBe(before + 1), 20_000);
  return {
    finish: () => {
      release();
      return answer;
    },
  };
}

/** Moves the bill's `dishes` to a new bill of its party, through Move dishes; that bill's id. */
const moveOff = (billId: string, ...dishes: string[]) => moveTo(billId, null, ...dishes);

/** As {@link moveOff}, to the bill `toBillId` when it names one. */
async function moveTo(
  billId: string,
  toBillId: string | null,
  ...dishes: string[]
): Promise<string> {
  const { venue } = current;
  const lineIds = (await dishesOf(venue, billId))
    .filter(({ name, lineTotal }) => dishes.includes(name) && lineTotal > 0)
    .map(({ id }) => id);
  const path = `/api/bills/${billId}/move-dishes`;
  const moved = await post(
    path,
    await observedBillActionBody(venue.db, path, {
      lineIds,
      toBillId,
      expectedPartyRevision: await partyRevisionOf(venue, billId),
    }),
  );
  return steps.ok(moved).json.billId as string;
}

/** An ordinary payment of `amount` on the bill, or its preview. */
function pay(billId: string, amount: string, way: Way, preview = false) {
  const ask = {
    kind: "contribution",
    amount,
    ...(way === "cash" ? { method: "cash", tendered: amount } : { method: "card" }),
  };
  return preview
    ? post(`/api/working-orders/${billId}/payments/preview`, ask)
    : post(`/api/working-orders/${billId}/payments`, {
        ...ask,
        ...(way === "cash" ? {} : { entry: way === "reader" ? "reader" : "manual" }),
        submissionId: randomUUID(),
        applied: amount,
        tip: "0.00",
      });
}

/** A €4.00 card on `billId` that staff chose to replace, still at the reader. */
async function fourReplacedOn(billId: string) {
  const { finish } = await atReader(() => pay(billId, "4.00", "reader"));
  current.venue.db.run(sql`update bill_payments set reader_choice = 'replace'
    where working_order_id = ${billId}`);
  return finish;
}

/** The refusal of an edit while `billId`'s card waits, naming that bill. */
const waitingOn = (billId: string) =>
  new RegExp(`order\\.payment_in_flight.*"workingOrderId":"${billId}"`);

/** €46.00 of dishes with advances of €20.00 and €10.00, printed. */
async function printedWithAdvances() {
  const billId = await bills.seated("Salad bowl", "Side", "Soup bowl", "Salad");
  const twenty = await bills.advance(billId, "20.00");
  const ten = await bills.advance(billId, "10.00");
  await steps.print(billId);
  return { billId, twenty, ten };
}

describe("Pay for items on a reopened bill that holds advances", () => {
  it.each(WAYS)(
    "files the advance's waiting correction before the bill's own, paid by %s",
    async (way) => {
      const { billId, twenty, ten } = await printedWithAdvances();
      const receiptId = await bills.restId(billId);
      await steps.reopen(billId);
      await steps.discount(billId, "Salad bowl", "19.00");
      await steps.discount(billId, "Soup bowl", "8.00");
      await steps.discount(billId, "Salad", "2.00");
      steps.ok(await steps.refundAdvance(billId, twenty, "5.00"));
      expect((await bills.correctionsOf(twenty)).map(({ state }) => state)).toEqual(["open"]);
      const more = ["Salad bowl", "Salad"].map((name) => ({
        menuItemId: current.offerFor(name),
        quantity: "1",
      }));
      await inTx(current.venue, (tx) => addTabRound(tx, current.venue.cfg, billId, more));

      const shown = steps.ok(await steps.previewItems(billId, "Side", way));
      expect(shown.json.total).toBe("6.00");
      steps.ok(await steps.payForItems(billId, "Side", way, "6.00"));

      expect((await bills.correctionsOf(twenty)).map(({ state }) => state)).toEqual(["filed"]);
      expect(steps.correctionsAgainst(twenty)).toEqual([{ change: -500, leaves: 1500 }]);
      expect(steps.correctionsAgainst(ten)).toEqual([]);
      // €42.00 of dishes left on it less the €25.00 its advances still hold.
      expect(steps.correctionsAgainst(receiptId).at(-1)!.leaves).toBe(1700);
      expect(await bills.integrityIssues()).toEqual([]);
    },
  );

  it.each(WAYS)(
    "refuses items by %s before money moves when the bill they leave cannot be corrected",
    async (way) => {
      const billId = await bills.seated("Tasting menu", "Salad bowl");
      await bills.advance(billId, "100.00");
      steps.ok(await bills.cash(billId, "40.00"));
      await bills.giveBack(await bills.restId(billId), "30.00");
      await steps.reopen(billId);
      await steps.discount(billId, "Tasting menu", "15.00");
      const before = await snapshot();
      const asked = collects();

      const shown = await steps.previewItems(billId, "Salad bowl", way);
      expect(await snapshot()).toEqual(before);
      const paid = await steps.payForItems(billId, "Salad bowl", way, "20.00");

      expect(refused(shown)).toEqual([409, "sale.correction_exceeds_total"]);
      expect(refused(paid)).toEqual([409, "sale.correction_exceeds_total"]);
      expect(collects()).toBe(asked);
      expect(await snapshot()).toEqual(before);
    },
  );

  it.each(WAYS)(
    "takes items by %s when the bill they leave can just be corrected, its preview filing nothing",
    async (way) => {
      const billId = await bills.seated("Tasting menu", "Salad bowl");
      await bills.advance(billId, "100.00");
      steps.ok(await bills.cash(billId, "40.00"));
      const receiptId = await bills.restId(billId);
      await bills.giveBack(receiptId, "5.00");
      await steps.reopen(billId);
      await steps.discount(billId, "Tasting menu", "15.00");
      const before = await snapshot();

      const shown = steps.ok(await steps.previewItems(billId, "Salad bowl", way));

      expect(shown.json.total).toBe("20.00");
      expect(await snapshot()).toEqual(before);
      const paid = steps.ok(await steps.payForItems(billId, "Salad bowl", way, "20.00"));
      expect(paid.json.payment).toMatchObject({ outcome: "received" });
      // €105.00 of dishes less the €100.00 advance, before the €5.00 of goodwill.
      expect(steps.correctionsAgainst(receiptId).at(-1)).toMatchObject({ change: -3500 });
      expect(await bills.integrityIssues()).toEqual([]);
    },
  );

  /** €46.00 of dishes, €20.00 of them paid by an advance, printed; its Side's card at the reader. */
  async function sideAtReader() {
    const billId = await bills.seated("Salad bowl", "Side", "Soup bowl", "Salad");
    const advanceId = await bills.advance(billId, "20.00");
    await steps.print(billId);
    const paying = await atReader(() => steps.payForItems(billId, "Side", "reader", "6.00"));
    return { billId, advanceId, ...paying };
  }

  it("keeps the bill at its advance while the reader waits for its items, having filed nothing", async () => {
    const { billId, finish } = await sideAtReader();
    const filed = async () => {
      const { verifactu_records: records, sales, invoice_series: series } = await snapshot();
      return { records, sales, series };
    };
    const before = await filed();

    // €21.00 left once €19.00 is off: €8.00 more would leave €13.00 under a €20.00 advance.
    await steps.discount(billId, "Salad bowl", "19.00");
    await expect(steps.discount(billId, "Soup bowl", "8.00")).rejects.toThrow(
      "order.payment_in_flight",
    );
    expect(await filed()).toEqual(before);

    steps.ok(await finish());
    expect(await statusOf(current.venue, billId)).toBe("placed");
    expect((await steps.balance(billId)).outstanding).toBe("1.00");
    expect(await bills.integrityIssues()).toEqual([]);
  });

  it("takes the discount the reader's wait refused once the card is declined", async () => {
    const { billId, finish } = await sideAtReader();
    await steps.discount(billId, "Salad bowl", "19.00");
    await expect(steps.discount(billId, "Soup bowl", "8.00")).rejects.toThrow(
      "order.payment_in_flight",
    );
    current.venue.card.failNextCollect();

    expect((steps.ok(await finish()).json.payment as { outcome: string }).outcome).toBe("declined");

    await steps.discount(billId, "Soup bowl", "8.00");
  });

  it("refuses a discount the bill's goodwill leaves no room for while the reader waits", async () => {
    const billId = await bills.seated("Tasting menu", "Salad bowl");
    await bills.advance(billId, "100.00");
    steps.ok(await bills.cash(billId, "40.00"));
    await bills.giveBack(await bills.restId(billId), "5.00");
    await steps.reopen(billId);
    const { finish } = await atReader(() =>
      steps.payForItems(billId, "Salad bowl", "reader", "20.00"),
    );

    await expect(steps.discount(billId, "Tasting menu", "16.00")).rejects.toThrow(
      "order.payment_in_flight",
    );
    await steps.discount(billId, "Tasting menu", "15.00");

    expect(steps.ok(await finish()).json.payment).toMatchObject({ outcome: "received" });
  });

  it("keeps an advance's refund from waiting at the bank while the reader waits, then sends it", async () => {
    const { card } = current.venue;
    const billId = await bills.seated("Salad bowl", "Side", "Soup bowl", "Salad");
    const advanceId = await bills.cardDeposit(billId, "20.00", "reader");
    await steps.print(billId);
    steps.ok(await pay(billId, "26.00", "cash"));
    await steps.reopen(billId);
    await steps.discount(billId, "Soup bowl", "5.00");
    const { finish } = await atReader(() => steps.payForItems(billId, "Side", "reader", "6.00"));
    const sent = card.refundCalls.length;

    const during = await steps.refundAdvance(billId, advanceId, "11.00");

    expect(refused(during)).toEqual([409, "order.payment_in_flight"]);
    expect(card.refundCalls).toHaveLength(sent);
    expect(await bills.correctionsOf(advanceId)).toEqual([]);
    expect(steps.ok(await finish()).json.payment).toMatchObject({ outcome: "received" });

    // The first bill closed owing its guest €11.00; reopened, the bank is asked.
    await steps.reopen(billId);
    const answerBank = card.holdNextRefund();
    const refunding = steps.refundAdvance(billId, advanceId, "11.00");
    await vi.waitFor(() => expect(card.refundCalls).toHaveLength(sent + 1), 20_000);
    const beforeAnswer = await steps.previewItems(billId, "Salad", "reader");
    const items = await steps.payForItems(billId, "Salad", "reader", "11.00");
    answerBank();

    expect([refused(beforeAnswer), refused(items)]).toEqual([
      [409, "bill.refund_in_progress"],
      [409, "bill.refund_in_progress"],
    ]);
    expect(steps.ok(await refunding).json.refund).toMatchObject({ state: "completed" });
    expect(await bills.integrityIssues()).toEqual([]);
  });

  it("gives an advance back in cash while the reader waits, and files it once the card is taken", async () => {
    const billId = await bills.seated("Salad bowl", "Side", "Soup bowl", "Salad");
    const advanceId = await bills.advance(billId, "20.00");
    await steps.print(billId);
    steps.ok(await pay(billId, "26.00", "cash"));
    await steps.reopen(billId);
    await steps.discount(billId, "Soup bowl", "5.00");
    const { finish } = await atReader(() => steps.payForItems(billId, "Side", "reader", "6.00"));

    const back = steps.ok(await steps.refundAdvance(billId, advanceId, "11.00"));

    expect(back.json.refund).toMatchObject({ state: "completed" });
    expect(steps.ok(await finish()).json.payment).toMatchObject({ outcome: "received" });
    expect(steps.correctionsAgainst(advanceId)).toEqual([{ change: -1100, leaves: 900 }]);
    expect(await bills.integrityIssues()).toEqual([]);
  });

  it("keeps a card already charged when the first bill can no longer be closed, and completes it once it can", async () => {
    const { venue } = current;
    const billId = await bills.seated("Salad bowl", "Side", "Soup bowl", "Salad");
    const advanceId = await bills.advance(billId, "20.00");
    await steps.print(billId);
    // The box stops between the charge and its receipt.
    venue.card.crashNextCollect("captured");
    expect((await steps.payForItems(billId, "Side", "reader", "6.00")).status).not.toBe(200);
    const paymentOf = () =>
      venue.db.all(sql`select b.state as bill, p.state as card, p.amount from bill_payments b
        join payments p on p.bill_payment_id = b.id
        join working_orders o on o.id = b.working_order_id where o.items_paid_from = ${billId}`);
    const settle = () =>
      settlePendingBillPayments({
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
        cfg: venue.cfg,
        admission: testTradingAdmission(),
      });
    await steps.discount(billId, "Salad bowl", "19.00");
    await steps.discount(billId, "Soup bowl", "8.00");

    const refusedPass = await settle();

    expect(refusedPass).toMatchObject({ received: 0, failed: 0 });
    expect(refusedPass.errors.map(({ error }) => error)).toEqual([
      expect.stringContaining("bill.overpaid"),
    ]);
    expect(paymentOf()).toEqual([{ bill: "pending", card: "captured", amount: 600 }]);
    steps.ok(await steps.refundAdvance(billId, advanceId, "7.00"));
    await settle();
    expect(paymentOf()).toEqual([{ bill: "received", card: "captured", amount: 600 }]);
    expect(steps.correctionsAgainst(advanceId)).toEqual([{ change: -700, leaves: 1300 }]);
    expect(await bills.integrityIssues()).toEqual([]);
  });
});

describe("paying a second bill for dishes from a reopened bill that holds an advance", () => {
  /** €40.00 of dishes left on a reopened bill whose €20.00 is an advance, its Side and Snack on a
   * second bill. */
  async function twoBills(discount: string) {
    const firstId = await bills.seated("Salad bowl", "Soup bowl", "Salad", "Side", "Snack");
    await bills.advance(firstId, "20.00");
    await steps.print(firstId);
    await steps.reopen(firstId);
    const secondId = await moveOff(firstId, "Side", "Snack");
    await steps.discount(firstId, "Salad bowl", "19.00");
    await steps.discount(firstId, "Salad", discount);
    return { firstId, secondId };
  }

  it.each(WAYS)(
    "refuses the whole of it by %s before money moves while the first is €7.00 below its advance",
    async (way) => {
      const { secondId } = await twoBills("8.00");
      const before = await snapshot();
      const asked = collects();

      const shown = await pay(secondId, "10.00", way, true);
      expect(await snapshot()).toEqual(before);
      const paid = await pay(secondId, "10.00", way);

      expect(refused(shown)).toEqual([409, "bill.overpaid"]);
      expect(refused(paid)).toEqual([409, "bill.overpaid"]);
      expect(collects()).toBe(asked);
      expect(await snapshot()).toEqual(before);
    },
  );

  it.each(WAYS)(
    "refuses one dish of it by %s before money moves while the first is €7.00 below its advance",
    async (way) => {
      const { secondId } = await twoBills("8.00");
      const before = await snapshot();
      const asked = collects();

      const shown = await steps.previewItems(secondId, "Side", way);
      const paid = await steps.payForItems(secondId, "Side", way, "6.00");

      expect(refused(shown)).toEqual([409, "bill.overpaid"]);
      expect(refused(paid)).toEqual([409, "bill.overpaid"]);
      expect(collects()).toBe(asked);
      expect(await snapshot()).toEqual(before);
    },
  );

  it.each(WAYS)(
    "takes the whole of it by %s while the first still covers its advance, its preview filing nothing",
    async (way) => {
      const { firstId, secondId } = await twoBills("0.50");
      const before = await snapshot();

      steps.ok(await pay(secondId, "10.00", way, true));

      expect(await snapshot()).toEqual(before);
      expect(steps.ok(await pay(secondId, "10.00", way)).json).toMatchObject({
        outcome: "received",
      });
      expect(await statusOf(current.venue, secondId)).toBe("settled");
      expect(await statusOf(current.venue, firstId)).toBe("placed");
      expect(await bills.integrityIssues()).toEqual([]);
    },
  );

  it.each(WAYS)("names the first when its receipt cannot be corrected, paid by %s", async (way) => {
    const firstId = await bills.seated("Tasting menu", "Salad bowl");
    await bills.advance(firstId, "100.00");
    steps.ok(await bills.cash(firstId, "40.00"));
    await bills.giveBack(await bills.restId(firstId), "30.00");
    await steps.reopen(firstId);
    const secondId = await moveOff(firstId, "Salad bowl");
    await steps.discount(firstId, "Tasting menu", "15.00");

    const said = {
      status: 409,
      json: { code: "sale.correction_exceeds_total", params: { workingOrderId: firstId } },
    };
    expect(await pay(secondId, "20.00", way, true)).toMatchObject(said);
    expect(await pay(secondId, "20.00", way)).toMatchObject(said);
  });

  it("keeps the first at its advance while the reader waits for the second", async () => {
    const { firstId, secondId } = await twoBills("0.50");
    const { finish } = await atReader(() => pay(secondId, "10.00", "reader"));

    await expect(steps.discount(firstId, "Soup bowl", "3.00")).rejects.toThrow(waitingOn(secondId));

    expect(steps.ok(await finish()).json).toMatchObject({ outcome: "received" });
  });

  it("takes a discount off the first while the reader waits for €1.00 of the second's €10.00", async () => {
    const { firstId, secondId } = await twoBills("0.50");
    const { finish } = await atReader(() => pay(secondId, "1.00", "reader"));

    await steps.discount(firstId, "Soup bowl", "3.00");

    expect(steps.ok(await finish()).json).toMatchObject({ outcome: "received" });
    expect((await steps.balance(secondId)).outstanding).toBe("9.00");
    expect(refused(await pay(secondId, "9.00", "reader"))).toEqual([409, "bill.overpaid"]);
  });

  it("keeps the first at its advance while the reader waits for the last €9.00 of the second", async () => {
    const { firstId, secondId } = await twoBills("0.50");
    steps.ok(await pay(secondId, "1.00", "cash"));
    const { finish } = await atReader(() => pay(secondId, "9.00", "reader"));

    await expect(steps.discount(firstId, "Soup bowl", "3.00")).rejects.toThrow(waitingOn(secondId));

    expect(steps.ok(await finish()).json).toMatchObject({ outcome: "received" });
    expect(await statusOf(current.venue, secondId)).toBe("settled");
  });

  it("keeps the first at its advance while a card staff chose to replace may still be charged", async () => {
    const { firstId, secondId } = await twoBills("0.50");
    const { finish } = await atReader(() => pay(secondId, "10.00", "reader"));
    current.venue.db.run(sql`update bill_payments set reader_choice = 'replace'
      where working_order_id = ${secondId}`);

    await expect(steps.discount(firstId, "Soup bowl", "3.00")).rejects.toThrow(waitingOn(secondId));

    steps.ok(await finish());
  });

  /** The second bill's €4.00 at a reader that does not answer, which staff then choose to replace;
   * `below` first takes €3.00 more off the first, €2.50 under its advance. */
  async function fourReplaced(below: boolean) {
    const { firstId, secondId } = await twoBills("0.50");
    const { finish } = await atReader(() => pay(secondId, "4.00", "reader"));
    if (below) await steps.discount(firstId, "Soup bowl", "3.00");
    current.venue.db.run(sql`update bill_payments set reader_choice = 'replace'
      where working_order_id = ${secondId}`);
    return { firstId, secondId, finish };
  }

  it.each(WAYS)(
    "refuses €6.00 by %s before money moves while a replaced €4.00 could complete the second and the first is €2.50 below its advance",
    async (way) => {
      const { secondId, finish } = await fourReplaced(true);
      const before = await snapshot();
      const asked = collects();

      const shown = await pay(secondId, "6.00", way, true);
      const paid = await pay(secondId, "6.00", way);

      expect(refused(shown)).toEqual([409, "bill.overpaid"]);
      expect(refused(paid)).toEqual([409, "bill.overpaid"]);
      expect(collects()).toBe(asked);
      expect(await snapshot()).toEqual(before);
      expect(steps.ok(await finish()).json).toMatchObject({ outcome: "received" });
      expect((await steps.balance(secondId)).outstanding).toBe("6.00");
    },
  );

  it("refuses €3.00 while two replaced cards of €4.00 and €3.00 could complete the second between them", async () => {
    const { secondId, finish } = await fourReplaced(true);
    const three = await atReader(() => pay(secondId, "3.00", "reader"));
    current.venue.db.run(sql`update bill_payments set reader_choice = 'replace'
      where working_order_id = ${secondId}`);

    expect(refused(await pay(secondId, "3.00", "cash", true))).toEqual([409, "bill.overpaid"]);
    expect(refused(await pay(secondId, "3.00", "cash"))).toEqual([409, "bill.overpaid"]);

    steps.ok(await finish());
    steps.ok(await three.finish());
  });

  /** {@link fourReplaced}, then `amount` more at a second reader, replaced as well. */
  async function twoReplaced(amount: string) {
    const { firstId, secondId, finish } = await fourReplaced(false);
    const other = await atReader(() => pay(secondId, amount, "reader"));
    current.venue.db.run(sql`update bill_payments set reader_choice = 'replace'
      where working_order_id = ${secondId}`);
    const finishBoth = async () => {
      expect(steps.ok(await finish()).json).toMatchObject({ outcome: "received" });
      expect(steps.ok(await other.finish()).json).toMatchObject({ outcome: "received" });
    };
    return { firstId, secondId, finishBoth };
  }

  it("keeps the first at its advance while replaced cards of €4.00 and €6.00 could complete the second between them", async () => {
    const { firstId, secondId, finishBoth } = await twoReplaced("6.00");

    await expect(steps.discount(firstId, "Soup bowl", "3.00")).rejects.toThrow(waitingOn(secondId));

    await finishBoth();
    expect(await statusOf(current.venue, secondId)).toBe("settled");
    expect(await statusOf(current.venue, firstId)).toBe("placed");
    expect(await bills.integrityIssues()).toEqual([]);
  });

  it("takes a discount off the first while replaced cards of €4.00 and €5.00 could leave €1.00 of the second unpaid", async () => {
    const { firstId, secondId, finishBoth } = await twoReplaced("5.00");

    await steps.discount(firstId, "Soup bowl", "3.00");

    await finishBoth();
    expect((await steps.balance(secondId)).outstanding).toBe("1.00");
  });

  it("takes €5.00 beside a replaced €4.00, which leaves €1.00 of the second unpaid, while the first is below its advance", async () => {
    const { secondId, finish } = await fourReplaced(true);

    steps.ok(await pay(secondId, "5.00", "cash", true));
    steps.ok(await pay(secondId, "5.00", "cash"));

    expect(steps.ok(await finish()).json).toMatchObject({ outcome: "received" });
    expect((await steps.balance(secondId)).outstanding).toBe("1.00");
  });

  it("takes €2.00 beside €4.00 nobody chose to replace, which leaves €4.00 of the second unpaid, while the first is below its advance", async () => {
    const { firstId, secondId } = await twoBills("0.50");
    const { finish } = await atReader(() => pay(secondId, "4.00", "reader"));
    await steps.discount(firstId, "Soup bowl", "3.00");

    steps.ok(await pay(secondId, "2.00", "cash", true));
    steps.ok(await pay(secondId, "2.00", "cash"));

    expect(steps.ok(await finish()).json).toMatchObject({ outcome: "received" });
    expect((await steps.balance(secondId)).outstanding).toBe("4.00");
  });

  it("refuses €6.00 while a replaced €4.00 has no answer from its provider, and takes it once that card is declined", async () => {
    const { venue } = current;
    const { firstId, secondId } = await twoBills("0.50");
    venue.card.crashNextCollect("attempting");
    expect((await pay(secondId, "4.00", "reader")).status).toBe(500);
    await steps.discount(firstId, "Soup bowl", "3.00");
    venue.db.run(sql`update bill_payments set reader_choice = 'replace'
      where working_order_id = ${secondId}`);

    expect(refused(await pay(secondId, "6.00", "cash", true))).toEqual([409, "bill.overpaid"]);
    expect(refused(await pay(secondId, "6.00", "cash"))).toEqual([409, "bill.overpaid"]);

    // The provider's answer, before the pass that ends the bill's own payment.
    venue.db.run(sql`update payments set state = 'failed' where bill_payment_id in
      (select id from bill_payments where working_order_id = ${secondId})`);
    steps.ok(await pay(secondId, "6.00", "cash", true));
    steps.ok(await pay(secondId, "6.00", "cash"));
    expect((await steps.balance(secondId)).outstanding).toBe("4.00");
  });

  it.each(WAYS)(
    "takes €6.00 by %s beside a replaced €4.00 while the first still covers its advance, and the late card completes the second",
    async (way) => {
      const { firstId, secondId, finish } = await fourReplaced(false);

      steps.ok(await pay(secondId, "6.00", way, true));
      expect(steps.ok(await pay(secondId, "6.00", way)).json).toMatchObject({
        outcome: "received",
      });
      expect((await steps.balance(secondId)).outstanding).toBe("4.00");

      expect(steps.ok(await finish()).json).toMatchObject({ outcome: "received" });
      expect(await statusOf(current.venue, secondId)).toBe("settled");
      expect(await statusOf(current.venue, firstId)).toBe("placed");
      expect(await bills.integrityIssues()).toEqual([]);
    },
  );

  it("moves no dish off the second to a bill of its own while a replaced card may still be charged", async () => {
    const { secondId, finish } = await fourReplaced(false);

    expect(refused(await steps.previewItems(secondId, "Side", "cash"))).toEqual([
      409,
      "order.payment_in_flight",
    ]);
    expect(refused(await steps.payForItems(secondId, "Side", "cash", "6.00"))).toEqual([
      409,
      "order.payment_in_flight",
    ]);

    steps.ok(await finish());
  });

  it("records a replaced €4.00 charged after €10.00 in cash completed the second", async () => {
    const { firstId, secondId, finish } = await fourReplaced(false);
    steps.ok(await pay(secondId, "10.00", "cash"));
    expect(await statusOf(current.venue, secondId)).toBe("settled");

    expect(steps.ok(await finish()).json).toMatchObject({ outcome: "received" });

    expect(await steps.balance(secondId)).toMatchObject({ received: "14.00", overpaid: "4.00" });
    expect(await statusOf(current.venue, firstId)).toBe("placed");
    expect(await bills.integrityIssues()).toEqual([]);
  });

  it("takes a discount off the first while the reader waits for a reopened second, whose money is kept", async () => {
    const firstId = await bills.seated("Salad bowl", "Soup bowl", "Salad", "Side", "Snack");
    await bills.advance(firstId, "20.00");
    const secondId = await moveOff(firstId, "Snack");
    await steps.print(firstId);
    await steps.print(secondId);
    await steps.reopen(firstId);
    await steps.reopen(secondId);
    await moveTo(firstId, secondId, "Side");
    await steps.discount(firstId, "Salad bowl", "19.00");
    const { finish } = await atReader(() => pay(secondId, "10.00", "reader"));

    await steps.discount(firstId, "Salad", "8.00");

    expect(steps.ok(await finish()).json).toMatchObject({ outcome: "received" });
    expect((await steps.balance(secondId)).outstanding).toBe("0.00");
  });

  it.each([
    ["sends", "the advance", "1.00"],
    ["keeps", "the advance", "6.00"],
    ["sends", "the last payment", "1.00"],
    ["keeps", "the last payment", "6.00"],
  ] as const)(
    "%s a refund of %s to the bank while the reader waits for €%s of the second's €6.00",
    async (does, from, amount) => {
      const { card } = current.venue;
      const firstId = await bills.seated("Salad bowl", "Side", "Soup bowl", "Salad");
      const advanceId = await bills.cardDeposit(firstId, "20.00", "reader");
      await steps.print(firstId);
      steps.ok(await pay(firstId, "26.00", from === "the advance" ? "cash" : "reader"));
      await steps.reopen(firstId);
      const secondId = await moveOff(firstId, "Side");
      await steps.discount(firstId, "Soup bowl", "5.00");
      const { finish } = await atReader(() => pay(secondId, amount, "reader"));
      const sent = card.refundCalls.length;

      const last = (await steps.balance(firstId)).payments.at(-1)!.id;
      const back = await (from === "the advance"
        ? steps.refundAdvance(firstId, advanceId, "11.00")
        : steps.refund(firstId, last, "11.00", { overpaid: true }));

      if (does === "sends")
        expect(steps.ok(back).json.refund).toMatchObject({ state: "completed" });
      else {
        expect(refused(back)).toEqual([409, "order.payment_in_flight"]);
        expect(JSON.stringify(back.json)).toContain(secondId);
      }
      expect(card.refundCalls).toHaveLength(does === "sends" ? sent + 1 : sent);
      expect(steps.ok(await finish()).json).toMatchObject({ outcome: "received" });
      expect(await bills.integrityIssues()).toEqual([]);
    },
  );

  it("leaves a third bill's discounts alone while the reader waits for the second, whose first cannot be closed", async () => {
    const { firstId, secondId } = await twoBills("0.50");
    const other = await bills.seated("Salad bowl", "Soup bowl");
    await bills.advance(other, "20.00");
    await steps.print(other);
    await steps.reopen(other);
    const { finish } = await atReader(() => pay(secondId, "10.00", "reader"));
    // No route leaves the first bill so: €11.00 less under its advance, written behind them.
    const salad = (cents: number) =>
      current.venue.db.run(sql`update working_order_lines set unit_price_gross = ${cents},
        line_total = ${cents} where working_order_id = ${firstId} and name = 'Salad'`);
    salad(0);

    await steps.discount(other, "Salad bowl", "5.00");

    salad(1100);
    expect(steps.ok(await finish()).json).toMatchObject({ outcome: "received" });
  });

  it.each([
    ["the advance", "cash"],
    ["the advance", "card"],
    ["its own payment", "card"],
  ] as const)(
    "completes the second when a refund of %s by %s is asked for on the first, whose receipt no longer takes the advance off",
    async (from, method) => {
      const { card } = current.venue;
      const { refund } = steps;
      const take = async (billId: string, amount: string) => {
        steps.ok(await pay(billId, amount, method === "cash" ? "cash" : "reader"));
        return (await steps.balance(billId)).payments.at(-1)!.id;
      };
      const firstId = await bills.seated("Salad bowl", ["Small plate", "3"]);
      const advanceId =
        method === "cash"
          ? await bills.advance(firstId, "20.00")
          : await bills.cardDeposit(firstId, "20.00", "reader");
      const own = await take(firstId, "15.00");
      const receiptId = await bills.restId(firstId);
      await steps.reopen(firstId);
      await steps.discount(firstId, "Salad bowl", "9.00");
      steps.ok(await refund(firstId, own, "5.00", { overpaid: true }));
      steps.ok(await steps.refundAdvance(firstId, advanceId, "4.00"));
      steps.ok(await pressClose(current.venue, current.venue.cookie, firstId));
      // €12.00 of goodwill from €10.00 of its own payment and €2.00 of the advance.
      await bills.giveBack(
        receiptId,
        "12.00",
        method === "cash" ? "cash" : await bills.tenderOf(receiptId),
      );
      if (method === "card") await bills.depositCardRefund(receiptId, advanceId, "2.00");
      await bills.sweep();
      await steps.reopen(firstId);
      await inTx(current.venue, (tx) =>
        addTabRound(tx, current.venue.cfg, firstId, [
          { menuItemId: current.offerFor("Side"), quantity: "1" },
        ]),
      );
      const later = await take(firstId, "6.00");
      await steps.reopen(firstId);
      const secondId = await moveOff(firstId, "Side");
      expect((await steps.balance(firstId)).overpaid).toBe("6.00");
      const { finish } = await atReader(() => pay(secondId, "6.00", "reader"));

      const asked = card.refundCalls.length;
      const advancePayment = (await steps.balance(firstId)).payments.find(
        (row) => row.saleId === advanceId,
      )!.id;
      const back = () =>
        refund(firstId, from === "the advance" ? advancePayment : later, "3.00", {
          overpaid: true,
        });
      const during = await back();
      if (method === "cash") steps.ok(during);
      else {
        expect(during).toMatchObject({
          status: 409,
          json: { code: "order.payment_in_flight", params: { workingOrderId: secondId } },
        });
        expect(card.refundCalls).toHaveLength(asked);
      }

      expect(steps.ok(await finish()).json).toMatchObject({ outcome: "received" });
      expect(await statusOf(current.venue, secondId)).toBe("settled");
      if (method === "card") steps.ok(await back());
      expect((await steps.balance(firstId)).overpaid).toBe("3.00");
      expect(await bills.integrityIssues()).toEqual([]);
    },
  );
});

describe("paying beside a replaced card that may still be charged, with a discount that no longer holds", () => {
  /** Holds more off the bill's first dish than it costs. */
  async function lapse(billId: string) {
    const { venue } = current;
    const complaint = await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON));
    await cutDownOn(venue, { reasonId: { complaint }, staffId: venue.operatorId }, billId);
  }

  /** `discountedId`'s discount refuses a payment of all `total` of `billId`; `rest` is taken, and
   * the late €4.00 completes the bill, the discount written as it stood. */
  async function takesTheRest(
    { billId, discountedId }: { billId: string; discountedId: string },
    { total, rest }: { total: string; rest: string },
    way: Way,
  ) {
    const { venue } = current;
    const finish = await fourReplacedOn(billId);
    for (const preview of [true, false])
      expect(await pay(billId, total, way, preview)).toMatchObject({
        status: 409,
        json: { code: "adjustment.no_longer_applies", params: { workingOrderId: discountedId } },
      });

    const shown = await pay(billId, rest, way, true);
    const paid = await pay(billId, rest, way);
    expect([refused(shown), refused(paid)]).toEqual([
      [200, undefined],
      [200, undefined],
    ]);
    expect(paid.json).toMatchObject({ outcome: "received" });
    expect((await steps.balance(billId)).outstanding).toBe("4.00");
    expect(discountsHeldOn(venue, discountedId)).toHaveLength(1);

    expect(steps.ok(await finish()).json).toMatchObject({ outcome: "received" });
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(discountsHeldOn(venue, discountedId)).toEqual([]);
    expect(await writtenAsItStood(venue, discountedId)).toHaveLength(1);
    expect(await bills.integrityIssues()).toEqual([]);
  }

  it.each(WAYS)("takes €5.00 of the €9.00 bill that holds it, by %s", async (way) => {
    const billId = await bills.seated("Side", "Soup bowl");
    await lapse(billId);

    await takesTheRest({ billId, discountedId: billId }, { total: "9.00", rest: "5.00" }, way);
  });

  it.each(WAYS)(
    "takes €6.00 of a €10.00 second bill by %s when the reopened first holds it",
    async (way) => {
      const firstId = await bills.seated("Salad bowl", "Soup bowl", "Side", "Snack");
      await steps.print(firstId);
      await steps.reopen(firstId);
      const secondId = await moveOff(firstId, "Side", "Snack");
      await lapse(firstId);

      await takesTheRest(
        { billId: secondId, discountedId: firstId },
        { total: "10.00", rest: "6.00" },
        way,
      );
      expect(await statusOf(current.venue, firstId)).toBe("placed");
    },
  );
});

describe("paying beside a replaced card that may still be charged, with a correction of the bill's advance open", () => {
  it.each(["cash", "reader"] as const)(
    "refuses the €6.00 that would complete the bill with a replaced €4.00, by %s, until the correction is closed",
    async (way) => {
      const { venue } = current;
      const billId = await bills.seated("Salad bowl", "Side", "Snack");
      const advanceId = await bills.advance(billId, "20.00");
      const override = { personId: venue.adminId, pin: "1234" };
      const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
      const correctionId = await openedCorrection(
        venue,
        advanceId,
        {
          submissionId: randomUUID(),
          gross: "20.00",
          reasonId: reason!.id,
          note: "Sent back",
          expectedSplit: [{ rate: "10.00", base: "18.18", tax: "1.82" }],
          override,
        },
        venue.cookie,
      );
      const finish = await fourReplacedOn(billId);
      const before = await snapshot();
      const asked = collects();

      const shown = await pay(billId, "6.00", way, true);
      const paid = await pay(billId, "6.00", way);

      const refusal = {
        status: 409,
        json: {
          code: "advance.correction_open",
          params: { workingOrderId: billId, saleId: advanceId },
        },
      };
      expect(shown).toMatchObject(refusal);
      expect(paid).toMatchObject(refusal);
      expect(collects()).toBe(asked);
      expect(await snapshot()).toEqual(before);

      steps.ok(await post(`/api/invoice-corrections/${correctionId}/close`, { override }));
      steps.ok(await pay(billId, "6.00", way, true));
      expect(steps.ok(await pay(billId, "6.00", way)).json).toMatchObject({ outcome: "received" });
      expect((await steps.balance(billId)).outstanding).toBe("4.00");

      expect(steps.ok(await finish()).json).toMatchObject({ outcome: "received" });
      expect(await statusOf(venue, billId)).toBe("settled");
      expect(await bills.integrityIssues()).toEqual([]);
    },
  );
});
