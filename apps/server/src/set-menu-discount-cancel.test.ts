import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { adjustmentEndings } from "@waitron/adjustments";
import { adjustments } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { centsToDecimal, thousandthsToDecimal } from "@waitron/shared";
import { applyAdjustment, previewAdjustment, type AdjustmentAsk } from "./adjustments-apply.js";
import { readBillEditState } from "./bill-editing.js";
import { splitAfterPrint } from "./split-after-print.js";
import { readOrderRevision } from "./working-order-context.js";
import { updateHeldOrder } from "./working-order-held-write.js";
import { markServed } from "./working-order-serving.js";
import { billDiscountReads, crystallised, goneSetMenu } from "./testing/bill-discounts.js";
import {
  cancelItemForTest,
  cancelReasonId,
  COMP_BILL_REASON,
  ensureOperator,
  GIVE_AWAY_REASON,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { commandFor, inTx, seatWithNoAllergies, type PartyVenue } from "./testing/party-venue.js";
import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import {
  addSpecDishesToFullMenu,
  printSpecBill,
  sendSpecDraft,
  setupSetMenuSpecVenue,
  specDeps,
  specDishOf,
  specRows,
  type SpecDish,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

let spec: SpecVenue;
let venue: PartyVenue;
/** The ordinary menu's offer of each dish. */
let ordinary: Record<SpecDish, string>;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    ordinary = await addSpecDishesToFullMenu(spec);
  },
});

type Bill = { partyId: string; tabId: string };
/** Free, or a percentage in basis points. */
type Given = "free" | number;

const line = (dish: SpecDish) => ({ menuItemId: ordinary[dish], quantity: "1" });

/** A seated bill eaten here, its dishes sent from the ordinary menu and grouped by the bill. */
async function billOf(dishes: readonly SpecDish[], release: "hold" | "fire" = "hold") {
  const bill: Bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  const draft = await saveSetMenuDraft(venue, bill, ...dishes.map(line));
  await sendSpecDraft(spec, draft.partyId, draft.id, release);
  return bill;
}

async function rowOf(billId: string, dish: SpecDish) {
  return (await specRows(spec, billId)).find(
    (row) => row.parentLineId === null && specDishOf(spec, row) === dish,
  )!;
}

async function total(billId: string) {
  return (await specRows(spec, billId)).reduce((sum, { lineTotal }) => sum + lineTotal, 0);
}

function endingsOn(billId: string) {
  return venue.db
    .select({
      adjustmentId: adjustmentEndings.adjustmentId,
      why: adjustmentEndings.why,
      dishName: adjustmentEndings.dishName,
    })
    .from(adjustmentEndings)
    .where(eq(adjustmentEndings.workingOrderId, billId));
}

function everyEnding() {
  return venue.db.select().from(adjustmentEndings);
}

/** Gives the bill's set menu, or the one `dailyId` names, `given`; answers the comp's or
 * discount's id, held on the bill. */
async function giveDaily(billId: string, given: Given, dailyId?: string): Promise<string> {
  const daily = (await specRows(spec, billId)).find(({ id, setMenuRole }) =>
    dailyId === undefined ? setMenuRole === "set_menu" : id === dailyId,
  )!;
  await inTx(venue, async (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      {
        admission: testTradingAdmission(),
        orderId: billId,
        expectedEdit: await readBillEditState(tx, billId),
        submissionId: randomUUID(),
        expectedRevision: await readOrderRevision(tx, billId),
        lineId: daily.id,
        ...(given === "free"
          ? { reasonId: await reasonIdOf(tx, GIVE_AWAY_REASON), action: "comp" as const }
          : {
              reasonId: await reasonIdOf(tx, COMP_BILL_REASON),
              action: "discount_percent" as const,
              percentBp: given,
            }),
        note: null,
        operatorId: venue.operator.personId,
      },
      venue.cfg.locale,
    ),
  );
  const [row] = (await held(billId)).filter(({ setMenuLineId }) => setMenuLineId === daily.id);
  return row!.id;
}

