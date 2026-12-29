import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { correctionTargetFor, listOpenIncidents, readWaitingCustomers } from "@waitron/core";
import { invoiceSeries } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { centsToDecimal, decimal, saleId as brandSaleId } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { raiseCorrectedTwice } from "./bill-refund-alerts.js";
import { reopenedMoneyAt } from "./reopened-bill-money.js";
import { addDish } from "./testing/added-dish.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { correctCustomer, repeatRefused, replaceRefused } from "./testing/customer-fix.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import {
  CUSTOMER_TAX_ID,
  chooseFullInvoice,
  makeFullInvoice,
  saleOf,
} from "./testing/full-invoice-give-back.js";
import { LIGHTHOUSE, moveTo } from "./testing/moved-deferred-invoice.js";
import { setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import { billRevisionOf, dishesOf, reopenInPlace } from "./testing/split-after-print-fixture.js";
import {
  answerNotPaid,
  comesBack,
  provisionOldBox,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { storeWaitingCustomer } from "./waiting-customer.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
type Do = (box: AdvanceVenue, id: string) => Promise<unknown>;
const steps =
  (...all: Do[]): Do =>
  async (box, id) => {
    for (const step of all) await step(box, id);
  };

const isOpen = (box: AdvanceVenue, id: string) => {
  const reopening = on(box).reopeningOf(id) as { how: string | null } | undefined;
  return reopening !== undefined && reopening.how === null;
};
const totals = ({ venue: { db } }: AdvanceVenue) =>
  db.all<{ total: number }>(sql`select total from sales order by rowid`).map(({ total }) => total);
const alerts = async ({ venue }: AdvanceVenue) => {
  await raiseCorrectedTwice(venue.db, new Date());
  return (await inTx(venue, listOpenIncidents)).map(({ code }) => code);
};
const total = async (box: AdvanceVenue, id: string) => (await on(box).onAdvance.balance(id)).total;

const reopen: Do = async (box, id) => {
  if (!isOpen(box, id)) await on(box).reopen(id);
};
/** Print, which leaves the bill at the total Pay showed just before it. */
const print: Do = async (box, id) => {
  const atPay = await total(box, id);
  on(box).ok(await on(box).onAdvance.close(id));
  expect(isOpen(box, id)).toBe(false);
  expect(await total(box, id)).toBe(atPay);
};

/** Reopens the bill if it is closed and takes `dishes` off, or every one when none is named; "#2"
 * after a name takes the second of them. */
const takeOff =
  (...dishes: string[]): Do =>
  async (box, id) => {
    await reopen(box, id);
    const { venue } = box;
    const held = (await dishesOf(venue, id)).filter(
      ({ lineTotal, setMenuRole }) => lineTotal > 0 || setMenuRole === "dish",
    );
    const lines =
      dishes.length === 0
        ? held.filter(({ setMenuRole }) => setMenuRole !== "set_menu")
        : dishes.map((dish) => {
            const [name, nth = "1"] = dish.split("#");
            return held.filter((line) => line.name === name)[Number(nth) - 1]!;
          });
    for (const { lineNo, sentAt } of lines) {
      const allowed = {
        closeConfirmed: true,
        preparationStarted: sentAt !== null,
        reasonId: await inTx(venue, cancelReasonId),
        approver: { personId: venue.adminId, pin: "1234" },
      };
      on(box).ok(
        await cancelItemHttp(venue.db, venue.app, venue.cookie, id, lineNo, undefined, allowed),
      );
    }
  };
const off = (...dishes: string[]) => steps(takeOff(...dishes), print);
const order =
  (dish: string, release: "hold" | "fire" = "fire", quantity = "1"): Do =>
  async (box, id) => {
    if (release === "fire") await reopen(box, id);
    const party = { partyId: on(box).partyOf(id), tabId: id };
    await addDish(box.venue, party, box.offerFor(dish), release, quantity);
  };
const priceOff =
  (amount: string, dish?: string): Do =>
  async (box, id) => {
    await reopen(box, id);
    const { discountDish, billDiscount } = on(box).settled;
    on(box).ok(dish ? await discountDish(id, dish, amount) : await billDiscount(id, amount));
  };
/** Takes the bill's one discount away. */
const removeDiscount: Do = async (box, id) => {
  await reopen(box, id);
  const { venue } = box;
  const [held] = venue.db.all<{ id: string }>(sql`select id from bill_discounts`);
  const path = `/api/working-orders/${id}/discounts/${held!.id}`;
  const answer = await send(venue.app, venue.cookie, "DELETE", path, {
    submissionId: randomUUID(),
    expectedRevision: await billRevisionOf(venue, id),
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, id)),
    approver: { personId: venue.adminId, pin: "1234" },
  });
  on(box).ok(answer);
};
/** Moves the Wine to a bill of its own, paid there. */
const wineToItsOwnBill: Do = async (box, id) => {
  await reopen(box, id);
  const own = await on(box).moveToNewBill(id, 2);
  on(box).ok(await on(box).advances.cash(own, "10.00"));
  if (isOpen(box, id)) await print(box, id);
};
const giveBack =
  (amount: string): Do =>
  async (box, id) =>
    on(box).advances.giveBack(await saleOf(box.venue, id), amount);
