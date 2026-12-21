import { seedPendingCardPayment } from "./testing/bill-payment-fixture.js";
import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { readBillEditState } from "./bill-editing.js";
import { expectedDraftEditForTest } from "./testing/draft-command-fixture.js";
import { firstOpenBillOf } from "./testing/party-bill-of.js";
import {
  saveDraftForTest as saveDraft,
  takeOverDraftForTest as takeOverDraft,
} from "./testing/draft-command-fixture.js";
import * as workingOrderOpen from "./working-order-open.js";
import * as workingOrderKitchenFire from "./working-order-kitchen-fire.js";
import * as orderGroupTransfer from "./order-group-transfer.js";
import { fireGroup } from "./order-group-release.js";
import { VENUE_SERVICE } from "./modules.js";
import { AppError } from "@waitron/shared";
import {
  readBusinessDayScheduleRevision,
  readPartyAllergy,
  replaceMenuWeek,
  saveMenuPeriod,
  savePartyAllergy,
  setAllergyLineTicks,
} from "@waitron/venue-service";
import { deleteCourse } from "./course-delete.js";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  billOrderedPeriods,
  kitchenCourses,
  orderEvents,
  orderDraftLines,
  orderDrafts,
  orderGroups,
  serviceCommands,
  ticketItems,
  parties,
  withTransaction,
  workingOrderLines,
  workingOrders,
  withFoldedPersonChanges,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedKitchenStation, seedNode, seedTaxpayer, seedVenue } from "@waitron/db/testing/seed.js";
import {
  addProductToMenu,
  assignMenuToVenue,
  assignProductUnit,
  createMenu,
  createCategory,
  createExtraList,
  createOptionList,
  createProduct,
  createUnit,
  setMenuVariants,
  setProductVariants,
  updateMenuItem,
  updateProduct,
  units,
  writeProductModifiers,
} from "@waitron/menu";
import { persons } from "@waitron/identity";
import { nodeId as brandNodeId, jobOrigin } from "@waitron/shared";
import type { OptionSelection } from "@waitron/shared";
import type { OriginConfig } from "./trading-context.js";

import { createCourse } from "./kitchen.js";
import { createTable } from "./testing/live-table.js";
import { seedLegacySellingUnits } from "./testing/seed-units.js";
import { offerProducts } from "./testing/zone-offers.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import { finishTable, seatTable } from "./testing/party-close-fixture.js";
import { listTablesWithState } from "./working-order-table-state.js";

import { submitGroups } from "./testing/group-submit-fixture.js";
import type { GroupRelease } from "./order-group-records.js";
import { readDrafts, splitDraft, submitDraft } from "./order-drafts.js";
import type { Draft, FreshDraftLine } from "./order-drafts.js";
import "./errors.js";
import { mergeBills, splitBill } from "./testing/bill-action-fixture.js";
import { joinTables, splitTable } from "./testing/table-action-fixture.js";
import { moveBill } from "./testing/move-bill-fixture.js";
import { writeGroupedLines } from "./testing/grouped-counter-order.js";
import { cancelItemForTest } from "./testing/cancel-line.js";
import { saveHeldOrderIn, updateOrderLine } from "./working-order-held-write.js";
import { copyBillDishes } from "./split-after-print.js";
import { readOrderRevision } from "./working-order-context.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { insertPartyBill } from "./parties.js";

const LOCALE = "es-ES";
const ALEX = "cccccccc-0000-4000-8000-00000000000a";
const SAM = "cccccccc-0000-4000-8000-00000000000b";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
let db: Database;
beforeAll(() => {
  db = suite.db;
});

const inTx = <T>(fn: (tx: Transaction) => Promise<T>): Promise<T> => withTransaction(db, fn);

/** Each dish's three names differ, so a read showing the wrong one would show the wrong text. */
const DISHES = {
  beer: { staff: "Beer tap", customer: "Draught beer", kitchen: "K-BEER", price: "3.00" },
  burger: { staff: "Burger", customer: "House burger", kitchen: "K-BURG", price: "12.00" },
  fish: { staff: "Fish", customer: "Catch of the day", kitchen: "K-FISH", price: "18.00" },
  wine: { staff: "Wine", customer: "House red", kitchen: "K-WINE", price: "4.00" },
  sauce: { staff: "Pepper sc", customer: "Pepper sauce", kitchen: "K-PEPPER", price: "1.50" },
} as const;
type Dish = keyof typeof DISHES;

interface Venue {
  cfg: OriginConfig;
  productId: Record<Dish, string>;
  courseId: string;
  sauceListId: string;
  /** The Burger's doneness answers. */
  rare: OptionSelection;
  well: OptionSelection;
  /** The Wine's variants: the glass is Available and the bottle sold out. */
  glass: string;
  bottle: string;
  offer(dish: Dish): string;
  zoneId: string;
  menuId: string;
  /** The menu version the fixture published last. */
  versionId: string;
}

async function setupVenue(): Promise<Venue> {
  await seedTaxpayer(db);
  await seedLegacySellingUnits(db);
  await seedVenue(db, {
    name: "Main room",
    invoiceLocales: [LOCALE],
  });
  await seedKitchenStation(db, {});
  const nodeId = await seedNode(db);
  const cfg: OriginConfig = {
    origin: jobOrigin("dashboard"),
    nodeId: brandNodeId(nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  };
  await seedPersons(db, [
    { id: ALEX, displayName: "Alex" },
    { id: SAM, displayName: "Sam" },
  ]);
  return inTx(async (tx) => {
    const menu = await createMenu(tx, { name: "Daily menu" });
    const category = await createCategory(tx, { name: "Dishes" });
    const { id: courseId } = await createCourse(tx, {
      name: "Mains",
      displayOrder: 1,
      heldUntilFired: true,
    });
    const productId = {} as Record<Dish, string>;
    for (const [dish, names] of Object.entries(DISHES) as [Dish, (typeof DISHES)[Dish]][]) {
      const product = await createProduct(tx, {
        categoryId: category.id,
        name: names.staff,
        customerName: { en: names.customer },
        kitchenName: names.kitchen,
        pricingUnit: "each",
        unitPrice: names.price,
      });
      productId[dish] = product.id;
    }
    const sauces = await createExtraList(
      tx,
      {
        name: "Sauces",
        customerName: null,
        kitchenName: null,
        minPicks: 0,
        maxPicks: 1,
        active: true,
        items: [{ productId: productId.sauce, maxQuantity: 1, preselected: false, price: "1.50" }],
      },
      LOCALE,
    );
    const doneness = await createOptionList(
      tx,
      {
        name: "Doneness",
        customerName: { es: "Cooking preference" },
        kitchenName: "K-DONE",
        defaultLabelId: null,
        active: true,
        labels: ["Rare", "Well"].map((way) => ({
          name: `${way} staff`,
          customerName: { es: `${way} customer` },
          kitchenName: `K-${way.toUpperCase()}`,
          available: true,
        })),
      },
      LOCALE,
    );
    await writeProductModifiers(tx, productId.burger, [
      { kind: "extras", id: sauces.id },
      { kind: "options", id: doneness.id },
    ]);
    const [rare, well] = doneness.labels.map((label) => ({
      listId: doneness.id,
      labelId: label.id,
    }));
    const [glass, bottle] = await setProductVariants(
      tx,
      productId.wine,
      [
        {
          name: "Glass",
          customerName: { es: "Glass of red wine" },
          kitchenName: "K-GLASS",
          image: null,
          unitPrice: "4.00",
          available: true,
        },
        {
          name: "Bottle",
          customerName: { es: "Bottle of red wine" },
          kitchenName: "K-BOTTLE",
          image: null,
          unitPrice: "18.00",
          available: false,
        },
      ],
      LOCALE,
    );
    await assignMenuToVenue(tx, menu.id);
    const offers = await offerProducts(tx, { zone: "tables" });
    await setMenuVariants(tx, offers.offerFor(productId.wine), [
      { variantId: glass!.id, price: "4.00" },
      { variantId: bottle!.id, price: "18.00" },
    ]);
    const versionId = await publishWorkingMenu(tx, offers.menuId);
    return {
      cfg,
      productId,
      courseId,
      sauceListId: sauces.id,
      rare: rare!,
      well: well!,
      glass: glass!.id,
      bottle: bottle!.id,
      zoneId: offers.zoneId,
      menuId: offers.menuId,
      versionId,
      offer: (dish: Dish) => offers.offerFor(productId[dish]),
    };
  });
}

interface Seated {
  partyId: string;
  tabId: string;
  tableId: string;
}

async function seated(v: Venue, label = "Table 4"): Promise<Seated> {
  return inTx(async (tx) => {
    const { id: tableId } = await createTable(tx, { label, zoneId: v.zoneId });
    const { partyId, tabId } = await seatTable(tx, v.cfg, {
      tableId,
      guestCount: 4,
      operatorId: ALEX,
    });
    await VENUE_SERVICE.writePartyAllergy(tx, partyId, { answer: "none", guests: [] }, ALEX);
    return { partyId, tabId, tableId };
  });
}

type LineInput = Omit<FreshDraftLine, "id" | "unavailable">;

function item(v: Venue, dish: Dish, overrides: Partial<LineInput> = {}): LineInput {
  return {
    sourceLineId: null,
    source: null,
    menuItemId: v.offer(dish),
    variantId: null,
    menuVersionId: null,
    options: [],
    extras: [],
    note: null,
    quantity: "1",
    courseId: null,
    noMerge: false,
    slot: 0,
    joinGroupId: null,
    afterGroupId: null,
    ...overrides,
  };
}

async function beerFromAnotherMenu(v: Venue): Promise<LineInput> {
  return inTx(async (tx) => {
    const menu = await createMenu(tx, { name: "Other menu" });
    const offer = await addProductToMenu(tx, { menuId: menu.id, productId: v.productId.beer });
    await publishWorkingMenu(tx, menu.id);
    return item(v, "beer", { menuItemId: offer.id });
  });
}

async function save(
  _v: Venue,
  partyId: string,
  operatorId: string,
  draftId: string | null,
  revision: number,
  lines: unknown[],
): Promise<Draft> {
  return inTx(async (tx) => {
    const [bill] = await tx
      .select({ id: workingOrders.id })
      .from(workingOrders)
      .where(eq(workingOrders.partyId, partyId))
      .limit(1);
    const [draft] =
      draftId === null
        ? []
        : await tx
            .select({ billId: orderDrafts.billId })
            .from(orderDrafts)
            .where(eq(orderDrafts.id, draftId));
    return saveDraft(tx, partyId, operatorId, {
      billId: draft?.billId ?? bill?.id ?? randomUUID(),
      draftId,
      revision,
      lines: lines as LineInput[],
    });
  });
}

async function saveOnSeparateBill(
  v: Venue,
  partyId: string,
  operatorId: string,
  _draftId: string | null,
  _revision: number,
  lines: unknown[],
): Promise<Draft> {
  return inTx(async (tx) => {
    const [source] = await tx
      .select()
      .from(workingOrders)
      .where(eq(workingOrders.partyId, partyId));
    const billId = randomUUID();
    await workingOrderOpen.createOpenOrder(tx, v.cfg, billId, [], "Separate bill", {
      partyId,
      existingService: true,
      copyServiceContextFrom: source!.id,
    });
    return saveDraft(tx, partyId, operatorId, { billId, draftId: null, revision: 0, lines });
  });
}

async function takeOver(partyId: string, draftId: string, operatorId: string, revision: number) {
  return inTx((tx) => takeOverDraft(tx, partyId, draftId, operatorId, revision));
}

async function draftsOf(partyId: string): Promise<Draft[]> {
  return inTx((tx) => readDrafts(tx, partyId));
}

/** What each line orders, without the ids a save mints. */
const orders = (draft: Draft) =>
  draft.lines.map(({ menuItemId, quantity, unavailable }) => ({
    menuItemId,
    quantity,
    unavailable,
  }));

async function storedLines(draftId: string) {
  return db
    .select()
    .from(orderDraftLines)
    .where(eq(orderDraftLines.draftId, draftId))
    .orderBy(asc(orderDraftLines.position));
}

async function draftRow(draftId: string) {
  const [row] = await db.select().from(orderDrafts).where(eq(orderDrafts.id, draftId));
  return row!;
}

async function savedAtOf(draftId: string): Promise<string> {
  return (await draftRow(draftId)).updatedAt;
}

async function eventsOf(draftId: string) {
  const rows = await db
    .select({
      kind: orderEvents.kind,
      fromPerson: orderEvents.fromPerson,
      toPerson: orderEvents.toPerson,
      actorId: orderEvents.actorId,
      detail: orderEvents.detail,
      createdAt: orderEvents.at,
    })
    .from(orderEvents)
    .where(eq(orderEvents.draftId, draftId));
  // `at` can tie within a millisecond; the kinds' own order breaks the tie.
  const order = ["draft.created", "draft.taken_over", "draft.submitted", "draft.discarded"];
  return rows
    .sort(
      (a, b) =>
        a.createdAt.localeCompare(b.createdAt) || order.indexOf(a.kind) - order.indexOf(b.kind),
    )
    .map(({ kind, fromPerson, toPerson, actorId, detail }) => ({
      kind,
      fromPerson,
      toPerson,
      actorId,
      detail,
    }));
}

async function partyRevision(partyId: string): Promise<number> {
  const [row] = await db
    .select({ revision: parties.revision })
    .from(parties)
    .where(eq(parties.id, partyId));
  return row!.revision;
}

async function unsentDraftsAt(tableId: string) {
  const rows = await inTx((tx) => listTablesWithState(tx));
  const unsent = rows.find((row) => row.id === tableId)!.party!.unsentDrafts;
  return [...unsent].sort((a, b) => a.ownerName.localeCompare(b.ownerName));
}

const byOwner = (drafts: Draft[]) =>
  [...drafts].sort((a, b) => a.ownerName.localeCompare(b.ownerName));

/** Pepper sauce, offered on its own and as an extra on the Burger, made not sold separately and the
 * menu published again. */
async function sauceNotSoldSeparately(v: Venue): Promise<void> {
  await inTx(async (tx) => {
    await updateProduct(tx, v.productId.sauce, { ordering: "not_sold_separately" });
    await publishWorkingMenu(tx, v.menuId);
  });
}

const withSauce = (v: Venue) => [
  { listId: v.sauceListId, picks: [{ productId: v.productId.sauce, quantity: 1 }] },
];

describe("floor bill/editor pairs", () => {
  async function pairsAt(tableId: string) {
    const rows = await inTx((tx) => listTablesWithState(tx));
    return rows.find((row) => row.id === tableId)!.party!.unsentDrafts;
  }

  it("keeps two bills by one editor separate and changes only the taken-over or emptied bill", async () => {
    const v = await setupVenue();
    const { partyId, tableId } = await seated(v);
    const first = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    const second = await saveOnSeparateBill(v, partyId, ALEX, null, 0, [
      item(v, "fish"),
      item(v, "burger"),
    ]);
    const secondEdit = await inTx((tx) => readBillEditState(tx, second.billId));
    expect(await pairsAt(tableId)).toEqual([
      {
        billId: first.billId,
        billNumber: 1,
        ownerId: ALEX,
        ownerName: "Alex",
        savedAt: await savedAtOf(first.id),
        lineCount: 1,
        dishCount: 1,
      },
      {
        billId: second.billId,
        billNumber: 2,
        ownerId: ALEX,
        ownerName: "Alex",
        savedAt: await savedAtOf(second.id),
        lineCount: 2,
        dishCount: 2,
      },
    ]);

    const taken = await takeOver(partyId, first.id, SAM, first.revision);
    expect(await pairsAt(tableId)).toEqual([
      {
        billId: first.billId,
        billNumber: 1,
        ownerId: SAM,
        ownerName: "Sam",
        savedAt: await savedAtOf(first.id),
        lineCount: 1,
        dishCount: 1,
      },
      {
        billId: second.billId,
        billNumber: 2,
        ownerId: ALEX,
        ownerName: "Alex",
        savedAt: await savedAtOf(second.id),
        lineCount: 2,
        dishCount: 2,
      },
    ]);
    await save(v, partyId, SAM, taken.id, taken.revision, []);
    expect(await pairsAt(tableId)).toEqual([
      {
        billId: second.billId,
        billNumber: 2,
        ownerId: ALEX,
        ownerName: "Alex",
        savedAt: await savedAtOf(second.id),
        lineCount: 2,
        dishCount: 2,
      },
    ]);
    expect(await inTx((tx) => readBillEditState(tx, second.billId))).toEqual(secondEdit);
  });

  it("carries each unsent order's owner id and the time it was last saved", async () => {
    const v = await setupVenue();
    const { partyId, tableId } = await seated(v);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    const stored = "2026-01-01T00:00:00.000Z";
    await db.update(orderDrafts).set({ updatedAt: stored }).where(eq(orderDrafts.id, alex.id));
    expect(await pairsAt(tableId)).toEqual([
      {
        billId: alex.billId,
        billNumber: 1,
        ownerId: ALEX,
        ownerName: "Alex",
        savedAt: stored,
        lineCount: 1,
        dishCount: 1,
      },
    ]);

    await save(v, partyId, ALEX, alex.id, alex.revision, [item(v, "fish")]);
    const [entry] = await pairsAt(tableId);
    expect(entry!.savedAt).toBe(await savedAtOf(alex.id));
    expect(entry!.savedAt).not.toBe(stored);
  });

  it("names the taker as the owner once a bill is taken over", async () => {
    const v = await setupVenue();
    const { partyId, tableId } = await seated(v);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    await takeOver(partyId, alex.id, SAM, alex.revision);
    expect((await pairsAt(tableId)).map((entry) => entry.ownerId)).toEqual([SAM]);
  });

  it("gives each unsent order its bill's stored number, in number order, even when the drafts were saved in reverse", async () => {
    const v = await setupVenue();
    const { partyId, tableId } = await seated(v);
    const second = await saveOnSeparateBill(v, partyId, SAM, null, 0, [item(v, "fish")]);
    expect(await pairsAt(tableId)).toEqual([
      {
        billId: second.billId,
        billNumber: 2,
        ownerId: SAM,
        ownerName: "Sam",
        savedAt: await savedAtOf(second.id),
        lineCount: 1,
        dishCount: 1,
      },
    ]);
    const first = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    expect(await pairsAt(tableId)).toEqual([
      {
        billId: first.billId,
        billNumber: 1,
        ownerId: ALEX,
        ownerName: "Alex",
        savedAt: await savedAtOf(first.id),
        lineCount: 1,
        dishCount: 1,
      },
      {
        billId: second.billId,
        billNumber: 2,
        ownerId: SAM,
        ownerName: "Sam",
        savedAt: await savedAtOf(second.id),
        lineCount: 1,
        dishCount: 1,
      },
    ]);
  });
});

describe("separate drafts (spec §12 item 1)", () => {
  it("Floor counts portions and each weight once per bill", async () => {
    const v = await setupVenue();
    const { partyId, tableId } = await seated(v);
    await inTx(async (tx) => {
      const [kg] = await tx.select({ id: units.id }).from(units).where(eq(units.seedKey, "kg"));
      await updateProduct(tx, v.productId.burger, { unitId: kg!.id });
      await publishWorkingMenu(tx, v.menuId);
    });
    const lines = (quantity: string) => [
      item(v, "beer", { quantity }),
      item(v, "burger", { quantity: "2" }),
      item(v, "burger", { quantity: "0.5" }),
    ];
    const draft = await save(v, partyId, ALEX, null, 0, lines("3"));
    expect(await unsentDraftsAt(tableId)).toMatchObject([{ lineCount: 3, dishCount: 5 }]);
    await save(v, partyId, ALEX, draft.id, draft.revision, lines("4"));
    expect(await unsentDraftsAt(tableId)).toMatchObject([{ lineCount: 3, dishCount: 6 }]);
  });

  it("keeps Alex's and Sam's drafts apart, refuses Sam's save onto Alex's, and shows each unsent order on the table", async () => {
    const v = await setupVenue();
    const table4 = await seated(v);
    const alex = await save(v, table4.partyId, ALEX, null, 0, [
      item(v, "beer", { quantity: "2" }),
      item(v, "burger"),
    ]);
    const sam = await saveOnSeparateBill(v, table4.partyId, SAM, null, 0, [item(v, "fish")]);

    expect(alex).toMatchObject({ partyId: table4.partyId, ownerId: ALEX, ownerName: "Alex" });
    expect(sam).toMatchObject({ partyId: table4.partyId, ownerId: SAM, ownerName: "Sam" });
    const drafts = byOwner(await draftsOf(table4.partyId));
    expect(drafts).toEqual([alex, sam]);
    expect(drafts.map(orders)).toEqual([
      [
        { menuItemId: v.offer("beer"), quantity: "2.000", unavailable: false },
        { menuItemId: v.offer("burger"), quantity: "1.000", unavailable: false },
      ],
      [{ menuItemId: v.offer("fish"), quantity: "1.000", unavailable: false }],
    ]);

    await expect(
      save(v, table4.partyId, SAM, alex.id, alex.revision, [item(v, "beer")]),
    ).rejects.toMatchObject({
      code: "draft.taken_over",
      params: { draftId: alex.id, ownerId: ALEX, ownerName: "Alex" },
    });
    expect(byOwner(await draftsOf(table4.partyId))).toEqual([alex, sam]);

    expect(await unsentDraftsAt(table4.tableId)).toEqual([
      {
        billId: alex.billId,
        billNumber: 1,
        ownerId: ALEX,
        ownerName: "Alex",
        savedAt: await savedAtOf(alex.id),
        lineCount: 2,
        dishCount: 3,
      },
      {
        billId: sam.billId,
        billNumber: 2,
        ownerId: SAM,
        ownerName: "Sam",
        savedAt: await savedAtOf(sam.id),
        lineCount: 1,
        dishCount: 1,
      },
    ]);
  });

  it("does not show a draft with no lines as an unsent order, nor another party's drafts", async () => {
    const v = await setupVenue();
    const table4 = await seated(v);
    const table5 = await seated(v, "Table 5");
    const alex = await save(v, table4.partyId, ALEX, null, 0, [item(v, "beer")]);
    const sam = await save(v, table5.partyId, SAM, null, 0, [item(v, "fish")]);
    expect(await unsentDraftsAt(table4.tableId)).toEqual([
      {
        billId: alex.billId,
        billNumber: 1,
        ownerId: ALEX,
        ownerName: "Alex",
        savedAt: await savedAtOf(alex.id),
        lineCount: 1,
        dishCount: 1,
      },
    ]);

    await save(v, table4.partyId, ALEX, alex.id, alex.revision, []);
    expect(await unsentDraftsAt(table4.tableId)).toEqual([]);
    expect(await unsentDraftsAt(table5.tableId)).toEqual([
      {
        billId: sam.billId,
        billNumber: 1,
        ownerId: SAM,
        ownerName: "Sam",
        savedAt: await savedAtOf(sam.id),
        lineCount: 1,
        dishCount: 1,
      },
    ]);
  });

  it("does not show a draft that is no longer open, even one still holding lines", async () => {
    const v = await setupVenue();
    const table4 = await seated(v);
    const alex = await save(v, table4.partyId, ALEX, null, 0, [item(v, "beer")]);
    await db.update(orderDrafts).set({ state: "discarded" }).where(eq(orderDrafts.id, alex.id));
    expect(await storedLines(alex.id)).toHaveLength(1);
    expect(await unsentDraftsAt(table4.tableId)).toEqual([]);
    expect(await draftsOf(table4.partyId)).toEqual([]);
  });
});

describe("saving a draft", () => {
  it("creates the operator's draft at revision 0 with a created event", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    expect(draft).toMatchObject({ revision: 0, ownerId: ALEX });
    expect(await eventsOf(draft.id)).toEqual([
      { kind: "draft.created", fromPerson: null, toPerson: ALEX, actorId: ALEX, detail: {} },
    ]);
  });

  it("replaces the lines, adds matching ones together (D10), numbers positions in order and bumps the revision", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const first = await save(v, partyId, ALEX, null, 0, [item(v, "fish")]);
    const second = await save(v, partyId, ALEX, first.id, 0, [
      item(v, "beer"),
      item(v, "burger"),
      item(v, "beer"),
    ]);
    expect(second.id).toBe(first.id);
    expect(second.revision).toBe(1);
    expect(orders(second)).toEqual([
      { menuItemId: v.offer("beer"), quantity: "2.000", unavailable: false },
      { menuItemId: v.offer("burger"), quantity: "1.000", unavailable: false },
    ]);
    const rows = await storedLines(first.id);
    expect(rows.map(({ id, position, quantity }) => ({ id, position, quantity }))).toEqual([
      { id: second.lines[0]!.id, position: 1, quantity: 2000 },
      { id: second.lines[1]!.id, position: 2, quantity: 1000 },
    ]);
    expect(await eventsOf(first.id)).toHaveLength(1);
  });

  it("stores every field of a line as sent, with the quantity at three places", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const versionId = randomUUID();
    const sent = item(v, "burger", {
      quantity: "1.5",
      note: "  no salt  ",
      courseId: v.courseId,
      menuVersionId: versionId,
      options: [v.rare],
      extras: [{ listId: v.sauceListId, picks: [{ productId: v.productId.sauce, quantity: 1 }] }],
      noMerge: true,
    });
    const draft = await save(v, partyId, ALEX, null, 0, [sent]);
    expect(draft.lines).toEqual([
      {
        ...sent,
        course: { id: v.courseId, name: "Mains", displayOrder: 1, fireNowZoneIds: [] },
        id: draft.lines[0]!.id,
        quantity: "1.500",
        note: "no salt",
        makeAt: null,
        unavailable: false,
      },
    ]);
    expect(await draftsOf(partyId)).toEqual([draft]);
  });

  it("folds every id it parses to lower case, so an upper-case line adds into its lower-case twin", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const up = (id: string) => id.toUpperCase();
    const versionId = randomUUID();
    const sauce = { listId: v.sauceListId, picks: [{ productId: v.productId.sauce, quantity: 1 }] };
    const lower = {
      menuVersionId: versionId,
      courseId: v.courseId,
      options: [v.rare],
      extras: [sauce],
    };
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "burger", lower),
      item(v, "burger", {
        menuItemId: up(v.offer("burger")),
        menuVersionId: up(versionId),
        courseId: up(v.courseId),
        options: [{ listId: up(v.rare.listId), labelId: up(v.rare.labelId) }],
        extras: [
          { listId: up(sauce.listId), picks: [{ productId: up(v.productId.sauce), quantity: 1 }] },
        ],
      }),
      item(v, "wine", { variantId: up(v.glass) }),
    ]);
    expect(draft.lines).toEqual([
      {
        ...item(v, "burger", lower),
        course: { id: v.courseId, name: "Mains", displayOrder: 1, fireNowZoneIds: [] },
        id: draft.lines[0]!.id,
        quantity: "2.000",
        makeAt: null,
        unavailable: false,
      },
      {
        ...item(v, "wine", { variantId: v.glass }),
        id: draft.lines[1]!.id,
        quantity: "1.000",
        makeAt: null,
        unavailable: false,
      },
    ]);

    const saved = await save(v, partyId, ALEX, up(draft.id), 0, [item(v, "beer")]);
    expect(saved).toMatchObject({ id: draft.id, revision: 1 });
    expect(await takeOver(partyId, up(draft.id), SAM, 1)).toMatchObject({
      id: draft.id,
      ownerId: SAM,
    });
  });

  it("stores an empty or blank note as no note, so the line adds into one without a note", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "beer", { note: null }),
      item(v, "beer", { note: "" }),
      item(v, "beer", { note: "   " }),
    ]);
    expect(draft.lines).toMatchObject([{ note: null, quantity: "3.000" }]);
  });

  it("takes the defaults for fields a line leaves out", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [
      { menuItemId: v.offer("beer"), quantity: "1" },
    ]);
    expect(draft.lines).toEqual([
      {
        id: draft.lines[0]!.id,
        sourceLineId: null,
        source: null,
        menuItemId: v.offer("beer"),
        variantId: null,
        menuVersionId: null,
        options: [],
        extras: [],
        note: null,
        quantity: "1.000",
        courseId: null,
        makeAt: null,
        noMerge: false,
        slot: 0,
        joinGroupId: null,
        afterGroupId: null,
        unavailable: false,
      },
    ]);
  });

  it("answers draft.out_of_date, writing nothing, to a new draft from an operator who already has one", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    await expect(save(v, partyId, ALEX, null, 0, [item(v, "fish")])).rejects.toMatchObject({
      code: "draft.out_of_date",
      params: { draftId: draft.id, revision: 0 },
    });
    expect(await draftsOf(partyId)).toEqual([draft]);
  });

  it("answers draft.out_of_date, writing nothing, to a save from a stale revision", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const first = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    const second = await save(v, partyId, ALEX, first.id, 0, [item(v, "fish")]);
    await expect(save(v, partyId, ALEX, first.id, 0, [item(v, "burger")])).rejects.toMatchObject({
      code: "draft.out_of_date",
      params: { draftId: first.id, revision: 1 },
    });
    expect(await draftsOf(partyId)).toEqual([second]);
  });

  it("answers draft.not_found for an unknown draft, a draft of another party and a discarded draft", async () => {
    const v = await setupVenue();
    const table4 = await seated(v);
    const table5 = await seated(v, "Table 5");
    const other = await save(v, table5.partyId, ALEX, null, 0, [item(v, "beer")]);
    const unknown = randomUUID();
    await expect(save(v, table4.partyId, ALEX, unknown, 0, [])).rejects.toMatchObject({
      code: "draft.not_found",
      params: { draftId: unknown },
    });
    await expect(save(v, table4.partyId, ALEX, other.id, 0, [])).rejects.toMatchObject({
      code: "draft.not_found",
      params: { draftId: other.id },
    });
    await expect(save(v, table4.partyId, ALEX, "draft-1", 0, [])).rejects.toMatchObject({
      code: "management.request_invalid",
      params: { field: "expectedEdit.draftId" },
    });
    await expect(takeOver(table4.partyId, "draft-1", SAM, 0)).rejects.toMatchObject({
      code: "management.request_invalid",
      params: { field: "draftId" },
    });
    await db.update(orderDrafts).set({ state: "discarded" }).where(eq(orderDrafts.id, other.id));
    await expect(save(v, table5.partyId, ALEX, other.id, 0, [])).rejects.toMatchObject({
      code: "draft.out_of_date",
      params: { billId: other.billId, draftId: null, revision: null },
    });
    expect(await storedLines(other.id)).toHaveLength(1);
  });

  it("answers draft.already_submitted to a save onto a submitted draft", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    await db.update(orderDrafts).set({ state: "submitted" }).where(eq(orderDrafts.id, draft.id));
    await expect(save(v, partyId, ALEX, draft.id, 0, [item(v, "fish")])).rejects.toMatchObject({
      code: "draft.already_submitted",
      params: { draftId: draft.id },
    });
    expect((await storedLines(draft.id)).map((row) => row.menuItemId)).toEqual([v.offer("beer")]);
  });

  it("answers party.not_open to a save on a party that is not open, or on no party", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    await db
      .update(parties)
      .set({ state: "closed", closedAt: new Date().toISOString() })
      .where(eq(parties.id, partyId));
    await expect(save(v, partyId, ALEX, draft.id, 0, [item(v, "fish")])).rejects.toMatchObject({
      code: "party.not_open",
      params: { partyId },
    });
    await expect(save(v, partyId, SAM, null, 0, [])).rejects.toMatchObject({
      code: "party.not_open",
    });
    const missing = randomUUID();
    await expect(save(v, missing, ALEX, null, 0, [])).rejects.toMatchObject({
      code: "party.not_open",
      params: { partyId: missing },
    });
    expect(await draftRow(draft.id)).toMatchObject({ revision: 0, state: "open" });
    expect(await storedLines(draft.id)).toHaveLength(1);
  });
});

