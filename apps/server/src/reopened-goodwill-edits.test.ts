import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import {
  fiscalRecordCount,
  inTx,
  partyRevisionOf,
  send,
  statusOf,
  type Answer,
} from "./testing/bill-venue.js";
import {
  CANCEL_REASON,
  GIVE_AWAY_REASON,
  cancelItemHttp,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import {
  billRevisionOf,
  dishesOf,
  reopenInPlace,
  revisionOf,
} from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";

// Pricing the bill for issuing is refused while a refund of its advance waits to be filed, and once
// it costs less than its advance. Neither may hide that an edit charges a dish less than was given
// back on it.
let advanceVenue: AdvanceVenue;
let soup: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    soup = await inTx(advanceVenue.venue, async (tx) => {
      const { id } = await createProduct(tx, {
        categoryId: null,
        name: "Soup",
        pricingUnit: "each",
        unitPrice: "6.00",
      });
      return (await offerProducts(tx, { zone: "tables" })).offerFor(id);
    });
  },
});

const venue = () => advanceVenue.venue;
const { discountDish, refund } = settledBillSteps(venue);
const { advance, giveBack, payRest, press, pressBody, restId, seated, viewOf } = advanceBills(
  () => ({
    ...advanceVenue,
    offerFor: (name) => (name === "Soup" ? soup : advanceVenue.offerFor(name)),
  }),
);

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);

const balanceOf = (billId: string) =>
  inTx(venue(), (tx) => readBillBalance(tx, billId, { now: null }));

/** The bill's document totals, oldest first. */
const filed = (billId: string) =>
  venue()
    .db.all<{ total: number }>(
      sql`select s.total from sales own join sales s
        on s.id = own.id or s.corrects_sale_id = own.id
        where own.working_order_id = ${billId} order by s.rowid`,
    )
    .map(({ total }) => (total / 100).toFixed(2));

const filedOf = (saleId: string) =>
  venue()
    .db.all<{ total: number }>(
      sql`select total from sales where id = ${saleId} or corrects_sale_id = ${saleId} order by rowid`,
    )
    .map(({ total }) => (total / 100).toFixed(2));

let refundsBefore = 0;
beforeEach(() => {
  refundsBefore = lastRefund();
});
const lastRefund = () =>
  venue().db.all<{ last: number }>(sql`select coalesce(max(rowid), 0) as last from refunds`)[0]!
    .last;

/** What the venue keeps of the money paid on the bill, its advance's included. */
function kept(billId: string) {
  const [money] = venue().db.all<{ paid: number; back: number }>(sql`select
    (select sum(applied) from bill_payments
      where working_order_id = ${billId} and state = 'received') as paid,
    (select coalesce(sum(applied_amount), 0) from refunds
      where rowid > ${refundsBefore} and state = 'completed') as back`);
  return ((money!.paid - money!.back) / 100).toFixed(2);
}

/** Refunds `amount` of what is overpaid from the bill's advance or from the cash paid after it. */
async function giveExtraBack(billId: string, from: "advance" | "cash", amount: string) {
  const { payments } = await balanceOf(billId);
  const payment = from === "advance" ? payments[0]! : payments.at(-1)!;
  return refund(billId, payment.id, amount, { overpaid: true });
}

/** Two Small plates (10.00), a Salad (11.00) and a Salad bowl (20.00), 10.00 paid in
 * advance and 31.00 in cash; 6.00 given back on the plates; reopened, 3.00 taken off the bowl and
 * 2.00 of it given back from the advance, whose correction waits for the last 1.00: 38.00. */
async function reopenedWithAdvanceWaiting() {
  const tabId = await seated(["Small plate", "2"], "Salad", "Salad bowl");
  await advance(tabId, "10.00");
  await payRest(tabId, "31.00");
  const saleId = await restId(tabId);
  const plates = (await viewOf(saleId)).lines.filter(({ descriptions }) =>
    Object.values(descriptions).some((name) => name.startsWith("Small plate")),
  );
  const given = await pressBody(saleId, "6.00", "cash", {
    purpose: "dishes",
    lineIds: plates.map(({ id }) => id),
  });
  ok(await press(saleId, given));
  ok(await reopenInPlace(venue(), tabId));
  ok(await discountDish(tabId, "Salad bowl", "3.00"));
  ok(await giveExtraBack(tabId, "advance", "2.00"));
  expect(waitingCorrections(tabId)).toBe(1);
  return { tabId, saleId };
}

/** The corrections waiting to be filed for the bill's advances. */
const waitingCorrections = (billId: string) =>
  venue().db.all(sql`select waiting.id from invoice_corrections waiting
    join bill_advances advance on advance.advance_sale_id = waiting.original_sale_id
    where advance.working_order_id = ${billId} and waiting.state = 'open'`).length;

const dishOf = async (billId: string, name: string) =>
  (await dishesOf(venue(), billId)).find((row) => row.name === name)!;

const cancel = async (billId: string, name: string) =>
  cancelItemHttp(
    venue().db,
    venue().app,
    venue().cookie,
    billId,
    (await dishOf(billId, name)).lineNo,
    undefined,
    { reasonId: await inTx(venue(), (tx) => reasonIdOf(tx, CANCEL_REASON)) },
  );

