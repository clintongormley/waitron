import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { FiscalBackend } from "@waitron/fiscal";
import { loginWithPin } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError } from "@waitron/shared";
import { approvalOfRefunds } from "./advance-reopening.js";
import { readBillBalance } from "./bill-balance.js";
import type { CloseDeferredRequest } from "./deferred-close-types.js";
import { sweepInvoiceCorrections } from "./invoice-correction-alerts.js";
import { readCorrectionRow } from "./invoice-correction-legs.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send, statusOf, strandedPending, type Answer } from "./testing/bill-venue.js";
import {
  cancelBillOnTill,
  cancelBillRequest,
  closeWithoutPayingPath,
} from "./testing/cancel-bill.js";
import { clockAt, deferredCloseKit, RECIPIENT } from "./testing/deferred-close-fixture.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { clockDayAfter } from "./testing/later-sale-date-fixture.js";
import { placeOrder, setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import {
  billRevisionOf,
  printed,
  reopenInPlace,
  revisionOf,
} from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { parkOrder } from "./working-order-open.js";
import "./errors.js";

// Refund on an advance whose bill's final ticket is printed and not fully paid, against a venue
// that files real Veri*Factu records: EUR 71.50 of dishes with a EUR 22.00 advance taken off. The
// signed-in person takes payments and may not correct receipts.
let advanceVenue: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles
      set capabilities = json_insert(capabilities, '$[#]', 'print-receipt', '$[#]', 'close-deferred')
      where name = 'Counter till'`);
  },
});

const venue = () => advanceVenue.venue;
const {
  seated,
  advance,
  cardDeposit,
  cash,
  restId,
  previewGiveBack,
  giveBack,
  pressBody,
  press,
  viewOf,
  tenderOf,
  refundsOf,
  correctionsOf,
  correctivesAgainst,
  filedAs,
  numberOf,
  integrityIssues,
  sweep,
  readCorrection,
  fileNow,
} = advanceBills(() => advanceVenue);

type Where = "Counter" | "table";
type How = "cash" | "manual" | "reader";
const DISHES = ["Burger", "Salad", "Bottle of wine", "Bottle of wine"] as const;
const BOTH = ["advance R5 S 17.00", "ticket R5 S 54.50"];
const UNANSWERED = { kind: "uncertain", reason: "timeout" } as const;
const HOLDER = () => ({ personId: venue().adminId, pin: "1234" });

const deps = () => ({
  db: venue().db,
  backend: venue().backend,
  clock: venue().clock,
  admission: testTradingAdmission(),
  cfg: venue().cfg,
  refundProviderFor: (name: string) => venue().pool.get(name),
});

/** The answer `sent` gets, once it is checked to have succeeded. */
async function ok<A extends Answer>(sent: Promise<A>): Promise<A> {
  const answer = await sent;
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer;
}

const partyOf = (billId: string) =>
  venue().db.all<{ partyId: string | null }>(
    sql`select party_id as partyId from working_orders where id = ${billId}`,
  )[0]!.partyId;

async function openBill(where: Where): Promise<string> {
  if (where === "table") return seated(...DISHES);
  const id = randomUUID();
  const { cfg, zoneId, operatorId } = venue();
  await parkOrder(deps(), cfg, {
    id,
    lines: DISHES.map((name) => ({ menuItemId: advanceVenue.offerFor(name), quantity: "1" })),
    zoneId,
    operatorId,
  });
  await placeOrder(deps(), cfg, id, operatorId);
  return id;
}

async function printTicket(billId: string): Promise<void> {
  const partyId = partyOf(billId);
  if (partyId === null) await issueOrderInvoice(deps(), venue().cfg, billId, venue().operatorId);
  else await printed(venue(), { partyId, tabId: billId });
}

/** The bill printed with its EUR 22.00 advance taken off, asking EUR 49.50. */
async function printedBill(where: Where, how: How = "cash") {
  const billId = await openBill(where);
  const advanceId =
    how === "cash" ? await advance(billId, "22.00") : await cardDeposit(billId, "22.00", how);
  await printTicket(billId);
  expect(await figures(billId)).toEqual({ asks: "49.50", kept: 2200, declared: 7150 });
  return { billId, advanceId };
}

/** The signed-in person's press for `amount` of the advance, sent to `app`, with no PIN unless `pin`
 * says a holder typed theirs; `needs` is what its preview says the person lacks. */
async function refund(
  advanceId: string,
  amount: string,
  how: How = "cash",
  { app = venue().app, pin = false }: { app?: Hono; pin?: boolean } = {},
) {
  const way = how === "cash" ? "cash" : await tenderOf(advanceId);
  const { override, ...asked } = await pressBody(advanceId, amount, way);
  const body = { ...asked, ...(how === "manual" ? { manualConfirmed: true } : {}) };
  const path = `/api/transactions/${advanceId}/give-back`;
  const shown = await send(app, venue().cookie, "POST", `${path}/preview`, asked);
  const sent = pin ? { ...body, override } : body;
  const given = await send(app, venue().cookie, "POST", path, sent);
  return { needs: shown.json.needs, body, ...given };
}

/** The bill's ticket and advances, then every corrective against one of them. */
async function salesOf(billId: string) {
  const own = venue().db.all<{ id: string; was: string }>(sql`
    select id, 'ticket' as was from sales where working_order_id = ${billId}
    union all select advance_sale_id, 'advance' from bill_advances where working_order_id = ${billId}`);
  const correctives = (
    await Promise.all(
      own.map(async (sale) =>
        (await correctivesAgainst(sale.id)).map((row) => ({ ...row, of: sale })),
      ),
    )
  ).flat();
  return { own, correctives: correctives.sort((one, other) => one.number - other.number) };
}

/** What the bill asks, and in cents what its payments still hold and what its receipts declare. */
async function figures(billId: string) {
  const { own, correctives } = await salesOf(billId);
  const ids = sql.join(
    [...own, ...correctives].map(({ id }) => sql`${id}`),
    sql`, `,
  );
  const [money] = venue().db.all<{ kept: number; declared: number }>(sql`
    select (select coalesce(sum(applied), 0) from bill_payments
             where working_order_id = ${billId} and state = 'received')
         - (select coalesce(sum(r.applied_amount), 0) from refunds r
              join tenders t on t.id = r.tender_id
             where r.state = 'completed' and t.sale_id in (${ids})) as kept,
           (select sum(total) from sales where id in (${ids})) as declared`);
  const { outstanding } = await inTx(venue(), (tx) =>
    readBillBalance(tx, billId, { now: venue().clock.now().instant }),
  );
  return { asks: outstanding, ...money! };
}

/** The correctives of the bill's receipts in the order they were filed: the receipt each corrects,
 * its kind and the total it files. Each names its receipt's version until then. */
async function filed(billId: string): Promise<string[]> {
  const { correctives } = await salesOf(billId);
  const rows: string[] = [];
  const version = new Map<string, string>();
  for (const { id, of } of correctives) {
    const { kind, total, names } = await filedAs(id);
    expect(names).toEqual([version.get(of.id) ?? (await numberOf(of.id))]);
    version.set(of.id, await numberOf(id));
    rows.push(`${of.was} ${kind} ${total}`);
  }
  return rows;
}

/** Who approved each corrective of the bill's advance, then of its ticket, then each reopening. */
async function approvers(billId: string, advanceId: string) {
  const own = await restId(billId);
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

function openAlerts(saleId: string): string[] {
  const open = sql`select code from incidents where sale_id = ${saleId} and acknowledged_at is null`;
  return venue()
    .db.all<{ code: string }>(open)
    .map(({ code }) => code);
}

const drawerJobs = () =>
  venue().db.all(sql`select id from print_jobs where kind = 'drawer'`).length;

const reopenings = (billId: string) =>
  venue().db.all<{ closed: number }>(
    sql`select closed_at is not null as closed from bill_reopenings where working_order_id = ${billId}`,
  );

const notPermitted = (permission: string) => ({
  status: 403,
  json: { code: "authorization.not_permitted", params: { permission } },
});

/** The till's routes on a box whose records refuse the second corrective asked of them, which is
 * the ticket's, reading `clock`. */
function refusingTheTicket(clock = venue().clock) {
  let asked = 0;
  const backend = new Proxy(venue().backend, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target);
      if (typeof value !== "function") return value;
      if (property !== "recordCorrection") return value.bind(target) as unknown;
      return (...args: Parameters<FiscalBackend["recordCorrection"]>) => {
        asked += 1;
        if (asked === 2) throw new AppError("sale.correction_breakdown_invalid", {});
        return target.recordCorrection(...args);
      };
    },
  });
  return venue().appWith({ backend, clock });
}

/** EUR 5.00 of the advance back on its card, the filing refused after the money moved; pressed with
 * the box's clock `behind` milliseconds before the ticket's time when given. */
async function refundedUnfiled(where: Where, behind?: number) {
  const bill = await printedBill(where, "reader");
  const [ticket] = venue().db.all<{ at: string }>(
    sql`select issued_at as at from sales where working_order_id = ${bill.billId}`,
  );
  const clock = behind === undefined ? undefined : clockAt(Date.parse(ticket!.at) - behind);
  const app = refusingTheTicket(clock);
  const given = await ok(refund(bill.advanceId, "5.00", "reader", { app }));
  expect(await refundsOf(bill.advanceId)).toEqual([{ appliedAmount: 500, state: "completed" }]);
  expect(await filed(bill.billId)).toEqual([]);
  expect(reopenings(bill.billId)).toEqual([]);
  return { ...bill, given };
}

/** `amount` of the advance asked back on its card, turned down only once the press had ended. */
async function declinedLate(advanceId: string, ask: () => Promise<Answer>) {
  venue().card.scriptNextRefund({ made: "failed", answer: UNANSWERED });
  await ok(ask());
  await recoverTenderRefunds(deps());
  const declined = (await refundsOf(advanceId)).filter(({ state }) => state === "failed");
  expect(declined).toHaveLength(1);
}

/** EUR 5.00 of a printed bill's advance under a correction a holder opened with no money moved, and
 * the refund of a `part` of it, the holder's PIN typed for cash. */
async function openedForParts(how: "reader" | "cash") {
  const bill = await printedBill("table", how);
  const { advanceId } = bill;
  const { app, cookie } = venue();
  const tenderId = await tenderOf(advanceId);
  const way = how === "cash" ? how : tenderId;
  const { reasonId, override } = await pressBody(advanceId, "5.00", way);
  const expectedSplit = await previewedSplit(venue(), advanceId, { gross: "5.00" });
  const ask = { submissionId: randomUUID(), gross: "5.00", reasonId, expectedSplit, override };
  const invoiceCorrectionId = await openedCorrection(venue(), advanceId, ask, cookie);
  const part = (amount: string) => {
    const card = { tenderId, appliedAmount: amount, tipAmount: "0.00", reason: "Sent back" };
    const [path, asked] =
      how === "cash"
        ? [`invoice-corrections/${invoiceCorrectionId}/cash`, { amount, override }]
        : [`transactions/${advanceId}/refunds`, { invoiceCorrectionId, ...card }];
    return send(app, cookie, "POST", `/api/${path}`, { submissionId: randomUUID(), ...asked });
  };
  return { ...bill, part };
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
  const { app, cookie, db } = venue();
  db.run(
    sql`update working_order_lines set served_quantity = quantity where working_order_id = ${billId}`,
  );
  const path = closeWithoutPayingPath(billId);
  const read = await send(app, cookie, "GET", path);
  const request = await cancelBillRequest(db, billId, read.json.shown ?? "", HOLDER());
  return { read, ...(await send(app, cookie, "POST", path, { ...request, ending: "unpaid" })) };
}

/** Records that the bill's party left without paying. */
function leftUnpaid(billId: string) {
  const partyId = partyOf(billId)!;
  return send(venue().app, venue().cookie, "POST", `/api/parties/${partyId}/unpaid-departure`, {
    billId,
    expectedPartyRevision: revisionOf(venue(), partyId),
    reason: "Left without paying",
    override: HOLDER(),
  });
}

async function payLater(billId: string) {
  const kit = deferredCloseKit(venue(), venue().zoneId);
  const request = await kit.requestFor(billId, "71.50", partyOf(billId), { partyFinish: null });
  const body: Partial<CloseDeferredRequest> = { ...request };
  delete body.id;
  const path = `/api/working-orders/${billId}/close-deferred`;
  return send(venue().app, venue().cookie, "POST", path, body);
}

describe("a waiter's refund of an advance its unpaid printed bill took off", () => {
  it.each([
    ["Counter", "cash", [], "waiter"],
    ["Counter", "manual", ["sale.refund"], "holder"],
    ["table", "reader", [], "waiter"],
  ] as const)(
    "%s, %s: 5.00 of 22.00 asks only the refund's own right %j, corrects the advance to 17.00 and the ticket to 54.50, and the bill asks and settles for that",
    async (where, how, needs, by) => {
      const { billId, advanceId } = await printedBill(where, how);

      const given = await ok(refund(advanceId, "5.00", how, { pin: by === "holder" }));
      expect(given.needs).toEqual(needs);
      expect(given.json).toMatchObject({
        parts: [{ kind: "correction", amount: "5.00", state: "completed" }],
      });
      expect(await filed(billId)).toEqual(BOTH);
      expect(await approvers(billId, advanceId)).toEqual([by, by, by]);
      expect(await figures(billId)).toEqual({ asks: "54.50", kept: 1700, declared: 7150 });
      expect(await statusOf(venue(), billId)).toBe("placed");
      expect(reopenings(billId)).toEqual([{ closed: 1 }]);

      await ok(cash(billId, "54.50"));
      expect(await statusOf(venue(), billId)).toBe("settled");
      expect(await filed(billId)).toEqual(BOTH);
      expect(await figures(billId)).toEqual({ asks: "0.00", kept: 7150, declared: 7150 });
      expect(await integrityIssues()).toEqual([]);
    },
  );

  it("the whole advance back corrects it to zero and the ticket to 71.50; Cancel order then leaves every receipt at zero", async () => {
    const { billId, advanceId } = await printedBill("Counter");

    await ok(refund(advanceId, "22.00"));

    expect(await filed(billId)).toEqual(["advance R5 I -22.00", "ticket R5 S 71.50"]);
    expect(await figures(billId)).toEqual({ asks: "71.50", kept: 0, declared: 7150 });
    await ok(cancelBillOnTill(venue(), billId, { override: HOLDER() }));
    expect(await figures(billId)).toMatchObject({ kept: 0, declared: 0 });
    expect(await integrityIssues()).toEqual([]);
  });

  it("two advances on a part-paid ticket: each refund, a second of the same advance too, corrects its own advance and the ticket again", async () => {
    const billId = await openBill("table");
    const first = await advance(billId, "22.00");
    const second = await advance(billId, "10.00");
    await printTicket(billId);
    await ok(cash(billId, "15.00"));

    await ok(refund(first, "5.00"));
    expect(await figures(billId)).toEqual({ asks: "29.50", kept: 4200, declared: 7150 });
    await ok(refund(second, "10.00"));
    expect(await figures(billId)).toEqual({ asks: "39.50", kept: 3200, declared: 7150 });
    await ok(refund(first, "2.00"));

    expect(await filed(billId)).toEqual([
      "advance R5 S 17.00",
      "ticket R5 S 44.50",
      "advance R5 I -10.00",
      "ticket R5 S 54.50",
      "advance R5 S 15.00",
      "ticket R5 S 56.50",
    ]);
    expect(await figures(billId)).toEqual({ asks: "41.50", kept: 3000, declared: 7150 });
    await ok(cash(billId, "41.50"));
    expect(await figures(billId)).toEqual({ asks: "0.00", kept: 7150, declared: 7150 });
  });

  it("goodwill of 55.00 once it is paid, more than the ticket's own 54.50, is given back as previewed", async () => {
    const { billId, advanceId } = await printedBill("table");
    await ok(refund(advanceId, "5.00"));
    await ok(cash(billId, "54.50"));

    await giveBack(await restId(billId), "55.00");

    expect(await figures(billId)).toMatchObject({ kept: 1650, declared: 1650 });
  });

  it("the same press sent twice at once and again later gives one refund and files once", async () => {
    const { billId, advanceId } = await printedBill("table");
    const body = await pressBody(advanceId, "5.00");

    await Promise.all([ok(press(advanceId, body)), ok(press(advanceId, body))]);
    await ok(press(advanceId, body));

    expect(await refundsOf(advanceId)).toEqual([{ appliedAmount: 500, state: "completed" }]);
    expect(await filed(billId)).toEqual(BOTH);
  });

  it("sent again by another waiter, after the bill is paid, answers the first and asks no PIN", async () => {
    const { billId, advanceId } = await printedBill("table");
    const first = await refund(advanceId, "5.00");
    await ok(cash(billId, "54.50"));

    const again = await ok(press(advanceId, first.body, await otherWaiter()));
    const [part] = first.json.parts as { correctionId: string }[];
    expect(again.json.parts).toMatchObject([
      { correctionId: part!.correctionId, cashGiven: "5.00", state: "completed" },
    ]);
    expect(await refundsOf(advanceId)).toHaveLength(1);
    expect(await filed(billId)).toEqual(BOTH);
  });
});

/** The bill's one advance, EUR 22.00 paid as `how` says; its sale's id. */
async function advancePaid(billId: string, how: Record<string, unknown>): Promise<string> {
  await ok(cash(billId, "22.00", { ownReceipt: true, ...how }));
  return (await salesOf(billId)).own.find(({ was }) => was === "advance")!.id;
}

it.each([
  ["advance", ["advance R1 S 17.00", "ticket R5 S 54.50"]],
  ["ticket", ["advance R5 S 17.00", "ticket R1 S 54.50"]],
])(
  "with a full invoice for the %s, both are corrected and the bill asks 54.50",
  async (full, correctives) => {
    const billId = await openBill("table");
    const choice = { invoiceType: "F1" as const, recipient: RECIPIENT };
    const advanceId = await advancePaid(billId, full === "advance" ? { invoice: choice } : {});
    if (full === "ticket")
      await setOrderInvoiceChoice(venue().db, venue().backend, venue().cfg, billId, {
        revision: await billRevisionOf(venue(), billId),
        ...choice,
      });
    await printTicket(billId);

    await ok(refund(advanceId, "5.00"));
    // Each kind of corrective is numbered in its own series.
    expect((await filed(billId)).sort()).toEqual(correctives);
    expect(await figures(billId)).toEqual({ asks: "54.50", kept: 1700, declared: 7150 });
    expect(await integrityIssues()).toEqual([]);
  },
);

it("a tip on the advance stays given while the bill's money goes back", async () => {
  const billId = await openBill("Counter");
  const card = { method: "card", entry: "reader", tendered: undefined };
  const advanceId = await advancePaid(billId, { ...card, addedTip: "2.00", tip: "2.00" });
  await printTicket(billId);

  await ok(refund(advanceId, "22.00", "reader"));

  expect(await filed(billId)).toEqual(["advance R5 I -22.00", "ticket R5 S 71.50"]);
  expect(await figures(billId)).toEqual({ asks: "71.50", kept: 0, declared: 7150 });
  expect(
    venue().db.all(sql`select tip_amount as tip from refunds where sale_id = ${advanceId}`),
  ).toEqual([{ tip: 0 }]);
});

it("a tip on the advance can still be refunded once its bill is put on Defer payment, and nothing else can", async () => {
  const billId = await openBill("table");
  const card = { method: "card", entry: "reader", tendered: undefined };
  const advanceId = await advancePaid(billId, { ...card, addedTip: "2.00", tip: "2.00" });
  await printTicket(billId);
  await ok(payLater(billId));

  const { choices } = await viewOf(advanceId);
  const taken = { available: false, reason: { code: "advance.taken_off_final_invoice" } };
  expect(choices).toMatchObject({ dishes: taken, goodwill: taken, extra: { available: true } });
  const way = await tenderOf(advanceId);
  await ok(press(advanceId, await pressBody(advanceId, "2.00", way, { purpose: "extra" })));

  expect(
    venue().db.all(
      sql`select applied_amount as money, tip_amount as tip, state from refunds where sale_id = ${advanceId}`,
    ),
  ).toEqual([{ money: 0, tip: 200, state: "completed" }]);
  expect(await filed(billId)).toEqual([]);
});

describe("when sale.rectify is asked", () => {
  it.each([
    ["cash", ["sale.refund", "sale.rectify"]],
    ["reader", ["sale.rectify"]],
  ] as const)(
    "%s: for a ticket from an earlier trading day, and a holder's PIN files both",
    async (how, rights) => {
      const { billId, advanceId } = await printedBill("table", how);
      const app = venue().appAt(await clockDayAfter(venue(), billId));

      const { status, json, needs } = await refund(advanceId, "5.00", how, { app });

      expect({ status, json }).toEqual(notPermitted(rights[0]));
      expect(needs).toEqual(rights);
      expect(await refundsOf(advanceId)).toEqual([]);

      await ok(refund(advanceId, "5.00", how, { app, pin: true }));
      expect(await approvers(billId, advanceId)).toEqual(["holder", "holder", "holder"]);
      expect(await figures(billId)).toEqual({ asks: "54.50", kept: 1700, declared: 7150 });
    },
  );

  it("for a reader refund pressed as the trading day changes, before any money moves", async () => {
    const { billId, advanceId } = await printedBill("table", "reader");
    const later = await clockDayAfter(venue(), billId);
    /** The till's routes on a clock that passes the change of day after the press's first reading. */
    const crossing = () => {
      let readings = 0;
      return venue().appWith({
        clock: { ...venue().clock, now: () => (readings++ > 0 ? later : venue().clock).now() },
      });
    };
    const { override, ...body } = await pressBody(advanceId, "5.00", await tenderOf(advanceId));
    const path = `/api/transactions/${advanceId}/give-back`;

    const refused = await send(crossing(), venue().cookie, "POST", path, body);

    expect({ ...refused }).toEqual(notPermitted("sale.rectify"));
    expect(await refundsOf(advanceId)).toEqual([]);
    expect(await correctionsOf(advanceId)).toEqual([]);
    await ok(send(crossing(), venue().cookie, "POST", path, { ...body, override }));
    expect(await approvers(billId, advanceId)).toEqual(["holder", "holder", "holder"]);
  });

  it("before the ticket prints, when a holder's PIN files one correction and reopens nothing", async () => {
    const billId = await openBill("table");
    const advanceId = await advance(billId, "22.00");

    const { status, json, needs } = await refund(advanceId, "5.00");

    expect({ status, json }).toEqual(notPermitted("sale.rectify"));
    expect(needs).toEqual(["sale.rectify"]);
    await ok(refund(advanceId, "5.00", "cash", { pin: true }));
    expect(await filed(billId)).toEqual(["advance R5 S 17.00"]);
    expect(reopenings(billId)).toEqual([]);
    await printTicket(billId);
    expect(await figures(billId)).toEqual({ asks: "54.50", kept: 1700, declared: 7150 });
  });

  it("of another waiter sending again, once the ticket is printed, a refund approved before", async () => {
    const billId = await openBill("Counter");
    const advanceId = await advance(billId, "22.00");
    const { body } = await refund(advanceId, "5.00", "cash", { pin: true });
    await printTicket(billId);

    const { status, json } = await press(advanceId, body, await otherWaiter());

    expect({ status, json }).toEqual(notPermitted("sale.rectify"));
  });
});

describe("a reader refund that does not go through at once", () => {
  it("declined files nothing, logs no error and leaves the bill asking 49.50", async () => {
    const { billId, advanceId } = await printedBill("table", "reader");
    venue().card.scriptNextRefund({ made: "failed", answer: "made" });
    const errors: string[] = [];
    const app = venue().appWith({ log: (level, code) => level === "error" && errors.push(code) });

    const given = await ok(refund(advanceId, "5.00", "reader", { app }));
    expect(given.json).toMatchObject({ parts: [{ state: "failed" }] });
    expect(errors).toEqual([]);
    expect(await filed(billId)).toEqual([]);
    expect(reopenings(billId)).toEqual([]);
    expect(await figures(billId)).toEqual({ asks: "49.50", kept: 2200, declared: 7150 });
  });

  it.each([
    ["completed", BOTH, { asks: "54.50", kept: 1700, declared: 7150 }],
    ["failed", [], { asks: "49.50", kept: 2200, declared: 7150 }],
  ] as const)(
    "unanswered holds the bill's payment, and after a late %s answer the bill is paid in full",
    async (made, correctives, money) => {
      const { billId, advanceId } = await printedBill("Counter", "reader");
      venue().card.scriptNextRefund({ made, answer: UNANSWERED });

      const given = await refund(advanceId, "5.00", "reader");

      expect(given.json).toMatchObject({ parts: [{ state: "pending" }] });
      expect(await filed(billId)).toEqual([]);
      const held = await cash(billId, "49.50");
      expect([held.status, held.json.code]).toEqual([409, "bill.refund_in_progress"]);

      await recoverTenderRefunds(deps());
      await sweep();

      expect(await filed(billId)).toEqual(correctives);
      expect(await figures(billId)).toEqual(money);
      await ok(press(advanceId, given.body));
      expect(await refundsOf(advanceId)).toEqual([{ appliedAmount: 500, state: made }]);
      expect(await filed(billId)).toEqual(correctives);
      await ok(cash(billId, money.asks));
      expect(await figures(billId)).toEqual({ asks: "0.00", kept: 7150, declared: 7150 });
    },
  );

  it("declined late, leaves a later refund of the bill's other advance free to file both", async () => {
    const billId = await openBill("table");
    const first = await cardDeposit(billId, "22.00", "reader");
    const second = await cardDeposit(billId, "10.00", "reader");
    await printTicket(billId);
    await declinedLate(first, () => refund(first, "5.00", "reader"));

    await ok(refund(second, "4.00", "reader"));

    expect(await filed(billId)).toEqual(["advance R5 S 6.00", "ticket R5 S 43.50"]);
    expect(await figures(billId)).toEqual({ asks: "43.50", kept: 2800, declared: 7150 });
    await ok(cash(billId, "43.50"));
  });

  // No press leaves this state: its one refund is for the whole correction.
  it("declined late, is recorded and leaves open a correction some of whose money is back", async () => {
    const { advanceId, part } = await openedForParts("reader");
    await ok(part("3.00"));

    await declinedLate(advanceId, () => part("2.00"));

    expect(await correctionsOf(advanceId)).toMatchObject([{ state: "open" }]);
  });
});

it("a payment begun on the bill once the correction is open refuses the refund before the card company is asked", async () => {
  const { billId, advanceId, part } = await openedForParts("reader");
  await strandedPending(venue(), billId, 1000);
  const sends = venue().card.refundCalls.length;

  const { status, json } = await part("5.00");

  expect([status, json.code]).toEqual([409, "order.payment_in_flight"]);
  expect(await refundsOf(advanceId)).toEqual([]);
  expect(venue().card.refundCalls).toHaveLength(sends);
});

it.each(["reader", "cash"] as const)(
  "%s: a holder's correction given back in two parts files both on the holder's approval, and the bill is paid 54.50",
  async (how) => {
    const { billId, advanceId, part } = await openedForParts(how);

    await ok(part("3.00"));
    expect(await filed(billId)).toEqual([]);
    await ok(part("2.00"));
    expect(await filed(billId)).toEqual(BOTH);
    expect(await approvers(billId, advanceId)).toEqual(["holder", "holder", "holder"]);
    await ok(cash(billId, "54.50"));
    expect(await figures(billId)).toEqual({ asks: "0.00", kept: 7150, declared: 7150 });
  },
);

describe("a refused filing of the ticket's correction", () => {
  it("on a cash refund undoes everything: no money, no correction, no reopening, no drawer", async () => {
    const { billId, advanceId } = await printedBill("table");
    const drawers = drawerJobs();

    const given = await refund(advanceId, "5.00", "cash", { app: refusingTheTicket() });

    expect(given.json).toMatchObject({ code: "sale.correction_breakdown_invalid" });
    expect(await refundsOf(advanceId)).toEqual([]);
    expect(await correctionsOf(advanceId)).toEqual([]);
    expect(await filed(billId)).toEqual([]);
    expect(reopenings(billId)).toEqual([]);
    expect(drawerJobs()).toBe(drawers);
    expect(await figures(billId)).toEqual({ asks: "49.50", kept: 2200, declared: 7150 });
  });

  it("after a reader refund holds the bill's payment and raises an alert; the retry files both, once", async () => {
    const { billId, advanceId } = await refundedUnfiled("Counter");
    expect(openAlerts(advanceId)).toEqual(["invoice_correction.filing_refused"]);
    const paid = await cash(billId, "49.50");
    expect([paid.status, paid.json.code]).toEqual([409, "advance.correction_open"]);

    await sweep();

    expect(await filed(billId)).toEqual(BOTH);
    expect(await refundsOf(advanceId)).toEqual([{ appliedAmount: 500, state: "completed" }]);
    expect(openAlerts(advanceId)).toEqual([]);
    expect(await figures(billId)).toEqual({ asks: "54.50", kept: 1700, declared: 7150 });
  });

  it.each([
    ["amount", {}, {}, "20.00"],
    ["share", { kind: "share", shareOf: 1 }, { kind: "share", shareOf: 2 }, "24.75"],
  ])(
    "refuses a reader payment by %s that covers the bill before the card is asked, and takes a part",
    async (_, whole, half, part) => {
      const { billId } = await refundedUnfiled("table");
      const card = { method: "card", entry: "reader", tendered: undefined };
      const pay = (amount: string, ask: { kind?: string }) =>
        cash(billId, amount, { ...card, ...ask, ...(ask.kind && { amount: undefined }) });
      const { collectCalls } = venue().card;
      const asked = collectCalls.length;

      const { status, json } = await pay("49.50", whole);

      expect([status, json.code]).toEqual([409, "advance.correction_open"]);
      expect(collectCalls).toHaveLength(asked);
      await ok(pay(part, half));
      expect(collectCalls).toHaveLength(asked + 1);
      await sweep();
      expect(await filed(billId)).toEqual(BOTH);
      const rest = (54.5 - Number(part)).toFixed(2);
      await ok(pay(rest, {}));
      expect(await figures(billId)).toEqual({ asks: "0.00", kept: 7150, declared: 7150 });
    },
  );

  describe("asked before staff charge a card on a separate terminal", () => {
    const card = { method: "card", entry: "manual", tendered: undefined };
    const share = (shareOf: number) => ({ kind: "share", shareOf });
    const amount = (asked: string) => ({ kind: "contribution", amount: asked });
    const check = (billId: string, ask: object) =>
      send(venue().app, venue().cookie, "POST", `/api/working-orders/${billId}/payments/preview`, {
        method: "card",
        ...ask,
      });
    const refusal = async (billId: string, advanceId: string) => ({
      status: 409,
      json: {
        code: "advance.correction_open",
        params: {
          workingOrderId: billId,
          saleId: advanceId,
          invoiceNumber: await numberOf(advanceId),
        },
      },
    });

    it.each([
      ["the whole amount", amount("49.50")],
      ["one share for the whole bill", share(1)],
    ])("refuses %s, and takes it at the new amount once both are filed", async (_, whole) => {
      const { billId, advanceId } = await refundedUnfiled("table");

      expect(await check(billId, whole)).toMatchObject(await refusal(billId, advanceId));

      await sweep();
      expect(await filed(billId)).toEqual(BOTH);
      expect((await ok(check(billId, share(1)))).json).toMatchObject({ applied: "54.50" });
    });

    it("allows a part, and then refuses the last share", async () => {
      const { billId, advanceId } = await refundedUnfiled("table");
      expect((await ok(check(billId, amount("20.00")))).json).toMatchObject({ applied: "20.00" });
      expect((await ok(check(billId, share(2)))).json).toMatchObject({ applied: "24.75" });
      await ok(cash(billId, "24.75", card));

      expect(await check(billId, share(1))).toMatchObject(await refusal(billId, advanceId));
    });

    it("allows the whole of a bill staff have reopened, and of one with no correction waiting", async () => {
      const { billId } = await refundedUnfiled("table");
      await ok(reopenInPlace(venue(), billId));
      const { billId: untouched } = await printedBill("table");

      expect((await ok(check(billId, share(1)))).json).toMatchObject({ applied: "54.50" });
      expect((await ok(check(untouched, share(1)))).json).toMatchObject({ applied: "49.50" });
    });

    it("still records a card already charged for the rest while another reader holds a part", async () => {
      const { billId } = await refundedUnfiled("table");
      await strandedPending(venue(), billId, 1000);

      const { json } = await ok(cash(billId, "39.50", card));

      expect(json).toMatchObject({ outcome: "received" });
      expect(await statusOf(venue(), billId)).toBe("placed");
    });
  });

  it.each([
    ["Counter", "Close without paying", closeUnpaid],
    ["table", "Left unpaid", leftUnpaid],
    ["Counter", "Pay later", payLater],
    ["table", "Pay later", payLater],
  ] as const)(
    "%s: %s waits for it; File now files both and the bill asks 54.50",
    async (where, _, end) => {
      const { billId, advanceId } = await refundedUnfiled(where);

      const { status, json, ...rest } = await end(billId);

      const invoiceNumber = await numberOf(advanceId);
      const params = { workingOrderId: billId, saleId: advanceId, invoiceNumber };
      const correcting = { status: 409, json: { code: "advance.correction_open", params } };
      expect({ status, json }).toEqual(correcting);
      if (end === closeUnpaid) expect(rest).toMatchObject({ read: correcting });
      const { id } = (await correctionsOf(advanceId))[0]!;
      const now = (await readCorrection(id)).json.fileNow as { vatBreakdown: unknown };
      await ok(fileNow(id, now.vatBreakdown));
      expect(await filed(billId)).toEqual(BOTH);
      expect(await figures(billId)).toEqual({ asks: "54.50", kept: 1700, declared: 7150 });
      if (end !== closeUnpaid) return;

      const closed = await closeUnpaid(billId);
      const shown = { paid: "17.00", unpaid: "54.50", served: { total: "71.50" } };
      expect(closed.read.json).toMatchObject(shown);
      expect(closed.status, JSON.stringify(closed.json)).toBe(200);
      expect(closed.json.departures).toMatchObject([{ amount: "54.50" }]);
      expect(await filed(billId)).toEqual(BOTH);
    },
  );

  it.each([
    ["", undefined],
    [", pressed after the box's clock stepped back to before the ticket's time", 1000],
  ] as const)(
    "files on a later trading day on the waiter's own approval, and another waiter may send it again%s",
    async (_, behind) => {
      const { billId, advanceId, given } = await refundedUnfiled("table", behind);
      expect(given.needs).toEqual([]);
      await ok(press(advanceId, given.body, await otherWaiter()));
      const clock = await clockDayAfter(venue(), billId);

      await sweepInvoiceCorrections({ ...deps(), clock }, clock.now().instant);

      expect(await approvers(billId, advanceId)).toEqual(["waiter", "waiter", "waiter"]);
      expect(await figures(billId)).toEqual({ asks: "54.50", kept: 1700, declared: 7150 });
    },
  );

  it("no longer files on the refund's approval alone once staff reopen the bill, whose payment by reader files both", async () => {
    const { billId, advanceId } = await refundedUnfiled("table");
    const { id } = (await correctionsOf(advanceId))[0]!;
    const approval = () =>
      inTx(venue(), async (tx) => approvalOfRefunds(tx, await readCorrectionRow(tx, id)));
    expect(await approval()).toMatchObject({ advanceCorrectionId: id });

    await ok(reopenInPlace(venue(), billId));

    expect(await approval()).toBeUndefined();
    const card = { method: "card", entry: "reader", tendered: undefined };
    await ok(cash(billId, "54.50", card));
    expect(await filed(billId)).toEqual(BOTH);
  });
});

describe("what refuses the refund", () => {
  const goodwill = (saleId: string) =>
    previewGiveBack(saleId, { purpose: "goodwill", amount: "5.00" });

  it("money still moving on the ticket makes it wait", async () => {
    const { billId, advanceId } = await printedBill("table");
    await strandedPending(venue(), billId, 1000);

    const waits = await goodwill(advanceId);

    const { choices } = await viewOf(advanceId);
    expect([waits.status, waits.json.code, choices.goodwill]).toEqual([
      409,
      "order.payment_in_flight",
      { available: false, reason: { code: "order.payment_in_flight", params: expect.anything() } },
    ]);
  });

  it.each([
    ["fully paid", (billId: string) => cash(billId, "49.50")],
    ["left unpaid", closeUnpaid],
    ["put on Defer payment", payLater],
  ] as const)("a bill %s refuses it, filing nothing", async (_, end) => {
    const { billId, advanceId } = await printedBill("table");
    await ok(end(billId));

    const refused = await goodwill(advanceId);

    expect([refused.status, refused.json.code]).toEqual([409, "advance.taken_off_final_invoice"]);
    expect((await viewOf(advanceId)).choices.goodwill).toMatchObject({
      available: false,
      reason: { code: "advance.taken_off_final_invoice" },
    });
    expect(await filed(billId)).toEqual([]);
  });
});
