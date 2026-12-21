import { seedPerson } from "@waitron/db/testing/seed.js";
import { ADJUSTMENTS_PERMISSIONS } from "@waitron/adjustments";
import { registerModulePermissions } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { floorLabelSuffix } from "./testing/floor-label.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { expectedDraftEditForTest } from "./testing/draft-command-fixture.js";
import { saveDraftForTest as saveDraft } from "./testing/draft-command-fixture.js";
import { sql } from "drizzle-orm";
import { adjustments, createAdjustmentReason } from "@waitron/adjustments";
import { applyAdjustment } from "./adjustments-apply.js";
import { setRoutingCell } from "@waitron/venue-service";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  assignMenuToVenue,
  assignProductUnit,
  createUnit,
  menuItems,
  createMenu,
  createCategory,
  createExtraList,
  createProduct,
  writeProductModifiers,
} from "@waitron/menu";
import {
  diningTables,
  orderGroups,
  kitchenCourses,
  serviceCommands,
  ticketItems,
  parties,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";

import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import { nodeId as brandNodeId, seriesId as brandSeriesId } from "@waitron/shared";
import { createDepartment, createServiceZone } from "@waitron/venue-service";
import { cancelItemForTest } from "./testing/cancel-line.js";
import { setCourseWarningMinutes } from "./testing/release-reminder.js";
import { deploymentEnvironment } from "./config.js";
import { ALL_MODULES, VENUE_SERVICE } from "./modules.js";
import { submitDraft, type Draft, type DraftLineInput } from "./order-drafts.js";
import { reorderHeldGroups } from "./order-group-edits.js";
import { bumpGroupReady } from "./order-group-readiness.js";
import { fireGroup, fireHeldLine } from "./order-group-release.js";
import { type GroupLine } from "./order-group-submission.js";
import { snoozeReminder, unsnoozeReminder } from "./order-group-reminders.js";
import { readCourseLateness } from "./table-signals.js";
import { readCurrentOrders, listOrderGroups, releaseReminder } from "./order-group-reads.js";
import { type GroupRelease } from "./order-group-records.js";
import { moveLinesToGroup, submitGroups } from "./testing/group-composition-fixture.js";
import { placeGroupedRound } from "./testing/group-submit-fixture.js";
import { createTable } from "./testing/live-table.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { paySavedBillInCash } from "./testing/bill-payment-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { republishMenus } from "./testing/publish-menu.js";
import { finishTable, seatTable } from "./testing/party-close-fixture.js";
import { listTablesWithState } from "./working-order-table-state.js";
import { markGroupServed, markServed, unmarkServed } from "./working-order-serving.js";
import { readTabLines } from "./stored-order-lines.js";
import "./errors.js";
import { mergeBills, splitBill } from "./testing/bill-action-fixture.js";
import { joinTables } from "./testing/table-action-fixture.js";
import { nifWithControlLetter } from "@waitron/fiscal-verifactu/src/testing/seed.js";
import {
  counterFixtureOperator,
  deviceRequestCfg,
  openTillSession,
} from "./testing/session-device.js";
import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import { createCourse } from "./kitchen.js";
import { deleteCourse } from "./course-delete.js";
import { insertPartyBill } from "./parties.js";

// The release reminder (spec §4 "Remind staff to release the next group"; plan D11), its snooze,
// and the Current orders read a waiter serves from (spec §4; D8, D18, D19).
registerModulePermissions(ADJUSTMENTS_PERMISSIONS);

const LOCALE = "es-ES";
const ALEX = "cccccccc-0000-4000-8000-00000000000a";
const MIA = "cccccccc-0000-4000-8000-00000000000b";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

let backend: FiscalBackend;
let clock: TrustedClock;
let taxIds = 0;

beforeAll(() => {
  clock = {
    now: () => {
      const instant = new Date();
      return {
        instant,
        offsetMinutes: -instant.getTimezoneOffset(),
        confident: true,
        confidence: "anchored",
        anchorAgeSeconds: 0,
      };
    },
    anchor: () => {
      throw new Error("current-orders.test: anchor() is not used");
    },
    currentAnchor: () => null,
  };
  backend = new VerifactuBackend({
    clock,
    db: suite.db,
    environment: deploymentEnvironment(process.env),
    deploymentEnvironment: deploymentEnvironment(process.env),
  });
});

const inTx = <T>(fn: (tx: Transaction) => Promise<T>): Promise<T> => withTransaction(suite.db, fn);

const DISHES = {
  croquettes: "8.00",
  steak: "22.00",
  sauce: "1.50",
  flan: "5.00",
  water: "2.00",
} as const;
type Dish = keyof typeof DISHES;

interface Venue {
  cfg: DeviceRequestConfig;
  zoneId: string;
  offer(dish: Dish): string;
  timedCourseId: string;
  extrasListId: string;
  sauceId: string;
}

async function setupVenue(): Promise<Venue> {
  for (const id of [ALEX, MIA]) await seedPerson(suite.db, { id, displayName: id });
  taxIds += 1;
  const venue = await applyVenue(
    planVenue(
      {
        country: "ES",
        taxId: nifWithControlLetter(63_000_000 + taxIds),
        legalName: "Comandas SL",
        name: "Main room",
        fiscalTerritory: "ES-common",
        invoiceLocales: [LOCALE],
        addressLine1: "Calle Mayor 1",
        addressLine2: null,
        postalCode: "28013",
        city: "Madrid",
        province: "Madrid",
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
        seriesCode: "A",
        correctiveSeriesCode: "R",
        admin: {
          displayName: "Administrator",
          pinHash: fixturePinHash("1234"),
          passwordHash: fixturePasswordHash("dashPass123"),
          email: "owner@example.test",
        },
      },
      ALL_MODULES,
    ),
    { db: suite.db, modules: ALL_MODULES },
  );
  const cfg = await deviceRequestCfg(suite.db, {
    nodeId: brandNodeId(venue.nodeId),
    seriesId: brandSeriesId(venue.seriesIds[0]!),
    locale: LOCALE,
    invoiceLocales: [LOCALE],
    simplifiedInvoiceLimit: null,
  });
  return inTx(async (tx) => {
    const menu = await createMenu(tx, { name: `Current orders menu` });
    const category = await createCategory(tx, { name: "Platos" });
    const productId = {} as Record<Dish, string>;
    // Three different names, so a row showing the customer's or the kitchen's name fails.
    for (const [dish, unitPrice] of Object.entries(DISHES) as [Dish, string][]) {
      productId[dish] = (
        await createProduct(tx, {
          categoryId: category.id,
          name: dish,
          customerName: { [LOCALE]: `menu ${dish}` },
          kitchenName: `KITCHEN ${dish}`,
          pricingUnit: "each",
          unitPrice,
        })
      ).id;
    }
    const extras = await createExtraList(
      tx,
      {
        name: "Salsas",
        customerName: null,
        kitchenName: null,
        minPicks: 0,
        maxPicks: 1,
        active: true,
        items: [{ productId: productId.sauce, maxQuantity: 1, preselected: false, price: "1.50" }],
      },
      LOCALE,
    );
    await writeProductModifiers(tx, productId.steak, [{ kind: "extras", id: extras.id }]);
    await assignMenuToVenue(tx, menu.id);
    const offers = await offerProducts(tx, { zone: "tables" });
    // Bottled water is handed over at the bar: no kitchen ticket, only a sent stamp.
    await setRoutingCell(
      tx,
      { row: { kind: "product", productId: productId.water }, zoneId: null },
      { kind: "no_preparation" },
    );
    const course = await createCourse(tx, { name: "Course with serving time" });
    return {
      cfg,
      zoneId: offers.zoneId,
      timedCourseId: course.id,
      offer: (dish: Dish) => offers.offerFor(productId[dish]),
      extrasListId: extras.id,
      sauceId: productId.sauce,
    };
  });
}

interface Seated {
  partyId: string;
  tabId: string;
  tableId: string;
}

async function seated(v: Venue): Promise<Seated> {
  return inTx(async (tx) => {
    const { id: tableId } = await createTable(tx, {
      label: `C-${floorLabelSuffix().padStart(6, "0")}`,
      zoneId: v.zoneId,
    });
    const { partyId, tabId } = await seatTable(tx, v.cfg, {
      tableId,
      guestCount: 2,
      operatorId: ALEX,
    });
    await VENUE_SERVICE.writePartyAllergy(tx, partyId, { answer: "none", guests: [] }, ALEX);
    return { partyId, tabId, tableId };
  });
}

function line(v: Venue, dish: Dish, quantity = "1"): GroupLine {
  return { menuItemId: v.offer(dish), quantity };
}

function timedLine(v: Venue, dish: Dish, quantity = "1"): GroupLine {
  return { ...line(v, dish, quantity), courseId: v.timedCourseId };
}

async function revisionOf(partyId: string): Promise<number> {
  const [row] = await suite.db
    .select({ revision: parties.revision })
    .from(parties)
    .where(eq(parties.id, partyId));
  return row!.revision;
}

interface CommandOptions {
  submissionId?: string;
  revision?: number;
}

async function args(partyId: string, opts: CommandOptions = {}) {
  return {
    submissionId: opts.submissionId ?? randomUUID(),
    expectedPartyRevision: opts.revision ?? (await revisionOf(partyId)),
    operatorId: ALEX,
  };
}

/** Submits one group; answers its id and its dish lines. */
async function group(
  v: Venue,
  partyId: string,
  release: GroupRelease,
  lines: GroupLine[],
  billId?: string,
): Promise<{ id: string; lineIds: string[] }> {
  const command = await args(partyId);
  const { groups } = await inTx((tx) =>
    submitGroups(tx, v.cfg, partyId, { ...command, billId, groups: [{ release, lines }] }),
  );
  return { id: groups[0]!.id, lineIds: groups[0]!.lineIds };
}

/** {@link group}, with each input line stored as one row, as before portions. */
async function groupedGroup(
  v: Venue,
  s: Seated,
  release: GroupRelease,
  lines: GroupLine[],
): Promise<{ id: string; lineIds: string[] }> {
  const { groups } = await inTx((tx) => placeGroupedRound(tx, v.cfg, s, { release, lines }, ALEX));
  return { id: groups[0]!.id, lineIds: groups[0]!.lineIds };
}

async function fire(v: Venue, partyId: string, groupId: string) {
  const command = await args(partyId);
  return inTx((tx) => fireGroup(tx, v.cfg, partyId, groupId, command));
}

async function serveGroup(v: Venue, partyId: string, groupId: string) {
  const command = await args(partyId);
  return inTx((tx) => markGroupServed(tx, v.cfg, partyId, groupId, command));
}

async function serve(v: Venue, partyId: string, items: { lineId: string; quantity: string }[]) {
  const command = await args(partyId);
  return inTx((tx) => markServed(tx, v.cfg, partyId, items, command));
}

async function snooze(
  v: Venue,
  partyId: string,
  groupId: string,
  minutes: number,
  opts: CommandOptions = {},
) {
  const command = await args(partyId, opts);
  return inTx((tx) => snoozeReminder(tx, v.cfg, partyId, groupId, minutes, command));
}

async function unsnooze(v: Venue, partyId: string, groupId: string, opts: CommandOptions = {}) {
  const command = await args(partyId, opts);
  return inTx((tx) => unsnoozeReminder(tx, v.cfg, partyId, groupId, command));
}

async function reorder(partyId: string, heldGroupIds: string[]) {
  const command = await args(partyId);
  return inTx((tx) => reorderHeldGroups(tx, partyId, heldGroupIds, command));
}

async function floorReminder(tableId: string) {
  const rows = await inTx((tx) => listTablesWithState(tx));
  return rows.find((row) => row.id === tableId)!.party!.reminder;
}

async function currentOrders(partyId: string) {
  return inTx((tx) => readCurrentOrders(tx, partyId));
}

async function remindAtOf(groupId: string): Promise<string | null> {
  const [row] = await suite.db
    .select({ remindAt: orderGroups.remindAt })
    .from(orderGroups)
    .where(eq(orderGroups.id, groupId));
  return row!.remindAt;
}

async function servedAtOf(lineIds: string[]) {
  return suite.db
    .select({ id: workingOrderLines.id, servedAt: workingOrderLines.servedAt })
    .from(workingOrderLines)
    .where(inArray(workingOrderLines.id, lineIds))
    .orderBy(workingOrderLines.id);
}

/** 20:mm on the test's evening, as the server stamps it. */
const T = (minute: number, hour = 20) =>
  `2026-09-28T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00.000Z`;

/** Runs `fn` with the clock set to `iso`; only `Date` is faked, so the database's timers run. */
async function at<R>(iso: string, fn: () => Promise<R>): Promise<R> {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date(iso));
    return await fn();
  } finally {
    vi.useRealTimers();
  }
}