describe("draft bill ownership", () => {
  async function otherBill(v: Venue, partyId: string, tabId: string): Promise<string> {
    const id = randomUUID();
    await inTx((tx) =>
      workingOrderOpen.createOpenOrder(tx, v.cfg, id, [], "Bill 2", {
        partyId,
        existingService: true,
        copyServiceContextFrom: tabId,
      }),
    );
    return id;
  }

  function onBill(v: Venue, partyId: string, billId: string, ownerId = ALEX, draft?: Draft) {
    return inTx((tx) =>
      saveDraft(tx, partyId, ownerId, {
        billId,
        draftId: draft?.id ?? null,
        revision: draft?.revision ?? 0,
        lines: [item(v, "fish")],
      }),
    );
  }

  it("keeps one owner's drafts on two bills separate and refuses a second draft on the same bill", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const secondId = await otherBill(v, partyId, tabId);
    const first = await onBill(v, partyId, tabId.toUpperCase());
    const second = await onBill(v, partyId, secondId);

    expect(first).toMatchObject({ billId: tabId });
    expect(second).toMatchObject({ billId: secondId });
    expect(first.id).not.toBe(second.id);
    expect(await draftsOf(partyId)).toEqual([first, second]);
    expect(await draftRow(first.id)).toMatchObject({ billId: tabId });
    expect(await draftRow(second.id)).toMatchObject({ billId: secondId });
    await refusedWritingNothing(() => onBill(v, partyId, tabId), {
      code: "draft.out_of_date",
      params: { draftId: first.id, revision: 0 },
    });
  });

  it.each([undefined, null, "", "not-a-uuid", [], {}])(
    "refuses an invalid required bill %j",
    async (billId) => {
      const v = await setupVenue();
      const { partyId } = await seated(v);
      await refusedWritingNothing(() => onBill(v, partyId, billId as string), {
        code: "management.request_invalid",
        params: { field: "billId" },
      });
    },
  );

  it("refuses changing an existing draft to another bill", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const second = await otherBill(v, partyId, tabId);
    const draft = await onBill(v, partyId, tabId);
    await refusedWritingNothing(() => onBill(v, partyId, second, ALEX, draft), {
      code: "management.request_invalid",
      params: { field: "billId" },
    });
  });

  it("refuses a bill from another party and a missing bill", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const other = await seated(v, "Table 7");
    await refusedWritingNothing(() => onBill(v, partyId, other.tabId), {
      code: "bill.other_party",
      params: { workingOrderId: other.tabId },
    });
    const missing = randomUUID();
    await refusedWritingNothing(() => onBill(v, partyId, missing), {
      code: "tab.not_open",
      params: { tabId: missing },
    });
  });

  it.each([
    ["settled", "bill.paid"],
    ["placed", "bill.presented"],
    ["abandoned", "tab.not_open"],
  ] as const)("refuses new saves, edits and takeovers on a %s bill", async (status, code) => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const draft = await onBill(v, partyId, tabId);
    await db
      .update(workingOrders)
      .set({ status, settledAt: status === "settled" ? "2026-10-17T00:00:00.000Z" : null })
      .where(eq(workingOrders.id, tabId));
    const error = { code, params: status === "abandoned" ? { tabId } : { workingOrderId: tabId } };
    await refusedWritingNothing(() => onBill(v, partyId, tabId, SAM), error);
    await refusedWritingNothing(() => onBill(v, partyId, tabId, ALEX, draft), error);
    await refusedWritingNothing(() => takeOver(partyId, draft.id, SAM, draft.revision), error);
    await refusedWritingNothing(
      () => submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "fire" }]),
      error,
    );
  });

  it("refuses saves and takeovers while the draft's bill is payment-locked", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const draft = await onBill(v, partyId, tabId);
    await seedPendingCardPayment(db, tabId);
    const error = { code: "order.payment_in_flight", params: { workingOrderId: tabId } };
    await refusedWritingNothing(() => onBill(v, partyId, tabId, SAM), error);
    await refusedWritingNothing(() => onBill(v, partyId, tabId, ALEX, draft), error);
    await refusedWritingNothing(() => takeOver(partyId, draft.id, SAM, draft.revision), error);
    await refusedWritingNothing(
      () => submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "fire" }]),
      error,
    );
  });

  it("sends to the draft's recorded bill even while another bill has a lower number", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const billId = await otherBill(v, partyId, tabId);
    const draft = await onBill(v, partyId, billId);
    const sent = await submit(v, partyId, draft, ALEX, [
      { lineIds: lineIds(draft), release: "fire" },
    ]);
    expect(sent.tabId).toBe(billId);
    expect((await tabLines(partyId)).map(({ workingOrderId }) => workingOrderId)).toEqual([billId]);
    expect(await withTransaction(db, (tx) => firstOpenBillOf(tx, partyId))).toBe(tabId);
  });

  it("refuses a legacy draft without a bill", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const draft = await onBill(v, partyId, tabId);
    await db.update(orderDrafts).set({ billId: null }).where(eq(orderDrafts.id, draft.id));
    const error = { code: "management.request_invalid", params: { field: "billId" } };
    await refusedWritingNothing(
      () => submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "fire" }]),
      error,
    );
    await refusedWritingNothing(() => takeOver(partyId, draft.id, SAM, draft.revision), error);
    await refusedWritingNothing(() => onBill(v, partyId, tabId, ALEX, draft), error);
    await expect(draftsOf(partyId)).rejects.toMatchObject(error);
  });

  it("takes over on the source bill without absorbing the taker's draft on another bill", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const secondId = await otherBill(v, partyId, tabId);
    const sam = await onBill(v, partyId, tabId, SAM);
    const alex = await onBill(v, partyId, secondId);

    const taken = await takeOver(partyId, alex.id, SAM, alex.revision);

    expect(taken).toMatchObject({ id: alex.id, billId: secondId, ownerId: SAM, revision: 1 });
    expect(taken.lines).toEqual(alex.lines);
    expect(await draftRow(sam.id)).toMatchObject({ billId: tabId, revision: 0, state: "open" });
    expect(await storedLines(sam.id)).toHaveLength(1);
    expect((await draftsOf(partyId)).map(({ id }) => id)).toEqual([sam.id, alex.id]);
  });

  it("a colleague cannot create a second outbox and takeover retains the single existing one", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const secondId = await otherBill(v, partyId, tabId);
    const samFirst = await onBill(v, partyId, tabId, SAM);
    const alex = await onBill(v, partyId, secondId);
    await refusedWritingNothing(() => onBill(v, partyId, secondId, SAM), {
      code: "draft.taken_over",
      params: { billId: secondId, draftId: alex.id, ownerId: ALEX },
    });
    const firstRows = await storedLines(samFirst.id);
    const alexRows = await storedLines(alex.id);
    const taken = await takeOver(partyId, alex.id, SAM, alex.revision);
    expect(taken).toMatchObject({ id: alex.id, billId: secondId, ownerId: SAM, revision: 1 });
    expect(taken.lines).toEqual(alex.lines);
    expect(await draftRow(samFirst.id)).toMatchObject({
      billId: tabId,
      revision: 0,
      state: "open",
    });
    expect(await storedLines(samFirst.id)).toEqual(firstRows);
    expect(await storedLines(alex.id)).toEqual(alexRows);
    expect(await draftsOf(partyId)).toEqual([samFirst, taken]);
  });

  it("shows one floor summary per bill even when its editors have the same name", async () => {
    const v = await setupVenue();
    const { partyId, tabId, tableId } = await seated(v);
    const secondId = await otherBill(v, partyId, tabId);
    await db
      .update(persons)
      .set(withFoldedPersonChanges({ displayName: "Alex", status: "suspended" }))
      .where(eq(persons.id, SAM));
    const onTab = await onBill(v, partyId, tabId);
    const onSecond = await onBill(v, partyId, secondId);
    const thirdId = await otherBill(v, partyId, tabId);
    const onThird = await onBill(v, partyId, thirdId, SAM);
    expect(await unsentDraftsAt(tableId)).toEqual([
      {
        billId: tabId,
        billNumber: 1,
        ownerId: ALEX,
        ownerName: "Alex",
        savedAt: await savedAtOf(onTab.id),
        lineCount: 1,
        dishCount: 1,
      },
      {
        billId: secondId,
        billNumber: 2,
        ownerId: ALEX,
        ownerName: "Alex",
        savedAt: await savedAtOf(onSecond.id),
        lineCount: 1,
        dishCount: 1,
      },
      {
        billId: thirdId,
        billNumber: 3,
        ownerId: SAM,
        ownerName: "Alex",
        savedAt: await savedAtOf(onThird.id),
        lineCount: 1,
        dishCount: 1,
      },
    ]);
    expect((await draftsOf(partyId)).map(({ billId, ownerId }) => ({ billId, ownerId }))).toEqual([
      { billId: tabId, ownerId: ALEX },
      { billId: secondId, ownerId: ALEX },
      { billId: thirdId, ownerId: SAM },
    ]);
  });
});

describe("stable fresh draft line identities", () => {
  it("keeps retained IDs, updates every choice and placement, and assigns only new rows a new ID", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const first = await save(v, partyId, ALEX, null, 0, [item(v, "burger"), item(v, "fish")]);
    const [burgerLine, fishLine] = first.lines;
    const changed = {
      ...item(v, "burger"),
      id: burgerLine!.id.toUpperCase(),
      quantity: "3",
      note: "No salt",
      courseId: v.courseId,
      options: [v.rare],
      extras: withSauce(v),
      slot: 2,
      noMerge: true,
    };
    const second = await save(v, partyId, ALEX, first.id, first.revision, [
      { ...item(v, "fish"), id: fishLine!.id },
      changed,
      item(v, "beer"),
    ]);
    expect(second.lines).toMatchObject([
      { id: fishLine!.id, quantity: "1.000" },
      { ...changed, id: burgerLine!.id, quantity: "3.000" },
      { menuItemId: v.offer("beer"), quantity: "1.000" },
    ]);
    expect(second.lines[2]!.id).not.toBe(burgerLine!.id);
    expect(second.lines[2]!.id).not.toBe(fishLine!.id);
    expect((await storedLines(first.id)).map(({ id, position }) => ({ id, position }))).toEqual([
      { id: fishLine!.id, position: 1 },
      { id: burgerLine!.id, position: 2 },
      { id: second.lines[2]!.id, position: 3 },
    ]);
    expect((await draftsOf(partyId))[0]!.lines).toEqual(second.lines);
    const taken = await takeOver(partyId, second.id, SAM, second.revision);
    expect(taken.lines).toEqual(second.lines);
    const savedAgain = await save(v, partyId, SAM, taken.id, taken.revision, taken.lines);
    expect(savedAgain.lines).toEqual(second.lines);
  });

  it.each([null, "", "not-an-id", 4, [], {}])(
    "refuses malformed explicit row ID %j",
    async (id) => {
      const v = await setupVenue();
      const { partyId } = await seated(v);
      const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
      await refusedWritingNothing(
        () => save(v, partyId, ALEX, draft.id, draft.revision, [{ ...item(v, "fish"), id }]),
        { code: "management.request_invalid", params: { field: "lines.0.id" } },
      );
    },
  );

  it.each(["unknown", "other owner", "other bill", "new draft"])(
    "refuses a row ID from %s without changing either draft",
    async (origin) => {
      const v = await setupVenue();
      const { partyId } = await seated(v);
      const own = await save(v, partyId, ALEX, null, 0, [item(v, "burger")]);
      const other = await saveOnSeparateBill(v, partyId, SAM, null, 0, [item(v, "fish")]);
      const anotherTable = await seated(v, "Other table");
      const anotherBill = await save(v, anotherTable.partyId, ALEX, null, 0, [item(v, "wine")]);
      const id =
        origin === "unknown"
          ? randomUUID()
          : origin === "other bill"
            ? anotherBill.lines[0]!.id
            : other.lines[0]!.id;
      await refusedWritingNothing(
        () =>
          (origin === "new draft" ? saveOnSeparateBill : save)(
            v,
            partyId,
            origin === "new draft" ? SAM : ALEX,
            origin === "new draft" ? null : own.id,
            0,
            [{ ...item(v, "beer"), id }],
          ),
        { code: "management.request_invalid", params: { field: "lines.0.id" } },
      );
    },
  );

  it("refuses duplicate retained IDs before writing even when their dishes differ", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    const id = draft.lines[0]!.id;
    await refusedWritingNothing(
      () =>
        save(v, partyId, ALEX, draft.id, draft.revision, [
          { ...item(v, "beer"), id },
          { ...item(v, "fish"), id: id.toUpperCase() },
        ]),
      { code: "management.request_invalid", params: { field: "lines.1.id" } },
    );
  });

  it("retains each guest's tick when identical assigned dishes are saved and taken over", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "beer", { noMerge: true }),
      item(v, "beer", { noMerge: true }),
    ]);
    const allergy = await inTx(async (tx) =>
      savePartyAllergy(
        tx,
        partyId,
        await partyRevision(partyId),
        {
          answer: "allergies",
          guests: [
            { who: "Window", allergens: { milk: {} } },
            { who: "Door", allergens: { eggs: {} } },
          ],
        },
        ALEX,
      ),
    );
    await inTx((tx) =>
      setAllergyLineTicks(
        tx,
        partyId,
        draft.lines.map((line, index) => ({
          guestId: allergy.guests[index]!.id,
          draftLineId: line.id,
        })),
      ),
    );
    const ticks = (await inTx((tx) => readPartyAllergy(tx, partyId))).ticks;
    const saved = await save(
      v,
      partyId,
      ALEX,
      draft.id,
      draft.revision,
      draft.lines.map((line) => ({ ...line, quantity: "2", noMerge: false })),
    );
    expect(saved.lines.map(({ id, quantity }) => ({ id, quantity }))).toEqual([
      { id: draft.lines[0]!.id, quantity: "2.000" },
      { id: draft.lines[1]!.id, quantity: "2.000" },
    ]);
    expect((await inTx((tx) => readPartyAllergy(tx, partyId))).ticks).toEqual(ticks);
    const taken = await takeOver(partyId, saved.id, SAM, saved.revision);
    expect(taken.lines).toEqual(saved.lines);
    expect((await inTx((tx) => readPartyAllergy(tx, partyId))).ticks).toEqual(ticks);
    const reduced = await save(v, partyId, SAM, taken.id, taken.revision, [taken.lines[1]!]);
    expect(reduced.lines[0]!.id).toBe(draft.lines[1]!.id);
    expect((await inTx((tx) => readPartyAllergy(tx, partyId))).ticks).toEqual([
      { guestId: allergy.guests[1]!.id, draftLineId: draft.lines[1]!.id, workingLineId: null },
    ]);
  });
});

describe("draft placement persistence", () => {
  it.each(["fire", "new", "join", "after"] as const)(
    "keeps the %s destination through save, replacement, read and takeover",
    async (kind) => {
      const v = await setupVenue();
      const { partyId } = await seated(v);
      const groupId = randomUUID();
      await db.insert(orderGroups).values({
        id: groupId,
        partyId,
        position: 1,
        state: "held",
        submittedBy: ALEX,
      });
      const place = {
        slot: kind === "new" || kind === "after" ? 2 : 0,
        joinGroupId: kind === "join" ? groupId : null,
        afterGroupId: kind === "after" ? groupId : null,
      };
      const sent = {
        ...item(v, "beer"),
        ...place,
        joinGroupId: place.joinGroupId?.toUpperCase() ?? null,
        afterGroupId: place.afterGroupId?.toUpperCase() ?? null,
      };
      const first = await save(v, partyId, ALEX, null, 0, [sent]);
      expect(first.lines).toMatchObject([{ ...place, quantity: "1.000" }]);
      expect(await storedLines(first.id)).toMatchObject([place]);
      const second = await save(v, partyId, ALEX, first.id, first.revision, [
        { ...sent, quantity: "2" },
      ]);
      expect(second.lines).toMatchObject([{ ...place, quantity: "2.000" }]);
      expect((await draftsOf(partyId))[0]!.lines).toEqual(second.lines);
      expect((await takeOver(partyId, second.id, SAM, second.revision)).lines).toEqual(
        second.lines,
      );
    },
  );

  it("keeps identical dishes apart by destination while adding quantities within each destination", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const g1 = randomUUID(),
      g2 = randomUUID();
    await db.insert(orderGroups).values([
      { id: g1, partyId, position: 1, state: "held", submittedBy: ALEX },
      { id: g2, partyId, position: 2, state: "held", submittedBy: ALEX },
    ]);
    const places = [
      { slot: 0, joinGroupId: null, afterGroupId: null },
      { slot: 1, joinGroupId: null, afterGroupId: null },
      { slot: 2, joinGroupId: null, afterGroupId: null },
      { slot: 0, joinGroupId: g1, afterGroupId: null },
      { slot: 0, joinGroupId: g2, afterGroupId: null },
      { slot: 3, joinGroupId: null, afterGroupId: g1 },
      { slot: 4, joinGroupId: null, afterGroupId: g2 },
    ];
    const draft = await save(
      v,
      partyId,
      ALEX,
      null,
      0,
      places.flatMap((place) => [
        { ...item(v, "beer"), ...place },
        { ...item(v, "beer", { quantity: "2" }), ...place },
      ]),
    );
    expect(
      draft.lines.map(({ slot, joinGroupId, afterGroupId, quantity }) => ({
        slot,
        joinGroupId,
        afterGroupId,
        quantity,
      })),
    ).toEqual(places.map((place) => ({ ...place, quantity: "3.000" })));
    expect(await draftsOf(partyId)).toEqual([draft]);
    expect(await storedLines(draft.id)).toMatchObject(places);
  });

  it("saves and reloads a draft slot before an existing held course", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const groupId = randomUUID();
    await db
      .insert(orderGroups)
      .values({ id: groupId, partyId, position: 1, state: "held", submittedBy: ALEX });
    const draft = await save(v, partyId, ALEX, null, 0, [
      { ...item(v, "fish"), slot: 1, beforeGroupId: groupId.toUpperCase() },
    ]);
    expect((await draftsOf(partyId))[0]!.lines).toMatchObject([
      { id: draft.lines[0]!.id, slot: 1, beforeGroupId: groupId },
    ]);
  });

  it("returns explicit Fire-now defaults when a caller leaves the placement fields out", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [
      { menuItemId: v.offer("beer"), quantity: "1" },
    ]);
    expect(draft.lines).toMatchObject([{ slot: 0, joinGroupId: null, afterGroupId: null }]);
    expect((await draftsOf(partyId))[0]!.lines).toEqual(draft.lines);
  });
});

describe("draft placement membership", () => {
  describe.each(["joinGroupId", "afterGroupId"] as const)("%s", (field) => {
    it.each(["foreign", "missing", "fired", "removed"] as const)(
      "refuses a %s target without changing the saved draft or its allergy ticks",
      async (state) => {
        const v = await setupVenue();
        const { partyId } = await seated(v);
        const other = await seated(v, "Table 7");
        const groupId = randomUUID();
        if (state !== "missing") {
          await db.insert(orderGroups).values({
            id: groupId,
            partyId: state === "foreign" ? other.partyId : partyId,
            position: 1,
            state: state === "foreign" ? "held" : state,
            firedAt: state === "fired" ? "2026-10-17T00:00:00.000Z" : null,
            submittedBy: ALEX,
          });
        }
        const draft = await save(v, partyId, ALEX, null, 0, [item(v, "fish")]);
        const allergy = await inTx((tx) =>
          savePartyAllergy(
            tx,
            partyId,
            0,
            {
              answer: "allergies",
              guests: [{ who: "Red coat", allergens: { fish: {} } }],
            },
            ALEX,
          ),
        );
        await inTx((tx) =>
          setAllergyLineTicks(tx, partyId, [
            {
              guestId: allergy.guests[0]!.id,
              draftLineId: draft.lines[0]!.id,
            },
          ]),
        );
        await refusedWritingNothing(
          () =>
            save(v, partyId, ALEX, draft.id, draft.revision, [
              { ...item(v, "beer"), slot: field === "afterGroupId" ? 1 : 0, [field]: groupId },
            ]),
          {
            code: state === "foreign" || state === "missing" ? "group.not_found" : "group.not_held",
            params: { groupId },
          },
        );
      },
    );

    it("keeps a saved target when it fires before the next save and read", async () => {
      const v = await setupVenue();
      const { partyId } = await seated(v);
      const groupId = randomUUID();
      await db
        .insert(orderGroups)
        .values({ id: groupId, partyId, position: 1, state: "held", submittedBy: ALEX });
      const input = {
        ...item(v, "fish"),
        slot: field === "afterGroupId" ? 2 : 0,
        [field]: groupId,
      };
      const draft = await save(v, partyId, ALEX, null, 0, [input]);
      await db
        .update(orderGroups)
        .set({ state: "fired", firedAt: "2026-10-17T00:00:00.000Z" })
        .where(eq(orderGroups.id, groupId));
      await refusedWritingNothing(() => save(v, partyId, ALEX, draft.id, draft.revision, [input]), {
        code: "group.not_held",
        params: { groupId },
      });
      expect(await draftsOf(partyId)).toEqual([draft]);
    });
  });

  it.each([null, "another held group"])("refuses two anchors for one slot (%s)", async (anchor) => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const first = randomUUID(),
      second = randomUUID();
    await db.insert(orderGroups).values(
      [first, second].map((id, index) => ({
        id,
        partyId,
        position: index + 1,
        state: "held" as const,
        submittedBy: ALEX,
      })),
    );
    await refusedWritingNothing(
      () =>
        save(v, partyId, ALEX, null, 0, [
          item(v, "beer", { slot: 1, afterGroupId: first }),
          item(v, "fish", { slot: 1, afterGroupId: anchor === null ? null : second }),
        ]),
      { code: "management.request_invalid", params: { field: "lines.1.slot" } },
    );
  });
});

