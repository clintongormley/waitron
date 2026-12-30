import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { captureAlerts } from "@waitron/payments/test/capture-alerts.js";
import { SumUpCloudProvider } from "@waitron/payments-sumup";
import type { SumUpClient, SumUpTransaction } from "@waitron/payments-sumup";
import { decimal } from "@waitron/shared";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { refundAsManager, send } from "./testing/bill-venue.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { managementPayments } from "./testing/later-sale-date-fixture.js";
import {
  answerNotPaid,
  provisionOldBox,
  returnedTo,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { resumeBillCardRefund, resumeTenderRefund } from "./tender-refund-sends.js";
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

/** €35.00 taken on a card and a €5.00 dish taken off, so €5.00 is owed back; with `open`, €20.00
 * taken on a bill still open instead. */
async function owedFive(open = false) {
  const old = await provisionOldBox(main.db);
  const billId = await on(old).advances.seated("Salad bowl", "Wine", "Small plate");
  const paid = await on(old).advances.cash(billId, open ? "20.00" : "35.00", {
    method: "card",
    entry: "reader",
    tendered: undefined,
  });
  const paymentId = (paid.json as { payment: { id: string } }).payment.id;
  if (!open) {
    await on(old).reopen(billId);
    await on(old).onAdvance.cancel(billId, "Small plate");
  }
  return { old, billId, paymentId };
}

/** A manager records there what became of the refund. */
async function managerSays({ venue }: AdvanceVenue, outcome: "completed" | "failed", open = false) {
  const [asked] = venue.db.all<{ id: string }>(sql`select id from refunds`);
  const manage = await managementPayments(venue, new Date().toISOString());
  const word = { outcome, note: "The card company said so by phone", pin: "1234" };
  const url = `/management-api/payments/${open ? "bill" : "tender"}-refunds/${asked!.id}/attest`;
  return manage(url, word);
}

/** {@link owedFive}, its refund to the card unanswered when the old box is replaced. `declined` asks again on the new box, and the card company says no; with
 * `heard` the old box asks again and hears no before its last copy, and with `ahead` its clock runs
 * ten minutes ahead of the new box's at the switch.
 * `waits`: a new refund waits for staff's answer about the copied bill, which waits for the old one.
 * `confirmed` has a manager there record the outcome, with no answer from the card company. */
async function waitingAtTheSwitch(kept = false, heard = false, ahead = false) {
  const { old, billId, paymentId } = await owedFive();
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
  if (ahead) vi.setSystemTime(Date.now() - 600_000);
  const now = await takeOverOnCopy(old);
  vi.useRealTimers();
  const waits = async (way: Parameters<typeof refundAsManager>[4]) => {
    expect(await refund(now, way)).toMatchObject(UNANSWERED);
    await expect(answerNotPaid(now, billId)).rejects.toThrow('"bill.refund_in_progress"');
  };
  const declined = async () => {
    if (!heard) await askAgain(now);
    await answerNotPaid(now, billId);
  };
  const confirmed = async (outcome: "completed" | "failed") => {
    expect(await managerSays(now, outcome)).toEqual({ status: 200, json: { outcome } });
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
  ["cash", "the old box, its clock ahead, had heard a decline of", { cashInstead: true }],
  ["card", "the old box, its clock ahead, had heard a decline of", {}],
] as const)("gives 5.00 back once by %s after %s its refund", async (method, said, way) => {
  const heard = said.includes("had heard");
  const { now, billId, refund, waits, declined, confirmed } = await waitingAtTheSwitch(
    false,
    heard,
    said.includes("clock ahead"),
  );
  if (!heard) await waits(way);
  await (said === "a manager denies" ? confirmed("failed") : declined());
  await payOnce(now, billId, method, () => refund(way));
});

it.each([
  ["cash", true, { cashInstead: true }],
  ["card", true, {}],
  ["outside_waitron", true, { outside: true, outsideNote: "By hand" }],
  ["cash", false, { cashInstead: true }],
] as const)(
  "gives 5.00 back once by %s after an outright first refusal (switch %s)",
  async (method, switched, way) => {
    const { old, billId, paymentId } = await owedFive();
    old.venue.card.scriptNextRefund({
      made: false,
      answer: {
        kind: "refused",
        documented: true,
        httpStatus: 409,
        reason: "provider_balance_unavailable",
      },
    });
    await refundAsManager(old.venue, billId, paymentId, "5.00", { overpaid: true });
    expect(old.venue.db.all(sql`select state, send_count, provider_status from refunds`)).toEqual([
      { state: "failed", send_count: 1, provider_status: null },
    ]);
    const now = switched ? await takeOverOnCopy(old) : old;
    if (switched) await answerNotPaid(now, billId);
    await payOnce(now, billId, method, () =>
      refundAsManager(now.venue, billId, paymentId, "5.00", { overpaid: true, ...way }),
    );
  },
);

async function payOnce(
  now: AdvanceVenue,
  billId: string,
  method: string,
  refund: () => ReturnType<typeof refundAsManager>,
) {
  const { refundDestinations } = await on(now).onAdvance.balance(billId);
  expect(refundDestinations?.overpaid).toContainEqual(
    expect.objectContaining({ method, maximum: "5.00" }),
  );
  on(now).ok(await refund());
  const once = [
    { state: "failed", method: "card", cents: 500 },
    { state: "completed", method, cents: 500 },
  ];
  expect(refundsOn(now)).toEqual(once);
  expect(await refund()).toMatchObject({ json: { code: "bill.overpaid_changed" } });
  expect(refundsOn(now)).toEqual(once);
  on(now).ok(await on(now).onAdvance.close(billId));
  expect(on(now).billOf(billId).status).toBe("settled");
  expect(await on(now).correctionsOf(billId)).toMatchObject([{ total: -500 }]);
  expect(on(now).advances.keptAndDeclared(billId)).toEqual({ kept: 3000, declared: 3000 });
}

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

const NO_ANSWER = { kind: "uncertain", reason: "timeout" } as const;
const NOT_MADE = { made: false, answer: NO_ANSWER } as const;
const MADE = { made: "completed", answer: "made" } as const;
const MADE_UNHEARD = { made: "completed", answer: NO_ANSWER } as const;
type Sent = typeof NOT_MADE | typeof MADE | typeof MADE_UNHEARD;
const unreadable = () => Promise.reject(new Error("The card company's list could not be read"));

/** {@link owedFive}, the last copy made between the old box writing its refund down and sending it.
 * `sent` is what then became of it at the card company; "gave up" is an old box that could not read
 * the payment's list, so failed its refund unsent, before its last copy. */
async function unsentInTheCopy(sent: Sent | "gave up", open = false, scenario?: "controlled") {
  const { old, billId, paymentId } = await owedFive(open);
  const { card } = old.venue;
  const submissionId = randomUUID();
  const refund = (box: AdvanceVenue, more: Parameters<typeof refundAsManager>[4] = {}) =>
    refundAsManager(box.venue, billId, paymentId, "5.00", {
      ...(open ? {} : { overpaid: true }),
      ...more,
    });
  let copy: AdvanceVenue | undefined;
  card.existingRefundRefs = async () => {
    copy ??= await takeOverOnCopy(old, "N", scenario);
    return [];
  };
  if (sent === "gave up") card.existingRefundRefs = unreadable;
  else card.scriptNextRefund(sent);
  on(old).ok(await refund(old, { submissionId }));
  delete card.existingRefundRefs;
  const now = copy ?? (await takeOverOnCopy(old));
  const { venue } = now;
  const [row] = venue.db.all<{ id: string; at: string; sent: string | null }>(
    sql`select id, created_at as at, sent_at as sent from refunds`,
  );
  expect(row!.sent).toBeNull();
  const refundProviderFor = () => Promise.resolve(card);
  const deps = { ...venue, admission: testTradingAdmission(), refundProviderFor };
  const asks = {
    loop: () => recoverTenderRefunds(deps),
    manager: () => (open ? resumeBillCardRefund : resumeTenderRefund)(deps, row!.id, "manager"),
    "same refund": () => refund(now, { submissionId }),
  };
  const disconnected = { ...deps, refundProviderFor: () => Promise.resolve(undefined) };
  const seen = { asks, disconnected, id: row!.id, createdAt: row!.at };
  return { old, now, card, billId, refund: refund.bind(null, now), ...seen };
}
/** From here on SumUp's real provider looks refunds up: `first` is what its first reading of the
 * payment adds, and each `later` one (null is a 404). Answers the readings. */
function sumupReads(
  { now, card }: Awaited<ReturnType<typeof unsentInTheCopy>>,
  first: Partial<SumUpTransaction>,
  later: Partial<SumUpTransaction> | null,
) {
  const charge = { id: "charge", status: "SUCCESSFUL", amount: decimal("35.00") };
  const findTransaction = vi.fn(async () => later && { ...charge, ...later });
  findTransaction.mockResolvedValueOnce({ ...charge, ...first });
  const client = { findTransaction } as unknown as SumUpClient;
  const incidents = () => Promise.resolve(true);
  const sumup = new SumUpCloudProvider({ captureAlerts, db: now.venue.db, incidents, client });
  card.existingRefundRefs = (ref) => sumup.existingRefundRefs(ref);
  card.lookupRefund = (query) => sumup.lookupRefund(query);
  return findTransaction;
}
const cardRefund = (state: string) => ({ state, method: "card", cents: 500 });
const differencesOn = ({ venue }: AdvanceVenue) =>
  venue.db.all(sql`select old_box, new_box from handover_payment_differences`);

it.each(
  (["not at the card company", "gave up"] as const).flatMap((why) => [
    { why, method: "cash", way: { cashInstead: true } } as const,
    { why, method: "card", way: {} } as const,
    { why, method: "outside_waitron", way: { outside: true, outsideNote: "By hand" } } as const,
  ]),
)("gives 5.00 back once by $method for a refund unsent in the copy: $why", async (story) => {
  const { why, method, way } = story;
  const { old, now, billId, refund, asks } = await unsentInTheCopy(
    why === "gave up" ? why : NOT_MADE,
  );
  await asks.loop();
  expect(refundsOn(now)).toEqual([cardRefund("failed")]);
  await answerNotPaid(now, billId);
  on(now).ok(await refund(way));
  const once = [cardRefund("failed"), { state: "completed", method, cents: 500 }];
  expect(refundsOn(now)).toEqual(once);
  expect(await refund(way)).toMatchObject({ json: { code: "bill.overpaid_changed" } });
  on(now).ok(await on(now).onAdvance.close(billId));
  expect(await on(now).correctionsOf(billId)).toMatchObject([{ total: -500 }]);
  expect(on(now).advances.keptAndDeclared(billId)).toEqual({ kept: 3000, declared: 3000 });
  expect(await returnedTo(now, old)).toEqual([true]);
  expect(differencesOn(now)).toEqual([]);
  expect(refundsOn(now)).toEqual(once);
});

it.each([
  ["heard the answer", MADE],
  ["never heard the answer", MADE_UNHEARD],
])("counts a refund the old box sent after its last copy and %s", async (_heard, sent) => {
  const { old, now, card, billId, refund, asks, createdAt } = await unsentInTheCopy(sent);
  await asks.loop();
  const once = [cardRefund("completed")];
  expect(refundsOn(now)).toEqual(once);
  expect(card.lookupCalls.at(-1)!.sentAt.toISOString()).toBe(createdAt);
  await answerNotPaid(now, billId);
  for (const way of [{ cashInstead: true }, {}] as const)
    expect(await refund(way)).toMatchObject({ json: { code: "bill.overpaid_changed" } });
  expect(await returnedTo(now, old)).toEqual([true]);
  expect(differencesOn(now)).toEqual([]);
  expect(refundsOn(now)).toEqual(once);
});

it("reads SumUp once for a refund the old box sent after its last copy", async () => {
  const story = await unsentInTheCopy(MADE);
  const { now, billId, refund, asks, createdAt } = story;
  const made = { id: "old-box", status: "REFUNDED", amount: decimal("5.00"), timestamp: createdAt };
  const read = sumupReads(story, { refundEvents: [made] }, null);
  await asks.loop();
  expect(refundsOn(now)).toEqual([cardRefund("completed")]);
  expect(read).toHaveBeenCalledTimes(1);
  await answerNotPaid(now, billId);
  for (const way of [{ cashInstead: true }, {}] as const)
    expect(await refund(way)).toMatchObject({ json: { code: "bill.overpaid_changed" } });
  expect(refundsOn(now)).toEqual([cardRefund("completed")]);
});

describe.each([
  ["reopened", false],
  ["open", true],
] as const)("an unsent copy of a refund on a bill still %s", (_bill, open) => {
  it.each(["loop", "manager", "same refund"] as const)(
    "is asked about, and never sent, when the %s takes it up",
    async (by) => {
      const { now, card, asks } = await unsentInTheCopy(MADE, open);
      await asks[by]();
      expect(card.refundCalls).toHaveLength(1);
      expect(refundsOn(now)).toEqual([cardRefund("completed")]);
    },
  );

  it.each([
    ["the card company does not answer", "completed"],
    ["the card company does not answer", "failed"],
    ["its list cannot be read", "completed"],
    ["its list cannot be read", "failed"],
  ] as const)("waits while %s, until a manager says %s", async (why, outcome) => {
    const story = await unsentInTheCopy(NOT_MADE, open);
    const { now, card, billId, refund, asks } = story;
    const damaged = { refundEvents: [], refundEvidenceInvalid: true };
    if (why === "its list cannot be read") sumupReads(story, damaged, damaged);
    else card.scriptLookups({ kind: "unreachable" });
    await asks.loop();
    await asks.manager();
    expect(refundsOn(now)).toEqual([cardRefund("pending")]);
    const waiting = { status: 409, json: { code: "bill.refund_in_progress" } };
    expect(await refund({ cashInstead: true })).toMatchObject(open ? waiting : UNANSWERED);
    if (!open)
      await expect(answerNotPaid(now, billId)).rejects.toThrow('"bill.refund_in_progress"');
    expect(await managerSays(now, outcome, open)).toEqual({ status: 200, json: { outcome } });
    expect(refundsOn(now)).toEqual([cardRefund(outcome)]);
  });
});

it("waits while the card company is not connected, then takes its answer", async () => {
  const { now, asks, disconnected, id } = await unsentInTheCopy(MADE, true);
  expect(await resumeBillCardRefund(disconnected, id, "manager")).toMatchObject({
    lookup: { kind: "unreachable" },
  });
  expect(refundsOn(now)).toEqual([cardRefund("pending")]);
  await asks.manager();
  expect(refundsOn(now)).toEqual([cardRefund("completed")]);
});

it("fails an unsent refund at once, unasked, after a controlled handover", async () => {
  const { now, card, asks } = await unsentInTheCopy(NOT_MADE, false, "controlled");
  const refused = await managerSays(now, "completed");
  expect(refused).toMatchObject({ json: { code: "tender.attestation_contradicted" } });
  await asks.loop();
  expect(refundsOn(now)).toEqual([cardRefund("failed")]);
  expect(card.lookupCalls).toEqual([]);
});