/** Groups 1–2 fired (Croquettes, Steak ×2), groups 3–4 held (Flan, then Water), on one party. */
async function fourGroups(v: Venue) {
  const s = await seated(v);
  const g1 = await group(v, s.partyId, "fire", [timedLine(v, "croquettes")]);
  const g2 = await groupedGroup(v, s, "fire", [timedLine(v, "steak", "2")]);
  const [course] = await suite.db
    .select({ id: kitchenCourses.id, name: kitchenCourses.name })
    .from(kitchenCourses)
    .where(eq(kitchenCourses.id, v.timedCourseId));
  const g3 = await group(v, s.partyId, "hold", [{ ...line(v, "flan"), courseId: course!.id }]);
  const g4 = await group(v, s.partyId, "hold", [{ ...line(v, "water"), courseId: course!.id }]);
  return { ...s, g1, g2, g3, g4, courseName: course!.name };
}

/** {@link fourGroups} with group 1 fully served at 20:00 and group 2 at 20:05. */
async function servedUpToGroupTwo(v: Venue) {
  const s = await fourGroups(v);
  await at(T(0), () => serveGroup(v, s.partyId, s.g1.id));
  await at(T(5), () => serveGroup(v, s.partyId, s.g2.id));
  return s;
}

/** Every row a snooze could write. */
async function snapshot(partyId: string) {
  return {
    party: await suite.db.select().from(parties).where(eq(parties.id, partyId)),
    groups: await suite.db
      .select()
      .from(orderGroups)
      .where(eq(orderGroups.partyId, partyId))
      .orderBy(orderGroups.id),
    lines: await suite.db
      .select()
      .from(workingOrderLines)
      .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
      .where(eq(workingOrders.partyId, partyId))
      .orderBy(workingOrderLines.id),
    commands: await suite.db
      .select()
      .from(serviceCommands)
      .where(eq(serviceCommands.scopeId, partyId))
      .orderBy(serviceCommands.id),
  };
}

async function expectRefusedWithNothingWritten(
  partyId: string,
  attempt: () => Promise<unknown>,
  expected: { code: string; params?: Record<string, unknown> },
): Promise<void> {
  const before = await snapshot(partyId);
  await expect(attempt()).rejects.toMatchObject(expected);
  expect(await snapshot(partyId)).toEqual(before);
}

describe("releaseReminder (pure; D11)", () => {
  const fired = (id: string) => ({ id, state: "fired" as const, remindAt: null });
  const held = (id: string, remindAt: string | null = null) => ({
    id,
    state: "held" as const,
    remindAt,
  });

  it("skips an Off group without starting a later countdown until that earlier group is served", () => {
    const groups = [fired("g1"), held("g2"), held("g3")];
    const timing = (id: string) => ({ warnMinutes: id === "g2" ? null : 5 });
    expect(
      releaseReminder(
        groups,
        [
          { groupId: "g1", servedAt: T(0) },
          { groupId: "g2", servedAt: null },
        ],
        timing,
      ),
    ).toEqual({ groupId: "g3", dueAt: null });
    expect(
      releaseReminder(
        groups,
        [
          { groupId: "g1", servedAt: T(0) },
          { groupId: "g2", servedAt: T(3) },
        ],
        timing,
      ),
    ).toEqual({ groupId: "g3", dueAt: T(8) });
  });

  it("is due the interval after the latest served time of the fired groups before the first held one", () => {
    expect(
      releaseReminder(
        [fired("g1"), fired("g2"), held("g3"), held("g4")],
        [
          { groupId: "g1", servedAt: T(0) },
          { groupId: "g2", servedAt: T(5) },
          { groupId: "g2", servedAt: T(2) },
        ],
        () => ({ warnMinutes: 10 }),
      ),
    ).toEqual({ groupId: "g3", dueAt: T(15) });
  });

  it("At once is due at the latest served time with no extra minutes", () => {
    expect(
      releaseReminder(
        [fired("g1"), fired("g2"), held("g3")],
        [
          { groupId: "g1", servedAt: T(0) },
          { groupId: "g2", servedAt: T(5) },
        ],
        () => ({ warnMinutes: 0 }),
      ),
    ).toEqual({ groupId: "g3", dueAt: T(5) });
  });

  it("has no time while a dish line of an earlier fired group is unserved", () => {
    expect(
      releaseReminder(
        [fired("g1"), fired("g2"), held("g3")],
        [
          { groupId: "g1", servedAt: T(0) },
          { groupId: "g2", servedAt: null },
        ],
        () => ({ warnMinutes: 10 }),
      ),
    ).toEqual({ groupId: "g3", dueAt: null });
  });

  it("keeps no time for a snooze while an earlier fired group is unserved", () => {
    expect(
      releaseReminder(
        [fired("g1"), held("g2", T(30))],
        [{ groupId: "g1", servedAt: null }],
        () => ({ warnMinutes: 10 }),
      ),
    ).toEqual({ groupId: "g2", dueAt: null });
  });

  it("is due at the snooze once the work before it is served", () => {
    expect(
      releaseReminder(
        [fired("g1"), held("g2", T(40))],
        [{ groupId: "g1", servedAt: T(0) }],
        () => ({ warnMinutes: 10 }),
      ),
    ).toEqual({ groupId: "g2", dueAt: T(40) });
  });

  it("lets a fired group with no dish line neither hold the reminder up nor date it", () => {
    expect(
      releaseReminder(
        [fired("g1"), fired("empty"), held("g3")],
        [{ groupId: "g1", servedAt: T(0) }],
        () => ({ warnMinutes: 10 }),
      ),
    ).toEqual({ groupId: "g3", dueAt: T(10) });
  });

  it("leaves a first held group undated without an earlier completion, even when snoozed", () => {
    expect(releaseReminder([held("g1"), fired("g2")], [], () => ({ warnMinutes: 10 }))).toEqual({
      groupId: "g1",
      dueAt: null,
    });
    expect(releaseReminder([held("g1", T(20))], [], () => ({ warnMinutes: 10 }))).toEqual({
      groupId: "g1",
      dueAt: null,
    });
  });

  it("reads only the fired groups BEFORE the waiting one, and ignores lines in no group", () => {
    expect(
      releaseReminder(
        [fired("g1"), held("g2"), fired("g3")],
        [
          { groupId: "g1", servedAt: T(0) },
          { groupId: "g3", servedAt: null },
          { groupId: null, servedAt: null },
        ],
        () => ({ warnMinutes: 10 }),
      ),
    ).toEqual({ groupId: "g2", dueAt: T(10) });
  });

  it("is none with no held group, and none at all while reminders are off", () => {
    expect(
      releaseReminder([fired("g1")], [{ groupId: "g1", servedAt: T(0) }], () => ({
        warnMinutes: 10,
      })),
    ).toBeNull();
    expect(
      releaseReminder([fired("g1"), held("g2", T(20))], [], () => ({ warnMinutes: null })),
    ).toBeNull();
  });
});

