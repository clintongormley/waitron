import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { expect } from "vitest";
import { tenders, unpaidDepartures, workingOrders } from "@waitron/db";
import { readBillEditState } from "../bill-editing.js";
import { REASONS } from "./adjustment-venue.js";
import { reasonIdOf } from "./cancel-line.js";
import { billRevisionOf, dishesOf, reopenInPlace } from "./split-after-print-fixture.js";
import {
  inTx,
  partyRevisionOf,
  refundAsManager,
  seatedWith,
  send,
  statusOf,
  takeContribution,
  type BillVenue,
} from "./bill-venue.js";

/** The steps the settled-bill refund suites share, on the venue `venueOf` answers. */
export function settledBillSteps(venueOf: () => BillVenue) {
  const ADMIN_PIN = () => ({ personId: venueOf().adminId, pin: "1234" });

  const pay = (billId: string, method: "cash" | "card", amount: string) =>
    takeContribution(venueOf(), billId, amount, { method });

  function refund(
    billId: string,
    paymentId: string,
    applied: string,
    { app, ...more }: Parameters<typeof refundAsManager>[4] & { app?: BillVenue["app"] } = {},
  ) {
    const venue = venueOf();
    return refundAsManager({ ...venue, app: app ?? venue.app }, billId, paymentId, applied, more);
  }

  /** A €30.00 table bill (Octopus, Croquettes) paid by one €30.00 card, settled. */
  async function settledCardBill() {
    const party = await seatedWith(venueOf(), "Octopus", "Croquettes");
    const cardId = await pay(party.tabId, "card", "30.00");
    expect(await statusOf(venueOf(), party.tabId)).toBe("settled");
    return { ...party, cardId };
  }

  /** A €30.00 table bill paid by two €15.00 cards, A then B, settled. */
  async function settledTwoCardBill() {
    const party = await seatedWith(venueOf(), "Octopus", "Croquettes");
    const cardA = await pay(party.tabId, "card", "15.00");
    const cardB = await pay(party.tabId, "card", "15.00");
    expect(await statusOf(venueOf(), party.tabId)).toBe("settled");
    return { ...party, cardA, cardB };
  }

  /** A €60.00 table bill (Octopus, Croquettes, Red wine bottle) paid by two €30.00 cards, A then
   * B, settled. */
  async function settledSixtyTwoCards() {
    const party = await seatedWith(venueOf(), "Octopus", "Croquettes", "Red wine bottle");
    const cardA = await pay(party.tabId, "card", "30.00");
    const cardB = await pay(party.tabId, "card", "30.00");
    expect(await statusOf(venueOf(), party.tabId)).toBe("settled");
    return { ...party, cardA, cardB };
  }

  /** Takes `amount` off the bill's dish `name` through the till's discount route; the answer. */
  async function discountDish(billId: string, name: string, amount: string, app?: Hono) {
    const dish = (await dishesOf(venueOf(), billId)).find((row) => row.name === name)!;
    return discount(billId, dish.id, amount, app);
  }

  /** Takes `amount` off the whole bill through the till's discount route; the answer. */
  const billDiscount = (billId: string, amount: string) => discount(billId, null, amount);

  async function discount(billId: string, lineId: string | null, amount: string, app?: Hono) {
    const venue = venueOf();
    return send(
      app ?? venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/adjustments`,
      {
        submissionId: randomUUID(),
        expectedRevision: await billRevisionOf(venue, billId),
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
        lineId,
        reasonId: await inTx(venue, (tx) => reasonIdOf(tx, REASONS.house)),
        action: "discount_amount",
        amount,
        note: null,
      },
    );
  }

  /** Reopens the settled bill in place and takes €9.50 off its Octopus. */
  async function reopenedWithDiscount(billId: string) {
    const reopened = await reopenInPlace(venueOf(), billId);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const discounted = await discountDish(billId, "Octopus", "9.50");
    expect(discounted.status, JSON.stringify(discounted.json)).toBe(200);
  }

  /** Closes the bill's reopening with Print, as the till asks. */
  async function closeReopenedByPrint(billId: string) {
    const venue = venueOf();
    const closed = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/close-reopened`,
      { how: "print", expectedRevision: await billRevisionOf(venue, billId) },
    );
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
  }

  /** Asserts the bill is settled, listed with `overpaid` and `outstanding` 0.00, and that Finish
   * table refuses `party.bill_outstanding`. */
  async function expectHeldOverpaid(billId: string, overpaid: string) {
    const venue = venueOf();
    expect(await statusOf(venue, billId)).toBe("settled");
    const [bill] = await inTx(venue, (tx) =>
      tx
        .select({ partyId: workingOrders.partyId })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    );
    const partyId = bill!.partyId!;
    const list = await send(venue.app, venue.cookie, "GET", `/api/parties/${partyId}/bills`);
    expect(list.status, JSON.stringify(list.json)).toBe(200);
    expect(
      (list.json as unknown as Record<string, unknown>[]).find(
        (row) => row.workingOrderId === billId,
      ),
    ).toMatchObject({ status: "settled", outstanding: "0.00", overpaid });
    const finished = await send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/finish`, {
      expectedPartyRevision: await partyRevisionOf(venue, billId),
    });
    expect({ status: finished.status, code: finished.json.code }).toEqual({
      status: 409,
      code: "party.bill_outstanding",
    });
  }

  /** A settled €30.00 card bill a €10.00 refund left owing €10.00. */
  async function owingTen() {
    const bill = await settledCardBill();
    expect((await refund(bill.tabId, bill.cardId, "10.00")).status).toBe(200);
    return bill;
  }

  const tenderOf = async (paymentId: string) =>
    (
      await inTx(venueOf(), (tx) =>
        tx.select().from(tenders).where(eq(tenders.billPaymentId, paymentId)),
      )
    )[0]!;

  /** Records the bill left unpaid, sending the party's bills' edit states as they stand unless
   * `body` names others. */
  async function leaveUnpaid(
    partyId: string,
    billId: string,
    app = venueOf().app,
    body: Record<string, unknown> = {},
  ) {
    return send(app, venueOf().cookie, "POST", `/api/parties/${partyId}/unpaid-departure`, {
      billId,
      expectedPartyRevision: await partyRevisionOf(venueOf(), billId),
      reason: "Guest left without paying",
      override: ADMIN_PIN(),
      ...body,
    });
  }

  const departuresOf = (billId: string) =>
    inTx(venueOf(), (tx) =>
      tx.select().from(unpaidDepartures).where(eq(unpaidDepartures.workingOrderId, billId)),
    );

  const tenderRefundsOf = (billId: string) =>
    venueOf().db.all<{
      id: string;
      tender_id: string;
      bill_payment_id: string | null;
      applied_amount: number;
    }>(
      sql`select r.id, r.tender_id, r.bill_payment_id, r.applied_amount from refunds r
          join sales s on s.id = r.sale_id where s.working_order_id = ${billId}`,
    );

  return {
    ADMIN_PIN,
    pay,
    refund,
    settledCardBill,
    settledTwoCardBill,
    settledSixtyTwoCards,
    discountDish,
    billDiscount,
    reopenedWithDiscount,
    closeReopenedByPrint,
    expectHeldOverpaid,
    owingTen,
    tenderOf,
    leaveUnpaid,
    departuresOf,
    tenderRefundsOf,
  };
}
