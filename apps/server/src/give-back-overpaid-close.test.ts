import { randomUUID } from "node:crypto";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { devices, invoiceCorrections, refunds, sales, tenders, workingOrders } from "@waitron/db";
import { loginWithPin } from "@waitron/identity";
import type { PaymentProvider } from "@waitron/payments";
import { AppError, decimal } from "@waitron/shared";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { GiveBackOutcome } from "./give-back-press.js";
import type { GiveBackView } from "./give-back-read.js";
import {
  fiscalRecordCount,
  partyRevisionOf,
  refundAsManager,
  inTx,
  seatedWith,
  send,
  takeContribution,
  type Answer,
} from "./testing/bill-venue.js";
import { closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import { readBillEditState } from "./bill-editing.js";
import { serveLine } from "./testing/serve-line.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import {
  dishesOf,
  finishTable,
  reopenInPlace,
  revisionOf,
} from "./testing/split-after-print-fixture.js";
import { CANCEL_REASON, cancelItemHttp, reasonIdOf } from "./testing/cancel-line.js";
import { offerProducts } from "./testing/zone-offers.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { personHolding, sessionHolding } from "./testing/session-holding.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { SESSION_COOKIE } from "./till-session.js";
import "./errors.js";

let venue: OrderVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, (tx) => offerProducts(tx, { zone: "tables" }));
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const settled = settledBillSteps(() => venue);
const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);

/** A €30.00 bill paid by one `method` payment, with `tip` on a card, or by it and then a `second`
 * (a card unless named), reopened, €9.50 taken off and closed by Print: €9.50 overpaid. */
async function closedOverpaid({
  method = "card",
  tip = "0.00",
  second,
  served = [1, 2],
}: {
  method?: "card" | "cash";
  tip?: string;
  second?: { amount: string; method?: "card" | "cash" };
  served?: number[];
} = {}) {
  const party = await seatedWith(venue, "Octopus", "Croquettes");
  const first = second === undefined ? "30.00" : (30 - Number(second.amount)).toFixed(2);
  const cardId = await takeContribution(venue, party.tabId, first, { method, tip });
  const secondId =
    second === undefined
      ? undefined
      : await takeContribution(venue, party.tabId, second.amount, {
          method: second.method ?? "card",
        });
  const bill = { ...party, cardId, secondId };
  for (const lineNo of served)
    await inTx(venue, (tx) => serveLine(tx, venue.cfg, bill.tabId, lineNo));
  await settled.reopenedWithDiscount(bill.tabId);
  await settled.closeReopenedByPrint(bill.tabId);
  await settled.expectHeldOverpaid(bill.tabId, "9.50");
  return { ...bill, saleId: await receiptOf(bill.tabId) };
}

/** The bill's receipt, the sale Find a bill's Refund opens Give money back on. */
async function receiptOf(billId: string) {
  const [sale] = await inTx(venue, (tx) =>
    tx
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.workingOrderId, billId))
      .orderBy(sales.issuedAt),
  );
  return sale!.id;
}

/** Keep as tip, as a till showing the bill paid `overpaid` over its total asks. */
const keepAsTip = (
  billId: string,
  overpaid: string,
  submissionId = randomUUID(),
  cookie = venue.cookie,
) =>
  send(venue.app, cookie, "POST", `/api/working-orders/${billId}/overpaid/keep-as-tip`, {
    submissionId,
    overpaid,
  });

async function windowOf(saleId: string): Promise<GiveBackView> {
  const read = await send(venue.app, venue.cookie, "GET", `/api/transactions/${saleId}/give-back`);
  ok(read);
  return read.json as unknown as GiveBackView;
}

const preview = (saleId: string, request: Record<string, unknown>) =>
  send(venue.app, venue.cookie, "POST", `/api/transactions/${saleId}/give-back/preview`, request);

/** Presses Give money back for `amount` as `purpose` on `way`, as its preview answers. */
async function press(saleId: string, purpose: "extra" | "goodwill", amount: string, way: string) {
  return sendPress(saleId, await pressBody(saleId, purpose, amount, way));
}

const sendPress = (saleId: string, body: Record<string, unknown>) =>
  send(venue.app, venue.cookie, "POST", `/api/transactions/${saleId}/give-back`, body);

/** The press's body as the till sends it after the preview, which must take it. */
async function pressBody(
  saleId: string,
  purpose: "extra" | "goodwill" | "dishes",
  amount: string,
  way: string,
  more: { extra?: string; lineIds?: string[]; cashInstead?: true } = {},
): Promise<Record<string, unknown>> {
  const request = { purpose, amount, extra: "0.00", way, ...more };
  const shown = await preview(saleId, request);
  ok(shown);
  const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
  return {
    ...request,
    reasonId: reason!.id,
    note: "Money given back",
    expected: shown.json.parts,
    refundsSeen: (await windowOf(saleId)).refundIds,
    submissionIds: {
      refund: randomUUID(),
      extra: randomUUID(),
      correction: randomUUID(),
      leg: randomUUID(),
    },
    override: { personId: venue.adminId, pin: "1234" },
  };
}

/** Cancels the unserved Croquettes but keeps the €10 charge. */
async function cancelCroquettes(billId: string) {
  const [, croquettes] = await dishesOf(venue, billId);
  ok(
    await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, croquettes!.lineNo, "1", {
      outcome: "keep_charge",
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)),
      approver: { personId: venue.adminId, pin: "1234" },
    }),
  );
}

const correctionsOf = (saleId: string) =>
  inTx(venue, (tx) =>
    tx
      .select({ id: invoiceCorrections.id })
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.originalSaleId, saleId)),
  );

/** Every refund written on the bill's payment `paymentId`, as applied and tip cents. */
const refundsOn = (paymentId: string) =>
  inTx(venue, (tx) =>
    tx
      .select({ applied: refunds.appliedAmount, tip: refunds.tipAmount })
      .from(refunds)
      .innerJoin(tenders, eq(tenders.id, refunds.tenderId))
      .where(eq(tenders.billPaymentId, paymentId)),
  );

const OVERPAID_FIRST = {
  status: 409,
  code: "give_back.overpaid_first",
  params: { money: "9.50" },
};
const refusalOf = ({ status, json }: Answer) => ({ status, code: json.code, params: json.params });

async function billRow(partyId: string, billId: string) {
  const listed = await send(venue.app, venue.cookie, "GET", `/api/parties/${partyId}/bills`);
  return (listed.json as unknown as Record<string, unknown>[]).find(
    (bill) => bill.workingOrderId === billId,
  );
}