describe("the reminder on the floor and in Current orders (D11)", () => {
  it("gives the Floor the first held group's reminder, dated from the served course", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const starters = await group(v, s.partyId, "fire", [timedLine(v, "croquettes")]);
    await at(T(5), () => serveGroup(v, s.partyId, starters.id));
    const mains = await group(v, s.partyId, "hold", [line(v, "steak", "4")]);
    await group(v, s.partyId, "hold", [line(v, "flan", "2")]);

    const rows = await inTx((tx) => listTablesWithState(tx));
    expect(rows.find((row) => row.id === s.tableId)!.party).toMatchObject({
      reminder: { groupId: mains.id, dueAt: T(15) },
    });
  });

  it.each(["any-time", "uncoursed"])(
    "dates the reminder from served food while an %s drink in the same group is unserved",
    async (timing) => {
      const v = await setupVenue();
      const s = await seated(v);
      const { id: starters } = await inTx((tx) => createCourse(tx, { name: "Served starter" }));
      const drinks = { name: "Drinks any time", displayOrder: 0, fireAnyTime: true };
      const courseId =
        timing === "any-time" ? (await inTx((tx) => createCourse(tx, drinks))).id : null;
      await group(v, s.partyId, "fire", [
        { ...line(v, "croquettes"), courseId: starters },
        { ...line(v, "water"), courseId },
      ]);
      const main = await group(v, s.partyId, "hold", [line(v, "steak")]);
      const starter = (await linesByName(s.partyId)).find((item) => item.name === "croquettes")!;
      await at(T(5), () => serve(v, s.partyId, [{ lineId: starter.id, quantity: "1" }]));
      const reminder = { groupId: main.id, dueAt: T(15) };
      expect(await floorReminder(s.tableId)).toEqual(reminder);
      expect((await currentOrders(s.partyId)).reminder).toEqual(reminder);
    },
  );

  it("uses stored reminders for table-held Fire-now courses and skips Off per group", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    const [first] = await suite.db
      .select()
      .from(kitchenCourses)
      .where(eq(kitchenCourses.id, v.timedCourseId));
    const { id: later } = await inTx((tx) =>
      createCourse(tx, { name: "Later course", displayOrder: 99 }),
    );
    const extra = await group(v, s.partyId, "hold", [{ ...line(v, "water"), courseId: later }]);
    await inTx(async (tx) => {
      await tx.update(kitchenCourses).set({ warnMinutes: 25 }).where(eq(kitchenCourses.id, later));
      await tx
        .update(kitchenCourses)
        .set({ heldUntilFired: false, warnMinutes: 0 })
        .where(eq(kitchenCourses.id, first!.id));
    });
    expect(await floorReminder(s.tableId)).toEqual({
      groupId: s.g3.id,
      courseName: s.courseName,
      dueAt: T(5),
    });
    expect((await currentOrders(s.partyId)).reminder).toEqual({
      groupId: s.g3.id,
      courseName: s.courseName,
      dueAt: T(5),
    });
    await inTx((tx) =>
      tx.update(kitchenCourses).set({ warnMinutes: null }).where(eq(kitchenCourses.id, first!.id)),
    );
    expect(await floorReminder(s.tableId)).toEqual({
      groupId: extra.id,
      courseName: "Later course",
      dueAt: null,
    });
    expect((await currentOrders(s.partyId)).reminder).toEqual({
      groupId: extra.id,
      courseName: "Later course",
      dueAt: null,
    });
    expect(
      (await inTx((tx) => listOrderGroups(tx, s.partyId))).groups
        .filter((group) => group.state === "held")
        .map((group) => group.id),
    ).toEqual([s.g3.id, s.g4.id, extra.id]);
  });

  it("takes the mixed group’s reminder from its earliest course, even after that course is retired", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const first = await group(v, s.partyId, "fire", [timedLine(v, "croquettes")]);
    await at(T(5), () => serveGroup(v, s.partyId, first.id));
    const a = await inTx((tx) => createCourse(tx, { name: "Early course", displayOrder: 20 }));
    const b = await inTx((tx) => createCourse(tx, { name: "Late course", displayOrder: 30 }));
    const held = await group(v, s.partyId, "hold", [
      { ...line(v, "flan"), courseId: b.id },
      { ...line(v, "water"), courseId: a.id },
    ]);
    await inTx(async (tx) => {
      await tx
        .update(kitchenCourses)
        .set({ warnMinutes: 25, active: false })
        .where(eq(kitchenCourses.id, a.id));
      await tx.update(kitchenCourses).set({ warnMinutes: 0 }).where(eq(kitchenCourses.id, b.id));
    });
    const expected = { groupId: held.id, courseName: "Early course", dueAt: T(30) };
    expect(await floorReminder(s.tableId)).toEqual(expected);
    expect((await currentOrders(s.partyId)).reminder).toEqual(expected);
  });

  it("names the remaining held course after a paid dish is cancelled", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const starters = await group(v, s.partyId, "fire", [timedLine(v, "croquettes")]);
    await at(T(5), () => serveGroup(v, s.partyId, starters.id));
    const [early, late] = await inTx(async (tx) => [
      await createCourse(tx, { name: "Early course", displayOrder: 20, warnMinutes: 25 }),
      await createCourse(tx, { name: "Late course", displayOrder: 30, warnMinutes: 10 }),
    ]);
    const held = await group(v, s.partyId, "hold", [
      { ...line(v, "water"), courseId: early.id },
      { ...line(v, "flan"), courseId: late.id },
    ]);
    await paySavedBillInCash(
      { admission: testTradingAdmission(), db: suite.db, backend, clock },
      v.cfg,
      await counterFixtureOperator(suite.db, v.cfg.origin.deviceId),
      s.tabId,
      "15.00",
    );
    const [water] = (await linesByName(s.partyId)).filter((item) => item.name === "water");
    await inTx((tx) =>
      cancelItemForTest(tx, v.cfg, s.tabId, water!.lineNo, undefined, ALEX, undefined, {
        outcome: "keep_charge",
      }),
    );
    const expected = { groupId: held.id, courseName: "Late course", dueAt: T(15) };
    expect(await floorReminder(s.tableId)).toEqual(expected);
    expect((await currentOrders(s.partyId)).reminder).toEqual(expected);
  });

  it("makes group 3 due at 20:15 when group 1 was fully served at 20:00 and group 2 at 20:05", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);

    expect(await floorReminder(s.tableId)).toEqual({
      groupId: s.g3.id,
      courseName: s.courseName,
      dueAt: T(15),
    });
    expect((await currentOrders(s.partyId)).reminder).toEqual({
      groupId: s.g3.id,
      courseName: s.courseName,
      dueAt: T(15),
    });
  });

  it("shows group 3 without a time while group 2 is not fully served", async () => {
    const v = await setupVenue();
    const s = await fourGroups(v);
    await at(T(0), () => serveGroup(v, s.partyId, s.g1.id));

    expect(await floorReminder(s.tableId)).toEqual({
      groupId: s.g3.id,
      courseName: s.courseName,
      dueAt: null,
    });

    await at(T(5), () => serve(v, s.partyId, [{ lineId: s.g2.lineIds[0]!, quantity: "1" }]));

    expect(await floorReminder(s.tableId)).toEqual({
      groupId: s.g3.id,
      courseName: s.courseName,
      dueAt: null,
    });
    expect((await currentOrders(s.partyId)).reminder).toEqual({
      groupId: s.g3.id,
      courseName: s.courseName,
      dueAt: null,
    });
  });

  it("makes it due at 20:20 when snoozed 5 minutes at 20:15, leaving group 2's served time as it was", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    const servedBefore = await servedAtOf(s.g2.lineIds);
    const revision = await revisionOf(s.partyId);

    const answer = await at(T(15), () => snooze(v, s.partyId, s.g3.id, 5));

    expect(answer).toEqual({ revision: revision + 1 });
    expect(await remindAtOf(s.g3.id)).toBe(T(20));
    expect(await floorReminder(s.tableId)).toEqual({
      groupId: s.g3.id,
      courseName: s.courseName,
      dueAt: T(20),
    });
    expect(await servedAtOf(s.g2.lineIds)).toEqual(servedBefore);
    expect(servedBefore[0]!.servedAt).toBe(T(5));
  });

  it("clears the reminder when group 3 fires, and group 4 becomes the one waiting", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    await at(T(15), () => snooze(v, s.partyId, s.g3.id, 5));

    await fire(v, s.partyId, s.g3.id);

    expect(await remindAtOf(s.g3.id)).toBeNull();
    expect(await floorReminder(s.tableId)).toEqual({
      groupId: s.g4.id,
      courseName: s.courseName,
      dueAt: null,
    });
    await at(T(30), () => serveGroup(v, s.partyId, s.g3.id));
    expect(await floorReminder(s.tableId)).toEqual({
      groupId: s.g4.id,
      courseName: s.courseName,
      dueAt: T(40),
    });
  });

  it("moves the reminder to group 4 when it is reordered ahead of group 3, clearing group 3's snooze", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    await at(T(15), () => snooze(v, s.partyId, s.g3.id, 5));

    await reorder(s.partyId, [s.g4.id, s.g3.id]);

    expect(await floorReminder(s.tableId)).toEqual({
      groupId: s.g4.id,
      courseName: s.courseName,
      dueAt: T(15),
    });
    expect(await remindAtOf(s.g3.id)).toBeNull();
  });

  it("keeps a snooze through a reorder that leaves its group where it was", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    await at(T(15), () => snooze(v, s.partyId, s.g3.id, 5));

    await reorder(s.partyId, [s.g3.id, s.g4.id]);

    expect(await remindAtOf(s.g3.id)).toBe(T(20));
    expect(await floorReminder(s.tableId)).toEqual({
      groupId: s.g3.id,
      courseName: s.courseName,
      dueAt: T(20),
    });
  });

  it("clears the snooze of a group reordered FORWARD, which a merge left behind the waiting one", async () => {
    const v = await setupVenue();
    const a = await seated(v);
    const aFired = await group(v, a.partyId, "fire", [timedLine(v, "croquettes")]);
    const aHeld = await group(v, a.partyId, "hold", [line(v, "flan")]);
    await at(T(0), () => serveGroup(v, a.partyId, aFired.id));
    const b = await seated(v);
    const bHeld = await group(v, b.partyId, "hold", [line(v, "water")]);
    await at(T(15), () => snooze(v, b.partyId, bHeld.id, 5));
    const command = {
      expectedPartyRevision: await revisionOf(a.partyId),
      otherPartyId: b.partyId,
      expectedOtherPartyRevision: await revisionOf(b.partyId),
      operatorId: ALEX,
    };
    await inTx((tx) => joinTables(tx, v.cfg, a.partyId, b.tableId, command));
    expect(await remindAtOf(bHeld.id)).toBe(T(20));
    expect(await floorReminder(a.tableId)).toEqual({ groupId: aHeld.id, dueAt: T(10) });

    await reorder(a.partyId, [bHeld.id, aHeld.id]);

    expect(await remindAtOf(bHeld.id)).toBeNull();
    expect(await floorReminder(a.tableId)).toEqual({ groupId: bHeld.id, dueAt: T(10) });
  });

  it("moves the reminder on when group 3 is emptied, which removes it and clears its snooze", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    await at(T(15), () => snooze(v, s.partyId, s.g3.id, 5));
    const command = await args(s.partyId);

    await inTx((tx) =>
      moveLinesToGroup(
        tx,
        v.cfg,
        s.partyId,
        [{ lineId: s.g3.lineIds[0]!, quantity: "1" }],
        { groupId: s.g4.id },
        command,
      ),
    );

    const [removed] = await suite.db
      .select({ state: orderGroups.state, remindAt: orderGroups.remindAt })
      .from(orderGroups)
      .where(eq(orderGroups.id, s.g3.id));
    expect(removed).toEqual({ state: "removed", remindAt: null });
    expect(await floorReminder(s.tableId)).toEqual({
      groupId: s.g4.id,
      courseName: s.courseName,
      dueAt: T(15),
    });
    expect((await currentOrders(s.partyId)).groups.map((g) => g.id)).toEqual([
      s.g1.id,
      s.g2.id,
      s.g4.id,
    ]);
  });

  it("shows no reminder at all while its courses have reminders off", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    await inTx((tx) => setCourseWarningMinutes(tx, null));

    expect(await floorReminder(s.tableId)).toBeNull();
    expect((await currentOrders(s.partyId)).reminder).toBeNull();
  });

  it("measures from the course's interval, and shows none for a party with no held group", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    const bare = await seated(v);
    await group(v, bare.partyId, "fire", [line(v, "croquettes")]);
    await inTx((tx) => setCourseWarningMinutes(tx, 25));

    expect(await floorReminder(s.tableId)).toEqual({
      groupId: s.g3.id,
      courseName: s.courseName,
      dueAt: T(30),
    });
    expect(await floorReminder(bare.tableId)).toBeNull();
  });

  it("gives each party on the floor its own reminder", async () => {
    const v = await setupVenue();
    const a = await servedUpToGroupTwo(v);
    const b = await fourGroups(v);

    const rows = await inTx((tx) => listTablesWithState(tx));

    expect(rows.find((row) => row.id === a.tableId)!.party!.reminder).toEqual({
      groupId: a.g3.id,
      courseName: a.courseName,
      dueAt: T(15),
    });
    expect(rows.find((row) => row.id === b.tableId)!.party!.reminder).toEqual({
      groupId: b.g3.id,
      courseName: b.courseName,
      dueAt: null,
    });
  });
});

describe("course reminders across departments", () => {
  it("keeps the same countdown when a table moves to another department", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    await inTx(async (tx) => {
      await setCourseWarningMinutes(tx, 25);
      const department = await createDepartment(tx, { name: `Dept ${randomUUID()}` });
      const zone = await createServiceZone(tx, {
        name: `Zone ${randomUUID()}`,
        departmentId: department.id,
      });
      await tx.update(diningTables).set({ zoneId: zone.id }).where(eq(diningTables.id, s.tableId));
    });
    expect(await floorReminder(s.tableId)).toEqual({
      groupId: s.g3.id,
      courseName: s.courseName,
      dueAt: T(30),
    });
    expect((await currentOrders(s.partyId)).reminder).toEqual({
      groupId: s.g3.id,
      courseName: s.courseName,
      dueAt: T(30),
    });
  });

  it("reads course warning minutes once for the whole floor", async () => {
    const v = await setupVenue();
    await servedUpToGroupTwo(v);
    await servedUpToGroupTwo(v);
    await inTx(async (tx) => {
      const select = vi.spyOn(tx, "select");
      try {
        await listTablesWithState(tx);
        expect(
          select.mock.calls.filter(
            ([fields]) => fields?.warnMinutes === kitchenCourses.warnMinutes,
          ),
        ).toHaveLength(1);
      } finally {
        select.mockRestore();
      }
    });
  });
});

