import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect } from "vitest";
import { tenders, unpaidDepartures } from "@waitron/db";
import { inTx, partyRevisionOf, seatedWith, send, statusOf, type BillVenue } from "./bill-venue.js";

/** The steps the settled-bill refund suites share, on the venue `venueOf` answers. */
export function settledBillSteps(venueOf: () => BillVenue) {
  const ADMIN_PIN = () => ({ personId: venueOf().adminId, pin: "1234" });

  async function pay(billId: string, method: "cash" | "card", amount: string) {
    const answer = await send(
      venueOf().app,
      venueOf().cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount,
        method,
        ...(method === "cash" ? { tendered: amount } : { entry: "reader" }),
        applied: amount,
        tip: "0.00",
      },
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    return (answer.json.payment as { id: string }).id;
  }

  function refund(
    billId: string,
    paymentId: string,
    applied: string,
    more: {
      submissionId?: string;
      tip?: string;
      overpaid?: true;
      withoutPin?: true;
      app?: BillVenue["app"];
    } = {},
  ) {
    return send(
      more.app ?? venueOf().app,
      venueOf().cookie,
      "POST",
      `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
      {
        submissionId: more.submissionId ?? randomUUID(),
        appliedAmount: applied,
        tipAmount: more.tip ?? "0.00",
        reason: "Customer asked for money back",
        ...(more.overpaid ? { overpaid: true } : {}),
        ...(more.withoutPin ? {} : { override: ADMIN_PIN() }),
      },
    );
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

  async function leaveUnpaid(partyId: string, billId: string) {
    return send(
      venueOf().app,
      venueOf().cookie,
      "POST",
      `/api/parties/${partyId}/unpaid-departure`,
      {
        billId,
        expectedPartyRevision: await partyRevisionOf(venueOf(), billId),
        expectedEdits: [],
        reason: "Guest left without paying",
        override: ADMIN_PIN(),
      },
    );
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
    owingTen,
    tenderOf,
    leaveUnpaid,
    departuresOf,
    tenderRefundsOf,
  };
}
