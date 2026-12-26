import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { incidents, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { startOnlinePayment } from "./online-payment.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { fiscalRecordCount, inTx, send, statusOf, type Answer } from "./testing/bill-venue.js";
import { bookedParty } from "./testing/booked-party.js";
import { scanTable } from "./testing/guest-scan.js";
import { closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import { setPhonePaymentForTest } from "./testing/payment-settings.js";
import { compWholeBill, reasonIdOf } from "./testing/cancel-line.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { dishesOf, reopenInPlace, revisionOf, serve } from "./testing/split-after-print-fixture.js";
import { combineParties } from "./testing/table-action-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { priceForIssuance } from "./working-order-invoice.js";
import "./errors.js";

vi.mock("./working-order-invoice.js", { spy: true });

// Finish table over dishes never served, when the bill's payments on account come to more than
// what is left of it.

let advanceVenue: AdvanceVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const venue = () => advanceVenue.venue;
const steps = settledBillSteps(venue);
const bills = advanceBills(() => advanceVenue);

const CROQUETTES = "Ham croquettes";
const PAELLA = "House paella";
const BREAD = "Bread basket";
const DISHES = [CROQUETTES, PAELLA, BREAD];

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);
const balanceOf = (billId: string) =>
  inTx(venue(), (tx) => readBillBalance(tx, billId, { now: new Date() }));
const partyOf = async (billId: string) =>
  (await venue().db.select().from(workingOrders).where(eq(workingOrders.id, billId)))[0]!.partyId!;
const tableOf = (partyId: string) =>
  venue().db.get<{ state: string }>(sql`select state from parties where id = ${partyId}`)!.state;

/** "own reader 26.70" is a card reader's payment on account, with its own receipt. */
async function pay(billId: string, pays: readonly string[]) {
  for (const one of pays) {
    const [amount, by, own] = one.split(" ").reverse();
    if (by === "phone") {
      await payByPhone(billId, amount!);
      continue;
    }
    const card = { method: "card", entry: by === "keyed" ? "manual" : by, tendered: undefined };
    ok(
      await bills.cash(billId, amount!, { ...(by !== "cash" && card), ownReceipt: own === "own" }),
    );
  }
}

/** Pays all `amount` still owed from a guest's phone, as the table's own page does. */
async function payByPhone(billId: string, amount: string) {
  const { tableId } = venue().db.get<{ tableId: string }>(sql`
    select table_id as tableId from party_tables where party_id = ${await partyOf(billId)}`)!;
  const { ring, pass } = await scanTable(venue().db, tableId);
  const { db, backend, clock, cfg } = venue();
  await setPhonePaymentForTest(db, true, ring);
  const paid = { state: "paid", checkoutId: randomUUID(), externalRef: randomUUID() } as const;
  const request = {
    workingOrderId: billId,
    submissionId: randomUUID(),
    applied: decimal(amount),
    tip: decimal("0.00"),
    receiptEmail: "guest@example.org",
    visit: { ring, pass, language: "en" },
  };
  expect(
    await startOnlinePayment(
      {
        db,
        backend,
        clock,
        admission: testTradingAdmission(),
        invoiceEmailAvailable: async () => true,
      },
      cfg,
      request,
      {
        provider: "sumup",
        initiate: async () => paid,
        lookup: async () => paid,
        cancel: async () => "unresolved",
      },
      "https://example.org",
    ),
  ).toEqual({ state: "paid" });
}

/** A €28.90 table of the three dishes, paid, all served but `unserved`. */
async function paidTable(pays: readonly string[], unserved: readonly string[] = [CROQUETTES]) {
  const billId = await bills.seated(...DISHES);
  await pay(billId, pays);
  expect(await statusOf(venue(), billId)).toBe("settled");
  const partyId = await partyOf(billId);
  const served = DISHES.filter((name) => !unserved.includes(name));
  if (served.length) ok(await serve(venue(), { partyId }, billId, ...served));
  return { billId, partyId };
}

/** `count` of `dish`, the first `served` of them served, paid with a booking's `booked` and then
 * `pays` after its first. */
async function bookedTable(
  dish: string,
  count: string,
  booked: string,
  pays: readonly string[],
  served: number,
) {
  const at = { ...advanceVenue, offerFor: () => advanceVenue.offerFor(dish) };
  const opts = { quantity: count, amount: booked };
  const { billId, advanceSaleId } = await bookedParty(at, "Set dinner", opts);
  const path = `/api/working-orders/${billId}/booking-payments`;
  const takeOff = { submissionId: randomUUID(), advanceSaleId };
  ok(await send(venue().app, venue().cookie, "POST", path, takeOff));
  await pay(billId, pays.slice(1));
  expect(await statusOf(venue(), billId)).toBe("settled");
  const partyId = await partyOf(billId);
  const lines = (await dishesOf(venue(), billId)).slice(0, served);
  ok(
    await send(venue().app, venue().cookie, "POST", `/api/parties/${partyId}/served`, {
      submissionId: randomUUID(),
      expectedPartyRevision: revisionOf(venue(), partyId),
      items: lines.map((line) => ({ lineId: line.id, quantity: "1.000" })),
    }),
  );
  return { billId, partyId };
}

const finishWith = (partyId: string, body: Record<string, unknown>) =>
  send(venue().app, venue().cookie, "POST", `/api/parties/${partyId}/finish`, body);

/** Finish as the till sends it, ticking a refund for each of `billIds`' dishes `unserved` names. */
async function finishBody(
  partyId: string,
  billIds: readonly string[],
  unserved: (dish: { name: string; index: number }) => boolean,
) {
  const cancellations = [];
  for (const billId of billIds) {
    const dishes = await dishesOf(venue(), billId);
    for (const dish of dishes.filter(({ name }, index) => unserved({ name, index }))) {
      const path = `/api/parties/${partyId}/lines/${dish.id}/cancellation?finish=true`;
      const { json } = await send(venue().app, venue().cookie, "GET", path);
      cancellations.push({
        lineId: dish.id,
        quantity: "1.000",
        expectedBillRevision: json.billRevision,
        expectedContext: json.context,
        preparationStarted: false,
        refundHandoff: true,
        reasonId: await inTx(venue(), (tx) => reasonIdOf(tx, REASONS.houseVoid)),
      });
    }
  }
  return {
    submissionId: randomUUID(),
    expectedPartyRevision: revisionOf(venue(), partyId),
    expectedEdits: await inTx(venue(), (tx) =>
      Promise.all([...billIds].sort().map((id) => readBillEditState(tx, id))),
    ),
    cancellations,
    approver: { personId: venue().adminId, pin: "1234" },
  };
}

const finish = async (partyId: string, billIds: readonly string[], unserved: readonly string[]) =>
  finishWith(partyId, await finishBody(partyId, billIds, ({ name }) => unserved.includes(name)));

const refund = (
  billId: string,
  paymentId: string,
  amount: string,
  more: Parameters<typeof steps.refund>[3] = {},
) => steps.refund(billId, paymentId, amount, { overpaid: true, ...more });

/** Each way offered to give the excess back, as "cash: 7.80 of own cash 26.70". */
async function offersOn(billId: string, pays: readonly string[]) {
  const { payments, refundDestinations } = await balanceOf(billId);
  const offers = new Map<string, { paymentId: string; amount: string; from: string }[]>();
  for (const { method, paymentId, shares, maximum } of refundDestinations?.overpaid ?? []) {
    const parts = (shares ?? [{ paymentId: paymentId!, amount: maximum }]).map((part) => ({
      ...part,
      from: pays[payments.findIndex(({ id }) => id === part.paymentId)]!,
    }));
    const said = parts.map(({ amount, from }) => `${amount} of ${from}`);
    offers.set(`${method}: ${said.join(" + ")}`, parts);
  }
  return offers;
}
const waysOn = async (billId: string, pays: readonly string[]) => [
  ...(await offersOn(billId, pays)).keys(),
];

/** One Refund press on `offer`, as the till sends it: one refund per payment. */
async function press(billId: string, pays: readonly string[], offer: string) {
  expect(await waysOn(billId, pays)).toContain(offer);
  const inCash = offer.startsWith("cash");
  for (const { paymentId, amount, from } of (await offersOn(billId, pays)).get(offer)!)
    ok(
      await refund(billId, paymentId, amount, {
        ...(inCash && !from.includes("cash") && { cashInstead: true }),
        ...(!inCash && from.includes("keyed") && { manualConfirmed: true }),
      }),
    );
}

/** Gives `amount` of a dish back in cash from the closed bill. */
async function dishBack(billId: string, name: string, amount: string) {
  const saleId = await bills.restId(billId);
  const { lines } = await bills.viewOf(saleId);
  const ask = { purpose: "dishes", lineIds: [lines[DISHES.indexOf(name)]!.id] };
  ok(await bills.press(saleId, await bills.pressBody(saleId, amount, "cash", ask)));
}

/** What the bill's own receipt and each payment on account's were corrected to or by. */
async function corrections(billId: string) {
  const filed = await bills.backOutFiled(
    await bills.restId(billId),
    await bills.advancesOf(billId),
  );
  return [filed.table, ...filed.advances].map((rows) =>
    rows.map(({ kind, total }) => `${kind} ${total}`).join(),
  );
}

describe("Finish with a dish never served", () => {
  // Several presses are split by "; ". `filed` names the bill's own receipt first.
  it.each`
    pays                                           | unserved        | back                                                             | kept    | filed
    ${"own cash 26.70, cash 2.20"}                 | ${[CROQUETTES]} | ${"cash: 7.80 of own cash 26.70"}                                | ${2110} | ${["R5 S 2.20", "R5 S 18.90"]}
    ${"own keyed 26.70, cash 2.20"}                | ${[CROQUETTES]} | ${"card: 7.80 of own keyed 26.70"}                               | ${2110} | ${["R5 S 2.20", "R5 S 18.90"]}
    ${"own keyed 26.70, cash 2.20"}                | ${[CROQUETTES]} | ${"cash: 7.80 of own keyed 26.70"}                               | ${2110} | ${["R5 S 2.20", "R5 S 18.90"]}
    ${"own reader 26.70, reader 2.20"}             | ${[CROQUETTES]} | ${"card: 7.80 of own reader 26.70"}                              | ${2110} | ${["R5 S 2.20", "R5 S 18.90"]}
    ${"own cash 14.45, cash 14.45"}                | ${[PAELLA]}     | ${"cash: 14.45 of cash 14.45 + 4.45 of own cash 14.45"}          | ${1000} | ${["R5 I -14.45", "R5 S 10.00"]}
    ${"own reader 14.45, reader 14.45"}            | ${[PAELLA]}     | ${"card: 14.45 of reader 14.45; card: 4.45 of own reader 14.45"} | ${1000} | ${["R5 I -14.45", "R5 S 10.00"]}
    ${"own cash 10.00, own cash 10.00, cash 8.90"} | ${[PAELLA]}     | ${"cash: 8.90 of cash 8.90 + 10.00 of own cash 10.00"}           | ${1000} | ${["R5 I -8.90", "", "R5 I -10.00"]}
    ${"own cash 28.00, cash 0.90"}                 | ${DISHES}       | ${"cash: 0.90 of cash 0.90 + 28.00 of own cash 28.00"}           | ${0}    | ${["R5 I -0.90", "R5 I -28.00"]}
    ${"own cash 26.70, phone 2.20"}                | ${DISHES}       | ${"cash: 2.20 of phone 2.20 + 26.70 of own cash 26.70"}          | ${0}    | ${["R5 I -2.20", "R5 I -26.70"]}
    ${"own cash 20.00, cash 8.90"}                 | ${[CROQUETTES]} | ${"cash: 7.80 of cash 8.90"}                                     | ${2110} | ${["R5 S 1.10", ""]}
  `("$pays, without $unserved, gives back $back", async (row) => {
    const { unserved, back, kept, filed } = row as Record<"unserved" | "filed", string[]> & {
      back: string;
      kept: number;
    };
    const pays = (row.pays as string).split(", ");
    const { billId, partyId } = await paidTable(pays, unserved);
    const waits = back.includes("own");

    const overpaid = ((2890 - kept) / 100).toFixed(2);
    expect(await finish(partyId, [billId], unserved)).toMatchObject({
      json: { state: waits ? "open" : "closed", refunds: [{ billId, overpaid }] },
    });
    expect(tableOf(partyId)).toBe(waits ? "open" : "closed");
    expect(await balanceOf(billId)).toMatchObject({ status: waits ? "open" : "settled", overpaid });

    const [first, ...more] = back.split("; ");
    await press(billId, pays, first!);
    for (const offer of more) {
      expect(await finish(partyId, [billId], [])).toMatchObject({
        json: { code: "party.bill_outstanding" },
      });
      await press(billId, pays, offer);
    }
    expect(await balanceOf(billId)).toMatchObject({ status: "settled", overpaid: "0.00" });
    expect(bills.keptAndDeclared(billId)).toEqual({ kept, declared: kept });
    expect(await corrections(billId)).toEqual(filed);
    if (waits) expect((await finish(partyId, [billId], [])).json).toEqual({ state: "closed" });
    expect(tableOf(partyId)).toBe("closed");
    expect(await bills.integrityIssues()).toEqual([]);
  });

  it("leaves the table open for one bill's refund and closes the other bill at once", async () => {
    const plain = await paidTable(["cash 28.90"]);
    const onAccount = await paidTable(["own cash 26.70", "cash 2.20"]);
    const { partyId } = plain;
    await inTx(venue(), (tx) =>
      combineParties(tx, venue().cfg, {
        from: onAccount.partyId,
        into: partyId,
        tables: "join",
        operatorId: venue().adminId,
      } as Parameters<typeof combineParties>[2]),
    );
    const billIds = [plain.billId, onAccount.billId];

    const body = await finishBody(partyId, billIds, ({ name }) => name === CROQUETTES);
    const finished = await finishWith(partyId, body);
    ok(finished);
    expect(finished.json).toEqual({
      state: "open",
      refunds: billIds.map((billId) => ({ billId, overpaid: "7.80" })),
    });
    expect(await finishWith(partyId, body)).toEqual(finished);
    expect(await finishWith(partyId, { ...body, submissionId: randomUUID() })).toMatchObject({
      status: 409,
      json: { code: "party.out_of_date" },
    });
    expect(await statusOf(venue(), plain.billId)).toBe("settled");
    expect(await statusOf(venue(), onAccount.billId)).toBe("open");
    expect(tableOf(partyId)).toBe("open");

    await press(plain.billId, ["cash 28.90"], "cash: 7.80 of cash 28.90");
    await press(onAccount.billId, ["own cash 26.70", "cash 2.20"], "cash: 7.80 of own cash 26.70");
    expect((await finish(partyId, billIds, [])).json).toEqual({ state: "closed" });
    for (const billId of billIds)
      expect(bills.keptAndDeclared(billId)).toEqual({ kept: 2110, declared: 2110 });
  });

  it("corrects a payment on account exactly when only a dish at another VAT rate comes off", async () => {
    const pays = ["own cash 15.00", "own cash 5.00", "cash 13.00"];
    const billId = await bills.seatedTakeaway("Bottle of wine", "Salad");
    await pay(billId, pays);
    const partyId = await partyOf(billId);
    ok(await serve(venue(), { partyId }, billId, "Salad"));
    ok(await finish(partyId, [billId], ["Bottle of wine"]));
    await press(billId, pays, "cash: 13.00 of cash 13.00 + 9.00 of own cash 15.00");
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 1100, declared: 1100 });
    expect(await bills.integrityIssues()).toEqual([]);
  });

  it.each([
    { missing: BREAD, served: "Bread roll", overpaid: "2.05", kept: 1855 },
    { missing: "Bread roll", served: BREAD, overpaid: "0.98", kept: 1962 },
  ])(
    "files nothing on an unchanged close after Finish refunds $missing with 7% off the bill",
    async ({ missing, served, overpaid, kept }) => {
      const id = await bills.seated(PAELLA, BREAD, "Bread roll");
      const partyId = await partyOf(id);
      await compWholeBill(venue(), id, 700);
      const pays = ["cash 20.60"];
      await pay(id, pays);
      ok(await serve(venue(), { partyId }, id, PAELLA, served));
      expect(await finish(partyId, [id], [missing])).toMatchObject({
        json: { state: "closed", refunds: [{ billId: id, overpaid }] },
      });
      await press(id, pays, `cash: ${overpaid} of cash 20.60`);
      expect(bills.keptAndDeclared(id)).toEqual({ kept, declared: kept });

      const filed = fiscalRecordCount(venue());
      ok(await reopenInPlace(venue(), id));
      await steps.closeReopenedByPrint(id);
      expect(fiscalRecordCount(venue())).toBe(filed);
      expect(bills.keptAndDeclared(id)).toEqual({ kept, declared: kept });
      expect(await bills.integrityIssues()).toEqual([]);
    },
  );

  it.each([
    { pays: ["own cash 0.50", "own cash 13.48", "cash 0.02"] },
    { pays: ["own cash 13.48", "own cash 0.50", "cash 0.02"] },
  ])("reopens and closes the bill again after $pays, filing only a change", async ({ pays }) => {
    const billId = await bills.seatedTakeaway("Wine", "Snack");
    await pay(billId, pays);
    const partyId = await partyOf(billId);
    ok(await serve(venue(), { partyId }, billId, "Snack"));
    ok(await finish(partyId, [billId], ["Wine"]));
    await press(billId, pays, "cash: 10.00 of own cash 13.48");
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 400, declared: 400 });

    const filed = fiscalRecordCount(venue());
    ok(await reopenInPlace(venue(), billId));
    await steps.closeReopenedByPrint(billId);
    expect(fiscalRecordCount(venue())).toBe(filed);

    ok(await reopenInPlace(venue(), billId));
    ok(await steps.discountDish(billId, "Snack", "0.01"));
    await press(billId, pays, "cash: 0.01 of cash 0.02");
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 399, declared: 399 });
    expect(await bills.integrityIssues()).toEqual([]);
  });

  // The limit is 8: three dish rows, the one taken off now at 0.00, and one payment, each twice.
  it.each([
    [8, "files", true],
    [9, "refuses", false],
  ] as const)("with base and VAT %i cents wrong, %s the close", async (cents, _does, files) => {
    const pays = ["own cash 26.70", "cash 2.20"];
    const { billId, partyId } = await paidTable(pays);
    ok(await finish(partyId, [billId], [CROQUETTES]));
    const filed = fiscalRecordCount(venue());
    const real = await vi.importActual<{ priceForIssuance: typeof priceForIssuance }>(
      "./working-order-invoice.js",
    );
    const wrong = vi.mocked(priceForIssuance).mockImplementation(async (...asked) => {
      const invoice = await real.priceForIssuance(...asked);
      const [one, ...others] = invoice.priced.vatBreakdown;
      const by = (amount: string, more: number) => decimal((Number(amount) + more).toFixed(2));
      const moved = { ...one!, base: by(one!.base, cents / 100), tax: by(one!.tax, -cents / 100) };
      return { ...invoice, priced: { ...invoice.priced, vatBreakdown: [moved, ...others] } };
    });
    await press(billId, pays, "cash: 7.80 of own cash 26.70").finally(() => wrong.mockReset());
    expect(fiscalRecordCount(venue()) > filed).toBe(files);
    expect(await statusOf(venue(), billId)).toBe(files ? "settled" : "open");
    const [advance] = await bills.advancesOf(billId);
    const alerts = venue().db.select().from(incidents).where(eq(incidents.saleId, advance!));
    expect((await alerts).map(({ code }) => code)).toEqual(
      files ? [] : ["invoice_correction.filing_refused"],
    );
    await bills.sweep();
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 2110, declared: 2110 });
  });

  it("gives dishes back while only a payment on account is still charged", async () => {
    const pays = ["own cash 21.10", "cash 7.80"];
    const { billId, partyId } = await paidTable(pays, [BREAD]);
    await dishBack(billId, CROQUETTES, "7.80");
    expect((await finish(partyId, [billId], [BREAD])).json).toEqual({
      state: "open",
      refunds: [{ billId, overpaid: "2.20" }],
    });
    await press(billId, pays, "cash: 2.20 of own cash 21.10");
    const filed = fiscalRecordCount(venue());
    ok(await reopenInPlace(venue(), billId));
    await steps.closeReopenedByPrint(billId);
    expect(fiscalRecordCount(venue())).toBe(filed);
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 1890, declared: 1890 });
    expect((await finish(partyId, [billId], [])).json).toEqual({ state: "closed" });
    expect(await bills.integrityIssues()).toEqual([]);
  });

  it("reopens a bill until its last payment on account is refunded too", async () => {
    const pays = ["own cash 7.80", "own cash 18.90", "cash 2.20"];
    const { billId } = await paidTable(pays, []);
    for (const [name, amount, from] of [
      [BREAD, "2.20", pays[2]],
      [PAELLA, "18.90", pays[1]],
      [CROQUETTES, "7.80", pays[0]],
    ] as const) {
      ok(await reopenInPlace(venue(), billId));
      ok(await steps.discountDish(billId, name, amount));
      await press(billId, pays, `cash: ${amount} of ${from}`);
      expect(await statusOf(venue(), billId)).toBe("settled");
    }
    expect(await reopenInPlace(venue(), billId)).toMatchObject({
      status: 409,
      json: { code: "bill.closed_at_zero" },
    });
  });

  it("never offers a booking's payment", async () => {
    const pays = ["booking", "own cash 30.00", "cash 20.00"];
    const { billId, partyId } = await bookedTable("Salad bowl", "5", "50.00", pays, 3);
    const finished = await finishWith(
      partyId,
      await finishBody(partyId, [billId], ({ index }) => index > 2),
    );
    expect(finished.json).toEqual({ state: "open", refunds: [{ billId, overpaid: "40.00" }] });
    await press(billId, pays, "cash: 20.00 of cash 20.00 + 20.00 of own cash 30.00");
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 6000, declared: 6000 });
    expect(await bills.integrityIssues()).toEqual([]);
  });

  // The third gives back more than the bill's own receipt.
  it.each`
    booked     | paid                          | goodwill   | served | worth      | most      | back
    ${"10.00"} | ${"own cash 5.00,cash 20.00"} | ${"18.00"} | ${4}   | ${"2.00"}  | ${"7.00"} | ${"2.00 of cash 20.00 + 5.00"}
    ${"10.00"} | ${"own cash 5.00,cash 20.00"} | ${"20.00"} | ${5}   | ${"5.00"}  | ${"5.00"} | ${"5.00"}
    ${"12.00"} | ${"own cash 8.00,cash 15.00"} | ${"20.00"} | ${6}   | ${"10.00"} | ${"3.00"} | ${"3.00"}
  `(
    "refuses to leave the meal at $worth, below the booking's $booked, after $goodwill of goodwill",
    async ({ booked, paid, goodwill, served, worth, most, back }) => {
      const pays = ["booking", ...paid.split(",")];
      const { billId, partyId } = await bookedTable("Small plate", "7", booked, pays, served);
      await bills.giveBack(await bills.restId(billId), goodwill);
      const before = bills.keptAndDeclared(billId);
      expect(before.declared).toBe(before.kept);
      const filed = fiscalRecordCount(venue());
      const refused = (mealTotal: string) => ({
        status: 409,
        json: { code: "advance.exceeds_bill", params: { mealTotal, advances: booked } },
      });
      const body = await finishBody(partyId, [billId], ({ index }) => index >= served);
      expect(await finishWith(partyId, body)).toMatchObject(refused(worth));
      expect(await statusOf(venue(), billId)).toBe("settled");
      for (const dish of body.cancellations) dish.refundHandoff = false;
      ok(await finishWith(partyId, body));
      expect(tableOf(partyId)).toBe("closed");
      expect(fiscalRecordCount(venue())).toBe(filed);
      expect(bills.keptAndDeclared(billId)).toEqual(before);

      ok(await reopenInPlace(venue(), billId));
      const move = {
        lineIds: (await dishesOf(venue(), billId)).slice(served).map(({ id }) => id),
        toBillId: null,
        expectedPartyRevision: revisionOf(venue(), partyId),
        expectedEdits: [await inTx(venue(), (tx) => readBillEditState(tx, billId))],
      };
      const path = `/api/bills/${billId}/move-dishes`;
      const moved = await send(venue().app, venue().cookie, "POST", path, move);
      expect(moved).toMatchObject(refused(worth));
      const cent = await steps.billDiscount(billId, (Number(most) + 0.01).toFixed(2));
      expect(cent).toMatchObject(refused((Number(booked) - 0.01).toFixed(2)));
      expect(await steps.billDiscount(billId, "35.00")).toMatchObject(refused("0.00"));
      ok(await steps.billDiscount(billId, most));
      await press(billId, pays, `cash: ${back} of ${pays[1]}`);
      expect(await statusOf(venue(), billId)).toBe("settled");
      const kept = Number(booked) * 100;
      expect(bills.keptAndDeclared(billId)).toEqual({ kept, declared: kept });
      expect(await bills.integrityIssues()).toEqual([]);
    },
  );

  it("gives 7.80 back once when two tills ask together", async () => {
    const { billId, partyId } = await paidTable(["own cash 26.70", "cash 2.20"]);
    ok(await finish(partyId, [billId], [CROQUETTES]));
    const [onAccount] = (await balanceOf(billId)).payments;
    const asked = await Promise.all([1, 2].map(() => refund(billId, onAccount!.id, "7.80")));
    expect(asked.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(asked.find(({ status }) => status === 409)!.json).toMatchObject({
      code: "bill.overpaid_changed",
      params: { workingOrderId: billId, overpaid: "0.00" },
    });
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 2110, declared: 2110 });
  });
});

