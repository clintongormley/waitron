import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { billPayments } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { captureAttempting, failAttempting, insertAttempting, payments } from "@waitron/payments";
import { centsToDecimal, workingOrderId } from "@waitron/shared";
import { getBillBalance } from "./bill-balance.js";
import { readerNoticeSource } from "./box-staff-notices.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import {
  fiscalRecordCount,
  inTx,
  refundAsManager,
  seatedWith,
  send,
  statusOf,
  strandedPending,
} from "./testing/bill-venue.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { printReopened } from "./testing/split-after-print-fixture.js";
import "./errors.js";

let current: AdvanceVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    current = await provisionDayCloseVenue(db);
  },
});
const venue = () => current.venue;
const steps = dayCloseReopenedSteps(() => current);

/** Every sale filed for the bill, corrections included, with its fiscal records. */
const filed = (billId: string) =>
  venue().db.all(sql`select s.total,
      (select count(*) from verifactu_records r where r.sale_id = s.id) as records
    from sales s left join sales o on o.id = s.corrects_sale_id
    where ${billId} in (s.working_order_id, o.working_order_id) order by s.rowid`);

const money = (billId: string) => getBillBalance(venue(), billId, { now: new Date() });

const overpaidNotices = async (billId: string) =>
  (
    await inTx(venue(), (tx) =>
      readerNoticeSource(venue().deviceId).read({ tx, reading: venue().clock.now() }),
    )
  )
    .filter(({ key }) => key === `card/${billId}`)
    .map(({ code, params }) => ({ code, difference: params?.difference }));

const stateOf = async (paymentId: string) =>
  (await venue().db.select().from(billPayments).where(eq(billPayments.id, paymentId)))[0]!.state;

const back = { overpaid: true, cashInstead: true } as const;

/** A card of `cents` sent to the reader 200 seconds ago, with no answer since. */
async function silentCard(billId: string, cents: number) {
  const id = await strandedPending(venue(), billId, cents, 0, { deviceId: venue().deviceId });
  const paymentRef = randomUUID();
  await inTx(venue(), (tx) =>
    insertAttempting(tx, {
      provider: "sumup",
      readerDispatchedAt: new Date(Date.now() - 200_000),
      billPaymentId: id,
      origin: venue().cfg.origin,
      nodeId: venue().cfg.nodeId,
      workingOrderId: workingOrderId(billId),
      amount: centsToDecimal(cents),
      paymentRef,
    }),
  );
  const [row] = await venue().db.select().from(billPayments).where(eq(billPayments.id, id));
  const press = async (what: "count-paid" | "replace" | "check") => {
    const path = `/api/working-orders/${billId}/payments/${row!.submissionId}/${what}`;
    const { json } = await send(venue().app, venue().cookie, "POST", path);
    return json.outcome ?? json.code;
  };
  const told = { provider: "sumup", paymentRef };
  const turnsOut = async (how: "received" | "failed") => {
    await inTx(venue(), async (tx) => {
      if (how === "received")
        return captureAttempting(tx, { ...told, externalRef: paymentRef, settledAt: new Date() });
      await failAttempting(tx, told);
      const resolvedAt = new Date().toISOString();
      await tx
        .update(payments)
        .set({ resolutionOutcome: "failed", resolutionCancelledAtProvider: true, resolvedAt })
        .where(eq(payments.paymentRef, paymentRef));
    });
    return press("check");
  };
  return { id, choose: press, turnsOut };
}

/** A bill of €30.00 less €1.00, €25.00 of it paid in cash: €4.00 is left. */
async function ordinaryOwingFour() {
  const { tabId } = await seatedWith(venue(), "Octopus", "Croquettes");
  steps.ok(await steps.settled.billDiscount(tabId, "1.00"));
  steps.ok(await steps.advances.cash(tabId, "25.00"));
  return tabId;
}

/** A bill filed at €30.00, reopened and given a €5.00 dish, less `discount`. */
async function reopenedWithDish(discount?: string) {
  const { partyId, tabId } = await steps.settled.settledCardBill();
  await steps.reopen(tabId);
  await steps.receipts.sendDish(partyId, tabId, current.offerFor("Small plate"));
  if (discount !== undefined) steps.ok(await steps.settled.billDiscount(tabId, discount));
  return tabId;
}

