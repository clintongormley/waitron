import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { adjustments, createAdjustmentReason } from "@waitron/adjustments";
import { activityLog } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import { applyAdjustment, previewAdjustment, type AdjustmentAsk } from "./adjustments-apply.js";
import { readBillEditState } from "./bill-editing.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { billDiscountReads, salesOf } from "./testing/bill-discounts.js";
import { inTx, pay, seatWithNoAllergies, type PartyVenue } from "./testing/party-venue.js";
import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import {
  addSpecDishesToFullMenu,
  sendSpecDraft,
  setupSetMenuSpecVenue,
  specDeps,
  specGrouping,
  specRows,
  specSaleLines,
  type SpecDish,
  type SpecExtra,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { readOrderRevision } from "./working-order-context.js";
import "./errors.js";

// The comp window's comp or discount on a set menu, held on the bill as a row of its own until the
// invoice, through the comp window's preview and apply.
let spec: SpecVenue;
let venue: PartyVenue;
let ordinary: Record<SpecDish, string>;
let house: string;
/** Holds `adjustment.apply` and not `adjustment.approve`. */
const WAITER = "cccccccc-0000-4000-8000-00000000d153";

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    ordinary = await addSpecDishesToFullMenu(spec);
    await inTx(venue, (tx) =>
      seedPersons(tx, { id: WAITER, displayName: "Waiter", role: "staff" }),
    );
    house = await inTx(venue, async (tx) => (await createAdjustmentReason(tx, REASONS.house)).id);
  },
});

type Bill = { partyId: string; tabId: string };
type Ordered = SpecDish | { dish: SpecDish; extras: SpecExtra[] };
type Terms = Pick<
  AdjustmentAsk,
  "action" | "percentBp" | "amount" | "replacesDiscountId" | "lineIds"
>;

const FREE: Terms = { action: "comp" };
const percent = (percentBp: number): Terms => ({ action: "discount_percent", percentBp });
const off = (amount: string): Terms => ({ action: "discount_amount", amount: decimal(amount) });

/** Sends the dishes from the ordinary menu onto `bill`, grouped by the bill. */
async function sendOnto(bill: Bill, dishes: readonly Ordered[]) {
  const draft = await saveSetMenuDraft(
    venue,
    bill,
    ...dishes.map((ordered) => {
      const { dish, extras } = typeof ordered === "string" ? { dish: ordered } : ordered;
      return { menuItemId: ordinary[dish], quantity: "1", ...(extras ? { extras } : {}) };
    }),
  );
  await sendSpecDraft(spec, draft.partyId, draft.id);
}

async function billOf(dishes: readonly Ordered[]): Promise<Bill> {
  const bill: Bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  await sendOnto(bill, dishes);
  return bill;
}

async function dailyOf(billId: string) {
  return (await specRows(spec, billId)).find(({ setMenuRole }) => setMenuRole === "set_menu")!.id;
}

async function dailiesOf(billId: string) {
  return (await specRows(spec, billId))
    .filter(({ setMenuRole }) => setMenuRole === "set_menu")
    .map(({ id }) => id);
}

/** Each row's name and stored line total, in line order. */
async function prices(billId: string) {
  return (await specRows(spec, billId)).map(({ name, lineTotal }) => [name, lineTotal]);
}

async function askFor(billId: string, lineId: string | null, terms: Terms): Promise<AdjustmentAsk> {
  return inTx(venue, async (tx) => ({
    orderId: billId,
    expectedEdit: await readBillEditState(tx, billId),
    expectedRevision: await readOrderRevision(tx, billId),
    lineId,
    reasonId: house,
    note: null,
    operatorId: venue.operator.personId,
    ...terms,
  }));
}

async function give(billId: string, lineId: string | null, terms: Terms) {
  const ask = await askFor(billId, lineId, terms);
  return inTx(venue, (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      { ...ask, admission: specDeps(spec).admission, submissionId: randomUUID() },
      venue.cfg.locale,
    ),
  );
}

