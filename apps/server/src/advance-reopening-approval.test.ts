import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { expect, it } from "vitest";
import { invoiceCorrections } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedInvoicesOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { loginWithPin } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError } from "@waitron/shared";
import { approvalOfRefunds } from "./advance-reopening.js";
import { readBillBalance } from "./bill-balance.js";
import { sweepInvoiceCorrections } from "./invoice-correction-alerts.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { cancelBillRequest, closeWithoutPayingPath } from "./testing/cancel-bill.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { clockDayAfter } from "./testing/later-sale-date-fixture.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { printed, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { parkOrder } from "./working-order-open.js";
import "./errors.js";

// Who may refund an advance whose unpaid bill's ticket is printed, and what waits while its filing
// is refused: EUR 71.50 of dishes with a EUR 22.00 advance taken off, on real Veri*Factu records.
// The signed-in person takes payments and may not correct receipts.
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
const steps = advanceBills(() => advanceVenue);
const { advance, cardDeposit, cash, pressBody, tenderOf, correctivesAgainst, numberOf } = steps;

type Where = "Counter" | "table";
type How = "cash" | "reader";
const DISHES = ["Burger", "Salad", "Bottle of wine", "Bottle of wine"] as const;
const BOTH = ["17.00", "54.50"];

const deps = () => ({
  db: venue().db,
  backend: venue().backend,
  clock: venue().clock,
  admission: testTradingAdmission(),
});

const partyOf = (billId: string) =>
  venue().db.all<{ partyId: string }>(
    sql`select party_id as partyId from working_orders where id = ${billId}`,
  )[0]!.partyId;

/** The bill with its EUR 22.00 advance, its ticket not printed. */
async function openBill(where: Where, how: How) {
  let billId = randomUUID() as string;
  const { cfg, zoneId, operatorId } = venue();
  if (where === "table") billId = await steps.seated(...DISHES);
  else {
    await parkOrder(deps(), cfg, {
      id: billId,
      lines: DISHES.map((name) => ({ menuItemId: advanceVenue.offerFor(name), quantity: "1" })),
      zoneId,
      operatorId,
    });
    await placeOrder(deps(), cfg, billId, operatorId);
  }
  const advanceId =
    how === "cash" ? await advance(billId, "22.00") : await cardDeposit(billId, "22.00", how);
  return { billId, advanceId };
}

/** The bill printed with the advance taken off, asking EUR 49.50. */
async function printedBill(where: Where, how: How) {
  const opened = await openBill(where, how);
  const { billId } = opened;
  if (where === "table") await printed(venue(), { partyId: partyOf(billId), tabId: billId });
  else await issueOrderInvoice(deps(), venue().cfg, billId, venue().operatorId);
  return opened;
}

/** The totals filed by the advance's correctives, then by the bill's ticket's. */
async function filed(billId: string, advanceId: string): Promise<string[]> {
  const correctives = [
    ...(await correctivesAgainst(advanceId)),
    ...(await correctivesAgainst(await steps.restId(billId))),
  ];
  // Some cases file a day ahead of this machine's clock.
  const later = new Date(Date.now() + 48 * 3600_000);
  return correctives.map(({ id }) => {
    const [record, ...others] = filedInvoicesOf(venue().db, id, later);
    expect([record!.errors, others]).toEqual([[], []]);
    return record!.total;
  });
}

/** Who approved each corrective of {@link filed}, then each reopening of the bill. */
async function approvers(billId: string, advanceId: string) {
  const own = await steps.restId(billId);
  return venue()
    .db.all<{ by: string }>(
      sql`select * from (select authorized_by as by from sales
          where corrects_sale_id in (${advanceId}, ${own}) order by corrects_sale_id = ${own}, rowid)
        union all select authorized_by from bill_reopenings where working_order_id = ${billId}`,
    )
    .map(({ by }) =>
      by === venue().adminId ? "holder" : by === venue().operatorId ? "waiter" : by,
    );
}