const { held, shown, askedAbout } = billDiscountReads(() => venue);

/** Previews cancelling the dish in the comp window, or `row`'s last portion, checking it wrote
 * nothing, then cancels it; answers the preview, the cancel's recorded reduction, in cents, and the
 * total the bill showed before the cancel and shows after it. */
async function previewThenCancel(billId: string, dish: SpecDish, row?: string[]) {
  const target = await rowOf(billId, dish);
  const ask: AdjustmentAsk = await inTx(venue, async (tx) => ({
    orderId: billId,
    expectedEdit: await readBillEditState(tx, billId),
    expectedRevision: await readOrderRevision(tx, billId),
    lineId: target.id,
    ...(row === undefined ? {} : { lineIds: row, quantity: "1" }),
    reasonId: await cancelReasonId(tx),
    action: "cancel",
    note: null,
    operatorId: await ensureOperator(tx, venue.operator.personId),
  }));
  const read = async () => ({
    rows: await specRows(spec, billId),
    endings: await everyEnding(),
    held: await held(billId),
    shown: await shown(billId),
  });
  const before = await read();
  const preview = await inTx(venue, (tx) =>
    previewAdjustment(tx, venue.cfg, ask, venue.cfg.locale),
  );
  expect(await read()).toEqual(before);
  const { adjustmentIds } = await inTx(venue, (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      { ...ask, admission: testTradingAdmission(), submissionId: randomUUID() },
      venue.cfg.locale,
    ),
  );
  const [recorded] = await venue.db
    .select({ reduction: adjustments.reduction })
    .from(adjustments)
    .where(eq(adjustments.id, adjustmentIds[0]!));
  return {
    preview,
    recorded: recorded!.reduction,
    shown: { before: before.shown, after: await shown(billId) },
  };
}

it.each<{
  name: string;
  dishes: SpecDish[];
  given: Given;
  cancelled: SpecDish;
  before: string;
  recorded: number;
  after: number;
}>([
  {
    name: "a Soup and Hake Daily at 50% (7.00), the Hake cancelled",
    dishes: ["Soup", "Hake"],
    given: 5000,
    cancelled: "Hake",
    before: "7.00",
    recorded: 800,
    after: 600,
  },
  {
    // 19.00 less the Soup's 6.00 (D48).
    name: "a free Soup and Sirloin Daily (0.00), the Sirloin cancelled",
    dishes: ["Soup", "Sirloin"],
    given: "free",
    cancelled: "Sirloin",
    before: "0.00",
    recorded: 1300,
    after: 600,
  },
  {
    name: "a free Soup and Hake Daily (0.00), the Hake cancelled",
    dishes: ["Soup", "Hake"],
    given: "free",
    cancelled: "Hake",
    before: "0.00",
    recorded: 800,
    after: 600,
  },
  {
    name: "a lone Hake Daily at 10% (12.60), the Hake cancelled",
    dishes: ["Hake"],
    given: 1000,
    cancelled: "Hake",
    before: "12.60",
    recorded: 1400,
    after: 0,
  },
])(
  "keeps the set menu's discount, taking nothing, and asks about it when the comp window's cancel of its dish breaks the set menu up: $name",
  async ({ dishes, given, cancelled, before, recorded, after }) => {
    const { tabId } = await billOf(dishes);
    const id = await giveDaily(tabId, given);

    const cancel = await previewThenCancel(tabId, cancelled);

    expect(await endingsOn(tabId)).toEqual([]);
    expect(await held(tabId)).toMatchObject([
      { id, setMenuLineId: null, setMenuName: "Daily menu" },
    ]);
    expect(await askedAbout(tabId)).toMatchObject(goneSetMenu(id));
    expect(await shown(tabId)).toBe(centsToDecimal(after));
    expect(cancel.recorded).toBe(recorded);
    expect(cancel.preview.reduction).toBe(centsToDecimal(recorded));
    expect(await total(tabId)).toBe(after);
    if (after > 0) expect((await rowOf(tabId, "Soup")).lineTotal).toBe(600);
    expect(cancel.shown).toEqual({ before, after: centsToDecimal(after) });
    expect(cancel.preview.billTotal).toEqual(cancel.shown);
  },
);