async function finishAnswer(partyId: string) {
  const { status, json } = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/parties/${partyId}/finish`,
    { expectedPartyRevision: revisionOf(venue, partyId) },
  );
  return { status, json };
}

/** Makes the fiscal records' integrity check fail until the test ends. */
function recordsNeedChecking() {
  const unsound = vi.spyOn(venue.backend, "checkIntegrity").mockResolvedValue({
    ok: false,
    checked: 1,
    issues: [{ code: "predecessor-hash-mismatch", params: {} }],
  } as Awaited<ReturnType<typeof venue.backend.checkIntegrity>>);
  onTestFinished(() => unsound.mockRestore());
}

async function expectNoLongerOverpaid(partyId: string, billId: string) {
  const row = await billRow(partyId, billId);
  expect(row).toMatchObject({ status: "settled", outstanding: "0.00" });
  expect(row).not.toHaveProperty("overpaid");
  await finishTable(venue, { partyId });
}

describe("Give money back on a bill closed €9.50 overpaid (€30.00 card, €20.50 after its discount)", () => {
  it("offers the €9.50 as paid on top, and gives it back to the card filing nothing, so Finish table closes", async () => {
    const { partyId, tabId, cardId, saleId } = await closedOverpaid();
    const view = await windowOf(saleId);
    const [card] = view.ways;
    expect(card).toMatchObject({ extraLeft: "9.50" });
    expect(view.choices.extra).toEqual({ available: true, reason: null });
    const corrections = (await correctionsOf(saleId)).length;
    const records = fiscalRecordCount(venue);

    const given = await press(saleId, "extra", "9.50", card!.way);

    ok(given);
    expect(given.json.parts).toMatchObject([{ kind: "extra", amount: "9.50", state: "completed" }]);
    expect((await correctionsOf(saleId)).length).toBe(corrections);
    expect(fiscalRecordCount(venue)).toBe(records);
    const refunded = await settled.tenderRefundsOf(tabId);
    expect(refunded.at(-1)).toMatchObject({
      tender_id: (await settled.tenderOf(cardId)).id,
      applied_amount: 950,
    });
    expect((await windowOf(saleId)).ways[0]).toMatchObject({ extraLeft: "0.00" });
    await expectNoLongerOverpaid(partyId, tabId);
  });

  it("refuses goodwill while the €9.50 is still to come back, and files it once the same press gives the €9.50 back on top", async () => {
    const { partyId, tabId, cardId, saleId } = await closedOverpaid();
    const [card] = (await windowOf(saleId)).ways;
    const corrections = (await correctionsOf(saleId)).length;
    const records = fiscalRecordCount(venue);
    const goodwill = { purpose: "goodwill", amount: "5.00", way: card!.way };

    const refused = await preview(saleId, { ...goodwill, extra: "0.00" });

    expect(refusalOf(refused)).toEqual(OVERPAID_FIRST);
    expect(refusalOf(await preview(saleId, { ...goodwill, extra: "9.00" }))).toEqual(
      OVERPAID_FIRST,
    );
    expect((await correctionsOf(saleId)).length).toBe(corrections);
    expect(fiscalRecordCount(venue)).toBe(records);
    const given = await sendPress(
      saleId,
      await pressBody(saleId, "goodwill", "5.00", card!.way, { extra: "9.50" }),
    );
    ok(given);
    expect(given.json.parts).toMatchObject([
      { kind: "extra", amount: "9.50", state: "completed" },
      { kind: "correction", amount: "5.00" },
    ]);
    expect(await refundsOn(cardId)).toEqual([
      { applied: 950, tip: 0 },
      { applied: 500, tip: 0 },
    ]);
    expect((await correctionsOf(saleId)).length).toBe(corrections + 1);
    await expectNoLongerOverpaid(partyId, tabId);
  });
  it("gives goodwill and all €9.50 on top back with no correction while the records need checking, leaving the bill owing €2.00", async () => {
    const { partyId, tabId, cardId, saleId } = await closedOverpaid();
    const [card] = (await windowOf(saleId)).ways;
    const corrections = (await correctionsOf(saleId)).length;
    recordsNeedChecking();

    const given = await sendPress(
      saleId,
      await pressBody(saleId, "goodwill", "2.00", card!.way, { extra: "9.50" }),
    );

    ok(given);
    expect(given.json.parts).toMatchObject([
      { kind: "refund", amount: "2.00", state: "completed" },
      { kind: "extra", amount: "9.50", state: "completed" },
    ]);
    expect(await refundsOn(cardId)).toEqual([
      { applied: 200, tip: 0 },
      { applied: 950, tip: 0 },
    ]);
    expect((await correctionsOf(saleId)).length).toBe(corrections);
    expect(await billRow(partyId, tabId)).toMatchObject({ status: "settled", outstanding: "2.00" });
    expect(await finishAnswer(partyId)).toEqual({
      status: 409,
      json: { code: "party.bill_outstanding", params: { partyId } },
    });
  });

  it("offers goodwill with the full overpayment even after cancellation while records need checking", async () => {
    const { tabId, saleId } = await closedOverpaid({ served: [1] });
    await cancelCroquettes(tabId);
    recordsNeedChecking();
    const view = await windowOf(saleId);
    expect(view.lines.find((line) => line.gross === "10.00")).toMatchObject({
      left: "10.00",
    });
    expect(view.choices.goodwill).toEqual({
      available: true,
      reason: null,
    });
    const corrections = (await correctionsOf(saleId)).length;
    const records = fiscalRecordCount(venue);

    const shown = await preview(saleId, {
      purpose: "goodwill",
      amount: "2.00",
      extra: "9.50",
      way: view.ways[0]!.way,
    });

    ok(shown);
    expect(shown.json.parts).toMatchObject([
      { kind: "refund", amount: "2.00" },
      { kind: "extra", amount: "9.50" },
    ]);
    expect((await correctionsOf(saleId)).length).toBe(corrections);
    expect(fiscalRecordCount(venue)).toBe(records);
  });
});

describe("Give money back on a bill closed €9.50 overpaid by a card that carried a €2.00 tip", () => {
  it.each([true, false])(
    "includes a card tip in combined Cash from a chosen drawer (cash paid %s)",
    async (mixed) => {
      const { saleId } = await closedOverpaid({
        tip: "2.00",
        ...(mixed && { second: { amount: "18.00", method: "cash" as const } }),
      });
      const device = eq(devices.id, venue.deviceId);
      const [row] = await venue.db.select().from(devices).where(device);
      await venue.db.update(devices).set({ cashDrawerPrinterId: null }).where(device);
      onTestFinished(async () => {
        await venue.db
          .update(devices)
          .set({ cashDrawerPrinterId: row!.cashDrawerPrinterId })
          .where(device);
      });
      const cash = (await windowOf(saleId)).refundDestinations.extra[0];
      expect(cash).toMatchObject({ way: "cash", available: true, maximum: "11.50" });
      const body = {
        ...(await pressBody(saleId, "extra", "11.50", "cash", { cashInstead: true })),
        drawer: row!.cashDrawerPrinterId,
      };
      ok(await sendPress(saleId, body));
      expect((await windowOf(saleId)).extraPaid).toBe("0.00");
      expect(await sendPress(saleId, { ...body, drawer: "none" })).toMatchObject({
        json: { code: "submission.id_reused" },
      });
    },
  );

  it("offers €11.50 paid on top and gives all of it back to the card, the tip and the overpayment, filing nothing", async () => {
    const { partyId, tabId, cardId, saleId } = await closedOverpaid({ tip: "2.00" });
    const view = await windowOf(saleId);
    const [card] = view.ways;
    expect(card).toMatchObject({ extraLeft: "11.50", tipLeft: "2.00" });
    expect(view.refundDestinations.extra[0]).toMatchObject({ way: "cash", tipLeft: "2.00" });
    expect(view.extraPaid).toBe("11.50");
    const corrections = (await correctionsOf(saleId)).length;
    const records = fiscalRecordCount(venue);

    const body = await pressBody(saleId, "extra", "11.50", card!.way);

    const given = await sendPress(saleId, body);

    ok(given);
    expect(given.json.parts).toMatchObject([
      { kind: "extra", amount: "11.50", state: "completed" },
    ]);
    expect((await correctionsOf(saleId)).length).toBe(corrections);
    expect(fiscalRecordCount(venue)).toBe(records);
    const back = await refundsOn(cardId);
    expect(back.reduce((sum, row) => sum + row.applied, 0)).toBe(950);
    expect(back.reduce((sum, row) => sum + row.tip, 0)).toBe(200);
    expect((await windowOf(saleId)).ways[0]).toMatchObject({ extraLeft: "0.00" });
    const again = await sendPress(saleId, body);
    ok(again);
    expect(again.json.parts).toEqual(given.json.parts);
    expect(await refundsOn(cardId)).toHaveLength(2);
    await expectNoLongerOverpaid(partyId, tabId);
  });

  it("refuses more than €11.50 on top, naming the payment's own €2.00 tip", async () => {
    const { cardId, saleId } = await closedOverpaid({ tip: "2.00" });
    const [card] = (await windowOf(saleId)).ways;

    const refused = await preview(saleId, {
      purpose: "extra",
      amount: "11.51",
      extra: "0.00",
      way: card!.way,
    });

    expect(refusalOf(refused)).toEqual({
      status: 409,
      code: "tender.refund_exceeds_payment",
      params: { tenderId: (await settled.tenderOf(cardId)).id, applied: "30.00", tip: "2.00" },
    });
  });

  it("stops when the card company declines the tip, sending nothing for the overpayment, and answers a resend the same", async () => {
    const { cardId, saleId } = await closedOverpaid({ tip: "2.00" });
    const [card] = (await windowOf(saleId)).ways;
    const body = await pressBody(saleId, "extra", "11.50", card!.way);
    venue.card.scriptNextRefund({ made: "failed", answer: "made" });

    const given = await sendPress(saleId, body);

    ok(given);
    expect(given.json).toMatchObject({
      parts: [{ kind: "extra", amount: "11.50", state: "failed" }],
      refusal: { code: "give_back.refund_failed" },
    });
    expect(await refundsOn(cardId)).toEqual([{ applied: 0, tip: 200 }]);
    const again = await sendPress(saleId, body);
    ok(again);
    expect(again.json.parts).toEqual(given.json.parts);
    expect(await refundsOn(cardId)).toEqual([{ applied: 0, tip: 200 }]);
    expect((await windowOf(saleId)).ways[0]).toMatchObject({ extraLeft: "11.50" });
  });

  it("says only the tip came back when the card company made the tip's refund later, the overpayment never sent", async () => {
    const { cardId, saleId } = await closedOverpaid({ tip: "2.00" });
    const [card] = (await windowOf(saleId)).ways;
    const body = await pressBody(saleId, "extra", "11.50", card!.way);
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });

    const given = await sendPress(saleId, body);

    ok(given);
    expect(given.json.parts).toMatchObject([
      { kind: "extra", amount: "2.00", left: "9.50", state: "pending" },
    ]);
    expect(given.json.rest).toBeNull();
    // As the card company's later answer settles it.
    venue.db.run(
      sql`update refunds set state = 'completed', completed_at = created_at where state = 'pending'`,
    );
    const again = await sendPress(saleId, body);
    ok(again);
    expect(again.json.parts).toMatchObject([
      { kind: "extra", amount: "2.00", left: "9.50", state: "completed" },
    ]);
    expect(await refundsOn(cardId)).toEqual([{ applied: 0, tip: 200 }]);
    expect((await windowOf(saleId)).ways[0]).toMatchObject({ extraLeft: "9.50" });
  });
  it("says €2.00 came back and €9.50 failed when the card company makes the tip's refund and declines the overpayment's", async () => {
    const { cardId, saleId } = await closedOverpaid({ tip: "2.00" });
    const [card] = (await windowOf(saleId)).ways;
    const body = await pressBody(saleId, "extra", "11.50", card!.way);
    venue.card.scriptNextRefund({ made: "completed", answer: "made" });
    venue.card.scriptNextRefund({ made: "failed", answer: "made" });

    const given = await sendPress(saleId, body);

    ok(given);
    expect(given.json).toMatchObject({
      parts: [
        { kind: "extra", amount: "2.00", state: "completed" },
        { kind: "extra", amount: "9.50", state: "failed" },
      ],
      refusal: { code: "give_back.refund_failed" },
      rest: null,
    });
    expect(await refundsOn(cardId)).toEqual([
      { applied: 0, tip: 200 },
      { applied: 950, tip: 0 },
    ]);
    const again = await sendPress(saleId, body);
    ok(again);
    expect(again.json.parts).toEqual(given.json.parts);
    expect((await windowOf(saleId)).ways[0]).toMatchObject({ extraLeft: "9.50" });
  });

  it("says €2.00 came back and €9.50 waits when the card company leaves the overpayment's refund waiting", async () => {
    const { cardId, saleId } = await closedOverpaid({ tip: "2.00" });
    const [card] = (await windowOf(saleId)).ways;
    const body = await pressBody(saleId, "extra", "11.50", card!.way);
    venue.card.scriptNextRefund({ made: "completed", answer: "made" });
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });

    const given = await sendPress(saleId, body);

    ok(given);
    const rows = await inTx(venue, (tx) =>
      tx
        .select({ id: refunds.id, applied: refunds.appliedAmount })
        .from(refunds)
        .innerJoin(tenders, eq(tenders.id, refunds.tenderId))
        .where(eq(tenders.billPaymentId, cardId)),
    );
    const overpayment = rows.find((row) => row.applied === 950)!;
    expect(given.json).toMatchObject({
      parts: [
        { kind: "extra", amount: "2.00", state: "completed" },
        { kind: "extra", amount: "9.50", state: "pending", refundId: overpayment.id },
      ],
      refusal: null,
      rest: null,
    });
  });

  it("names both card refunds of an extra answered as one entry, so the goodwill left can still be sent", async () => {
    const { cardId, saleId } = await closedOverpaid({ tip: "2.00" });
    const [card] = (await windowOf(saleId)).ways;
    const body = await pressBody(saleId, "goodwill", "5.00", card!.way, { extra: "11.50" });
    const later = vi.spyOn(venue.backend, "refuseUntilRecordable");
    const made = venue.card.sendRefund.bind(venue.card);
    const cardSends = vi
      .spyOn(venue.card, "sendRefund")
      .mockImplementationOnce(made)
      .mockImplementationOnce(async (refund) => {
        const answer = await made(refund);
        later.mockRejectedValue(new AppError("clock.unconfirmed", {}));
        return answer;
      });
    onTestFinished(() => {
      later.mockRestore();
      cardSends.mockRestore();
    });
    expect((await sendPress(saleId, body)).json.refusal).toMatchObject({
      code: "clock.unconfirmed",
    });
    later.mockRestore();
    const stopped = (await sendPress(saleId, body)).json as unknown as GiveBackOutcome;
    expect(stopped).toMatchObject({
      parts: [
        { kind: "extra", amount: "11.50", state: "completed" },
        { kind: "correction", state: "not_started" },
      ],
      refusal: null,
    });

    const own = stopped.parts.flatMap((part) => [part.refundId ?? [], part.moreRefundIds ?? []]);
    const { purpose, amount, extra, way } = stopped.rest!;
    const rest = await pressBody(saleId, purpose as "goodwill", amount, way, { extra });
    ok(
      await sendPress(saleId, {
        ...rest,
        refundsSeen: [...(body.refundsSeen as string[]), ...own.flat()],
      }),
    );
    expect(await refundsOn(cardId)).toHaveLength(3);
  });

  it("refuses a resend under the same ids naming another amount, after the reader stopped at the tip", async () => {
    const { cardId, saleId } = await closedOverpaid({ tip: "2.00" });
    const [card] = (await windowOf(saleId)).ways;
    const body = await pressBody(saleId, "extra", "11.50", card!.way);
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    ok(await sendPress(saleId, body));
    const expected = body.expected as Record<string, unknown>[];

    const changed = await sendPress(saleId, {
      ...body,
      amount: "11.00",
      expected: expected.map((part) => ({ ...part, amount: "11.00" })),
    });

    expect({ status: changed.status, code: changed.json.code }).toEqual({
      status: 409,
      code: "submission.id_reused",
    });
    expect(await refundsOn(cardId)).toEqual([{ applied: 0, tip: 200 }]);
  });
});

describe("Give money back on a bill closed €9.50 overpaid in cash (€30.00 cash, €20.50 after its discount)", () => {
  it("offers the €9.50 paid on top on the cash, and gives it back from the drawer filing nothing", async () => {
    const { partyId, tabId, cardId: cashId, saleId } = await closedOverpaid({ method: "cash" });
    const view = await windowOf(saleId);
    expect(view.ways).toMatchObject([{ way: "cash", extraLeft: "9.50" }]);
    expect(view.choices.extra).toEqual({ available: true, reason: null });
    const corrections = (await correctionsOf(saleId)).length;
    const records = fiscalRecordCount(venue);

    const given = await press(saleId, "extra", "9.50", "cash");

    ok(given);
    expect(given.json.parts).toMatchObject([{ kind: "extra", amount: "9.50", state: "completed" }]);
    expect((await correctionsOf(saleId)).length).toBe(corrections);
    expect(fiscalRecordCount(venue)).toBe(records);
    expect(await refundsOn(cashId)).toEqual([{ applied: 950, tip: 0 }]);
    await expectNoLongerOverpaid(partyId, tabId);
  });

  it("refuses goodwill on the cash while the €9.50 is still to come back, writing nothing", async () => {
    const { cardId: cashId, saleId } = await closedOverpaid({ method: "cash" });
    const corrections = (await correctionsOf(saleId)).length;
    const records = fiscalRecordCount(venue);

    const refused = await preview(saleId, {
      purpose: "goodwill",
      amount: "9.50",
      extra: "0.00",
      way: "cash",
    });

    expect(refusalOf(refused)).toEqual(OVERPAID_FIRST);
    expect((await correctionsOf(saleId)).length).toBe(corrections);
    expect(fiscalRecordCount(venue)).toBe(records);
    expect(await refundsOn(cashId)).toEqual([]);
  });
});

/** A till cookie for a new person holding only payment.take. */
async function takesPaymentsOnly(): Promise<string> {
  const personId = await personHolding(venue.db, ["payment.take"], {
    pinHash: fixturePinHash("9753"),
  });
  const session = await inTx(venue, (tx) =>
    loginWithPin(tx, { deviceId: venue.deviceId, personId, pin: "9753" }),
  );
  const device = venue.cookie.split("; ").find((part) => part.startsWith(`${DEVICE_COOKIE}=`))!;
  return `${SESSION_COOKIE}=${session.token}; ${device}`;
}

describe("Paid on top given back from cash taken on an earlier trading day", () => {
  const written = () =>
    venue.db.all<{ refunds: number; drawerJobs: number }>(sql`
      select (select count(*) from refunds) as refunds,
             (select count(*) from print_jobs where kind = 'drawer') as drawerJobs`)[0]!;

  /** Previews and presses the €9.50 extra on the cash way through `app` as `cookie`. */
  async function extraOnCash(saleId: string, app: typeof venue.app, cookie: string) {
    const request = { purpose: "extra", amount: "9.50", extra: "0.00", way: "cash" };
    const path = `/api/transactions/${saleId}/give-back`;
    const shown = await send(app, cookie, "POST", `${path}/preview`, request);
    ok(shown);
    const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
    const pressed = await send(app, cookie, "POST", path, {
      ...request,
      reasonId: reason!.id,
      note: "Money given back",
      expected: shown.json.parts,
      refundsSeen: (await windowOf(saleId)).refundIds,
      submissionIds: {
        refund: randomUUID(),
        extra: randomUUID(),
        correction: randomUUID(),
        leg: randomUUID(),
      },
    });
    return { needs: shown.json.needs, pressed };
  }

  it("asks sale.refund of a person who only takes payments, and writes no refund and opens no drawer", async () => {
    const { saleId } = await closedOverpaid({ method: "cash" });
    const later = venue.appWith({ clock: clockAt(Date.now() + 3 * 86_400_000) });
    const before = written();

    const { needs, pressed } = await extraOnCash(saleId, later, await takesPaymentsOnly());

    expect(needs).toEqual(["sale.refund"]);
    expect({ status: pressed.status, json: pressed.json }).toEqual({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
    });
    expect(written()).toEqual(before);
  });

  it("gives it back the same trading day to a person who only takes payments", async () => {
    const { saleId } = await closedOverpaid({ method: "cash" });
    const before = written();

    const { needs, pressed } = await extraOnCash(saleId, venue.app, await takesPaymentsOnly());

    expect(needs).toEqual([]);
    ok(pressed);
    expect(written()).toEqual({ refunds: before.refunds + 1, drawerJobs: before.drawerJobs + 1 });
  });
});

it("offers goodwill beside €9.50 overpaid across two €5 payments only in combined Cash", async () => {
  const { tabId } = await seatedWith(venue, "Croquettes");
  await takeContribution(venue, tabId, "5.00", { method: "cash" });
  await takeContribution(venue, tabId, "5.00", { method: "card" });
  await inTx(venue, (tx) => serveLine(tx, venue.cfg, tabId, 1));
  ok(await reopenInPlace(venue, tabId));
  ok(await settled.discountDish(tabId, "Croquettes", "9.50"));
  await settled.closeReopenedByPrint(tabId);
  const saleId = await receiptOf(tabId);
  const view = await windowOf(saleId);
  expect(view.extraPaid).toBe("9.50");
  expect(view.refundDestinations.extra).toMatchObject([
    { way: "cash", maximum: "9.50", available: true },
    { way: view.ways[1]!.way, maximum: "5.00", available: true },
  ]);
  expect(view.refundDestinations.goodwill).toMatchObject([
    { way: "cash", maximum: "0.50", available: true },
    { way: view.ways[1]!.way, available: false, reason: { code: "give_back.overpaid_first" } },
  ]);
  ok(
    await sendPress(
      saleId,
      await pressBody(saleId, "goodwill", "0.50", "cash", {
        extra: "9.50",
        cashInstead: true,
      }),
    ),
  );
  expect((await windowOf(saleId)).extraPaid).toBe("0.00");
});

describe("Goodwill on a bill closed €9.50 overpaid, paid €25.00 in cash and €5.00 by card", () => {
  it("offers the €9.50 paid on top once though each way can give back some of it, and none on the card once the cash gave it back", async () => {
    const { saleId } = await closedOverpaid({ method: "cash", second: { amount: "5.00" } });
    const view = await windowOf(saleId);
    expect(view.extraPaid).toBe("9.50");
    expect(view.ways.map((way) => way.extraLeft)).toEqual(["9.50", "5.00"]);

    ok(await press(saleId, "extra", "9.50", "cash"));

    const after = await windowOf(saleId);
    expect(after.extraPaid).toBe("0.00");
    expect(after.ways.map((way) => way.extraLeft)).toEqual(["0.00", "0.00"]);
  });

  it("is refused on the card, which can give back only €5.00 of the overpayment, and files on the cash once the same press gives the €9.50 back on top", async () => {
    const { partyId, tabId, saleId } = await closedOverpaid({
      method: "cash",
      second: { amount: "5.00" },
    });
    const view = await windowOf(saleId);
    expect(view.choices.goodwill).toEqual({ available: true, reason: null });
    const card = view.ways.find((way) => way.way !== "cash")!;
    expect(card).toMatchObject({ extraLeft: "5.00" });

    const refused = await preview(saleId, {
      purpose: "goodwill",
      amount: "2.00",
      extra: "5.00",
      way: card.way,
    });

    expect(refusalOf(refused)).toEqual(OVERPAID_FIRST);
    const corrections = (await correctionsOf(saleId)).length;
    const given = await sendPress(
      saleId,
      await pressBody(saleId, "goodwill", "2.00", "cash", { extra: "9.50" }),
    );
    ok(given);
    expect(given.json.parts).toMatchObject([
      { kind: "extra", amount: "9.50" },
      { kind: "correction", amount: "2.00" },
    ]);
    expect((await correctionsOf(saleId)).length).toBe(corrections + 1);
    await expectNoLongerOverpaid(partyId, tabId);
  });
});

it("blocks both dish payouts while overpaid and never offers zero goodwill", async () => {
  const { tabId, saleId } = await closedOverpaid({
    method: "cash",
    second: { amount: "9.50" },
    served: [1],
  });
  const before = await windowOf(saleId);
  await cancelCroquettes(tabId);
  const view = await windowOf(saleId);
  const blocked = {
    available: false,
    maximum: "0.00",
    reason: { code: OVERPAID_FIRST.code, params: OVERPAID_FIRST.params },
  };
  expect(view.refundDestinations.dishes).toMatchObject([blocked, blocked]);
  expect(
    before.refundDestinations.goodwill.filter((row) => row.available).map((row) => row.maximum),
  ).toEqual(["20.50"]);
  const lineIds = [view.lines.find((line) => line.gross === "10.00")!.id];
  expect(
    refusalOf(
      await preview(saleId, {
        purpose: "dishes",
        amount: "10.00",
        extra: "0.00",
        way: "cash",
        cashInstead: true,
        lineIds,
      }),
    ),
  ).toEqual(OVERPAID_FIRST);
});

describe("Dishes on a bill closed €9.50 overpaid", () => {
  it("returns both the €9.50 overpayment and €10 cancelled dish once", async () => {
    const { partyId, tabId, cardId, saleId } = await closedOverpaid({
      method: "cash",
      served: [1],
    });
    const dish = (await windowOf(saleId)).lines.find((line) => line.gross === "10.00")!;
    expect(dish.left).toBe("10.00");
    ok(
      await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, 2, undefined, {
        reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)),
      }),
    );
    expect(await billRow(partyId, tabId)).toMatchObject({ status: "open", overpaid: "19.50" });
    ok(await refundAsManager(venue, tabId, cardId, "19.50", { overpaid: true }));
    ok(await pressClose(venue, venue.cookie, tabId));
    expect(await refundsOn(cardId)).toEqual([{ applied: 1950, tip: 0 }]);
    await expectNoLongerOverpaid(partyId, tabId);
    expect((await windowOf(saleId)).lines.find((line) => line.id === dish.id)).toMatchObject({
      left: "0.00",
      available: false,
    });
    const refused = await preview(saleId, {
      purpose: "dishes",
      lineIds: [dish.id],
      amount: "10.00",
      extra: "0.00",
      way: "cash",
    });
    expect(refused).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "lineIds" } },
    });
  });

  it("is refused while the overpayment is still to come back, saying so, and files nothing", async () => {
    const { saleId } = await closedOverpaid();
    const view = await windowOf(saleId);
    const reason = { code: OVERPAID_FIRST.code, params: OVERPAID_FIRST.params };
    expect(view.choices.dishes).toEqual({ available: false, reason });
    expect(view.choices.extra.available).toBe(true);
    const [dish] = view.lines;
    const corrections = (await correctionsOf(saleId)).length;
    const records = fiscalRecordCount(venue);

    const refused = await preview(saleId, {
      purpose: "dishes",
      lineIds: [dish!.id],
      amount: "5.00",
      extra: "0.00",
      way: view.ways[0]!.way,
    });

    expect(refusalOf(refused)).toEqual(OVERPAID_FIRST);
    expect((await correctionsOf(saleId)).length).toBe(corrections);
    expect(fiscalRecordCount(venue)).toBe(records);
  });

  it("blocks the served dish too after a cancellation", async () => {
    const { tabId, saleId } = await closedOverpaid({ served: [1] });
    await cancelCroquettes(tabId);
    const view = await windowOf(saleId);
    expect(view.choices.dishes).toEqual({
      available: false,
      reason: { code: OVERPAID_FIRST.code, params: OVERPAID_FIRST.params },
    });
    const octopus = view.lines.find((line) => line.gross === "20.00")!;
    expect(view.lines.find((line) => line.gross === "10.00")).toMatchObject({
      left: "10.00",
    });
    const corrections = (await correctionsOf(saleId)).length;
    const records = fiscalRecordCount(venue);

    const refused = await preview(saleId, {
      purpose: "dishes",
      lineIds: [octopus.id],
      amount: "5.00",
      extra: "0.00",
      way: view.ways[0]!.way,
    });

    expect(refusalOf(refused)).toEqual(OVERPAID_FIRST);
    expect((await correctionsOf(saleId)).length).toBe(corrections);
    expect(fiscalRecordCount(venue)).toBe(records);
  });
});

describe("A cancelled dish's money and the €9.50 paid on top, on a bill paid €5.00 then €25.00 in cash", () => {
  async function cancelledOnTwoCash() {
    const bill = await closedOverpaid({
      method: "cash",
      second: { amount: "25.00", method: "cash" },
      served: [1],
    });
    await cancelCroquettes(bill.tabId);
    const view = await windowOf(bill.saleId);
    return { ...bill, croquettes: view.lines.find((line) => line.gross === "10.00")!.id };
  }

  it("returns €19.50 across both cash payments once and corrects only when settled", async () => {
    const {
      partyId,
      tabId,
      cardId: fiveId,
      secondId,
      saleId,
    } = await closedOverpaid({
      method: "cash",
      second: { amount: "25.00", method: "cash" },
      served: [1],
    });
    const corrections = (await correctionsOf(saleId)).length;
    const records = fiscalRecordCount(venue);
    ok(
      await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, 2, undefined, {
        reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)),
      }),
    );
    expect(await billRow(partyId, tabId)).toMatchObject({ status: "open", overpaid: "19.50" });
    ok(await refundAsManager(venue, tabId, fiveId, "5.00", { overpaid: true }));
    ok(await refundAsManager(venue, tabId, secondId!, "4.50", { overpaid: true }));
    expect(await billRow(partyId, tabId)).toMatchObject({ status: "open", overpaid: "10.00" });
    expect(await correctionsOf(saleId)).toHaveLength(corrections);
    expect(fiscalRecordCount(venue)).toBe(records);

    const submissionId = randomUUID();
    const finish = () =>
      refundAsManager(venue, tabId, secondId!, "10.00", { overpaid: true, submissionId });
    ok(await finish());
    ok(await finish());
    ok(await pressClose(venue, venue.cookie, tabId));
    expect(await refundsOn(fiveId)).toEqual([{ applied: 500, tip: 0 }]);
    expect((await refundsOn(secondId!)).sort((a, b) => a.applied - b.applied)).toEqual([
      { applied: 450, tip: 0 },
      { applied: 1000, tip: 0 },
    ]);
    const corrected = await venue.db
      .select({ leaves: sales.restatedTotal })
      .from(sales)
      .where(eq(sales.correctsSaleId, saleId))
      .orderBy(sales.restatedTotal);
    expect(corrected).toEqual([{ leaves: 1050 }, { leaves: 2050 }]);
    expect(fiscalRecordCount(venue)).toBe(records + 1);
    await expectNoLongerOverpaid(partyId, tabId);
  });

  it.each([
    ["10.00", false],
    ["2.00", false],
    ["10.00", true],
  ])(
    "refuses €%s of the dish with all €9.50 on top at the preview, as that money is given back once (records need checking: %s)",
    async (amount, unchecked) => {
      const { saleId, croquettes } = await cancelledOnTwoCash();
      if (unchecked) recordsNeedChecking();

      const refused = await preview(saleId, {
        purpose: "dishes",
        lineIds: [croquettes],
        amount,
        extra: "9.50",
        way: "cash",
      });

      expect(refusalOf(refused)).toEqual(OVERPAID_FIRST);
    },
  );

  it("offers goodwill with the €9.50 overpayment and separately corrects all €2 of goodwill without reopening the balance", async () => {
    const { partyId, tabId, saleId } = await cancelledOnTwoCash();
    expect((await windowOf(saleId)).choices.goodwill).toEqual({
      available: true,
      reason: null,
    });
    const goodwill = { purpose: "goodwill", amount: "2.00", way: "cash" };
    const corrections = (await correctionsOf(saleId)).length;
    const records = fiscalRecordCount(venue);

    const together = await preview(saleId, { ...goodwill, extra: "9.50" });
    ok(together);
    expect(together.json.parts).toMatchObject([
      { kind: "extra", amount: "9.50" },
      { kind: "correction", amount: "2.00" },
    ]);
    expect(refusalOf(await preview(saleId, { ...goodwill, extra: "0.00" }))).toEqual(
      OVERPAID_FIRST,
    );
    ok(await press(saleId, "extra", "9.50", "cash"));
    await expectNoLongerOverpaid(partyId, tabId);
    expect((await correctionsOf(saleId)).length).toBe(corrections);
    expect(fiscalRecordCount(venue)).toBe(records);
    expect((await windowOf(saleId)).choices.goodwill).toEqual({ available: true, reason: null });

    const given = await press(saleId, "goodwill", "2.00", "cash");

    ok(given);
    expect(given.json.parts).toMatchObject([
      { kind: "correction", amount: "2.00", state: "completed" },
    ]);
    const applied = (await settled.tenderRefundsOf(tabId)).map((row) => row.applied_amount);
    expect(applied.sort((a, b) => a - b)).toEqual([200, 450, 500]);
    expect((await correctionsOf(saleId)).length).toBe(corrections + 1);
    expect((await windowOf(saleId)).lines.find((line) => line.gross === "10.00")).toMatchObject({
      left: "9.33",
      credited: "0.67",
    });
    expect(await billRow(partyId, tabId)).toMatchObject({ status: "settled", outstanding: "0.00" });
    expect(await finishAnswer(partyId)).toEqual({
      status: 409,
      json: { code: "party.not_open", params: { partyId } },
    });
  });
});

describe("Give money back on a settled bill not overpaid", () => {
  it("offers nothing paid on top, and goodwill files a correction as before", async () => {
    const { tabId } = await settled.settledCardBill();
    const saleId = await receiptOf(tabId);
    const view = await windowOf(saleId);
    expect(view.ways[0]).toMatchObject({ extraLeft: "0.00" });
    expect(view.choices.extra.available).toBe(false);

    const given = await press(saleId, "goodwill", "5.00", view.ways[0]!.way);

    ok(given);
    expect(given.json.parts).toMatchObject([{ kind: "correction", amount: "5.00" }]);
    expect(await correctionsOf(saleId)).toHaveLength(1);
  });
});

describe("Give money back on a bill closed €5.00 overpaid by cash that also holds a €9.50 tip staff kept", () => {
  /** €20.00 then €10.00 in cash, €9.50 off kept as a tip (on the later payment), then €5.00 more off
   * the bill, closed by Print. */
  async function keptThenOverpaid() {
    const { partyId, tabId } = await seatedWith(venue, "Octopus", "Croquettes");
    const firstId = await takeContribution(venue, tabId, "20.00", { method: "cash" });
    const secondId = await takeContribution(venue, tabId, "10.00", { method: "cash" });
    for (const lineNo of [1, 2]) await inTx(venue, (tx) => serveLine(tx, venue.cfg, tabId, lineNo));
    await settled.reopenedWithDiscount(tabId);
    ok(await keepAsTip(tabId, "9.50"));
    ok(await pressClose(venue, venue.cookie, tabId));
    ok(await reopenInPlace(venue, tabId));
    ok(await settled.discountDish(tabId, "Croquettes", "5.00"));
    await settled.closeReopenedByPrint(tabId);
    await settled.expectHeldOverpaid(tabId, "5.00");
    return { partyId, tabId, firstId, secondId, saleId: await receiptOf(tabId) };
  }

  it("requires Give cash refunds for combined Cash taken only from the kept tip", async () => {
    const { saleId, secondId } = await keptThenOverpaid();
    const body = await pressBody(saleId, "extra", "3.00", "cash", { cashInstead: true });
    const cookie = await takesPaymentsOnly();
    const refused = await send(venue.app, cookie, "POST", `/api/transactions/${saleId}/give-back`, {
      ...body,
      override: undefined,
    });
    expect(refused.json).toMatchObject({
      code: "authorization.not_permitted",
      params: { permission: "sale.refund" },
    });
    expect(await refundsOn(secondId)).toEqual([]);
    ok(await sendPress(saleId, body));
    expect(await refundsOn(secondId)).toEqual([{ applied: 0, tip: 300 }]);
  });

  it("takes a €9.50 extra from the tip alone, though an earlier payment holds meal money", async () => {
    const { firstId, secondId, saleId } = await keptThenOverpaid();
    const [cash] = (await windowOf(saleId)).ways;
    expect(cash).toMatchObject({ way: "cash", extraLeft: "14.50" });

    ok(await press(saleId, "extra", "9.50", "cash"));

    expect(await refundsOn(firstId)).toEqual([]);
    expect(await refundsOn(secondId)).toEqual([{ applied: 0, tip: 950 }]);
  });

  it("gives all €14.50 back, the tip then the overpayment, and answers a repeat without paying twice", async () => {
    const { partyId, tabId, firstId, secondId, saleId } = await keptThenOverpaid();
    const body = await pressBody(saleId, "extra", "14.50", "cash");

    const given = await sendPress(saleId, body);
    ok(given);
    const again = await sendPress(saleId, body);
    const ids = body.submissionIds as Record<string, string>;
    const changed = await sendPress(saleId, {
      ...body,
      amount: "9.50",
      expected: [{ kind: "extra", amount: "9.50", way: "cash" }],
      submissionIds: ids,
    });

    ok(again);
    expect(again.json.parts).toEqual(given.json.parts);
    expect(refusalOf(changed)).toMatchObject({ status: 409, code: "submission.id_reused" });
    expect(await refundsOn(secondId)).toEqual([{ applied: 0, tip: 950 }]);
    expect(await refundsOn(firstId)).toEqual([{ applied: 500, tip: 0 }]);
    await expectNoLongerOverpaid(partyId, tabId);
  });
});

it("keeps the €9.50 after closing again without settling or issuing again", async () => {
  const { partyId, tabId, cardId } = await closedOverpaid({ tip: "2.00" });
  const settlement = () =>
    venue.db
      .select({ at: workingOrders.settledAt })
      .from(workingOrders)
      .where(eq(workingOrders.id, tabId))
      .get();
  const before = settlement();
  const receipt = await settled.tenderOf(cardId);
  const records = fiscalRecordCount(venue);

  const kept = await keepAsTip(tabId, "9.50");
  ok(kept);
  expect(kept.json).toMatchObject({
    received: "20.50",
    overpaid: "0.00",
    outstanding: "0.00",
    tips: "11.50",
  });
  expect(settlement()).toEqual(before);
  expect(await settled.tenderOf(cardId)).toEqual(receipt);
  expect(fiscalRecordCount(venue)).toBe(records);
  await expectNoLongerOverpaid(partyId, tabId);
});

async function discountedAfterClose(
  method: "card" | "cash",
  amounts: string[],
  print: boolean,
  returnHeld = false,
) {
  const { partyId, tabId } = await seatedWith(venue, "Croquettes", "Croquettes");
  const ids: string[] = [];
  for (const amount of amounts) ids.push(await takeContribution(venue, tabId, amount, { method }));
  const [dish] = await dishesOf(venue, tabId);
  ok(
    await send(venue.app, venue.cookie, "POST", `/api/working-orders/${tabId}/item-payments`, {
      submissionId: randomUUID(),
      picks: [{ lineId: dish!.id, quantity: "1" }],
      partyId,
      expectedPartyRevision: await partyRevisionOf(venue, tabId),
      expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, tabId))],
      method: "cash",
      tendered: "10.00",
      applied: "10.00",
      tip: "0.00",
    }),
  );
  const { outcome } = await closeBillOnNextDay(venue, tabId);
  expect(outcome.kind).toBe("issued");
  const paymentId = ids[0]!;
  if (returnHeld) ok(await refundAsManager(venue, tabId, paymentId, "9.00", { overpaid: true }));
  ok(await reopenInPlace(venue, tabId, { approver: { personId: venue.adminId, pin: "1234" } }));
  ok(await settled.discountDish(tabId, "Croquettes", "2.00"));
  if (print) await settled.closeReopenedByPrint(tabId);
  return { tabId, paymentId };
}

for (const method of ["cash", "card"] as const) {
  for (const print of [false, true]) {
    it.each([["15.00"], ["12.00", "3.00"]])(
      `offers and keeps the same €7 as Refund on ${method} (printed ${print}) %s`,
      async (...amounts) => {
        for (const action of ["keep", "refund"]) {
          const { tabId, paymentId } = await discountedAfterClose(method, amounts, print);
          const read = () =>
            send(venue.app, venue.cookie, "GET", `/api/working-orders/${tabId}/payments`);
          expect((await read()).json).toMatchObject({
            overpaid: "7.00",
            refundDestinations: {
              overpaid: expect.arrayContaining([
                expect.objectContaining({ method, paymentId, maximum: "7.00" }),
              ]),
            },
          });
          if (action === "keep") ok(await keepAsTip(tabId, "7.00"));
          else ok(await refundAsManager(venue, tabId, paymentId, "7.00", { overpaid: true }));
          if (!print) ok(await pressClose(venue, venue.cookie, tabId));
          expect((await read()).json).toMatchObject({
            status: "settled",
            outstanding: "0.00",
            overpaid: "0.00",
            tips: action === "keep" ? "7.00" : "0.00",
          });
        }
      },
    );
  }
}

it("keeps only the €2 discount after returning all €9 held and closing again", async () => {
  const { tabId } = await discountedAfterClose("cash", ["19.00"], true, true);
  const kept = await keepAsTip(tabId, "2.00");
  ok(kept);
  expect(kept.json).toMatchObject({ received: "8.00", overpaid: "0.00", tips: "2.00" });
});

it("keeps the €7 once across two tills and a retry, then shares the tip between receipt and bill refunds", async () => {
  const { tabId, paymentId } = await discountedAfterClose("cash", ["12.00", "3.00"], true);
  expect((await keepAsTip(tabId, "7.01")).json.code).toBe("bill.overpaid_changed");
  const calls = [venue.cookie, venue.cookie2].map((cookie) => {
    const id = randomUUID();
    return () => keepAsTip(tabId, "7.00", id, cookie);
  });
  const results = await Promise.all(calls.map((call) => call()));
  expect(results.map((a) => a.status).sort()).toEqual([200, 409]);
  expect((await calls[results.findIndex((a) => a.status === 200)]!()).json.code).toBe(
    "working_order.not_open",
  );
  expect(
    venue.db.all(
      sql`select amount, kept_by from bill_kept_tips where bill_payment_id = ${paymentId}`,
    ),
  ).toEqual([{ amount: 700, kept_by: venue.operatorId }]);
  expect(
    (await refundAsManager(venue, tabId, paymentId, "0.01", { overpaid: true })).json.code,
  ).toBe("bill.overpaid_changed");
  const saleId = await receiptOf(tabId);
  expect((await windowOf(saleId)).extraPaid).toBe("2.00");
  ok(await press(saleId, "extra", "2.00", "cash"));
  const refund = (tipAmount: string) =>
    send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${tabId}/payments/${paymentId}/refunds`,
      {
        submissionId: randomUUID(),
        appliedAmount: "0.00",
        tipAmount,
        keptTip: true,
        reason: "Extra",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );
  expect((await refund("5.01")).json.code).toBe("bill.refund_exceeds_payment");
  ok(await refund("5.00"));
  expect((await refund("0.01")).json.code).toBe("bill.refund_exceeds_payment");
});