async function asks(billId: string) {
  const now = venue().clock.now().instant;
  return (await inTx(venue(), (tx) => readBillBalance(tx, billId, { now }))).outstanding;
}

/** The till's routes on a box whose records refuse every corrective. */
const refusingCorrectives = () =>
  venue().appWith({
    backend: new Proxy(venue().backend, {
      get(target, property) {
        const value: unknown = Reflect.get(target, property, target);
        if (typeof value !== "function") return value;
        if (property !== ("recordCorrection" satisfies keyof FiscalBackend))
          return value.bind(target) as unknown;
        return () => {
          throw new AppError("sale.correction_breakdown_invalid", {});
        };
      },
    }),
  });

const giveBackPath = (saleId: string) => `/api/transactions/${saleId}/give-back`;

/** The person's press for EUR 5.00 of the advance, sent to `app`, with no PIN unless `pin` says a
 * holder typed theirs; `needs` is what its preview says the person lacks. */
async function refund(
  advanceId: string,
  how: How,
  { app = venue().app, pin = false }: { app?: Hono; pin?: boolean } = {},
) {
  const way = how === "cash" ? "cash" : await tenderOf(advanceId);
  const { override, ...body } = await pressBody(advanceId, "5.00", way);
  const path = giveBackPath(advanceId);
  const shown = await send(app, venue().cookie, "POST", `${path}/preview`, body);
  const sent = pin ? { ...body, override } : body;
  const given = await send(app, venue().cookie, "POST", path, sent);
  return { needs: shown.json.needs, body, ...given };
}

/** EUR 5.00 of the advance back on its card, the filing refused after the money moved. */
async function refundedUnfiled(where: Where) {
  const bill = await printedBill(where, "reader");
  const { billId, advanceId } = bill;
  const given = await refund(advanceId, "reader", { app: refusingCorrectives() });
  expect(given.status, JSON.stringify(given.json)).toBe(200);
  expect(await steps.refundsOf(advanceId)).toEqual([{ appliedAmount: 500, state: "completed" }]);
  expect(await filed(billId, advanceId)).toEqual([]);
  return bill;
}

/** The box's background check, at `clock`. */
const sweepAt = (clock: TrustedClock) =>
  sweepInvoiceCorrections({ ...deps(), clock, cfg: venue().cfg }, clock.now().instant);

const notPermitted = (permission: string) => ({
  status: 403,
  json: { code: "authorization.not_permitted", params: { permission } },
});

/** EUR 5.00 of the advance asked back on its card, which the card company turned down only once the
 * press had ended: its correction stays open with nothing back. */
async function declinedLater() {
  const { billId, advanceId } = await printedBill("Counter", "reader");
  venue().card.scriptNextRefund({
    made: "failed",
    answer: { kind: "uncertain", reason: "timeout" },
  });
  expect((await refund(advanceId, "reader")).status).toBe(200);
  await recoverTenderRefunds({
    ...deps(),
    cfg: venue().cfg,
    refundProviderFor: (name) => venue().pool.get(name),
  });
  const [correction] = await steps.correctionsOf(advanceId);
  return { billId, advanceId, correctionId: correction!.id };
}

/** The session, on the second till, of another person who takes payments and no more. */
async function otherWaiter() {
  const token = await inTx(venue(), async (tx) => {
    const [person] = await seedPersons(tx, {
      displayName: `Bea ${randomUUID()}`,
      pinHash: fixturePinHash("5555"),
      role: "staff",
    });
    const { device2Id: deviceId } = venue();
    return (await loginWithPin(tx, { deviceId, personId: person!.id, pin: "5555" })).token;
  });
  return venue().cookie2.replace(/=[^;]+/, `=${token}`);
}

/** Closes the bill over Close without paying, every dish served, as the till does. */
async function closeUnpaid(billId: string) {
  const { app, cookie, db, adminId } = venue();
  db.run(
    sql`update working_order_lines set served_quantity = quantity where working_order_id = ${billId}`,
  );
  const path = closeWithoutPayingPath(billId);
  const read = await send(app, cookie, "GET", path);
  const request = await cancelBillRequest(db, billId, read.json.shown ?? "", {
    personId: adminId,
    pin: "1234",
  });
  return { read, ...(await send(app, cookie, "POST", path, { ...request, ending: "unpaid" })) };
}

