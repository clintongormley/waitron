import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { refundAsManager, send } from "./testing/bill-venue.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { managementPayments } from "./testing/later-sale-date-fixture.js";
import { answerNotPaid, provisionOldBox, takeOverOnCopy } from "./testing/taken-over-box.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});
const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
const UNANSWERED = { status: 409, json: { code: "copied_bill.unanswered" } };
const refundsOn = ({ venue }: AdvanceVenue) =>
  venue.db.all(sql`select state, method, applied_amount + tip_amount as cents from refunds
    order by rowid`);

/** €35.00 taken on a card, a €5.00 dish taken off, and its refund to the card unanswered when the
 * old box is replaced. `declined` asks again on the new box, and the card company says no; with
 * `heard` the old box asks again and hears no before its last copy.
 * `waits`: a new refund waits for staff's answer about the copied bill, which waits for the old one.
 * `confirmed` has a manager there record the outcome, with no answer from the card company. */
async function waitingAtTheSwitch(kept = false, heard = false) {
  const old = await provisionOldBox(main.db);
  const billId = await on(old).advances.seated("Salad bowl", "Wine", "Small plate");
  const paid = await on(old).advances.cash(billId, "35.00", {
    method: "card",
    entry: "reader",
    tendered: undefined,
  });
  const paymentId = (paid.json as { payment: { id: string } }).payment.id;
  await on(old).reopen(billId);
  await on(old).onAdvance.cancel(billId, "Small plate");
  const { app, cookie, card } = old.venue;
  if (kept) {
    const keep = { submissionId: randomUUID(), overpaid: "5.00" };
    const url = `/api/working-orders/${billId}/overpaid/keep-as-tip`;
    on(old).ok(await send(app, cookie, "POST", url, keep));
  }
  const refund = (box: AdvanceVenue, more: Parameters<typeof refundAsManager>[4] = {}) =>
    kept
      ? refundAsManager(box.venue, billId, paymentId, "0.00", {
          tip: "5.00",
          keptTip: true,
          ...more,
        })
      : refundAsManager(box.venue, billId, paymentId, "5.00", { overpaid: true, ...more });
  const submissionId = randomUUID();
  card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "timeout" } });
  on(old).ok(await refund(old, { submissionId }));
  const askAgain = async (box: AdvanceVenue) => {
    card.scriptNextRefund({ made: "failed", answer: "made" });
    expect(await refund(box, { submissionId })).toMatchObject({
      status: 200,
      json: { refund: { state: "failed" } },
    });
  };
  if (heard) await askAgain(old);
  const now = await takeOverOnCopy(old);
  const waits = async (way: Parameters<typeof refundAsManager>[4]) => {
    expect(await refund(now, way)).toMatchObject(UNANSWERED);
    await expect(answerNotPaid(now, billId)).rejects.toThrow('"bill.refund_in_progress"');
  };
  const declined = async () => {
    if (!heard) await askAgain(now);
    await answerNotPaid(now, billId);
  };
  const confirmed = async (outcome: "completed" | "failed") => {
    const [asked] = now.venue.db.all<{ id: string }>(sql`select id from refunds`);
    const manage = await managementPayments(now.venue, new Date().toISOString());
    const word = { outcome, note: "The card company said so by phone", pin: "1234" };
    expect(
      await manage(`/management-api/payments/tender-refunds/${asked!.id}/attest`, word),
    ).toEqual({ status: 200, json: { outcome } });
    await answerNotPaid(now, billId);
  };
  return { now, billId, refund: refund.bind(null, now), waits, declined, confirmed };
}

it.each([
  ["cash", "the card company declines", { cashInstead: true }],
  ["card", "the card company declines", {}],
  ["outside_waitron", "the card company declines", { outside: true, outsideNote: "By hand" }],
  ["cash", "a manager denies", { cashInstead: true }],
  ["card", "a manager denies", {}],
  ["cash", "the old box had heard the card company decline", { cashInstead: true }],
  ["card", "the old box had heard the card company decline", {}],
] as const)("gives 5.00 back once by %s after %s its refund", async (method, said, way) => {
  const heard = said === "the old box had heard the card company decline";
  const { now, billId, refund, waits, declined, confirmed } = await waitingAtTheSwitch(
    false,
    heard,
  );
  if (!heard) await waits(way);
  await (said === "a manager denies" ? confirmed("failed") : declined());
  const { refundDestinations } = await on(now).onAdvance.balance(billId);
  expect(refundDestinations?.overpaid).toContainEqual(
    expect.objectContaining({ method, maximum: "5.00" }),
  );
  on(now).ok(await refund(way));
  const once = [
    { state: "failed", method: "card", cents: 500 },
    { state: "completed", method, cents: 500 },
  ];
  expect(refundsOn(now)).toEqual(once);
  expect(await refund(way)).toMatchObject({ json: { code: "bill.overpaid_changed" } });
  expect(refundsOn(now)).toEqual(once);
  on(now).ok(await on(now).onAdvance.close(billId));
  expect(on(now).billOf(billId).status).toBe("settled");
  expect(await on(now).correctionsOf(billId)).toMatchObject([{ total: -500 }]);
  expect(on(now).advances.keptAndDeclared(billId)).toEqual({ kept: 3000, declared: 3000 });
});

it("offers and accepts nothing more once a manager confirms the old box's refund was made", async () => {
  const { now, billId, refund, confirmed } = await waitingAtTheSwitch();
  await confirmed("completed");
  const once = [{ state: "completed", method: "card", cents: 500 }];
  const { refundDestinations } = await on(now).onAdvance.balance(billId);
  expect(refundDestinations?.overpaid ?? []).toEqual([]);
  for (const way of [{ cashInstead: true }, {}] as const)
    expect(await refund(way)).toMatchObject({ json: { code: "bill.overpaid_changed" } });
  expect(refundsOn(now)).toEqual(once);
  on(now).ok(await on(now).onAdvance.close(billId));
  expect(await on(now).correctionsOf(billId)).toMatchObject([{ total: -500 }]);
  expect(on(now).advances.keptAndDeclared(billId)).toEqual({ kept: 3000, declared: 3000 });
});

it("offers a kept tip back, and gives it back, only once its waiting refund is declined", async () => {
  const { now, billId, refund, waits, declined } = await waitingAtTheSwitch(true);
  const offered = async () => (await on(now).onAdvance.balance(billId)).payments[0]!.refundable.tip;
  expect(await offered()).toBe("0.00");
  await waits({ cashInstead: true });
  await declined();
  expect(await offered()).toBe("5.00");
  on(now).ok(await refund({ cashInstead: true }));
  expect(await offered()).toBe("0.00");
  expect(await refund({ cashInstead: true })).toMatchObject({
    json: { code: "bill.refund_exceeds_payment" },
  });
});