describe("draft placement input", () => {
  it("reads back a new course's saved timing after it changes", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const initial = await save(v, partyId, ALEX, null, 0, [
      { ...item(v, "fish", { slot: 1 }), releaseOverride: "fire" },
    ]);
    expect((await draftsOf(partyId))[0]!.lines[0]).toMatchObject({ releaseOverride: "fire" });
    await save(v, partyId, ALEX, initial.id, initial.revision, [
      { ...initial.lines[0]!, releaseOverride: "hold" },
    ]);
    expect((await draftsOf(partyId))[0]!.lines[0]).toMatchObject({ releaseOverride: "hold" });
  });

  it.each([
    [0, "hold", "lines.0.releaseOverride"],
    [1, ["hold"], "lines.0.releaseOverride"],
    [1, "hold", "lines.1.slot"],
  ])("refuses an invalid timing choice (%s, %j)", async (slot, releaseOverride, field) => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    await refusedWritingNothing(
      () =>
        save(v, partyId, ALEX, null, 0, [
          { ...item(v, "beer"), slot, releaseOverride },
          { ...item(v, "fish", { slot: 1 }), releaseOverride: "fire" },
        ]),
      { code: "management.request_invalid", params: { field } },
    );
  });

  it.each([null, -1, 0.5, "1", true, [], {}, Number.NaN, Number.POSITIVE_INFINITY])(
    "refuses slot %j before replacing a draft",
    async (slot) => {
      const v = await setupVenue();
      const { partyId } = await seated(v);
      const draft = await save(v, partyId, ALEX, null, 0, [item(v, "fish")]);
      await refusedWritingNothing(
        () => save(v, partyId, ALEX, draft.id, draft.revision, [{ ...item(v, "beer"), slot }]),
        { code: "management.request_invalid", params: { field: "lines.0.slot" } },
      );
    },
  );

  describe.each(["joinGroupId", "afterGroupId"] as const)("%s", (field) => {
    it.each(["not-a-uuid", "", 1, true, [], {}])(
      "refuses %j before replacing a draft",
      async (value) => {
        const v = await setupVenue();
        const { partyId } = await seated(v);
        const draft = await save(v, partyId, ALEX, null, 0, [item(v, "fish")]);
        await refusedWritingNothing(
          () =>
            save(v, partyId, ALEX, draft.id, draft.revision, [
              { ...item(v, "beer"), slot: field === "afterGroupId" ? 1 : 0, [field]: value },
            ]),
          { code: "management.request_invalid", params: { field: `lines.0.${field}` } },
        );
      },
    );
  });

  it("refuses a join in a new-group slot", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    await refusedWritingNothing(
      () =>
        save(v, partyId, ALEX, null, 0, [
          { ...item(v, "beer"), slot: 1, joinGroupId: randomUUID() },
        ]),
      { code: "management.request_invalid", params: { field: "lines.0.slot" } },
    );
  });

  it.each([undefined, 0])(
    "refuses an after-group id without a new-group slot (%j)",
    async (slot) => {
      const v = await setupVenue();
      const { partyId } = await seated(v);
      await refusedWritingNothing(
        () =>
          save(v, partyId, ALEX, null, 0, [
            { ...item(v, "beer"), slot, afterGroupId: randomUUID() },
          ]),
        { code: "management.request_invalid", params: { field: "lines.0.afterGroupId" } },
      );
    },
  );

  it.each([
    ["without a new-group slot", { slot: 0 }],
    ["beside an after-group id", { slot: 1, afterGroupId: randomUUID() }],
  ])("refuses a before-group id %s", async (_name, place) => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    await refusedWritingNothing(
      () =>
        save(v, partyId, ALEX, null, 0, [
          { ...item(v, "beer"), ...place, beforeGroupId: randomUUID() },
        ]),
      { code: "management.request_invalid", params: { field: "lines.0.beforeGroupId" } },
    );
  });

  it.each(["join", "after"] as const)("accepts a held group's UUID for %s", async (kind) => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const groupId = randomUUID();
    await db
      .insert(orderGroups)
      .values({ id: groupId, partyId, position: 1, state: "held", submittedBy: ALEX });
    const place =
      kind === "join"
        ? { slot: 0, joinGroupId: groupId.toUpperCase() }
        : { slot: 2, afterGroupId: groupId.toUpperCase() };
    const draft = await save(v, partyId, ALEX, null, 0, [{ ...item(v, "beer"), ...place }]);
    expect(orders(draft)).toEqual([
      { menuItemId: v.offer("beer"), quantity: "1.000", unavailable: false },
    ]);
    expect(await draftsOf(partyId)).toEqual([draft]);
  });

  it("names the second line's bad placement and keeps the first unsaved", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    await refusedWritingNothing(
      () => save(v, partyId, ALEX, null, 0, [item(v, "beer"), { ...item(v, "fish"), slot: -1 }]),
      { code: "management.request_invalid", params: { field: "lines.1.slot" } },
    );
  });

  it.each([
    {},
    { slot: 0 },
    { slot: 0, joinGroupId: null, afterGroupId: null },
    { slot: 1, joinGroupId: null, afterGroupId: null },
  ])("still saves ordinary lines with placement %j", async (place) => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [{ ...item(v, "beer"), ...place }]);
    expect(orders(draft)).toEqual([
      { menuItemId: v.offer("beer"), quantity: "1.000", unavailable: false },
    ]);
    expect(await draftsOf(partyId)).toEqual([draft]);
  });
});

describe("a refused save writes nothing", () => {
  const cases: [string, (v: Venue) => unknown, string, string][] = [
    ["lines that are not a list", () => "beer", "management.request_invalid", "lines"],
    ["a line that is not an object", () => ["beer"], "management.request_invalid", "lines.0"],
    ["a line that is null", () => [null], "management.request_invalid", "lines.0"],
    [
      "a line naming no menu item",
      (v) => [{ ...item(v, "beer"), menuItemId: undefined }],
      "management.request_invalid",
      "lines.0.menuItemId",
    ],
    [
      "a menu item that is not an id",
      (v) => [item(v, "beer", { menuItemId: "beer" })],
      "management.request_invalid",
      "lines.0.menuItemId",
    ],
    [
      "a zero quantity",
      (v) => [item(v, "beer", { quantity: "0" })],
      "management.request_invalid",
      "lines.0.quantity",
    ],
    [
      "a zero quantity written with places",
      (v) => [item(v, "beer", { quantity: "0.000" })],
      "management.request_invalid",
      "lines.0.quantity",
    ],
    [
      "a negative quantity",
      (v) => [item(v, "beer", { quantity: "-1" })],
      "management.request_invalid",
      "lines.0.quantity",
    ],
    [
      "a quantity with four places",
      (v) => [item(v, "beer", { quantity: "1.0005" })],
      "management.request_invalid",
      "lines.0.quantity",
    ],
    [
      "a quantity with four places, the last a zero",
      (v) => [item(v, "beer", { quantity: "1.5000" })],
      "management.request_invalid",
      "lines.0.quantity",
    ],
    [
      "a quantity sent as a number",
      (v) => [{ ...item(v, "beer"), quantity: 1 }],
      "management.request_invalid",
      "lines.0.quantity",
    ],
    [
      "a quantity in exponent form",
      (v) => [item(v, "beer", { quantity: "1e3" })],
      "management.request_invalid",
      "lines.0.quantity",
    ],
    [
      "a quantity of ten integer digits",
      (v) => [item(v, "beer", { quantity: "1000000000" })],
      "management.request_invalid",
      "lines.0.quantity",
    ],
    [
      "a note that is not text",
      (v) => [{ ...item(v, "beer"), note: 5 }],
      "management.request_invalid",
      "lines.0.note",
    ],
    [
      "a variant that is not an id",
      (v) => [item(v, "wine", { variantId: "glass" })],
      "management.request_invalid",
      "lines.0.variantId",
    ],
    [
      "a menu version that is not an id",
      (v) => [item(v, "beer", { menuVersionId: "7" })],
      "management.request_invalid",
      "lines.0.menuVersionId",
    ],
    [
      "a course that is not an id",
      (v) => [item(v, "beer", { courseId: "mains" })],
      "management.request_invalid",
      "lines.0.courseId",
    ],
    [
      "a no-merge flag that is not true or false",
      (v) => [{ ...item(v, "beer"), noMerge: "yes" }],
      "management.request_invalid",
      "lines.0.noMerge",
    ],
    [
      "an explicit null where the options default only on absence",
      (v) => [{ ...item(v, "beer"), options: null }],
      "options.invalid",
      "optionSelections",
    ],
    [
      "an option without a label",
      (v) => [{ ...item(v, "beer"), options: [{ listId: randomUUID() }] }],
      "options.invalid",
      "labelId",
    ],
    [
      "an option whose label is not an id",
      (v) => [{ ...item(v, "burger"), options: [{ listId: v.rare.listId, labelId: "rare" }] }],
      "options.invalid",
      "labelId",
    ],
    [
      "an extras pick whose product is not an id",
      (v) => [
        {
          ...item(v, "burger"),
          extras: [{ listId: v.sauceListId, picks: [{ productId: "sauce", quantity: 1 }] }],
        },
      ],
      "extras.invalid",
      "productId",
    ],
    [
      "an option that is not an object",
      (v) => [{ ...item(v, "beer"), options: ["rare"] }],
      "options.invalid",
      "optionSelections",
    ],
    [
      "an explicit null where the extras default only on absence",
      (v) => [{ ...item(v, "beer"), extras: null }],
      "extras.invalid",
      "extraSelections",
    ],
    [
      "an extras list whose picks are not a list",
      (v) => [{ ...item(v, "burger"), extras: [{ listId: v.sauceListId, picks: "sauce" }] }],
      "extras.invalid",
      "picks",
    ],
    [
      "an extras answer that is not an object",
      (v) => [{ ...item(v, "burger"), extras: [v.sauceListId] }],
      "extras.invalid",
      "extraSelections",
    ],
    [
      "an extras pick with no product",
      (v) => [
        { ...item(v, "burger"), extras: [{ listId: v.sauceListId, picks: [{ quantity: 1 }] }] },
      ],
      "extras.invalid",
      "productId",
    ],
    [
      "an extras pick that is not an object",
      (v) => [
        { ...item(v, "burger"), extras: [{ listId: v.sauceListId, picks: [v.productId.sauce] }] },
      ],
      "extras.invalid",
      "picks",
    ],
    [
      "an extras pick of none",
      (v) => [
        item(v, "burger", {
          extras: [
            { listId: v.sauceListId, picks: [{ productId: v.productId.sauce, quantity: 0 }] },
          ],
        }),
      ],
      "extras.invalid",
      "quantity",
    ],
    [
      "an extras pick of one and a half",
      (v) => [
        item(v, "burger", {
          extras: [
            { listId: v.sauceListId, picks: [{ productId: v.productId.sauce, quantity: 1.5 }] },
          ],
        }),
      ],
      "extras.invalid",
      "quantity",
    ],
    [
      "an option whose list is not an id",
      (v) => [{ ...item(v, "burger"), options: [{ listId: "doneness", labelId: v.rare.labelId }] }],
      "options.invalid",
      "listId",
    ],
    [
      "an option carrying a field an answer does not have",
      (v) => [{ ...item(v, "burger"), options: [{ ...v.rare, colour: "red" }] }],
      "options.invalid",
      "optionSelections.colour",
    ],
    [
      "an extras list that is not an id",
      (v) => [
        {
          ...item(v, "burger"),
          extras: [{ listId: "sauces", picks: [{ productId: v.productId.sauce, quantity: 1 }] }],
        },
      ],
      "extras.invalid",
      "listId",
    ],
    [
      "an extras pick carrying a field a pick does not have",
      (v) => [
        {
          ...item(v, "burger"),
          extras: [
            {
              listId: v.sauceListId,
              picks: [{ productId: v.productId.sauce, quantity: 1, price: "0.00" }],
            },
          ],
        },
      ],
      "extras.invalid",
      "picks.price",
    ],
    [
      "an extras pick above the largest count a list can allow",
      (v) => [
        item(v, "burger", {
          extras: [
            {
              listId: v.sauceListId,
              picks: [{ productId: v.productId.sauce, quantity: 2147483648 }],
            },
          ],
        }),
      ],
      "extras.invalid",
      "quantity",
    ],
    [
      "a bad second line after a good first",
      (v) => [item(v, "beer"), item(v, "beer", { quantity: "0" })],
      "management.request_invalid",
      "lines.1.quantity",
    ],
  ];

  it.each(cases)("refuses %s", async (_name, lines, code, field) => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "fish")]);
    const before = await storedLines(draft.id);
    const refused = lines(v);
    await expect(
      inTx((tx) =>
        saveDraft(tx, partyId, ALEX, {
          billId: draft.billId,
          draftId: draft.id,
          revision: 0,
          lines: refused as LineInput[],
        }),
      ),
    ).rejects.toMatchObject({ code, params: { field } });
    expect(await storedLines(draft.id)).toEqual(before);
    expect(await draftRow(draft.id)).toMatchObject({ revision: 0 });
  });

  it("refuses a note over the length limit with the basket's own code", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "fish")]);
    const before = await storedLines(draft.id);
    await expect(
      save(v, partyId, ALEX, draft.id, 0, [item(v, "beer", { note: "x".repeat(201) })]),
    ).rejects.toMatchObject({ code: "working_order.note_too_long" });
    expect(await storedLines(draft.id)).toEqual(before);
  });

  it("refuses a course that does not exist with course.not_found", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "fish")]);
    const before = await storedLines(draft.id);
    const courseId = randomUUID();
    await expect(
      save(v, partyId, ALEX, draft.id, 0, [item(v, "beer", { courseId })]),
    ).rejects.toMatchObject({ code: "course.not_found", params: { courseId } });
    expect(await storedLines(draft.id)).toEqual(before);
    expect(await draftRow(draft.id)).toMatchObject({ revision: 0 });
  });

  it("a draft keeps its Fire now course choice after the course is removed from choices", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    await save(v, partyId, ALEX, null, 0, [item(v, "beer", { courseId: v.courseId })]);
    await inTx(async (tx) => {
      await tx
        .update(kitchenCourses)
        .set({ heldUntilFired: false })
        .where(eq(kitchenCourses.id, v.courseId));
      await deleteCourse(tx, v.courseId);
    });
    const [draft] = await draftsOf(partyId);
    expect(draft!.lines[0]!.course).toMatchObject({ id: v.courseId, fireNowZoneIds: [v.zoneId] });
  });

  it("reads authoritative retained course metadata and ignores spoofed read metadata on new selections", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "beer", { courseId: v.courseId }),
    ]);
    const [course] = await db
      .select({
        id: kitchenCourses.id,
        name: kitchenCourses.name,
        displayOrder: kitchenCourses.displayOrder,
      })
      .from(kitchenCourses)
      .where(eq(kitchenCourses.id, v.courseId));
    await inTx((tx) => deleteCourse(tx, v.courseId));
    const [retained] = await draftsOf(partyId);
    expect(retained!.lines[0]).toEqual({
      ...draft.lines[0],
      course: { ...course, fireNowZoneIds: [] },
    });
    await refusedWritingNothing(
      () =>
        saveOnSeparateBill(v, partyId, SAM, null, 0, [
          { ...item(v, "beer", { courseId: v.courseId }), course },
        ]),
      { code: "course.not_found", params: { courseId: v.courseId } },
    );
  });

  it("refuses a fresh selection of an inactive course without writing anything", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    await db.update(kitchenCourses).set({ active: false }).where(eq(kitchenCourses.id, v.courseId));

    await refusedWritingNothing(
      () => save(v, partyId, ALEX, null, 0, [item(v, "beer", { courseId: v.courseId })]),
      { code: "course.not_found", params: { courseId: v.courseId } },
    );
  });

  it("refuses a line ordering a product not sold separately on its own", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "fish")]);
    await sauceNotSoldSeparately(v);
    await refusedWritingNothing(
      () => save(v, partyId, ALEX, draft.id, 0, [item(v, "fish"), item(v, "sauce")]),
      { code: "product.not_sold_separately", params: { productId: v.productId.sauce } },
    );
  });

  it("saves a product not sold separately as an extra on another dish", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    await sauceNotSoldSeparately(v);
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "burger", { extras: withSauce(v), options: [v.rare] }),
    ]);
    expect(draft.lines.map((line) => line.unavailable)).toEqual([false]);
  });

  it("creates no draft when the first save is refused", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    await expect(
      save(v, partyId, ALEX, null, 0, [item(v, "beer", { quantity: "0" })]),
    ).rejects.toMatchObject({ code: "management.request_invalid" });
    expect(await db.select().from(orderDrafts).where(eq(orderDrafts.partyId, partyId))).toEqual([]);
  });
});

describe("taking over a draft (D5, spec §2)", () => {
  it("gives Sam Alex's Beer, adds Sam's Beer into it, and refuses Alex's next save", async () => {
    const v = await setupVenue();
    const table4 = await seated(v);
    const alex = await save(v, table4.partyId, ALEX, null, 0, [item(v, "beer")]);

    const taken = await takeOver(table4.partyId, alex.id, SAM, 0);
    expect(taken).toMatchObject({ id: alex.id, ownerId: SAM, ownerName: "Sam", revision: 1 });
    expect(taken.lines).toEqual(alex.lines);

    const sams = await save(v, table4.partyId, SAM, alex.id, 1, [...taken.lines, item(v, "beer")]);
    expect(sams).toMatchObject({ id: alex.id, ownerId: SAM, revision: 2 });
    expect(orders(sams)).toEqual([
      { menuItemId: v.offer("beer"), quantity: "2.000", unavailable: false },
    ]);

    await expect(save(v, table4.partyId, ALEX, alex.id, 2, [])).rejects.toMatchObject({
      code: "draft.taken_over",
      params: { draftId: alex.id, ownerId: SAM, ownerName: "Sam" },
    });
    expect(await eventsOf(alex.id)).toEqual([
      { kind: "draft.created", fromPerson: null, toPerson: ALEX, actorId: ALEX, detail: {} },
      { kind: "draft.taken_over", fromPerson: ALEX, toPerson: SAM, actorId: SAM, detail: {} },
    ]);
    expect(await unsentDraftsAt(table4.tableId)).toEqual([
      {
        billId: alex.billId,
        billNumber: 1,
        ownerId: SAM,
        ownerName: "Sam",
        savedAt: await savedAtOf(alex.id),
        lineCount: 1,
        dishCount: 2,
      },
    ]);
  });

  it("answers draft.out_of_date, writing nothing, to a takeover from a stale revision", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const first = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    const second = await save(v, partyId, ALEX, first.id, 0, [item(v, "fish")]);
    await expect(takeOver(partyId, first.id, SAM, 0)).rejects.toMatchObject({
      code: "draft.out_of_date",
      params: { draftId: first.id, revision: 1 },
    });
    expect(await draftsOf(partyId)).toEqual([second]);
    expect(await eventsOf(first.id)).toHaveLength(1);
  });

  it("answers draft.not_found for an unknown draft and draft.out_of_date for a closed one", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const unknown = randomUUID();
    await expect(takeOver(partyId, unknown, SAM, 0)).rejects.toMatchObject({
      code: "draft.not_found",
      params: { draftId: unknown },
    });
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    await db.update(orderDrafts).set({ state: "submitted" }).where(eq(orderDrafts.id, draft.id));
    await expect(takeOver(partyId, draft.id, SAM, 0)).rejects.toMatchObject({
      code: "draft.out_of_date",
      params: {
        billId: draft.billId,
        draftId: null,
        revision: null,
        edit: await inTx((tx) => readBillEditState(tx, draft.billId)),
      },
    });
    await db.update(orderDrafts).set({ state: "discarded" }).where(eq(orderDrafts.id, draft.id));
    await expect(takeOver(partyId, draft.id, SAM, 0)).rejects.toMatchObject({
      code: "draft.out_of_date",
      params: {
        billId: draft.billId,
        draftId: null,
        revision: null,
        edit: await inTx((tx) => readBillEditState(tx, draft.billId)),
      },
    });
    expect(await draftRow(draft.id)).toMatchObject({ ownerId: ALEX, revision: 0 });
    expect(await eventsOf(draft.id)).toHaveLength(1);
  });

  it("answers party.not_open to a takeover on a party that is not open", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    await db
      .update(parties)
      .set({ state: "closed", closedAt: new Date().toISOString() })
      .where(eq(parties.id, partyId));
    await expect(takeOver(partyId, draft.id, SAM, 0)).rejects.toMatchObject({
      code: "party.not_open",
      params: { partyId },
    });
    expect(await draftRow(draft.id)).toMatchObject({ ownerId: ALEX, revision: 0 });
  });

  it("compares a same-person takeover before its no-op and retains the current draft", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const first = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    const draft = await save(v, partyId, ALEX, first.id, 0, [item(v, "fish")]);
    await refusedWritingNothing(() => takeOver(partyId, draft.id, ALEX, 0), {
      code: "draft.out_of_date",
      params: { draftId: draft.id, revision: 1 },
    });
    expect(await takeOver(partyId, draft.id, ALEX, 1)).toEqual(draft);
    expect(await draftRow(draft.id)).toMatchObject({ revision: 1, ownerId: ALEX });
    expect(await eventsOf(draft.id)).toHaveLength(1);
  });

  it("takes a bill in place while preserving the taker's own bill and its quantities", async () => {
    const v = await setupVenue();
    const table4 = await seated(v);
    const alex = await save(v, table4.partyId, ALEX, null, 0, [item(v, "beer"), item(v, "burger")]);
    const sam = await saveOnSeparateBill(v, table4.partyId, SAM, null, 0, [
      item(v, "fish"),
      item(v, "beer", { quantity: "2" }),
    ]);
    const alexRows = await storedLines(alex.id);
    const samRows = await storedLines(sam.id);
    const taken = await takeOver(table4.partyId, alex.id, SAM, 0);
    expect(taken).toMatchObject({ id: alex.id, ownerId: SAM, ownerName: "Sam", revision: 1 });
    expect(orders(taken)).toEqual(orders(alex));
    expect(taken.lines.map((line) => line.id)).toEqual(alex.lines.map((line) => line.id));
    expect(await storedLines(alex.id)).toEqual(alexRows);
    expect(await storedLines(sam.id)).toEqual(samRows);
    expect(await draftsOf(table4.partyId)).toEqual([taken, sam]);
    expect(await draftRow(alex.id)).toMatchObject({ state: "open", ownerId: SAM, revision: 1 });
    expect(await eventsOf(alex.id)).toEqual([
      { kind: "draft.created", fromPerson: null, toPerson: ALEX, actorId: ALEX, detail: {} },
      { kind: "draft.taken_over", fromPerson: ALEX, toPerson: SAM, actorId: SAM, detail: {} },
    ]);
    expect(await unsentDraftsAt(table4.tableId)).toEqual([
      {
        billId: alex.billId,
        billNumber: 1,
        ownerId: SAM,
        ownerName: "Sam",
        savedAt: await savedAtOf(alex.id),
        lineCount: 2,
        dishCount: 2,
      },
      {
        billId: sam.billId,
        billNumber: 2,
        ownerId: SAM,
        ownerName: "Sam",
        savedAt: await savedAtOf(sam.id),
        lineCount: 2,
        dishCount: 3,
      },
    ]);
    await refusedWritingNothing(() => save(v, table4.partyId, ALEX, alex.id, 1, []), {
      code: "draft.taken_over",
      params: { draftId: alex.id, ownerId: SAM },
    });
  });
});