const toFull: Do = async ({ venue }, id) =>
  makeFullInvoice(venue.app, venue.cookie, await saleOf(venue, id));
const nothing: Do = async () => {};
/** Change customer moves the bill's full invoice, wherever it stands, to another customer. */
const toOtherCustomer: Do = async ({ venue }, id) => {
  const own = brandSaleId(await saleOf(venue, id));
  await moveTo({ venue }, await inTx(venue, (tx) => correctionTargetFor(tx, own)));
};

/** Dishes to take away, so that the Wine is at 21% and the rest at 10%, paid in cash. */
const paid =
  (amount: string, ...dishes: Parameters<ReturnType<typeof on>["advances"]["seatedTakeaway"]>) =>
  async (box: AdvanceVenue, full = false) => {
    const id = await on(box).advances.seatedTakeaway(...dishes);
    if (full) await chooseFullInvoice(box.venue, id);
    on(box).ok(await on(box).advances.cash(id, amount));
    return id;
  };
/** 42.00: the Wine's 10.00 at 21%, the rest at 10%. */
const paid42 = paid("42.00", "Salad bowl", "Wine", "Side", "Side");

/** The box that took over from one holding a bill of `setUp`: the old one did `there` to it after
 * the last copy, this one `before` before the old one's records came back. */
async function switched({
  setUp = paid42 as (box: AdvanceVenue) => Promise<string>,
  there = off("Wine"),
  before = nothing,
}) {
  const old = await provisionOldBox(main.db);
  const id = await setUp(old);
  const now = await takeOverOnCopy(old);
  const { nodeId } = now.venue.cfg;
  await inTx(now.venue, (tx) =>
    tx.insert(invoiceSeries).values({ nodeId, code: "NX", purpose: "full" }),
  );
  await there(old, id);
  const asked = sql`select 1 from working_orders where id = ${id} and before_restore = 1`;
  if (now.venue.db.all(asked).length > 0) await answerNotPaid(now, id);
  await before(now, id);
  await comesBack(old, now);
  return { old, now, id };
}

/** In cents by VAT rate, what is left of every document of the table. */
type Left = Record<string, number>;
/** The table's documents come to `left`, and the agency holds that, or `held` when the old box sold
 * a bill this box has not; closing the bill again files nothing. */
async function comesTo(box: AdvanceVenue, id: string, left: Left, held?: string) {
  const { filedByRate } = on(box).onAdvance;
  expect(filedByRate(id)).toEqual(left);
  const agency = standInAgency();
  await agency.file(box);
  const cents = Object.values(left).reduce((sum, rate) => sum + rate, 0);
  expect(agency.holds(box)).toBe(held ?? centsToDecimal(cents));
  const filed = totals(box);
  const again = await reopenInPlace(box.venue, id);
  if (again.status === 200) on(box).ok(await on(box).onAdvance.close(id, "unchanged"));
  else expect([again.json.code, cents]).toEqual(["bill.closed_at_zero", 0]);
  expect(totals(box)).toEqual(filed);
}

const NO_WINE = { "10.00": 3200 };
const MOVED = steps(toOtherCustomer, off("Wine"));
const THEN_MOVED = steps(off("Wine"), toOtherCustomer);

describe.each<[string, { full?: true; there?: Do; before?: Do }]>([
  ["a receipt", {}],
  ["a full invoice", { full: true }],
  ["a receipt made a full invoice here before", { before: toFull }],
  ["a receipt made a full invoice there after", { there: steps(off("Wine"), toFull) }],
  ["a receipt made a full invoice there first", { there: steps(toFull, off("Wine")) }],
  ["the same, open here meanwhile", { there: steps(toFull, off("Wine")), before: reopen }],
  ["a full invoice to a new customer there first", { full: true, there: MOVED }],
  ["the same, open here", { full: true, there: MOVED, before: reopen }],
  ["a full invoice, then to a new customer there,", { full: true, there: THEN_MOVED }],
  ["a receipt made a full invoice on both", { there: steps(off("Wine"), toFull), before: toFull }],
])("%s the old box took the 10.00 Wine off", (_, { full, ...boxes }) => {
  it.each<[string, Do, number[], Left]>([
    ["nothing when nothing more is off", reopen, [], NO_WINE],
    ["nothing when the same Wine is off", takeOff("Wine"), [], NO_WINE],
    ["6.00 when a Side is off too", takeOff("Wine", "Side"), [-600], { "10.00": 2600 }],
    ["32.00 when every dish is off", takeOff(), [-3200], {}],
  ])("files %s", async (_what, here, files, left) => {
    const { old, now, id } = await switched({ setUp: (box) => paid42(box, full), ...boxes });
    const before = totals(now);
    await here(now, id);
    await print(now, id);
    expect(totals(now).slice(before.length)).toEqual(files);
    await comesBack(old, now);
    await comesTo(now, id, left);
  });
});