async function preview(billId: string, lineId: string | null, terms: Terms) {
  const ask = await askFor(billId, lineId, terms);
  return inTx(venue, (tx) => previewAdjustment(tx, venue.cfg, ask, venue.cfg.locale));
}

const { held, shown } = billDiscountReads(() => venue);

const recorded = (billId: string) =>
  venue.db.select().from(adjustments).where(eq(adjustments.workingOrderId, billId));

it("holds 50% off a Soup and Hake Daily on the bill, its rows at their prices, and files it when paid in cash", async () => {
  const bill = await billOf(["Soup", "Hake"]);
  const daily = await dailyOf(bill.tabId);
  const before = await prices(bill.tabId);

  await give(bill.tabId, daily, percent(5000));

  expect(await prices(bill.tabId)).toEqual(before);
  expect(await held(bill.tabId)).toMatchObject([
    {
      workingOrderId: bill.tabId,
      lineId: null,
      setMenuLineId: daily,
      setMenuId: spec.daily.menuId,
      setMenuName: "Daily menu",
      action: "discount_percent",
      percentBp: 5000,
      origin: "given",
    },
  ]);
  expect(await recorded(bill.tabId)).toEqual([]);
  expect(await shown(bill.tabId)).toBe("7.00");

  await pay(venue, bill.tabId, "7.00");

  expect(await salesOf(venue, bill.tabId)).toEqual([{ total: 700 }]);
  expect(await held(bill.tabId)).toEqual([]);
});

it("holds Free on a Daily: its part goes to nothing at the invoice, the Soup's Bread still charged", async () => {
  const bill = await billOf([{ dish: "Soup", extras: [spec.bread] }, "Hake"]);
  const daily = await dailyOf(bill.tabId);

  await give(bill.tabId, daily, FREE);

  expect(await held(bill.tabId)).toMatchObject([
    { setMenuLineId: daily, action: "comp", percentBp: null, amount: null },
  ]);
  expect(await shown(bill.tabId)).toBe("1.50");

  await pay(venue, bill.tabId, "1.50");

  expect(await salesOf(venue, bill.tabId)).toEqual([{ total: 150 }]);
  const lines = await specSaleLines(spec, bill.tabId);
  expect(lines.find(({ name }) => name === "Daily menu")!.lineGross).toBe(0);
  expect(lines.find(({ name }) => name === "Bread")!.lineGross).toBe(150);
});

it("invoices a bill a Daily's Free brings to nothing at once, as the comp route asks, filing 0.00 with nothing left held", async () => {
  const bill = await billOf(["Soup", "Hake"]);
  const ask = await askFor(bill.tabId, await dailyOf(bill.tabId), FREE);

  const { invoice } = await inTx(venue, (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      { ...ask, admission: specDeps(spec).admission, submissionId: randomUUID() },
      venue.cfg.locale,
      undefined,
      () =>
        issueIfFullyPaid(tx, specDeps(spec), venue.cfg, bill.tabId, venue.operator.personId, {
          closeZero: true,
        }),
    ),
  );

  expect(invoice).toMatchObject({ total: "0.00" });
  expect(await salesOf(venue, bill.tabId)).toEqual([{ total: 0 }]);
  expect(await held(bill.tabId)).toEqual([]);
  expect(await recorded(bill.tabId)).toMatchObject([{ action: "comp" }]);
});