it.each(["failed", "completed"] as const)(
  "waits for a pending card refund before Keep (%s)",
  async (made) => {
    const { tabId, cardId } = await closedOverpaid();
    venue.card.scriptNextRefund({ made, answer: { kind: "uncertain", reason: "network" } });
    const submissionId = randomUUID();
    const refund = () =>
      refundAsManager(venue, tabId, cardId, "2.00", { overpaid: true, submissionId });
    expect((await refund()).json).toMatchObject({ refund: { state: "pending" } });
    expect((await keepAsTip(tabId, "9.50")).json.code).toBe("bill.refund_in_progress");
    expect((await refund()).json).toMatchObject({ refund: { state: made } });
    const amount = made === "failed" ? "9.50" : "7.50";
    const kept = await keepAsTip(tabId, amount);
    ok(kept);
    expect(kept.json).toMatchObject({ tips: amount, overpaid: "0.00", outstanding: "0.00" });
  },
);

it.each([true, false])(
  "waits for clock confirmation before dating a tip (closed again %s)",
  async (printed) => {
    const { tabId } = await discountedAfterClose("cash", ["15.00"], printed);
    let waiting = true;
    const holds = () => waiting;
    const app = venue.appWith({
      backend: gateSeatOnStartClock(venue.backend, holds),
      clockUnconfirmed: holds,
    });
    const body = { submissionId: randomUUID(), overpaid: "7.00" };
    const keep = () =>
      send(app, venue.cookie, "POST", `/api/working-orders/${tabId}/overpaid/keep-as-tip`, body);
    expect(await keep()).toMatchObject({ status: 409, json: { code: "clock.unconfirmed" } });
    expect(
      (await send(venue.app, venue.cookie, "GET", `/api/working-orders/${tabId}/payments`)).json,
    ).toMatchObject({ overpaid: "7.00", tips: "0.00" });
    waiting = false;
    expect(await keep()).toMatchObject({ status: 200, json: { tips: "7.00", overpaid: "0.00" } });
  },
);