describe("a bill with a discount whose last card gets no answer", () => {
  it("files once at the last cash, and only gives the money back when the card turns out paid", async () => {
    const billId = await ordinaryOwingFour();
    const card = await silentCard(billId, 400);
    expect(await card.choose("replace")).toBe("replace");

    expect(await steps.advances.cash(billId, "4.00")).toMatchObject({ status: 200 });
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(filed(billId)).toEqual([{ total: 2900, records: 1 }]);
    expect(await overpaidNotices(billId)).toEqual([]);

    const records = fiscalRecordCount(venue());
    expect(await card.turnsOut("received")).toBe("received");
    expect(filed(billId)).toEqual([{ total: 2900, records: 1 }]);
    expect(await money(billId)).toMatchObject({ outstanding: "-4.00", overpaid: "4.00" });
    expect(await overpaidNotices(billId)).toEqual([{ code: "card.overpaid", difference: "4.00" }]);

    steps.ok(await refundAsManager(venue(), billId, card.id, "4.00", back));
    expect(await money(billId)).toMatchObject({ outstanding: "0.00", overpaid: "0.00" });
    expect(await overpaidNotices(billId)).toEqual([]);
    expect(fiscalRecordCount(venue())).toBe(records);
  });

  it("files once when a second card pays the rest", async () => {
    const billId = await ordinaryOwingFour();
    const card = await silentCard(billId, 400);
    expect(await card.choose("replace")).toBe("replace");

    await steps.settled.pay(billId, "card", "4.00");
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(filed(billId)).toEqual([{ total: 2900, records: 1 }]);

    expect(await card.turnsOut("received")).toBe("received");
    expect(filed(billId)).toEqual([{ total: 2900, records: 1 }]);
    expect(await money(billId)).toMatchObject({ outstanding: "-4.00", overpaid: "4.00" });
  });

  it.each([
    { later: "received", outstanding: "0.00" },
    { later: "failed", outstanding: "4.00" },
  ] as const)(
    "files once when staff count the card as paid, and nothing more when it is $later",
    async ({ later, outstanding }) => {
      const billId = await ordinaryOwingFour();
      const card = await silentCard(billId, 400);
      expect(await card.choose("count-paid")).toBe("count-paid");
      expect(filed(billId)).toEqual([{ total: 2900, records: 1 }]);

      expect(await card.turnsOut(later)).toBe(later);
      expect(filed(billId)).toEqual([{ total: 2900, records: 1 }]);
      expect(await money(billId)).toMatchObject({ outstanding, overpaid: "0.00" });
    },
  );
});

describe("a reopened bill whose last card gets no answer", () => {
  const difference = [
    { total: 3000, records: 1 },
    { total: 400, records: 1 },
  ];

  it("files the difference once at the last cash, and nothing when the card turns out paid", async () => {
    const billId = await reopenedWithDish("1.00");
    const card = await silentCard(billId, 400);
    expect(await card.choose("replace")).toBe("replace");

    expect(await steps.advances.cash(billId, "4.00")).toMatchObject({ status: 200 });
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(filed(billId)).toEqual(difference);

    const records = fiscalRecordCount(venue());
    expect(await card.turnsOut("received")).toBe("received");
    expect(filed(billId)).toEqual(difference);
    expect(await money(billId)).toMatchObject({ outstanding: "-4.00", overpaid: "4.00" });
    expect(await overpaidNotices(billId)).toEqual([{ code: "card.overpaid", difference: "4.00" }]);

    steps.ok(await refundAsManager(venue(), billId, card.id, "4.00", back));
    expect(await money(billId)).toMatchObject({ outstanding: "0.00", overpaid: "0.00" });
    expect(await overpaidNotices(billId)).toEqual([]);
    expect(fiscalRecordCount(venue())).toBe(records);
  });

  it("files the difference once at the last cash without a discount", async () => {
    const billId = await reopenedWithDish();
    const card = await silentCard(billId, 500);
    expect(await card.choose("replace")).toBe("replace");

    expect(await steps.advances.cash(billId, "5.00")).toMatchObject({ status: 200 });
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(filed(billId)).toEqual([
      { total: 3000, records: 1 },
      { total: 500, records: 1 },
    ]);
  });

  it("stays open when the first card turns out paid while a second has no answer and no choice", async () => {
    const billId = await reopenedWithDish("1.00");
    const first = await silentCard(billId, 400);
    expect(await first.choose("replace")).toBe("replace");
    await silentCard(billId, 400);

    expect(await first.turnsOut("received")).toBe("received");
    expect(await money(billId)).toMatchObject({ received: "34.00", total: "34.00" });
    expect(await statusOf(venue(), billId)).toBe("open");
    expect(filed(billId)).toEqual([{ total: 3000, records: 1 }]);
  });

  it("files the difference once when a replaced card turns out paid before one counted as paid", async () => {
    const billId = await reopenedWithDish("1.00");
    const first = await silentCard(billId, 400);
    expect(await first.choose("replace")).toBe("replace");
    const second = await silentCard(billId, 400);
    expect(await second.choose("count-paid")).toBe("count-paid");
    expect(await statusOf(venue(), billId)).toBe("open");
    expect(filed(billId)).toEqual([{ total: 3000, records: 1 }]);

    expect(await first.turnsOut("received")).toBe("received");
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(filed(billId)).toEqual(difference);
    expect(await stateOf(second.id)).toBe("pending");

    const records = fiscalRecordCount(venue());
    expect(await second.turnsOut("received")).toBe("received");
    expect(filed(billId)).toEqual(difference);
    expect(fiscalRecordCount(venue())).toBe(records);
    expect(await money(billId)).toMatchObject({ outstanding: "-4.00", overpaid: "4.00" });
    expect(await overpaidNotices(billId)).toEqual([{ code: "card.overpaid", difference: "4.00" }]);
  });

  it("stays open when staff count the card as paid, until the card is paid", async () => {
    const billId = await reopenedWithDish("1.00");
    const card = await silentCard(billId, 400);

    expect(await card.choose("count-paid")).toBe("count-paid");
    expect(await statusOf(venue(), billId)).toBe("open");
    expect(filed(billId)).toEqual([{ total: 3000, records: 1 }]);

    expect(await card.turnsOut("received")).toBe("received");
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(filed(billId)).toEqual(difference);
  });
});