describe("Finish on a bill an earlier reopening closed again", () => {
  /** A table of `names` paid in cash with none served, reopened, `change` made, and closed again. */
  async function closedAgain(names: string[], paid: string, change?: (billId: string) => unknown) {
    const billId = await bills.seated(...names);
    await pay(billId, [`cash ${paid}`]);
    const partyId = await partyOf(billId);
    ok(await reopenInPlace(venue(), billId));
    await change?.(billId);
    await steps.closeReopenedByPrint(billId);
    return { billId, partyId };
  }

  /** The dishes Finish lists as never served, by name, and whether the box is to price each. */
  async function listed(partyId: string, billId: string) {
    const body = await finishBody(partyId, [billId], () => false);
    const { code, params } = (await finishWith(partyId, body)).json;
    expect(code).toBe("party.unserved_dishes");
    const { dishes } = params as { dishes: { name: string; needsFinishPreview?: boolean }[] };
    return Object.fromEntries(dishes.map((dish) => [dish.name, dish.needsFinishPreview === true]));
  }

  it.each([
    ["two dishes", [CROQUETTES, PAELLA], "26.70", ["7.80", "13.90"], "21.70"],
    ["three dishes", DISHES, "28.90", ["7.80", "13.90", "2.20"], "23.90"],
  ])(
    "prices %s at what the refund then asks for, once the paella was made 5.00 cheaper",
    async (_, names, paid, prices, overpaid) => {
      const { billId, partyId } = await closedAgain(names, paid, async (id) =>
        ok(await steps.discountDish(id, PAELLA, "5.00")),
      );
      await press(billId, [`cash ${paid}`], `cash: 5.00 of cash ${paid}`);
      expect(await listed(partyId, billId)).toEqual(
        Object.fromEntries(names.map((name) => [name, true])),
      );

      const body = await finishBody(partyId, [billId], () => true);
      const quote = await send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/parties/${partyId}/finish/preview`,
        {
          ...body,
          billId,
          expectedBillRevision: body.cancellations[0]!.expectedBillRevision,
          selected: body.cancellations.map(({ lineId, quantity }) => ({ lineId, quantity })),
        },
      );
      expect(quote.json).toEqual({
        overpaid,
        prices: Object.fromEntries(
          body.cancellations.map(({ lineId }, index) => [lineId, prices[index]]),
        ),
      });
      const expectedRefunds = [{ billId, overpaid }];
      expect((await finishWith(partyId, { ...body, expectedRefunds })).json).toEqual({
        state: "closed",
        refunds: expectedRefunds,
      });
      const back = `cash: ${overpaid} of cash ${paid}`;
      expect(await waysOn(billId, [`cash ${paid}`])).toEqual([back]);
      await press(billId, [`cash ${paid}`], back);
      expect(bills.keptAndDeclared(billId)).toEqual({ kept: 0, declared: 0 });
    },
  );

  it("leaves a bill closed again unchanged to the till, and prices one that had money given back", async () => {
    const same = await closedAgain([CROQUETTES, PAELLA], "26.70");
    expect(await listed(same.partyId, same.billId)).toEqual({
      [CROQUETTES]: false,
      [PAELLA]: false,
    });
    const back = await paidTable(["cash 28.90"], [CROQUETTES, PAELLA]);
    await bills.giveBack(await bills.restId(back.billId), "5.00");
    expect(await listed(back.partyId, back.billId)).toEqual({
      [CROQUETTES]: true,
      [PAELLA]: true,
    });
  });
});

describe("the ways offered to give an excess back", () => {
  const offered = async (pays: readonly string[], cut: string, dish: string) => {
    const billId = await bills.seated(...DISHES);
    await pay(billId, pays);
    ok(await reopenInPlace(venue(), billId));
    ok(await steps.discountDish(billId, dish, cut));
    const { overpaid } = await balanceOf(billId);
    return { billId, overpaid, offers: await waysOn(billId, pays) };
  };

  it("leaves a payment on account alone while ordinary payments cover the excess together", async () => {
    const pays = ["own cash 19.00", "cash 5.00", "cash 4.90"];
    expect(await offered(pays, "7.80", PAELLA)).toMatchObject({
      overpaid: "7.80",
      offers: ["cash: 5.00 of cash 5.00 + 2.80 of cash 4.90"],
    });
  });

  it("offers no payment on account once the bill has closed over it", async () => {
    const pays = ["own cash 20.00", "cash 8.90"];
    const { billId } = await offered(pays, "7.80", PAELLA);
    const [onAccount] = (await balanceOf(billId)).payments;
    ok(await refund(billId, onAccount!.id, "7.80"));
    await bills.giveBack(await bills.restId(billId), "12.00");
    await bills.sweep();
    ok(await reopenInPlace(venue(), billId));
    ok(await steps.discountDish(billId, PAELLA, "3.00"));
    expect(await waysOn(billId, pays)).toEqual(["cash: 3.00 of own cash 20.00"]);
    await steps.closeReopenedByPrint(billId);
    expect(await balanceOf(billId)).toMatchObject({ status: "settled", overpaid: "3.00" });
    expect(await waysOn(billId, pays)).toEqual([]);
  });

  it("gives the day close's extra back from the payment that holds it", async () => {
    const pays = ["own cash 19.00", "cash 9.00"];
    const billId = await bills.seated(...DISHES);
    await pay(billId, pays);
    ok(await steps.discountDish(billId, CROQUETTES, "1.10"));
    expect((await closeBillOnNextDay(venue(), billId)).outcome.kind).toBe("issued");
    ok(await reopenInPlace(venue(), billId));
    ok(await steps.discountDish(billId, PAELLA, "12.00"));
    await press(billId, pays, "cash: 0.20 of cash 9.00 + 12.00 of own cash 19.00");
    expect(await balanceOf(billId)).toMatchObject({ status: "settled", overpaid: "0.00" });
    expect(bills.keptAndDeclared(billId)).toEqual({ kept: 1580, declared: 1580 });
  });

  it("still refuses a payment on account of a closed bill whose excess is on another", async () => {
    const { billId, partyId } = await paidTable(["own cash 20.00", "cash 8.90"]);
    ok(await finish(partyId, [billId], [CROQUETTES]));
    const [onAccount] = (await balanceOf(billId)).payments;
    const code = async (amount: string) => (await refund(billId, onAccount!.id, amount)).json.code;
    expect(await code("7.80")).toBe("advance.taken_off_final_invoice");
  });
});