it("still holds a free Daily's comp, taking nothing and asked about, when the Soup its Hake left is cancelled too", async () => {
  const { tabId } = await billOf(["Soup", "Hake"]);
  const id = await giveDaily(tabId, "free");
  await previewThenCancel(tabId, "Hake");

  const cancel = await previewThenCancel(tabId, "Soup");

  expect(cancel.recorded).toBe(600);
  expect(cancel.preview.billTotal).toEqual({ before: "6.00", after: "0.00" });
  expect(await endingsOn(tabId)).toEqual([]);
  expect(await held(tabId)).toMatchObject([{ id, setMenuLineId: null }]);
  expect(await askedAbout(tabId)).toMatchObject(goneSetMenu(id));
  expect(await total(tabId)).toBe(0);
  expect(await shown(tabId)).toBe("0.00");
});

it("keeps a Daily's Free, taking nothing and asked about, when the comp window cancels its Hake, one portion of a till row of two Hakes (D16)", async () => {
  const { tabId } = await billOf(["Soup", "Soup", "Hake", "Hake"]);
  const rows = await specRows(spec, tabId);
  const hakes = rows.filter((row) => specDishOf(spec, row) === "Hake").map(({ id }) => id);
  const last = rows.find(({ id }) => id === hakes.at(-1))!;
  const id = await giveDaily(tabId, "free", last.setMenuLineId!);
  expect(await shown(tabId)).toBe("14.00");

  const cancel = await previewThenCancel(tabId, "Hake", hakes);

  expect(await endingsOn(tabId)).toEqual([]);
  expect(cancel.recorded).toBe(800);
  expect(await total(tabId)).toBe(2000);
  expect(await held(tabId)).toMatchObject([{ id, setMenuLineId: null }]);
  expect(await askedAbout(tabId)).toMatchObject(goneSetMenu(id));
  expect(cancel.shown).toEqual({ before: "14.00", after: "20.00" });
  expect(cancel.preview.billTotal).toEqual(cancel.shown);
});

it("previews a cancel on a bill holding 10% off the whole of it at the totals the bill shows, before and after", async () => {
  const { tabId } = await billOf(["Soup", "Hake"]);
  await inTx(venue, async (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      {
        admission: testTradingAdmission(),
        orderId: tabId,
        expectedEdit: await readBillEditState(tx, tabId),
        submissionId: randomUUID(),
        expectedRevision: await readOrderRevision(tx, tabId),
        lineId: null,
        reasonId: await reasonIdOf(tx, COMP_BILL_REASON),
        action: "discount_percent",
        percentBp: 1000,
        note: null,
        operatorId: venue.operator.personId,
      },
      venue.cfg.locale,
    ),
  );

  const cancel = await previewThenCancel(tabId, "Hake");

  expect(cancel.recorded).toBe(800);
  expect(cancel.shown).toEqual({ before: "12.60", after: "5.40" });
  expect(cancel.preview.billTotal).toEqual(cancel.shown);
});

it("leaves a dish's own discount alone when the comp window cancels the dish (3a)", async () => {
  const { tabId } = await billOf(["Soup", "Hake"]);
  const hake = await rowOf(tabId, "Hake");
  await inTx(venue, async (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      {
        admission: testTradingAdmission(),
        orderId: tabId,
        expectedEdit: await readBillEditState(tx, tabId),
        submissionId: randomUUID(),
        expectedRevision: await readOrderRevision(tx, tabId),
        lineId: hake.id,
        reasonId: await reasonIdOf(tx, COMP_BILL_REASON),
        action: "discount_percent",
        percentBp: 1000,
        note: null,
        operatorId: venue.operator.personId,
      },
      venue.cfg.locale,
    ),
  );
  await crystallised(venue, tabId);
  expect(await total(tabId)).toBe(2040);

  const cancel = await previewThenCancel(tabId, "Hake");

  expect(cancel.recorded).toBe(1440);
  expect(cancel.preview.billTotal).toEqual({ before: "20.40", after: "6.00" });
  expect(await endingsOn(tabId)).toEqual([]);
});