it.each([
  ["discounted", ordinaryOwingFour, []],
  ["reopened", () => reopenedWithDish("1.00"), [{ total: 3000, records: 1 }]],
])("a %s bill stays open while staff have made no choice", async (_, owingFour, before) => {
  const billId = await owingFour();
  await silentCard(billId, 400);

  expect(await steps.advances.cash(billId, "4.00")).toMatchObject({
    status: 409,
    json: { code: "order.payment_in_flight" },
  });
  expect(await statusOf(venue(), billId)).toBe("open");
  expect(filed(billId)).toEqual(before);
});

describe("a reopened bill with a discount closed by anything but its own last payment", () => {
  const inFlight = { status: 409, json: { code: "order.payment_in_flight" } };
  const original = [{ total: 3000, records: 1 }];

  it.each(["replace", "count-paid"] as const)(
    "refuses Print while its card has no answer and staff chose %s",
    async (choice) => {
      const billId = await reopenedWithDish("1.00");
      const card = await silentCard(billId, 400);
      expect(await card.choose(choice)).toBe(choice);

      expect(await printReopened(venue(), billId)).toMatchObject(inFlight);
      expect(await statusOf(venue(), billId)).toBe("open");
      expect(filed(billId)).toEqual(original);
    },
  );

  /** Two reopened bills: `source` owes €4.00, less a €1.00 discount, with a silent card staff
   * replaced; `destination` was filed at €10.00 and owes €10.00 for a dish moved from `source`. */
  async function dishMovedFromBillWithReplacedCard() {
    const { from: source, to: destination } = await steps.dishMovedBetweenPaidBills();
    for (let dish = 0; dish < 3; dish++)
      await steps.receipts.sendDish(steps.partyOf(source), source, current.offerFor("Small plate"));
    steps.ok(await steps.settled.billDiscount(source, "1.00"));
    expect(await money(source)).toMatchObject({ outstanding: "4.00" });
    const card = await silentCard(source, 400);
    expect(await card.choose("replace")).toBe("replace");
    return { source, destination };
  }

  async function expectNeitherClosed(source: string, destination: string) {
    expect(await statusOf(venue(), source)).toBe("open");
    expect(filed(source)).toEqual(original);
    expect(await statusOf(venue(), destination)).toBe("open");
    expect(filed(destination)).toEqual([{ total: 1000, records: 1 }]);
  }

  it("refuses cash for a dish moved from it, taking nothing", async () => {
    const { source, destination } = await dishMovedFromBillWithReplacedCard();

    expect(await steps.advances.cash(destination, "10.00")).toMatchObject(inFlight);
    await expectNeitherClosed(source, destination);
    expect(await money(destination)).toMatchObject({ received: "10.00", outstanding: "10.00" });
  });

  it("stays open, with the bill its dish moved to, when that bill's card turns out paid", async () => {
    const { source, destination } = await dishMovedFromBillWithReplacedCard();
    const card = await silentCard(destination, 1000);

    expect(await card.turnsOut("received")).toBe("received");
    await expectNeitherClosed(source, destination);
    expect(await money(destination)).toMatchObject({ received: "20.00", outstanding: "0.00" });
  });
});