describe("snoozeReminder (D8, D11, D19)", () => {
  it("answers a repeat of the same submission with the first answer and moves nothing", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    const submissionId = randomUUID();
    const revision = await revisionOf(s.partyId);
    const first = await at(T(15), () => snooze(v, s.partyId, s.g3.id, 5, { submissionId }));
    const before = await snapshot(s.partyId);

    const again = await at(T(18), () =>
      snooze(v, s.partyId, s.g3.id, 5, { submissionId, revision }),
    );

    expect(again).toEqual(first);
    expect(await snapshot(s.partyId)).toEqual(before);
    expect(await remindAtOf(s.g3.id)).toBe(T(20));
  });

  it("refuses the same submission id with other minutes (submission.id_reused), writing nothing", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    const submissionId = randomUUID();
    await at(T(15), () => snooze(v, s.partyId, s.g3.id, 5, { submissionId }));

    await expectRefusedWithNothingWritten(
      s.partyId,
      () => snooze(v, s.partyId, s.g3.id, 10, { submissionId }),
      { code: "submission.id_reused", params: { submissionId } },
    );
  });

  it("refuses a stale revision (party.out_of_date), writing nothing", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    const revision = await revisionOf(s.partyId);

    await expectRefusedWithNothingWritten(
      s.partyId,
      () => snooze(v, s.partyId, s.g3.id, 5, { revision: revision - 1 }),
      { code: "party.out_of_date", params: { partyId: s.partyId, revision } },
    );
  });

  it("refuses a fired group (group.not_held), writing nothing", async () => {
    const v = await setupVenue();
    const s = await fourGroups(v);

    await expectRefusedWithNothingWritten(s.partyId, () => snooze(v, s.partyId, s.g1.id, 5), {
      code: "group.not_held",
      params: { groupId: s.g1.id },
    });
  });

  it("refuses a held group that is not the one waiting (group.not_waiting), writing nothing", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    await at(T(15), () => snooze(v, s.partyId, s.g3.id, 5));

    await at(T(16), () =>
      expectRefusedWithNothingWritten(s.partyId, () => snooze(v, s.partyId, s.g4.id, 120), {
        code: "group.not_waiting",
        params: { groupId: s.g4.id },
      }),
    );

    expect(await remindAtOf(s.g3.id)).toBe(T(20));
    expect(await remindAtOf(s.g4.id)).toBeNull();
    await fire(v, s.partyId, s.g3.id);
    await at(T(30), () => serveGroup(v, s.partyId, s.g3.id));
    expect(await floorReminder(s.tableId)).toEqual({
      groupId: s.g4.id,
      courseName: s.courseName,
      dueAt: T(40),
    });
  });

  it("takes the waiting group from the sequence: after group 4 is reordered ahead, it is snoozed and group 3 refused", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    await reorder(s.partyId, [s.g4.id, s.g3.id]);

    await at(T(15), () => snooze(v, s.partyId, s.g4.id, 5));

    expect(await remindAtOf(s.g4.id)).toBe(T(20));
    await expectRefusedWithNothingWritten(s.partyId, () => snooze(v, s.partyId, s.g3.id, 5), {
      code: "group.not_waiting",
      params: { groupId: s.g3.id },
    });
  });

  it("takes a snooze on the first held group while the work ahead of it is still unserved", async () => {
    const v = await setupVenue();
    const s = await fourGroups(v);

    await at(T(0), () => snooze(v, s.partyId, s.g3.id, 5));

    expect(await remindAtOf(s.g3.id)).toBe(T(5));
  });

  it("refuses a group of another party, an unknown one and a removed one (group.not_found), writing nothing", async () => {
    const v = await setupVenue();
    const s = await fourGroups(v);
    const other = await fourGroups(v);
    const command = await args(s.partyId);
    await inTx((tx) =>
      moveLinesToGroup(
        tx,
        v.cfg,
        s.partyId,
        [{ lineId: s.g3.lineIds[0]!, quantity: "1" }],
        { groupId: s.g4.id },
        command,
      ),
    );

    for (const groupId of [other.g3.id, randomUUID(), s.g3.id]) {
      await expectRefusedWithNothingWritten(s.partyId, () => snooze(v, s.partyId, groupId, 5), {
        code: "group.not_found",
        params: { groupId },
      });
    }
  });

  it.each([0, -5, 121, 2.5, Number.NaN])(
    "refuses %s minutes (management.request_invalid naming minutes), writing nothing",
    async (minutes) => {
      const v = await setupVenue();
      const s = await fourGroups(v);

      await expectRefusedWithNothingWritten(
        s.partyId,
        () => snooze(v, s.partyId, s.g3.id, minutes),
        { code: "management.request_invalid", params: { field: "minutes" } },
      );
    },
  );

  it("takes 1 and 120 minutes", async () => {
    const v = await setupVenue();
    const s = await fourGroups(v);

    await at(T(0), () => snooze(v, s.partyId, s.g3.id, 1));
    expect(await remindAtOf(s.g3.id)).toBe(T(1));

    await at(T(0), () => snooze(v, s.partyId, s.g3.id, 120));
    expect(await remindAtOf(s.g3.id)).toBe(T(0, 22));
  });
});

describe("unsnoozeReminder (D8, D11, D19)", () => {
  it("makes a snoozed group due at its unsnoozed time again, answering the party's revision", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    await at(T(15), () => snooze(v, s.partyId, s.g3.id, 5));
    expect(await floorReminder(s.tableId)).toEqual({
      groupId: s.g3.id,
      courseName: s.courseName,
      dueAt: T(20),
    });
    const revision = await revisionOf(s.partyId);

    const answer = await at(T(16), () => unsnooze(v, s.partyId, s.g3.id));

    expect(answer).toEqual({ revision: revision + 1 });
    expect(await remindAtOf(s.g3.id)).toBeNull();
    expect(await floorReminder(s.tableId)).toEqual({
      groupId: s.g3.id,
      courseName: s.courseName,
      dueAt: T(15),
    });
    expect((await currentOrders(s.partyId)).reminder).toEqual({
      groupId: s.g3.id,
      courseName: s.courseName,
      dueAt: T(15),
    });
  });

  it("accepts clearing a group with no snooze, moving only the party's revision", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    const revision = await revisionOf(s.partyId);

    const answer = await unsnooze(v, s.partyId, s.g3.id);

    expect(answer).toEqual({ revision: revision + 1 });
    expect(await remindAtOf(s.g3.id)).toBeNull();
    expect(await floorReminder(s.tableId)).toEqual({
      groupId: s.g3.id,
      courseName: s.courseName,
      dueAt: T(15),
    });
  });

  it("answers a repeat of the same submission with the first answer, leaving a snooze taken since", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    await at(T(15), () => snooze(v, s.partyId, s.g3.id, 5));
    const submissionId = randomUUID();
    const revision = await revisionOf(s.partyId);
    const first = await unsnooze(v, s.partyId, s.g3.id, { submissionId });
    await at(T(17), () => snooze(v, s.partyId, s.g3.id, 5));
    const before = await snapshot(s.partyId);

    const again = await unsnooze(v, s.partyId, s.g3.id, { submissionId, revision });

    expect(again).toEqual(first);
    expect(await snapshot(s.partyId)).toEqual(before);
    expect(await remindAtOf(s.g3.id)).toBe(T(22));
  });

  it("refuses the same submission id for another group (submission.id_reused), writing nothing", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    const submissionId = randomUUID();
    await unsnooze(v, s.partyId, s.g3.id, { submissionId });

    await expectRefusedWithNothingWritten(
      s.partyId,
      () => unsnooze(v, s.partyId, s.g4.id, { submissionId }),
      { code: "submission.id_reused", params: { submissionId } },
    );
  });

  it("refuses a stale revision (party.out_of_date), writing nothing", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    await at(T(15), () => snooze(v, s.partyId, s.g3.id, 5));
    const revision = await revisionOf(s.partyId);

    await expectRefusedWithNothingWritten(
      s.partyId,
      () => unsnooze(v, s.partyId, s.g3.id, { revision: revision - 1 }),
      { code: "party.out_of_date", params: { partyId: s.partyId, revision } },
    );
  });

  it("refuses a fired group (group.not_held), writing nothing", async () => {
    const v = await setupVenue();
    const s = await fourGroups(v);

    await expectRefusedWithNothingWritten(s.partyId, () => unsnooze(v, s.partyId, s.g1.id), {
      code: "group.not_held",
      params: { groupId: s.g1.id },
    });
  });

  it("refuses a group of another party, an unknown one and a removed one (group.not_found), writing nothing", async () => {
    const v = await setupVenue();
    const s = await fourGroups(v);
    const other = await fourGroups(v);
    const command = await args(s.partyId);
    await inTx((tx) =>
      moveLinesToGroup(
        tx,
        v.cfg,
        s.partyId,
        [{ lineId: s.g3.lineIds[0]!, quantity: "1" }],
        { groupId: s.g4.id },
        command,
      ),
    );

    for (const groupId of [other.g3.id, randomUUID(), s.g3.id]) {
      await expectRefusedWithNothingWritten(s.partyId, () => unsnooze(v, s.partyId, groupId), {
        code: "group.not_found",
        params: { groupId },
      });
    }
  });

  it("refuses a held group that is not the one waiting (group.not_waiting), leaving the waiting group's snooze", async () => {
    const v = await setupVenue();
    const s = await servedUpToGroupTwo(v);
    await at(T(15), () => snooze(v, s.partyId, s.g3.id, 5));

    await expectRefusedWithNothingWritten(s.partyId, () => unsnooze(v, s.partyId, s.g4.id), {
      code: "group.not_waiting",
      params: { groupId: s.g4.id },
    });

    expect(await remindAtOf(s.g3.id)).toBe(T(20));
  });

  it("clears a merged group's leftover snooze only once it is the one waiting, which then falls due at its normal time", async () => {
    const v = await setupVenue();
    const a = await seated(v);
    const aFired = await group(v, a.partyId, "fire", [timedLine(v, "croquettes")]);
    const aHeld = await group(v, a.partyId, "hold", [timedLine(v, "flan")]);
    await at(T(0), () => serveGroup(v, a.partyId, aFired.id));
    const b = await seated(v);
    const bHeld = await group(v, b.partyId, "hold", [line(v, "water")]);
    await at(T(15), () => snooze(v, b.partyId, bHeld.id, 5));
    const command = {
      expectedPartyRevision: await revisionOf(a.partyId),
      otherPartyId: b.partyId,
      expectedOtherPartyRevision: await revisionOf(b.partyId),
      operatorId: ALEX,
    };
    await inTx((tx) => joinTables(tx, v.cfg, a.partyId, b.tableId, command));
    expect(await remindAtOf(bHeld.id)).toBe(T(20));

    await expectRefusedWithNothingWritten(a.partyId, () => unsnooze(v, a.partyId, bHeld.id), {
      code: "group.not_waiting",
      params: { groupId: bHeld.id },
    });
    expect(await remindAtOf(bHeld.id)).toBe(T(20));

    await fire(v, a.partyId, aHeld.id);
    await at(T(30), () => serveGroup(v, a.partyId, aHeld.id));
    expect(await floorReminder(a.tableId)).toEqual({ groupId: bHeld.id, dueAt: T(40) });

    await at(T(31), () => unsnooze(v, a.partyId, bHeld.id));

    expect(await remindAtOf(bHeld.id)).toBeNull();
    expect(await floorReminder(a.tableId)).toEqual({ groupId: bHeld.id, dueAt: T(40) });
  });
});