describe("taking over arranged draft lines", () => {
  it("keeps both bills' identical dishes, separate groups and quantities unchanged", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const sam = await saveOnSeparateBill(v, partyId, SAM, null, 0, [
      item(v, "beer", { slot: 1 }),
      item(v, "fish", { slot: 3 }),
    ]);
    const alex = await save(v, partyId, ALEX, null, 0, [
      item(v, "beer", { slot: 1 }),
      item(v, "fish", { slot: 3 }),
    ]);

    const taken = await takeOver(partyId, alex.id, SAM, alex.revision);

    expect(taken.lines).toEqual(alex.lines);
    expect(
      (await storedLines(alex.id)).map(({ id, position, slot }) => ({ id, position, slot })),
    ).toEqual([
      { id: alex.lines[0]!.id, position: 1, slot: 1 },
      { id: alex.lines[1]!.id, position: 2, slot: 3 },
    ]);
    expect(
      (await storedLines(sam.id)).map(({ id, position, slot }) => ({ id, position, slot })),
    ).toEqual([
      { id: sam.lines[0]!.id, position: 1, slot: 1 },
      { id: sam.lines[1]!.id, position: 2, slot: 3 },
    ]);
    expect(await draftsOf(partyId)).toEqual([sam, taken]);
  });

  it("retains each bill's held anchors and slot numbers in place", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const first = randomUUID(),
      second = randomUUID();
    await db.insert(orderGroups).values(
      [first, second].map((id, index) => ({
        id,
        partyId,
        position: index + 1,
        state: "held" as const,
        submittedBy: ALEX,
      })),
    );
    const sam = await saveOnSeparateBill(v, partyId, SAM, null, 0, [
      item(v, "beer", { slot: 2, afterGroupId: first }),
    ]);
    const alex = await save(v, partyId, ALEX, null, 0, [
      item(v, "fish", { slot: 2, afterGroupId: second }),
      item(v, "burger", { slot: 2, afterGroupId: second }),
    ]);

    const taken = await takeOver(partyId, alex.id, SAM, alex.revision);

    expect(taken.lines).toEqual(alex.lines);
    expect(await draftsOf(partyId)).toEqual([sam, taken]);
  });

  it("keeps Fire-now, held joins and new-group slots unchanged on both bills", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const groupId = randomUUID();
    await db
      .insert(orderGroups)
      .values({ id: groupId, partyId, position: 1, state: "held", submittedBy: ALEX });
    const sam = await saveOnSeparateBill(v, partyId, SAM, null, 0, [
      item(v, "beer", { slot: 2 }),
      item(v, "wine", { variantId: v.glass }),
      item(v, "fish", { joinGroupId: groupId }),
    ]);
    const alex = await save(v, partyId, ALEX, null, 0, [
      item(v, "beer", { slot: 1 }),
      item(v, "wine", { variantId: v.glass, quantity: "2" }),
      item(v, "fish", { joinGroupId: groupId, quantity: "3" }),
    ]);

    const taken = await takeOver(partyId, alex.id, SAM, alex.revision);

    expect(taken.lines).toEqual(alex.lines);
    expect(await draftsOf(partyId)).toEqual([sam, taken]);
    expect((await storedLines(alex.id)).map((row) => [row.id, row.slot, row.joinGroupId])).toEqual(
      alex.lines.map((line) => [line.id, line.slot, line.joinGroupId]),
    );
  });

  it("keeps the allergy tick and slot on an in-place transferred line", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const sam = await saveOnSeparateBill(v, partyId, SAM, null, 0, [item(v, "fish", { slot: 1 })]);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "fish", { slot: 1 })]);
    const allergy = await inTx((tx) =>
      savePartyAllergy(
        tx,
        partyId,
        0,
        {
          answer: "allergies",
          guests: [{ who: "Red coat", allergens: { fish: {} } }],
        },
        ALEX,
      ),
    );
    await inTx((tx) =>
      setAllergyLineTicks(tx, partyId, [
        {
          guestId: allergy.guests[0]!.id,
          draftLineId: alex.lines[0]!.id,
        },
      ]),
    );
    const before = await inTx((tx) => readPartyAllergy(tx, partyId));

    const taken = await takeOver(partyId, alex.id, SAM, alex.revision);

    expect(taken.lines).toEqual(alex.lines);
    expect(await draftsOf(partyId)).toEqual([sam, taken]);
    expect(await inTx((tx) => readPartyAllergy(tx, partyId))).toEqual(before);
    expect(await storedLines(alex.id)).toMatchObject([{ id: alex.lines[0]!.id, slot: 1 }]);
  });
});

describe("who a draft was taken over from", () => {
  it("names no one on a draft never taken over, on a read, a save and a submission's rest", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer"), item(v, "fish")]);
    expect(draft.takenOverFrom).toBeNull();
    expect((await draftsOf(partyId)).map((read) => read.takenOverFrom)).toEqual([null]);
    const { draft: rest } = await submit(v, partyId, draft, ALEX, [
      { lineIds: [draft.lines[0]!.id], release: "fire" },
    ]);
    expect(rest!.takenOverFrom).toBeNull();
  });

  it("names Alex once Sam takes Alex's draft, on the takeover, a read, Sam's save and a submission's rest", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer"), item(v, "fish")]);
    const fromAlex = { personId: ALEX, name: "Alex" };

    const taken = await takeOver(partyId, alex.id, SAM, 0);
    expect(taken.takenOverFrom).toEqual(fromAlex);
    expect((await draftsOf(partyId)).map((read) => read.takenOverFrom)).toEqual([fromAlex]);
    const sams = await save(v, partyId, SAM, alex.id, 1, taken.lines);
    expect(sams.takenOverFrom).toEqual(fromAlex);
    const { draft: rest } = await submit(v, partyId, sams, SAM, [
      { lineIds: [sams.lines[0]!.id], release: "fire" },
    ]);
    expect(rest!.takenOverFrom).toEqual(fromAlex);
  });

  it("names Sam once Alex takes it back, even when the clock stepped back between the two", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-09-28T12:00:00.500Z"));
      await takeOver(partyId, alex.id, SAM, 0);
      vi.setSystemTime(new Date("2026-09-28T12:00:00.100Z"));
      const back = await takeOver(partyId, alex.id, ALEX, 1);
      expect(back).toMatchObject({ ownerId: ALEX, takenOverFrom: { personId: SAM, name: "Sam" } });
    } finally {
      vi.useRealTimers();
    }
    expect((await draftsOf(partyId)).map((read) => read.takenOverFrom)).toEqual([
      { personId: SAM, name: "Sam" },
    ]);
  });

  it("names each draft's own taker in one read of several drafts", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    const nora = randomUUID();
    await seedPersons(db, { id: nora, displayName: "Nora" });
    const noras = await saveOnSeparateBill(v, partyId, nora, null, 0, [item(v, "fish")]);
    const mia = randomUUID();
    await seedPersons(db, { id: mia, displayName: "Mia" });
    await saveOnSeparateBill(v, partyId, mia, null, 0, [item(v, "wine", { variantId: v.glass })]);
    await takeOver(partyId, alex.id, SAM, 0);
    await takeOver(partyId, noras.id, ALEX, 0);

    const read = byOwner(await draftsOf(partyId));
    expect(read.map(({ ownerId, takenOverFrom }) => ({ ownerId, takenOverFrom }))).toEqual([
      { ownerId: ALEX, takenOverFrom: { personId: nora, name: "Nora" } },
      { ownerId: mia, takenOverFrom: null },
      { ownerId: SAM, takenOverFrom: { personId: ALEX, name: "Alex" } },
    ]);
  });

  it("names the previous editor on the transferred bill and leaves the other bill unnamed", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    const sam = await saveOnSeparateBill(v, partyId, SAM, null, 0, [item(v, "fish")]);

    const merged = await takeOver(partyId, alex.id, SAM, 0);
    expect(merged).toMatchObject({ id: alex.id, takenOverFrom: { personId: ALEX, name: "Alex" } });
    expect(await draftsOf(partyId)).toEqual([merged, sam]);
  });
});

describe("unavailable lines (spec §10)", () => {
  it("marks a line whose dish sells out, clears the mark when it returns, and never rewrites the line", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer"), item(v, "burger")]);
    const stored = await storedLines(draft.id);

    await db.run(sql`update products set available = 0 where id = ${v.productId.burger}`);
    const [soldOut] = await draftsOf(partyId);
    expect(orders(soldOut!)).toEqual([
      { menuItemId: v.offer("beer"), quantity: "1.000", unavailable: false },
      { menuItemId: v.offer("burger"), quantity: "1.000", unavailable: true },
    ]);
    expect(soldOut!.revision).toBe(0);
    expect(await storedLines(draft.id)).toEqual(stored);

    await db.run(sql`update products set available = 1 where id = ${v.productId.burger}`);
    expect(await draftsOf(partyId)).toEqual([draft]);
    expect(await storedLines(draft.id)).toEqual(stored);
  });

  // A draft saved while the product sold on its own keeps the line; a republish that stops that marks
  // it, and sending it is refused.
  it("marks a line whose product the menu republishes as not sold separately, and refuses sending it", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer"), item(v, "sauce")]);
    await sauceNotSoldSeparately(v);
    const [marked] = await draftsOf(partyId);
    expect(orders(marked!)).toEqual([
      { menuItemId: v.offer("beer"), quantity: "1.000", unavailable: false },
      { menuItemId: v.offer("sauce"), quantity: "1.000", unavailable: true },
    ]);
    await refusedWritingNothing(
      () => submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "fire" }]),
      { code: "product.not_sold_separately", params: { productId: v.productId.sauce } },
    );
  });

  it.each([
    { precision: 0, measure: true },
    { precision: 2, measure: false },
  ])(
    "marks an extras pick on a measured dish before pricing (%j), retaining valid options",
    async (unitInput) => {
      const v = await setupVenue();
      const { partyId } = await seated(v);
      const ordinary = await save(v, partyId, ALEX, null, 0, [
        item(v, "burger", { extras: withSauce(v), options: [v.rare] }),
      ]);
      expect(ordinary.lines[0]!.unavailable).toBe(false);
      await inTx(async (tx) => {
        const unit = await createUnit(
          tx,
          {
            staffName: "Measure",
            staffAbbreviation: "m",
            name: {},
            abbreviation: {},
            ...unitInput,
          },
          LOCALE,
        );
        await assignProductUnit(tx, v.productId.burger, unit.id);
        await publishWorkingMenu(tx, v.menuId);
      });
      const saved = await save(v, partyId, ALEX, ordinary.id, ordinary.revision, [
        item(v, "burger", { extras: withSauce(v), options: [v.rare] }),
        item(v, "burger", { options: [v.well] }),
      ]);
      expect(saved.lines.map((line) => line.unavailable)).toEqual([true, false]);
    },
  );

  it("marks a line whose extras pick sells out", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const sauce = [
      { listId: v.sauceListId, picks: [{ productId: v.productId.sauce, quantity: 1 }] },
    ];
    await save(v, partyId, ALEX, null, 0, [item(v, "burger", { extras: sauce })]);
    expect((await draftsOf(partyId))[0]!.lines[0]!.unavailable).toBe(false);

    await db.run(sql`update products set available = 0 where id = ${v.productId.sauce}`);
    expect((await draftsOf(partyId))[0]!.lines[0]!.unavailable).toBe(true);
  });

  it("marks a line whose chosen option label is withdrawn, clears the mark when it returns, and never rewrites the line", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const sauce = [
      { listId: v.sauceListId, picks: [{ productId: v.productId.sauce, quantity: 1 }] },
    ];
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "burger", { options: [v.rare], extras: sauce }),
      item(v, "burger", { options: [v.well] }),
    ]);
    expect(draft.lines.map((line) => line.unavailable)).toEqual([false, false]);
    const stored = await storedLines(draft.id);

    await db.run(sql`update option_labels set available = 0 where id = ${v.rare.labelId}`);
    expect((await draftsOf(partyId))[0]!.lines.map((line) => line.unavailable)).toEqual([
      true,
      false,
    ]);
    expect(await storedLines(draft.id)).toEqual(stored);

    await db.run(sql`update option_labels set available = 1 where id = ${v.rare.labelId}`);
    expect(await draftsOf(partyId)).toEqual([draft]);
    expect(await storedLines(draft.id)).toEqual(stored);
  });

  const refusedAtPricing: [string, (v: Venue) => Promise<LineInput>, string][] = [
    [
      "a sold-out dish",
      async (v) => {
        await db.run(sql`update products set available = 0 where id = ${v.productId.burger}`);
        return item(v, "burger");
      },
      "product.unavailable",
    ],
    [
      "a sold-out variant",
      async (v) => item(v, "wine", { variantId: v.bottle }),
      "product.variant_unavailable",
    ],
    [
      "a sold-out extras pick",
      async (v) => {
        await db.run(sql`update products set available = 0 where id = ${v.productId.sauce}`);
        return item(v, "burger", {
          options: [v.rare],
          extras: [
            { listId: v.sauceListId, picks: [{ productId: v.productId.sauce, quantity: 1 }] },
          ],
        });
      },
      "extras.invalid",
    ],
    [
      "a withdrawn option label",
      async (v) => {
        await db.run(sql`update option_labels set available = 0 where id = ${v.rare.labelId}`);
        return item(v, "burger", { options: [v.rare] });
      },
      "options.label_required",
    ],
    ["a menu item the zone does not offer", beerFromAnotherMenu, "service_zone.offer_not_allowed"],
  ];

  it("sends the same kinds of line when nothing is withdrawn (the control for the cases below)", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const sauce = [
      { listId: v.sauceListId, picks: [{ productId: v.productId.sauce, quantity: 1 }] },
    ];
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "burger", { options: [v.rare], extras: sauce }),
      item(v, "wine", { variantId: v.glass }),
    ]);
    expect(draft.lines.map((line) => line.unavailable)).toEqual([false, false]);
    const submitted = await inTx(async (tx) =>
      submitGroups(tx, v.cfg, partyId, {
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevision(partyId),
        operatorId: ALEX,
        groups: [
          {
            lines: [
              { menuItemId: v.offer("burger"), quantity: "1", options: [v.rare], extras: sauce },
              { menuItemId: v.offer("wine"), quantity: "1", variantId: v.glass },
            ],
            release: "hold",
          },
        ],
      }),
    );
    expect(submitted.groups).toHaveLength(1);
  });

  it.each(refusedAtPricing)(
    "marks %s, which pricing refuses when the line is sent",
    async (_name, prepare, code) => {
      const v = await setupVenue();
      const { partyId } = await seated(v);
      const line = await prepare(v);
      await save(v, partyId, ALEX, null, 0, [line]);
      expect((await draftsOf(partyId))[0]!.lines[0]!.unavailable).toBe(true);
      await expect(
        inTx(async (tx) =>
          submitGroups(tx, v.cfg, partyId, {
            submissionId: randomUUID(),
            expectedPartyRevision: await partyRevision(partyId),
            operatorId: ALEX,
            groups: [
              {
                lines: [
                  {
                    menuItemId: line.menuItemId,
                    quantity: line.quantity,
                    options: line.options,
                    extras: line.extras,
                    ...(line.variantId === null ? {} : { variantId: line.variantId }),
                  },
                ],
                release: "hold",
              },
            ],
          }),
        ),
      ).rejects.toMatchObject({ code });
    },
  );

  it("marks a line answering an options list its dish does not carry, or with a label the list does not hold", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    await save(v, partyId, ALEX, null, 0, [
      item(v, "beer", { options: [v.rare] }),
      item(v, "burger", { options: [{ listId: v.rare.listId, labelId: randomUUID() }] }),
    ]);
    expect((await draftsOf(partyId))[0]!.lines.map((line) => line.unavailable)).toEqual([
      true,
      true,
    ]);
  });

  it("marks a line whose pick names a product the list does not offer", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const beerAsSauce = [
      { listId: v.sauceListId, picks: [{ productId: v.productId.beer, quantity: 1 }] },
    ];
    await save(v, partyId, ALEX, null, 0, [item(v, "burger", { extras: beerAsSauce })]);
    expect((await draftsOf(partyId))[0]!.lines[0]!.unavailable).toBe(true);
  });

  it("marks a line naming a sold-out or unknown variant, and not an Available one", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    await save(v, partyId, ALEX, null, 0, [
      item(v, "wine", { variantId: v.glass }),
      item(v, "wine", { variantId: v.bottle }),
      item(v, "wine", { variantId: randomUUID() }),
    ]);
    expect((await draftsOf(partyId))[0]!.lines.map((line) => line.unavailable)).toEqual([
      false,
      true,
      true,
    ]);
  });

  it("marks a line naming a menu item the zone does not offer", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    await save(v, partyId, ALEX, null, 0, [await beerFromAnotherMenu(v)]);
    expect((await draftsOf(partyId))[0]!.lines[0]!.unavailable).toBe(true);
  });

  it("reads no drafts on a party that has none, open or not", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    expect(await draftsOf(partyId)).toEqual([]);
    expect(await draftsOf(randomUUID())).toEqual([]);
  });
});

describe("navigation sends nothing", () => {
  it("creates no group, ticket or charge, records only the takeover replay and leaves the party revision alone", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const revision = await partyRevision(partyId);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer"), item(v, "burger")]);
    await save(v, partyId, ALEX, alex.id, 0, [item(v, "beer", { quantity: "3" })]);
    await saveOnSeparateBill(v, partyId, SAM, null, 0, [item(v, "fish")]);
    await takeOver(partyId, alex.id, SAM, 1);

    expect(await partyRevision(partyId)).toBe(revision);
    expect(await db.select().from(orderGroups).where(eq(orderGroups.partyId, partyId))).toEqual([]);
    expect(
      await db.select().from(workingOrderLines).where(eq(workingOrderLines.workingOrderId, tabId)),
    ).toEqual([]);
    expect(await ticketItemsWithBill(db)).toEqual([]);
    expect(await db.select().from(serviceCommands)).toMatchObject([{ kind: "draft.take-over" }]);
  });
});

interface SubmitOptions {
  submissionId?: string;
  draftRevision?: number;
  partyRevision?: number;
  joinGroupId?: string;
  expectedEdit?: Awaited<ReturnType<typeof expectedDraftEditForTest>>;
}

async function submit(
  v: Venue,
  partyId: string,
  draft: { id: string; revision: number },
  operatorId: string,
  groups: { lineIds: string[]; release: GroupRelease }[],
  opts: SubmitOptions = {},
) {
  const expectedPartyRevision = opts.partyRevision ?? (await partyRevision(partyId));
  return inTx(async (tx) =>
    submitDraft(tx, v.cfg, partyId, draft.id, {
      operatorId,
      submissionId: opts.submissionId ?? randomUUID(),
      expectedEdit:
        opts.expectedEdit ??
        (await expectedDraftEditForTest(tx, {
          id: draft.id,
          revision: opts.draftRevision ?? draft.revision,
        })),
      draftRevision: opts.draftRevision ?? draft.revision,
      expectedPartyRevision,
      groups,
      ...(opts.joinGroupId === undefined ? {} : { joinGroupId: opts.joinGroupId }),
    }),
  );
}

const lineIds = (draft: Draft) => draft.lines.map((line) => line.id);

describe("when a bill ordered during a period", () => {
  const at = (time: string) => vi.setSystemTime(new Date(`2026-10-05T${time}:00+02:00`));
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function timetable() {
    at("10:00");
    const v = await setupVenue();
    const { departmentId } = await inTx((tx) => VENUE_SERVICE.resolveZoneContext(tx, v.zoneId));
    const [lunch, dinner] = await inTx(async (tx) => {
      const period = (name: string) =>
        saveMenuPeriod(tx, departmentId, { name, menuId: v.menuId, staffMenuIds: [] });
      const lunch = await period("Lunch");
      const dinner = await period("Dinner");
      await replaceMenuWeek(
        tx,
        departmentId,
        Array.from({ length: 7 }, (_, weekday) => ({
          weekday,
          slots: [
            { periodId: lunch.id, startsAt: "12:00", endsAt: "15:00" },
            { periodId: dinner.id, startsAt: "15:00", endsAt: "23:00" },
          ],
        })),
        new Date(),
        await readBusinessDayScheduleRevision(tx),
      );
      return [lunch.id, dinner.id];
    });
    return {
      v,
      lunch: JSON.stringify([departmentId, "2026-10-05", lunch, "12:00"]),
      dinner: JSON.stringify([departmentId, "2026-10-05", dinner, "15:00"]),
    };
  }

  async function orderedDuring(billId: string) {
    const rows = await db
      .select({ key: billOrderedPeriods.occurrenceKey })
      .from(billOrderedPeriods)
      .where(eq(billOrderedPeriods.billId, billId))
      .orderBy(billOrderedPeriods.occurrenceKey);
    return rows.map(({ key }) => key);
  }

  it("keeps the first add when identical draft lines merge before a held dish is placed", async () => {
    const { v, lunch } = await timetable();
    at("14:58");
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    at("15:05");
    const later = await saveOnSeparateBill(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    const revision = await partyRevision(partyId);
    await inTx((tx) =>
      mergeBills(tx, v.cfg, later.billId, draft.billId, {
        operatorId: ALEX,
        expectedPartyRevision: revision,
      }),
    );
    const [combined] = await draftsOf(partyId);
    const edited = await save(v, partyId, ALEX, combined!.id, combined!.revision, combined!.lines);
    const { destination, billId } = await inTx(async (tx) =>
      splitDraft(tx, v.cfg, partyId, edited.id, {
        expectedEdit: await expectedDraftEditForTest(tx, edited),
        expectedPartyRevision: await partyRevision(partyId),
        operatorId: ALEX,
        submissionId: randomUUID(),
        lineIds: lineIds(edited),
      }),
    );
    const split = destination.draft!;
    await submit(v, partyId, split, ALEX, [{ lineIds: lineIds(split), release: "hold" }]);
    expect(await orderedDuring(billId)).toEqual([lunch]);
  });

  it("uses the direct order's time even though the party was seated during Lunch", async () => {
    const { v, dinner } = await timetable();
    at("14:55");
    const { partyId, tabId } = await seated(v);
    expect(await orderedDuring(tabId)).toEqual([]);
    at("15:02");
    await inTx((tx) =>
      submitGroups(tx, v.cfg, partyId, {
        submissionId: randomUUID(),
        expectedPartyRevision: 0,
        operatorId: ALEX,
        groups: [{ release: "fire", lines: [{ menuItemId: v.offer("beer"), quantity: "1" }] }],
      }),
    );
    expect(await orderedDuring(tabId)).toEqual([dinner]);
  });

  it("uses Place time when the draft was saved before any period was running", async () => {
    const { v, lunch } = await timetable();
    at("11:58");
    const { partyId, tabId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    at("12:10");
    await submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "fire" }]);
    expect(await orderedDuring(tabId)).toEqual([lunch]);
  });

  it("carries Lunch through reopen, split and merge even after the dish is cancelled", async () => {
    const { v, lunch } = await timetable();
    at("14:59");
    const { partyId, tabId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    await submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "fire" }]);
    const [beer] = await tabLines(partyId);
    at("15:05");
    const { tabId: reopened } = await seated(v, "Another table");
    await inTx((tx) => copyBillDishes(tx, tabId, reopened));
    expect(await orderedDuring(reopened)).toEqual([lunch]);
    const command = { expectedPartyRevision: await partyRevision(partyId), operatorId: ALEX };
    const { billId } = await inTx((tx) =>
      splitBill(tx, v.cfg, tabId, [{ lineNo: beer!.lineNo }], command),
    );
    const [moved] = (await tabLines(partyId)).filter((line) => line.workingOrderId === billId);
    await inTx((tx) => cancelItemForTest(tx, v.cfg, billId, moved!.lineNo, "1", ALEX));
    expect(await tabLines(partyId)).toEqual([]);
    expect(await orderedDuring(billId)).toEqual([lunch]);

    const receiving = await inTx((tx) => insertPartyBill(tx, v.cfg, partyId));
    const revision = await partyRevision(partyId);
    await inTx((tx) =>
      mergeBills(tx, v.cfg, receiving, billId, {
        operatorId: ALEX,
        expectedPartyRevision: revision,
      }),
    );
    expect(await orderedDuring(receiving)).toEqual([lunch]);
  });

  it("records a direct counter order and a new dish added to it in the next period", async () => {
    const { v, lunch, dinner } = await timetable();
    const id = randomUUID();
    const beer = { menuItemId: v.offer("beer"), quantity: "1" };
    at("14:50");
    await inTx((tx) =>
      workingOrderOpen.createOpenOrder(tx, v.cfg, id, [beer], null, { zoneId: v.zoneId }),
    );
    expect(await orderedDuring(id)).toEqual([lunch]);
    at("15:05");
    await inTx(async (tx) => {
      const [line] = await tx
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id));
      await saveHeldOrderIn(tx, v.cfg, id, {
        revision: 0,
        expectedEdit: null,
        lines: [
          { ...beer, workingOrderLineId: line!.id },
          { menuItemId: v.offer("fish"), quantity: "1" },
        ],
      });
    });
    expect(await orderedDuring(id)).toEqual([lunch, dinner].sort());
  });

  it("counts more portions of an existing dish at the time they are ordered", async () => {
    const { v, lunch, dinner } = await timetable();
    at("14:58");
    const { partyId, tabId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    await submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "fire" }]);
    const [beer] = await tabLines(partyId);
    at("15:05");
    const edit = (patch: Pick<Parameters<typeof updateOrderLine>[4], "quantity" | "note">) =>
      inTx(async (tx) => {
        const revision = await readOrderRevision(tx, tabId);
        await updateOrderLine(
          tx,
          v.cfg,
          tabId,
          beer!.lineNo,
          { ...patch, portionLineNos: [] },
          revision,
          {
            expectedEdit: await readBillEditState(tx, tabId),
            operatorId: ALEX,
            admission: testTradingAdmission(),
          },
        );
      });
    await edit({ note: "In a small glass" });
    expect(await orderedDuring(tabId)).toEqual([lunch]);
    await edit({ quantity: "3" });
    expect(await orderedDuring(tabId)).toEqual([lunch, dinner].sort());
  });
});

/** A Burger as the till sends it: its doneness list must be answered for pricing to accept it. */
const burger = (v: Venue) => item(v, "burger", { options: [v.rare] });

/** The party's order lines, dishes and extras, by bill then line number. */
async function tabLines(partyId: string) {
  return db
    .select({
      workingOrderId: workingOrderLines.workingOrderId,
      lineNo: workingOrderLines.lineNo,
      productId: workingOrderLines.productId,
      quantity: workingOrderLines.quantity,
      groupId: workingOrderLines.groupId,
      creditedTo: workingOrderLines.creditedTo,
      note: workingOrderLines.note,
      courseId: workingOrderLines.courseId,
      extraListId: workingOrderLines.extraListId,
    })
    .from(workingOrderLines)
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .where(eq(workingOrders.partyId, partyId))
    .orderBy(asc(workingOrders.openedAt), asc(workingOrderLines.lineNo));
}

/** Every row of every table in the venue database, so a refusal can be shown to write none. */
async function everything() {
  const tables = await db.all<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' order by name`,
  );
  const rows: Record<string, unknown[]> = {};
  for (const { name } of tables) {
    rows[name] = await db.all(sql`select * from ${sql.identifier(name)} order by rowid`);
  }
  return rows;
}

async function refusedWritingNothing(
  attempt: () => Promise<unknown>,
  expected: { code: string; params?: Record<string, unknown> },
): Promise<void> {
  const before = await everything();
  await expect(attempt()).rejects.toMatchObject(expected);
  expect(await everything()).toEqual(before);
}