it("keeps the €4 held on the second card and the €2 discount on the first while reopened", async () => {
  const { tabId } = await discountedAfterClose("card", ["9.00", "5.00"], false);
  const kept = await keepAsTip(tabId, "6.00");
  ok(kept);
  expect(kept.json.payments).toMatchObject([{ tip: "2.00" }, { tip: "4.00" }]);
  expect(kept.json.payments).not.toContainEqual(
    expect.objectContaining({ held: expect.anything() }),
  );
});

it("refuses a Dashboard refund before the bill has ever closed", async () => {
  const { tabId } = await seatedWith(venue, "Croquettes");
  const paymentId = await takeContribution(venue, tabId, "5.00", { method: "card" });
  const answer = await send(
    venue.orders,
    venue.adminDashboard,
    "POST",
    `/management-api/orders/${tabId}/payments/${paymentId}/refunds`,
    {
      submissionId: randomUUID(),
      overpaid: true,
      appliedAmount: "1.00",
      tipAmount: "0.00",
      reason: "Extra",
    },
  );
  expect(answer).toMatchObject({ status: 409, json: { code: "working_order.not_settled" } });
  const check = await send(
    venue.orders,
    venue.adminDashboard,
    "POST",
    `/management-api/orders/${tabId}/refunds/${randomUUID()}/resolve`,
    {},
  );
  expect(check).toMatchObject({ status: 409, json: { code: "working_order.not_settled" } });
});