interface Case {
  setUp?: (box: AdvanceVenue) => Promise<string>;
  there?: Do;
  before?: Do;
  /** What staff here do once the old box's records are back. */
  after: Do;
  /** What the documents come to, in cents, in the order this box holds them. */
  filed: number[];
  left: Left;
  held?: string;
  /** Whether the Dashboard says two boxes corrected the receipt. */
  alert?: true;
}
const reprint = steps(reopen, print);
const ODD = paid("49.00", "Wine", "Soup bowl", "Small plate", "Wine box");
const NO_SIDE = { "10.00": 2000, "21.00": 1000 };
const PLATES = paid("30.00", ["Small plate", "2"], "Salad bowl");
/** 24.00: the Salad bowl as a 14.00 set menu, and the Wine. */
async function withSetMenu(box: AdvanceVenue) {
  await inTx(box.venue, async (tx) => {
    const [dish] = tx.all<{ menu: string; id: string }>(sql`select menu_id as menu,
      product_id as id from menu_items where id = ${box.offerFor("Salad bowl")}`);
    await setMenuOnFullMenu(tx, dish!.menu, dish!.id);
  });
  const id = await on(box).advances.seated("Salad bowl", "Wine");
  on(box).ok(await on(box).advances.cash(id, "24.00"));
  return id;
}

/** 30.00 to take away, then `changes` staff made before the last copy, the bill left open. */
const leftOpen =
  (changes: Do) =>
  async (box: AdvanceVenue, full = false, madeFull = nothing) => {
    const id = await paid("30.00", "Salad bowl", "Wine")(box, full);
    await steps(madeFull, reopen, changes)(box, id);
    return id;
  };