describe("submitting a draft: takeover and credit (D5, spec §2)", () => {
  it("credits the lines of the draft Sam took over and submitted to Sam, who is also the groups' submitter", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    const taken = await takeOver(partyId, alex.id, SAM, alex.revision);
    const sams = await save(v, partyId, SAM, taken.id, taken.revision, [
      item(v, "beer"),
      item(v, "beer"),
    ]);
    expect(sams.ownerId).toBe(SAM);
    expect(orders(sams)).toEqual([
      { menuItemId: v.offer("beer"), quantity: "2.000", unavailable: false },
    ]);

    const result = await submit(v, partyId, sams, SAM, [
      { lineIds: lineIds(sams), release: "fire" },
    ]);

    const groupId = result.groups[0]!.id;
    expect(result).toMatchObject({ tabId, revision: await partyRevision(partyId), draft: null });
    // The two beers are sent as two portions, each its own line (A803).
    expect(
      (await tabLines(partyId)).map((row) => [row.productId, row.quantity, row.creditedTo]),
    ).toEqual([
      [v.productId.beer, 1000, SAM],
      [v.productId.beer, 1000, SAM],
    ]);
    expect(
      await db
        .select({ id: orderGroups.id, submittedBy: orderGroups.submittedBy })
        .from(orderGroups)
        .where(eq(orderGroups.partyId, partyId)),
    ).toEqual([{ id: groupId, submittedBy: SAM }]);
    expect(await draftRow(sams.id)).toMatchObject({ state: "submitted", ownerId: SAM });
    expect(await storedLines(sams.id)).toEqual([]);
    expect(await eventsOf(sams.id)).toEqual([
      { kind: "draft.created", fromPerson: null, toPerson: ALEX, actorId: ALEX, detail: {} },
      { kind: "draft.taken_over", fromPerson: ALEX, toPerson: SAM, actorId: SAM, detail: {} },
      {
        kind: "draft.submitted",
        fromPerson: SAM,
        toPerson: SAM,
        actorId: SAM,
        detail: { groupIds: [groupId] },
      },
    ]);
  });

  it("keeps Sam's credit on a line of his submitted draft split onto a check", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const sams = await save(v, partyId, SAM, null, 0, [item(v, "beer", { quantity: "2" })]);
    const { groups } = await submit(v, partyId, sams, SAM, [
      { lineIds: lineIds(sams), release: "fire" },
    ]);
    const [beer] = await tabLines(partyId);
    const command = { expectedPartyRevision: await partyRevision(partyId), operatorId: ALEX };

    const { billId: checkId } = await inTx((tx) =>
      splitBill(tx, v.cfg, tabId, [{ lineNo: beer!.lineNo, quantity: "1" }], command),
    );

    expect(
      (await tabLines(partyId))
        .filter((row) => row.workingOrderId === checkId)
        .map((row) => [row.quantity, row.groupId, row.creditedTo]),
    ).toEqual([[1000, groups[0]!.id, SAM]]);
  });
});

describe("one submission, in both orders (Review Focus 1)", () => {
  it("answers draft.taken_over, writing nothing, when Sam takes over and THEN Alex submits", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    await takeOver(partyId, alex.id, SAM, alex.revision);

    await refusedWritingNothing(
      () => submit(v, partyId, alex, ALEX, [{ lineIds: lineIds(alex), release: "fire" }]),
      { code: "draft.taken_over", params: { draftId: alex.id, ownerId: SAM, ownerName: "Sam" } },
    );
  });

  it("answers draft.out_of_date when Alex submits and THEN Sam takes over, leaving Alex's submitted draft", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    await submit(v, partyId, alex, ALEX, [{ lineIds: lineIds(alex), release: "fire" }]);
    const submitted = await draftRow(alex.id);
    expect(submitted).toMatchObject({ state: "submitted", ownerId: ALEX, revision: 1 });

    await refusedWritingNothing(() => takeOver(partyId, alex.id, SAM, submitted.revision), {
      code: "draft.out_of_date",
      params: {
        billId: alex.billId,
        draftId: null,
        revision: null,
        edit: await inTx((tx) => readBillEditState(tx, alex.billId)),
      },
    });
    expect(await draftRow(alex.id)).toEqual(submitted);
  });

  it("gives one success and one draft.out_of_date to two submits of a draft under different ids", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer"), item(v, "fish")]);
    const first = await submit(v, partyId, alex, ALEX, [
      { lineIds: lineIds(alex), release: "fire" },
    ]);

    await refusedWritingNothing(
      () =>
        submit(v, partyId, alex, ALEX, [{ lineIds: lineIds(alex), release: "fire" }], {
          partyRevision: first.revision,
        }),
      {
        code: "draft.out_of_date",
        params: {
          billId: alex.billId,
          draftId: null,
          revision: null,
          edit: await inTx((tx) => readBillEditState(tx, alex.billId)),
        },
      },
    );
    expect(
      await db.select().from(orderGroups).where(eq(orderGroups.partyId, partyId)),
    ).toHaveLength(1);
  });

  it("answers the same submission id twice with the first result, writing no second group or ticket", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer"), item(v, "fish")]);
    const submissionId = randomUUID();
    const seen = await partyRevision(partyId);
    const drinks = [{ lineIds: [alex.lines[0]!.id], release: "fire" as const }];
    const first = await submit(v, partyId, alex, ALEX, drinks, {
      submissionId,
      partyRevision: seen,
    });
    expect(first.draft).toMatchObject({ id: alex.id, revision: 1 });
    const after = await everything();
    expect(after.ticket_items).toHaveLength(1);

    // Both revisions the retry carries are now stale; the replay answers before either is compared.
    const again = await submit(v, partyId, alex, ALEX, drinks, {
      submissionId,
      partyRevision: seen,
      expectedEdit: await expectedDraftEditForTest(db, alex),
      draftRevision: alex.revision,
    });

    expect(again).toEqual(first);
    expect(await everything()).toEqual(after);
  });

  it("answers a retried WHOLE submission with its result rather than draft.already_submitted", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    const submissionId = randomUUID();
    const expectedEdit = await expectedDraftEditForTest(db, alex);
    const groups = [{ lineIds: lineIds(alex), release: "fire" as const }];
    const first = await submit(v, partyId, alex, ALEX, groups, { submissionId, expectedEdit });
    const after = await everything();

    expect(await submit(v, partyId, alex, ALEX, groups, { submissionId, expectedEdit })).toEqual(
      first,
    );
    expect(await everything()).toEqual(after);
  });

  it("answers the same submission id with another selection of lines with submission.id_reused, leaving the draft", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer"), item(v, "fish")]);
    const submissionId = randomUUID();
    await submit(v, partyId, alex, ALEX, [{ lineIds: [alex.lines[0]!.id], release: "fire" }], {
      submissionId,
    });
    const [rest] = await draftsOf(partyId);

    await refusedWritingNothing(
      () =>
        submit(v, partyId, rest!, ALEX, [{ lineIds: lineIds(rest!), release: "fire" }], {
          submissionId,
        }),
      { code: "submission.id_reused", params: { submissionId } },
    );
    expect(await draftsOf(partyId)).toEqual([rest]);
  });
});

describe("two revisions (D19)", () => {
  it("answers party.out_of_date, writing nothing, when another device fired a group since", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    const seen = await partyRevision(partyId);
    await inTx((tx) =>
      submitGroups(tx, v.cfg, partyId, {
        submissionId: randomUUID(),
        expectedPartyRevision: seen,
        operatorId: ALEX,
        groups: [{ lines: [{ menuItemId: v.offer("fish"), quantity: "1" }], release: "fire" }],
      }),
    );

    await refusedWritingNothing(
      () =>
        submit(v, partyId, alex, ALEX, [{ lineIds: lineIds(alex), release: "fire" }], {
          partyRevision: seen,
        }),
      { code: "party.out_of_date", params: { partyId, revision: seen + 1 } },
    );
  });

  it("answers draft.out_of_date, writing nothing, when the owner saved again on another device", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const phone = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    const tablet = await save(v, partyId, ALEX, phone.id, 0, [item(v, "beer"), item(v, "fish")]);

    await refusedWritingNothing(
      () => submit(v, partyId, phone, ALEX, [{ lineIds: lineIds(phone), release: "fire" }]),
      { code: "draft.out_of_date", params: { draftId: phone.id, revision: tablet.revision } },
    );
    // With both revisions stale, the draft's is the one answered.
    const staleParty = (await partyRevision(partyId)) - 1;
    await refusedWritingNothing(
      () =>
        submit(v, partyId, phone, ALEX, [{ lineIds: lineIds(phone), release: "fire" }], {
          partyRevision: staleParty,
        }),
      { code: "draft.out_of_date" },
    );
  });
});

describe("partial submission", () => {
  it("leaves the lines not submitted in the open draft, in their positions, and sends the rest later", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "beer"),
      burger(v),
      item(v, "wine", { variantId: v.glass }),
      item(v, "fish"),
    ]);
    const [beer, burgerLine, wine, fish] = draft.lines;

    const drinks = await submit(v, partyId, draft, ALEX, [
      { lineIds: [wine!.id, beer!.id], release: "fire" },
    ]);

    const left = { ...draft, revision: 1, lines: [burgerLine, fish] };
    expect(drinks.draft).toEqual(left);
    expect(await draftsOf(partyId)).toEqual([left]);
    expect((await storedLines(draft.id)).map((row) => [row.id, row.position])).toEqual([
      [burgerLine!.id, 2],
      [fish!.id, 4],
    ]);
    expect(await draftRow(draft.id)).toMatchObject({ state: "open", revision: 1 });
    // Within a group the lines go in the draft's order, whatever order the ids were named in. A
    // variant's line names the variant.
    expect((await tabLines(partyId)).map((row) => [row.productId, row.groupId])).toEqual([
      [v.productId.beer, drinks.groups[0]!.id],
      [v.glass, drinks.groups[0]!.id],
    ]);
    await refusedWritingNothing(
      () => submit(v, partyId, draft, ALEX, [{ lineIds: [fish!.id], release: "fire" }]),
      { code: "draft.out_of_date", params: { draftId: draft.id, revision: 1 } },
    );

    const food = await submit(v, partyId, left, ALEX, [
      { lineIds: [burgerLine!.id], release: "hold" },
      { lineIds: [fish!.id], release: "hold" },
    ]);

    expect(food.draft).toBeNull();
    expect(food.groups.map((group) => group.state)).toEqual(["held", "held"]);
    expect(await draftRow(draft.id)).toMatchObject({ state: "submitted", revision: 2 });
    expect(await storedLines(draft.id)).toEqual([]);
    expect(await draftsOf(partyId)).toEqual([]);
    expect((await eventsOf(draft.id)).map(({ kind, detail }) => [kind, detail])).toEqual([
      ["draft.created", {}],
      ["draft.submitted", { groupIds: [drinks.groups[0]!.id] }],
      ["draft.submitted", { groupIds: food.groups.map((group) => group.id) }],
    ]);
  });

  it("adds a submission to a held group named by joinGroupId", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer"), item(v, "fish")]);
    const held = await submit(v, partyId, draft, ALEX, [
      { lineIds: [draft.lines[0]!.id], release: "hold" },
    ]);
    const groupId = held.groups[0]!.id;

    const joined = await submit(
      v,
      partyId,
      held.draft!,
      ALEX,
      [{ lineIds: lineIds(held.draft!), release: "hold" }],
      { joinGroupId: groupId },
    );

    expect(joined.groups.map((group) => group.id)).toEqual([groupId]);
    expect((await tabLines(partyId)).map((row) => row.groupId)).toEqual([groupId, groupId]);
  });

  it("takes joinGroupId in upper case", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer"), item(v, "fish")]);
    const held = await submit(v, partyId, draft, ALEX, [
      { lineIds: [draft.lines[0]!.id], release: "hold" },
    ]);
    const groupId = held.groups[0]!.id;

    const joined = await submit(
      v,
      partyId,
      held.draft!,
      ALEX,
      [{ lineIds: lineIds(held.draft!), release: "hold" }],
      { joinGroupId: groupId.toUpperCase() },
    );

    expect(joined.groups.map((group) => group.id)).toEqual([groupId]);
    expect((await tabLines(partyId)).map((row) => row.groupId)).toEqual([groupId, groupId]);
  });

  it("answers a retried join whose group id differs only in case with the first result", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer"), item(v, "fish")]);
    const held = await submit(v, partyId, draft, ALEX, [
      { lineIds: [draft.lines[0]!.id], release: "hold" },
    ]);
    const groupId = held.groups[0]!.id;
    const retry = {
      submissionId: randomUUID(),
      expectedEdit: await expectedDraftEditForTest(db, held.draft!),
      partyRevision: await partyRevision(partyId),
    };
    const rest = [{ lineIds: lineIds(held.draft!), release: "hold" as const }];
    const first = await submit(v, partyId, held.draft!, ALEX, rest, {
      ...retry,
      joinGroupId: groupId,
    });
    const before = await everything();

    const again = await submit(v, partyId, held.draft!, ALEX, rest, {
      ...retry,
      joinGroupId: groupId.toUpperCase(),
    });

    expect(again).toEqual(first);
    expect(await everything()).toEqual(before);
  });
});

describe("what a submitted line carries", () => {
  it("puts each line's note, course, option and extras picks on the order", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const sauce = [
      { listId: v.sauceListId, picks: [{ productId: v.productId.sauce, quantity: 1 }] },
    ];
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "burger", {
        options: [v.rare],
        extras: sauce,
        note: "no salt",
        courseId: v.courseId,
      }),
    ]);

    await submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "hold" }]);

    expect(
      (await tabLines(partyId)).map(({ productId, note, courseId, extraListId }) => ({
        productId,
        note,
        courseId,
        extraListId,
      })),
    ).toEqual([
      { productId: v.productId.burger, note: "no salt", courseId: v.courseId, extraListId: null },
      {
        productId: v.productId.sauce,
        note: null,
        courseId: null,
        extraListId: v.sauceListId,
      },
    ]);
  });
});

describe("answers pricing would refuse as duplicates (a valid line never adds into one)", () => {
  const sauce = (v: Venue) => ({ productId: v.productId.sauce, quantity: 1 });
  const priced = ({ menuItemId, quantity, options, extras }: LineInput) => ({
    menuItemId,
    quantity,
    options,
    extras,
  });
  const cases: [
    string,
    (v: Venue) => LineInput,
    { code: string; params: Record<string, unknown> },
  ][] = [
    [
      "the same answer twice to one options list",
      (v) => item(v, "burger", { options: [v.rare, v.rare] }),
      { code: "options.invalid", params: { field: "listId" } },
    ],
    [
      "two answers to one options list",
      (v) => item(v, "burger", { options: [v.rare, v.well] }),
      { code: "options.invalid", params: { field: "listId" } },
    ],
    [
      "one extras list answered twice",
      (v) =>
        item(v, "burger", {
          options: [v.rare],
          extras: [
            { listId: v.sauceListId, picks: [sauce(v)] },
            { listId: v.sauceListId, picks: [sauce(v)] },
          ],
        }),
      { code: "extras.invalid", params: { field: "listId" } },
    ],
    [
      "one product picked twice from a list",
      (v) =>
        item(v, "burger", {
          options: [v.rare],
          extras: [{ listId: v.sauceListId, picks: [sauce(v), sauce(v)] }],
        }),
      { code: "extras.invalid", params: { field: "productId" } },
    ],
  ];

  it.each(cases)(
    "refuses %s at the save, whichever line comes first, with pricing's own code",
    async (_name, duplicated, expected) => {
      const v = await setupVenue();
      const { partyId } = await seated(v);
      const draft = await save(v, partyId, ALEX, null, 0, [item(v, "fish")]);
      const line = duplicated(v);
      const valid = { ...line, options: [v.rare], extras: [] };

      await refusedWritingNothing(
        () => save(v, partyId, ALEX, draft.id, 0, [valid, line]),
        expected,
      );
      await refusedWritingNothing(
        () => save(v, partyId, ALEX, draft.id, 0, [line, valid]),
        expected,
      );
      await refusedWritingNothing(
        () =>
          inTx(async (tx) =>
            submitGroups(tx, v.cfg, partyId, {
              submissionId: randomUUID(),
              expectedPartyRevision: await partyRevision(partyId),
              operatorId: ALEX,
              groups: [{ release: "fire", lines: [priced(line)] }],
            }),
          ),
        expected,
      );
    },
  );
});

describe("which lines a submission names", () => {
  const cases: [
    string,
    (draft: Draft, others: Draft) => { lineIds: string[]; release: GroupRelease }[],
    { code: string; params: Record<string, unknown> },
    SubmitOptions?,
  ][] = [
    ["no group", () => [], { code: "management.request_invalid", params: { field: "groups" } }],
    [
      "an id that is no line of any draft",
      () => [{ lineIds: [randomUUID()], release: "fire" }],
      { code: "management.request_invalid", params: { field: "groups" } },
    ],
    [
      "a line of another person's draft",
      (_draft, others) => [{ lineIds: lineIds(others), release: "fire" }],
      { code: "management.request_invalid", params: { field: "groups" } },
    ],
    [
      "a line twice in one group",
      (draft) => [{ lineIds: [draft.lines[0]!.id, draft.lines[0]!.id], release: "fire" }],
      { code: "management.request_invalid", params: { field: "groups" } },
    ],
    [
      "a line in two groups",
      (draft) => [
        { lineIds: [draft.lines[0]!.id], release: "fire" },
        { lineIds: [draft.lines[0]!.id], release: "hold" },
      ],
      { code: "management.request_invalid", params: { field: "groups" } },
    ],
    [
      "an id that is not text",
      () => [{ lineIds: [42 as unknown as string], release: "fire" }],
      { code: "management.request_invalid", params: { field: "groups" } },
    ],
    [
      "a group with no lines",
      (draft) => [
        { lineIds: lineIds(draft), release: "fire" },
        { lineIds: [], release: "hold" },
      ],
      { code: "sale.empty_basket", params: {} },
    ],
    [
      "a group to join beside a second group",
      (draft) => [
        { lineIds: [draft.lines[0]!.id], release: "hold" },
        { lineIds: [draft.lines[1]!.id], release: "hold" },
      ],
      { code: "management.request_invalid", params: { field: "joinGroupId" } },
      { joinGroupId: randomUUID() },
    ],
    [
      "a group to join released now",
      (draft) => [{ lineIds: lineIds(draft), release: "fire" }],
      { code: "management.request_invalid", params: { field: "joinGroupId" } },
      { joinGroupId: randomUUID() },
    ],
  ];

  it.each(cases)("refuses %s, writing nothing", async (_name, groups, expected, opts) => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer"), item(v, "fish")]);
    const others = await saveOnSeparateBill(v, partyId, SAM, null, 0, [
      item(v, "wine", { variantId: v.glass }),
    ]);

    await refusedWritingNothing(
      () => submit(v, partyId, draft, ALEX, groups(draft, others), opts),
      expected,
    );
  });

  it("refuses a line already submitted, writing nothing", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer"), item(v, "fish")]);
    const { draft: rest } = await submit(v, partyId, draft, ALEX, [
      { lineIds: [draft.lines[0]!.id], release: "fire" },
    ]);

    await refusedWritingNothing(
      () => submit(v, partyId, rest!, ALEX, [{ lineIds: [draft.lines[0]!.id], release: "fire" }]),
      { code: "management.request_invalid", params: { field: "groups" } },
    );
  });

  it("takes line and draft ids in upper case, and replays a retry however its ids are spelled", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer"), item(v, "fish")]);
    const submissionId = randomUUID();
    const expectedEdit = await expectedDraftEditForTest(db, draft);
    const upper = { id: draft.id.toUpperCase(), revision: draft.revision };
    const first = await submit(
      v,
      partyId,
      upper,
      ALEX,
      [{ lineIds: [draft.lines[0]!.id.toUpperCase()], release: "fire" }],
      { submissionId, expectedEdit },
    );
    expect(first.draft!.lines.map((line) => line.id)).toEqual([draft.lines[1]!.id]);

    expect(
      await submit(v, partyId, draft, ALEX, [{ lineIds: [draft.lines[0]!.id], release: "fire" }], {
        submissionId,
        expectedEdit,
      }),
    ).toEqual(first);
  });

  it("answers draft.not_found for an unknown or discarded draft, and party.not_open once the party has gone", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const unknown = randomUUID();
    await refusedWritingNothing(() => submit(v, partyId, { id: unknown, revision: 0 }, ALEX, []), {
      code: "draft.not_found",
      params: { draftId: unknown },
    });
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    const sams = await saveOnSeparateBill(v, partyId, SAM, null, 0, [item(v, "fish")]);
    await takeOver(partyId, alex.id, SAM, alex.revision);
    await refusedWritingNothing(
      () => submit(v, partyId, alex, SAM, [{ lineIds: lineIds(alex), release: "fire" }]),
      { code: "draft.out_of_date", params: { draftId: alex.id, revision: 1 } },
    );

    await db
      .update(parties)
      .set({ state: "closed", closedAt: new Date().toISOString() })
      .where(eq(parties.id, partyId));
    await refusedWritingNothing(
      () =>
        submit(v, partyId, { id: sams.id, revision: 1 }, SAM, [{ lineIds: [], release: "fire" }]),
      { code: "party.not_open", params: { partyId } },
    );
  });
});

describe("unavailable lines at submission (spec §10)", () => {
  it("refuses a sold-out dish with nothing written, sends the other lines alone, and keeps the sold-out line", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer"), burger(v)]);
    const [beer, burgerLine] = draft.lines;
    await db.run(sql`update products set available = 0 where id = ${v.productId.burger}`);

    await refusedWritingNothing(
      () => submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "fire" }]),
      { code: "product.unavailable", params: { productId: v.productId.burger } },
    );

    const { draft: rest } = await submit(v, partyId, draft, ALEX, [
      { lineIds: [beer!.id], release: "fire" },
    ]);
    expect(rest!.lines).toEqual([{ ...burgerLine, unavailable: true }]);
    expect((await tabLines(partyId)).map((row) => row.productId)).toEqual([v.productId.beer]);

    await db.run(sql`update products set available = 1 where id = ${v.productId.burger}`);
    expect((await draftsOf(partyId))[0]!.lines).toEqual([burgerLine]);
  });

  it("refuses at submission a menu item the zone does not offer (service_zone.offer_not_allowed)", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [await beerFromAnotherMenu(v)]);

    await refusedWritingNothing(
      () => submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "fire" }]),
      { code: "service_zone.offer_not_allowed" },
    );
  });

  it("refuses at submission a fractional quantity of a dish sold whole (quantity.invalid)", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer", { quantity: "1.5" })]);

    await refusedWritingNothing(
      () => submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "fire" }]),
      { code: "quantity.invalid" },
    );
  });
});

describe("pricing (D9)", () => {
  it("refuses a draft line priced against a menu version since replaced, as M7 refuses a stale basket", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "beer", { menuVersionId: v.versionId }),
    ]);
    const live = await inTx(async (tx) => {
      await updateMenuItem(tx, v.menuId, v.offer("beer"), { grossPrice: "3.50" });
      return publishWorkingMenu(tx, v.menuId);
    });

    await refusedWritingNothing(
      () => submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "fire" }]),
      {
        code: "menu.version_changed",
        params: { menus: [{ menuId: v.menuId, liveVersionId: live }] },
      },
    );

    const current = await save(v, partyId, ALEX, draft.id, draft.revision, [
      item(v, "beer", { menuVersionId: live }),
    ]);
    const { groups } = await submit(v, partyId, current, ALEX, [
      { lineIds: lineIds(current), release: "fire" },
    ]);
    expect(groups).toHaveLength(1);
  });
});

/**
 * `into` joins `from`'s table, combining the parties, and Merge bills then merges `from`'s bill
 * into `into`'s in the same transaction, as staff do.
 */
async function merge(v: Venue, into: Seated, from: Seated, operatorId: string): Promise<void> {
  const command = {
    expectedPartyRevision: await partyRevision(into.partyId),
    otherPartyId: from.partyId,
    expectedOtherPartyRevision: await partyRevision(from.partyId),
    operatorId,
  };
  await inTx(async (tx) => {
    await joinTables(tx, v.cfg, into.partyId, from.tableId, command);
    const [party] = await tx
      .select({ revision: parties.revision })
      .from(parties)
      .where(eq(parties.id, into.partyId));
    await mergeBills(tx, v.cfg, into.tabId, from.tabId, {
      partyId: into.partyId,
      expectedPartyRevision: party!.revision,
      operatorId,
    });
  });
}

async function openOwnersOn(partyId: string): Promise<string[]> {
  const rows = await db
    .select({ ownerId: orderDrafts.ownerId })
    .from(orderDrafts)
    .where(and(eq(orderDrafts.partyId, partyId), eq(orderDrafts.state, "open")));
  return rows.map((row) => row.ownerId).sort();
}