it.each(["Dashboard", "till"])(
  "refuses a new %s refund on an unanswered copied bill",
  async (source) => {
    const { tabId, cardId } = await closedOverpaid();
    ok(await reopenInPlace(venue, tabId));
    await inTx(venue, (tx) =>
      tx.update(workingOrders).set({ beforeRestore: true }).where(eq(workingOrders.id, tabId)),
    );
    if (source === "Dashboard")
      expect(
        (
          await send(
            venue.orders,
            venue.adminDashboard,
            "GET",
            `/management-api/orders/${tabId}/money`,
          )
        ).json,
      ).toMatchObject({ unansweredCopy: true });
    const answer =
      source === "till"
        ? await refundAsManager(venue, tabId, cardId, "9.50", { overpaid: true })
        : await send(
            venue.orders,
            venue.adminDashboard,
            "POST",
            `/management-api/orders/${tabId}/payments/${cardId}/refunds`,
            {
              submissionId: randomUUID(),
              overpaid: true,
              appliedAmount: "9.50",
              tipAmount: "0.00",
              reason: "Extra",
            },
          );
    expect(answer).toMatchObject({ status: 409, json: { code: "copied_bill.unanswered" } });
    expect(await refundsOn(cardId)).toEqual([]);
  },
);

it("checks an uncertain Dashboard card refund on a reopened bill without balanceSeen", async () => {
  const { tabId, cardId } = await closedOverpaid();
  ok(await reopenInPlace(venue, tabId));
  const base = `/management-api/orders/${tabId}`;
  const post = (route: string, body: object) =>
    send(venue.orders, venue.adminDashboard, "POST", base + route, body);
  const route = `/payments/${cardId}/refunds`;
  const body = {
    submissionId: randomUUID(),
    overpaid: true,
    appliedAmount: "9.50",
    tipAmount: "0.00",
    reason: "Extra",
  };
  expect(
    (await post("/overpaid/keep-as-tip", { submissionId: randomUUID(), overpaid: "9.50" })).json
      .code,
  ).toBe("working_order.not_settled");
  expect(
    (
      await post(route, {
        ...body,
        overpaid: undefined,
        keptTip: true,
        appliedAmount: "0.00",
        tipAmount: "1.00",
      })
    ).json.code,
  ).toBe("working_order.not_settled");
  expect((await post(route, { ...body, appliedAmount: "9.51" })).json.code).toBe(
    "bill.overpaid_changed",
  );
  venue.card.scriptNextRefund({
    made: "completed",
    answer: { kind: "uncertain", reason: "timeout" },
  });
  const result = await post(route, body);
  ok(result);
  expect(result.json.refund).toMatchObject({ state: "pending" });
  const { id } = result.json.refund as { id: string };
  const resolve = `/refunds/${id}/resolve`;
  const viewer = await sessionHolding(venue.db, ["report.view"]);
  expect((await send(venue.orders, viewer.cookie, "POST", base + resolve, {})).json.code).toBe(
    "authorization.not_permitted",
  );
  const other = await closedOverpaid();
  expect(
    (
      await send(
        venue.orders,
        venue.adminDashboard,
        "POST",
        `/management-api/orders/${other.tabId}${resolve}`,
        {},
      )
    ).json.code,
  ).toBe("bill.refund_not_found");
  await inTx(venue, (tx) =>
    tx.update(workingOrders).set({ beforeRestore: true }).where(eq(workingOrders.id, tabId)),
  );
  expect((await post(resolve, {})).json.outcome).toBe("completed");
  expect((await post(route, body)).json.refund).toMatchObject({ id, state: "completed" });
  expect(await refundsOn(cardId)).toEqual([{ applied: 950, tip: 0 }]);
  expect(
    (await send(venue.orders, venue.adminDashboard, "GET", base + "/money")).json,
  ).toMatchObject({ status: "open", overpaid: "0.00" });
  await inTx(venue, (tx) =>
    tx.update(workingOrders).set({ beforeRestore: false }).where(eq(workingOrders.id, tabId)),
  );
  ok(await pressClose(venue, venue.cookie, tabId));
});