it("holds 5.00 off a Soup and Sirloin Daily, and refuses 19.01 off it, more than its 19.00 without the Soup's Bread, writing nothing", async () => {
  const bill = await billOf([{ dish: "Soup", extras: [spec.bread] }, "Sirloin"]);
  const daily = await dailyOf(bill.tabId);
  const revision = await inTx(venue, (tx) => readOrderRevision(tx, bill.tabId));

  await expect(give(bill.tabId, daily, off("19.01"))).rejects.toMatchObject({
    code: "adjustment.exceeds_amount",
    params: { requested: "19.01", available: "19.00" },
  });
  expect(await held(bill.tabId)).toEqual([]);
  expect(await inTx(venue, (tx) => readOrderRevision(tx, bill.tabId))).toBe(revision);

  await give(bill.tabId, daily, off("5.00"));

  expect(await held(bill.tabId)).toMatchObject([
    { setMenuLineId: daily, action: "discount_amount", amount: 500 },
  ]);
  expect(await shown(bill.tabId)).toBe("15.50");
});

it("refuses 100% off a Daily under a reason that offers no Free, though the Soup's Bread is still charged", async () => {
  const bill = await billOf([{ dish: "Soup", extras: [spec.bread] }, "Hake"]);
  const daily = await dailyOf(bill.tabId);
  const noFree = await inTx(venue, async (tx) => {
    const reason = await createAdjustmentReason(tx, {
      ...REASONS.house,
      name: `No Free ${randomUUID()}`,
      actions: ["discount_percent", "discount_amount"],
    });
    return reason.id;
  });
  const ask = { ...(await askFor(bill.tabId, daily, percent(10_000))), reasonId: noFree };

  await expect(
    inTx(venue, (tx) => previewAdjustment(tx, venue.cfg, ask, venue.cfg.locale)),
  ).rejects.toMatchObject({ code: "adjustment.free_not_allowed" });
});

it("works a discounted Daily out again: a Soup sent later joins the Hake's Daily", async () => {
  const bill = await billOf(["Hake"]);
  await give(bill.tabId, await dailyOf(bill.tabId), percent(5000));

  await sendOnto(bill, ["Soup"]);

  expect((await specGrouping(spec, bill.tabId)).rows).toEqual([
    { what: "Hake", price: 0, in: "Daily menu 1" },
    { what: "Daily menu 1", price: 1400 },
    { what: "Soup", price: 0, in: "Daily menu 1" },
  ]);
});

it("replaces a Daily's 10% with 20% where the 10% stood: the preview names the 10%", async () => {
  const bill = await billOf(["Soup", "Hake"]);
  const daily = await dailyOf(bill.tabId);
  await give(bill.tabId, daily, percent(1000));
  const [ten] = await held(bill.tabId);

  const previewed = await preview(bill.tabId, daily, percent(2000));

  expect(previewed).toMatchObject({
    replaces: { action: "discount_percent", percentBp: 1000, amount: "1.40" },
    billTotal: { before: "12.60", after: "11.20" },
  });
  expect(await held(bill.tabId)).toEqual([ten]);

  await give(bill.tabId, daily, percent(2000));

  expect(await held(bill.tabId)).toMatchObject([
    { setMenuLineId: daily, percentBp: 2000, position: ten!.position },
  ]);
  expect(await held(bill.tabId)).toHaveLength(1);
  expect(await shown(bill.tabId)).toBe("11.20");
});

it("leaves the Daily's 10% standing when its replacement is refused", async () => {
  const bill = await billOf(["Soup", "Hake"]);
  const daily = await dailyOf(bill.tabId);
  await give(bill.tabId, daily, percent(1000));
  const standing = await held(bill.tabId);

  await expect(give(bill.tabId, daily, percent(10001))).rejects.toMatchObject({
    code: "management.request_invalid",
    params: { field: "percentBp" },
  });
  expect(await held(bill.tabId)).toEqual(standing);
  expect(await shown(bill.tabId)).toBe("12.60");
});