const FIXED = { ...LIGHTHOUSE, taxId: CUSTOMER_TAX_ID, legalName: "Harbour Foods International" };
const CASES: Record<string, Case> = {
  "the same Wine off here once the records are back": {
    after: off("Wine"),
    filed: [4200, -1000],
    left: NO_WINE,
  },
  "the same Wine off on both before the records came back counts once": {
    before: off("Wine"),
    after: reprint,
    filed: [4200, -1000, -1000, 1000],
    left: NO_WINE,
    alert: true,
  },
  "the same on a full invoice made here": {
    before: steps(toFull, off("Wine")),
    after: reprint,
    filed: [4200, -4200, 4200, -1000, -1000, 1000],
    left: NO_WINE,
    alert: true,
  },
  "one of two Wines off on both, which left the receipt at 0.00": {
    setUp: paid("20.00", "Wine", "Wine"),
    before: off("Wine"),
    after: reprint,
    filed: [2000, -1000, -1000, 1000],
    left: { "21.00": 1000 },
    alert: true,
  },
  "every dish off on both": {
    there: off(),
    before: off(),
    after: reprint,
    filed: [4200, -4200, -4200, 4200],
    left: {},
    alert: true,
  },
  "each took different dishes off, and one the same": {
    there: off("Wine", "Side"),
    before: off("Wine", "Salad bowl"),
    after: reprint,
    filed: [4200, -3000, -1600, 1000],
    left: { "10.00": 600 },
    alert: true,
  },
  "a Side off there after this box had closed the bill with no dish": {
    there: off("Side"),
    before: off(),
    after: reprint,
    filed: [4200, -4200, -600, 600],
    left: {},
    alert: true,
  },
  "the Wine moved to its own bill and sold on both": {
    there: wineToItsOwnBill,
    before: wineToItsOwnBill,
    after: reprint,
    filed: [4200, -1000, 1000, -1000, 1000],
    left: NO_WINE,
    held: "42.00",
    alert: true,
  },
  "a Side off there, the Wine moved to its own bill here": {
    there: off("Side"),
    after: wineToItsOwnBill,
    filed: [4200, -600, -1000, 1000],
    left: { "10.00": 2600, "21.00": 1000 },
    alert: true,
  },
  "a Snack never sent, taken off on both": {
    setUp: async (box) => {
      const id = await on(box).advances.seatedTakeaway("Salad bowl");
      await order("Snack", "hold")(box, id);
      on(box).ok(await on(box).advances.cash(id, "24.00"));
      return id;
    },
    there: off("Snack"),
    before: off("Snack"),
    after: reprint,
    filed: [2400, -400, -400, 400],
    left: { "10.00": 2000 },
    alert: true,
  },
  "a plate off there, its 2.50 discount taken away here": {
    setUp: async (box) => {
      const id = await on(box).advances.seatedTakeaway("Small plate", "Salad bowl");
      on(box).ok(await on(box).settled.discountDish(id, "Small plate", "2.50"));
      on(box).ok(await on(box).advances.cash(id, "22.50"));
      return id;
    },
    there: off("Small plate"),
    after: steps(removeDiscount, print),
    filed: [2250, -250, 250],
    left: { "10.00": 2250 },
    alert: true,
  },
  "half off a plate on both": {
    setUp: PLATES,
    there: steps(priceOff("2.50", "Small plate"), print),
    after: steps(priceOff("2.50", "Small plate"), print),
    filed: [3000, -250],
    left: { "10.00": 2750 },
  },
  "a Salad off there, then 8.35 off it here": {
    setUp: paid("25.00", "Salad bowl", "Small plate"),
    there: off("Salad bowl"),
    after: steps(priceOff("8.35", "Salad bowl"), print),
    filed: [2500, -2000],
    left: { "10.00": 500 },
  },
  "3.33 off the bill there, every dish off here": {
    setUp: ODD,
    there: steps(priceOff("3.33"), print),
    after: off(),
    filed: [4900, -333, -4567],
    left: {},
    alert: true,
  },
  "the dish of a set menu off on both": {
    setUp: withSetMenu,
    there: off("Salad bowl"),
    before: off("Salad bowl"),
    after: reprint,
    filed: [2400, -1400, -1400, 1400],
    left: { "10.00": 1000 },
    alert: true,
  },
  "the dish of a set menu off there, the Wine here": {
    setUp: withSetMenu,
    there: off("Salad bowl"),
    after: off("Wine"),
    filed: [2400, -1400, -1000],
    left: {},
    alert: true,
  },
  "a printed bill nobody paid": {
    setUp: async (box) => (await on(box).printedUnpaid()).tabId,
    there: off("Croquettes"),
    after: off(),
    filed: [3000, -1000, -2000],
    left: {},
    alert: true,
  },
  "a full invoice whose customer the old box changed while the bill was open here": {
    async there(box, id) {
      const full = await makeFullInvoice(
        box.venue.app,
        box.venue.cookie,
        await saleOf(box.venue, id),
      );
      const customer = { taxId: CUSTOMER_TAX_ID, legalName: "Quayside SL", countryCode: "ES" };
      await correctCustomer(box.venue, full.invoiceSaleId, customer, "4 Quay Street, Madrid");
    },
    before: reopen,
    after: off("Wine"),
    filed: [4200, -4200, 4200, 0, -1000],
    left: NO_WINE,
  },
  "a full invoice moved to another customer there, a Side off here": {
    setUp: (box) => paid42(box, true),
    there: toOtherCustomer,
    after: off("Side"),
    filed: [4200, -4200, 4200, -600],
    left: { "10.00": 2600, "21.00": 1000 },
  },
  "the same, open here meanwhile": {
    setUp: (box) => paid42(box, true),
    there: toOtherCustomer,
    before: reopen,
    after: off("Side"),
    filed: [4200, -4200, 4200, -600],
    left: { "10.00": 2600, "21.00": 1000 },
  },
  "the same, 1.00 given back there first and nothing off here": {
    setUp: (box) => paid42(box, true),
    there: steps(giveBack("1.00"), toOtherCustomer),
    after: reprint,
    filed: [4200, -100, -4100, 4100],
    left: { "10.00": 3124, "21.00": 976 },
  },
  "a Salad bowl off here first, then the same, then a Side off here": {
    setUp: (box) => paid42(box, true),
    there: toOtherCustomer,
    before: off("Salad bowl"),
    after: off("Side"),
    filed: [4200, -2000, -4200, 4200, -600],
    left: { "10.00": 600, "21.00": 1000 },
  },
  "a full invoice the agency refused and the old box replaced while the bill was open here": {
    async there(box, id) {
      const { app, cookie } = box.venue;
      const full = await makeFullInvoice(app, cookie, await saleOf(box.venue, id));
      await replaceRefused(box.venue, full.invoiceSaleId);
    },
    before: reopen,
    after: off("Wine"),
    filed: [4200, -4200, 4200, 4200, -1000],
    left: NO_WINE,
  },
  "a Side on it at the last copy, the customer's details corrected there, closed here": {
    setUp: (box) => leftOpen(order("Side"))(box, true),
    there: async (box, id) =>
      void (await correctCustomer(box.venue, await saleOf(box.venue, id), FIXED, "4 Quay Street")),
    after: print,
    filed: [3000, 0, 600],
    left: { "10.00": 2600, "21.00": 1000 },
  },
  "5.00 given back there, 2.00 off the bill here": {
    setUp: paid("30.00", "Salad bowl", "Wine"),
    there: giveBack("5.00"),
    after: steps(priceOff("2.00"), print),
    filed: [3000, -500, -200],
    left: { "10.00": 1534, "21.00": 766 },
    alert: true,
  },
  "a Side on it at the last copy, paid on both": {
    setUp: leftOpen(order("Side")),
    there: print,
    before: print,
    after: reprint,
    filed: [3000, 600, 600, -600],
    left: { "10.00": 2600, "21.00": 1000 },
    alert: true,
  },
  "a Side on it at the last copy, paid on both and taken off on both": {
    setUp: leftOpen(order("Side")),
    there: steps(print, off("Side")),
    before: print,
    after: off("Side"),
    filed: [3000, 600, 600, -600, -600],
    left: NO_SIDE,
    alert: true,
  },
  // Limits the rule keeps.
  "a different one of two plates in one row off on each stays 5.00 high until taken off again": {
    setUp: PLATES,
    there: off("Small plate"),
    after: off("Small plate#2"),
    filed: [3000, -500],
    left: { "10.00": 2500 },
    alert: true,
  },
  "the same, the other plate then taken off as the alert asks": {
    setUp: PLATES,
    there: off("Small plate"),
    after: steps(off("Small plate#2"), off("Small plate")),
    filed: [3000, -500, -500],
    left: { "10.00": 2000 },
    alert: true,
  },
  "a Side on it at the last copy, paid on both and taken off here stays 6.00 high": {
    setUp: leftOpen(order("Side")),
    there: print,
    before: print,
    after: off("Side"),
    filed: [3000, 600, 600, -600],
    left: { "10.00": 2600, "21.00": 1000 },
    alert: true,
  },
  "the dish of a set menu off there, off here too and ordered again stays 14.00 low": {
    setUp: withSetMenu,
    there: off("Salad bowl"),
    after: steps(takeOff("Salad bowl"), order("Salad bowl"), print),
    filed: [2400, -1400],
    left: { "10.00": 1000 },
    alert: true,
  },
};