type RowShape = Awaited<ReturnType<typeof currentOrders>>["groups"][number]["rows"][number];

/** A row as Current orders shows it, with the fields a case does not vary filled in. */
function row(
  fields: Partial<RowShape> & Pick<RowShape, "lineId" | "name" | "netAmount">,
): RowShape {
  return {
    billStatus: "open",
    readyAt: null,
    firedAt: expect.any(String) as unknown as string,
    requestedAt: expect.any(String) as unknown as string,
    workingOrderId: expect.any(String) as unknown as string,
    lineNo: expect.any(Number) as unknown as number,
    courseId: null,
    quantity: "1.000",
    unitPrecision: 0,
    countsWholePortions: true,
    servedQuantity: "0.000",
    servedAt: null,
    released: true,
    kitchen: null,
    note: null,
    extras: [],
    ...fields,
  };
}

async function linesByName(partyId: string) {
  const rows = await suite.db
    .select({
      id: workingOrderLines.id,
      name: workingOrderLines.name,
      workingOrderId: workingOrderLines.workingOrderId,
      lineNo: workingOrderLines.lineNo,
      parentLineId: workingOrderLines.parentLineId,
    })
    .from(workingOrderLines)
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .where(eq(workingOrders.partyId, partyId));
  return rows;
}

describe("readCurrentOrders (spec §4)", () => {
  it("keeps a sent whole portion classified as such after a change to a measure", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    await group(v, s.partyId, "fire", [line(v, "croquettes", "2")]);
    await inTx(async (tx) => {
      const [offer] = await tx
        .select({ productId: menuItems.productId })
        .from(menuItems)
        .where(eq(menuItems.id, v.offer("croquettes")));
      const unit = await createUnit(
        tx,
        {
          staffName: "Millilitre",
          staffAbbreviation: "ml",
          name: { [LOCALE]: "Millilitre" },
          abbreviation: { [LOCALE]: "ml" },
          precision: 0,
          measure: true,
        },
        LOCALE,
      );
      await assignProductUnit(tx, offer!.productId!, unit.id);
    });

    expect((await currentOrders(s.partyId)).groups[0]!.rows).toMatchObject([
      { countsWholePortions: true },
      { countsWholePortions: true },
    ]);
  });

  // The till groups a dish whose bill line still reads served while its row reads waiting by the
  // row's kitchen record, so the two must agree.
  it("gives each dish row the kitchen state and movability its bill line reads", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const sent = await group(v, s.partyId, "fire", [line(v, "steak", "7")]);
    await group(v, s.partyId, "hold", [line(v, "flan")]);
    const [queued, preparing, ready, madeHere, served, undone, readyServed] = sent.lineIds;
    const kitchen = (lineId: string, set: Partial<typeof ticketItems.$inferInsert>) =>
      inTx((tx) =>
        tx.update(ticketItems).set(set).where(eq(ticketItems.workingOrderLineId, lineId)),
      );
    await kitchen(preparing!, { state: "preparing" });
    await kitchen(ready!, { state: "ready", readyAt: "2026-10-20T18:00:00.000Z" });
    await kitchen(readyServed!, { state: "ready", readyAt: "2026-10-20T18:00:00.000Z" });
    await kitchen(madeHere!, { madeHere: true });
    const one = (lineId: string) => [{ lineId, quantity: "1" }];
    await serve(v, s.partyId, [...one(served!), ...one(undone!), ...one(readyServed!)]);
    const command = await args(s.partyId);
    await inTx((tx) => unmarkServed(tx, v.cfg, s.partyId, one(undone!), command));

    const read = await currentOrders(s.partyId);
    const rows = [...read.ungrouped, ...read.groups.flatMap((g) => g.rows)];
    const bill = await inTx((tx) => readTabLines(tx, s.tabId));
    const dishes = bill.filter((tab) => tab.parentLineNo === null);
    expect(dishes.map((tab) => tab.id).sort()).toEqual(rows.map((row) => row.lineId).sort());
    const byRow = new Map(
      rows.map((row) => [
        row.lineId,
        { state: row.kitchen?.state ?? null, movable: row.kitchen?.movable ?? false },
      ]),
    );
    expect(dishes.map((tab) => ({ state: tab.state, movable: tab.movable }))).toEqual(
      dishes.map((tab) => byRow.get(tab.id)),
    );
    // Each case read as it was set, so the comparison covers both answers of each fact.
    const movable = new Map(dishes.map((tab) => [tab.id, tab.movable]));
    expect(
      [queued, preparing, ready, madeHere, served, undone, readyServed].map((id) =>
        movable.get(id!),
      ),
    ).toEqual([true, false, false, false, false, true, false]);
    expect(new Set(dishes.map((tab) => tab.state))).toEqual(
      new Set(["queued", "preparing", "ready"]),
    );
  });

  it.each(["queued", "preparing", "ready"] as const)(
    "A773 no dispatch state: a %s dish keeps its kitchen facts without an Away projection",
    async (state) => {
      const v = await setupVenue();
      const s = await seated(v);
      const sent = await group(v, s.partyId, "fire", [line(v, "steak", "2")]);
      const before = (await currentOrders(s.partyId)).groups[0]!.rows[0]!;
      const readyAt = state === "ready" ? "2026-10-20T18:00:00.000Z" : null;
      await inTx((tx) =>
        tx
          .update(ticketItems)
          .set({ state, readyAt })
          .where(eq(ticketItems.workingOrderLineId, sent.lineIds[0]!)),
      );

      const read = (await currentOrders(s.partyId)).groups[0]!.rows[0]!;
      expect(read).toEqual({
        ...before,
        readyAt,
        kitchen: {
          state,
          phase: ({ queued: "waiting", preparing: "preparing", ready: "ready" } as const)[state],
          requestedAt: before.kitchen!.requestedAt,
          firedAt: before.kitchen!.firedAt,
          stationId: before.kitchen!.stationId,
          movable: state === "queued",
        },
      });
      expect(read).toMatchObject({
        quantity: "1.000",
        servedQuantity: "0.000",
        netAmount: "22.00",
        released: true,
      });
      expect(sent.lineIds).toHaveLength(2);
    },
  );

  it("keeps the first-send declaration on a current-order row after a published edit", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    await suite.db.execute(
      sql`update products set allergens = ${JSON.stringify({ milk: {} })}, dietary_declarations = ${JSON.stringify(["vegetarian"])} where name = 'steak'`,
    );
    await inTx(republishMenus);
    await group(v, s.partyId, "fire", [line(v, "steak")]);
    await suite.db.execute(
      sql`update products set allergens = ${JSON.stringify({ gluten: { kinds: ["barley"] } })}, dietary_declarations = ${JSON.stringify(["halal"])} where name = 'steak'`,
    );
    await inTx(republishMenus);
    const read = await currentOrders(s.partyId);
    expect(read.groups[0]!.rows[0]).toMatchObject({
      nutrition: { allergens: { milk: {} }, dietaryDeclarations: ["vegetarian"] },
    });
  });

  it("distinguishes a first order from a table whose groups have all been removed", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    expect(await currentOrders(s.partyId)).toMatchObject({ hasGroups: false, groups: [] });
    const sent = await group(v, s.partyId, "hold", [line(v, "steak")]);
    await suite.db.update(orderGroups).set({ state: "removed" }).where(eq(orderGroups.id, sent.id));

    expect(await currentOrders(s.partyId)).toMatchObject({ hasGroups: true, groups: [] });
    const other = await seated(v);
    expect(await currentOrders(other.partyId)).toMatchObject({ hasGroups: false, groups: [] });
  });

  it("reads a held group's distinct recorded courses across bills, including a deleted course", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const mains = await inTx((tx) => createCourse(tx, { name: "Mains", displayOrder: 2 }));
    const desserts = await inTx((tx) => createCourse(tx, { name: "Desserts", displayOrder: 3 }));
    const held = await groupedGroup(v, s, "hold", [
      { ...line(v, "steak"), courseId: mains.id },
      { ...line(v, "steak"), courseId: mains.id },
      { ...line(v, "flan"), courseId: desserts.id },
      line(v, "water"),
    ]);
    const steak = (await linesByName(s.partyId)).find((row) => row.name === "steak")!;
    await inTx(async (tx) =>
      splitBill(tx, v.cfg, s.tabId, [{ lineNo: steak.lineNo }], {
        expectedPartyRevision: await revisionOf(s.partyId),
        operatorId: MIA,
      }),
    );
    await inTx((tx) => deleteCourse(tx, mains.id));
    const read = await inTx((tx) => listOrderGroups(tx, s.partyId));
    expect(read.groups).toEqual([
      expect.objectContaining({
        id: held.id,
        courseIds: [mains.id, desserts.id],
      }),
    ]);
  });

  it("carries retained course ordering and held settings even when the course is no longer active", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const mains = await inTx((tx) =>
      createCourse(tx, { name: "Mains", displayOrder: 2, heldUntilFired: true }),
    );
    const starter = await inTx((tx) =>
      createCourse(tx, { name: "Starter", displayOrder: 1, heldUntilFired: true }),
    );
    const unused = await inTx((tx) => createCourse(tx, { name: "Unused", displayOrder: 0 }));
    await group(v, s.partyId, "hold", [
      { ...line(v, "steak"), courseId: mains.id },
      { ...line(v, "water"), courseId: starter.id },
    ]);
    await inTx((tx) => deleteCourse(tx, mains.id));
    await inTx((tx) => deleteCourse(tx, starter.id));
    expect(await currentOrders(s.partyId)).toMatchObject({
      retainedCourses: [
        { id: starter.id, name: "Starter", displayOrder: 1, fireNowZoneIds: [] },
        { id: mains.id, name: "Mains", displayOrder: 2, fireNowZoneIds: [] },
      ],
    });
    expect(
      (await suite.db.select().from(kitchenCourses).where(eq(kitchenCourses.id, unused.id)))[0]!
        .active,
    ).toBe(true);
  });

  it.each([
    { dish: "steak", deleted: false },
    { dish: "steak", deleted: true },
    { dish: "water", deleted: false },
    { dish: "water", deleted: true },
  ] as const)(
    "returns the recorded course of $dish (course deleted afterwards: $deleted)",
    async ({ dish, deleted }) => {
      const v = await setupVenue();
      const s = await seated(v);
      const mains = await inTx((tx) => createCourse(tx, { name: "Mains" }));
      const held = await group(v, s.partyId, "hold", [{ ...line(v, dish), courseId: mains.id }]);
      if (deleted) await inTx((tx) => deleteCourse(tx, mains.id));

      const read = await currentOrders(s.partyId);

      expect(read.groups[0]!.rows).toEqual([
        expect.objectContaining({ lineId: held.lineIds[0], courseId: mains.id }),
      ]);
    },
  );

  it("returns null for a sent line recorded without a course", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const sent = await group(v, s.partyId, "fire", [line(v, "water")]);

    const read = await currentOrders(s.partyId);

    expect(read.groups[0]!.rows).toEqual([
      expect.objectContaining({ lineId: sent.lineIds[0], courseId: null }),
    ]);
  });

  it("keeps repeated courses and mixed groups separate", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const course = await inTx((tx) => createCourse(tx, { name: "Starters" }));
    const starter = { ...line(v, "croquettes"), courseId: course.id };
    const first = await at(T(0), () => group(v, s.partyId, "fire", [starter, line(v, "flan")]));
    const next = await at(T(2), () => group(v, s.partyId, "fire", [starter]));
    const orders = await currentOrders(s.partyId);
    const late = await inTx((tx) => readCourseLateness(tx, orders, Date.parse(T(30, 21))));
    const common = { workingOrderId: s.tabId, band: "forgotten", courseId: course.id };
    expect(late).toHaveLength(3);
    expect(late).toEqual(
      expect.arrayContaining([
        { ...common, groupId: first.id, waitingSince: T(0) },
        { ...common, groupId: first.id, courseId: null, waitingSince: T(0) },
        { ...common, groupId: next.id, waitingSince: T(2) },
      ]),
    );
  });

  it("reads every group in sequence with each dish row's served count and kitchen state, across a paid bill, a split one and a later one", async () => {
    await seedPerson(suite.db, { id: ALEX, displayName: "Round operator" });
    const v = await setupVenue();
    const s = await seated(v);
    const starters = await group(v, s.partyId, "fire", [
      line(v, "croquettes", "3"),
      line(v, "water"),
    ]);
    const [splitPortion, croqLine, untouched] = (await linesByName(s.partyId))
      .filter((l) => l.name === "croquettes")
      .sort((a, b) => a.lineNo - b.lineNo);
    const { billId: checkId } = await inTx(async (tx) =>
      splitBill(tx, v.cfg, s.tabId, [{ lineNo: splitPortion!.lineNo, quantity: "1" }], {
        expectedPartyRevision: await revisionOf(s.partyId),
        operatorId: MIA,
      }),
    );
    await serve(v, s.partyId, [{ lineId: croqLine!.id, quantity: "1" }]);
    await paySavedBillInCash(
      { admission: testTradingAdmission(), db: suite.db, backend, clock },
      v.cfg,
      await counterFixtureOperator(suite.db, v.cfg.origin.deviceId),
      s.tabId,
      "18.00",
    );
    const laterBill = await inTx((tx) => insertPartyBill(tx, v.cfg, s.partyId));
    const mains = await group(
      v,
      s.partyId,
      "hold",
      [
        {
          ...line(v, "steak"),
          extras: [{ listId: v.extrasListId, picks: [{ productId: v.sauceId, quantity: 1 }] }],
        },
      ],
      laterBill,
    );
    const laterTab = (await linesByName(s.partyId)).find((l) => l.name === "steak")!.workingOrderId;
    expect(laterTab).not.toBe(s.tabId);
    await inTx((tx) => addTabRound(tx, v.cfg, laterTab, [line(v, "flan")]));
    const lines = await linesByName(s.partyId);
    const named = (name: string, bill: string) =>
      lines.find((l) => l.name === name && l.workingOrderId === bill)!;
    const split = named("croquettes", checkId);
    const steak = named("steak", laterTab);
    const sauce = lines.find((l) => l.parentLineId === steak.id)!;
    const flan = named("flan", laterTab);
    const [bill] = await suite.db
      .select({ status: workingOrders.status })
      .from(workingOrders)
      .where(eq(workingOrders.id, s.tabId));
    expect(bill!.status).toBe("settled");

    const read = await currentOrders(s.partyId);

    const late = await inTx((tx) => readCourseLateness(tx, read, Date.now() + 90 * 60_000));
    const common = { courseId: null, band: "forgotten", waitingSince: expect.any(String) };
    expect(late).toHaveLength(3);
    expect(late).toEqual(
      expect.arrayContaining([
        { ...common, workingOrderId: s.tabId, groupId: starters.id },
        { ...common, workingOrderId: checkId, groupId: starters.id },
        { ...common, workingOrderId: laterTab, groupId: null },
      ]),
    );

    expect(read).toEqual({
      revision: await revisionOf(s.partyId),
      hasGroups: true,
      nextDisplayNumber: 3,
      retainedCourses: [],
      reminder: { groupId: mains.id, dueAt: null },
      groups: [
        {
          id: starters.id,
          position: 1,
          displayNumber: 1,
          numberPartyId: s.partyId,
          state: "fired",
          firedAt: expect.any(String),
          remindAt: null,
          sentAt: expect.any(String),
          sentBy: "Round operator",
          rows: [
            row({
              takenBy: "Round operator",
              netAmount: "8.00",
              lineId: croqLine!.id,
              sentAt: expect.any(String),
              nutrition: { allergens: null, dietaryDeclarations: [] },
              billStatus: "settled",
              workingOrderId: s.tabId,
              lineNo: croqLine!.lineNo,
              name: "croquettes",
              servedQuantity: "1.000",
              servedAt: expect.any(String),
              kitchen: {
                state: "queued",
                phase: "waiting",
                requestedAt: expect.any(String),
                firedAt: expect.any(String),
                stationId: expect.any(String),
                movable: false,
              },
            }),
            row({
              takenBy: "Round operator",
              netAmount: "8.00",
              lineId: untouched!.id,
              sentAt: expect.any(String),
              nutrition: { allergens: null, dietaryDeclarations: [] },
              billStatus: "settled",
              workingOrderId: s.tabId,
              lineNo: untouched!.lineNo,
              name: "croquettes",
              kitchen: {
                state: "queued",
                phase: "waiting",
                requestedAt: expect.any(String),
                firedAt: expect.any(String),
                stationId: expect.any(String),
                movable: true,
              },
            }),
            row({
              takenBy: "Round operator",
              netAmount: "2.00",
              lineId: named("water", s.tabId).id,
              sentAt: expect.any(String),
              nutrition: { allergens: null, dietaryDeclarations: [] },
              billStatus: "settled",
              workingOrderId: s.tabId,
              name: "water",
            }),
            row({
              takenBy: "Round operator",
              netAmount: "8.00",
              lineId: split.id,
              sentAt: expect.any(String),
              nutrition: { allergens: null, dietaryDeclarations: [] },
              workingOrderId: checkId,
              name: "croquettes",
              kitchen: {
                state: "queued",
                phase: "waiting",
                requestedAt: expect.any(String),
                firedAt: expect.any(String),
                stationId: expect.any(String),
                movable: true,
              },
            }),
          ],
        },
        {
          id: mains.id,
          position: 2,
          displayNumber: 2,
          numberPartyId: s.partyId,
          state: "held",
          firedAt: null,
          remindAt: null,
          sentAt: expect.any(String),
          sentBy: "Round operator",
          rows: [
            row({
              takenBy: "Round operator",
              netAmount: "23.50",
              lineId: steak.id,
              firedAt: null,
              requestedAt: null,
              workingOrderId: laterTab,
              name: "steak",
              released: false,
              kitchen: {
                state: "queued",
                phase: "held",
                requestedAt: null,
                firedAt: null,
                stationId: expect.any(String),
                movable: true,
              },
              extras: [
                {
                  lineId: sauce.id,
                  name: "sauce",
                  quantity: "1.000",
                  perDish: 1,
                  netAmount: "1.50",
                  unitPriceGross: "1.50",
                  priceQuantity: "1.000",
                },
              ],
            }),
          ],
        },
      ],
      ungrouped: [
        row({
          netAmount: "5.00",
          lineId: flan.id,
          sentAt: expect.any(String),
          nutrition: { allergens: null, dietaryDeclarations: [] },
          workingOrderId: laterTab,
          name: "flan",
          kitchen: {
            state: "queued",
            phase: "waiting",
            requestedAt: expect.any(String),
            firedAt: expect.any(String),
            stationId: expect.any(String),
            movable: true,
          },
        }),
      ],
    });
  });

  it("reports a fired item at a station that never records ready as fired, with its fired time, and never ready", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const starters = await group(v, s.partyId, "fire", [line(v, "croquettes")]);
    const mains = await group(v, s.partyId, "fire", [line(v, "steak")]);
    const command = await args(s.partyId);
    await inTx((tx) => bumpGroupReady(tx, s.partyId, mains.id, command));

    const read = await currentOrders(s.partyId);

    const [croq] = read.groups[0]!.rows;
    const [steak] = read.groups[1]!.rows;
    expect(read.groups.map((g) => g.id)).toEqual([starters.id, mains.id]);
    expect(croq!.kitchen).toEqual({
      state: "queued",
      phase: "waiting",
      requestedAt: expect.any(String),
      firedAt: expect.any(String),
      stationId: expect.any(String),
      movable: true,
    });
    expect(JSON.stringify(read.groups[0])).not.toContain('"ready"');
    expect(croq!.readyAt).toBeNull();
    expect(steak!.kitchen).toEqual({
      state: "ready",
      phase: "ready",
      requestedAt: expect.any(String),
      firedAt: expect.any(String),
      stationId: expect.any(String),
      movable: false,
    });
  });

  it("shows a served row fully served beside released work", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const starters = await group(v, s.partyId, "fire", [line(v, "croquettes", "2")]);
    await serveGroup(v, s.partyId, starters.id);
    const mains = await group(v, s.partyId, "fire", [line(v, "steak")]);
    const steak = (await linesByName(s.partyId)).find((l) => l.name === "steak")!;

    const read = await currentOrders(s.partyId);

    expect(read.groups[0]!.rows).toMatchObject([
      {
        quantity: "1.000",
        servedQuantity: "1.000",
        servedAt: expect.any(String),
        released: true,
      },
      {
        quantity: "1.000",
        servedQuantity: "1.000",
        servedAt: expect.any(String),
        released: true,
      },
    ]);
    expect(read.groups[1]).toMatchObject({ id: mains.id, state: "fired" });
    expect(read.groups[1]!.rows[0]).toMatchObject({
      lineId: steak.id,
      released: true,
      kitchen: {
        state: "queued",
        firedAt: expect.any(String),
        stationId: expect.any(String),
        movable: true,
      },
    });
  });

  it("reads a party with nothing ordered as empty, and refuses an unknown one (party.not_open)", async () => {
    const v = await setupVenue();
    const s = await seated(v);

    expect(await currentOrders(s.partyId)).toEqual({
      revision: await revisionOf(s.partyId),
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      reminder: null,
      groups: [],
      ungrouped: [],
    });
    const unknown = randomUUID();
    await expect(currentOrders(unknown)).rejects.toMatchObject({
      code: "party.not_open",
      params: { partyId: unknown },
    });
  });
});