it("replaces the Daily's discount the till names, and refuses one naming no discount on the bill", async () => {
  const bill = await billOf(["Soup", "Hake"]);
  const other = await billOf(["Soup", "Hake"]);
  const daily = await dailyOf(bill.tabId);
  await give(bill.tabId, daily, percent(1000));
  await give(other.tabId, await dailyOf(other.tabId), percent(1000));
  const [ten] = await held(bill.tabId);
  const [elsewhere] = await held(other.tabId);

  await expect(
    give(bill.tabId, daily, { ...percent(2000), replacesDiscountId: elsewhere!.id }),
  ).rejects.toMatchObject({
    code: "management.request_invalid",
    params: { field: "replacesDiscountId" },
  });
  expect(await held(bill.tabId)).toEqual([ten]);

  await give(bill.tabId, daily, { ...percent(2000), replacesDiscountId: ten!.id });

  expect(await held(bill.tabId)).toMatchObject([{ setMenuLineId: daily, percentBp: 2000 }]);
  expect(await held(bill.tabId)).toHaveLength(1);
  expect(await held(other.tabId)).toEqual([elsewhere]);
});

it("refuses 20% on one Daily naming the other Daily's 15%, in the preview and the apply, and both Dailies keep theirs", async () => {
  const bill = await billOf(["Soup", "Hake", "Soup", "Hake"]);
  const [first, second] = await dailiesOf(bill.tabId);
  await give(bill.tabId, first!, percent(1000));
  await give(bill.tabId, second!, percent(1500));
  const standing = await held(bill.tabId);
  const fifteen = standing.find(({ percentBp }) => percentBp === 1500)!;
  const naming = { ...percent(2000), replacesDiscountId: fifteen.id };

  await expect(preview(bill.tabId, first!, naming)).rejects.toMatchObject({
    code: "management.request_invalid",
    params: { field: "replacesDiscountId" },
  });
  await expect(give(bill.tabId, first!, naming)).rejects.toMatchObject({
    code: "management.request_invalid",
    params: { field: "replacesDiscountId" },
  });
  expect(await held(bill.tabId)).toEqual(standing);
  expect(standing.map(({ setMenuLineId, percentBp }) => [setMenuLineId, percentBp])).toEqual(
    expect.arrayContaining([
      [first, 1000],
      [second, 1500],
    ]),
  );
});

it("refuses 20% on a Daily naming the bill's 1.00 off, in the preview and the apply, and both discounts stay", async () => {
  const bill = await billOf(["Soup", "Hake"]);
  const daily = await dailyOf(bill.tabId);
  await give(bill.tabId, daily, percent(1000));
  await give(bill.tabId, null, off("1.00"));
  const standing = await held(bill.tabId);
  const wholeBill = standing.find(({ setMenuLineId }) => setMenuLineId === null)!;
  const naming = { ...percent(2000), replacesDiscountId: wholeBill.id };

  await expect(preview(bill.tabId, daily, naming)).rejects.toMatchObject({
    code: "management.request_invalid",
    params: { field: "replacesDiscountId" },
  });
  await expect(give(bill.tabId, daily, naming)).rejects.toMatchObject({
    code: "management.request_invalid",
    params: { field: "replacesDiscountId" },
  });
  expect(await held(bill.tabId)).toEqual(standing);
  expect(standing.map(({ setMenuLineId, percentBp }) => [setMenuLineId, percentBp])).toEqual(
    expect.arrayContaining([
      [daily, 1000],
      [null, null],
    ]),
  );
});

type Named = (bill: Bill, other: Bill, daily: string) => Promise<string[]>;
const hakeOf = async (bill: Bill) =>
  (await specRows(spec, bill.tabId)).find(({ name }) => name === "Hake")!.id;