it.each(Object.entries(CASES))(
  "%s",
  async (_name, { after, filed, left, held, alert, ...boxes }) => {
    const { now, id } = await switched(boxes);
    await after(now, id);
    expect(isOpen(now, id)).toBe(false);
    expect(totals(now)).toEqual(filed);
    await comesTo(now, id, left, held);
    expect(await alerts(now)).toEqual(alert ? ["bill.corrected_twice"] : []);
  },
);

it("charges once a Snack both boxes held at the last copy, which the old box filed", async () => {
  const { now, id } = await switched({
    setUp: async (box) => {
      const bill = await paid42(box);
      await order("Snack")(box, bill);
      return bill;
    },
    there: print,
  });
  await reprint(now, id);
  expect(totals(now)).toEqual([4200, 400]);
  await comesTo(now, id, { "10.00": 3600, "21.00": 1000 });
});

it.each([false, true])(
  "closes at 35.00 after 1.00 given back here and a reopening, a Side sold there (full invoice: %s)",
  async (full) => {
    const { now, id } = await switched({
      setUp: (box) => paid("30.00", "Salad bowl", "Wine")(box, full),
      there: steps(order("Side"), print),
    });
    await giveBack("1.00")(now, id);
    await reopen(now, id);
    expect(await on(now).onAdvance.balance(id)).toMatchObject({ outstanding: "6.00" });
    on(now).ok(await on(now).onAdvance.close(id, "unchanged"));
    expect(totals(now)).toEqual([3000, 600, -100]);
    expect(await total(now, id)).toBe("35.00");
    await comesTo(now, id, { "10.00": 2528, "21.00": 972 });
  },
);

it("counts what each of three boxes filed", async () => {
  const old = await provisionOldBox(main.db);
  const id = await paid42(old);
  const second = await takeOverOnCopy(old);
  const third = await takeOverOnCopy(second, "P");
  await off("Wine")(old, id);
  await off("Side")(second, id);
  for (const from of [old, second]) await comesBack(from, third);
  expect(totals(third)).toEqual([4200, -1000, -600]);
  await off("Wine", "Side", "Side#2")(third, id);
  expect(totals(third).slice(3)).toEqual([-600]);
  await comesTo(third, id, { "10.00": 2000 });
});

const HAM = order("Loose ham", "fire", "0.350");
/** What staff did before the last copy, then what the old box did, and where that left the bill. */
const UNTOUCHED: [string, Do, Do, Left][] = [
  ["0.350 kg of ham paid", HAM, print, { "10.00": 3400, "21.00": 1000 }],
  ["a Side taken off with the Wine", order("Side"), off("Side", "Wine"), { "10.00": 2000 }],
  [
    "one of two Sides taken off",
    steps(order("Side"), order("Side")),
    off("Side"),
    { "10.00": 2600, "21.00": 1000 },
  ],
  [
    "a 5.00 discount removed and a Side sold",
    priceOff("5.00"),
    steps(removeDiscount, order("Side"), print),
    { "10.00": 2600, "21.00": 1000 },
  ],
];