it("checks a dashboard refund on a bill closed again without issuing twice", async () => {
  const { tabId, cardId } = await closedOverpaid();
  const records = fiscalRecordCount(venue);
  const base = `/management-api/orders/${tabId}`;
  venue.card.scriptNextRefund({
    made: "completed",
    answer: { kind: "uncertain", reason: "timeout" },
  });
  const submissionId = randomUUID();
  const submit = (submissionIdToSend = submissionId) =>
    send(venue.orders, venue.adminDashboard, "POST", `${base}/payments/${cardId}/refunds`, {
      submissionId: submissionIdToSend,
      overpaid: true,
      appliedAmount: "9.50",
      tipAmount: "0.00",
      reason: "The customer overpaid",
    });
  const result = await submit();
  expect(result).toMatchObject({ status: 200, json: { refund: { state: "pending" } } });
  const { id } = result.json.refund as { id: string };
  expect(await reopenInPlace(venue, tabId)).toMatchObject({
    status: 409,
    json: { code: "bill.refund_in_progress" },
  });
  expect(
    await send(venue.orders, venue.adminDashboard, "POST", `${base}/refunds/${id}/resolve`, {}),
  ).toMatchObject({
    status: 200,
    json: { outcome: "completed" },
  });
  ok(await reopenInPlace(venue, tabId));
  expect(await submit()).toMatchObject({
    status: 200,
    json: { refund: { id, state: "completed" } },
  });
  expect(await submit(randomUUID())).toMatchObject({
    status: 409,
    json: { code: "bill.overpaid_changed" },
  });
  expect(await refundsOn(cardId)).toEqual([{ applied: 950, tip: 0 }]);
  expect(fiscalRecordCount(venue)).toBe(records);
});