/** Records that the bill's party left without paying. */
async function leftUnpaid(billId: string) {
  const { app, cookie, db, adminId } = venue();
  const partyId = partyOf(billId);
  const [party] = db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  );
  return send(app, cookie, "POST", `/api/parties/${partyId}/unpaid-departure`, {
    billId,
    expectedPartyRevision: party!.revision,
    reason: "Left without paying",
    override: { personId: adminId, pin: "1234" },
  });
}

const correcting = async (billId: string, advanceId: string) => ({
  code: "advance.correction_open",
  params: {
    workingOrderId: billId,
    saleId: advanceId,
    invoiceNumber: await numberOf(advanceId),
  },
});

it.each(["Counter", "table"] as const)(
  "%s: Close without paying waits while the refunded advance's filing is refused; the retry files both and the bill closes",
  async (where) => {
    const { billId, advanceId } = await refundedUnfiled(where);

    const refused = await closeUnpaid(billId);

    expect(refused.status, JSON.stringify(refused.json)).toBe(409);
    expect(refused.json).toEqual(await correcting(billId, advanceId));
    expect({ ...refused.read }).toEqual({ status: 409, json: refused.json });

    await steps.sweep();
    expect(await filed(billId, advanceId)).toEqual(BOTH);
    expect(await asks(billId)).toBe("54.50");
    const closed = await closeUnpaid(billId);
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    expect(closed.json.departures).toMatchObject([{ amount: "54.50" }]);
    expect(await filed(billId, advanceId)).toEqual(BOTH);
  },
);

it("Left unpaid waits while the refunded advance's filing is refused; the retry files both and the bill is paid", async () => {
  const { billId, advanceId } = await refundedUnfiled("table");

  const refused = await leftUnpaid(billId);

  expect(refused.status, JSON.stringify(refused.json)).toBe(409);
  expect(refused.json).toEqual(await correcting(billId, advanceId));

  await steps.sweep();
  expect(await filed(billId, advanceId)).toEqual(BOTH);
  expect((await cash(billId, "54.50")).status).toBe(200);
  expect(await asks(billId)).toBe("0.00");
});

it.each([
  ["Counter", "cash"],
  ["table", "cash"],
  ["Counter", "reader"],
] as const)(
  "%s, %s: a waiter refunds the advance of today's printed bill with no PIN, and both corrections name them",
  async (where, how) => {
    const { billId, advanceId } = await printedBill(where, how);

    const given = await refund(advanceId, how);

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(given.needs).toEqual([]);
    expect(await filed(billId, advanceId)).toEqual(BOTH);
    expect(await approvers(billId, advanceId)).toEqual(["waiter", "waiter", "waiter"]);
  },
);

it.each([
  ["cash", ["sale.refund", "sale.rectify"]],
  ["reader", ["sale.rectify"]],
] as const)(
  "%s: a ticket from an earlier trading day still asks for a holder of sale.rectify, whose PIN files both",
  async (how, rights) => {
    const { billId, advanceId } = await printedBill("table", how);
    const app = venue().appAt(await clockDayAfter(venue(), billId));

    const { status, json, needs } = await refund(advanceId, how, { app });

    expect({ status, json }).toEqual(notPermitted(rights[0]));
    expect(needs).toEqual(rights);
    expect(await steps.refundsOf(advanceId)).toEqual([]);

    const given = await refund(advanceId, how, { app, pin: true });
    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(await filed(billId, advanceId)).toEqual(BOTH);
    expect(await approvers(billId, advanceId)).toEqual(["holder", "holder", "holder"]);
  },
);

