import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { raiseCorrectedTwice } from "./bill-refund-alerts.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { addDish } from "./testing/added-dish.js";
import { REASONS } from "./testing/adjustment-venue.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import {
  inTx,
  partyRevisionOf,
  seatedWith,
  send,
  takeContribution,
  type Answer,
} from "./testing/bill-venue.js";
import { GIVE_AWAY_REASON, reasonIdOf } from "./testing/cancel-line.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import * as sale from "./testing/full-invoice-give-back.js";
import { moveTo } from "./testing/moved-deferred-invoice.js";
import { dishesOf, printBill, serve, split } from "./testing/split-after-print-fixture.js";
import {
  answerNotPaid,
  provisionOldBox,
  standInAgency,
  returnedTo,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});
const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
const say = (a: Answer) => `${a.status}${a.status === 200 ? "" : " " + JSON.stringify(a.json)}`;
const must = (a: Answer) => {
  expect(a.status, JSON.stringify(a.json)).toBe(200);
  return a;
};
const post = (b: AdvanceVenue, path: string, body: unknown) =>
  send(b.venue.app, b.venue.cookie, "POST", path, body);
const PIN = (b: AdvanceVenue) => ({ personId: b.venue.adminId, pin: "1234" });
const recover = ({ venue: { db, backend, clock, cfg, pool } }: AdvanceVenue) =>
  recoverTenderRefunds({
    admission: testTradingAdmission(),
    db,
    backend,
    clock,
    cfg,
    refundProviderFor: (n) => pool.get(n),
  });
const close = async (b: AdvanceVenue, id: string) =>
  must(await pressClose(b.venue, b.venue.cookie, id));