describe("a party another was merged into", () => {
  it("reads the merged party's groups and its paid bill's rows as its own", async () => {
    const v = await setupVenue();
    const a = await seated(v);
    const starters = await group(v, a.partyId, "fire", [line(v, "croquettes")]);
    const b = await seated(v);
    const dessert = await group(v, b.partyId, "fire", [line(v, "flan")]);
    await paySavedBillInCash(
      { admission: testTradingAdmission(), db: suite.db, backend, clock },
      v.cfg,
      await counterFixtureOperator(suite.db, v.cfg.origin.deviceId),
      b.tabId,
      "5.00",
    );
    const drinks = await group(v, b.partyId, "fire", [line(v, "water")]);
    const bNext = (await linesByName(b.partyId)).find((l) => l.name === "water")!.workingOrderId;
    expect(bNext).not.toBe(b.tabId);
    const command = {
      expectedPartyRevision: await revisionOf(a.partyId),
      otherPartyId: b.partyId,
      expectedOtherPartyRevision: await revisionOf(b.partyId),
      operatorId: ALEX,
    };
    await inTx(async (tx) => {
      await joinTables(tx, v.cfg, a.partyId, b.tableId, command);
      const [party] = await tx
        .select({ revision: parties.revision })
        .from(parties)
        .where(eq(parties.id, a.partyId));
      await mergeBills(tx, v.cfg, a.tabId, bNext, {
        partyId: a.partyId,
        expectedPartyRevision: party!.revision,
        operatorId: ALEX,
      });
    });

    const read = await currentOrders(a.partyId);

    expect(read.groups.map((g) => [g.id, g.rows.map((r) => [r.name, r.workingOrderId])])).toEqual([
      [starters.id, [["croquettes", a.tabId]]],
      [dessert.id, [["flan", b.tabId]]],
      [drinks.id, [["water", a.tabId]]],
    ]);

    const away = await currentOrders(b.partyId);
    expect(away.groups).toEqual([]);
    expect(away.ungrouped).toEqual([]);
  });
});