describe("merging parties (D2)", () => {
  it("keeps the same owner's drafts separate when tables are joined", async () => {
    const v = await setupVenue();
    const into = await seated(v);
    const from = await seated(v, "Table 7");
    const own = await save(v, into.partyId, ALEX, null, 0, [item(v, "beer", { slot: 1 })]);
    const incoming = await save(v, from.partyId, ALEX, null, 0, [item(v, "fish", { slot: 1 })]);
    await inTx((tx) =>
      joinTables(tx, v.cfg, into.partyId, from.tableId, {
        expectedPartyRevision: 0,
        otherPartyId: from.partyId,
        expectedOtherPartyRevision: 0,
        operatorId: SAM,
      }),
    );
    const drafts = await draftsOf(into.partyId);
    expect(drafts).toEqual([own, { ...incoming, partyId: into.partyId, revision: 1 }]);
    expect(await draftRow(incoming.id)).toMatchObject({ billId: from.tabId, state: "open" });
    expect(await storedLines(incoming.id)).toHaveLength(1);
  });

  it("merges the two tables' Bill 1s after explicit takeover, retaining every row and the separate bill", async () => {
    const v = await setupVenue();
    const table4 = await seated(v);
    const table5 = await seated(v, "Table 5");
    const mia = randomUUID();
    await seedPersons(db, { id: mia, displayName: "Mia" });
    const miasSent = await save(v, table5.partyId, mia, null, 0, [item(v, "fish")]);
    await submit(v, table5.partyId, miasSent, mia, [
      { lineIds: lineIds(miasSent), release: "fire" },
    ]);
    const sentRow = await draftRow(miasSent.id);
    const alexOn4 = await save(v, table4.partyId, ALEX, null, 0, [
      item(v, "beer"),
      item(v, "fish"),
    ]);
    const alexOn5 = await save(v, table5.partyId, ALEX, null, 0, [
      item(v, "beer", { quantity: "2" }),
      burger(v),
    ]);
    const samOn5 = await saveOnSeparateBill(v, table5.partyId, SAM, null, 0, [
      item(v, "wine", { variantId: v.glass }),
    ]);

    await refusedWritingNothing(() => merge(v, table4, table5, SAM), { code: "draft.taken_over" });
    const moved = await takeOver(table5.partyId, samOn5.id, ALEX, samOn5.revision);
    await merge(v, table4, table5, ALEX);
    await takeOver(table4.partyId, samOn5.id, SAM, moved.revision + 1);

    const [alex, sam] = byOwner(await draftsOf(table4.partyId));
    expect(alex).toEqual({
      ...alexOn4,
      revision: alexOn4.revision + 1,
      lines: [...alexOn4.lines, ...alexOn5.lines],
    });
    expect((await storedLines(alexOn4.id)).map((row) => row.position)).toEqual([1, 2, 3, 4]);
    expect(sam).toEqual({
      ...samOn5,
      partyId: table4.partyId,
      billId: samOn5.billId,
      revision: samOn5.revision + 3,
      takenOverFrom: { personId: ALEX, name: "Alex" },
    });
    expect(await openOwnersOn(table4.partyId)).toEqual([ALEX, SAM].sort());
    expect(await draftsOf(table5.partyId)).toEqual([]);

    expect(await draftRow(alexOn5.id)).toMatchObject({
      partyId: table4.partyId,
      state: "discarded",
      ownerId: ALEX,
      revision: alexOn5.revision + 2,
    });
    expect(await storedLines(alexOn5.id)).toEqual([]);
    expect(await eventsOf(alexOn5.id)).toEqual([
      { kind: "draft.created", fromPerson: null, toPerson: ALEX, actorId: ALEX, detail: {} },
      {
        kind: "draft.discarded",
        fromPerson: ALEX,
        toPerson: ALEX,
        actorId: ALEX,
        detail: { intoDraftId: alexOn4.id },
      },
    ]);
    expect((await eventsOf(alexOn4.id)).map((event) => event.kind)).toEqual(["draft.created"]);
    expect((await eventsOf(samOn5.id)).map((event) => event.kind)).toEqual([
      "draft.created",
      "draft.taken_over",
      "draft.taken_over",
    ]);
    // A draft that was no longer open stays with the party it was sent from.
    expect(await draftRow(miasSent.id)).toEqual(sentRow);

    // The source's table now seats the target's party, and shows its unsent orders.
    expect(await unsentDraftsAt(table5.tableId)).toEqual([
      {
        billId: alexOn4.billId,
        billNumber: 1,
        ownerId: ALEX,
        ownerName: "Alex",
        savedAt: await savedAtOf(alexOn4.id),
        lineCount: 4,
        dishCount: 5,
      },
      {
        billId: samOn5.billId,
        billNumber: 3,
        ownerId: SAM,
        ownerName: "Sam",
        savedAt: await savedAtOf(samOn5.id),
        lineCount: 1,
        dishCount: 1,
      },
    ]);
  });

  it("refuses a save prepared before the merge, on the closed party or the one the draft moved to", async () => {
    const v = await setupVenue();
    const table4 = await seated(v);
    const table5 = await seated(v, "Table 5");
    const alexOn4 = await save(v, table4.partyId, ALEX, null, 0, [item(v, "beer")]);
    const alexOn5 = await save(v, table5.partyId, ALEX, null, 0, [item(v, "fish")]);
    const samOn5 = await saveOnSeparateBill(v, table5.partyId, SAM, null, 0, [item(v, "fish")]);

    await refusedWritingNothing(() => merge(v, table4, table5, SAM), { code: "draft.taken_over" });
    const moved = await takeOver(table5.partyId, samOn5.id, ALEX, samOn5.revision);
    await merge(v, table4, table5, ALEX);
    await takeOver(table4.partyId, samOn5.id, SAM, moved.revision + 1);

    for (const [partyId, draft, operatorId, code] of [
      [table5.partyId, samOn5, SAM, "party.not_open"],
      [table4.partyId, samOn5, SAM, "draft.out_of_date"],
      [table5.partyId, alexOn5, ALEX, "party.not_open"],
      [table4.partyId, alexOn5, ALEX, "draft.out_of_date"],
      [table4.partyId, alexOn4, ALEX, "draft.out_of_date"],
    ] as const) {
      await refusedWritingNothing(
        () => save(v, partyId, operatorId, draft.id, draft.revision, [item(v, "wine")]),
        { code },
      );
    }
    const sam = await save(v, table4.partyId, SAM, samOn5.id, samOn5.revision + 3, [
      item(v, "fish", { quantity: "2" }),
    ]);
    expect(orders(sam)).toEqual([
      { menuItemId: v.offer("fish"), quantity: "2.000", unavailable: false },
    ]);
  });
});

describe("a retried submission of a draft a merge moved or discarded", () => {
  it("answers the first result when the draft was added into its owner's draft on the target and discarded", async () => {
    const v = await setupVenue();
    const table4 = await seated(v);
    const table5 = await seated(v, "Table 5");
    await save(v, table4.partyId, ALEX, null, 0, [item(v, "fish")]);
    const alexOn5 = await save(v, table5.partyId, ALEX, null, 0, [item(v, "beer"), burger(v)]);
    const submissionId = randomUUID();
    const expectedEdit = await expectedDraftEditForTest(db, alexOn5);
    const partyRevisionSeen = await partyRevision(table5.partyId);
    const sent = [{ lineIds: [alexOn5.lines[0]!.id], release: "fire" as const }];
    const first = await submit(v, table5.partyId, alexOn5, ALEX, sent, {
      submissionId,
      expectedEdit,
    });
    await merge(v, table4, table5, ALEX);
    const before = await everything();

    const again = await submit(v, table5.partyId, alexOn5, ALEX, sent, {
      submissionId,
      expectedEdit,
      partyRevision: partyRevisionSeen,
    });

    expect(again).toEqual(first);
    expect(await everything()).toEqual(before);
  });

  it("answers the first result when asked on the party the draft was sent from, and refuses it as out of date on the party it moved to", async () => {
    const v = await setupVenue();
    const table4 = await seated(v);
    const table5 = await seated(v, "Table 5");
    const samOn5 = await save(v, table5.partyId, SAM, null, 0, [item(v, "beer"), item(v, "fish")]);
    const submissionId = randomUUID();
    const input = {
      operatorId: SAM,
      submissionId,
      expectedEdit: await expectedDraftEditForTest(db, samOn5),
      draftRevision: samOn5.revision,
      expectedPartyRevision: await partyRevision(table5.partyId),
      groups: [{ lineIds: [samOn5.lines[0]!.id], release: "fire" as const }],
    };
    const first = await inTx((tx) => submitDraft(tx, v.cfg, table5.partyId, samOn5.id, input));
    await merge(v, table4, table5, SAM);
    const before = await everything();

    const again = await inTx((tx) => submitDraft(tx, v.cfg, table5.partyId, samOn5.id, input));

    expect(again).toEqual(first);
    expect(await everything()).toEqual(before);
    await refusedWritingNothing(
      () =>
        inTx((tx) =>
          submitDraft(tx, v.cfg, table4.partyId, samOn5.id, {
            ...input,
            expectedEdit: { ...input.expectedEdit, billId: table4.tabId },
          }),
        ),
      {
        code: "draft.out_of_date",
        params: { draftId: samOn5.id, revision: samOn5.revision + 3 },
      },
    );
  });
});

describe("a draft named on another party", () => {
  it("is not found for a takeover or a submission scoped to that party", async () => {
    const v = await setupVenue();
    const table4 = await seated(v);
    const table5 = await seated(v, "Table 5");
    const alex = await save(v, table4.partyId, ALEX, null, 0, [item(v, "beer")]);

    await refusedWritingNothing(
      () => inTx((tx) => takeOverDraft(tx, table5.partyId, alex.id, SAM, alex.revision)),
      { code: "draft.not_found", params: { draftId: alex.id } },
    );
    await refusedWritingNothing(
      () =>
        inTx(async (tx) =>
          submitDraft(tx, v.cfg, table5.partyId, alex.id, {
            operatorId: ALEX,
            submissionId: randomUUID(),
            expectedEdit: await expectedDraftEditForTest(db, alex),
            draftRevision: alex.revision,
            expectedPartyRevision: await partyRevision(table5.partyId),
            groups: [{ lineIds: lineIds(alex), release: "fire" }],
          }),
        ),
      { code: "draft.not_found", params: { draftId: alex.id } },
    );
    const taken = await inTx((tx) =>
      takeOverDraft(tx, table4.partyId, alex.id, SAM, alex.revision),
    );
    expect(taken.ownerId).toBe(SAM);
  });
});

describe("finishing the table", () => {
  it("retains every saved draft until its editor explicitly resolves it before Finish", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const alex = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    const sam = await saveOnSeparateBill(v, partyId, SAM, null, 0, [item(v, "fish"), burger(v)]);
    const kept = { alex: await storedLines(alex.id), sam: await storedLines(sam.id) };

    await refusedWritingNothing(
      () =>
        inTx(async (tx) =>
          finishTable(tx, {
            partyId,
            expectedPartyRevision: await partyRevision(partyId),
            operatorId: SAM,
          }),
        ),
      { code: "draft.taken_over", params: { billId: alex.billId, ownerId: ALEX } },
    );

    for (const [draft, owner] of [
      [alex, ALEX],
      [sam, SAM],
    ] as const) {
      expect(await draftRow(draft.id)).toMatchObject({
        state: "open",
        revision: draft.revision,
      });
      expect((await eventsOf(draft.id)).at(-1)).toEqual({
        kind: "draft.created",
        fromPerson: null,
        toPerson: owner,
        actorId: owner,
        detail: {},
      });
    }
    expect(await storedLines(alex.id)).toEqual(kept.alex);
    expect(await storedLines(sam.id)).toEqual(kept.sam);
    expect((await draftsOf(partyId)).map((d) => d.id).sort()).toEqual([alex.id, sam.id].sort());
    await save(v, partyId, ALEX, alex.id, alex.revision, []);
    await save(v, partyId, SAM, sam.id, sam.revision, []);
    const { state } = await inTx(async (tx) =>
      finishTable(tx, {
        partyId,
        expectedPartyRevision: await partyRevision(partyId),
        operatorId: SAM,
      }),
    );
    expect(state).toBe("closed");
    expect(await draftsOf(partyId)).toEqual([]);
    await expect(
      save(v, partyId, ALEX, alex.id, alex.revision + 1, [item(v, "beer")]),
    ).rejects.toMatchObject({ code: "party.not_open" });
  });

  it("leaves the drafts open when finishing is refused", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
    const sam = await saveOnSeparateBill(v, partyId, SAM, null, 0, [item(v, "fish")]);
    await submit(v, partyId, sam, SAM, [{ lineIds: lineIds(sam), release: "fire" }]);

    await refusedWritingNothing(
      () =>
        inTx(async (tx) =>
          finishTable(tx, {
            partyId,
            expectedPartyRevision: await partyRevision(partyId),
            operatorId: SAM,
          }),
        ),
      { code: "party.bill_outstanding" },
    );
  });
});

describe("A669 allergy ticks on real draft submission", () => {
  it("maps reordered groups to their own guests, skips extras children and retains an unsent tick", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "burger", {
        options: [v.rare],
        extras: [{ listId: v.sauceListId, picks: [{ productId: v.productId.sauce, quantity: 1 }] }],
      }),
      item(v, "fish"),
      item(v, "beer"),
    ]);
    const state = await inTx(async (tx) =>
      savePartyAllergy(
        tx,
        partyId,
        await partyRevision(partyId),
        {
          answer: "allergies",
          guests: [
            { who: "Window seat", allergens: { milk: {} }, note: "Severe" },
            { who: "Red coat", allergens: { fish: {} } },
          ],
        },
        ALEX,
      ),
    );
    await inTx((tx) =>
      setAllergyLineTicks(tx, partyId, [
        { guestId: state.guests[0]!.id, draftLineId: draft.lines[0]!.id },
        { guestId: state.guests[1]!.id, draftLineId: draft.lines[1]!.id },
        { guestId: state.guests[1]!.id, draftLineId: draft.lines[2]!.id },
      ]),
    );
    await submit(v, partyId, draft, ALEX, [
      { lineIds: [draft.lines[1]!.id], release: "hold" },
      { lineIds: [draft.lines[0]!.id], release: "fire" },
    ]);
    const ticks = (await inTx((tx) => readPartyAllergy(tx, partyId))).ticks;
    const working = await db.select().from(workingOrderLines);
    expect(ticks).toHaveLength(3);
    expect(ticks).toEqual(
      expect.arrayContaining([
        {
          guestId: state.guests[0]!.id,
          draftLineId: null,
          workingLineId: working.find((line) => line.productId === v.productId.burger)!.id,
        },
        {
          guestId: state.guests[1]!.id,
          draftLineId: null,
          workingLineId: working.find((line) => line.productId === v.productId.fish)!.id,
        },
        { guestId: state.guests[1]!.id, draftLineId: draft.lines[2]!.id, workingLineId: null },
      ]),
    );
    const extra = working.find((line) => line.parentLineId !== null)!;
    expect(extra.productId).toBe(v.productId.sauce);
    expect(ticks.some((tick) => tick.workingLineId === extra.id)).toBe(false);
  });
});

it("A669 keeps separately assigned identical dishes when joining two drafts of the same owner", async () => {
  const v = await setupVenue();
  const a = await seated(v, "Allergy join A"),
    b = await seated(v, "Allergy join B");
  const da = await save(v, a.partyId, ALEX, null, 0, [item(v, "beer")]);
  const dbb = await save(v, b.partyId, ALEX, null, 0, [item(v, "beer")]);
  const ga = await inTx(async (tx) =>
    savePartyAllergy(
      tx,
      a.partyId,
      await partyRevision(a.partyId),
      { answer: "allergies", guests: [{ who: "Left seat", allergens: { milk: {} } }] },
      ALEX,
    ),
  );
  const gb = await inTx(async (tx) =>
    savePartyAllergy(
      tx,
      b.partyId,
      await partyRevision(b.partyId),
      { answer: "allergies", guests: [{ who: "Right seat", allergens: { eggs: {} } }] },
      ALEX,
    ),
  );
  await inTx((tx) =>
    setAllergyLineTicks(tx, a.partyId, [
      { guestId: ga.guests[0]!.id, draftLineId: da.lines[0]!.id },
    ]),
  );
  await inTx((tx) =>
    setAllergyLineTicks(tx, b.partyId, [
      { guestId: gb.guests[0]!.id, draftLineId: dbb.lines[0]!.id },
    ]),
  );
  await inTx(async (tx) =>
    joinTables(tx, v.cfg, a.partyId, b.tableId, {
      expectedPartyRevision: await partyRevision(a.partyId),
      operatorId: ALEX,
      otherPartyId: b.partyId,
      expectedOtherPartyRevision: await partyRevision(b.partyId),
    }),
  );
  const joined = await draftsOf(a.partyId);
  expect(joined).toHaveLength(2);
  expect(joined.map(({ billId }) => billId)).toEqual([a.tabId, b.tabId]);
  expect(joined.flatMap(({ lines }) => lines.map((line) => [line.id, line.quantity]))).toEqual([
    [da.lines[0]!.id, "1.000"],
    [dbb.lines[0]!.id, "1.000"],
  ]);
  const result = await inTx((tx) => readPartyAllergy(tx, a.partyId));
  expect(result.ticks).toHaveLength(2);
  expect(result.ticks).toEqual(
    expect.arrayContaining([
      { guestId: ga.guests[0]!.id, draftLineId: da.lines[0]!.id, workingLineId: null },
      { guestId: gb.guests[0]!.id, draftLineId: dbb.lines[0]!.id, workingLineId: null },
    ]),
  );
});

it("A669 uses preassigned dish ids when inserted rows return in reverse order", async () => {
  const v = await setupVenue();
  const { partyId } = await seated(v);
  const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer"), item(v, "fish")]);
  const state = await inTx(async (tx) =>
    savePartyAllergy(
      tx,
      partyId,
      await partyRevision(partyId),
      {
        answer: "allergies",
        guests: [
          { who: "Beer guest", allergens: { milk: {} } },
          { who: "Fish guest", allergens: { fish: {} } },
        ],
      },
      ALEX,
    ),
  );
  await inTx((tx) =>
    setAllergyLineTicks(tx, partyId, [
      { guestId: state.guests[0]!.id, draftLineId: draft.lines[0]!.id },
      { guestId: state.guests[1]!.id, draftLineId: draft.lines[1]!.id },
    ]),
  );
  const insert = workingOrderOpen.insertTabRound;
  const spy = vi
    .spyOn(workingOrderOpen, "insertTabRound")
    .mockImplementation(async (...args) => (await insert(...args)).reverse());
  try {
    await submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "hold" }]);
  } finally {
    spy.mockRestore();
  }
  const ticks = (await inTx((tx) => readPartyAllergy(tx, partyId))).ticks;
  const rows = await db.select().from(workingOrderLines);
  expect(ticks).toEqual(
    expect.arrayContaining([
      {
        guestId: state.guests[0]!.id,
        draftLineId: null,
        workingLineId: rows.find((row) => row.productId === v.productId.beer)!.id,
      },
      {
        guestId: state.guests[1]!.id,
        draftLineId: null,
        workingLineId: rows.find((row) => row.productId === v.productId.fish)!.id,
      },
    ]),
  );
  expect(ticks).toHaveLength(2);
});

it("A669 rolls back the draft, created lines and moved ticks when submission fails after the move", async () => {
  const v = await setupVenue();
  const { partyId } = await seated(v);
  const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
  const state = await inTx(async (tx) =>
    savePartyAllergy(
      tx,
      partyId,
      await partyRevision(partyId),
      { answer: "allergies", guests: [{ who: "Window", allergens: { milk: {} } }] },
      ALEX,
    ),
  );
  await inTx((tx) =>
    setAllergyLineTicks(tx, partyId, [
      { guestId: state.guests[0]!.id, draftLineId: draft.lines[0]!.id },
    ]),
  );
  const before = await inTx((tx) => readPartyAllergy(tx, partyId));
  const beforeDraft = await draftRow(draft.id);
  const move = VENUE_SERVICE.moveAllergyDraftTicks;
  const spy = vi
    .spyOn(VENUE_SERVICE, "moveAllergyDraftTicks")
    .mockImplementation(async (...args) => {
      await move(...args);
      throw new AppError("allergy.invalid", { field: "probe_after_move" });
    });
  try {
    await expect(
      submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "fire" }]),
    ).rejects.toMatchObject({ code: "allergy.invalid", params: { field: "probe_after_move" } });
  } finally {
    spy.mockRestore();
  }
  expect(await inTx((tx) => readPartyAllergy(tx, partyId))).toEqual(before);
  expect(await draftRow(draft.id)).toEqual(beforeDraft);
  expect(await storedLines(draft.id)).toHaveLength(1);
  expect(await db.select().from(workingOrderLines)).toEqual([]);
  expect(await db.select().from(orderGroups)).toEqual([]);
  expect(await ticketItemsWithBill(db)).toEqual([]);
});

it("A669 writes draft line batches in one insert while preserving their contents", async () => {
  const v = await setupVenue();
  const { partyId, tabId } = await seated(v);
  let lineWrites = 0;
  const result = await inTx(async (tx) => {
    const spy = vi.spyOn(tx, "insert");
    try {
      const saved = await saveDraft(tx, partyId, ALEX, {
        billId: tabId,
        draftId: null,
        revision: 0,
        lines: [item(v, "beer"), item(v, "fish"), item(v, "wine", { variantId: v.glass })],
      });
      lineWrites = spy.mock.calls.filter(([table]) => table === orderDraftLines).length;
      return saved;
    } finally {
      spy.mockRestore();
    }
  });
  expect(result.lines.map((line) => line.menuItemId)).toEqual([
    v.offer("beer"),
    v.offer("fish"),
    v.offer("wine"),
  ]);
  expect(lineWrites).toBe(1);
});

it("A669 replays a submitted draft without duplicating its groups or moving its ticks again", async () => {
  const v = await setupVenue();
  const { partyId } = await seated(v);
  const draft = await save(v, partyId, ALEX, null, 0, [item(v, "beer")]);
  const state = await inTx(async (tx) =>
    savePartyAllergy(
      tx,
      partyId,
      await partyRevision(partyId),
      { answer: "allergies", guests: [{ who: "Window", allergens: { milk: {} } }] },
      ALEX,
    ),
  );
  await inTx((tx) =>
    setAllergyLineTicks(tx, partyId, [
      { guestId: state.guests[0]!.id, draftLineId: draft.lines[0]!.id },
    ]),
  );
  const input = {
    submissionId: randomUUID(),
    expectedPartyRevision: await partyRevision(partyId),
    operatorId: ALEX,
    expectedEdit: await expectedDraftEditForTest(db, draft),
    draftRevision: draft.revision,
    groups: [{ lineIds: lineIds(draft), release: "hold" as const }],
  };
  const first = await inTx((tx) => submitDraft(tx, v.cfg, partyId, draft.id, input));
  const afterFirst = await inTx((tx) => readPartyAllergy(tx, partyId));
  expect(afterFirst.ticks).toEqual([
    { guestId: state.guests[0]!.id, draftLineId: null, workingLineId: first.groups[0]!.lineIds[0] },
  ]);
  const replay = await inTx((tx) => submitDraft(tx, v.cfg, partyId, draft.id, input));
  expect(replay).toEqual(first);
  expect(await inTx((tx) => readPartyAllergy(tx, partyId))).toEqual(afterFirst);
  expect(await db.select().from(workingOrderLines)).toHaveLength(1);
  expect(await db.select().from(orderGroups)).toHaveLength(1);
});