it("names the dish taken off here, not another at its price, on an invoice the old box took one off and moved", async () => {
  const { now, id } = await switched({
    setUp: async (box) => {
      const bill = await on(box).advances.seatedTakeaway("Salad bowl", "Side", "Small plate");
      await chooseFullInvoice(box.venue, bill);
      on(box).ok(await on(box).settled.discountDish(bill, "Side", "1.00"));
      on(box).ok(await on(box).advances.cash(bill, "30.00"));
      return bill;
    },
    there: steps(off("Salad bowl"), toOtherCustomer),
  });
  await off("Side")(now, id);
  expect(totals(now)).toEqual([3000, -2000, -1000, 1000, -500]);
  const named = sql`select name from sale_lines
    where sale_id = (select id from sales order by rowid desc limit 1)`;
  expect(now.venue.db.all(named)).toEqual([{ name: "Side" }]);
  await comesTo(now, id, { "10.00": 500 });
});

it("takes back a 5.00 discount given and filed here, on a bill the old box sold a Side on", async () => {
  const { now, id } = await switched({
    setUp: leftOpen(nothing),
    there: steps(order("Side"), print),
    before: steps(priceOff("5.00"), print),
  });
  expect(totals(now)).toEqual([3000, -500, 600]);
  await steps(removeDiscount, print)(now, id);
  await comesTo(now, id, { "10.00": 2600, "21.00": 1000 });
});

/** Change customer on the bill, reopened if it is closed: `customer` waits until it closes. */
const waits =
  (customer: typeof LIGHTHOUSE): Do =>
  async (box, id) => {
    await reopen(box, id);
    const { venue } = box;
    const own = brandSaleId(await saleOf(venue, id));
    await inTx(venue, async (tx) =>
      storeWaitingCustomer(tx, id, {
        invoiceSaleId: await correctionTargetFor(tx, own),
        customer,
        askedBy: venue.operatorId,
        approvedBy: venue.adminId,
        delivery: null,
        files: customer === FIXED ? "corrected" : "new",
      }),
    );
  };

it.each([
  ["a receipt, a new customer", false, LIGHTHOUSE],
  ["a full invoice, a new customer", true, LIGHTHOUSE],
  ["a full invoice, its customer's details corrected", true, FIXED],
])(
  "files a customer waiting at the last copy only on the old box, which closed the bill: %s",
  async (_, full, customer) => {
    const setUp = async (box: AdvanceVenue) => {
      const id = await paid42(box, full);
      await waits(customer)(box, id);
      return id;
    };
    const there: Do = async (box, id) => on(box).ok(await on(box).onAdvance.close(id));
    const { now, id } = await switched({ setUp, there });
    const filed = totals(now);
    await off("Side")(now, id);
    expect(totals(now)).toEqual([...filed, -600]);
    expect(await inTx(now.venue, (tx) => readWaitingCustomers(tx, [id]))).toEqual(new Map());
    await comesTo(now, id, { "10.00": 2600, "21.00": 1000 });
  },
);

describe("a full invoice whose customer's details the old box corrected while the bill was open here", () => {
  const there: Do = async ({ venue }, id) =>
    correctCustomer(venue, await saleOf(venue, id), FIXED, "4 Quay Street");
  const setUp = (box: AdvanceVenue) => paid42(box, true);

  it("sends the correction of a Side taken off here", async () => {
    const { now, id } = await switched({ setUp, there, before: takeOff("Side") });
    const db = now.venue.db;
    const [paid] = db.all<{ id: string }>(sql`select bill_payment_id as id from tenders`);
    const { ok, settled } = on(now);
    ok(await settled.refund(id, paid!.id, "6.00", { overpaid: true }));
    expect(totals(now)).toEqual([4200, 0, -600]);
    const printed = sql`select total from sales where id in (select sale_id from print_jobs)`;
    expect(db.all(printed)).toContainEqual({ total: -600 });
  });

  it("moves it to the other customer waiting here, a Side taken off", async () => {
    const { now, id } = await switched({ setUp, there, before: waits(LIGHTHOUSE) });
    await off("Side")(now, id);
    const named = sql`select total, counterparty_legal_name as name from sales order by rowid`;
    expect(now.venue.db.all(named).slice(2)).toEqual([
      { total: -600, name: FIXED.legalName },
      { total: -3600, name: FIXED.legalName },
      { total: 3600, name: LIGHTHOUSE.legalName },
    ]);
    await comesTo(now, id, { "10.00": 2600, "21.00": 1000 });
  });
});