describe("an abandoned bill", () => {
  it("neither holds up nor dates the reminder, and its rows are not shown", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const starters = await groupedGroup(v, s, "fire", [
      timedLine(v, "croquettes"),
      timedLine(v, "croquettes"),
    ]);
    const desserts = await group(v, s.partyId, "hold", [line(v, "flan")]);
    const [croq, moved] = (await linesByName(s.partyId))
      .filter((l) => l.name === "croquettes")
      .sort((a, b) => a.lineNo - b.lineNo);
    const { billId: checkId } = await inTx(async (tx) =>
      splitBill(tx, v.cfg, s.tabId, [{ lineNo: moved!.lineNo }], {
        expectedPartyRevision: await revisionOf(s.partyId),
        operatorId: MIA,
      }),
    );
    await at(T(0), () => serve(v, s.partyId, [{ lineId: croq!.id, quantity: "1" }]));
    expect((await currentOrders(s.partyId)).reminder).toEqual({
      groupId: desserts.id,
      dueAt: null,
    });
    // What cancelling a placed bill leaves (`cancelBill`): the bill abandoned with its lines.
    await suite.db
      .update(workingOrders)
      .set({ status: "abandoned" })
      .where(eq(workingOrders.id, checkId));

    const read = await currentOrders(s.partyId);

    expect(read.reminder).toEqual({ groupId: desserts.id, dueAt: T(10) });
    expect(await floorReminder(s.tableId)).toEqual({ groupId: desserts.id, dueAt: T(10) });
    expect(read.groups[0]!.id).toBe(starters.id);
    expect(read.groups[0]!.rows.map((r) => r.workingOrderId)).toEqual([s.tabId]);
  });
});

describe("a party that has left", () => {
  it("still reads its groups, with no reminder, since nothing can fire or snooze them now", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const starters = await group(v, s.partyId, "fire", [timedLine(v, "croquettes")]);
    const desserts = await group(v, s.partyId, "hold", [line(v, "flan")]);
    await at(T(0), () => serveGroup(v, s.partyId, starters.id));
    expect((await currentOrders(s.partyId)).reminder).toEqual({
      groupId: desserts.id,
      dueAt: T(10),
    });
    await paySavedBillInCash(
      { admission: testTradingAdmission(), db: suite.db, backend, clock },
      v.cfg,
      await counterFixtureOperator(suite.db, v.cfg.origin.deviceId),
      s.tabId,
      "13.00",
    );
    const expectedPartyRevision = await revisionOf(s.partyId);
    await inTx((tx) =>
      finishTable(tx, { partyId: s.partyId, expectedPartyRevision, operatorId: ALEX }),
    );
    const [party] = await suite.db
      .select({ state: parties.state })
      .from(parties)
      .where(eq(parties.id, s.partyId));
    expect(party!.state).not.toBe("open");

    const read = await currentOrders(s.partyId);

    expect(read.reminder).toBeNull();
    expect(read.groups.map((g) => [g.id, g.state])).toEqual([
      [starters.id, "fired"],
      [desserts.id, "held"],
    ]);
  });
});

describe("where each submission's groups go (spec §3)", () => {
  const item = (v: Venue, dish: Dish): DraftLineInput => ({
    sourceLineId: null,
    slot: 0,
    joinGroupId: null,
    afterGroupId: null,
    menuItemId: v.offer(dish),
    variantId: null,
    menuVersionId: null,
    options: [],
    extras: [],
    note: null,
    quantity: "1",
    courseId: null,
    noMerge: false,
  });
  const save = (partyId: string, operatorId: string, lines: DraftLineInput[], billId?: string) =>
    inTx(async (tx) => {
      const [bill] = await tx
        .select({ id: workingOrders.id })
        .from(workingOrders)
        .where(eq(workingOrders.partyId, partyId))
        .limit(1);
      return saveDraft(tx, partyId, operatorId, {
        billId: billId ?? bill!.id,
        draftId: null,
        revision: 0,
        lines,
      });
    });
  const submit = async (
    v: Venue,
    partyId: string,
    draft: Draft,
    groups: { lineIds: string[]; release: GroupRelease }[],
  ) => {
    const expectedPartyRevision = await revisionOf(partyId);
    return inTx(async (tx) =>
      submitDraft(tx, v.cfg, partyId, draft.id, {
        operatorId: draft.ownerId,
        submissionId: randomUUID(),
        expectedEdit: await expectedDraftEditForTest(tx, draft),
        draftRevision: draft.revision,
        expectedPartyRevision,
        groups,
      }),
    );
  };
  const placed = async (partyId: string) =>
    (await currentOrders(partyId)).groups.map((g) => [
      g.position,
      g.state,
      g.rows.map((r) => r.name),
    ]);

  it("keeps the submitted dish order when firing a saved draft", async () => {
    const v = await setupVenue();
    const { partyId } = await seated(v);
    const draft = await save(partyId, ALEX, [item(v, "steak"), item(v, "flan")]);
    const [steak, flan] = draft.lines;
    await submit(v, partyId, draft, [{ lineIds: [flan!.id, steak!.id], release: "fire" }]);
    expect(await placed(partyId)).toEqual([[1, "fired", ["flan", "steak"]]]);
  });

  it("numbers a draft's partial sends, and drafts sent after them, in the order they were sent", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const alex = await save(s.partyId, ALEX, [item(v, "croquettes"), item(v, "steak")]);
    const miaBillId = await inTx(async (tx) => {
      const bill = await seedWorkingOrder(tx, {
        source: "dashboard",
        orderNumber: 2,
        partyId: s.partyId,
      });
      await VENUE_SERVICE.recordOrderContext(tx, bill!.id, v.zoneId);
      return bill!.id;
    });
    const mia = await save(s.partyId, MIA, [item(v, "water")], miaBillId);
    const { draft: rest } = await submit(v, s.partyId, alex, [
      { lineIds: [alex.lines[0]!.id], release: "fire" },
    ]);
    await submit(v, s.partyId, mia, [{ lineIds: [mia.lines[0]!.id], release: "fire" }]);
    await submit(v, s.partyId, rest!, [{ lineIds: [rest!.lines[0]!.id], release: "hold" }]);
    const dessert = await save(s.partyId, ALEX, [item(v, "flan")]);
    await submit(v, s.partyId, dessert, [{ lineIds: [dessert.lines[0]!.id], release: "hold" }]);

    expect(await placed(s.partyId)).toEqual([
      [1, "fired", ["croquettes"]],
      [2, "fired", ["water"]],
      [3, "held", ["steak"]],
      [4, "held", ["flan"]],
    ]);
  });

  it("puts a later submission joined to a held group in that group, starting none", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const first = await args(s.partyId);
    const { groups } = await inTx((tx) =>
      submitGroups(tx, v.cfg, s.partyId, {
        ...first,
        groups: [
          { release: "fire", lines: [line(v, "croquettes")] },
          { release: "hold", lines: [line(v, "steak")] },
        ],
      }),
    );
    const command = await args(s.partyId);
    await inTx((tx) =>
      submitGroups(tx, v.cfg, s.partyId, {
        ...command,
        groups: [{ release: "hold", lines: [line(v, "flan")] }],
        joinGroupId: groups[1]!.id,
      }),
    );

    expect(await placed(s.partyId)).toEqual([
      [1, "fired", ["croquettes"]],
      [2, "held", ["steak", "flan"]],
    ]);
  });
});

describe("when each group was sent and who sent it (spec §4; owner 2026-09-28)", () => {
  const staff = async (displayName: string) => {
    const [row] = await seedPersons(suite.db, { displayName });
    return row!.id;
  };
  const submitAs = async (
    v: Venue,
    partyId: string,
    operatorId: string,
    release: GroupRelease,
    lines: GroupLine[],
  ) => {
    const command = { ...(await args(partyId)), operatorId };
    const { groups } = await inTx((tx) =>
      submitGroups(tx, v.cfg, partyId, { ...command, groups: [{ release, lines }] }),
    );
    return groups[0]!;
  };
  const fireAs = async (v: Venue, partyId: string, groupId: string, operatorId: string) => {
    const command = { ...(await args(partyId)), operatorId };
    await inTx((tx) => fireGroup(tx, v.cfg, partyId, groupId, command));
  };
  const stored = async (groupId: string) => {
    const [row] = await suite.db
      .select({
        createdAt: orderGroups.createdAt,
        firedAt: orderGroups.firedAt,
        submittedBy: orderGroups.submittedBy,
        firedBy: orderGroups.firedBy,
      })
      .from(orderGroups)
      .where(eq(orderGroups.id, groupId));
    return row!;
  };
  const sent = async (partyId: string) =>
    (await currentOrders(partyId)).groups.map((g) => [g.id, g.sentAt, g.sentBy]);

  it("shows a group fired at once as sent when it fired, by the person who fired it", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const alex = await staff("Alex");
    const starters = await at(T(0), () =>
      submitAs(v, s.partyId, alex, "fire", [line(v, "croquettes")]),
    );

    const { firedAt } = await stored(starters.id);
    expect(firedAt).toBe(T(0));
    expect(await sent(s.partyId)).toEqual([[starters.id, firedAt, "Alex"]]);
  });

  it("shows a held group as sent when it was held, by the person who held it", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const alex = await staff("Alex");
    const mains = await at(T(0), () => submitAs(v, s.partyId, alex, "hold", [line(v, "steak")]));

    const { createdAt } = await stored(mains.id);
    expect(createdAt).toBe(T(0));
    expect(await sent(s.partyId)).toEqual([[mains.id, createdAt, "Alex"]]);
  });

  it("shows a held group fired later by someone else as sent when it fired, by the person who fired it", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const alex = await staff("Alex");
    const mia = await staff("Mia");
    const mains = await at(T(0), () => submitAs(v, s.partyId, alex, "hold", [line(v, "steak")]));
    await at(T(7), () => fireAs(v, s.partyId, mains.id, mia));

    expect(await stored(mains.id)).toEqual({
      createdAt: T(0),
      firedAt: T(7),
      submittedBy: alex,
      firedBy: mia,
    });
    expect(await sent(s.partyId)).toEqual([[mains.id, T(7), "Mia"]]);
  });

  it("shows a group moved lines start as sent when they moved, by the person who moved them", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    const alex = await staff("Alex");
    const mia = await staff("Mia");
    const mains = await at(T(0), () =>
      submitAs(v, s.partyId, alex, "hold", [line(v, "steak"), line(v, "flan")]),
    );
    const command = { ...(await args(s.partyId)), operatorId: mia };
    await at(T(9), () =>
      inTx((tx) =>
        moveLinesToGroup(
          tx,
          v.cfg,
          s.partyId,
          [{ lineId: mains.lineIds[1]!, quantity: "1" }],
          "new",
          command,
        ),
      ),
    );

    const read = await currentOrders(s.partyId);
    expect(read.groups.map((g) => [g.rows.map((r) => r.name), g.sentAt, g.sentBy])).toEqual([
      [["steak"], T(0), "Alex"],
      [["flan"], T(9), "Mia"],
    ]);
  });
});

