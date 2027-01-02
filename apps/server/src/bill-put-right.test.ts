import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { listOpenIncidents } from "@waitron/core";
import { receiptLabelsFor } from "@waitron/country-packs";
import { sales } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { setTakeawayVatRate } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { centsToDecimal, decimal, jobOrigin, type Decimal } from "@waitron/shared";
import { closeReopenedOnDashboard } from "./bill-reopen-actions.js";
import { raiseCorrectedTwice } from "./bill-refund-alerts.js";
import { cancelsWhatItCorrects } from "./corrective-to-zero.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { storeFoundRefunds } from "./found-refunds.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { attestTenderRefund } from "./tender-refund-sends.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send, strandedPending } from "./testing/bill-venue.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import {
  adminTillCookie,
  payPart,
  pressChange,
  tenderOf,
} from "./testing/full-invoice-give-back.js";
import { setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import { billRevisionOf, payInCash } from "./testing/split-after-print-fixture.js";
import {
  answerNotPaid,
  provisionOldBox,
  returnedTo,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import {
  WAYS_TO_CLOSE,
  add,
  close,
  fullSeriesOn,
  madeFull,
  money,
  papersOut,
  pressPrint,
  print,
  reopen,
  steps,
  takeOff,
  type Step,
} from "./testing/bill-steps.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
const offered = ({ venue: { db }, offerFor }: AdvanceVenue, dish: string) =>
  db.get<{ menuId: string; productId: string }>(
    sql`select menu_id as menuId, product_id as productId from menu_items
      where id = ${offerFor(dish)}`,
  )!;
/** Prints the bill without its salad, then with a Burger sold as a 14.00 set menu. */
const setMenuForSalad: Step = async (box, billId) => {
  const { menuId, productId } = offered(box, "Burger");
  await inTx(box.venue, (tx) => setMenuOnFullMenu(tx, menuId, productId));
  const burger = steps(reopen, add("Burger"), print);
  await steps(reopen, takeOff("Salad bowl"), print, burger)(box, billId);
};
/** The wine to take away, 21% until now, is at 10%. */
const wineAt10: Step = (box) => {
  const { productId } = offered(box, "Wine");
  return inTx(box.venue, (tx) => setTakeawayVatRate(tx, productId, "10.00"));
};
/** Every dish on the bill at `from` cents is `to` cents instead. */
const price =
  (from: number, to: number): Step =>
  async ({ venue: { db } }, billId) =>
    db.run(sql`update working_order_lines set unit_price_gross = ${to}, line_total = ${to}
      where working_order_id = ${billId} and unit_price_gross = ${from}`);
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
const wineBack = steps(reopen, takeOff("Wine"), handBack("10.00"), print);
const sideSold = steps(reopen, add("Side"), pay("6.00"));
const checkRefunds = ({ venue }: AdvanceVenue) =>
  recoverTenderRefunds({
    ...venue,
    admission: testTradingAdmission(),
    refundProviderFor: async () => venue.card,
  });

/** Staff record that the refund with no answer failed. */
async function countFailed({ venue }: AdvanceVenue) {
  const deps = { ...venue, refundProviderFor: async () => venue.card };
  const [row] = venue.db.all<{ id: string }>(sql`select id from refunds where state = 'pending'`);
  const by = { attestedBy: venue.adminId, note: "Not listed" };
  await attestTenderRefund({ ...deps, admission: testTradingAdmission() }, row!.id, "failed", by);
}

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
  const { length: batches } = await returnedTo(last, old);
  return { box: last, billId, old, batches };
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
/** `rates`, in cents, stand filed for the bill, and their sum is all the agency holds. */
async function standsFiled(box: AdvanceVenue, billId: string, rates: Record<string, number>) {
  expect(byRate(box, billId)).toEqual(rates);
  const cents = Object.values(rates).reduce((sum, rate) => sum + rate, 0);
  expect(await agencyHolds(box)).toBe((cents / 100).toFixed(2));
}
const snackAfterWineBack = async (...here: Step[]) => {
  const { box, billId } = await switched({ there: wineBack });
  await steps(reopen, add("Snack"), ...here)(box, billId);
  return { box, billId };
};

it.each(WAYS_TO_CLOSE)(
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

it("keeps on the screen the 10.00 owed back once such a bill is closed", async () => {
  const { box, billId } = await switched({ there: sideSold });
  await steps(reopen, takeOff("Wine"), print)(box, billId);
  expect(filedHere(box)).toEqual([-1600]);
  expect(byRate(box, billId)).toEqual({ "10.00": 2000 });
  expect(await money(box, billId)).toBe("settled 20.00, -10.00 owed, 10.00 over");
});

const snack = steps(reopen, add("Snack"));
const fresh = (dish: string) => steps(reopen, takeOff(dish), add(dish));
const withDeposit = {
  deposit: "10.00",
  there: steps(reopen, takeOff("Wine"), depositBack("10.00")),
};
const saladOff = {
  takeaway: true,
  deposit: "28.00",
  there: steps(reopen, takeOff("Salad bowl"), depositBack("20.00")),
} as const;
const swapped = { there: fresh("Side"), here: fresh("Wine") };
const wineOff = steps(reopen, takeOff("Wine"));
const bothOff = { there: steps(wineOff, handBack("10.00")), here: wineOff };
const atNewRate = steps(wineAt10, fresh("Wine"));
const bothAtNewRate = { takeaway: true, there: atNewRate, here: atNewRate } as const;
const receiptJobs = ({ venue: { db } }: AdvanceVenue) =>
  db.all(sql`select id from print_jobs where kind = 'document'`).length;

// A 36.00 bill, a side beside its salad and wine. In "two swaps" the guests swap a dish on each box.
it.each<[string, Parameters<typeof switched>[0], Step, number[], Record<string, number>]>([
  ["the side off", withDeposit, steps(reopen, takeOff("Side")), [400], { "10.00": 3000 }],
  ["a snack more", withDeposit, snack, [1400], { "10.00": 4000 }],
  ["the salad charged again", saladOff, snack, [2400], { "10.00": 3000, "21.00": 1000 }],
  ["two swaps", swapped, print, [], { "10.00": 3600 }],
  ["the wine off on both", bothOff, print, [], { "10.00": 2600 }],
  ["the wine at 10% on both", bothAtNewRate, print, [], { "10.00": 3600 }],
])(
  "files nothing at a second, unchanged close, which prints again, and Pay says nothing is over: %s",
  async (_, bill, here, filed, rates) => {
    const there = steps(bill.there, print);
    const { box, billId } = await switched({ beforePaid: add("Side"), ...bill, there });
    await here(box, billId);
    if (isOpen(box, billId)) await print(box, billId);
    const printed = receiptJobs(box);
    await steps(reopen, print)(box, billId);
    expect(receiptJobs(box)).toBeGreaterThan(printed);
    expect(filedHere(box)).toEqual(filed);
    await standsFiled(box, billId, rates);
    const { total, overpaid } = await balance(box, billId);
    const cents = Object.values(rates).reduce((sum, rate) => sum + rate, 0);
    expect([total, overpaid]).toEqual([(cents / 100).toFixed(2), "0.00"]);
    await steps(snack, print)(box, billId);
    expect(filedHere(box)).toEqual([...filed, 400]);
    expect((await balance(box, billId)).overpaid).toBe("0.00");
  },
);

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

// 36 other sales put the old box's correction in a later batch than its refund.
it.each<[string, Step[], number[], number, number, boolean?]>([
  ["nothing more sold", [], [], 2000, 0],
  ["a snack sold here", [add("Snack")], [400], 2400, 0],
  ["a snack sold here, sent in parts", [add("Snack")], [400], 2400, 36],
  ["sent in parts, and again once found here", [], [], 2000, 36, true],
])("counts once a late card refund both boxes find, %s", async (...row) => {
  const [, here, filed, total, others, late] = row;
  const { box, billId, old, batches } = await switched({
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
      for (let sale = 0; sale < others; sale++) {
        const other = await on(old).advances.seated("Snack");
        await on(old).advances.payRest(other, "4.00");
      }
      await print(old, id);
    },
    here: late ? undefined : checkRefunds,
  });
  expect(batches > 1).toBe(others > 0);
  if (late) {
    await checkRefunds(box);
    await returnedTo(box, old);
  }
  await answerNotPaid(box, billId);
  expect(await money(box, billId)).toBe("open 20.00, 0.00 owed, 0.00 over");
  await steps(...here, close)(box, billId);
  expect(isOpen(box, billId)).toBe(false);
  expect(filedHere(box)).toEqual(filed);
  expect(byRate(box, billId)).toEqual({ "10.00": total });
});

/** Gives `amount` of the deposit back by card, and the card company does not answer. */
const unansweredBack =
  (amount: string): Step =>
  async (old, id) => {
    const answer = { kind: "uncertain", reason: "timeout" } as const;
    old.venue.card.scriptNextRefund({ made: "completed", answer });
    await depositBack(amount)(old, id);
  };
/** Enough other sales to send the old box's corrections in a later batch than its refunds. */
const otherSales: Step = async (old) => {
  for (let sale = 0; sale < 36; sale++) {
    const other = await on(old).advances.seated("Snack");
    await on(old).advances.payRest(other, "4.00");
  }
};
/** The day close closes the bill, names it under **Closed by the box** with no dish taken off, and
 * frees its table. */
const dayEnds: Step = async (box, workingOrderId) => {
  papersOut(box);
  const partyId = on(box).partyOf(workingOrderId);
  const stuckBills = { current: [] };
  const job = newDayCloseJob(box.venue, { at: (await on(box).nextDayClose()).at, stuckBills });
  expect(await job.pass()).toBe(null);
  expect(job.logged).toEqual([
    { event: "close_of_day.reopened_closed", fields: { workingOrderId } },
    { event: "close_of_day.table_freed", fields: { partyId } },
  ]);
  expect(stuckBills.current).toEqual([]);
  expect(on(box).reopeningOf(workingOrderId).how).toBe("day_close");
  expect(on(box).closedByBox(workingOrderId)).toEqual([[]]);
};
const pressCloseOnly: Step = async (box, billId) =>
  on(box).ok(await pressClose(box.venue, box.venue.cookie, billId));
const cardDepositOf =
  (amount: string): Step =>
  (old, id) =>
    on(old).advances.cardDeposit(id, amount, "reader");
const lateWine = { deposit: "10.00", before: steps(wineOff, unansweredBack("10.00")) };
const lateSalad = {
  deposit: "20.00",
  before: steps(reopen, takeOff("Salad bowl"), unansweredBack("20.00")),
};
/** The bill the old box asked the card company to refund, counted as failed here and found here before
 * the old box's records are back; what it did once it knew is `there`. */
const foundEarly = ({ there = print, ...bill }: Partial<Parameters<typeof switched>[0]>) =>
  switched({
    ...bill,
    there: steps(checkRefunds, there),
    here: steps(countFailed, checkRefunds),
  });

it.each<[string, Parameters<typeof foundEarly>[0], Step, Record<string, number>]>([
  ["Print", lateWine, print, { "10.00": 2000 }],
  ["Close", lateWine, pressCloseOnly, { "10.00": 2000 }],
  ["the day's end", lateWine, dayEnds, { "10.00": 2000 }],
  ["records in parts", { ...lateWine, there: steps(otherSales, print) }, print, { "10.00": 2000 }],
  [
    "a full invoice before",
    { ...lateWine, before: steps(madeFull, lateWine.before) },
    print,
    { "10.00": 2000 },
  ],
  [
    "a full invoice there",
    { ...lateWine, there: steps(print, madeFull) },
    print,
    { "10.00": 2000 },
  ],
  ["10.00 of 15.00", { ...lateWine, deposit: "15.00" }, print, { "10.00": 2000 }],
  [
    "two deposits",
    { ...lateWine, beforePaid: cardDepositOf("10.00"), deposit: "5.00" },
    print,
    { "10.00": 2000 },
  ],
  ["the wine kept at 21%", { ...lateSalad, takeaway: true }, print, { "21.00": 1000 }],
  [
    "4.00 back before, 8.00, then 2.00 more there",
    {
      beforePaid: add("Snack"),
      deposit: "14.00",
      before: steps(
        ...[reopen, takeOff("Snack"), depositBack("4.00"), print],
        ...[wineOff, unansweredBack("8.00")],
      ),
      there: steps(depositBack("2.00"), print),
    },
    print,
    { "10.00": 2000 },
  ],
  [
    "8.00, then 2.00 more there",
    {
      deposit: "10.00",
      before: steps(wineOff, unansweredBack("8.00")),
      there: steps(depositBack("2.00"), print),
    },
    print,
    { "10.00": 2000 },
  ],
])(
  "closes with nothing taken or filed a bill whose late refund is found before the old box's records: %s",
  async (name, bill, finish, rates) => {
    const { box, billId, old, batches } = await foundEarly(bill);
    expect(batches > 1).toBe(name === "records in parts");
    await answerNotPaid(box, billId);
    const cents = Object.values(rates).reduce((sum, rate) => sum + rate, 0);
    const nothing = { outstanding: "0.00", overpaid: "0.00" };
    expect(await balance(box, billId)).toMatchObject({ status: "open", ...nothing });
    await finish(box, billId);
    expect(isOpen(box, billId)).toBe(false);
    expect(filedHere(box)).toEqual([]);
    expect(byRate(box, billId)).toEqual(rates);
    const others = batches > 1 ? 36 * 400 : 0;
    expect(await agencyHolds(box)).toBe(centsToDecimal(cents + others));
    const total = centsToDecimal(cents);
    expect(await balance(box, billId)).toMatchObject({ status: "settled", total, ...nothing });
    await steps(checkRefunds, reopen)(box, billId);
    await returnedTo(box, old);
    expect(await balance(box, billId)).toMatchObject({ status: "open", ...nothing });
    await print(box, billId);
    expect(filedHere(box)).toEqual([]);
  },
);

type There = "refund" | "tip" | "counted" | "whole" | "cash too";
/** A card deposit on a table whose dishes (or, for 13.00, its salad) were taken off, which the old box
 * gave back, a 20.00 salad sold here and the old box's records back. */
async function depositGone(
  how: There,
  {
    early = false,
    second = false,
    paidFirst = "",
    deposit = "10.00",
    unanswered = how === "tip" ? "8.00" : "10.00",
    later = "",
    cashHere = false,
    seenHere = false,
  } = {},
): Promise<{ box: AdvanceVenue; billId: string }> {
  const old = await provisionOldBox(main.db);
  const { seated, cardDeposit } = on(old).advances;
  const billId = await seated("Salad bowl", "Wine");
  await cardDeposit(billId, deposit, "reader");
  if (second) await cardDeposit(billId, "10.00", "reader");
  await takeOff("Salad bowl")(old, billId);
  if (deposit === "10.00") await takeOff("Wine")(old, billId);
  const back = depositBack(unanswered);
  const afterSwitch = how === "whole" || seenHere;
  if (!afterSwitch) {
    const answer = { kind: "uncertain", reason: "timeout" } as const;
    old.venue.card.scriptNextRefund({ made: "completed", answer });
    await back(old, billId);
  }
  const box = await takeOverOnCopy(old);
  if (afterSwitch) await back(old, billId);
  else await countFailed(box);
  if (how === "counted" || how === "cash too") await countFailed(old);
  if (how === "cash too") await cashWhileUnlisted(old, billId);
  else await checkRefunds(old);
  if (later) await depositBack(later)(old, billId);
  if (how === "tip") {
    const url = `/api/working-orders/${billId}/overpaid/keep-as-tip`;
    const rest = { submissionId: randomUUID(), overpaid: "2.00" };
    on(old).ok(await send(old.venue.app, old.venue.cookie, "POST", url, rest));
  }
  if (early) await checkRefunds(box);
  await answerNotPaid(box, billId);
  if (cashHere) await cashWhileUnlisted(box, billId);
  await add("Salad bowl")(box, billId);
  if (paidFirst) await payInCash(box.venue, billId, paidFirst);
  if (seenHere) {
    const made = old.venue.db.get<{ ref: string; amount: number }>(
      sql`select provider_refund_ref as ref, applied_amount as amount from refunds`,
    )!;
    await listed(box, billId, 0, made.ref, centsToDecimal(made.amount));
  }
  await returnedTo(box, old);
  return { box, billId };
}
/** Gives the deposit back in cash while the card company does not list its card refund. */
const cashWhileUnlisted: Step = async (box, billId) => {
  const { card } = box.venue;
  const { existingRefundRefs, lookupRefund } = card;
  const unlisted = async () => ({ kind: "unknown" });
  Object.assign(card, { existingRefundRefs: undefined, lookupRefund: unlisted });
  const [deposit] = (await balance(box, billId)).payments;
  const inCash = { overpaid: true, cashInstead: true } as const;
  on(box).ok(await on(box).settled.refund(billId, deposit!.id, "10.00", inCash));
  Object.assign(card, { existingRefundRefs, lookupRefund });
};
const cashThere = steps(countFailed, cashWhileUnlisted, print);
const foundHere = steps(countFailed, checkRefunds);
const paidOrNot = [
  ["once its 10.00 is paid", pay("10.00"), "0.00"],
  ["unpaid, still asking 10.00", print, "10.00"],
] as const;
it.each(
  ["10.00", "15.00", "20.00"].flatMap((deposit) =>
    paidOrNot.map((row) => [deposit, ...row] as const),
  ),
)(
  "closes a bill whose %s deposit gave 10.00 back in cash there and by card with 20.00 filed: %s",
  async (deposit, _, finish, owed) => {
    const bill = { ...lateWine, deposit, there: cashThere, here: foundHere };
    const { box, billId } = await switched(bill);
    await answerNotPaid(box, billId);
    expect(await money(box, billId)).toBe("open 20.00, 10.00 owed, 0.00 over");
    await finish(box, billId);
    expect(await money(box, billId)).toBe(`settled 20.00, ${owed} owed, 0.00 over`);
    expect(isOpen(box, billId)).toBe(false);
    expect(filedHere(box)).toEqual([]);
    await standsFiled(box, billId, { "10.00": 2000 });
    const ended = sql`select ended_by = requested_by as byAsker from invoice_corrections
      where state = 'closed'`;
    expect(box.venue.db.all(ended)).toEqual([{ byAsker: 1 }]);
  },
);

it("leaves the correction of a deposit's late refund open when the card company has not answered", async () => {
  const { box } = await switched({ ...lateWine, there: cashThere });
  const open = box.venue.db.all(sql`select id from invoice_corrections where state = 'open'`);
  expect(open).toHaveLength(1);
});

/** The card company lists a refund of the bill's `nth` deposit this box did not make. */
async function listed(
  box: AdvanceVenue,
  billId: string,
  nth: number,
  ref: string,
  amount: Decimal,
) {
  const { db, cfg } = box.venue;
  const sale = (await on(box).advances.advancesOf(billId))[nth];
  const { id } = db.get<{ id: string }>(
    sql`select p.id from payments p join bill_advances a on a.bill_payment_id = p.bill_payment_id
      where a.advance_sale_id = ${sale}`,
  )!;
  const now = new Date();
  const found = [{ providerRefundRef: ref, amount, at: now }];
  await inTx(box.venue, (tx) => storeFoundRefunds(tx, { nodeId: cfg.nodeId, now }, id, found));
}
/** Both the first deposit's refund and one of the second, made in the card company's own app, are found. */
const secondToo: Step = async (box, billId) => {
  await checkRefunds(box);
  await listed(box, billId, 1, "in-app", decimal("10.00"));
};
const cashBack: Step = async (box, billId) => {
  const own = (await balance(box, billId)).payments.find(({ saleId }) => !saleId)!;
  on(box).ok(await on(box).settled.refund(billId, own.id, "5.00"));
};

// Found here before the records come, the refund is asked of the guest again and filed off twice.
it.each<[string, There, boolean, string, number[]]>([
  ["10.00, unanswered until its records are here", "refund", false, "20.00", [-1000]],
  ["8.00 so, 2.00 kept as a tip", "tip", false, "20.00", [-800, -200]],
  ["10.00, found here before its records", "refund", true, "30.00", [-1000, -1000]],
  ["10.00, counted as failed there too", "counted", false, "20.00", [-1000]],
  ["10.00, after the switch", "whole", false, "20.00", [-1000]],
])(
  "closes a 20.00 bill after the old box gave its deposit back: %s",
  async (_, how, early, asked, takenBack) => {
    const { box, billId } = await depositGone(how, { early });
    await checkRefunds(box);
    expect(await money(box, billId)).toBe(`open 20.00, ${asked} owed, 0.00 over`);
    await payInCash(box.venue, billId, asked);
    const closed = { status: "settled", outstanding: "0.00", overpaid: "0.00" };
    expect(await balance(box, billId)).toMatchObject(closed);
    await expect(payInCash(box.venue, billId, "1.00")).rejects.toThrow("working_order.not_open");
    const filed = box.venue.db.all<{ total: number }>(sql`select total from sales order by rowid`);
    const last = asked === "30.00" ? 3000 : 2000;
    expect(filed.map(({ total }) => total)).toEqual([1000, ...takenBack, last]);
    await standsFiled(box, billId, { "10.00": 2000 });
  },
);

it.each<[string, Parameters<typeof depositGone>, Step, string]>([
  ["a second deposit then goes back", ["refund", { second: true }], secondToo, "10.00"],
  ["it went back in cash and by card", ["cash too"], checkRefunds, "10.00"],
  ["5.00 of the cash goes back", ["refund"], steps(checkRefunds, cashBack), "5.00"],
  ["5.00 so, 2.00 a tip", ["tip"], steps(checkRefunds, cashBack), "5.00"],
  ["paid here before the records", ["refund", { paidFirst: "10.00" }], checkRefunds, "10.00"],
  [
    "it went back in cash here and by card, paid before the records",
    ["refund", { cashHere: true, paidFirst: "20.00" }],
    checkRefunds,
    "10.00",
  ],
  [
    "3.00 of 13.00, the wine kept",
    ["refund", { deposit: "13.00", unanswered: "3.00" }],
    checkRefunds,
    "0.00",
  ],
  ["7.00, then 3.00", ["refund", { unanswered: "7.00", later: "3.00" }], checkRefunds, "0.00"],
])(
  "asks only what a closed bill owes whose deposit the old box gave back: %s",
  async (_, bill, then, owed) => {
    const { box, billId } = await depositGone(...bill);
    const { status, outstanding } = await balance(box, billId);
    if (status === "open") await payInCash(box.venue, billId, outstanding);
    await then(box, billId);
    expect(await balance(box, billId)).toMatchObject({ status: "settled", outstanding: owed });
    const more = owed === "0.00" ? "1.00" : owed;
    await expect(payInCash(box.venue, billId, more)).rejects.toThrow("working_order.not_open");
    expect(await balance(box, billId)).toMatchObject({ outstanding: owed, overpaid: "0.00" });
  },
);

// The card company's refund is the one the old box's correction of the deposit already holds.
it.each<[string, There, string, number, string, string?]>([
  ["5.00 of it", "whole", "5.00", 1500, "15.01"],
  ["all of it", "whole", "20.00", 0, "0.01"],
  ["5.00 of it, 2.00 of the deposit kept as a tip", "tip", "5.00", 1500, "15.01"],
  ["5.00 of it, 5.00 of the cash back before", "whole", "5.00", 1500, "10.01", "5.00"],
])(
  "hands over goodwill on a bill whose deposit the old box gave back: %s",
  async (_, how, amount, stands, over, outstanding = "0.00") => {
    const { box, billId } = await depositGone(how, { seenHere: true });
    await payInCash(box.venue, billId, "20.00");
    if (outstanding !== "0.00") await cashBack(box, billId);
    const { giveBack, previewGiveBack } = on(box).advances;
    const sale = await on(box).receipts.ownSale(billId);
    const given = (await giveBack(sale, amount)).json;
    expect(given).toMatchObject({ parts: [{ amount, cashGiven: amount }] });
    await standsFiled(box, billId, stands ? { "10.00": stands } : {});
    expect(await balance(box, billId)).toMatchObject({ outstanding, overpaid: "0.00" });
    const more = { purpose: "goodwill", amount: over, extra: "0.00", way: "cash" };
    expect((await previewGiveBack(sale, more)).status).not.toBe(200);
  },
);

/** 3.00 of a 13.00 deposit back there and 5.00 more in the card company's app, a 4.00 snack taken off
 * after closing. */
const fourOver: Step = async (box, billId) => {
  await steps(pay("20.00"), reopen, add("Snack"), pay("4.00"))(box, billId);
  await steps(reopen, takeOff("Snack"), print, checkRefunds)(box, billId);
  await listed(box, billId, 0, "in-app", decimal("5.00"));
};
const twice = { cashHere: true, paidFirst: "20.00" };
it.each<[string, Parameters<typeof depositGone>, Step, string, string?]>([
  [
    "found at the card company",
    ["whole", { ...twice, seenHere: true }],
    checkRefunds,
    "10.00",
    "10.00",
  ],
  ["found by asking about this box's own refund", ["refund", twice], checkRefunds, "10.00"],
  ["1.00 owed", ["refund", { deposit: "13.00", unanswered: "3.00" }], fourOver, "1.00", "1.00"],
])(
  "counts as returned only what a deposit's refunds left owed: %s",
  async (_, bill, then, outstanding, returned) => {
    const { box, billId } = await depositGone(...bill);
    await then(box, billId);
    expect(await balance(box, billId)).toMatchObject({ status: "settled", outstanding });
    const view = await on(box).advances.viewOf(await on(box).receipts.ownSale(billId));
    expect(view.returned).toBe(returned);
  },
);

const closeAsItStands: Step = async (box, billId) => {
  const { app, cookie } = box.venue;
  const body = { how: "unchanged", expectedRevision: await billRevisionOf(box.venue, billId) };
  on(box).ok(await send(app, cookie, "POST", `/api/working-orders/${billId}/close-reopened`, body));
};
it.each<[string, There, Step, string]>([
  ["Print", "refund", print, "10.00"],
  ["Close", "refund", closeAsItStands, "10.00"],
  ["Print, 2.00 kept as a tip", "tip", print, "8.00"],
])(
  "closes such a bill reopened, without the money Pay asks and nobody owes: %s",
  async (_, how, finish, asked) => {
    const { box, billId } = await depositGone(how);
    await checkRefunds(box);
    await steps(pay("20.00"), reopen)(box, billId);
    expect(await money(box, billId)).toBe(`open 20.00, ${asked} owed, 0.00 over`);
    await finish(box, billId);
    expect(await money(box, billId)).toBe("settled 20.00, 0.00 owed, 0.00 over");
    expect(filedHere(box)).toEqual([2000]);
    await standsFiled(box, billId, { "10.00": 2000 });
  },
);

it("closes at a cent more than was filed, whose base rounds to two cents", async () => {
  const { box, billId } = await switched({ there: wineBack });
  await steps(
    ...[reopen, takeOff("Wine"), takeOff("Salad bowl"), add("Snack"), add("Side")],
    ...[price(400, 1006), price(600, 995), print],
  )(box, billId);
  expect(filedHere(box)).toEqual([1]);
  expect(byRate(box, billId)).toEqual({ "10.00": 2001 });
});

it("files nothing while a card waits or after a crash, and once when two people press Print", async () => {
  const { box, billId } = await snackAfterWineBack(takeOff("Wine"));
  const { app, cookie, db } = box.venue;
  const card = await strandedPending(box.venue, billId, 400);
  const waiting = [
    await pressClose(box.venue, cookie, billId),
    await on(box).settled.leaveUnpaid(on(box).partyOf(billId), billId),
  ];
  expect(waiting.map(({ status }) => status)).toEqual([409, 409]);
  expect(isOpen(box, billId)).toBe(true);
  expect(filedHere(box)).toEqual([]);
  db.run(sql`update bill_payments set state = 'failed', failed_at = created_at where id = ${card}`);
  const before = on(box).everythingFiled();
  db.run(sql`create trigger dies before update of closed_at on bill_reopenings
    begin select raise(abort, 'dies'); end`);
  expect((await pressPrint(box, billId)).status).toBe(500);
  expect(on(box).everythingFiled()).toEqual(before);
  db.run(sql`drop trigger dies`);
  const body = { how: "print", expectedRevision: await billRevisionOf(box.venue, billId) };
  const press = () =>
    send(app, cookie, "POST", `/api/working-orders/${billId}/close-reopened`, body);
  const answers = await Promise.all([press(), press()]);
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(await press()).toMatchObject({ status: 409, json: { code: "working_order.out_of_date" } });
  expect(filedHere(box)).toEqual([400]);
  expect(byRate(box, billId)).toEqual({ "10.00": 2400 });
});

// 6.00 is right; the box says 20.00, as the set menu's 14.00 may be the salad charged again.
it("never says 26.00 is over when both boxes took the salad off and a set menu was sold here", async () => {
  const there = steps(reopen, takeOff("Salad bowl"), print);
  const { box, billId } = await switched({ deposit: "10.00", there, here: setMenuForSalad });
  expect(filedHere(box)).toEqual([-2000, 1400]);
  expect(await money(box, billId)).toBe("settled 4.00, -20.00 owed, 20.00 over");
});

it("refuses to close on the Dashboard a bill that comes out even while its deposit's correction waits", async () => {
  const { box, billId } = await switched({
    beforePaid: (old, id) => on(old).advances.advance(id, "10.00"),
    there: madeFull,
    here: goodwill("5.00"),
  });
  await reopen(box, billId);
  await on(box).onAdvance.discount(billId, "Salad bowl", "4.00");
  await depositBack("4.00")(box, billId);
  const { venue } = box;
  const jobs = () => venue.db.get(sql`select count(*) as n from print_jobs`);
  const before = jobs();
  const revision = await billRevisionOf(venue, billId);
  const deps = { ...venue, admission: testTradingAdmission() };
  const cfg = { ...venue.cfg, origin: jobOrigin("dashboard") };

  await expect(
    inTx(venue, (tx) => closeReopenedOnDashboard(tx, deps, cfg, billId, revision, venue.adminId)),
  ).rejects.toMatchObject({ code: "bill.changed_since_last_close" });

  expect(isOpen(box, billId)).toBe(true);
  expect(filedHere(box)).toEqual([-500]);
  expect(jobs()).toEqual(before);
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
  await fullSeriesOn(box, billId);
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
const allOff = steps(wineOff, takeOff("Salad bowl"));
const threeBack = steps(reopen, print, goodwill("3.00"), reopen);
const wine10 = { there: wineBack, here: goodwill("10.00") };
const side10 = { there: sideSold, here: goodwill("10.00") };
const sideFull = { there: steps(sideSold, madeFull) };
const full5 = { there: madeFull, here: goodwill("5.00") };
const full25 = { there: madeFull, here: goodwill("25.00") };
const taken = { takeaway: true } as const;
const advance: Step = (old, id) => on(old).advances.advance(id, "10.00");
const deposit = { beforePaid: advance };
/** 5.00 of the 25.00 comes from the deposit. */
const sideDeposit = { ...deposit, there: sideSold, here: goodwill("25.00") };
const wineSnack = steps(wineOff, add("Snack"));
const customer = steps(changeCustomer, snack);
/** The full invoice leaves out 5.00 given back before the switch. */
const leftOut: Parameters<typeof switched>[0] = {
  beforePaid: ({ venue }, id) => payPart(venue, id, { reader: "15.00" }),
  before: goodwill("5.00"),
  there: madeFull,
  here: cardGoodwill("3.00", ownSale),
};
const sideOff = steps(sideSold, reopen, takeOff("Side"), handBack("6.00"), print);
const onThird = { there: madeFull, onThird: goodwill("5.00") };

// Named by what the old box did, then what was given back here and done once its records were here.
it.each<[string, Parameters<typeof switched>[0], Step, number[], Record<string, number>]>([
  ["side, full; 3.00", sideFull, steps(threeBack, add("Snack")), [-300, -200], { "10.00": 3100 }],
  ["side, full; 3.00; side", sideFull, steps(threeBack, add("Side")), [-300], { "10.00": 3300 }],
  [
    "side, full; reopened before the news; snack",
    { ...sideFull, here: reopen },
    add("Snack"),
    [-200],
    { "10.00": 3400 },
  ],
  ["wine off; 10.00; all off", wine10, allOff, [-1000, -1000], {}],
  ["side; 10.00; all off", side10, allOff, [-1000, -2600], {}],
  ["side, full; 10.00; all off", sideFull, steps(goodwill("10.00"), allOff), [-1000, -2600], {}],
  ["side; 10.00; 21% off", { ...taken, ...side10 }, wineOff, [-1000, -1600], { "10.00": 1000 }],
  ["21% off; 10.00; snack", { ...taken, ...wine10 }, wineSnack, [-1000, 400], { "10.00": 1400 }],
  ["side; 25.00; snack", sideDeposit, snack, [-1000, -1500, -200], { "10.00": 900 }],
  ["full; 5.00; snack", full5, snack, [-500, 400], { "10.00": 2900 }],
  ["full; 25.00; snack", full25, snack, [-2500, 400], { "10.00": 900 }],
  [
    "full; 25.00 at two rates; snack",
    { ...taken, ...full25 },
    snack,
    [-2500, 400],
    { "10.00": 733, "21.00": 167 },
  ],
  [
    "full; 25.00, 10.00 of it from the deposit; snack",
    { ...deposit, ...full25 },
    snack,
    [-1000, -1500, 400],
    { "10.00": 900 },
  ],
  ["full leaving out 5.00; 3.00; snack", leftOut, snack, [-300, 400], { "10.00": 2600 }],
  ["side off; 5.00; snack", { ...full5, there: sideOff }, snack, [-500, 400], { "10.00": 2900 }],
  ["full; 5.00; customer", full5, customer, [-500, -3000, 3000, 400], { "10.00": 2900 }],
  ["full; 5.00 on a third box; snack", onThird, snack, [-500, 400], { "10.00": 2900 }],
])(
  "counts what was filed once, no VAT rate below zero: %s",
  async (_, bill, here, filed, rates) => {
    const { box, billId } = await switched(bill);
    await here(box, billId);
    const before = filedHere(box).length;
    const { app, cookie } = box.venue;
    const url = `/api/invoice-delivery-options?orderId=${billId}`;
    const says = (await send(app, cookie, "GET", url)).json;
    await print(box, billId);
    expect(says).toHaveProperty(filed.length > before ? "correctionDue" : "nothingToCorrect");
    expect(isOpen(box, billId)).toBe(false);
    expect(filedHere(box)).toEqual(filed);
    await standsFiled(box, billId, rates);
  },
);

const madeFullHere = { there: goodwill("5.00"), here: steps(fullSeriesOn, madeFull) };
const menuFirst = steps(setMenuForSalad, snack);
const withMenu = { ...madeFullHere, deposit: "10.00" };
const newRate = { ...taken, there: madeFull };
const snackLine = { dish: "Snack", gross: "4.00" };
const wineLine = { dish: "Wine", gross: "10.00" };

it.each<[string, Parameters<typeof switched>[0], Step, Record<string, number>, typeof wineLine]>([
  ["on a full invoice made here", madeFullHere, snack, { "10.00": 2900 }, snackLine],
  ["after a set menu", withMenu, menuFirst, { "10.00": 2300 }, snackLine],
  ["whose VAT rate changed", newRate, atNewRate, { "10.00": 3000 }, wineLine],
])("names the dish on the paper %s", async (_, bill, here, rates, line) => {
  const { box, billId } = await switched(bill);
  await steps(here, print)(box, billId);
  await standsFiled(box, billId, rates);
  const { id } = box.venue.db.get<{ id: string }>(
    sql`select id from sales order by rowid desc limit 1`,
  )!;
  expect((await on(box).advances.readTicket(id)).lines.at(-1)).toMatchObject({
    descriptions: { "es-ES": `${line.dish} (customer)` },
    gross: line.gross,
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

it.each([
  ["eaten in", "seated", { "10.00": 3000 }],
  ["taken away", "seatedTakeaway", { "10.00": 2000, "21.00": 1000 }],
] as const)(
  "gives back once 5.00 of a payment on account on a printed bill both boxes corrected, %s",
  async (_, seat, rates) => {
    const old = await provisionOldBox(main.db);
    const billId = await on(old).advances[seat]("Salad bowl", "Wine", "Small plate");
    await on(old).advances.advance(billId, "15.00");
    await on(old).onAdvance.print(billId);
    const box = await takeOverOnCopy(old);
    await answerNotPaid(box, billId);
    await steps(reopen, takeOff("Wine"), print)(old, billId);
    await returnedTo(box, old);
    await steps(reopen, takeOff("Small plate"), print)(box, billId);
    expect(await money(box, billId)).toBe("placed 30.00, 15.00 owed, 0.00 over");
    const before = filedHere(box);
    const { db } = box.venue;
    const drawers = () => db.all(sql`select id from print_jobs where kind = 'drawer'`).length;
    const opened = drawers();
    const paid = await depositOf(box, billId);
    const body = await on(box).advances.pressBody(paid, "5.00");
    for (const time of ["first", "again"]) {
      on(box).ok(await on(box).advances.press(paid, body));
      expect(filedHere(box), time).toEqual([...before, -500, 500]);
      expect(await money(box, billId)).toBe("placed 30.00, 20.00 owed, 0.00 over");
      expect(await on(box).advances.refundsOf(paid)).toEqual([
        { appliedAmount: 500, state: "completed" },
      ]);
      expect(drawers()).toBe(opened + 1);
    }
    await standsFiled(box, billId, rates);
  },
);

it("calls the correction a cancellation when nothing of a meal with a returned deposit is left", async () => {
  const { box, billId } = await switched({ deposit: "10.00", there: sideSold });
  await steps(reopen, takeOff("Salad bowl"), takeOff("Wine"))(box, billId);
  await steps(depositBack("10.00"), print)(box, billId);
  expect(await money(box, billId)).toBe("settled 0.00, -20.00 owed, 20.00 over");
  expect(filedHere(box)).toEqual([-1000, -2600]);
  const [, own] = await inTx(box.venue, (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.nodeId, box.venue.cfg.nodeId)),
  );
  expect(await inTx(box.venue, (tx) => cancelsWhatItCorrects(tx, own!.id))).toBe(true);
  await standsFiled(box, billId, {});
});