describe("fresh drafts alongside existing bill families", () => {
  async function family(v: Venue, billId: string) {
    await inTx((tx) =>
      writeGroupedLines(
        tx,
        v.cfg,
        billId,
        [
          {
            menuItemId: v.offer("burger"),
            quantity: "1",
            options: [v.rare],
            extras: withSauce(v),
            courseId: v.courseId,
            note: "No salt",
          },
        ],
        ALEX,
      ),
    );
    const rows = await db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(asc(workingOrderLines.lineNo));
    const parent = rows.at(-2)!;
    return { parentId: parent.id, extraId: rows.at(-1)!.id };
  }
  async function withBillFamily(v: Venue, partyId: string, billId: string, owner = ALEX) {
    const existing = await family(v, billId);
    const draft = await save(v, partyId, owner, null, 0, [item(v, "beer"), item(v, "fish")]);
    return { draft, ...existing };
  }

  async function billDraft(v: Venue, partyId: string, billId: string, owner = ALEX) {
    return inTx((tx) =>
      saveDraft(tx, partyId, owner, {
        billId,
        draftId: null,
        revision: 0,
        lines: [item(v, "beer", { slot: 1 }), item(v, "fish", { slot: 1 })],
      }),
    );
  }

  async function seedDraftSetMenu(id: string) {
    const setMenu = await inTx((tx) =>
      createMenu(tx, {
        name: "Lunch set menu",
        kind: "set_menu",
        setPrice: "18.00",
      }),
    );
    await db
      .update(orderDraftLines)
      .set({ setMenuId: setMenu.id })
      .where(eq(orderDraftLines.id, id));
    return setMenu.id;
  }

  it("preserves a stored set-menu offer when an existing draft line is saved again", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const menu = await inTx((tx) =>
      setMenuOnFullMenu(tx, v.menuId, v.productId.beer, "Set-menu drinks"),
    );
    const dish = {
      menuItemId: menu.menuItemId,
      menuVersionId: menu.versionId,
      quantity: "1",
    };
    const draft = await inTx((tx) =>
      saveDraft(tx, partyId, ALEX, {
        billId: tabId,
        draftId: null,
        revision: 0,
        lines: [{ ...dish, setMenuId: menu.menuId }],
      }),
    );
    const id = draft.lines[0]!.id;
    expect((await draftsOf(partyId))[0]!.lines[0]).toMatchObject({ setMenuId: menu.menuId });

    const saved = await inTx((tx) =>
      saveDraft(tx, partyId, ALEX, {
        billId: tabId,
        draftId: draft.id,
        revision: draft.revision,
        lines: [{ ...dish, note: "Bring after the starter", slot: 1, id }],
      }),
    );

    expect(saved.lines[0]).toMatchObject({
      id,
      note: "Bring after the starter",
      setMenuId: menu.menuId,
    });
  });

  it("a direct bill merge absorbs same-owner fresh drafts, preserving slots, charges and both tick kinds", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const intoId = randomUUID();
    await inTx((tx) =>
      workingOrderOpen.createOpenOrder(tx, v.cfg, intoId, [], "Bill 2", {
        partyId,
        existingService: true,
        copyServiceContextFrom: tabId,
      }),
    );
    const own = await billDraft(v, partyId, intoId);
    const source = await billDraft(v, partyId, tabId);
    const setMenuId = await seedDraftSetMenu(source.lines[0]!.id);
    const frozen = await family(v, tabId);
    const allergy = await inTx(async (tx) =>
      savePartyAllergy(
        tx,
        partyId,
        await partyRevision(partyId),
        {
          answer: "allergies",
          guests: [
            { who: "Window", allergens: { milk: {} } },
            { who: "Door", allergens: { eggs: {} } },
          ],
        },
        ALEX,
      ),
    );
    await inTx((tx) =>
      setAllergyLineTicks(tx, partyId, [
        { guestId: allergy.guests[0]!.id, draftLineId: source.lines[0]!.id },
        { guestId: allergy.guests[1]!.id, workingLineId: frozen.parentId },
      ]),
    );
    const beforeTicks = (await inTx((tx) => readPartyAllergy(tx, partyId))).ticks;
    const beforeMoney = await db
      .select({
        id: workingOrderLines.id,
        amount: workingOrderLines.lineTotal,
        price: workingOrderLines.unitPriceGross,
        quantity: workingOrderLines.quantity,
        credit: workingOrderLines.creditedTo,
        parent: workingOrderLines.parentLineId,
      })
      .from(workingOrderLines);

    await inTx(async (tx) =>
      mergeBills(tx, v.cfg, intoId, tabId, {
        partyId,
        expectedPartyRevision: await partyRevision(partyId),
        operatorId: ALEX,
      }),
    );

    const [read] = await draftsOf(partyId);
    expect(await draftsOf(partyId)).toHaveLength(1);
    expect(read).toMatchObject({ id: own.id, billId: intoId, revision: 1 });
    expect(read!.lines.find(({ id }) => id === source.lines[0]!.id)).toMatchObject({ setMenuId });
    expect(read!.lines.map((line) => [line.id, line.slot])).toEqual([
      [own.lines[0]!.id, 1],
      [own.lines[1]!.id, 1],
      [source.lines[0]!.id, 2],
      [source.lines[1]!.id, 2],
    ]);
    expect(await draftRow(source.id)).toMatchObject({
      state: "discarded",
      revision: 1,
      billId: intoId,
    });
    expect(await eventsOf(source.id)).toContainEqual({
      kind: "draft.discarded",
      fromPerson: ALEX,
      toPerson: ALEX,
      actorId: ALEX,
      detail: { intoDraftId: own.id },
    });
    expect((await inTx((tx) => readPartyAllergy(tx, partyId))).ticks).toEqual(beforeTicks);
    expect(
      await db
        .select({
          id: workingOrderLines.id,
          amount: workingOrderLines.lineTotal,
          price: workingOrderLines.unitPriceGross,
          quantity: workingOrderLines.quantity,
          credit: workingOrderLines.creditedTo,
          parent: workingOrderLines.parentLineId,
        })
        .from(workingOrderLines),
    ).toEqual(beforeMoney);
    expect((await db.select().from(workingOrderLines)).map((line) => line.workingOrderId)).toEqual([
      intoId,
      intoId,
    ]);
  });

  it("a direct bill merge refuses another editor before explicit takeover and retains all fresh and bill rows", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const intoId = randomUUID();
    await inTx((tx) =>
      workingOrderOpen.createOpenOrder(tx, v.cfg, intoId, [], "Bill 2", {
        partyId,
        existingService: true,
        copyServiceContextFrom: tabId,
      }),
    );
    const own = await billDraft(v, partyId, intoId, SAM);
    const source = await billDraft(v, partyId, tabId);
    const frozen = await family(v, tabId);
    await refusedWritingNothing(
      () =>
        inTx(async (tx) =>
          mergeBills(tx, v.cfg, intoId, tabId, {
            partyId,
            expectedPartyRevision: await partyRevision(partyId),
            operatorId: SAM,
          }),
        ),
      { code: "draft.taken_over", params: { billId: tabId, draftId: source.id, ownerId: ALEX } },
    );
    await takeOver(partyId, source.id, SAM, source.revision);
    await inTx(async (tx) =>
      mergeBills(tx, v.cfg, intoId, tabId, {
        partyId,
        expectedPartyRevision: await partyRevision(partyId),
        operatorId: SAM,
      }),
    );
    expect(await draftRow(source.id)).toMatchObject({
      state: "discarded",
      billId: intoId,
      revision: 2,
    });
    expect(await draftRow(own.id)).toMatchObject({ state: "open", billId: intoId, revision: 1 });
    const read = (await draftsOf(partyId)).find((draft) => draft.id === own.id)!;
    expect(read.lines.map((line) => line.id)).toEqual([...lineIds(own), ...lineIds(source)]);
    expect(
      await db.select().from(workingOrderLines).where(eq(workingOrderLines.id, frozen.parentId)),
    ).toMatchObject([
      { workingOrderId: intoId, unitPriceGross: 1200, lineTotal: 1200, quantity: 1000 },
    ]);
  });

  it("a refused bill merge leaves fresh drafts, bill families, ticks and all other rows unchanged", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const into = await seated(v, "Other table");
    await withBillFamily(v, partyId, tabId);
    await refusedWritingNothing(
      () =>
        inTx(async (tx) =>
          mergeBills(tx, v.cfg, tabId, into.tabId, {
            partyId,
            expectedPartyRevision: await partyRevision(partyId),
            operatorId: SAM,
          }),
        ),
      { code: "bill.other_party" },
    );
  });

  it("joining parties with merged bills combines fresh drafts after rebinding their bill", async () => {
    const v = await setupVenue();
    const into = await seated(v);
    const from = await seated(v, "Other table");
    const own = await billDraft(v, into.partyId, into.tabId);
    const source = await withBillFamily(v, from.partyId, from.tabId);
    await merge(v, into, from, ALEX);
    const read = await draftsOf(into.partyId);
    expect(read).toHaveLength(1);
    expect(read[0]).toMatchObject({
      id: own.id,
      billId: into.tabId,
      partyId: into.partyId,
      revision: 1,
    });
    expect(read[0]!.lines.map((line) => line.id)).toEqual([
      ...lineIds(own),
      ...lineIds(source.draft),
    ]);
    expect(read[0]!.lines.slice(2)).toMatchObject([{ slot: 0 }, { slot: 0 }]);
    expect(await draftRow(source.draft.id)).toMatchObject({
      state: "discarded",
      billId: into.tabId,
    });
    expect(await draftsOf(from.partyId)).toEqual([]);
  });

  async function movingFamily(v: Venue, state: "held" | "fired", active = false) {
    const from = await seated(v);
    const billId = randomUUID();
    await inTx((tx) =>
      workingOrderOpen.createOpenOrder(tx, v.cfg, billId, [], "Moving bill", {
        partyId: from.partyId,
        existingService: true,
        copyServiceContextFrom: from.tabId,
      }),
    );
    const sent = await inTx(async (tx) =>
      submitGroups(tx, v.cfg, from.partyId, {
        billId: active ? billId : from.tabId,
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevision(from.partyId),
        operatorId: ALEX,
        groups: [
          {
            lines: active
              ? [
                  {
                    menuItemId: v.offer("burger"),
                    quantity: "1",
                    options: [v.rare],
                    extras: withSauce(v),
                    courseId: v.courseId,
                    note: "No salt",
                  },
                ]
              : [{ menuItemId: v.offer("beer"), quantity: "1" }],
            release: "hold",
          },
        ],
      }),
    );
    const groupId = sent.groups[0]!.id;
    const frozen = active
      ? await db
          .select()
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, billId))
          .orderBy(asc(workingOrderLines.lineNo))
      : null;
    const existing =
      frozen === null
        ? await family(v, billId)
        : { parentId: frozen[0]!.id, extraId: frozen[1]!.id };
    const draft = await inTx((tx) =>
      saveDraft(tx, from.partyId, ALEX, {
        billId,
        draftId: null,
        revision: 0,
        lines: [
          item(v, "beer", { joinGroupId: groupId }),
          item(v, "fish", { slot: 2, afterGroupId: groupId }),
        ],
      }),
    );
    if (state === "fired")
      await inTx(async (tx) =>
        fireGroup(tx, v.cfg, from.partyId, groupId, {
          submissionId: randomUUID(),
          operatorId: ALEX,
          expectedPartyRevision: await partyRevision(from.partyId),
        }),
      );
    const allergy = await inTx(async (tx) =>
      savePartyAllergy(
        tx,
        from.partyId,
        await partyRevision(from.partyId),
        {
          answer: "allergies",
          guests: [
            { who: "Window", allergens: { milk: {} } },
            { who: "Door", allergens: { eggs: {} } },
          ],
        },
        ALEX,
      ),
    );
    await inTx((tx) =>
      setAllergyLineTicks(tx, from.partyId, [
        { guestId: allergy.guests[0]!.id, draftLineId: draft.lines[0]!.id },
        { guestId: allergy.guests[1]!.id, workingLineId: existing.parentId },
      ]),
    );
    return { from, billId, draft, groupId, allergy, ...existing };
  }

  it("keeps a copied course's slot separate from a join left behind", async () => {
    const v = await setupVenue();
    const { from, billId, draft, groupId } = await movingFamily(v, "held", true);
    const sent = await inTx(async (tx) =>
      submitGroups(tx, v.cfg, from.partyId, {
        billId: from.tabId,
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevision(from.partyId),
        operatorId: ALEX,
        groups: [{ lines: [{ menuItemId: v.offer("beer"), quantity: "1" }], release: "hold" }],
      }),
    );
    await save(v, from.partyId, ALEX, draft.id, draft.revision, [
      { ...item(v, "beer"), id: draft.lines[0]!.id, joinGroupId: sent.groups[0]!.id },
      { ...item(v, "fish"), id: draft.lines[1]!.id, slot: 1, afterGroupId: groupId },
    ]);
    const result = await inTx(async (tx) => {
      const table = await createTable(tx, { label: "Destination", zoneId: v.zoneId });
      return moveBill(
        tx,
        v.cfg,
        billId,
        { tableId: table.id },
        {
          operatorId: SAM,
          partyId: from.partyId,
          expectedPartyRevision: await partyRevision(from.partyId),
          otherPartyId: null,
        },
      );
    });
    const [read] = await draftsOf(result.partyId!);
    expect(read!.lines[0]!.slot).toBeGreaterThan(read!.lines[1]!.slot);
    expect(read!.lines[1]!.afterGroupId).toBeTruthy();
    expect(
      (await save(v, result.partyId!, ALEX, draft.id, read!.revision, read!.lines)).lines,
    ).toEqual(read!.lines);
  });

  for (const destination of ["free table", "occupied table", "split table"] as const) {
    it.each(["held", "fired"] as const)(
      `a bill moving to a ${destination} keeps drafts held when a %s group stays behind`,
      async (state) => {
        const v = await setupVenue();
        const moving = await movingFamily(v, state);
        const { from, billId, draft, groupId, parentId } = moving;
        const target = destination === "occupied table" ? await seated(v, "Occupied") : null;
        const tableId =
          target?.tableId ??
          (await inTx(
            async (tx) => (await createTable(tx, { label: "Destination", zoneId: v.zoneId })).id,
          ));
        const own = target === null ? null : await billDraft(v, target.partyId, target.tabId);
        if (destination === "split table")
          await inTx(async (tx) =>
            joinTables(tx, v.cfg, from.partyId, tableId, {
              operatorId: SAM,
              expectedPartyRevision: await partyRevision(from.partyId),
              otherPartyId: null,
            }),
          );
        const freshBefore = await storedLines(draft.id);
        const itemsBefore = await ticketItemsWithBill(db);
        const familyBefore = await db
          .select()
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, billId));
        const originalGuests = (await inTx((tx) => readPartyAllergy(tx, from.partyId))).guests;
        const result = await inTx(async (tx) =>
          destination === "split table"
            ? splitTable(tx, v.cfg, from.partyId, tableId, billId, {
                expectedPartyRevision: await partyRevision(from.partyId),
                operatorId: SAM,
              })
            : moveBill(
                tx,
                v.cfg,
                billId,
                { tableId },
                {
                  operatorId: SAM,
                  partyId: from.partyId,
                  expectedPartyRevision: await partyRevision(from.partyId),
                  otherPartyId: target?.partyId ?? null,
                  ...(target === null
                    ? {}
                    : { expectedOtherPartyRevision: await partyRevision(target.partyId) }),
                },
              ),
        );
        const partyId = result.partyId!;
        expect(await draftRow(draft.id)).toMatchObject({
          partyId,
          billId,
          ownerId: ALEX,
          state: "open",
          revision: draft.revision + 1,
        });
        const split = destination === "split table";
        expect(await storedLines(draft.id)).toEqual(
          split
            ? freshBefore
            : [
                { ...freshBefore[0], slot: 1, joinGroupId: null },
                { ...freshBefore[1], afterGroupId: null },
              ],
        );
        expect(await ticketItemsWithBill(db)).toEqual(itemsBefore);
        const arrivingGroups = await db
          .select()
          .from(orderGroups)
          .where(eq(orderGroups.partyId, partyId));
        expect(arrivingGroups).toHaveLength(1);
        expect(arrivingGroups[0]).toMatchObject({ state: "held", partyId });
        expect(
          await db
            .select()
            .from(workingOrderLines)
            .where(eq(workingOrderLines.workingOrderId, billId)),
        ).toEqual(familyBefore.map((line) => ({ ...line, groupId: arrivingGroups[0]!.id })));
        const reads = await draftsOf(partyId);
        expect(reads).toHaveLength(own === null ? 1 : 2);
        expect(reads.find((row) => row.id === draft.id)!.lines).toMatchObject([
          { id: draft.lines[0]!.id, slot: split ? 0 : 1, joinGroupId: split ? groupId : null },
          { id: draft.lines[1]!.id, slot: 2, afterGroupId: split ? groupId : null },
        ]);
        expect(await draftsOf(from.partyId)).toEqual([]);
        if (own !== null) expect(reads.find((row) => row.id === own.id)!.lines).toEqual(own.lines);
        const staying = await inTx((tx) => readPartyAllergy(tx, from.partyId));
        const arriving = await inTx((tx) => readPartyAllergy(tx, partyId));
        expect(staying.guests).toEqual(originalGuests);
        expect(staying.ticks).toEqual([]);
        expect(arriving.answer).toBe("allergies");
        expect(arriving.guests.map((guest) => guest.who)).toEqual(["Window", "Door"]);
        expect(
          [...arriving.ticks].sort(
            (a, b) => Number(a.draftLineId === null) - Number(b.draftLineId === null),
          ),
        ).toEqual([
          { guestId: arriving.guests[0]!.id, draftLineId: draft.lines[0]!.id, workingLineId: null },
          { guestId: arriving.guests[1]!.id, draftLineId: null, workingLineId: parentId },
        ]);
        expect(
          arriving.guests.every((guest) => !originalGuests.some((old) => old.id === guest.id)),
        ).toBe(true);
        await refusedWritingNothing(
          () =>
            save(v, partyId, ALEX, draft.id, draft.revision + 1, [
              { ...item(v, "beer"), id: draft.lines[0]!.id, joinGroupId: groupId },
              { ...item(v, "fish"), id: draft.lines[1]!.id, slot: 2, afterGroupId: groupId },
            ]),
          { code: "group.not_found" },
        );
        await refusedWritingNothing(
          () =>
            submit(
              v,
              partyId,
              { id: draft.id, revision: draft.revision + 1 },
              ALEX,
              [{ lineIds: [draft.lines[0]!.id], release: "hold" }],
              { joinGroupId: groupId },
            ),
          { code: "group.not_found" },
        );
      },
    );
  }

  it("a party join with separate bills retains bill families, groups, ticks and same-owner fresh drafts", async () => {
    const v = await setupVenue();
    const moving = await movingFamily(v, "held");
    const target = await seated(v, "Receiving table");
    const own = await billDraft(v, target.partyId, target.tabId);
    const freshBefore = await storedLines(moving.draft.id);
    const familyBefore = await db.select().from(workingOrderLines);
    const ticksBefore = (await inTx((tx) => readPartyAllergy(tx, moving.from.partyId))).ticks;
    await inTx(async (tx) =>
      joinTables(tx, v.cfg, target.partyId, moving.from.tableId, {
        operatorId: SAM,
        expectedPartyRevision: await partyRevision(target.partyId),
        otherPartyId: moving.from.partyId,
        expectedOtherPartyRevision: await partyRevision(moving.from.partyId),
      }),
    );
    expect(await draftRow(moving.draft.id)).toMatchObject({
      partyId: target.partyId,
      billId: moving.billId,
      revision: 1,
    });
    expect(await storedLines(moving.draft.id)).toEqual(freshBefore);
    expect(await db.select().from(workingOrderLines)).toEqual(familyBefore);
    expect(
      (await db.select().from(orderGroups).where(eq(orderGroups.id, moving.groupId)))[0],
    ).toMatchObject({ partyId: target.partyId, state: "held" });
    const reads = await draftsOf(target.partyId);
    expect(reads).toHaveLength(2);
    expect(reads.find((row) => row.id === own.id)!.lines).toEqual(own.lines);
    expect(reads.find((row) => row.id === moving.draft.id)!.lines).toEqual(moving.draft.lines);
    expect((await inTx((tx) => readPartyAllergy(tx, target.partyId))).ticks).toEqual(ticksBefore);
  });

  it.each(["free table", "occupied table", "split table"] as const)(
    "fresh placement anchors follow active held work to a %s and its own copy of the group",
    async (destination) => {
      const v = await setupVenue();
      const moving = await movingFamily(v, "held", true);
      const target = destination === "occupied table" ? await seated(v, "Occupied") : null;
      const tableId =
        target?.tableId ??
        (await inTx(
          async (tx) => (await createTable(tx, { label: "Destination", zoneId: v.zoneId })).id,
        ));
      if (destination === "split table")
        await inTx(async (tx) =>
          joinTables(tx, v.cfg, moving.from.partyId, tableId, {
            operatorId: SAM,
            expectedPartyRevision: await partyRevision(moving.from.partyId),
            otherPartyId: null,
          }),
        );
      const freshBefore = await storedLines(moving.draft.id);

      const result = await inTx(async (tx) =>
        destination === "split table"
          ? splitTable(tx, v.cfg, moving.from.partyId, tableId, moving.billId, {
              expectedPartyRevision: await partyRevision(moving.from.partyId),
              operatorId: SAM,
            })
          : moveBill(
              tx,
              v.cfg,
              moving.billId,
              { tableId },
              {
                operatorId: SAM,
                partyId: moving.from.partyId,
                expectedPartyRevision: await partyRevision(moving.from.partyId),
                otherPartyId: target?.partyId ?? null,
                ...(target === null
                  ? {}
                  : { expectedOtherPartyRevision: await partyRevision(target.partyId) }),
              },
            ),
      );

      const partyId = result.partyId!;
      const heldGroups = await db
        .select()
        .from(orderGroups)
        .where(and(eq(orderGroups.partyId, partyId), eq(orderGroups.state, "held")));
      expect(heldGroups).toHaveLength(1);
      const [copy] = heldGroups;
      expect(copy).toMatchObject({ partyId, state: "held", firedAt: null });
      expect(copy!.id).not.toBe(moving.groupId);
      const lines = await db
        .select({ id: workingOrderLines.id, groupId: workingOrderLines.groupId })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, moving.billId))
        .orderBy(asc(workingOrderLines.lineNo));
      expect(lines).toEqual([
        { id: moving.parentId, groupId: copy!.id },
        { id: moving.extraId, groupId: copy!.id },
      ]);
      expect(await storedLines(moving.draft.id)).toEqual([
        { ...freshBefore[0]!, joinGroupId: copy!.id },
        { ...freshBefore[1]!, afterGroupId: copy!.id },
      ]);
      expect(
        (await db.select().from(orderGroups).where(eq(orderGroups.id, moving.groupId)))[0],
      ).toMatchObject({ partyId: moving.from.partyId, state: "removed" });
      const read = (await draftsOf(partyId)).find((row) => row.id === moving.draft.id)!;
      expect(read.lines).toMatchObject([
        { id: moving.draft.lines[0]!.id, slot: 0, joinGroupId: copy!.id },
        { id: moving.draft.lines[1]!.id, slot: 2, afterGroupId: copy!.id },
      ]);
      const saved = await save(v, partyId, ALEX, read.id, read.revision, [
        { ...item(v, "beer"), id: read.lines[0]!.id, joinGroupId: read.lines[0]!.joinGroupId },
        {
          ...item(v, "fish"),
          id: read.lines[1]!.id,
          slot: 2,
          afterGroupId: read.lines[1]!.afterGroupId,
        },
      ]);
      expect(saved.lines).toMatchObject([
        { id: moving.draft.lines[0]!.id, joinGroupId: copy!.id },
        { id: moving.draft.lines[1]!.id, afterGroupId: copy!.id },
      ]);
    },
  );

  it.each(["free table", "occupied table", "split table"] as const)(
    "a failure after arrival at a %s rolls back the party, fresh draft, bill family and both tick kinds",
    async (destination) => {
      const v = await setupVenue();
      const moving = await movingFamily(v, "held");
      const target = destination === "occupied table" ? await seated(v, "Occupied") : null;
      const tableId =
        target?.tableId ??
        (await inTx(
          async (tx) => (await createTable(tx, { label: "Destination", zoneId: v.zoneId })).id,
        ));
      if (destination === "split table")
        await inTx(async (tx) =>
          joinTables(tx, v.cfg, moving.from.partyId, tableId, {
            operatorId: SAM,
            expectedPartyRevision: await partyRevision(moving.from.partyId),
            otherPartyId: null,
          }),
        );
      const arrive = orderGroupTransfer.groupArrivingDishes;
      const probe = vi
        .spyOn(orderGroupTransfer, "groupArrivingDishes")
        .mockImplementation(async (...args) => {
          await arrive(...args);
          throw new AppError("management.request_invalid", { field: "arrival_probe" });
        });
      try {
        await refusedWritingNothing(
          () =>
            inTx(async (tx) =>
              destination === "split table"
                ? splitTable(tx, v.cfg, moving.from.partyId, tableId, moving.billId, {
                    expectedPartyRevision: await partyRevision(moving.from.partyId),
                    operatorId: SAM,
                  })
                : moveBill(
                    tx,
                    v.cfg,
                    moving.billId,
                    { tableId },
                    {
                      operatorId: SAM,
                      partyId: moving.from.partyId,
                      expectedPartyRevision: await partyRevision(moving.from.partyId),
                      otherPartyId: target?.partyId ?? null,
                      ...(target === null
                        ? {}
                        : { expectedOtherPartyRevision: await partyRevision(target.partyId) }),
                    },
                  ),
            ),
          { code: "management.request_invalid", params: { field: "arrival_probe" } },
        );
      } finally {
        probe.mockRestore();
      }
    },
  );

  it("moving a bill to a seated party keeps the arriving bill and its draft separate from the party's own", async () => {
    const v = await setupVenue();
    const moving = await movingFamily(v, "held");
    const target = await seated(v, "Receiving table");
    const own = await billDraft(v, target.partyId, target.tabId);
    const freshBefore = await storedLines(moving.draft.id);
    const ownBefore = await draftRow(own.id);
    const result = await inTx(async (tx) =>
      moveBill(
        tx,
        v.cfg,
        moving.billId,
        { tableId: target.tableId },
        {
          operatorId: ALEX,
          partyId: moving.from.partyId,
          expectedPartyRevision: await partyRevision(moving.from.partyId),
          otherPartyId: target.partyId,
          expectedOtherPartyRevision: await partyRevision(target.partyId),
        },
      ),
    );
    expect(result).toEqual({ partyId: target.partyId, billId: moving.billId });
    expect(await draftRow(moving.draft.id)).toMatchObject({
      state: "open",
      revision: 1,
      partyId: target.partyId,
      billId: moving.billId,
    });
    expect(await draftRow(own.id)).toEqual(ownBefore);
    expect(ownBefore).toMatchObject({
      state: "open",
      partyId: target.partyId,
      billId: target.tabId,
    });
    expect(await storedLines(moving.draft.id)).toEqual([
      { ...freshBefore[0], slot: 1, joinGroupId: null },
      { ...freshBefore[1], afterGroupId: null },
    ]);
    const reads = await draftsOf(target.partyId);
    expect(reads).toHaveLength(2);
    expect(reads.find((row) => row.id === own.id)!.lines).toEqual(own.lines);
    expect(reads.find((row) => row.id === moving.draft.id)!.lines.map((line) => line.id)).toEqual([
      ...lineIds(moving.draft),
    ]);
    expect(await draftsOf(moving.from.partyId)).toEqual([]);
    expect((await inTx((tx) => readPartyAllergy(tx, target.partyId))).ticks).toHaveLength(2);
    expect(
      (await ticketItemsWithBill(db)).every((item) => item.workingOrderId !== moving.billId),
    ).toBe(true);
  });

  it("retains fresh identities and positions through save and takeover without changing bill facts", async () => {
    const v = await setupVenue();
    const { partyId, tabId, tableId } = await seated(v);
    const { draft } = await withBillFamily(v, partyId, tabId);
    const before = await db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, tabId));
    const saved = await save(v, partyId, ALEX, draft.id, draft.revision, [
      draft.lines[1]!,
      draft.lines[0]!,
    ]);
    expect(saved.lines.map((line) => line.id)).toEqual([draft.lines[1]!.id, draft.lines[0]!.id]);
    expect((await storedLines(draft.id)).map(({ id, position }) => ({ id, position }))).toEqual([
      { id: draft.lines[1]!.id, position: 1 },
      { id: draft.lines[0]!.id, position: 2 },
    ]);
    expect(await unsentDraftsAt(tableId)).toEqual([
      {
        billId: tabId,
        billNumber: 1,
        ownerId: ALEX,
        ownerName: "Alex",
        savedAt: await savedAtOf(draft.id),
        lineCount: 2,
        dishCount: 2,
      },
    ]);
    const taken = await takeOver(partyId, draft.id, SAM, saved.revision);
    expect(taken.lines).toEqual(saved.lines);
    expect(
      await db.select().from(workingOrderLines).where(eq(workingOrderLines.workingOrderId, tabId)),
    ).toEqual(before);
  });

  it("sends fresh dishes once, keeps the existing bill allergy identity and replays without writes", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const { draft, parentId, extraId } = await withBillFamily(v, partyId, tabId);
    const allergy = await inTx(async (tx) =>
      savePartyAllergy(
        tx,
        partyId,
        await partyRevision(partyId),
        { answer: "allergies", guests: [{ who: "Window", allergens: { milk: {} } }] },
        ALEX,
      ),
    );
    await inTx((tx) =>
      setAllergyLineTicks(tx, partyId, [
        { guestId: allergy.guests[0]!.id, workingLineId: parentId },
        { guestId: allergy.guests[0]!.id, draftLineId: draft.lines[0]!.id },
      ]),
    );
    const input = {
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevision(partyId),
      operatorId: ALEX,
      expectedEdit: await expectedDraftEditForTest(db, draft),
      draftRevision: draft.revision,
      groups: [{ lineIds: lineIds(draft), release: "fire" as const }],
    };
    const sending = inTx((tx) => submitDraft(tx, v.cfg, partyId, draft.id, input));
    await expect(sending).resolves.toMatchObject({
      tabId,
      draft: null,
      groups: [{ state: "fired" }],
    });
    const sent = await sending;
    const rows = await db.select().from(workingOrderLines).orderBy(workingOrderLines.lineNo);
    expect(rows).toHaveLength(4);
    expect(rows.map((line) => line.id).slice(0, 2)).toEqual([parentId, extraId]);
    expect(rows.slice(0, 2).every((line) => line.groupId === null)).toBe(true);
    expect(rows.slice(2).every((line) => line.groupId === sent.groups[0]!.id)).toBe(true);
    expect(sent.groups[0]!.lineIds).toHaveLength(2);
    expect(await storedLines(draft.id)).toEqual([]);
    expect((await inTx((tx) => readPartyAllergy(tx, partyId))).ticks).toEqual(
      expect.arrayContaining([
        { guestId: allergy.guests[0]!.id, draftLineId: null, workingLineId: parentId },
        {
          guestId: allergy.guests[0]!.id,
          draftLineId: null,
          workingLineId: rows.find((line) => line.productId === v.productId.beer)!.id,
        },
      ]),
    );
    expect((await inTx((tx) => readPartyAllergy(tx, partyId))).ticks).toHaveLength(2);
    const beforeReplay = await everything();
    expect(await inTx((tx) => submitDraft(tx, v.cfg, partyId, draft.id, input))).toEqual(sent);
    expect(await everything()).toEqual(beforeReplay);
  });

  it("a fresh send can join a held group on another bill without changing existing charges", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const { draft, parentId } = await withBillFamily(v, partyId, tabId);
    const otherBill = randomUUID();
    await inTx((tx) =>
      workingOrderOpen.createOpenOrder(tx, v.cfg, otherBill, [], "Bill 2", {
        partyId,
        existingService: true,
        copyServiceContextFrom: tabId,
      }),
    );
    const existing = await inTx(async (tx) =>
      submitGroups(tx, v.cfg, partyId, {
        billId: otherBill,
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevision(partyId),
        operatorId: SAM,
        groups: [{ lines: [{ menuItemId: v.offer("beer"), quantity: "1" }], release: "hold" }],
      }),
    );
    const sending = inTx(async (tx) =>
      submitDraft(tx, v.cfg, partyId, draft.id, {
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevision(partyId),
        operatorId: ALEX,
        expectedEdit: await expectedDraftEditForTest(db, draft),
        draftRevision: draft.revision,
        groups: [
          { lineIds: [draft.lines[0]!.id], release: "hold", joinGroupId: existing.groups[0]!.id },
        ],
      }),
    );
    await expect(sending).resolves.toMatchObject({
      tabId,
      groups: [{ id: existing.groups[0]!.id, state: "held", displayNumber: 1 }],
    });
    expect(
      await db.select().from(workingOrderLines).where(eq(workingOrderLines.id, parentId)),
    ).toMatchObject([
      {
        workingOrderId: tabId,
        groupId: null,
        unitPriceGross: 1200,
        lineTotal: 1200,
      },
    ]);
    expect(
      (await db.select().from(workingOrderLines)).filter(
        (line) => line.productId === v.productId.beer && line.workingOrderId === tabId,
      ),
    ).toMatchObject([
      {
        groupId: existing.groups[0]!.id,
        workingOrderId: tabId,
        unitPriceGross: 300,
        lineTotal: 300,
      },
    ]);
    expect(await db.select().from(orderGroups)).toHaveLength(1);
  });

  it("a later routing refusal rolls back both fresh groups and leaves the draft and bill unchanged", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const { draft } = await withBillFamily(v, partyId, tabId);
    const fire = workingOrderKitchenFire.fireLines;
    let calls = 0;
    const probe = vi
      .spyOn(workingOrderKitchenFire, "fireLines")
      .mockImplementation(async (...args) => {
        const result = await fire(...args);
        if (++calls === 2) throw new AppError("station.no_default", { dishes: "X" });
        return result;
      });
    try {
      await refusedWritingNothing(
        () =>
          submit(v, partyId, draft, ALEX, [
            { lineIds: [draft.lines[0]!.id], release: "hold" },
            { lineIds: [draft.lines[1]!.id], release: "fire" },
          ]),
        { code: "station.no_default", params: { dishes: "X" } },
      );
      expect(calls).toBe(2);
    } finally {
      probe.mockRestore();
    }
  });

  it("a missing fresh destination retains the draft and every original bill row", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const { draft } = await withBillFamily(v, partyId, tabId);
    await refusedWritingNothing(
      () =>
        inTx(async (tx) =>
          submitDraft(tx, v.cfg, partyId, draft.id, {
            submissionId: randomUUID(),
            expectedPartyRevision: await partyRevision(partyId),
            operatorId: ALEX,
            expectedEdit: await expectedDraftEditForTest(db, draft),
            draftRevision: draft.revision,
            groups: [{ lineIds: lineIds(draft), release: "hold", joinGroupId: randomUUID() }],
          }),
        ),
      { code: "group.not_found" },
    );
  });

  it("a partial fresh send retains the unsent row and the existing bill family", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const { draft, parentId } = await withBillFamily(v, partyId, tabId);
    const before = await db.select().from(workingOrderLines).orderBy(asc(workingOrderLines.lineNo));
    const sent = await submit(v, partyId, draft, ALEX, [
      { lineIds: [draft.lines[0]!.id], release: "hold" },
    ]);
    expect(sent.draft!.lines).toEqual([draft.lines[1]!]);
    expect(await draftRow(draft.id)).toMatchObject({ state: "open", revision: 1 });
    expect(
      (await db.select().from(workingOrderLines).orderBy(asc(workingOrderLines.lineNo))).slice(
        0,
        2,
      ),
    ).toEqual(before);
    expect(
      (await ticketItemsWithBill(db)).some((line) => line.workingOrderLineId === parentId),
    ).toBe(false);
  });

  it("transfers a colleague's fresh rows in place and leaves the taker's other bill alone", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const { draft } = await withBillFamily(v, partyId, tabId);
    const own = await saveOnSeparateBill(v, partyId, SAM, null, 0, [item(v, "beer", { slot: 1 })]);
    const before = await db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, tabId));
    const taken = await takeOver(partyId, draft.id, SAM, draft.revision);
    expect(taken.id).toBe(draft.id);
    expect(taken.lines.map((line) => line.id)).toEqual([draft.lines[0]!.id, draft.lines[1]!.id]);
    expect(await draftsOf(partyId)).toEqual([taken, own]);
    expect(await draftRow(draft.id)).toMatchObject({ state: "open", ownerId: SAM });
    expect(
      await db.select().from(workingOrderLines).where(eq(workingOrderLines.workingOrderId, tabId)),
    ).toEqual(before);
  });

  it("sends fresh rows without changing the existing bill family", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const { draft, parentId } = await withBillFamily(v, partyId, tabId);
    const before = await db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, tabId));
    const sent = await submit(v, partyId, draft, ALEX, [
      { lineIds: lineIds(draft), release: "fire" },
    ]);
    expect(sent.draft).toBeNull();
    expect(await draftRow(draft.id)).toMatchObject({ state: "submitted", revision: 1 });
    const after = await db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, tabId));
    expect(after.filter((line) => line.id === parentId || line.parentLineId === parentId)).toEqual(
      before,
    );
  });

  it("counts only the fresh unsent rows when the bill already contains a family", async () => {
    const v = await setupVenue();
    const { partyId, tabId, tableId } = await seated(v);
    const { draft } = await withBillFamily(v, partyId, tabId);
    await family(v, tabId);
    expect(await unsentDraftsAt(tableId)).toEqual([
      {
        billId: tabId,
        billNumber: 1,
        ownerId: ALEX,
        ownerName: "Alex",
        savedAt: await savedAtOf(draft.id),
        lineCount: 2,
        dishCount: 2,
      },
    ]);
  });

  it("retains the existing working-line allergy tick through fresh placement save and takeover", async () => {
    const v = await setupVenue();
    const { partyId, tabId } = await seated(v);
    const { draft, parentId } = await withBillFamily(v, partyId, tabId);
    const allergy = await inTx(async (tx) =>
      savePartyAllergy(
        tx,
        partyId,
        await partyRevision(partyId),
        { answer: "allergies", guests: [{ who: "Window", allergens: { milk: {} } }] },
        ALEX,
      ),
    );
    await inTx((tx) =>
      setAllergyLineTicks(tx, partyId, [
        { guestId: allergy.guests[0]!.id, workingLineId: parentId },
      ]),
    );
    const ticks = (await inTx((tx) => readPartyAllergy(tx, partyId))).ticks;
    expect(ticks).toEqual([
      { guestId: allergy.guests[0]!.id, workingLineId: parentId, draftLineId: null },
    ]);
    const saved = await save(v, partyId, ALEX, draft.id, draft.revision, [
      { ...draft.lines[0]!, slot: 0 },
      draft.lines[1]!,
    ]);
    expect((await inTx((tx) => readPartyAllergy(tx, partyId))).ticks).toEqual(ticks);
    const taken = await takeOver(partyId, draft.id, SAM, saved.revision);
    expect(taken.lines[0]).toMatchObject({ id: draft.lines[0]!.id, slot: 0 });
    expect((await inTx((tx) => readPartyAllergy(tx, partyId))).ticks).toEqual(ticks);
  });
});