it("keeps a Daily's 50%, taking nothing, and asks about it when Cancel item takes its unstarted Hake off", async () => {
  const { tabId } = await billOf(["Soup", "Hake"]);
  const given = await giveDaily(tabId, 5000);
  const hake = await rowOf(tabId, "Hake");

  await inTx(venue, (tx) => cancelItemForTest(tx, venue.cfg, tabId, hake.lineNo));

  expect(await endingsOn(tabId)).toEqual([]);
  expect(await held(tabId)).toMatchObject([{ id: given, setMenuLineId: null }]);
  expect(await askedAbout(tabId)).toMatchObject(goneSetMenu(given));
  expect((await rowOf(tabId, "Soup")).lineTotal).toBe(600);
  expect(await total(tabId)).toBe(600);
  expect(await shown(tabId)).toBe("6.00");
});

it("keeps a Daily's 50%, written when its bill was printed and held again on the reopened bill, taking nothing, and asks about it when reopening stops its unserved Hake", async () => {
  const bill = await billOf(["Soup", "Hake"], "fire");
  await giveDaily(bill.tabId, 5000);
  const soup = await rowOf(bill.tabId, "Soup");
  const command = await commandFor(venue, bill.partyId);
  await inTx(venue, (tx) =>
    markServed(
      tx,
      venue.cfg,
      bill.partyId,
      [{ lineId: soup.id, quantity: thousandthsToDecimal(soup.quantity) }],
      { ...command, submissionId: randomUUID() },
    ),
  );
  await printSpecBill(spec, bill.partyId, bill.tabId);
  const [given] = await venue.db
    .select({ id: adjustments.id })
    .from(adjustments)
    .where(eq(adjustments.workingOrderId, bill.tabId));

  const { billId } = await splitAfterPrint(
    specDeps(spec),
    venue.cfg,
    bill.tabId,
    venue.operator,
    true,
  );

  expect(await endingsOn(billId)).toEqual([]);
  expect(await endingsOn(bill.tabId)).toEqual([]);
  const [again, ...others] = await held(billId);
  expect(others).toEqual([]);
  expect(again).toMatchObject({ setMenuLineId: null, reappliesAdjustmentId: given!.id });
  expect(await askedAbout(billId)).toMatchObject(goneSetMenu(again!.id));
  expect((await rowOf(billId, "Soup")).lineTotal).toBe(600);
  expect(await total(billId)).toBe(600);
  expect(await shown(billId)).toBe("6.00");
});

it("keeps a Daily's 50%, taking nothing, and asks about it when a basket save drops its Hake", async () => {
  const { tabId } = await billOf(["Soup", "Hake"]);
  const given = await giveDaily(tabId, 5000);
  const soup = await rowOf(tabId, "Soup");

  await updateHeldOrder({ db: venue.db, admission: testTradingAdmission() }, venue.cfg, tabId, {
    ...(await inTx(venue, async (tx) => ({
      expectedEdit: await readBillEditState(tx, tabId),
      revision: await readOrderRevision(tx, tabId),
    }))),
    operatorId: venue.operator.personId,
    lines: [{ workingOrderLineId: soup.id, ...line("Soup") }],
  });

  expect(await endingsOn(tabId)).toEqual([]);
  expect(await held(tabId)).toMatchObject([{ id: given, setMenuLineId: null }]);
  expect(await askedAbout(tabId)).toMatchObject(goneSetMenu(given));
  expect((await rowOf(tabId, "Soup")).lineTotal).toBe(600);
  expect(await total(tabId)).toBe(600);
  expect(await shown(tabId)).toBe("6.00");
});