describe.each<[string, { full?: true; madeFull?: Do; thenFull?: Do }]>([
  ["a receipt", {}],
  ["a full invoice", { full: true }],
  ["a receipt made a full invoice before the last copy", { madeFull: toFull }],
  ["a receipt made a full invoice there after", { thenFull: toFull }],
])("%s open at the last copy and closed there", (_, { full, madeFull, thenFull = nothing }) => {
  it.each(UNTOUCHED)("files nothing here untouched: %s", async (_what, changes, there, left) => {
    const { now, id } = await switched({
      setUp: (box) => leftOpen(changes)(box, full, madeFull),
      there: steps(there, thenFull),
    });
    const filed = totals(now);
    await print(now, id);
    expect(totals(now)).toEqual(filed);
    await comesTo(now, id, left);
    expect(await alerts(now)).toEqual([]);
  });

  it("files nothing here untouched: a Side paid, then taken off after the records came back", async () => {
    const { old, now, id } = await switched({
      setUp: (box) => leftOpen(order("Side"))(box, full, madeFull),
      there: steps(print, thenFull),
    });
    await off("Side")(old, id);
    await comesBack(old, now);
    const filed = totals(now);
    await print(now, id);
    expect(totals(now)).toEqual(filed);
    await comesTo(now, id, { "10.00": 2000, "21.00": 1000 });
  });

  it("files a Side sold here on top of the ham both boxes held and the old one charged", async () => {
    const { now, id } = await switched({
      setUp: (box) => leftOpen(HAM)(box, full, madeFull),
      there: steps(print, thenFull),
    });
    const filed = totals(now);
    await steps(order("Side"), print)(now, id);
    expect(totals(now)).toEqual([...filed, 600]);
    await comesTo(now, id, { "10.00": 4000, "21.00": 1000 });
  });
});

it("closes at 26.00 when the Side was taken off here and a fresh one sold before a 20.00 bill came back", async () => {
  const { now, id } = await switched({
    setUp: async (box) => {
      const bill = await on(box).advances.seated("Salad bowl", "Wine", "Side");
      on(box).ok(await on(box).advances.cash(bill, "36.00"));
      return bill;
    },
    there: off("Side", "Wine"),
    before: steps(takeOff("Side"), order("Side"), print),
  });
  expect(totals(now)).toEqual([3600, 0, -1600]);
  await steps(reopen, print)(now, id);
  expect(totals(now)).toEqual([3600, 0, -1600, 600]);
  await comesTo(now, id, { "10.00": 2600 });
});

it.each(["before", "after"])(
  "comes to nothing once the old box's refused correction is issued again %s the close",
  async (when) => {
    const { now, id } = await switched({});
    const [theirs] = now.venue.db.all<{ id: string }>(
      sql`select id from sales where corrects_sale_id is not null`,
    );
    const agency = standInAgency();
    agency.refuse(now, theirs!.id, 1112);
    await agency.file(now);
    const again = async () => {
      await repeatRefused(now.venue, theirs!.id);
      await agency.file(now);
    };
    if (when === "before") await again();
    await off()(now, id);
    await agency.file(now);
    expect(agency.holds(now)).toBe(when === "before" ? "0.00" : "10.00");
    if (when === "after") await again();
    expect(agency.holds(now)).toBe("0.00");
    expect(on(now).onAdvance.filedByRate(id)).toEqual({});
  },
);

it.each(["receipt", "full invoice"])(
  "takes a Wine off a %s the agency refused, replaced there while the bill was open here",
  async (kind) => {
    const agency = standInAgency();
    const { now, id } = await switched({
      setUp: (box) => paid42(box, kind !== "receipt"),
      async there(box, bill) {
        const refused = await saleOf(box.venue, bill);
        agency.refuse(box, refused, 1112);
        await agency.file(box);
        await replaceRefused(
          box.venue,
          refused,
          kind === "receipt" ? "corrective" : "full_corrective",
        );
      },
      before: reopen,
    });
    await off("Wine")(now, id);
    expect(totals(now)).toEqual([4200, 4200, -1000]);
    await agency.file(now);
    expect(agency.holds(now)).toBe("32.00");
  },
);

it.each([
  ["before", "receipt"],
  ["before", "full invoice"],
  ["after", "receipt"],
  ["after", "full invoice"],
])(
  "owes nothing with 27.50 of a 60.00 deposit given back there, the dishes off %s the last copy: a %s",
  async (when, kind) => {
    let deposit = "";
    const dishesOff = takeOff("Burger", "Salad");
    const { now, id } = await switched({
      async setUp(box) {
        const dishes = ["Burger", "Salad", "Bottle of wine", "Bottle of wine"];
        const bill = await on(box).advances.seatedTakeaway(...dishes);
        deposit = await on(box).advances.cardDeposit(bill, "60.00", "reader");
        if (kind !== "receipt") await chooseFullInvoice(box.venue, bill);
        on(box).ok(await on(box).advances.cash(bill, "11.50"));
        if (when === "before") await dishesOff(box, bill);
        return bill;
      },
      async there(box, bill) {
        if (when === "after") await dishesOff(box, bill);
        on(box).ok(await on(box).onAdvance.refundAdvance(bill, deposit, "27.50"));
      },
    });
    const filed = totals(now);
    await reopen(now, id);
    const pay = { total: "44.00", outstanding: "0.00", overpaid: "0.00" };
    expect(await on(now).onAdvance.balance(id)).toMatchObject({ status: "open", ...pay });
    await print(now, id);
    expect(await on(now).onAdvance.balance(id)).toMatchObject({ status: "settled", ...pay });
    expect(totals(now)).toEqual(filed);
    await comesTo(now, id, { "21.00": 4400 });
    expect(await alerts(now)).toEqual([]);
  },
);