const giveAway = async (billId: string, name: string) =>
  send(venue().app, venue().cookie, "POST", `/api/working-orders/${billId}/adjustments`, {
    submissionId: randomUUID(),
    expectedRevision: await billRevisionOf(venue(), billId),
    expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
    lineId: (await dishOf(billId, name)).id,
    reasonId: await inTx(venue(), (tx) => reasonIdOf(tx, GIVE_AWAY_REASON)),
    action: "comp",
    note: null,
  });

/** Lowers the bill's plates from two to one, as the till's dish sheet does. */
async function onePlateOnly(billId: string) {
  const [first, ...others] = (await dishesOf(venue(), billId))
    .filter((row) => row.name === "Small plate")
    .map(({ lineNo }) => lineNo);
  return send(venue().app, venue().cookie, "PUT", `/api/working-orders/${billId}/lines/${first}`, {
    portionLineNos: others,
    quantity: "1",
    revision: await billRevisionOf(venue(), billId),
    expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
  });
}

/** Moves the bill's first dish named `name` onto a new bill at the table. */
async function move(billId: string, name: string) {
  const partyId = await partyOf(billId);
  const line = await dishOf(billId, name);
  return send(venue().app, venue().cookie, "POST", `/api/bills/${billId}/move-dishes`, {
    partyId,
    expectedPartyRevision: revisionOf(venue(), partyId),
    lineIds: [line.id],
    toBillId: null,
    expectedEdits: [await inTx(venue(), (tx) => readBillEditState(tx, billId))],
  });
}

const partyOf = async (billId: string) =>
  venue().db.all<{ id: string }>(
    sql`select party_id as id from working_orders where id = ${billId}`,
  )[0]!.id;

/** What an edit may change: the dishes on every bill, the adjustments, and the bill's revision. */
const state = async (billId: string) => ({
  revision: await billRevisionOf(venue(), billId),
  party: await partyRevisionOf(venue(), billId),
  records: fiscalRecordCount(venue()),
  rows: venue().db.all(sql`select
    (select count(*) from working_orders) as bills,
    (select count(*) from adjustments) as adjustments,
    (select count(*) from refunds) as refunds,
    (select group_concat(id || working_order_id || quantity) from working_order_lines) as dishes`),
});

const total = async (billId: string) => (await balanceOf(billId)).total;

describe("an edit of a reopened bill whose advance has a correction waiting", () => {
  it.each<[string, (billId: string) => Promise<Answer>]>([
    ["cancelling one", (id) => cancel(id, "Small plate")],
    ["taking 4.01 off", (id) => discountDish(id, "Small plate", "4.01")],
    ["giving one away", (id) => giveAway(id, "Small plate")],
    ["moving one to another bill", (id) => move(id, "Small plate")],
  ])("is refused, changing nothing, when it leaves the plates under 6.00: %s", async (_, edit) => {
    const { tabId } = await reopenedWithAdvanceWaiting();
    const before = await state(tabId);

    expect(await edit(tabId)).toMatchObject({
      status: 409,
      json: { code: "bill.dish_holds_goodwill", params: { workingOrderId: tabId } },
    });

    expect(await state(tabId)).toEqual(before);
    expect(await statusOf(venue(), tabId)).toBe("open");
  });

  it.each<[string, (billId: string) => Promise<Answer>, string]>([
    ["taking 4.00 off the plates", (id) => discountDish(id, "Small plate", "4.00"), "34.00"],
    ["cancelling the Salad", (id) => cancel(id, "Salad"), "27.00"],
    ["taking 5.00 off the Salad", (id) => discountDish(id, "Salad", "5.00"), "33.00"],
    ["giving the Salad away", (id) => giveAway(id, "Salad"), "27.00"],
    ["moving the Salad to another bill", (id) => move(id, "Salad"), "27.00"],
  ])("is accepted when the plates keep their 6.00: %s", async (_, edit, left) => {
    const { tabId } = await reopenedWithAdvanceWaiting();

    ok(await edit(tabId));

    expect(await total(tabId)).toBe(left);
  });

  it("never lowers a sent dish's quantity from the dish's own window", async () => {
    const { tabId } = await reopenedWithAdvanceWaiting();
    const before = await state(tabId);

    expect(await onePlateOnly(tabId)).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "quantity" } },
    });

    expect(await state(tabId)).toEqual(before);
  });
});

/** Presses Print on the reopened bill. */
const print = async (billId: string) =>
  send(venue().app, venue().cookie, "POST", `/api/working-orders/${billId}/close-reopened`, {
    how: "print",
    expectedRevision: await billRevisionOf(venue(), billId),
  });

/** Gives `amount` back in cash on the dish named `name` of the closed bill's receipt. */
async function giveBackOn(saleId: string, name: string, amount: string) {
  const dish = (await viewOf(saleId)).lines.find(({ descriptions }) =>
    Object.values(descriptions).some((description) => description.startsWith(name)),
  )!;
  const asked = { purpose: "dishes", lineIds: [dish.id] };
  return press(saleId, await pressBody(saleId, amount, "cash", asked));
}