describe("send-time fresh combining", () => {
  /** The party's dish lines in line order, each cohort named by the order it first appears in. */
  async function linesWithCohort(partyId: string) {
    const rows = await db
      .select({
        quantity: workingOrderLines.quantity,
        groupId: workingOrderLines.groupId,
        cohortId: workingOrderLines.cohortId,
      })
      .from(workingOrderLines)
      .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
      .where(and(eq(workingOrders.partyId, partyId), isNotNull(workingOrderLines.cohortId)))
      .orderBy(asc(workingOrderLines.lineNo));
    const names = new Map<string, string>();
    return rows.map(({ cohortId, ...row }) => {
      if (!names.has(cohortId!)) names.set(cohortId!, "abcdefgh"[names.size]!);
      return { ...row, cohort: names.get(cohortId!)! };
    });
  }

  it("combines whole split lines per chosen destination, ignoring old slots and noMerge", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "beer", { noMerge: true, slot: 1 }),
      item(v, "beer", { noMerge: true, slot: 2, quantity: "2" }),
      item(v, "beer", { noMerge: true, slot: 2 }),
      item(v, "beer", { noMerge: true, slot: 3 }),
    ]);
    const sent = await submit(v, partyId, draft, ALEX, [
      { lineIds: lineIds(draft).slice(0, 2), release: "fire" },
      { lineIds: lineIds(draft).slice(2), release: "hold" },
    ]);
    // Each destination's beers combine into one cohort, stored one line per portion (A803).
    const [fired, held] = sent.groups.map((group) => group.id);
    expect(await linesWithCohort(partyId)).toEqual([
      { quantity: 1000, groupId: fired, cohort: "a" },
      { quantity: 1000, groupId: fired, cohort: "a" },
      { quantity: 1000, groupId: fired, cohort: "a" },
      { quantity: 1000, groupId: held, cohort: "b" },
      { quantity: 1000, groupId: held, cohort: "b" },
    ]);
    expect(await ticketItemsWithBill(db)).toHaveLength(5);
    expect(sent.draft).toBeNull();
  });

  it("combines only unassigned rows and moves each guest's tick to its separate dish", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(
      v,
      partyId,
      ALEX,
      null,
      0,
      [0, 1, 2, 3].map(() => item(v, "beer", { noMerge: true })),
    );
    const allergy = await inTx(async (tx) =>
      savePartyAllergy(
        tx,
        partyId,
        await partyRevision(partyId),
        {
          answer: "allergies",
          guests: [
            { who: "Window", allergens: { milk: {} } },
            { who: "Door", allergens: { eggs: {} } },
          ],
        },
        ALEX,
      ),
    );
    await inTx((tx) =>
      setAllergyLineTicks(tx, partyId, [
        { guestId: allergy.guests[0]!.id, draftLineId: draft.lines[0]!.id },
        { guestId: allergy.guests[1]!.id, draftLineId: draft.lines[1]!.id },
      ]),
    );
    await submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "fire" }]);
    const rows = await db.select().from(workingOrderLines).orderBy(workingOrderLines.lineNo);
    // The two unticked beers combine into one cohort of two portions (A803).
    expect(rows.map((line) => line.quantity)).toEqual([1000, 1000, 1000, 1000]);
    expect((await linesWithCohort(partyId)).map((line) => line.cohort)).toEqual([
      "a",
      "b",
      "c",
      "c",
    ]);
    expect((await inTx((tx) => readPartyAllergy(tx, partyId))).ticks).toEqual(
      expect.arrayContaining([
        { guestId: allergy.guests[0]!.id, draftLineId: null, workingLineId: rows[0]!.id },
        { guestId: allergy.guests[1]!.id, draftLineId: null, workingLineId: rows[1]!.id },
      ]),
    );
    expect((await inTx((tx) => readPartyAllergy(tx, partyId))).ticks).toHaveLength(2);
    expect(await storedLines(draft.id)).toEqual([]);
  });

  it.each(["note", "options", "extras", "course", "fraction"] as const)(
    "keeps split dishes separate when their %s differs",
    async (difference) => {
      const v = await setupVenue();
      const { partyId } = await seated(v);
      if (difference === "fraction") {
        await inTx(async (tx) => {
          const [kg] = await tx.select({ id: units.id }).from(units).where(eq(units.seedKey, "kg"));
          await updateProduct(tx, v.productId.burger, { unitId: kg!.id });
          await publishWorkingMenu(tx, v.menuId);
        });
      }
      const first = item(v, "burger", { options: [v.rare], noMerge: true });
      const changed = {
        note: { note: "No salt" },
        options: { options: [v.well] },
        extras: {
          extras: [
            { listId: v.sauceListId, picks: [{ productId: v.productId.sauce, quantity: 1 }] },
          ],
        },
        course: { courseId: v.courseId },
        fraction: { quantity: "0.500" },
      }[difference];
      const draft = await save(v, partyId, ALEX, null, 0, [first, { ...first, ...changed }]);
      await submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "hold" }]);
      const parents = (await db.select().from(workingOrderLines)).filter(
        (line) => line.parentLineId === null,
      );
      expect(parents).toHaveLength(2);
      expect(parents.map((line) => line.quantity)).toEqual([
        1000,
        difference === "fraction" ? 500 : 1000,
      ]);
    },
  );
});

describe("A803: weighed and measured adds never merge", () => {
  /** Fish sold in millilitres, and the menu published again. */
  async function fishInMillilitres(v: Venue): Promise<void> {
    await inTx(async (tx) => {
      const ml = await createUnit(
        tx,
        {
          staffName: "Millilitre",
          staffAbbreviation: "ml",
          name: { en: "Millilitre" },
          abbreviation: { en: "ml" },
          precision: 0,
          measure: true,
        },
        LOCALE,
      );
      await assignProductUnit(tx, v.productId.fish, ml.id);
      await publishWorkingMenu(tx, v.menuId);
    });
  }

  it("A803: two 200 ml adds saved in one draft stay two lines, and a measured fact a request carries changes nothing", async () => {
    const v = await setupVenue();
    await fishInMillilitres(v);
    const { partyId } = await seated(v);

    const saved = await save(v, partyId, ALEX, null, 0, [
      item(v, "fish", { quantity: "200" }),
      { ...item(v, "fish", { quantity: "200" }), measured: false },
      item(v, "beer"),
      { ...item(v, "beer"), measured: true },
    ]);

    expect(saved.lines.map((line) => [line.menuItemId, line.quantity])).toEqual([
      [v.offer("fish"), "200.000"],
      [v.offer("fish"), "200.000"],
      [v.offer("beer"), "2.000"],
    ]);
  });

  it("A803: two 200 ml glasses of a wine sold in millilitres stay two lines", async () => {
    const v = await setupVenue();
    await inTx(async (tx) => {
      const ml = await createUnit(
        tx,
        {
          staffName: "Millilitre",
          staffAbbreviation: "ml",
          name: { en: "Millilitre" },
          abbreviation: { en: "ml" },
          precision: 0,
          measure: true,
        },
        LOCALE,
      );
      await assignProductUnit(tx, v.productId.wine, ml.id);
      await publishWorkingMenu(tx, v.menuId);
    });
    const { partyId } = await seated(v);

    const saved = await save(v, partyId, ALEX, null, 0, [
      item(v, "wine", { variantId: v.glass, quantity: "200" }),
      item(v, "wine", { variantId: v.glass, quantity: "200" }),
    ]);

    expect(saved.lines.map((line) => line.quantity)).toEqual(["200.000", "200.000"]);
  });

  it("A803: two lines of a menu item the zone does not offer merge as before", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const line = await beerFromAnotherMenu(v);
    const saved = await save(v, partyId, ALEX, null, 0, [line, line]);

    expect(saved.lines.map((line) => [line.quantity, line.unavailable])).toEqual([["2.000", true]]);
  });

  it("A803: two 200 ml lines of a draft are sent as two lines", async () => {
    const v = await setupVenue();
    await fishInMillilitres(v);
    const { partyId } = await seated(v);
    const saved = await save(v, partyId, ALEX, null, 0, [
      item(v, "fish", { quantity: "200" }),
      item(v, "fish", { quantity: "200" }),
    ]);

    await submit(v, partyId, saved, ALEX, [{ lineIds: lineIds(saved), release: "fire" }]);

    expect((await tabLines(partyId)).map((line) => line.quantity)).toEqual([200000, 200000]);
  });
});

describe("A803 portions: a sent table order stores one line per portion", () => {
  const sauce = (v: Venue) => [
    { listId: v.sauceListId, picks: [{ productId: v.productId.sauce, quantity: 1 }] },
  ];

  /** Each dish line on the party's bills with the portion it holds, in line order. */
  async function boundDishes(partyId: string) {
    return db
      .select({
        id: workingOrderLines.id,
        productId: workingOrderLines.productId,
        quantity: workingOrderLines.quantity,
        portionId: sql<
          string | null
        >`case when ${workingOrderLines.cohortId} is not null then ${workingOrderLines.id} end`,
        cohortId: workingOrderLines.cohortId,
        ordinal: workingOrderLines.cohortOrdinal,
        measured: sql`not ${workingOrderLines.wholePortion}`.mapWith((value) => Boolean(value)),
      })
      .from(workingOrderLines)
      .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
      .where(and(eq(workingOrders.partyId, partyId), isNull(workingOrderLines.parentLineId)))
      .orderBy(asc(workingOrderLines.lineNo));
  }

  async function allergyGuests(partyId: string, names: string[]) {
    return inTx(async (tx) =>
      savePartyAllergy(
        tx,
        partyId,
        await partyRevision(partyId),
        {
          answer: "allergies",
          guests: names.map((who) => ({ who, allergens: { milk: {} } })),
        },
        ALEX,
      ),
    );
  }

  it("A803 portions: submitting 2 × burger with cheese writes two portions, each with its own cheese and ticket item", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "burger", { options: [v.rare], extras: sauce(v), quantity: "2" }),
    ]);

    await submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "fire" }]);

    const dishes = await boundDishes(partyId);
    expect(dishes.map((d) => [d.productId, d.quantity, d.ordinal, d.measured])).toEqual([
      [v.productId.burger, 1000, 1, false],
      [v.productId.burger, 1000, 2, false],
    ]);
    expect(new Set(dishes.map((d) => d.portionId)).size).toBe(2);
    expect(dishes[0]!.cohortId).toBe(dishes[1]!.cohortId);
    const extras = (await db.select().from(workingOrderLines)).filter(
      (line) => line.parentLineId !== null,
    );
    expect(
      extras
        .map((e) => [e.productId, e.quantity, e.parentLineId])
        .sort((a, b) => String(a[2]).localeCompare(String(b[2]))),
    ).toEqual(
      dishes
        .map((d) => [v.productId.sauce, 1000, d.id])
        .sort((a, b) => String(a[2]).localeCompare(String(b[2]))),
    );
    const tickets = await db
      .select({ lineId: ticketItems.workingOrderLineId })
      .from(ticketItems)
      .where(
        inArray(
          ticketItems.workingOrderLineId,
          dishes.map((d) => d.id),
        ),
      );
    expect(tickets.map((t) => t.lineId).sort()).toEqual(dishes.map((d) => d.id).sort());
  });

  it("A803 portions: a draft's allergy tick reaches every portion", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "burger", { options: [v.rare], quantity: "2" }),
      item(v, "fish"),
    ]);
    const state = await allergyGuests(partyId, ["Window seat"]);
    await inTx((tx) =>
      setAllergyLineTicks(tx, partyId, [
        { guestId: state.guests[0]!.id, draftLineId: draft.lines[0]!.id },
      ]),
    );

    await submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "fire" }]);

    const burgers = (await boundDishes(partyId)).filter((d) => d.productId === v.productId.burger);
    expect(burgers).toHaveLength(2);
    const ticks = (await inTx((tx) => readPartyAllergy(tx, partyId))).ticks;
    expect(ticks.map((t) => [t.guestId, t.draftLineId, t.workingLineId]).sort()).toEqual(
      burgers.map((b) => [state.guests[0]!.id, null, b.id]).sort(),
    );
  });

  it("A803 portions: a direct send of 2 × burger and a ticked salad ticks the salad only, and a tick on the burger line reaches both portions", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);

    await inTx(async (tx) =>
      submitGroups(tx, v.cfg, partyId, {
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevision(partyId),
        operatorId: ALEX,
        groups: [
          {
            release: "fire",
            lines: [
              { menuItemId: v.offer("burger"), quantity: "2", options: [v.rare] },
              { menuItemId: v.offer("fish"), quantity: "1" },
            ],
          },
        ],
        allergy: {
          party: {
            answer: "allergies",
            guests: [
              { who: "Salad guest", allergens: { milk: {} }, note: null },
              { who: "Burger guest", allergens: { eggs: {} }, note: null },
            ],
          },
          ticks: [
            { line: { kind: "submitted", groupIndex: 0, lineIndex: 1 }, guestIndex: 0 },
            { line: { kind: "submitted", groupIndex: 0, lineIndex: 0 }, guestIndex: 1 },
          ],
        },
      }),
    );

    const dishes = await boundDishes(partyId);
    const burgers = dishes.filter((d) => d.productId === v.productId.burger);
    const fish = dishes.filter((d) => d.productId === v.productId.fish);
    expect([burgers.length, fish.length]).toEqual([2, 1]);
    const state = await inTx((tx) => readPartyAllergy(tx, partyId));
    const guestOf = (who: string) => state.guests.find((g) => g.who === who)!.id;
    expect(state.ticks.map((t) => [t.guestId, t.workingLineId]).sort()).toEqual(
      [
        [guestOf("Salad guest"), fish[0]!.id],
        ...burgers.map((b) => [guestOf("Burger guest"), b.id]),
      ].sort(),
    );
  });

  it("A803 portions: two 200 ml adds submit as two portions", async () => {
    const v = await setupVenue();
    await inTx(async (tx) => {
      const ml = await createUnit(
        tx,
        {
          staffName: "Millilitre",
          staffAbbreviation: "ml",
          name: { en: "Millilitre" },
          abbreviation: { en: "ml" },
          precision: 0,
          measure: true,
        },
        LOCALE,
      );
      await assignProductUnit(tx, v.productId.fish, ml.id);
      await publishWorkingMenu(tx, v.menuId);
    });
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "fish", { quantity: "200" }),
      item(v, "fish", { quantity: "200" }),
    ]);

    await submit(v, partyId, draft, ALEX, [{ lineIds: lineIds(draft), release: "fire" }]);

    const dishes = await boundDishes(partyId);
    expect(dishes.map((d) => [d.quantity, d.ordinal, d.measured])).toEqual([
      [200000, 1, true],
      [200000, 1, true],
    ]);
    expect(dishes[0]!.cohortId).not.toBe(dishes[1]!.cohortId);
  });

  it("A803 portions: a replayed submit writes no second portion", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "burger", { options: [v.rare], quantity: "2" }),
    ]);
    const submissionId = randomUUID();
    const partyRev = await partyRevision(partyId);
    const groups = [{ lineIds: lineIds(draft), release: "fire" as const }];
    const sameSend = {
      submissionId,
      partyRevision: partyRev,
      expectedEdit: await expectedDraftEditForTest(db, draft),
    };
    const first = await submit(v, partyId, draft, ALEX, groups, sameSend);
    const portions = await boundDishes(partyId);

    const replay = await submit(v, partyId, draft, ALEX, groups, sameSend);

    expect(replay).toEqual(first);
    expect(portions).toHaveLength(2);
    expect(await boundDishes(partyId)).toEqual(portions);
  });

  it("A803 portions: two racing submits of one draft write one set", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(v, partyId, ALEX, null, 0, [
      item(v, "burger", { options: [v.rare], quantity: "2" }),
    ]);
    const groups = [{ lineIds: lineIds(draft), release: "fire" as const }];
    const partyRev = await partyRevision(partyId);
    const expectedEdit = await expectedDraftEditForTest(db, draft);
    // Both sends hold the same observation before either begins, as two tills tapping Send at once.
    let open!: () => void;
    const barrier = new Promise<void>((resolve) => (open = resolve));
    const send = async () => {
      await barrier;
      return submit(v, partyId, draft, ALEX, groups, { partyRevision: partyRev, expectedEdit });
    };
    const racing = Promise.allSettled([send(), send()]);
    open();
    const outcomes = await racing;

    expect(outcomes.map((o) => o.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(outcomes.find((o) => o.status === "rejected")).toMatchObject({
      reason: { code: "draft.out_of_date" },
    });
    expect(await boundDishes(partyId)).toHaveLength(2);
    expect((await boundDishes(partyId)).map((d) => d.ordinal)).toEqual([1, 2]);
  });

  it("A803 portions: a send of 100 of one dish is refused and writes nothing; 99 goes", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const tooMany = await save(v, partyId, ALEX, null, 0, [
      item(v, "burger", { options: [v.rare], extras: sauce(v), quantity: "100" }),
    ]);

    await expect(
      submit(v, partyId, tooMany, ALEX, [{ lineIds: lineIds(tooMany), release: "fire" }]),
    ).rejects.toMatchObject({ code: "tab.portions_too_many", params: { limit: 99 } });
    expect(await boundDishes(partyId)).toEqual([]);

    const { partyId: other } = await seated(v, "Table 2");
    const most = await save(v, other, ALEX, null, 0, [
      item(v, "burger", { options: [v.rare], extras: sauce(v), quantity: "99" }),
    ]);
    await submit(v, other, most, ALEX, [{ lineIds: lineIds(most), release: "fire" }]);
    expect(await boundDishes(other)).toHaveLength(99);
  });
});

it("saves and updates every line of a 32,767-dish draft", async () => {
  const v = await setupVenue();
  const { partyId } = await seated(v);
  const lines = Array.from({ length: 32767 }, () => item(v, "beer", { noMerge: true }));
  const first = await save(v, partyId, ALEX, null, 0, lines);
  expect(first.lines).toHaveLength(32767);
  expect((await storedLines(first.id)).map((row) => row.id)).toEqual(
    first.lines.map((row) => row.id),
  );
  const updated = await save(
    v,
    partyId,
    ALEX,
    first.id,
    first.revision,
    first.lines.map((line) => ({ ...line, quantity: "2" })),
  );
  const stored = await storedLines(updated.id);
  expect(stored.map((row) => row.id)).toEqual(first.lines.map((row) => row.id));
  expect(stored.every((row) => row.quantity === 2000)).toBe(true);
});
