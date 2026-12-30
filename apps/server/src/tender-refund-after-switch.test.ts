import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { refundAsManager, send } from "./testing/bill-venue.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { answerNotPaid, provisionOldBox, takeOverOnCopy } from "./testing/taken-over-box.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});
const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
const WAITING = { status: 409, json: { code: "bill.refund_in_progress" } };
const refundsOn = ({ venue }: AdvanceVenue) =>
  venue.db.all(sql`select state, method, applied_amount + tip_amount as cents from refunds
    order by rowid`);

/** €35.00 taken on a card, a €5.00 dish taken off, and its refund to the card unanswered when the
 * old box is replaced. `declined` asks again on the new box, and the card company says no. */
async function waitingAtTheSwitch(kept = false) {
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
  const now = await takeOverOnCopy(old);
  const declined = async () => {
    card.scriptNextRefund({ made: "failed", answer: "made" });
    expect(await refund(now, { submissionId })).toMatchObject({
      status: 200,
      json: { refund: { state: "failed" } },
    });
    await answerNotPaid(now, billId);
  };
  return { now, billId, refund: refund.bind(null, now), declined };
}

it.each([
  ["cash", { cashInstead: true }],
  ["card", {}],
  ["outside_waitron", { outside: true, outsideNote: "By hand" }],
] as const)(
  "gives 5.00 back once by %s after the card company declines the old box's refund",
  async (method, way) => {
    const { now, billId, refund, declined } = await waitingAtTheSwitch();
    expect(await refund(way)).toMatchObject(WAITING);
    await declined();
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
  },
);

it("offers a kept tip back, and gives it back, only once its waiting refund is declined", async () => {
  const { now, billId, refund, declined } = await waitingAtTheSwitch(true);
  const offered = async () => (await on(now).onAdvance.balance(billId)).payments[0]!.refundable.tip;
  expect(await offered()).toBe("0.00");
  expect(await refund({ cashInstead: true })).toMatchObject(WAITING);
  await declined();
  expect(await offered()).toBe("5.00");
  on(now).ok(await refund({ cashInstead: true }));
  expect(await offered()).toBe("0.00");
  expect(await refund({ cashInstead: true })).toMatchObject({
    json: { code: "bill.refund_exceeds_payment" },
  });
});