it("a refund approved before the ticket printed still asks another waiter for sale.rectify when sent again after", async () => {
  const { billId, advanceId } = await openBill("Counter", "cash");
  const { body } = await refund(advanceId, "cash", { pin: true });
  await issueOrderInvoice(deps(), venue().cfg, billId, venue().operatorId);

  const { status, json } = await steps.press(advanceId, body, await otherWaiter());

  expect({ status, json }).toEqual(notPermitted("sale.rectify"));
});

it("a waiter's press sent again by another waiter, after the bill is paid, answers the first and asks no PIN", async () => {
  const { billId, advanceId } = await printedBill("table", "cash");
  const first = await refund(advanceId, "cash");
  expect((await cash(billId, "54.50")).status).toBe(200);
  const again = await steps.press(advanceId, first.body, await otherWaiter());

  expect(again.status, JSON.stringify(again.json)).toBe(200);
  const [part] = first.json.parts as { correctionId: string }[];
  expect(again.json.parts).toMatchObject([
    { correctionId: part!.correctionId, cashGiven: "5.00", state: "completed" },
  ]);
  expect(await steps.refundsOf(advanceId)).toHaveLength(1);
  expect(await filed(billId, advanceId)).toEqual(BOTH);
});

it("an advance whose ticket has not printed still asks a waiter for sale.rectify", async () => {
  const { advanceId } = await openBill("table", "cash");

  const { status, json, needs } = await refund(advanceId, "cash");

  expect({ status, json }).toEqual(notPermitted("sale.rectify"));
  expect(needs).toEqual(["sale.rectify"]);
  expect((await refund(advanceId, "cash", { pin: true })).status).toBe(200);
  expect((await correctivesAgainst(advanceId)).length).toBe(1);
});

it.each([
  ["the same day", () => Promise.resolve(venue().clock)],
  ["on a later trading day", (billId: string) => clockDayAfter(venue(), billId)],
])("a waiter's card refund whose filing was refused files %s on their approval", async (_, at) => {
  const { billId, advanceId } = await refundedUnfiled("table");

  await sweepAt(await at(billId));

  expect(await filed(billId, advanceId)).toEqual(BOTH);
  expect(await approvers(billId, advanceId)).toEqual(["waiter", "waiter", "waiter"]);
});

it("a refund given back part on the card, then the rest in cash, files once, on the last part's approval", async () => {
  const { billId, advanceId, correctionId } = await declinedLater();
  const tenderId = await tenderOf(advanceId);

  const card = await send(
    venue().app,
    venue().cookie,
    "POST",
    `/api/transactions/${advanceId}/refunds`,
    {
      submissionId: randomUUID(),
      tenderId,
      appliedAmount: "3.00",
      tipAmount: "0.00",
      reason: "Sent back",
      invoiceCorrectionId: correctionId,
    },
  );
  expect(card.status, JSON.stringify(card.json)).toBe(200);
  await steps.sweep();
  expect(await filed(billId, advanceId)).toEqual([]);
  const rest = await send(
    venue().app,
    venue().cookie,
    "POST",
    `/api/invoice-corrections/${correctionId}/cash`,
    {
      submissionId: randomUUID(),
      amount: "2.00",
      tenderId,
      override: { personId: venue().adminId, pin: "1234" },
    },
  );

  expect(rest.status, JSON.stringify(rest.json)).toBe(200);
  expect(await filed(billId, advanceId)).toEqual(BOTH);
  expect(await approvers(billId, advanceId)).toEqual(["holder", "waiter", "waiter"]);
  await steps.sweep();
  expect(await filed(billId, advanceId)).toEqual(BOTH);
});

it("once staff reopen the bill, the refund's approval no longer files its correction on its own", async () => {
  const { billId, advanceId } = await refundedUnfiled("table");
  const [correction] = await venue()
    .db.select()
    .from(invoiceCorrections)
    .where(eq(invoiceCorrections.originalSaleId, advanceId));
  const approval = () => inTx(venue(), (tx) => approvalOfRefunds(tx, correction!));
  expect(await approval()).toMatchObject({ advanceCorrectionId: correction!.id });

  expect((await reopenInPlace(venue(), billId)).status).toBe(200);

  expect(await approval()).toBeUndefined();
});
