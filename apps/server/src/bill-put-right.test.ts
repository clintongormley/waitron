import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { listOpenIncidents } from "@waitron/core";
import { receiptLabelsFor } from "@waitron/country-packs";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { raiseCorrectedTwice } from "./bill-refund-alerts.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send, strandedPending, type Answer } from "./testing/bill-venue.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { pressClose, storeCash } from "./testing/exactly-paid-fixture.js";
import {
  adminTillCookie,
  madeFullInvoiceOf,
  payPart,
  pressChange,
  tenderOf,
} from "./testing/full-invoice-give-back.js";
import { billRevisionOf, payInCash } from "./testing/split-after-print-fixture.js";
import {
  answerNotPaid,
  provisionOldBox,
  returnedTo,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

/** Something staff do to a bill. */
type Step = (box: AdvanceVenue, billId: string) => Promise<unknown>;

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
const steps =
  (...all: Step[]): Step =>
  async (box, billId) => {
    for (const step of all) await step(box, billId);
  };

// Print refuses a bill whose earlier paper is still waiting.
const papersOut = ({ venue: { db } }: AdvanceVenue) => {
  db.run(sql`update print_jobs set status = 'done'`);
  db.run(sql`update invoice_deliveries set status = 'sent'`);
};
const reopen: Step = (box, billId) => {
  papersOut(box);
  return on(box).reopen(billId);
};
const add =
  (dish: string): Step =>
  (box, billId) =>
    addDish(
      box.venue,
      { partyId: on(box).partyOf(billId), tabId: billId },
      box.offerFor(dish),
      "fire",
    );
/** Every dish on the bill at `from` cents is `to` cents instead. */
const price =
  (from: number, to: number): Step =>
  async ({ venue: { db } }, billId) =>
    db.run(sql`update working_order_lines set unit_price_gross = ${to}, line_total = ${to}
      where working_order_id = ${billId} and unit_price_gross = ${from}`);
const takeOff =
  (dish: string): Step =>
  (box, billId) =>
    on(box).onAdvance.cancel(billId, dish);
const balance = (box: AdvanceVenue, billId: string) => on(box).onAdvance.balance(billId);
/** Gives `amount` of the bill's own payment back. */
const handBack =
  (amount: string): Step =>
  async (box, billId) => {
    const own = (await balance(box, billId)).payments.find(({ saleId }) => !saleId)!;
    on(box).ok(await on(box).settled.refund(billId, own.id, amount, { overpaid: true }));
  };
/** Gives `amount` of the deposit back. */
const depositBack =
  (amount: string): Step =>
  async (box, billId) => {
    const [deposit] = await on(box).advances.advancesOf(billId);
    on(box).ok(await on(box).onAdvance.refundAdvance(billId, deposit!, amount));
  };
const goodwill =
  (amount: string): Step =>
  async (box, billId) =>
    on(box).advances.giveBack(await on(box).receipts.ownSale(billId), amount);
const pay =
  (amount: string): Step =>
  (box, billId) =>
    payInCash(box.venue, billId, amount);
const pressPrint = (box: AdvanceVenue, billId: string) => on(box).onAdvance.close(billId);
const print: Step = async (box, billId) => on(box).ok(await pressPrint(box, billId));
const madeFull: Step = ({ venue }, billId) => madeFullInvoiceOf(venue, billId);

const wineBack = steps(reopen, takeOff("Wine"), handBack("10.00"), print);
const sideSold = steps(reopen, add("Side"), pay("6.00"));
const checkRefunds = ({ venue }: AdvanceVenue) =>
  recoverTenderRefunds({
    ...venue,
    admission: testTradingAdmission(),
    refundProviderFor: async () => venue.card,
  });

/** A paid bill, 20.00 of salad and 10.00 of wine, that the old box went on with after the last copy
 * and this one before the old box's records came back. */
async function switched(bill: {
  takeaway?: true;
  /** By card, with a receipt of its own. */
  deposit?: string;
  before?: Step;
  beforePaid?: Step;
  there: Step;
  here?: Step;
  /** What a third box does, which took over from this one before those records came back to it. */
  onThird?: Step;
}) {
  const old = await provisionOldBox(main.db);
  const { seated, seatedTakeaway, cardDeposit, payRest } = on(old).advances;
  const billId = await (bill.takeaway ? seatedTakeaway : seated)("Salad bowl", "Wine");
  await bill.beforePaid?.(old, billId);
  if (bill.deposit) await cardDeposit(billId, bill.deposit, "reader");
  await payRest(billId, (await balance(old, billId)).outstanding);
  await bill.before?.(old, billId);
  const box = await takeOverOnCopy(old);
  await bill.there(old, billId);
  await bill.here?.(box, billId);
  const last = bill.onThird ? await takeOverOnCopy(box, "M") : box;
  await bill.onThird?.(last, billId);
  await returnedTo(last, old);
  return { box: last, billId, old };
}

const isOpen = (box: AdvanceVenue, billId: string) => on(box).reopeningOf(billId).how === null;
/** What this box filed since the switch, in cents, in order. */
const filedHere = ({ venue: { db, cfg } }: AdvanceVenue) =>
  db
    .all<{ total: number }>(
      sql`select total from sales where node_id = ${cfg.nodeId} order by rowid`,
    )
    .map(({ total }) => total);
const byRate = (box: AdvanceVenue, billId: string) => on(box).onAdvance.filedByRate(billId);
async function agencyHolds(box: AdvanceVenue) {
  const agency = standInAgency();
  await agency.file(box);
  return agency.holds(box);
}
async function money(box: AdvanceVenue, billId: string) {
  const { status, total, outstanding, overpaid } = await balance(box, billId);
  return `${status} ${total}, ${outstanding} owed, ${overpaid} over`;
}

const email = (address: string): Step => {
  return async (box, billId) => {
    const { venue } = box;
    const app = venue.appWith({
      backend: venue.backend,
      box: { db: venue.db, cfg: venue.cfg },
      invoiceEmailAvailable: () => Promise.resolve(true),
    });
    const body = {
      how: "email",
      recipient: address,
      requestKey: randomUUID(),
      expectedRevision: await billRevisionOf(venue, billId),
    };
    const url = `/api/working-orders/${billId}/close-reopened`;
    on(box).ok(await send(app, venue.cookie, "POST", url, body));
  };
};
const leaveUnpaid: Step = async (box, billId) =>
  on(box).ok(await on(box).settled.leaveUnpaid(on(box).partyOf(billId), billId));
const pressCloseOn = ({ venue }: AdvanceVenue, billId: string) =>
  pressClose(venue, venue.cookie, billId);
const payAll: Step = async (box, billId) =>
  pay((await balance(box, billId)).outstanding)(box, billId);
/** The money is stored before Close is pressed, or taking it would close the bill. */
const close: Step = async (box, billId) => {
  const { outstanding } = await balance(box, billId);
  if (outstanding !== "0.00") await storeCash(box.venue, billId, outstanding);
  on(box).ok(await pressCloseOn(box, billId));
};

const snackAfterWineBack = async (...here: Step[]) => {
  const { box, billId } = await switched({ there: wineBack });
  await steps(reopen, add("Snack"), ...here)(box, billId);
  return { box, billId };
};

it.each<[string, Step]>([
  ["Pay", payAll],
  ["Close", close],
  ["Print", print],
  ["Email", email("guest@example.test")],
  ["Leave unpaid", leaveUnpaid],
])(
  "%s closes a bill the old box took the wine off, a snack sold here: 24.00",
  async (_, finish) => {
    const { box, billId } = await snackAfterWineBack(takeOff("Wine"));
    expect(await money(box, billId)).toBe("open 24.00, 4.00 owed, 0.00 over");
    await finish(box, billId);
    expect(isOpen(box, billId)).toBe(false);
    expect(filedHere(box)).toEqual([400]);
    expect(byRate(box, billId)).toEqual({ "10.00": 2400 });
    expect(await agencyHolds(box)).toBe("24.00");
  },
);

it("files the wine again when staff leave it on, naming no dish on the paper, and tells the managers", async () => {
  const { box, billId } = await snackAfterWineBack();
  expect(await money(box, billId)).toBe("open 34.00, 14.00 owed, 0.00 over");
  await print(box, billId);
  expect(filedHere(box)).toEqual([1400]);
  expect(byRate(box, billId)).toEqual({ "10.00": 3400 });
  const { venue } = box;
  const { id } = venue.db.get<{ id: string }>(
    sql`select id from sales order by rowid desc limit 1`,
  )!;
  const paper = await on(box).advances.readTicket(id);
  expect(paper.total).toBe("14.00");
  expect(paper.lines).toMatchObject([
    { descriptions: { "es-ES": receiptLabelsFor("es-ES").rectificationAmount }, gross: "14.00" },
  ]);
  await raiseCorrectedTwice(venue.db, new Date());
  expect((await inTx(venue, listOpenIncidents)).map(({ code }) => code)).toEqual([
    "bill.corrected_twice",
  ]);
});

it.each<[string, Parameters<typeof switched>[0], Step, number[], Record<string, number>]>([
  [
    "a snack sold here, the old box having sold a side and made a full invoice, 3.00 given back here",
    { there: steps(sideSold, madeFull) },
    steps(reopen, print, goodwill("3.00"), reopen, add("Snack")),
    [-300, -200],
    { "10.00": 3100 },
  ],
  [
    "the same, the side entered here too",
    { there: steps(sideSold, madeFull) },
    steps(reopen, print, goodwill("3.00"), reopen, add("Side"), add("Snack")),
    [-300, 400],
    { "10.00": 3700 },
  ],
  [
    "a snack sold here, the bill already reopened when the old box's full invoice came back",
    { there: steps(sideSold, madeFull), here: reopen },
    add("Snack"),
    [-200],
    { "10.00": 3400 },
  ],
  [
    "all taken off here after the old box took the wine off, 10.00 given back here",
    { there: wineBack, here: goodwill("10.00") },
    steps(reopen, takeOff("Wine"), takeOff("Salad bowl")),
    [-1000, -1000],
    {},
  ],
  [
    "all taken off here after the old box sold a side, 10.00 given back here",
    { there: sideSold, here: goodwill("10.00") },
    steps(reopen, takeOff("Wine"), takeOff("Salad bowl")),
    [-1000, -2600],
    {},
  ],
  [
    "all taken off here after the old box sold a side and made a full invoice, 10.00 given back here",
    { there: steps(sideSold, madeFull) },
    steps(goodwill("10.00"), reopen, takeOff("Wine"), takeOff("Salad bowl")),
    [-1000, -2600],
    {},
  ],
  [
    "a takeaway's wine at 21% taken off here, the old box having sold a side, 10.00 given back here",
    { takeaway: true, there: sideSold, here: goodwill("10.00") },
    steps(reopen, takeOff("Wine")),
    [-1000, -1600],
    { "10.00": 1000 },
  ],
  [
    "a takeaway's wine at 21% taken off by both boxes, 10.00 given back and a snack sold here",
    { takeaway: true, there: wineBack, here: goodwill("10.00") },
    steps(reopen, takeOff("Wine"), add("Snack")),
    [-1000, 400],
    { "10.00": 1400 },
  ],
])("closes, no VAT rate below zero: %s", async (_, bill, here, filed, rates) => {
  const { box, billId } = await switched(bill);
  await here(box, billId);
  await print(box, billId);
  expect(isOpen(box, billId)).toBe(false);
  expect(filedHere(box)).toEqual(filed);
  expect(byRate(box, billId)).toEqual(rates);
  const cents = Object.values(rates).reduce((sum, rate) => sum + rate, 0);
  expect(await agencyHolds(box)).toBe((cents / 100).toFixed(2));
});

it("keeps on the screen the 10.00 owed back once such a bill is closed", async () => {
  const { box, billId } = await switched({ there: sideSold });
  await steps(reopen, takeOff("Wine"), print)(box, billId);
  expect(filedHere(box)).toEqual([-1600]);
  expect(byRate(box, billId)).toEqual({ "10.00": 2000 });
  expect(await money(box, billId)).toBe("settled 20.00, -10.00 owed, 10.00 over");
});

it("closes a bill whose deposit is more than its dishes, whose rest can then be given back", async () => {
  const { box, billId } = await switched({
    deposit: "25.00",
    there: steps(reopen, takeOff("Wine"), depositBack("5.00"), print),
  });
  await steps(reopen, takeOff("Salad bowl"))(box, billId);
  expect(await money(box, billId)).toBe("open 10.00, -15.00 owed, 15.00 over");
  await print(box, billId);
  expect(isOpen(box, billId)).toBe(false);
  expect(byRate(box, billId)).toEqual({ "10.00": 2000 });
  expect(await money(box, billId)).toBe("settled 20.00, -5.00 owed, 5.00 over");
});

it.each<[string, Step[], number[], number]>([
  ["nothing more sold", [], [], 2000],
  ["a snack sold here", [add("Snack")], [400], 2400],
])("counts once a late card refund both boxes find, %s", async (_, here, filed, total) => {
  const { box, billId } = await switched({
    deposit: "10.00",
    before: async (old, id) => {
      await steps(reopen, takeOff("Wine"))(old, id);
      old.venue.card.scriptNextRefund({
        made: "completed",
        answer: { kind: "uncertain", reason: "timeout" },
      });
      await depositBack("10.00")(old, id);
    },
    there: async (old, id) => {
      await checkRefunds(old);
      await print(old, id);
    },
    here: checkRefunds,
  });
  await answerNotPaid(box, billId);
  expect(await money(box, billId)).toBe("open 20.00, 0.00 owed, 0.00 over");
  await steps(...here, close)(box, billId);
  expect(isOpen(box, billId)).toBe(false);
  expect(filedHere(box)).toEqual(filed);
  expect(byRate(box, billId)).toEqual({ "10.00": total });
});

it("leaves 25.00 given back, 5.00 of it from the deposit", async () => {
  const { box, billId } = await switched({
    beforePaid: (old, id) => on(old).advances.advance(id, "10.00"),
    there: sideSold,
    here: goodwill("25.00"),
  });
  await steps(reopen, add("Snack"), print)(box, billId);
  expect(filedHere(box)).toEqual([-1000, -1500, -200]);
  expect(byRate(box, billId)).toEqual({ "10.00": 900 });
});

it("closes at a cent more than was filed, whose base rounds to two cents", async () => {
  const { box, billId } = await switched({ there: wineBack });
  await steps(
    ...[reopen, takeOff("Wine"), takeOff("Salad bowl"), add("Snack"), add("Side")],
    ...[price(400, 1006), price(600, 995), print],
  )(box, billId);
  expect(filedHere(box)).toEqual([1]);
  expect(byRate(box, billId)).toEqual({ "10.00": 2001 });
});

it("files one correction when two people press Print at once, and none on a later press", async () => {
  const { box, billId } = await snackAfterWineBack(takeOff("Wine"));
  const revision = await billRevisionOf(box.venue, billId);
  const press = () =>
    send(box.venue.app, box.venue.cookie, "POST", `/api/working-orders/${billId}/close-reopened`, {
      how: "print",
      expectedRevision: revision,
    });
  const answers = await Promise.all([press(), press()]);
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(await press()).toMatchObject({ status: 409, json: { code: "working_order.out_of_date" } });
  expect(filedHere(box)).toEqual([400]);
});

it("leaves nothing behind when the box dies half way", async () => {
  const { box, billId } = await snackAfterWineBack(takeOff("Wine"));
  const { db } = box.venue;
  const before = on(box).everythingFiled();
  db.run(sql`create trigger dies before update of closed_at on bill_reopenings
    begin select raise(abort, 'dies'); end`);
  expect((await pressPrint(box, billId)).status).toBe(500);
  expect(on(box).everythingFiled()).toEqual(before);
  db.run(sql`drop trigger dies`);
  await print(box, billId);
  expect(filedHere(box)).toEqual([400]);
  expect(byRate(box, billId)).toEqual({ "10.00": 2400 });
});

it("files nothing at Close or Leave unpaid while a card payment is waiting", async () => {
  const { box, billId } = await snackAfterWineBack(takeOff("Wine"));
  await strandedPending(box.venue, billId, 400);
  const answers: Answer[] = [
    await pressCloseOn(box, billId),
    await on(box).settled.leaveUnpaid(on(box).partyOf(billId), billId),
  ];
  expect(answers.map(({ status }) => status)).toEqual([409, 409]);
  expect(isOpen(box, billId)).toBe(true);
  expect(filedHere(box)).toEqual([]);
});

it("changes nothing on a box that never switched: both refusals stay", async () => {
  const box = await provisionOldBox(main.db);
  const { seated, cardDeposit, payRest } = on(box).advances;
  const deposited = await seated("Salad bowl", "Wine");
  await cardDeposit(deposited, "25.00", "reader");
  await payRest(deposited, "5.00");
  await steps(reopen, takeOff("Salad bowl"))(box, deposited);
  expect(await pressPrint(box, deposited)).toMatchObject({
    status: 409,
    json: { code: "bill.overpaid" },
  });
  expect(byRate(box, deposited)).toEqual({ "10.00": 3000 });

  const given = await seated("Salad bowl", "Wine");
  await payRest(given, "30.00");
  await steps(goodwill("10.00"), reopen)(box, given);
  await expect(takeOff("Wine")(box, given)).rejects.toThrow("bill.dish_holds_goodwill");
  expect(byRate(box, given)).toEqual({ "10.00": 2000 });
});

const fullSeriesOn = ({ venue: { db, cfg } }: AdvanceVenue) =>
  db.run(sql`insert into invoice_series (id, node_id, code, purpose)
    values (${randomUUID()}, ${cfg.nodeId}, 'NI', 'full')`);
const cardGoodwill =
  (amount: string, sale: (box: AdvanceVenue, billId: string) => Promise<string>): Step =>
  async (box, billId) => {
    const id = await sale(box, billId);
    await on(box).advances.giveBack(id, amount, tenderOf(box.venue, id, "card"));
  };
const ownSale = (box: AdvanceVenue, billId: string) => on(box).receipts.ownSale(billId);
const depositOf = async (box: AdvanceVenue, billId: string) =>
  (await on(box).advances.advancesOf(billId))[0]!;
const changeCustomer: Step = async (box, billId) => {
  const { venue } = box;
  fullSeriesOn(box);
  const cookie = await inTx(venue, (tx) => adminTillCookie(tx, venue));
  const { id } = venue.db.get<{ id: string }>(
    sql`select invoice_sale_id as id from sale_reissues
      where original_sale_id = ${await ownSale(box, billId)}`,
  )!;
  const recipient = {
    taxId: "A58818501",
    legalName: "Harbour Foods",
    address: "2 Main Street, 28013 Madrid, Madrid",
    countryCode: "ES",
  };
  const body = { submissionId: randomUUID(), recipient };
  on(box).ok(await pressChange(venue.app, cookie, `/api/transactions/${id}/customer-change`, body));
};
const snack = steps(reopen, add("Snack"));

it.each<[string, Parameters<typeof switched>[0], Step, Record<string, number>]>([
  ["5.00 back, a snack", { there: madeFull, here: goodwill("5.00") }, snack, { "10.00": 2900 }],
  ["25.00 back, a snack", { there: madeFull, here: goodwill("25.00") }, snack, { "10.00": 900 }],
  [
    "5.00 back on a takeaway at two rates, a snack",
    { takeaway: true, there: madeFull, here: goodwill("5.00") },
    snack,
    { "10.00": 2067, "21.00": 833 },
  ],
  [
    "25.00 back on a takeaway at two rates, a snack",
    { takeaway: true, there: madeFull, here: goodwill("25.00") },
    snack,
    { "10.00": 733, "21.00": 167 },
  ],
  [
    "25.00 back, 10.00 of it from the deposit, a snack",
    {
      beforePaid: (old, id) => on(old).advances.advance(id, "10.00"),
      there: madeFull,
      here: goodwill("25.00"),
    },
    snack,
    { "10.00": 900 },
  ],
  [
    "5.00 back, a dish of 5.00",
    { there: madeFull, here: goodwill("5.00") },
    steps(reopen, add("Small plate")),
    { "10.00": 3000 },
  ],
  [
    "3.00 back, 5.00 more given back before the switch, which the invoice left out",
    {
      beforePaid: ({ venue }, id) => payPart(venue, id, { reader: "15.00" }),
      before: goodwill("5.00"),
      there: madeFull,
      here: cardGoodwill("3.00", ownSale),
    },
    snack,
    { "10.00": 2600 },
  ],
  [
    "5.00 back, the old box having corrected its receipt twice and made no full invoice, a snack",
    {
      there: steps(sideSold, reopen, takeOff("Side"), handBack("6.00"), print),
      here: goodwill("5.00"),
    },
    snack,
    { "10.00": 2900 },
  ],
  [
    "5.00 back, the customer then changed here, a snack",
    { there: madeFull, here: goodwill("5.00") },
    steps(changeCustomer, snack),
    { "10.00": 2900 },
  ],
  [
    "5.00 back on a third box, a snack",
    { there: madeFull, onThird: goodwill("5.00") },
    snack,
    { "10.00": 2900 },
  ],
  [
    "a snack sold, then a side",
    { there: madeFull, here: steps(reopen, add("Snack"), print) },
    steps(reopen, add("Side")),
    { "10.00": 4000 },
  ],
])(
  "counts once what was filed here before the old box's records came: %s",
  async (_, bill, here, rates) => {
    const { box, billId } = await switched(bill);
    await here(box, billId);
    await print(box, billId);
    expect(byRate(box, billId)).toEqual(rates);
    const cents = Object.values(rates).reduce((sum, rate) => sum + rate, 0);
    expect(await agencyHolds(box)).toBe((cents / 100).toFixed(2));
  },
);

it("names the dish on the paper when the full invoice was made here", async () => {
  const { box, billId } = await switched({
    there: goodwill("5.00"),
    here: steps(async (now) => fullSeriesOn(now), madeFull),
  });
  await steps(snack, print)(box, billId);
  expect(byRate(box, billId)).toEqual({ "10.00": 2900 });
  const { id } = box.venue.db.get<{ id: string }>(
    sql`select id from sales order by rowid desc limit 1`,
  )!;
  expect((await on(box).advances.readTicket(id)).lines.at(-1)).toMatchObject({
    descriptions: { "es-ES": "Snack (customer)" },
    gross: "4.00",
  });
});

it("files a snack once when money of the deposit is given back after the old box's full invoice came", async () => {
  const old = await provisionOldBox(main.db);
  const { seated, cardDeposit } = on(old).advances;
  const billId = await seated("Salad bowl", "Wine");
  await cardDeposit(billId, "10.00", "reader");
  await on(old).onAdvance.print(billId);
  const box = await takeOverOnCopy(old);
  await madeFull(old, billId);
  await answerNotPaid(box, billId);
  await steps(reopen, add("Snack"), print)(box, billId);
  await returnedTo(box, old);
  await cardGoodwill("3.00", depositOf)(box, billId);
  expect(byRate(box, billId)).toEqual({ "10.00": 3400 });
  await steps(reopen, print)(box, billId);
  expect(filedHere(box)).toEqual([400, -300, 300]);
  expect(byRate(box, billId)).toEqual({ "10.00": 3400 });
  expect(await money(box, billId)).toBe("placed 34.00, 27.00 owed, 0.00 over");
});