const recoverAndClose = async (b: AdvanceVenue, id: string) => {
  await recover(b);
  await close(b, id);
};
const cash = (b: AdvanceVenue, id: string, a: string) =>
  post(b, `/api/working-orders/${id}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount: a,
    method: "cash",
    tendered: a,
    applied: a,
    tip: "0.00",
  });
const late = (b: AdvanceVenue) =>
  b.venue.card.scriptNextRefund({
    made: "completed",
    answer: { kind: "uncertain", reason: "timeout" },
  });
const payId = (b: AdvanceVenue, id: string) =>
  b.venue.db.all<{ id: string }>(
    sql`select id from bill_payments where working_order_id = ${id} order by rowid`,
  )[0]!.id;
const isOpen = (b: AdvanceVenue, id: string) =>
  b.venue.db.all(
    sql`select 1 from bill_reopenings where working_order_id = ${id} and closed_at is null`,
  ).length === 1;

async function finishedWaiting(old: AdvanceVenue): Promise<string> {
  const k = on(old);
  const v = old.venue;
  const id = await k.advances.seated("Salad bowl", "Small plate");
  await k.advances.cardDeposit(id, "20.00", "reader");
  await k.settled.pay(id, "cash", "5.00");
  const partyId = k.partyOf(id);
  must(await serve(v, { partyId }, id, "Small plate"));
  const dish = (await dishesOf(v, id)).find((d) => d.name === "Salad bowl")!;
  const { json } = await send(
    v.app,
    v.cookie,
    "GET",
    `/api/parties/${partyId}/lines/${dish.id}/cancellation?finish=true`,
  );
  must(
    await post(old, `/api/parties/${partyId}/finish`, {
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevisionOf(v, id),
      expectedEdits: [await inTx(v, (tx) => readBillEditState(tx, id))],
      cancellations: [
        {
          lineId: dish.id,
          quantity: "1.000",
          expectedBillRevision: json.billRevision,
          expectedContext: json.context,
          preparationStarted: false,
          removeCharge: true,
          reasonId: await inTx(v, (tx) => reasonIdOf(tx, REASONS.houseVoid)),
        },
      ],
      approver: PIN(old),
    }),
  );
  return id;
}
async function refundTheCard(b: AdvanceVenue, id: string, amount: string) {
  const { payments } = await inTx(b.venue, (tx) => readBillBalance(tx, id, { now: new Date() }));
  return on(b).settled.refund(id, payments.find((p) => p.method === "card")!.id, amount, {
    overpaid: true,
  });
}
async function payForDish(b: AdvanceVenue, id: string, partyId: string, method: "card" | "cash") {
  const dish = (await dishesOf(b.venue, id)).find((d) => d.name === "Croquettes")!;
  return must(
    await post(b, `/api/working-orders/${id}/item-payments`, {
      submissionId: randomUUID(),
      picks: [{ lineId: dish.id }],
      partyId,
      expectedPartyRevision: await partyRevisionOf(b.venue, id),
      expectedEdits: [await inTx(b.venue, (tx) => readBillEditState(tx, id))],
      tip: "0.00",
      method,
      ...(method === "card" ? { entry: "reader" } : { tendered: "10.00" }),
      applied: "10.00",
    }),
  );
}
/** The 10.00 dish of a paid 30.00 bill taken off, and its money given back. */
async function dishOffAndBack(b: AdvanceVenue, id: string) {
  if (!isOpen(b, id)) await on(b).reopen(id);
  await on(b).onAdvance.cancel(id, "Croquettes");
  must(await on(b).settled.refund(id, payId(b, id), "10.00", { overpaid: true }));
  await close(b, id);
}
async function goodwill(b: AdvanceVenue, id: string, amount: string) {
  const { venue } = b;
  const saleId = await sale.saleOf(venue, id);
  const [card] = venue.db.all<{ id: string }>(sql`select id from tenders where method = 'card'`);
  const reason = await inTx(venue, (tx) => reasonIdOf(tx, GIVE_AWAY_REASON));
  const body = await sale.giveBackBody(
    venue,
    venue.cookie,
    saleId,
    sale.ask("goodwill", amount, { way: card!.id }),
    reason,
  );
  return must(
    await post(b, `/api/transactions/${saleId}/give-back`, { ...body, override: PIN(b) }),
  );
}

const held = async (b: AdvanceVenue) => {
  const agency = standInAgency();
  await agency.file(b);
  return agency.holds(b);
};
const copied = async (now: AdvanceVenue, id: string) => {
  const m = now.venue.db.all(
    sql`select 1 from working_orders where id = ${id} and before_restore = 1`,
  );
  if (m.length) await answerNotPaid(now, id);
};
const add = (b: AdvanceVenue, id: string, dish: string) =>
  addDish(b.venue, { partyId: on(b).partyOf(id), tabId: id }, b.offerFor(dish), "fire");
const reopened30 = async (old: AdvanceVenue) => {
  const { tabId } = await on(old).settled.settledCardBill();
  await on(old).reopen(tabId);
  return tabId;
};

const cash30 = async (old: AdvanceVenue) => {
  const { tabId } = await on(old).printedUnpaid("unserved");
  must(await cash(old, tabId, "30.00"));
  return tabId;
};
const code = (a: Answer) =>
  a.status === 200 ? "200" : `${a.status} ${JSON.stringify(a.json.code)}`;
const lastLine = (b: AdvanceVenue, id: string) =>
  b.venue.db.all<{ n: number }>(sql`select line_no as n from working_order_lines
    where working_order_id = ${id} and id not in (select line_id from line_service_cancellations)
    order by line_no desc`)[0]!.n;
const print = async (b: AdvanceVenue, id: string) => code(await on(b).onAdvance.close(id));
const alertsOf = ({ venue: { db } }: AdvanceVenue) =>
  db
    .all<{ code: string; params: string }>(sql`select code, params from incidents order by rowid`)
    .filter((row) => row.code === "bill.corrected_twice")
    .map((row) => JSON.parse(row.params) as unknown);
interface Case {
  setUp(old: AdvanceVenue): Promise<string>;
  there(old: AdvanceVenue, id: string): Promise<unknown>;
  here(now: AdvanceVenue, id: string): Promise<unknown>;
  /** What the agency holds once both boxes have filed. */
  held: string;
  /** This box's last checks run only once the old box's records are back. */
  late?: true;
  /** No alert. */
  silent?: true;
  /** The bill's status here at the end, what it still asks for, and every alert's code. */
  sees?: [status: string, owed: string, ...alerts: string[]];
  /** Staff's last step once the records are back. */
  after?(now: AdvanceVenue, id: string): Promise<unknown>;
}
const closed30 = async (old: AdvanceVenue) => (await on(old).settled.settledCardBill()).tabId;
const printed30 = async (old: AdvanceVenue) => (await on(old).printedUnpaid()).tabId;
const off = async (b: AdvanceVenue, id: string, dish = "Croquettes") => {
  if (!isOpen(b, id)) await on(b).reopen(id);
  await on(b).onAdvance.cancel(id, dish);
};
const offAndPrint = async (b: AdvanceVenue, id: string) => {
  await off(b, id);
  return print(b, id);
};
const reopenOnly = (b: AdvanceVenue, id: string) => on(b).reopen(id);
const reopenAndPrint = async (b: AdvanceVenue, id: string) => {
  await reopenOnly(b, id);
  return print(b, id);
};
/** Pay's Split equally on a printed bill: the new bill's id. */
const splitInPay = async (b: AdvanceVenue, id: string) =>
  must(await split(b.venue, id, b.venue.cookie, b.venue.app)).json.billId as string;
const tenOff = (instead?: string) => async (b: AdvanceVenue, id: string) => {
  for (const { name, lineTotal } of await dishesOf(b.venue, id))
    if (lineTotal <= 1000) await off(b, id, name);
  if (instead) await add(b, id, instead);
  return print(b, id);
};
const wineThere = { setUp: closed30, there: tenOff("Wine"), here: tenOff(), held: "20.00" };
/** Its wine would be at 21%, its dishes are at 10%. */
const takeaway30 = async (old: AdvanceVenue) => {
  const id = await on(old).advances.seatedTakeaway("Salad bowl", "Side", "Snack");
  must(await cash(old, id, "30.00"));
  return id;
};
const reopenBill = async (b: AdvanceVenue, id: string) =>
  code(
    await split(b.venue, id, b.venue.cookie, b.venue.app, {
      to: { counter: { zoneId: null } },
      expectedEdits: [],
    }),
  );
const steak37 = async (old: AdvanceVenue) => {
  const { tabId } = await seatedWith(old.venue, "Steak", "House salad");
  await takeContribution(old.venue, tabId, "37.00", { method: "card" });
  return tabId;
};
const fullInvoice = async ({ venue }: AdvanceVenue, id: string) =>
  sale.makeFullInvoice(venue.app, venue.cookie, await sale.saleOf(venue, id));
const changeCustomer = async ({ venue }: AdvanceVenue, id: string) =>
  moveTo({ venue }, await sale.saleOf(venue, id));
const invoice37 = async (old: AdvanceVenue) => {
  const { tabId } = await seatedWith(old.venue, "Steak", "House salad");
  await sale.chooseFullInvoice(old.venue, tabId);
  await on(old).settled.pay(tabId, "cash", "37.00");
  return tabId;
};
const saladBack = async (b: AdvanceVenue, id: string) => {
  await off(b, id, "House salad");
  must(await on(b).settled.refund(id, payId(b, id), "12.00", { overpaid: true }));
  await close(b, id);
};
async function advanceBack(b: AdvanceVenue, id: string) {
  await on(b).advances.cash(id, "5.00");
  await on(b).reopen(id);
  await on(b).settled.billDiscount(id, "25.00");
  const out: unknown[] = [];
  for (const [own, amount] of [
    [true, "5.00"],
    [false, "20.00"],
  ] as const) {
    const { payments } = await on(b).onAdvance.balance(id);
    const p = (payments as { id: string; saleId?: string | null }[]).find(
      (x) => ((x.saleId ?? null) === null) === own,
    );
    out.push(p ? say(await on(b).settled.refund(id, p.id, amount, { overpaid: true })) : "none");
  }
  await close(b, id);
  return out;
}
const stopHere = async (b: AdvanceVenue) => {
  const [c] = b.venue.db.all<{ id: string }>(sql`select id from invoice_corrections`);
  const url = `/api/invoice-corrections/${c!.id}`;
  const { json } = await send(b.venue.app, b.venue.cookie, "GET", url);
  const expectedSplit = (json.fileNow as { vatBreakdown: unknown } | undefined)?.vatBreakdown;
  return code(await post(b, `${url}/file`, { expectedSplit, override: PIN(b) }));
};
const cases: Record<string, Case> = {
  "Finish table waits for a 20.00 card refund, both (5.00 is right)": {
    async setUp(old) {
      const id = await finishedWaiting(old);
      late(old);
      must(await refundTheCard(old, id, "20.00"));
      return id;
    },
    there: recoverAndClose,
    here: close,
    held: "-15.00",
  },
  "the same, this box's refund only finishes once the records are back": {
    async setUp(old) {
      const id = await finishedWaiting(old);
      late(old);
      must(await refundTheCard(old, id, "20.00"));
      return id;
    },
    there: recoverAndClose,
    here: async () => "not checked yet",
    held: "5.00",
    late: true,
    silent: true,
  },
  "left unpaid by a person, Reopen bill on both (0.00 is right)": {
    async setUp(old) {
      const p = await on(old).printedUnpaid();
      must(
        await post(old, `/api/parties/${p.partyId}/unpaid-departure`, {
          billId: p.tabId,
          expectedPartyRevision: await partyRevisionOf(old.venue, p.tabId),
          expectedEdits: [await inTx(old.venue, (tx) => readBillEditState(tx, p.tabId))],
          reason: "Guest left without paying",
          override: PIN(old),
        }),
      );
      return p.tabId;
    },
    there: reopenBill,
    here: reopenBill,
    held: "-30.00",
  },
  "card declined in Pay for items, dish off and 20.00 paid on both (20.00 is right)": {
    async setUp(old) {
      const p = await on(old).printedUnpaid("unserved");
      old.venue.card.failNextCollect();
      await payForDish(old, p.tabId, p.partyId, "card");
      return p.tabId;
    },
    there: async (b, id) => (await off(b, id), code(await cash(b, id, "20.00"))),
    here: async (b, id) => (await off(b, id), code(await cash(b, id, "20.00"))),
    held: "10.00",
  },
  "open at the switch, 10.00 off and given back on both (20.00 is right)": {
    setUp: reopened30,
    there: dishOffAndBack,
    here: dishOffAndBack,
    held: "10.00",
  },
  "closed at the switch, 10.00 off and given back on both (20.00 is right)": {
    setUp: closed30,
    there: dishOffAndBack,
    here: dishOffAndBack,
    held: "10.00",
  },
  "closed at the switch, cash, the same (20.00 is right)": {
    setUp: cash30,
    there: dishOffAndBack,
    here: dishOffAndBack,
    held: "10.00",
  },
  "closed at the switch, off on both, money back only there (20.00 is right)": {
    setUp: cash30,
    there: dishOffAndBack,
    here: offAndPrint,
    held: "10.00",
  },
  "37.00 card, 12.00 salad off and back on both, closed at the switch (25.00 is right)": {
    setUp: steak37,
    there: saladBack,
    here: saladBack,
    held: "13.00",
  },
  "goodwill 25.00 card refund finishes on both (5.00 is right)": {
    async setUp(old) {
      const id = await closed30(old);
      late(old);
      await goodwill(old, id, "25.00");
      return id;
    },
    there: recover,
    here: recover,
    held: "-20.00",
  },
  "goodwill 25.00 card refund, finished here only once the records are back": {
    async setUp(old) {
      const id = await closed30(old);
      late(old);
      await goodwill(old, id, "25.00");
      return id;
    },
    there: recover,
    here: async () => "not checked yet",
    held: "5.00",
    late: true,
    silent: true,
  },
  "60.00 bill, 30.00 wine off on both, then Pay for items here (30.00 is right)": {
    async setUp(old) {
      const party = await seatedWith(old.venue, "Octopus", "Croquettes", "Red wine bottle");
      must(await serve(old.venue, party, party.tabId, "Octopus", "Croquettes"));
      must(await printBill(old.venue, party, party.tabId, true));
      await on(old).reopen(party.tabId);
      return party.tabId;
    },
    there: async (b, id) => (await off(b, id, "Red wine bottle"), print(b, id)),
    here: async (b, id) => {
      await off(b, id, "Red wine bottle");
      return say(await payForDish(b, id, on(b).partyOf(id), "cash"));
    },
    held: "0.00",
  },
  "40.00 bill, 10.00 off on both, the other 10.00 moved here and paid (30.00 is right)": {
    async setUp(old) {
      const { tabId } = await seatedWith(old.venue, "Octopus", "Croquettes", "Croquettes");
      await on(old).settled.pay(tabId, "cash", "40.00");
      await on(old).reopen(tabId);
      return tabId;
    },
    there: dishOffAndBack,
    async here(b, id) {
      await off(b, id);
      const other = await on(b).moveToNewBill(id, lastLine(b, id));
      return code(await cash(b, other, "10.00"));
    },
    held: "20.00",
  },
  "printed, unpaid, Split bill on both (0.00 is right)": {
    setUp: printed30,
    there: async (b, id) => code(await split(b.venue, id, b.venue.cookie)),
    here: async (b, id) => code(await split(b.venue, id, b.venue.cookie, b.venue.app)),
    held: "-30.00",
  },
  "printed, unpaid, reopened in place and 10.00 off on both (20.00 is right)": {
    setUp: async (old) => (await on(old).printedUnpaid("unserved")).tabId,
    there: offAndPrint,
    here: offAndPrint,
    held: "10.00",
  },
  "printed, unpaid 30.00 bill, reopened on both, then 30.00 paid here (30.00 is right)": {
    setUp: printed30,
    there: reopenOnly,
    here: async (b, id) => (await reopenOnly(b, id), say(await cash(b, id, "30.00"))),
    held: "30.00",
    silent: true,
    sees: ["settled", "0.00"],
  },
  "the same, nothing changed or paid (30.00 is right)": {
    setUp: printed30,
    there: reopenOnly,
    here: reopenOnly,
    held: "30.00",
    silent: true,
    sees: ["open", "30.00"],
  },
  "printed, unpaid: the old box took 10.00 off and was paid 20.00; here only reopened and printed (20.00 is right)":
    {
      setUp: async (old) => (await on(old).printedUnpaid("unserved")).tabId,
      there: async (b, id) => (await off(b, id), must(await cash(b, id, "20.00"))),
      here: reopenAndPrint,
      held: "20.00",
      silent: true,
      sees: ["placed", "20.00"],
    },
  "printed, unpaid: the old box was paid 30.00; here reopened and printed (30.00 is right)": {
    setUp: printed30,
    there: async (b, id) => must(await cash(b, id, "30.00")),
    here: reopenAndPrint,
    held: "30.00",
    silent: true,
    sees: ["placed", "30.00"],
  },
  "the same, then paid 30.00 again (30.00 is right)": {
    setUp: printed30,
    there: async (b, id) => must(await cash(b, id, "30.00")),
    here: async (b, id) => [await reopenAndPrint(b, id), say(await cash(b, id, "30.00"))],
    held: "30.00",
    silent: true,
    sees: ["settled", "0.00", "handover.payment_difference"],
  },
  "printed, unpaid, split in Pay on both, then 30.00 paid here (30.00 is right)": {
    setUp: printed30,
    there: splitInPay,
    here: async (b, id) => must(await cash(b, await splitInPay(b, id), "30.00")),
    held: "0.00",
  },
  "10.00 off on both, an 11.00 dish added here (31.00 is right)": {
    setUp: reopened30,
    there: dishOffAndBack,
    async here(b, id) {
      await off(b, id);
      await add(b, id, "Salad");
      const paid = code(await cash(b, id, "1.00"));
      return [paid, isOpen(b, id) ? await print(b, id) : "closed"];
    },
    held: "21.00",
  },
  "10.00 off on both, a 4.00 dish added here (24.00 is right)": {
    setUp: reopened30,
    there: dishOffAndBack,
    async here(b, id) {
      await off(b, id);
      await add(b, id, "Snack");
      return print(b, id);
    },
    held: "14.00",
  },
  "a 20.00 booking advance given back on both, bill open (0.00 is right)": {
    async setUp(old) {
      const id = await on(old).advances.seated("Salad bowl", "Small plate");
      await on(old).advances.advance(id, "20.00");
      return id;
    },
    there: advanceBack,
    here: advanceBack,
    held: "-20.00",
  },
  "25.00 over two cards, 15.00 back, Stop here on both (15.00 is right)": {
    async setUp(old) {
      const { tabId: id } = await on(old).settled.settledTwoCardBill();
      late(old);
      const { venue } = old;
      const saleId = await sale.saleOf(venue, id);
      const [card] = venue.db.all<{ id: string }>(
        sql`select id from tenders where method = 'card' order by rowid`,
      );
      const reason = await inTx(venue, (tx) => reasonIdOf(tx, GIVE_AWAY_REASON));
      const ask = sale.ask("goodwill", "25.00", { way: card!.id });
      const body = await sale.giveBackBody(venue, venue.cookie, saleId, ask, reason);
      must(
        await post(old, `/api/transactions/${saleId}/give-back`, { ...body, override: PIN(old) }),
      );
      return id;
    },
    there: async (b) => (await recover(b), stopHere(b)),
    here: async (b) => (await recover(b), stopHere(b)),
    held: "0.00",
  },
  "the old box made the 37.00 receipt a full invoice, then the 12.00 salad off on both (25.00 is right)":
    {
      setUp: steak37,
      there: async (b, id) => (await fullInvoice(b, id), saladBack(b, id)),
      here: saladBack,
      held: "13.00",
    },
  "each box took off a different dish": {
    setUp: closed30,
    there: offAndPrint,
    here: async (b, id) => (await off(b, id, "Octopus"), print(b, id)),
    held: "0.00",
  },
  "each box gave back its own 5.00 in cash": {
    setUp: cash30,
    there: (b, id) => cashGoodwill(b, id),
    here: (b, id) => cashGoodwill(b, id),
    held: "20.00",
  },
  "10.00 off here; there also a 10.00 wine instead (30.00 is right)": wineThere,
  "the same, the wine at another VAT rate": { ...wineThere, setUp: takeaway30 },
  "both swapped for it": { ...wineThere, setUp: takeaway30, here: tenOff("Wine"), held: "30.00" },
  "only the old box took it off": {
    setUp: closed30,
    there: dishOffAndBack,
    here: async () => "nothing",
    held: "20.00",
    silent: true,
  },
  "the old box took it off; here another dish, once its records are back (0.00 is right)": {
    setUp: closed30,
    there: dishOffAndBack,
    here: async () => "nothing",
    held: "20.00",
    silent: true,
    after: async (b, id) => (await off(b, id, "Octopus"), print(b, id)),
  },
  "the old box only changed the customer; here 5.00 back": {
    setUp: invoice37,
    there: changeCustomer,
    here: (b, id) => cashGoodwill(b, id),
    held: "32.00",
    silent: true,
  },
};
async function cashGoodwill(b: AdvanceVenue, id: string) {
  const { venue } = b;
  const saleId = await sale.saleOf(venue, id);
  const reason = await inTx(venue, (tx) => reasonIdOf(tx, GIVE_AWAY_REASON));
  const ask = sale.ask("goodwill", "5.00", { way: "cash" });
  const body = await sale.giveBackBody(venue, venue.cookie, saleId, ask, reason);
  return say(await post(b, `/api/transactions/${saleId}/give-back`, { ...body, override: PIN(b) }));
}

it.each(Object.entries(cases))("%s", async (_name, c) => {
  const old = await provisionOldBox(main.db);
  const id = await c.setUp(old);
  const now = await takeOverOnCopy(old);
  await c.there(old, id);
  if (!c.late) {
    await recover(now);
    await copied(now, id);
  }
  await c.here(now, id);
  if (!c.late) await recover(now);
  await returnedTo(now, old);
  await recover(now);
  if (c.late) {
    await copied(now, id);
    await recover(now);
    await returnedTo(now, old);
  }
  await c.after?.(now, id);
  // Twice, so that a check that raises again is seen.
  for (let pass = 0; pass < 2; pass++) await recover(now);
  expect(await held(now)).toBe(c.held);
  const orderId: unknown = expect.any(String);
  const corrected = { invoice: "A/1", receipt: true, orderId };
  expect(alertsOf(now)).toEqual(c.silent ? [] : [corrected]);
  if (c.sees) {
    const { status, outstanding } = await on(now).onAdvance.balance(id);
    const alerts = now.venue.db.all<{ code: string }>(sql`select code from incidents`);
    expect([status, outstanding, ...alerts.map((a) => a.code)]).toEqual(c.sees);
  }
});

it("names both of two receipts each corrected on both boxes in one check", async () => {
  const old = await provisionOldBox(main.db);
  const ids = [await closed30(old), await closed30(old)];
  const now = await takeOverOnCopy(old);
  for (const box of [old, now]) for (const id of ids) await offAndPrint(box, id);
  await returnedTo(now, old);
  await raiseCorrectedTwice(now.venue.db, new Date());
  expect(alertsOf(now)).toMatchObject([{ invoice: "A/1" }, { invoice: "A/2" }]);
});