it.each<[string, Named]>([
  ["one of its own dishes", async (bill, _other, daily) => [daily, await hakeOf(bill)]],
  ["a Daily on another bill", async (_bill, other, daily) => [daily, await dailyOf(other.tabId)]],
  ["only the Daily itself", async (_bill, _other, daily) => [daily]],
])(
  "refuses 10% on a Daily whose request also names %s in lineIds, in the preview and the apply, holding nothing",
  async (_, named) => {
    const bill = await billOf(["Soup", "Hake"]);
    const other = await billOf(["Soup", "Hake"]);
    const daily = await dailyOf(bill.tabId);
    const naming = { ...percent(1000), lineIds: await named(bill, other, daily) };

    for (const run of [
      () => preview(bill.tabId, daily, naming),
      () => give(bill.tabId, daily, naming),
    ]) {
      await expect(run()).rejects.toMatchObject({
        code: "management.request_invalid",
        params: { field: "lineIds" },
      });
    }
    expect(await held(bill.tabId)).toEqual([]);
    expect(await held(other.tabId)).toEqual([]);
    expect(await recorded(bill.tabId)).toEqual([]);
  },
);

it("refuses 1.00 off the whole bill when the request names lines in lineIds, in the preview and the apply", async () => {
  const bill = await billOf(["Soup", "Hake"]);
  const naming = { ...off("1.00"), lineIds: [await dailyOf(bill.tabId)] };

  for (const run of [
    () => preview(bill.tabId, null, naming),
    () => give(bill.tabId, null, naming),
  ]) {
    await expect(run()).rejects.toMatchObject({
      code: "management.request_invalid",
      params: { field: "lineIds" },
    });
  }
  expect(await held(bill.tabId)).toEqual([]);
});

it("records discount.given on the Daily, naming people by id only", async () => {
  const bill = await billOf(["Soup", "Hake"]);
  const daily = await dailyOf(bill.tabId);

  await give(bill.tabId, daily, percent(1000));

  const [row] = await held(bill.tabId);
  const entries = await venue.db
    .select({ data: activityLog.data, personId: activityLog.personId })
    .from(activityLog)
    .where(and(eq(activityLog.kind, "discount.given"), eq(activityLog.subjectId, bill.tabId)));
  expect(entries).toEqual([
    {
      personId: venue.operator.personId,
      data: {
        discountId: row!.id,
        on: { kind: "set_menu", targetName: "Daily menu" },
        action: "discount_percent",
        percentBp: 1000,
        amount: null,
        takes: "1.40",
        reasonId: house,
        reasonName: row!.reasonName,
        requestedBy: venue.operator.personId,
        approvedBy: null,
        replaces: null,
      },
    },
  ]);
});

it("counts a reason's limit without the Daily's Free that 10.00 off it replaces", async () => {
  const bill = await billOf(["Soup", "Hake"]);
  const daily = await dailyOf(bill.tabId);
  const limited = await inTx(venue, async (tx) => {
    const reason = await createAdjustmentReason(tx, {
      ...REASONS.house,
      name: `House ${randomUUID()}`,
      maxAmount: decimal("20.00"),
    });
    return reason.id;
  });
  const under = async (terms: Terms) => ({
    ...(await askFor(bill.tabId, daily, terms)),
    reasonId: limited,
    operatorId: WAITER,
  });
  const apply = async (terms: Terms) => {
    const ask = await under(terms);
    await inTx(venue, (tx) =>
      applyAdjustment(
        tx,
        venue.cfg,
        { ...ask, admission: specDeps(spec).admission, submissionId: randomUUID() },
        venue.cfg.locale,
      ),
    );
  };
  await apply(FREE);
  expect(await shown(bill.tabId)).toBe("0.00");

  const asked = await under(off("10.00"));
  const previewed = await inTx(venue, (tx) =>
    previewAdjustment(tx, venue.cfg, asked, venue.cfg.locale),
  );
  await apply(off("10.00"));

  expect(previewed).toMatchObject({
    replaces: { action: "comp", percentBp: null, amount: "14.00" },
    needsApproval: null,
    billTotal: { before: "0.00", after: "4.00" },
  });
  expect(await held(bill.tabId)).toMatchObject([{ action: "discount_amount", amount: 1000 }]);
  expect(await shown(bill.tabId)).toBe("4.00");
});