it("refuses to take every dish off after 10.00 given back there, and closes at 0.00 once a 10.00 dish is on", async () => {
  const { now, id } = await switched({
    setUp: async (box) => {
      const bill = await on(box).advances.seated("Salad bowl", "Wine", "Side", "Side");
      on(box).ok(await on(box).advances.cash(bill, "42.00"));
      return bill;
    },
    there: giveBack("10.00"),
  });
  await takeOff()(now, id);
  expect(await on(now).onAdvance.close(id)).toMatchObject({
    status: 409,
    json: { code: "sale.correction_exceeds_total", params: { workingOrderId: id } },
  });
  expect(totals(now)).toEqual([4200, -1000]);
  await steps(order("Wine"), print)(now, id);
  expect(totals(now)).toEqual([4200, -1000, -3200]);
  await comesTo(now, id, {});
});

it("files a second change on one box's full invoice, its free water moved to another bill", async () => {
  const box = await provisionOldBox(main.db);
  const id = await paid("32.00", "Salad bowl", "Tap water", "Side", "Side")(box);
  await steps(off("Side"), toFull, reopen)(box, id);
  await on(box).moveToNewBill(id, 2);
  await off("Side")(box, id);
  expect(totals(box)).toEqual([3200, -600, -2600, 2600, -600]);
  await comesTo(box, id, { "10.00": 2000 });
});

it("leaves alone, on one box, a full invoice whose customer's details were corrected", async () => {
  const box = await provisionOldBox(main.db);
  const id = await paid("30.00", "Salad bowl", "Wine")(box, true);
  await correctCustomer(box.venue, await saleOf(box.venue, id), FIXED, "4 Quay Street");
  await reopen(box, id);
  const owed = await inTx(box.venue, (tx) => reopenedMoneyAt(tx, id, decimal("30.00")));
  expect(owed).not.toHaveProperty("returnedAdjustment");
  await print(box, id);
  await giveBack("30.00")(box, id);
  expect(totals(box)).toEqual([3000, 0, -3000]);
  expect((await reopenInPlace(box.venue, id)).json.code).toBe("bill.closed_at_zero");
});

it.each([false, true])(
  "says once that two boxes corrected a bill, a Snack filed here before the records came back and nothing after (full invoice: %s)",
  async (full) => {
    const printed: Do = async ({ venue: { db } }) => {
      db.run(sql`update print_jobs set status = 'done', delivered_at = created_at
        where status = 'queued'`);
      db.run(sql`update invoice_deliveries set status = 'sent' where status = 'queued'`);
    };
    const { now, id } = await switched({
      setUp: (box) => PLATES(box, full),
      there: off("Small plate"),
      before: steps(order("Snack"), print, printed),
    });
    await off("Small plate#2")(now, id);
    expect(totals(now)).toEqual([3000, 400, -500]);
    expect(await alerts(now)).toEqual(["bill.corrected_twice"]);
    expect(await alerts(now)).toEqual(["bill.corrected_twice"]);
    await comesTo(now, id, { "10.00": 2900 });
  },
);

/** Gives the whole Side back, by dish. */
const giveSideBack: Do = async (box, id) => {
  const { advances } = on(box);
  const sale = await saleOf(box.venue, id);
  const [side] = box.venue.db.all<{ id: string }>(
    sql`select id from sale_lines where sale_id = ${sale} and name = 'Side'`,
  );
  const ask = { purpose: "dishes", lineIds: [side!.id] };
  on(box).ok(await advances.press(sale, await advances.pressBody(sale, "6.00", "cash", ask)));
};

it.each<[string, string[], number, number[]]>([
  ["Snack", ["Salad bowl", "Side", "Snack", "Small plate"], -400, [2500]],
  ["Small plate", ["Salad bowl", "Side", "Snack", "Small plate"], -500, [2400]],
  ["Small plate#2", ["Side", "Small plate", "Snack", "Small plate"], -500, [900]],
])(
  "names the %s taken off here, on an invoice the old box gave the Side back on and moved",
  async (dish, dishes, filed, [left]) => {
    const price = dishes.includes("Salad bowl") ? "35.00" : "20.00";
    const { now, id } = await switched({
      setUp: (box) => paid(price, ...dishes)(box, true),
      there: steps(giveSideBack, toOtherCustomer),
    });
    await off(dish)(now, id);
    expect(totals(now).at(-1)).toBe(filed);
    const line = sql`select l.name, c.line_no as "lineNo" from sale_lines l
      join sale_lines c on c.id = l.corrects_line_id
      where l.sale_id = (select id from sales order by rowid desc limit 1)`;
    const lineNo = dish === "Snack" ? 2 : 3;
    expect(now.venue.db.all(line)).toEqual([{ name: dish.split("#")[0], lineNo }]);
    await comesTo(now, id, { "10.00": left! });
  },
);