it("does not let a dashboard cashier check a till receipt refund through Orders", async () => {
  const { tabId, cardId, saleId } = await closedOverpaid();
  const [card] = (await windowOf(saleId)).ways;
  venue.card.scriptNextRefund({
    made: "completed",
    answer: { kind: "uncertain", reason: "network" },
  });
  ok(await press(saleId, "extra", "9.50", card!.way));
  const [row] = await venue.db
    .select({ id: refunds.id })
    .from(refunds)
    .innerJoin(tenders, eq(tenders.id, refunds.tenderId))
    .where(eq(tenders.billPaymentId, cardId));
  const cashier = await sessionHolding(venue.db, ["report.view", "payment.take"]);
  expect(
    await send(
      venue.orders,
      cashier.cookie,
      "POST",
      `/management-api/orders/${tabId}/refunds/${row!.id}/resolve`,
      {},
    ),
  ).toMatchObject({
    status: 404,
    json: { code: "bill.refund_not_found" },
  });
});

describe("combined Cash when SumUp already returned one of the receipt's two cards", () => {
  /** Gives `amount` back on `way` while the provider lists that payment's `captured` as returned. */
  async function seenReturned(
    saleId: string,
    purpose: "extra" | "goodwill",
    amount: string,
    way: string,
    captured: string,
  ) {
    const reads: Partial<PaymentProvider> = Object.assign(venue.card, {
      existingRefundRefs: async () => ["outside"],
      lookupCompletedRefunds: async (processorRef: string) => ({
        kind: "known" as const,
        processorRef,
        captured: decimal(captured),
        refunds: [{ providerRefundRef: "outside", amount: decimal(captured) }],
      }),
    });
    const answer = await press(saleId, purpose, amount, way);
    delete reads.existingRefundRefs;
    delete reads.lookupCompletedRefunds;
    ok(answer);
    expect(answer.json.parts).toMatchObject([{ state: "failed" }]);
  }
  const drawerJobs = () =>
    venue.db.get<{ n: number }>(sql`select count(*) as n from print_jobs where kind = 'drawer'`)!.n;
  /** Opens a refund of `gross`, paying nothing yet; `payCash` then pays it from combined Cash. */
  async function openRefund(saleId: string, gross = "10.00") {
    const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
    return openedCorrection(
      venue,
      saleId,
      {
        submissionId: randomUUID(),
        gross,
        reasonId: reason!.id,
        note: "Cold",
        expectedSplit: await previewedSplit(venue, saleId, { gross }),
        override: { personId: venue.adminId, pin: "1234" },
      },
      venue.cookie,
    );
  }
  const payCash = (correctionId: string, body: object) =>
    send(venue.app, venue.cookie, "POST", `/api/invoice-corrections/${correctionId}/cash`, body);
  const cashBody = (amount: string) => ({
    submissionId: randomUUID(),
    amount,
    cashInstead: true,
    override: { personId: venue.adminId, pin: "1234" },
  });
  const cashOffered = async (saleId: string, purpose: "extra" | "goodwill") =>
    (await windowOf(saleId)).refundDestinations[purpose].find((row) => row.way === "cash");

  async function twoCards() {
    const { tabId } = await seatedWith(venue, "Octopus", "Croquettes");
    const a = await takeContribution(venue, tabId, "15.00", { method: "card" });
    const b = await takeContribution(venue, tabId, "15.00", { method: "card" });
    const saleId = await receiptOf(tabId);
    const [first, second] = (await windowOf(saleId)).ways;
    expect(await cashOffered(saleId, "goodwill")).toMatchObject({ maximum: "30.00" });
    await seenReturned(saleId, "goodwill", "10.00", first!.way, "15.00");
    return { a, b, saleId, second: second!.way };
  }

  it("pays an open refund from the other card, once", async () => {
    const { a, b, saleId } = await twoCards();
    const correctionId = await openRefund(saleId);
    const jobs = drawerJobs();
    const body = cashBody("10.00");
    const paid = await payCash(correctionId, body);
    ok(paid);
    expect(paid.json).toMatchObject({ correction: { state: "filed", moneyBack: "10.00" } });
    expect(paid.json.correction).not.toHaveProperty("returned");
    expect(await payCash(correctionId, body)).toMatchObject({
      status: 200,
      json: { replayed: true },
    });
    expect(await refundsOn(b)).toEqual([{ applied: 1000, tip: 0 }]);
    expect(await refundsOn(a)).toHaveLength(1);
    expect(drawerJobs()).toBe(jobs + 1);
  });

  it.each([
    ["10.00", "15.00"],
    ["15.00", "15.00"],
    ["20.00", undefined],
  ])("says of an open refund of %s that SumUp returned %s", async (gross, returned) => {
    const { saleId } = await twoCards();
    const read = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/invoice-corrections/${await openRefund(saleId, gross)}`,
    );
    expect(read).toMatchObject({ status: 200, json: { state: "open", left: gross } });
    expect(read.json.returned).toBe(returned);
  });

  it("offers and pays only the other card's money in a new refund", async () => {
    const { a, b, saleId } = await twoCards();
    expect(await cashOffered(saleId, "goodwill")).toMatchObject({
      maximum: "15.00",
      available: true,
    });
    const jobs = drawerJobs();
    ok(
      await sendPress(
        saleId,
        await pressBody(saleId, "goodwill", "10.00", "cash", { cashInstead: true }),
      ),
    );
    expect(await refundsOn(b)).toEqual([{ applied: 1000, tip: 0 }]);
    expect(await refundsOn(a)).toHaveLength(1);
    expect(drawerJobs()).toBe(jobs + 1);
  });

  it("refuses cash with the drawer shut once both cards were returned", async () => {
    const { saleId, second } = await twoCards();
    await seenReturned(saleId, "goodwill", "10.00", second, "15.00");
    const jobs = drawerJobs();
    const corrections = (await correctionsOf(saleId)).length;
    expect(
      await sendPress(
        saleId,
        await pressBody(saleId, "goodwill", "10.00", "cash", { cashInstead: true }),
      ),
    ).toMatchObject({
      status: 409,
      json: { code: "tender.refunded_elsewhere", params: { money: "15.00" } },
    });
    expect(await correctionsOf(saleId)).toHaveLength(corrections);
    expect(await payCash(await openRefund(saleId), cashBody("10.00"))).toMatchObject({
      status: 409,
      json: { code: "tender.refunded_elsewhere", params: { money: "15.00" } },
    });
    expect(drawerJobs()).toBe(jobs);
  });

  it("pays a €16 overpayment in cash across two €15 cards", async () => {
    const { tabId } = await seatedWith(venue, "Octopus", "Croquettes");
    for (const n of [1, 2]) {
      await takeContribution(venue, tabId, "15.00", { method: "card" });
      await inTx(venue, (tx) => serveLine(tx, venue.cfg, tabId, n));
    }
    ok(await reopenInPlace(venue, tabId));
    ok(await settled.discountDish(tabId, "Octopus", "16.00"));
    await settled.closeReopenedByPrint(tabId);
    const saleId = await receiptOf(tabId);
    expect(await cashOffered(saleId, "extra")).toMatchObject({ maximum: "16.00", available: true });
    ok(
      await sendPress(
        saleId,
        await pressBody(saleId, "extra", "16.00", "cash", { cashInstead: true }),
      ),
    );
  });

  it("gives back only what the other card holds of €9.50 paid on top", async () => {
    const { cardId, saleId } = await closedOverpaid({ second: { amount: "5.00" } });
    const [first] = (await windowOf(saleId)).ways;
    expect(await cashOffered(saleId, "extra")).toMatchObject({ maximum: "9.50" });
    await seenReturned(saleId, "extra", "9.50", first!.way, "25.00");
    expect(await cashOffered(saleId, "extra")).toMatchObject({
      maximum: "5.00",
      available: true,
    });
    const ask = { purpose: "extra", extra: "0.00", way: "cash", cashInstead: true };
    expect(refusalOf(await preview(saleId, { ...ask, amount: "9.50" }))).toMatchObject({
      status: 409,
      code: "tender.refund_exceeds_payment",
      params: { applied: "5.00" },
    });
    ok(
      await sendPress(
        saleId,
        await pressBody(saleId, "extra", "5.00", "cash", { cashInstead: true }),
      ),
    );
    expect(await refundsOn(cardId)).toHaveLength(1);
    const jobs = drawerJobs();
    expect(
      await sendPress(
        saleId,
        await pressBody(saleId, "extra", "4.50", "cash", { cashInstead: true }),
      ),
    ).toMatchObject({
      status: 409,
      json: { code: "tender.refunded_elsewhere", params: { money: "25.00" } },
    });
    expect(drawerJobs()).toBe(jobs);
    expect((await windowOf(saleId)).extraPaid).toBe("4.50");
  });
});

it("refuses a stale receipt refund after the bill returns part of the day close's held money", async () => {
  const { tabId, paymentId } = await discountedAfterClose("cash", ["15.00"], true);
  const saleId = await receiptOf(tabId);
  const [way] = (await windowOf(saleId)).ways;
  const stale = await pressBody(saleId, "extra", "2.00", way!.way);
  const other = await discountedAfterClose("cash", ["15.00"], true);
  const otherSale = await receiptOf(other.tabId);
  const [otherWay] = (await windowOf(otherSale)).ways;
  const unaffected = await pressBody(otherSale, "extra", "2.00", otherWay!.way);
  ok(await refundAsManager(venue, tabId, paymentId, "2.00", { overpaid: true }));
  expect(refusalOf(await sendPress(saleId, stale))).toMatchObject({
    status: 409,
    code: "give_back.changed",
  });
  ok(await press(saleId, "extra", "2.00", way!.way));
  ok(await sendPress(otherSale, unaffected));
});

it("shares separate-terminal notices only with other staff on this receipt until cleared or expired", async () => {
  const { saleId, tabId } = await closedOverpaid();
  const other = await closedOverpaid();
  const till = (amount?: string | null, bill = false) =>
    send(
      venue.app,
      venue.cookie,
      "POST",
      bill
        ? `/api/working-orders/${tabId}/terminal-refund`
        : `/api/transactions/${saleId}/terminal-refund`,
      { amount },
    );
  const dashboard = (id = tabId, amount?: string | null) =>
    send(
      venue.orders,
      venue.adminDashboard,
      "POST",
      `/management-api/orders/${id}/terminal-refund`,
      { amount },
    );
  const none = { status: 200, json: { notice: null } };
  expect(await till("5.00")).toEqual(none);
  expect(await till()).toEqual(none);
  expect(await dashboard(other.tabId)).toEqual(none);
  expect((await dashboard()).json.notice).toEqual({ name: "Anna", amount: "5.00" });
  ok(await till(null));
  expect(await dashboard()).toEqual(none);
  ok(await dashboard(tabId, "3.00"));
  expect((await till()).json.notice).toMatchObject({ amount: "3.00" });
  ok(await dashboard(tabId, null));
  expect(await till()).toEqual(none);
  vi.useFakeTimers({ toFake: ["performance", "Date"] });
  try {
    ok(await till("4.00", true));
    vi.advanceTimersByTime(599_000);
    expect((await dashboard()).json.notice).toMatchObject({ amount: "4.00" });
    vi.setSystemTime(Date.now() - 60_000);
    vi.advanceTimersByTime(1000);
    expect(await dashboard()).toEqual(none);
  } finally {
    vi.useRealTimers();
  }
});

it("leaves a payment returned before closing off the receipt's refund list", async () => {
  const { tabId } = await seatedWith(venue, "Croquettes");
  const payment = await takeContribution(venue, tabId, "5.00", { method: "cash" });
  ok(await refundAsManager(venue, tabId, payment, "5.00"));
  await takeContribution(venue, tabId, "10.00", { method: "cash" });
  await inTx(venue, (tx) => serveLine(tx, venue.cfg, tabId, 1));
  await closeBillOnNextDay(venue, tabId);
  expect((await windowOf(await receiptOf(tabId))).refundIds).toEqual([]);
});