describe("Sent rows read facts (A773)", () => {
  it("reads stored family amounts and bill status without changing any bill rows", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    await groupedGroup(v, s, "fire", [
      {
        ...line(v, "steak", "2"),
        extras: [{ listId: v.extrasListId, picks: [{ productId: v.sauceId, quantity: 1 }] }],
      },
    ]);
    const rows = await linesByName(s.partyId);
    const parent = rows.find((row) => row.parentLineId === null)!;
    const extra = rows.find((row) => row.parentLineId === parent.id)!;
    await inTx(async (tx) => {
      await tx
        .update(workingOrderLines)
        .set({ unitPriceGross: 1999, lineTotal: 1999 })
        .where(eq(workingOrderLines.id, parent.id));
      await tx
        .update(workingOrderLines)
        .set({
          quantity: 4000,
          soldInEach: true,
          unitName: { [LOCALE]: "ud" },
          unitPriceGross: 1,
          lineTotal: 1,
        })
        .where(eq(workingOrderLines.id, extra.id));
    });
    const before = await snapshot(s.partyId);
    const read = await currentOrders(s.partyId);
    expect(read.groups[0]!.rows).toHaveLength(1);
    expect(read.groups[0]!.rows[0]).toMatchObject({
      billStatus: "open",
      lineId: parent.id,
      quantity: "2.000",
      netAmount: "20.00",
      extras: [
        {
          lineId: extra.id,
          quantity: "4.000",
          perDish: 2,
          netAmount: "0.01",
          unitPriceGross: "0.01",
          priceQuantity: "1.000",
        },
      ],
    });
    expect(await snapshot(s.partyId)).toEqual(before);
  });

  it("waits for every kitchen component and uses the last ready time, including a split-off extra", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    await group(v, s.partyId, "fire", [
      {
        ...line(v, "steak"),
        extras: [{ listId: v.extrasListId, picks: [{ productId: v.sauceId, quantity: 1 }] }],
      },
    ]);
    const rows = await linesByName(s.partyId);
    const parent = rows.find((row) => row.parentLineId === null)!;
    const extra = rows.find((row) => row.parentLineId === parent.id)!;
    await inTx(async (tx) => {
      const [ticket] = await tx
        .select()
        .from(ticketItems)
        .where(eq(ticketItems.workingOrderLineId, parent.id));
      await tx
        .update(ticketItems)
        .set({ state: "ready", readyAt: T(5), firedAt: T(0) })
        .where(eq(ticketItems.id, ticket!.id));
      await tx.insert(ticketItems).values({
        ...ticket!,
        id: randomUUID(),
        workingOrderLineId: extra.id,
        state: "preparing",
        firedAt: T(1),
        readyAt: null,
      });
    });
    expect((await currentOrders(s.partyId)).groups[0]!.rows[0]).toMatchObject({
      readyAt: null,
      firedAt: T(0),
    });
    await inTx((tx) =>
      tx
        .update(ticketItems)
        .set({ state: "ready", readyAt: T(9) })
        .where(eq(ticketItems.workingOrderLineId, extra.id)),
    );
    expect((await currentOrders(s.partyId)).groups[0]!.rows[0]).toMatchObject({
      readyAt: T(9),
      firedAt: T(0),
    });
  });

  it("picks the earliest fire and request and the latest ready time by time, not by how each is written", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    await group(v, s.partyId, "fire", [
      {
        ...line(v, "steak"),
        extras: [{ listId: v.extrasListId, picks: [{ productId: v.sauceId, quantity: 1 }] }],
      },
    ]);
    const rows = await linesByName(s.partyId);
    const parent = rows.find((row) => row.parentLineId === null)!;
    const extra = rows.find((row) => row.parentLineId === parent.id)!;
    // Each extra time sorts the other way as text: 10:30+01:00 is 09:30Z, 11:20+01:00 is 10:20Z.
    await inTx(async (tx) => {
      const [ticket] = await tx
        .select()
        .from(ticketItems)
        .where(eq(ticketItems.workingOrderLineId, parent.id));
      await tx
        .update(ticketItems)
        .set({
          state: "ready",
          requestedAt: "2026-11-16T10:00:00.000Z",
          firedAt: "2026-11-16T10:00:00.000Z",
          readyAt: "2026-11-16T10:50:00.000Z",
        })
        .where(eq(ticketItems.id, ticket!.id));
      await tx.insert(ticketItems).values({
        ...ticket!,
        id: randomUUID(),
        workingOrderLineId: extra.id,
        state: "ready",
        requestedAt: "2026-11-16T10:30:00+01:00",
        firedAt: "2026-11-16T10:30:00+01:00",
        readyAt: "2026-11-16T11:20:00+01:00",
      });
    });
    expect((await currentOrders(s.partyId)).groups[0]!.rows[0]).toMatchObject({
      firedAt: "2026-11-16T10:30:00+01:00",
      requestedAt: "2026-11-16T10:30:00+01:00",
      readyAt: "2026-11-16T10:50:00.000Z",
    });
  });

  it("uses the sent time of a no-preparation dish without inventing kitchen readiness", async () => {
    const v = await setupVenue();
    const s = await seated(v);
    await at(T(2), () => group(v, s.partyId, "fire", [line(v, "water")]));
    expect((await currentOrders(s.partyId)).groups[0]!.rows[0]).toMatchObject({
      kitchen: null,
      released: true,
      readyAt: null,
      firedAt: T(2),
      netAmount: "2.00",
      billStatus: "open",
    });
  });
});

describe("a paid held dish fired on its own", () => {
  it("preserves the paid charge, adjustment, payment and fiscal snapshots while companions stay held", async () => {
    await seedPersons(suite.db, { id: ALEX, displayName: "Alex", role: "admin", status: "active" });
    const v = await setupVenue();
    const s = await seated(v);
    const held = await groupedGroup(v, s, "hold", [
      {
        ...line(v, "steak", "2"),
        extras: [{ listId: v.extrasListId, picks: [{ productId: v.sauceId, quantity: 1 }] }],
      },
      line(v, "flan"),
    ]);
    await inTx(async (tx) => {
      const reason = await createAdjustmentReason(tx, {
        name: "Held dish discount",
        names: {},
        kind: "comp",
        actions: ["discount_percent"],
        maxPercentBp: null,
        maxAmount: null,

        noteRequired: false,
      });
      const [dish] = await tx
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.id, held.lineIds[0]!));
      const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, s.tabId));
      await applyAdjustment(
        tx,
        v.cfg,
        {
          admission: testTradingAdmission(),
          expectedEdit: await readBillEditState(tx, s.tabId),
          orderId: s.tabId,
          expectedRevision: bill!.revision,
          submissionId: randomUUID(),
          lineId: dish!.id,
          reasonId: reason.id,
          action: "discount_percent",
          percentBp: 2500,
          note: null,
          operatorId: ALEX,
        },
        v.cfg.locale,
      );
    });
    await paySavedBillInCash(
      { admission: testTradingAdmission(), db: suite.db, backend, clock },
      v.cfg,
      {
        personId: ALEX,
        sessionId: await openTillSession(suite.db, {
          personId: ALEX,
          deviceId: v.cfg.origin.deviceId,
        }),
      },
      s.tabId,
      "100.00",
    );
    const before = await suite.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, s.tabId))
      .orderBy(workingOrderLines.lineNo);
    const steak = before.find((row) => row.name === "steak")!;
    const flan = before.find((row) => row.name === "flan")!;
    async function financial() {
      return {
        bill: await suite.db.select().from(workingOrders).where(eq(workingOrders.id, s.tabId)),
        sales: await suite.db.all(sql`select * from sales order by id`),
        saleLines: await suite.db.all(sql`select * from sale_lines order by id`),
        tenders: await suite.db.all(sql`select * from tenders order by id`),
        invoices: await suite.db.all(sql`select * from verifactu_records order by id`),
        numbers: await suite.db.all(sql`select * from invoice_series order by id`),
        adjustments: await suite.db.select().from(adjustments).orderBy(adjustments.id),
        payments: await suite.db.all(sql`select * from bill_payments order by id`),
        refunds: await suite.db.all(sql`select * from refunds order by id`),
      };
    }
    const facts = await financial();
    expect(facts.bill[0]!.status).toBe("settled");
    expect(facts.adjustments).toHaveLength(1);
    expect(facts.adjustments[0]).toMatchObject({ action: "discount_percent", percentBp: 2500 });
    expect(facts.sales).toHaveLength(1);
    expect(facts.invoices).toHaveLength(1);
    const command = await args(s.partyId);
    await inTx((tx) => fireHeldLine(tx, v.cfg, s.partyId, steak.id, command));
    expect(await financial()).toEqual(facts);
    const after = await suite.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, s.tabId))
      .orderBy(workingOrderLines.lineNo);
    const fired = after.find((row) => row.id === steak.id)!.groupId;
    expect(fired).not.toBe(held.id);
    expect(after).toEqual(
      before.map((row) => ({
        ...row,
        groupId: row.id === flan.id ? row.groupId : fired,
        sentAt: row.id === flan.id ? row.sentAt : expect.any(String),
        sentNutrition:
          row.id === flan.id ? row.sentNutrition : { allergens: null, dietaryDeclarations: [] },
      })),
    );
    expect(after.find((row) => row.id === flan.id)).toEqual(flan);
    expect(
      after
        .filter((row) => row.id === steak.id || row.parentLineId === steak.id)
        .map((row) => row.groupId),
    ).toEqual([fired, fired]);
    const read = await currentOrders(s.partyId);
    expect(read.groups.map((g) => [g.displayNumber, g.state, g.rows.map((r) => r.name)])).toEqual([
      [1, "held", ["flan"]],
      [2, "fired", ["steak"]],
    ]);
    const afterFirst = await snapshot(s.partyId);
    expect(await inTx((tx) => fireHeldLine(tx, v.cfg, s.partyId, steak.id, command))).toEqual({
      revision: command.expectedPartyRevision + 1,
    });
    expect(await snapshot(s.partyId)).toEqual(afterFirst);
    expect(await financial()).toEqual(facts);
  });
});