describe("a 37.00 bill, 10.00 paid in advance, 12.00 given back, 2.00 of its advance refunded", () => {
  it("refuses cancelling the 6.00 Soup, then files everything given back", async () => {
    const tabId = await seated("Soup", "Salad", "Salad bowl");
    const advanceId = await advance(tabId, "10.00");
    await payRest(tabId, "27.00");
    const saleId = await restId(tabId);
    await giveBack(saleId, "12.00");
    ok(await reopenInPlace(venue(), tabId));
    ok(await discountDish(tabId, "Salad bowl", "3.00"));
    ok(await giveExtraBack(tabId, "advance", "2.00"));
    const before = await state(tabId);

    expect(await cancel(tabId, "Soup")).toMatchObject({
      status: 409,
      json: { code: "bill.dish_holds_goodwill", params: { workingOrderId: tabId } },
    });
    expect(await state(tabId)).toEqual(before);

    ok(await giveExtraBack(tabId, "cash", "1.00"));
    expect(await statusOf(venue(), tabId)).toBe("open");
    ok(await print(tabId));
    expect(await statusOf(venue(), tabId)).toBe("settled");
    expect(waitingCorrections(tabId)).toBe(0);
    const left = (await viewOf(saleId)).lines.find(({ descriptions }) =>
      Object.values(descriptions).some((name) => name.startsWith("Soup")),
    )!.left;
    ok(await giveBackOn(saleId, "Soup", left));
    expect(filedOf(advanceId)).toEqual(["10.00", "-2.00"]);
    expect(filed(tabId)).toEqual(["27.00", "-12.00", "-1.00", "-4.06"]);
    expect(kept(tabId)).toBe("17.94");
  });
});

describe("cancelling the Salad bowl of a reopened 26.00 bill, the 6.00 Soup left", () => {
  /** A Salad bowl (20.00) and a Soup (6.00), `inAdvance` paid in advance, if any, and the rest in
   * cash; `goodwill` given back, if any; reopened. */
  async function reopened(inAdvance: string | null, goodwill: string | null) {
    const tabId = await seated("Salad bowl", "Soup");
    if (inAdvance !== null) await advance(tabId, inAdvance);
    await payRest(tabId, (26 - Number(inAdvance ?? 0)).toFixed(2));
    const saleId = await restId(tabId);
    if (goodwill !== null) await giveBack(saleId, goodwill);
    ok(await reopenInPlace(venue(), tabId));
    return { tabId, saleId };
  }

  it.each([
    ["more than the Soup", "10.00"],
    ["less than the Soup", "4.00"],
    ["nothing", null],
  ])(
    "is refused with 8.00 of goodwill and %s in advance, and the bill still closes",
    async (_, inAdvance) => {
      const { tabId, saleId } = await reopened(inAdvance, "8.00");
      const before = await state(tabId);

      expect(await cancel(tabId, "Salad bowl")).toMatchObject({
        status: 409,
        json: { code: "bill.dish_holds_goodwill", params: { workingOrderId: tabId } },
      });
      expect(await state(tabId)).toEqual(before);

      ok(await print(tabId));
      expect(await statusOf(venue(), tabId)).toBe("settled");
      ok(await giveBackOn(saleId, "Salad bowl", "1.00"));
      const own = (26 - Number(inAdvance ?? 0)).toFixed(2);
      expect(filed(tabId)).toEqual([own, "-8.00", "-1.00"]);
      expect(kept(tabId)).toBe("17.00");
    },
  );

  it("is accepted with 4.00 in advance and no goodwill, and 20.00 of cash goes back", async () => {
    const { tabId } = await reopened("4.00", null);

    ok(await cancel(tabId, "Salad bowl"));

    expect((await balanceOf(tabId)).overpaid).toBe("20.00");
    ok(await giveExtraBack(tabId, "cash", "20.00"));
    expect(await statusOf(venue(), tabId)).toBe("open");
    ok(await print(tabId));
    expect(await statusOf(venue(), tabId)).toBe("settled");
    expect(filed(tabId)).toEqual(["22.00", "-20.00"]);
    expect(kept(tabId)).toBe("6.00");
  });

  it("is accepted with 10.00 in advance and no goodwill, and cash, then the advance, goes back", async () => {
    const { tabId } = await reopened("10.00", null);

    ok(await cancel(tabId, "Salad bowl"));

    expect((await balanceOf(tabId)).overpaid).toBe("20.00");
    ok(await giveExtraBack(tabId, "cash", "16.00"));
    ok(await giveExtraBack(tabId, "advance", "4.00"));
    expect(await statusOf(venue(), tabId)).toBe("open");
    ok(await print(tabId));
    expect(await statusOf(venue(), tabId)).toBe("settled");
    expect(kept(tabId)).toBe("6.00");
  });

  it("is accepted when the bowl still charges the 1.00 given back on it, the bill under its advance", async () => {
    const { tabId } = await reopened("10.00", "1.00");

    ok(await discountDish(tabId, "Salad bowl", "17.00"));

    expect((await balanceOf(tabId)).overpaid).toBe("17.00");
  });
});
