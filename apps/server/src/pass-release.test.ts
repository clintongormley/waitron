import { seedDeviceProfiles, seedActivityActor } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { randomUUID } from "node:crypto";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  floorZones,
  incidents,
  kitchenStations,
  parties,
  printJobs,
  printers,
  serviceCommands,
  ticketItems,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { CapabilityFlag, FormFactor } from "@waitron/layouts";
import type { DeviceKitchenScreen } from "@waitron/module";
import {
  createDepartment,
  createServiceZone,
  setProfileServiceAccess,
} from "@waitron/venue-service";

import { recordAttendanceFact } from "./attendance-capture.js";
import { moveDishes } from "./testing/bill-action-fixture.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { openTillSession } from "./testing/session-device.js";
import { systemClock } from "./till-backend.js";
import {
  fireNewOrder,
  setupSplitExtrasVenue,
  useSplitExtrasDb,
} from "./testing/split-extras-venue.js";
import { readOrderKitchenNotes, setOrderKitchenNote } from "./order-kitchen-note.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { OPERATOR } from "./testing/party-venue.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { routeProductTo } from "./testing/zone-offers.js";
import { createStation } from "./kitchen.js";
import { VENUE_SERVICE } from "./modules.js";
import { passScopeOf, readPassCardRows, readScopedPassBoard } from "./pass-board.js";
import { passCardRelease, type PassCard } from "./pass-card.js";
import { listTablesWithState } from "./working-order-table-state.js";
import { updateOrderLine } from "./working-order-held-write.js";
import { fireOrderLines } from "./working-order-kitchen-service.js";
import { type OrderLinePatch } from "./working-order-edit-state.js";
import { routingOnce } from "./working-order-kitchen-fire.js";
import { markServed, unmarkServed } from "./working-order-serving.js";
import { addPrintAgent, claimJobs, receiptPrinter } from "./testing/venue-printing.js";
import { cancelLine, cancelItemForTest } from "./testing/cancel-line.js";
import { cancelItem } from "./line-cancel.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { passReleaseAsk, releasePassItems, type PassActor } from "./pass-release.js";
import * as kitchenRelease from "./kitchen-release.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { parkedRace } from "./testing/parked-race.js";
import { setStationPrinting } from "./testing/station-printing.js";
import {
  addGroupedTabRound,
  addTabRound,
  moveDishesToStation,
} from "./testing/order-writer-fixture.js";
import { fireGroup } from "./order-group-release.js";
import { submitGroups } from "./order-group-submission.js";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { setStationToday } from "@waitron/venue-service";
import { createPrinter } from "@waitron/printing";
import type { KitchenAllergyBlock } from "@waitron/module";
import { createTable } from "./testing/live-table.js";
import { joinTables, splitTable } from "./testing/table-action-fixture.js";
import { reprintOrderTickets } from "./kitchen-ticket-reprint.js";
import { commandFor, inTx, seat, setupPartyVenue } from "./testing/party-venue.js";
import { readBillEditState } from "./bill-editing.js";
import { attachPrinterToStation } from "./station-printers.js";
import { withStationDishes } from "./station-closing.js";
import { enqueueKitchenAllergyChanges } from "./kitchen-allergy.js";
import { allergyTargets, applyPartyAllergyPatch, readPartyAllergyView } from "./party-allergy.js";
import { ALLERGEN_NAMES, KITCHEN_ALLERGY_WORDS } from "./i18n/kitchen-allergy.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
let db: Database;
beforeAll(() => {
  db = suite.db;
  useSplitExtrasDb(db);
});
afterEach(() => {
  vi.useRealTimers();
});

const AT = "2026-03-14T12:00:00.000Z";
const LATER = "2026-03-14T12:05:00.000Z";
const AT_CLOCK = "13:00";
const LATER_CLOCK = "13:05";

type Venue = Awaited<ReturnType<typeof setupSplitExtrasVenue>>;
/** Either fixture venue: the helpers below read its config alone. */
type AnyVenue = Pick<Venue, "cfg">;

const dish = (venue: Venue, product: "burger" | "cheese", chips = false) => ({
  menuItemId: venue.tables.offerFor(venue.products[product]),
  quantity: "1",
  ...(chips
    ? {
        extras: [
          {
            listId: venue.lists.burger,
            picks: [{ productId: venue.products.chips, quantity: 1 }],
          },
        ],
      }
    : {}),
});

async function ticketItemOf(tx: Transaction, lineId: string): Promise<string> {
  const [row] = await tx
    .select({ id: ticketItems.id })
    .from(ticketItems)
    .where(eq(ticketItems.workingOrderLineId, lineId));
  return row!.id;
}

/** A device with its own kitchen profile, which may run the pass. */
async function device(
  venue: AnyVenue,
  name: string,
  choice: { kitchenScreen?: DeviceKitchenScreen; stationId?: string },
): Promise<PassActor> {
  const [profile] = await withTransaction(db, (tx) =>
    seedDeviceProfiles(tx, {
      name: `${name} profile`,
      formFactor: "kds",
      capabilities: ["prepare-orders", "run-the-pass"],
    }),
  );
  const joined = await enrolDeviceForTest(db, venue.cfg, {
    name,
    profileId: profile!.id,
    ...choice,
  });
  return { deviceId: joined.deviceId, personId: null };
}

const passOn = (
  venue: AnyVenue,
  name: string,
  stationIds: string[] | null,
  zoneIds: string[] | null = null,
) => device(venue, name, { kitchenScreen: { kind: "pass", stationIds, zoneIds } });

/** The device's pass screen's To fire cards, read as its board reads them. */
async function toFire(by: PassActor): Promise<PassCard[]> {
  return withTransaction(db, async (tx) => {
    const screen = (await VENUE_SERVICE.readDeviceKitchenScreens(tx, by.deviceId)).find(
      (candidate) => candidate.kind === "pass",
    )!;
    return (await readScopedPassBoard(tx, passScopeOf(screen))).toFire;
  });
}

const askOf = (card: PassCard) => ({
  submissionId: randomUUID(),
  target: card.target,
  ticketItemIds: card.releaseTicketItemIds,
  expectedContext: card.releaseContext,
});

const release = (
  venue: AnyVenue,
  by: PassActor,
  body: unknown,
  attendance?: Parameters<typeof releasePassItems>[4],
) => withTransaction(db, (tx) => releasePassItems(tx, venue.cfg, by, body, attendance));

async function rows(ids: string[]) {
  return withTransaction(db, (tx) =>
    tx.select().from(ticketItems).where(inArray(ticketItems.id, ids)).orderBy(asc(ticketItems.id)),
  );
}

async function jobCount(): Promise<number> {
  const [row] = await withTransaction(db, (tx) =>
    tx.select({ count: sql<number>`count(*)` }).from(printJobs),
  );
  return row!.count;
}

/** Refused with `code`, and the named rows and the print jobs as they were. */
async function refusedWhole(
  attempt: Promise<unknown>,
  code: string,
  ids: string[],
  params?: Record<string, unknown>,
) {
  const before = await rows(ids);
  const jobs = await jobCount();
  await expect(attempt).rejects.toMatchObject(params === undefined ? { code } : { code, params });
  expect(await rows(ids)).toEqual(before);
  expect(await jobCount()).toBe(jobs);
}

/** Grill and Cold wait; one Fire now group of a burger (Grill) and a salad (Cold), and a hot and
 *  a cold pass on the party's zone. */
async function hotAndCold() {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  const venue = await setupSplitExtrasVenue();
  const placed = await withTransaction(db, async (tx) => {
    const cold = (await createStation(tx, { name: "Cold" })).id;
    await routeProductTo(tx, venue.products.cheese, cold);
    await setStationsWaitForPass(tx, true, [venue.stations.grill, cold]);
    const group = (
      await placeGroups(tx, venue.cfg, venue.party.partyId, {
        operatorId: OPERATOR,
        groups: [{ lines: [dish(venue, "burger"), dish(venue, "cheese")], release: "fire" }],
      })
    ).groups[0]!;
    const [burgerLine, saladLine] = group.lineIds as [string, string];
    return {
      cold,
      groupId: group.id,
      burgerLine,
      burger: await ticketItemOf(tx, burgerLine),
      salad: await ticketItemOf(tx, saladLine),
    };
  });
  const hot = await passOn(venue, "Hot pass", [venue.stations.grill]);
  const coldPass = await passOn(venue, "Cold pass", [placed.cold]);
  return { venue, ...placed, hot, coldPass };
}

function thrown(attempt: () => unknown): unknown {
  try {
    attempt();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("A773 pass release: set and stamps", () => {
  it("skips unseen Fire and Undo on both printers when the dish is cancelled", async () => {
    const { venue, hot } = await hotAndCold();
    const agent = await addPrintAgent({ db });
    const copies = [await receiptPrinter({ db }), await receiptPrinter({ db })];
    for (const { id } of copies)
      await withTransaction(db, (tx) =>
        attachPrinterToStation(tx, { stationId: venue.stations.grill, printerId: id }),
      );
    const fire = askOf((await toFire(hot))[0]!);
    await release(venue, hot, fire);
    await release(venue, hot, { ...fire, submissionId: randomUUID(), undoOf: fire.submissionId });
    await withTransaction(db, (tx) => cancelLine(tx, venue.cfg, venue.party.tabId, 1));
    for (const { id } of copies) {
      expect((await printedAt(id)).length).toBeGreaterThanOrEqual(2);
      expect((await claimJobs({ db }, agent, id)).map((j) => decodeTicket(j.payload))).toEqual([]);
    }
  });

  it("keeps the previous queue time and only this Fire's jobs on the box for Undo", async () => {
    const f = await hotAndCold();
    const ask = askOf((await toFire(f.hot))[0]!);
    const [before] = await rows([f.burger]);
    const jobs = await jobCount();
    vi.setSystemTime(new Date(LATER));
    const answer = { releasedTicketItemIds: [f.burger] };
    expect(await release(f.venue, f.hot, ask)).toEqual(answer);
    expect(await release(f.venue, f.hot, ask)).toEqual(answer);
    await withTransaction(db, async (tx) => {
      const printedJobs = await tx
        .select({ id: printJobs.id })
        .from(printJobs)
        .orderBy(sql`rowid`);
      const jobIds = printedJobs.slice(jobs).map((job) => job.id);
      expect(jobIds.length).toBeGreaterThan(0);
      const [command] = await tx
        .select()
        .from(serviceCommands)
        .where(eq(serviceCommands.submissionId, ask.submissionId));
      expect(command!.result.value).toMatchObject({
        ...answer,
        move: {
          at: LATER,
          jobIds,
          before: [{ id: f.burger, queuedAt: before!.queuedAt, moveCount: before!.moveCount }],
        },
      });
    });
  });

  it("refuses a second display's delayed Fire after Undo restores the card", async () => {
    const f = await hotAndCold();
    const card = (await toFire(f.hot))[0]!;
    const other = await passOn(f.venue, "Other pass", [f.venue.stations.grill]);
    const late = askOf((await toFire(other))[0]!);
    const [before] = await rows([f.burger]);
    vi.setSystemTime(new Date(LATER));
    const fire = askOf(card);
    const undo = { ...fire, submissionId: randomUUID(), undoOf: fire.submissionId };
    await release(f.venue, f.hot, fire);
    await expect(release(f.venue, other, undo)).rejects.toMatchObject({
      code: "ticket.pass_context_changed",
    });
    await release(f.venue, f.hot, undo);
    expect(await rows([f.burger])).toMatchObject([{ firedAt: null, queuedAt: before!.queuedAt }]);
    expect((await toFire(f.hot))[0]!.requestedAt).toBe(AT);
    const fresh = askOf((await toFire(other))[0]!);

    await expect(release(f.venue, other, late)).rejects.toMatchObject({
      code: "ticket.pass_context_changed",
    });
    await expect(release(f.venue, other, fresh)).resolves.toEqual({
      releasedTicketItemIds: [f.burger],
    });
    const jobs = await jobCount();
    await release(f.venue, f.hot, undo);
    expect(await jobCount()).toBe(jobs);
    expect(await toFire(f.hot)).toHaveLength(0);
    await expect(
      release(f.venue, f.hot, { ...undo, submissionId: randomUUID() }),
    ).rejects.toMatchObject({ code: "ticket.pass_context_changed" });
  });

  it("refuses Undo once the kitchen starts one of the dishes", async () => {
    const f = await hotAndCold();
    const every = await passOn(f.venue, "Both", [f.venue.stations.grill, f.cold]);
    const fire = askOf((await toFire(every))[0]!);
    expect(fire.ticketItemIds.sort()).toEqual([f.burger, f.salad].sort());
    await release(f.venue, every, fire);
    await withTransaction(db, (tx) =>
      tx
        .update(ticketItems)
        .set({ state: "preparing", preparingAt: AT })
        .where(eq(ticketItems.id, f.salad)),
    );
    const before = await rows([f.burger, f.salad]);
    await expect(
      release(f.venue, every, { ...fire, submissionId: randomUUID(), undoOf: fire.submissionId }),
    ).rejects.toMatchObject({ code: "ticket.pass_context_changed" });
    expect(await rows([f.burger, f.salad])).toEqual(before);
    await withTransaction(db, (tx) =>
      tx
        .update(ticketItems)
        .set({ state: "queued", preparingAt: null, moveCount: sql`${ticketItems.moveCount}+2` })
        .where(eq(ticketItems.id, f.salad)),
    );
    await expect(
      release(f.venue, every, { ...fire, submissionId: randomUUID(), undoOf: fire.submissionId }),
    ).rejects.toMatchObject({ code: "ticket.pass_context_changed" });
  });

  it("releases disjoint sets from a hot and a cold pass on one zone", async () => {
    const f = await hotAndCold();
    const [hotCard] = await toFire(f.hot);
    const [coldCard] = await toFire(f.coldPass);
    expect(hotCard!.releaseTicketItemIds).toEqual([f.burger]);
    expect(coldCard!.releaseTicketItemIds).toEqual([f.salad]);
    const [burgerBefore, saladBefore] = [(await rows([f.burger]))[0]!, (await rows([f.salad]))[0]!];
    expect(burgerBefore).toMatchObject({
      requestedAt: AT,
      firedAt: null,
      passControlled: true,
      state: "queued",
    });

    vi.setSystemTime(new Date(LATER));
    expect(await release(f.venue, f.hot, askOf(hotCard!))).toEqual({
      releasedTicketItemIds: [f.burger],
    });
    expect(await rows([f.burger])).toEqual([{ ...burgerBefore, firedAt: LATER, queuedAt: LATER }]);
    expect((await rows([f.burger]))[0]).toMatchObject({
      requestedAt: AT,
      passControlled: true,
      state: "queued",
    });
    expect(await rows([f.salad])).toEqual([saladBefore]);

    expect(await release(f.venue, f.coldPass, askOf(coldCard!))).toEqual({
      releasedTicketItemIds: [f.salad],
    });
    expect(await rows([f.salad])).toEqual([{ ...saladBefore, firedAt: LATER, queuedAt: LATER }]);
  });

  it("leaves the floor measuring a released dish from when it was asked for (D65)", async () => {
    const f = await hotAndCold();
    const every = await passOn(f.venue, "Pass", null);
    const [card] = await toFire(every);
    expect([...card!.releaseTicketItemIds].sort()).toEqual([f.burger, f.salad].sort());
    vi.setSystemTime(new Date("2026-03-14T12:14:00.000Z"));
    await release(f.venue, every, askOf(card!));
    vi.setSystemTime(new Date("2026-03-14T12:16:00.000Z"));
    const table = (await withTransaction(db, (tx) => listTablesWithState(tx))).find(
      (row) => row.id === f.venue.party.tableId,
    )!;
    expect(table.timingBand).toBe("forgotten");
    expect(table.signals.filter((signal) => signal.kind === "long_wait")).toEqual([
      { kind: "long_wait", band: "forgotten" },
    ]);
  });

  it("refuses a forged mixed batch whole", async () => {
    const f = await hotAndCold();
    const [hotCard] = await toFire(f.hot);
    await refusedWhole(
      release(f.venue, f.hot, { ...askOf(hotCard!), ticketItemIds: [f.burger, f.salad] }),
      "ticket.pass_context_changed",
      [f.burger, f.salad],
    );
  });

  it("refuses a pass on the wrong station, and a pass on the right station in another zone", async () => {
    const f = await hotAndCold();
    const [hotCard] = await toFire(f.hot);
    const fryer = await passOn(f.venue, "Fryer pass", [f.venue.stations.fryer]);
    const elsewhere = await passOn(
      f.venue,
      "Counter grill pass",
      [f.venue.stations.grill],
      [f.venue.counter.zoneId],
    );
    for (const by of [fryer, elsewhere])
      await refusedWhole(release(f.venue, by, askOf(hotCard!)), "ticket.pass_context_changed", [
        f.burger,
        f.salad,
      ]);
  });

  it("refuses a pass with no zone left, and a dish in no zone to a zone-limited pass", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const venue = await setupSplitExtrasVenue();
    const placed = await withTransaction(db, async (tx) => {
      await setStationsWaitForPass(tx, true, [venue.stations.grill]);
      const group = (
        await placeGroups(tx, venue.cfg, venue.party.partyId, {
          operatorId: OPERATOR,
          groups: [{ lines: [dish(venue, "burger")], release: "fire" }],
        })
      ).groups[0]!;
      const counterId = await fireNewOrder(tx, venue.cfg, [
        { productId: venue.products.burger, quantity: "1" },
      ]);
      await tx.execute(
        sql`update working_orders set zone_id = null, department_id = null, service_mode = null where id = ${counterId}`,
      );
      const [counterItem] = await tx
        .select({ id: ticketItems.id })
        .from(ticketItems)
        .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
        .where(eq(workingOrderLines.workingOrderId, counterId));
      return {
        tabBurger: await ticketItemOf(tx, group.lineIds[0]!),
        counterId,
        counterBurger: counterItem!.id,
      };
    });
    const every = await passOn(venue, "Every pass", null);
    const tablesOnly = await passOn(venue, "Tables pass", null, [venue.party.zoneId]);
    const counterOnly = await passOn(venue, "Counter pass", null, [venue.counter.zoneId]);
    const monitor = await device(venue, "Monitor", {
      kitchenScreen: { kind: "pass_monitor", stationIds: null, zoneIds: null },
    });
    const station = await device(venue, "Grill screen", { stationId: venue.stations.grill });
    const cards = await toFire(every);
    const tabCard = cards.find((card) => card.target.kind === "group")!;
    const counterCard = cards.find((card) => card.target.kind === "bill")!;
    expect(counterCard.target).toEqual({ kind: "bill", workingOrderId: placed.counterId });

    await withTransaction(db, (tx) =>
      tx.update(floorZones).set({ active: false }).where(eq(floorZones.id, venue.party.zoneId)),
    );
    await refusedWhole(release(venue, tablesOnly, askOf(tabCard)), "ticket.pass_context_changed", [
      placed.tabBurger,
    ]);
    await refusedWhole(
      release(venue, counterOnly, askOf(counterCard)),
      "ticket.pass_context_changed",
      [placed.counterBurger],
    );
    for (const by of [monitor, station])
      await refusedWhole(release(venue, by, askOf(counterCard)), "device.unauthorized", [
        placed.counterBurger,
      ]);

    vi.setSystemTime(new Date(LATER));
    const [before] = await rows([placed.counterBurger]);
    const counterFire = askOf(counterCard);
    expect(await release(venue, every, counterFire)).toEqual({
      releasedTicketItemIds: [placed.counterBurger],
    });
    expect(await rows([placed.counterBurger])).toEqual([
      { ...before, firedAt: LATER, queuedAt: LATER },
    ]);
    await release(venue, every, {
      ...counterFire,
      submissionId: randomUUID(),
      undoOf: counterFire.submissionId,
    });
    const held = await jobCount();
    await withTransaction(db, (tx) =>
      cancelItemForTest(tx, venue.cfg, placed.counterId, 1, undefined, OPERATOR),
    );
    expect(await jobCount()).toBeGreaterThan(held);
  });

  it.each([false, true])(
    "sends a counter note change only for work on HOLD paper (Undo: %s)",
    async (undone) => {
      const venue = await setupSplitExtrasVenue();
      const workingOrderId = await withTransaction(db, async (tx) => {
        await setStationsWaitForPass(tx, true, [venue.stations.grill]);
        return fireNewOrder(tx, venue.cfg, [{ productId: venue.products.burger, quantity: "1" }]);
      });
      const by = await passOn(venue, "Pass", null);
      const fire = askOf((await toFire(by))[0]!);
      if (undone) {
        await release(venue, by, fire);
        await release(venue, by, {
          ...fire,
          submissionId: randomUUID(),
          undoOf: fire.submissionId,
        });
      }
      const before = await printed(venue);
      if (undone) expect(before.grill!.at(-1)).toContain("HOLD");

      await withTransaction(db, async (tx) => {
        const current = (await readOrderKitchenNotes(tx, [workingOrderId])).get(workingOrderId)!;
        await setOrderKitchenNote(
          tx,
          venue.cfg,
          { workingOrderId },
          {
            submissionId: randomUUID(),
            expectedNoteRevision: current.revision,
            expectedOwnerRevision: current.ownerRevision,
            note: "Bring together",
            operatorId: OPERATOR,
            deviceId: by.deviceId,
          },
        );
      });

      const jobs = gained(before, await printed(venue));
      if (!undone) expect(jobs).toEqual(nothing);
      else expect(jobs.grill).toEqual([expect.stringContaining("Bring together")]);
      const notices = await withTransaction(db, (tx) =>
        VENUE_SERVICE.listStationNotices(tx, venue.stations.grill),
      );
      expect(notices.flatMap((notice) => notice.orderNoteChange ?? [])).toEqual(
        undone ? [{ before: null, after: "Bring together" }] : [],
      );
    },
  );

  it("refuses a malformed ask by its field", () => {
    const good = {
      submissionId: randomUUID(),
      target: { kind: "group", partyId: randomUUID(), groupId: randomUUID() },
      ticketItemIds: [randomUUID()],
      expectedContext: "a".repeat(64),
    };
    expect(passReleaseAsk(good)).toEqual(good);
    const id = randomUUID();
    for (const [body, field] of [
      [{ ...good, ticketItemIds: [] }, "ticketItemIds"],
      [{ ...good, ticketItemIds: [id, id] }, "ticketItemIds"],
      [{ ...good, ticketItemIds: ["x"] }, "ticketItemIds"],
      [{ ...good, target: { kind: "counter", orderId: randomUUID() } }, "target"],
      [{ ...good, target: { kind: "group", partyId: randomUUID() } }, "target"],
      [{ ...good, target: { kind: "bill", workingOrderId: "x" } }, "target"],
      [{ ...good, expectedContext: "a".repeat(63) }, "expectedContext"],
      [{ ...good, expectedContext: "A".repeat(64) }, "expectedContext"],
      [{ ...good, undoOf: null }, "undoOf"],
      [{ ...good, submissionId: undefined }, "submissionId"],
      [{ ...good, submissionId: "x" }, "submissionId"],
    ] as const)
      expect(thrown(() => passReleaseAsk(body))).toMatchObject({
        code: "management.request_invalid",
        params: { field },
      });
    const upper = (value: string) => value.toUpperCase();
    expect(
      passReleaseAsk({
        ...good,
        submissionId: upper(good.submissionId),
        target: {
          kind: "group",
          partyId: upper(good.target.partyId),
          groupId: upper(good.target.groupId),
        },
        ticketItemIds: good.ticketItemIds.map(upper),
      }),
    ).toEqual(good);
  });

  it("refuses an ask naming anything but exactly the card's candidates", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const venue = await setupSplitExtrasVenue();
    const placed = await withTransaction(db, async (tx) => {
      await setStationsWaitForPass(tx, true, [venue.stations.grill, venue.stations.fryer]);
      const groups = (
        await placeGroups(tx, venue.cfg, venue.party.partyId, {
          operatorId: OPERATOR,
          groups: [
            { lines: [dish(venue, "burger", true)], release: "fire" },
            { lines: [dish(venue, "burger")], release: "fire" },
            { lines: [dish(venue, "burger")], release: "hold" },
            { lines: [dish(venue, "burger")], release: "fire" },
            { lines: [dish(venue, "burger")], release: "hold" },
          ],
        })
      ).groups;
      const itemsOf = async (groupId: string) =>
        (
          await tx
            .select({ id: ticketItems.id, parentLineId: workingOrderLines.parentLineId })
            .from(ticketItems)
            .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
            .where(eq(workingOrderLines.groupId, groupId))
        ).sort((a, b) => Number(a.parentLineId !== null) - Number(b.parentLineId !== null));
      const [main, other, held, served, deleted] = groups as [
        (typeof groups)[0],
        (typeof groups)[0],
        (typeof groups)[0],
        (typeof groups)[0],
        (typeof groups)[0],
      ];
      const [burger, chips] = await itemsOf(main.id);
      const [party] = await tx
        .select({ revision: parties.revision })
        .from(parties)
        .where(eq(parties.id, venue.party.partyId));
      await markServed(
        tx,
        venue.cfg,
        venue.party.partyId,
        [{ lineId: served.lineIds[0]!, quantity: "1" }],
        {
          operatorId: OPERATOR,
          submissionId: randomUUID(),
          expectedPartyRevision: party!.revision,
        },
      );
      const deletedItem = (await itemsOf(deleted.id))[0]!.id;
      await tx.delete(ticketItems).where(eq(ticketItems.id, deletedItem));
      return {
        mainGroup: main.id,
        burger: burger!.id,
        chips: chips!.id,
        other: (await itemsOf(other.id))[0]!.id,
        held: (await itemsOf(held.id))[0]!.id,
        served: (await itemsOf(served.id))[0]!.id,
        deleted: deletedItem,
      };
    });
    const every = await passOn(venue, "Every pass", null);
    const card = (await toFire(every)).find(
      (entry) => entry.target.kind === "group" && entry.target.groupId === placed.mainGroup,
    )!;
    expect([...card.releaseTicketItemIds].sort()).toEqual([placed.burger, placed.chips].sort());
    const ask = askOf(card);
    const watched = [placed.burger, placed.chips, placed.other, placed.held, placed.served];
    for (const extra of [randomUUID(), placed.deleted, placed.served, placed.held, placed.other])
      await refusedWhole(
        release(venue, every, { ...ask, ticketItemIds: [...ask.ticketItemIds, extra] }),
        "ticket.pass_context_changed",
        watched,
      );
    await refusedWhole(
      release(venue, every, { ...ask, ticketItemIds: [placed.burger] }),
      "ticket.pass_context_changed",
      watched,
    );
  });

  it("neither sweeps a released dish nor offers it again", async () => {
    const f = await hotAndCold();
    const [hotCard] = await toFire(f.hot);
    const ask = askOf(hotCard!);
    vi.setSystemTime(new Date(LATER));
    await release(f.venue, f.hot, ask);
    const released = await rows([f.burger]);
    expect(released).toEqual([expect.objectContaining({ firedAt: LATER, queuedAt: LATER })]);

    const fresh = await withTransaction(db, async (tx) => {
      const screen = (await VENUE_SERVICE.readDeviceKitchenScreens(tx, f.hot.deviceId)).find(
        (candidate) => candidate.kind === "pass",
      )!;
      return passCardRelease(
        hotCard!.target,
        await readPassCardRows(tx, hotCard!.target),
        passScopeOf(screen),
      );
    });
    expect(fresh).toEqual({ ticketItemIds: [], context: null });

    await refusedWhole(
      release(f.venue, f.hot, { ...ask, submissionId: randomUUID() }),
      "ticket.pass_context_changed",
      [f.burger],
    );
    expect(await rows([f.burger])).toEqual(released);

    await withTransaction(db, (tx) =>
      fireOrderLines(
        tx,
        f.venue.cfg,
        f.venue.party.tabId,
        [f.burgerLine],
        undefined,
        routingOnce(tx, new Date("2026-03-14T12:10:00.000Z")),
      ),
    );
    expect(await rows([f.burger])).toEqual(released);
  });
});

const ALL_PASS: CapabilityFlag[] = ["prepare-orders", "run-the-pass"];
const EVERY_PASS: DeviceKitchenScreen = { kind: "pass", stationIds: null, zoneIds: null };

/** A pass device on a profile of `formFactor` with exactly `capabilities`. */
async function profiledPass(
  venue: Venue,
  name: string,
  formFactor: FormFactor,
  capabilities: CapabilityFlag[],
): Promise<{ deviceId: string; profileId: string }> {
  const [profile] = await withTransaction(db, (tx) =>
    seedDeviceProfiles(tx, { name: `${name} profile`, formFactor, capabilities }),
  );
  const joined = await enrolDeviceForTest(db, venue.cfg, {
    name,
    profileId: profile!.id,
    kitchenScreen: EVERY_PASS,
  });
  return { deviceId: joined.deviceId, profileId: profile!.id };
}

/** A till pass signed in as a new person. */
async function signedInTillPass(venue: Venue, name: string) {
  const made = await profiledPass(venue, name, "pos", ALL_PASS);
  const [person] = await withTransaction(db, (tx) =>
    seedPersons(tx, {
      displayName: `${name} cook`,
      pinHash: fixturePinHash("2468"),
      role: "staff",
    }),
  );
  const personId = person!.id;
  const sessionId = await openTillSession(db, { deviceId: made.deviceId, personId });
  return { ...made, by: { deviceId: made.deviceId, personId, sessionId } satisfies PassActor };
}

/** Limits the profile's service to a department of its own, so the party's zone is not its. */
async function serveElsewhere(profileId: string): Promise<void> {
  await withTransaction(db, async (tx) => {
    const deli = await createDepartment(tx, { name: "Deli" });
    const zone = await createServiceZone(tx, {
      name: "Deli counter",
      departmentId: deli.id,
    });
    await setProfileServiceAccess(tx, profileId, {
      departmentId: deli.id,
      allowedZoneIds: null,
      startingZoneId: zone.id,
    });
  });
}

describe("A773 pass release: authority", () => {
  it("refuses a profile without the action, the flag, a person or the party's zone, writing nothing", async () => {
    const f = await hotAndCold();
    const [hotCard] = await toFire(f.hot);
    const ask = askOf(hotCard!);
    const watched = [f.burger, f.salad];
    const noPrepare = await profiledPass(f.venue, "No prepare", "kds", ["run-the-pass"]);
    const noFlag = await profiledPass(f.venue, "No flag", "kds", ["prepare-orders"]);
    const nobody = await profiledPass(f.venue, "Nobody", "pos", ALL_PASS);
    const elsewhere = await signedInTillPass(f.venue, "Elsewhere");
    await serveElsewhere(elsewhere.profileId);

    await refusedWhole(
      release(f.venue, { deviceId: noPrepare.deviceId, personId: null }, ask),
      "device.forbidden_action",
      watched,
      { action: "prepare-orders" },
    );
    await refusedWhole(
      release(f.venue, { deviceId: noFlag.deviceId, personId: null }, ask),
      "device.forbidden_action",
      watched,
      { action: "run-the-pass" },
    );
    await refusedWhole(
      release(f.venue, { deviceId: nobody.deviceId, personId: null }, ask),
      "session.required",
      watched,
    );
    await refusedWhole(release(f.venue, elsewhere.by, ask), "service_zone.not_allowed", watched);
  });

  it("refuses a pass screen a narrowing took, writing nothing", async () => {
    const f = await hotAndCold();
    const [hotCard] = await toFire(f.hot);
    const narrowed = await profiledPass(f.venue, "Narrowed", "kds", ALL_PASS);
    const by: PassActor = { deviceId: narrowed.deviceId, personId: null };
    expect((await toFire(by)).map((card) => card.target)).toContainEqual(hotCard!.target);
    await withTransaction(db, (tx) =>
      VENUE_SERVICE.setProfileKitchenScreens(tx, narrowed.profileId, {
        station: { stationIds: null, zoneIds: null },
      }),
    );
    const screens = await withTransaction(db, (tx) =>
      VENUE_SERVICE.readDeviceKitchenScreens(tx, narrowed.deviceId),
    );
    expect(screens.find((screen) => screen.kind === "pass")).toBeUndefined();
    await refusedWhole(release(f.venue, by, askOf(hotCard!)), "device.unauthorized", [
      f.burger,
      f.salad,
    ]);
  });

  it("answers the authority before the ask's shape", async () => {
    const venue = await setupSplitExtrasVenue();
    const body = { submissionId: randomUUID(), expectedPartyRevision: 0 };
    const noPrepare = await profiledPass(venue, "No prepare", "kds", ["run-the-pass"]);
    const noFlag = await profiledPass(venue, "No flag", "kds", ["prepare-orders"]);
    const both = await profiledPass(venue, "Both", "kds", ALL_PASS);
    await expect(
      release(venue, { deviceId: noPrepare.deviceId, personId: null }, body),
    ).rejects.toMatchObject({
      code: "device.forbidden_action",
      params: { action: "prepare-orders" },
    });
    await expect(
      release(venue, { deviceId: noFlag.deviceId, personId: null }, body),
    ).rejects.toMatchObject({
      code: "device.forbidden_action",
      params: { action: "run-the-pass" },
    });
    await expect(
      release(venue, { deviceId: both.deviceId, personId: null }, body),
    ).rejects.toMatchObject({
      code: "management.request_invalid",
      params: { field: "ticketItemIds" },
    });
  });

  it("checks the party's zone after the ask's shape", async () => {
    const f = await hotAndCold();
    const [hotCard] = await toFire(f.hot);
    const ask = askOf(hotCard!);
    const elsewhere = await signedInTillPass(f.venue, "Elsewhere");
    await serveElsewhere(elsewhere.profileId);
    const malformed = {
      ...ask,
      target: { kind: "group", partyId: f.venue.party.partyId, groupId: "x" },
    };
    await refusedWhole(
      release(f.venue, elsewhere.by, malformed),
      "management.request_invalid",
      [f.burger, f.salad],
      { field: "target" },
    );
    await refusedWhole(release(f.venue, elsewhere.by, ask), "service_zone.not_allowed", [
      f.burger,
      f.salad,
    ]);
  });

  /** One Fire now group whose two burgers sit on two bills, and its one card. */
  async function burgersOnTwoBills() {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const venue = await setupSplitExtrasVenue();
    const billId = await withTransaction(db, async (tx) => {
      await setStationsWaitForPass(tx, true, [venue.stations.grill]);
      const placed = await placeGroups(tx, venue.cfg, venue.party.partyId, {
        operatorId: OPERATOR,
        groups: [{ lines: [dish(venue, "burger"), dish(venue, "burger")], release: "fire" }],
      });
      const second = placed.groups[0]!.lineIds[1]!;
      const [party] = await tx
        .select({ revision: parties.revision })
        .from(parties)
        .where(eq(parties.id, venue.party.partyId));
      return (
        await moveDishes(tx, venue.cfg, venue.party.tabId, null, [second], {
          partyId: venue.party.partyId,
          expectedPartyRevision: party!.revision,
          operatorId: OPERATOR,
        })
      ).billId;
    });
    return { venue, billId };
  }

  const attendance = () => ({ recorder: recordAttendanceFact, clock: systemClock() });

  it("records Undo on both bills once and keeps their ticket order", async () => {
    const { venue, billId } = await burgersOnTwoBills();
    const { by } = await signedInTillPass(venue, "Till pass");
    const fire = askOf((await toFire(by))[0]!);
    let tail = 999999;
    const ids = vi
      .spyOn(crypto, "randomUUID")
      .mockImplementation(() => `00000000-0000-4000-8000-000000${tail--}` as const);
    try {
      await release(venue, by, fire);
    } finally {
      ids.mockRestore();
    }
    const undo = { ...fire, submissionId: randomUUID(), undoOf: fire.submissionId };
    const recorder = vi.fn<typeof recordAttendanceFact>().mockResolvedValue(undefined);
    for (let i = 0; i < 2; i++) await release(venue, by, undo, { recorder, clock: systemClock() });
    expect(recorder.mock.calls.map(([, fact]) => fact.key).sort()).toEqual(
      [venue.party.tabId, billId].map((id) => "service:" + id + ":" + undo.submissionId).sort(),
    );
    const tickets = (await printed(venue)).grill!;
    expect(tickets.slice(2)).toEqual(
      tickets.slice(0, 2).map((ticket) => "*** FIRE CANCELLED · HOLD ***\n" + ticket),
    );
  });

  it("records no kitchen work for a kitchen display's release", async () => {
    const { venue } = await burgersOnTwoBills();
    const display = await profiledPass(venue, "Display pass", "kds", ALL_PASS);
    const by: PassActor = { deviceId: display.deviceId, personId: null };
    const [card] = await toFire(by);
    const ask = askOf(card!);
    expect(await release(venue, by, ask, attendance())).toEqual({
      releasedTicketItemIds: card!.releaseTicketItemIds,
    });
  });
});

/** Every printer's decoded jobs, in the order they were queued. */
async function printed(venue: Venue): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const [name, id] of Object.entries(venue.printers)) out[name] = await printedAt(id);
  return out;
}

async function printedAt(printerId: string): Promise<string[]> {
  return (
    await withTransaction(db, (tx) =>
      tx
        .select({ payload: printJobs.payload })
        .from(printJobs)
        .where(eq(printJobs.printerId, printerId))
        .orderBy(sql`rowid`),
    )
  ).map((job) => decodeTicket(job.payload));
}

/** What each printer gained between two {@link printed} reads. */
const gained = (before: Record<string, string[]>, after: Record<string, string[]>) =>
  Object.fromEntries(
    Object.entries(after).map(([name, jobs]) => [name, jobs.slice(before[name]!.length)]),
  );

const nothing = { grill: [], fryer: [], kitchen: [], bar: [], pass: [] };

async function closedStationAlerts(orderId: string) {
  return (
    await withTransaction(db, (tx) =>
      tx
        .select()
        .from(incidents)
        .where(
          inArray(incidents.code, [
            "route.released_at_closed_station",
            "route.waiting_at_closed_station",
          ]),
        ),
    )
  ).filter((alert) => alert.params.workingOrderId === orderId);
}

async function partyRevisionOf(tx: Transaction, partyId: string): Promise<number> {
  const [row] = await tx
    .select({ revision: parties.revision })
    .from(parties)
    .where(eq(parties.id, partyId));
  return row!.revision;
}

/** Grill waits; one Fire now group of one burger. */
async function requestedBurger(venue: Venue) {
  return withTransaction(db, async (tx) => {
    await setStationsWaitForPass(tx, true, [venue.stations.grill]);
    const group = (
      await placeGroups(tx, venue.cfg, venue.party.partyId, {
        operatorId: OPERATOR,
        groups: [{ lines: [dish(venue, "burger")], release: "fire" }],
      })
    ).groups[0]!;
    return {
      groupId: group.id,
      line: group.lineIds[0]!,
      item: await ticketItemOf(tx, group.lineIds[0]!),
    };
  });
}

const cardOf = async (by: PassActor, groupId: string) =>
  (await toFire(by)).find(
    (card) => card.target.kind === "group" && card.target.groupId === groupId,
  )!;

const mover = (venue: Venue) => ({ deviceId: venue.cfg.origin.deviceId, personId: OPERATOR });

const ORIGINAL: Extract<KitchenAllergyBlock, { who: string }> = {
  who: "Window guest",
  allergens: { milk: {} },
  note: "Separate pan",
  clashes: {},
  labels: {
    en: { avoids: ["Milk"], clashes: [] },
    es: { avoids: [ALLERGEN_NAMES.milk.es], clashes: [] },
  },
};
const CURRENT: Extract<KitchenAllergyBlock, { who: string }> = {
  ...ORIGINAL,
  who: "Corrected guest",
  note: "New tools",
};

describe("A773 pass release: paper", () => {
  it("prints once at each of a waiting station's printers, and only at the release", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const venue = await setupSplitExtrasVenue();
    const start = await printed(venue);
    const placed = await requestedBurger(venue);
    expect(gained(start, await printed(venue))).toEqual(nothing);
    const every = await passOn(venue, "Every pass", null);
    const card = await cardOf(every, placed.groupId);

    const before = await printed(venue);
    vi.setSystemTime(new Date(LATER));
    await release(venue, every, askOf(card));
    const added = gained(before, await printed(venue));
    expect({ ...added, grill: [], pass: [] }).toEqual(nothing);
    for (const name of ["grill", "pass"] as const)
      expect(added[name]).toEqual([
        `${`Split extras · Order 1 · Grill`.padEnd(37)}${LATER_CLOCK}\nGROUP 1\nBURG × 1\n`,
      ]);
  });

  it("marks the release FIRE where the group's HOLD paper printed", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const venue = await setupSplitExtrasVenue();
    const groupId = await withTransaction(db, async (tx) => {
      await setStationPrinting(tx, { printHeldWork: true }, [venue.stations.grill]);
      const placed = await placeGroups(tx, venue.cfg, venue.party.partyId, {
        operatorId: OPERATOR,
        groups: [{ lines: [dish(venue, "burger")], release: "hold" }],
      });
      await setStationsWaitForPass(tx, true, [venue.stations.grill]);
      const id = placed.groups[0]!.id;
      await fireGroup(tx, venue.cfg, venue.party.partyId, id, {
        operatorId: OPERATOR,
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevisionOf(tx, venue.party.partyId),
      });
      return id;
    });
    expect((await printedAt(venue.printers.grill)).join("\n")).toContain("*** HOLD ***");
    const every = await passOn(venue, "Every pass", null);
    const card = await cardOf(every, groupId);
    const before = await printed(venue);
    await release(venue, every, askOf(card));
    const added = gained(before, await printed(venue));
    const fired = `*** ${kitchenTicketWords("en").fire} ***\n${`Split extras · Order 1 · Grill`.padEnd(37)}${AT_CLOCK}\nGROUP 1\nBURG × 1\n`;
    expect(added).toEqual({ ...nothing, grill: [fired], pass: [fired] });
  });

  it("prints what is left to serve, the chips in proportion", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const venue = await setupSplitExtrasVenue();
    const lineId = await withTransaction(db, async (tx) => {
      await setStationsWaitForPass(tx, true, [venue.stations.grill, venue.stations.fryer]);
      await addGroupedTabRound(tx, venue.cfg, venue.party.tabId, [
        { ...dish(venue, "burger", true), quantity: "2" },
      ]);
      const [burger] = await tx
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.productId, venue.products.burger));
      await markServed(
        tx,
        venue.cfg,
        venue.party.partyId,
        [{ lineId: burger!.id, quantity: "1" }],
        {
          operatorId: OPERATOR,
          submissionId: randomUUID(),
          expectedPartyRevision: await partyRevisionOf(tx, venue.party.partyId),
        },
      );
      return burger!.id;
    });
    const every = await passOn(venue, "Every pass", null);
    const [card] = await toFire(every);
    expect(card!.items.find((item) => item.lineId === lineId)!.qty).toBe("1.000");
    const before = await printed(venue);
    await release(venue, every, askOf(card!));
    const added = gained(before, await printed(venue));
    const burger = "BURG × 1\n  > with CHIPS from Fryer\n";
    const chips =
      "CHIPS × 1\n  > for BURG at Grill\n  Contains: Cereals containing gluten\n            (Wheat)\n";
    expect(added).toEqual({
      ...nothing,
      grill: [`${`Split extras · Order 1 · Grill`.padEnd(37)}${AT_CLOCK}\n${burger}`],
      fryer: [`${`Split extras · Order 1 · Fryer`.padEnd(37)}${AT_CLOCK}\n${chips}`],
      pass: [`${`Split extras · Order 1`.padEnd(37)}${AT_CLOCK}\nFryer\n${chips}Grill\n${burger}`],
    });
  });
  async function allergyOrder(held: boolean) {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const v = await setupPartyVenue(db);
    const [station] = await v.db
      .select()
      .from(kitchenStations)
      .where(eq(kitchenStations.isDefault, true));
    const stationId = station!.id;
    const printerId = await inTx(v, async (tx) => {
      const p = await createPrinter(tx, {
        name: "Lifecycle paper",
        transport: "cloud_poll",
        pollId: randomUUID(),
      });
      await attachPrinterToStation(tx, {
        stationId,
        printerId: p.id,
      });
      if (held) await setStationPrinting(tx, { printHeldWork: true }, [stationId]);
      await setStationsWaitForPass(tx, true, [stationId]);
      return p.id;
    });
    const p = await seat(v, await v.table("Allergy"));
    const submit = (
      guests: { who: string; allergens: typeof ORIGINAL.allergens; note: string }[],
    ) =>
      inTx(v, async (tx) =>
        submitGroups(tx, v.cfg, p.partyId, {
          submissionId: randomUUID(),
          expectedPartyRevision: await partyRevisionOf(tx, p.partyId),
          operatorId: OPERATOR,
          expectedEdit: await readBillEditState(tx, p.tabId),
          groups: [
            {
              release: held ? "hold" : "fire",
              lines: [{ menuItemId: v.item("Burger"), quantity: "1" }],
            },
          ],
          allergy: {
            party: { answer: "allergies", guests },
            ticks: [{ line: { kind: "submitted", groupIndex: 0, lineIndex: 0 }, guestIndex: 0 }],
          },
        }),
      );
    const first = (
      await submit([{ who: ORIGINAL.who, allergens: ORIGINAL.allergens, note: "Separate pan" }])
    ).groups[0]!.id;
    const notices = () => inTx(v, (tx) => VENUE_SERVICE.listStationNotices(tx, stationId));
    const jobs = async () => (await printedAt(printerId)).length;

    const before = await jobs();
    const change = (who: string, note: string) =>
      inTx(v, async (tx) => {
        const view = await readPartyAllergyView(tx, p.partyId);
        const changes = await applyPartyAllergyPatch(
          tx,
          p.partyId,
          {
            party: {
              answer: "allergies",
              guests: [{ ...view.snapshot.guests[0]!, who, note }],
            },
            ticks: [],
          },
          OPERATOR,
          allergyTargets(view),
        );
        await enqueueKitchenAllergyChanges(tx, v.cfg, changes);
      });
    return { v, p, first, change, jobs, notices, station, stationId, submit, printerId, before };
  }

  it("skips a dish's allergy change with its unseen ticket and cancellation", async () => {
    const { v, p, first, change, stationId } = await allergyOrder(false);
    const { id } = await receiptPrinter({ db });
    const agent = await addPrintAgent({ db });
    await inTx(v, (tx) => attachPrinterToStation(tx, { stationId, printerId: id }));
    const by = await passOn(v, "Every pass", null);
    await release(v, by, askOf(await cardOf(by, first)));
    await change(CURRENT.who, "New tools");
    expect((await printedAt(id)).at(-1)).toContain("New tools");
    await inTx(v, (tx) => cancelLine(tx, v.cfg, p.tabId, 1));
    expect((await claimJobs({ db }, agent, id)).map((j) => decodeTicket(j.payload))).toEqual([]);
  });

  it("sends an allergy edit to the HOLD printer while waiting for the pass and repeats it at Fire", async () => {
    const { v, p, first, change, notices, printerId } = await allergyOrder(true);
    await inTx(v, async (tx) =>
      fireGroup(tx, v.cfg, p.partyId, first, {
        operatorId: OPERATOR,
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevisionOf(tx, p.partyId),
      }),
    );
    const by = await passOn(v, "Every pass", null);
    const fire = askOf(await cardOf(by, first));
    await change(CURRENT.who, "New tools");
    expect((await printedAt(printerId)).at(-1)).toContain("New tools");
    expect((await notices()).map((n) => n.kind)).toEqual(["allergy_changed"]);
    vi.setSystemTime(new Date(LATER));
    await release(v, by, fire);
    expect(
      (await printedAt(printerId)).filter((ticket) => ticket.includes("New tools")),
    ).toHaveLength(2);
    await release(v, by, { ...fire, submissionId: randomUUID(), undoOf: fire.submissionId });
    await inTx(v, (tx) => reprintOrderTickets(tx, v.cfg, p.tabId));
    expect((await printedAt(printerId)).at(-1)).toContain(AT_CLOCK);
  });

  it("prints the frozen allergy block, then the correction, where the answer changed while the dish waited", async () => {
    const { v, first, change, jobs, notices, station, stationId, submit, printerId, before } =
      await allergyOrder(false);
    await change(CURRENT.who, "New tools");
    expect(await jobs()).toBe(before);
    expect(await notices()).toEqual([]);

    const every = await passOn(v, "Every pass", null);
    const fire = askOf(await cardOf(every, first));
    await release(v, every, fire);
    const added = (await printedAt(printerId)).slice(before);
    const words = KITCHEN_ALLERGY_WORDS.es;
    const guest = (who: string) => words.guestHeading.replace("{who}", who);
    const head = `${`Allergy · ${kitchenTicketWords("es").order} 1 · ${station!.name}`.padEnd(37)}${AT_CLOCK}\n`;
    const milk = ALLERGEN_NAMES.milk.es.toUpperCase();
    expect(added).toEqual([
      `${words.ticketHeading}\n${head}${kitchenTicketWords("es").group} 1\nBURG × 1\n` +
        `  ${guest(ORIGINAL.who)}\n  ${words.allergies} ${milk}\n  Separate pan\n`,
      `*** ${words.changed} ***\n${head}BURG × 1\n` +
        `  ${guest(CURRENT.who)}\n  ${words.allergies} ${milk}\n  New tools\n`,
    ]);
    expect((await notices()).map((notice) => notice.kind)).toEqual(["allergy_changed"]);

    await inTx(v, (tx) =>
      tx
        .update(printJobs)
        .set({ status: "done", deliveredAt: AT })
        .where(eq(printJobs.printerId, printerId)),
    );
    const undo = (request: typeof fire) =>
      release(v, every, { ...request, submissionId: randomUUID(), undoOf: request.submissionId });
    const correction = kitchenTicketWords("es");
    const hold = `*** ${correction.fireCancelled} · ${correction.hold} ***\n${head}${correction.group} 1\nBURG × 1\n`;
    const pending = await notices();
    const beforeUndo = await jobs();
    await undo(fire);
    expect((await printedAt(printerId)).slice(beforeUndo)).toEqual([
      hold + `  ${guest(CURRENT.who)}\n  ${words.allergies} ${milk}\n  New tools\n`,
    ]);
    expect(await notices()).toEqual(pending);
    await inTx(v, (tx) =>
      VENUE_SERVICE.acknowledgeKitchenNotice(tx, pending[0]!.id, { stationId }),
    );
    await change(ORIGINAL.who, "Separate pan");
    expect((await printedAt(printerId)).at(-1)).toContain("Separate pan");
    expect((await notices()).map((n) => n.kind)).toEqual(["allergy_changed"]);
    await change(CURRENT.who, "New tools");
    for (const notice of await notices())
      await inTx(v, (tx) => VENUE_SERVICE.acknowledgeKitchenNotice(tx, notice.id, { stationId }));
    const again = askOf(await cardOf(every, first));
    await release(v, every, again);
    expect((await printedAt(printerId)).at(-1)).toEqual(added[1]);
    expect((await notices()).map((n) => n.kind)).toEqual(["allergy_changed"]);

    const second = (
      await submit([{ who: CURRENT.who, allergens: CURRENT.allergens, note: "New tools" }])
    ).groups[0]!.id;
    const beforeSecond = await jobs();
    const noticesBefore = await notices();
    await release(v, every, askOf(await cardOf(every, second)));
    const secondAdded = (await printedAt(printerId)).slice(beforeSecond);
    expect(secondAdded).toHaveLength(1);
    expect(secondAdded[0]).toContain(guest(CURRENT.who));
    expect(await notices()).toEqual(noticesBefore);

    const beforeRemovalUndo = await jobs();
    expect((await rows(fire.ticketItemIds))[0]!.allergyCurrent).toBeNull();
    await undo(again);
    expect((await printedAt(printerId)).slice(beforeRemovalUndo)).toEqual([hold]);
    expect(await notices()).toEqual(noticesBefore);
  });

  it("refuses a dish at a station closed since the card was read, and offers it once moved", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const venue = await setupSplitExtrasVenue();
    const placed = await requestedBurger(venue);
    const every = await passOn(venue, "Every pass", null);
    const stale = await cardOf(every, placed.groupId);
    await withTransaction(db, async (tx) =>
      setStationToday(
        tx,
        venue.stations.grill,
        { to: null },
        new Date(AT),
        await seedActivityActor(tx),
      ),
    );
    await refusedWhole(release(venue, every, askOf(stale)), "ticket.pass_context_changed", [
      placed.item,
    ]);
    const refreshed = await cardOf(every, placed.groupId);
    expect(refreshed.releaseTicketItemIds).toEqual([]);
    expect(refreshed.releaseContext).toBeNull();
    expect(refreshed.items.find((item) => item.id === placed.item)!.stationClosed).toBe(true);

    await withTransaction(db, async (tx) => {
      await setStationsWaitForPass(tx, true, [venue.stations.fryer]);
      await moveDishesToStation(
        tx,
        venue.cfg,
        venue.party.tabId,
        { submissionId: randomUUID(), lineIds: [placed.line], stationId: venue.stations.fryer },
        mover(venue),
      );
    });
    expect((await rows([placed.item]))[0]).toMatchObject({
      stationId: venue.stations.fryer,
      requestedAt: AT,
      firedAt: null,
    });
    const moved = await cardOf(every, placed.groupId);
    expect(moved.releaseTicketItemIds).toEqual([placed.item]);
    const before = await printed(venue);
    await release(venue, every, askOf(moved));
    const added = gained(before, await printed(venue));
    const atFryer = `${`Split extras · Order 1 · Fryer`.padEnd(37)}${AT_CLOCK}\nGROUP 1\nBURG × 1\n`;
    expect(added).toEqual({ ...nothing, fryer: [atFryer], pass: [atFryer] });
    expect(await closedStationAlerts(venue.party.tabId)).toEqual([]);
  });

  it("prints at a closed station a dish was left at", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const venue = await setupSplitExtrasVenue();
    const placed = await requestedBurger(venue);
    await withTransaction(db, (tx) =>
      withStationDishes(
        tx,
        venue.cfg,
        venue.stations.grill,
        undefined,
        "leave",
        async (at) =>
          setStationToday(tx, venue.stations.grill, { to: null }, at, await seedActivityActor(tx)),
        { deviceId: venue.cfg.origin.deviceId, personId: null },
      ),
    );
    const every = await passOn(venue, "Every pass", null);
    const card = await cardOf(every, placed.groupId);
    expect(card.releaseTicketItemIds).toEqual([placed.item]);
    const before = await printed(venue);
    await release(venue, every, askOf(card));
    const added = gained(before, await printed(venue));
    const atGrill = `${`Split extras · Order 1 · Grill`.padEnd(37)}${AT_CLOCK}\nGROUP 1\nBURG × 1\n`;
    expect(added).toEqual({ ...nothing, grill: [atGrill], pass: [atGrill] });
    expect(await closedStationAlerts(venue.party.tabId)).toEqual([]);
  });

  it("prints at a closed station a settled bill's dish was moved to by hand", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const venue = await setupSplitExtrasVenue();
    const placed = await requestedBurger(venue);
    await withTransaction(db, async (tx) => {
      await tx
        .update(workingOrders)
        .set({ status: "settled", settledAt: AT })
        .where(eq(workingOrders.id, venue.party.tabId));
      await setStationToday(
        tx,
        venue.stations.bar,
        { to: null },
        new Date(AT),
        await seedActivityActor(tx),
      );
      await setStationsWaitForPass(tx, true, [venue.stations.bar]);
      await moveDishesToStation(
        tx,
        venue.cfg,
        venue.party.tabId,
        { submissionId: randomUUID(), lineIds: [placed.line], stationId: venue.stations.bar },
        mover(venue),
      );
    });
    const [line] = await withTransaction(db, (tx) =>
      tx.select().from(workingOrderLines).where(eq(workingOrderLines.id, placed.line)),
    );
    expect(line!.makeAtStationId).not.toBe(venue.stations.bar);
    const every = await passOn(venue, "Every pass", null);
    const card = await cardOf(every, placed.groupId);
    expect(card.releaseTicketItemIds).toEqual([placed.item]);
    const before = await printed(venue);
    await release(venue, every, askOf(card));
    const added = gained(before, await printed(venue));
    expect(added).toEqual({
      ...nothing,
      bar: [`${`Split extras · Order 1 · Bar`.padEnd(37)}${AT_CLOCK}\nGROUP 1\nBURG × 1\n`],
    });
    expect(await closedStationAlerts(venue.party.tabId)).toEqual([]);
  });

  it("fires a split-off extra at its closed station, which no move can free", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const venue = await setupSplitExtrasVenue();
    const placed = await withTransaction(db, async (tx) => {
      const group = (
        await placeGroups(tx, venue.cfg, venue.party.partyId, {
          operatorId: OPERATOR,
          groups: [{ lines: [dish(venue, "burger", true)], release: "hold" }],
        })
      ).groups[0]!;
      const [chips] = await tx
        .select({ id: ticketItems.id, lineId: ticketItems.workingOrderLineId })
        .from(ticketItems)
        .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
        .where(eq(workingOrderLines.productId, venue.products.chips));
      await setStationsWaitForPass(tx, true, [venue.stations.fryer]);
      await setStationToday(
        tx,
        venue.stations.fryer,
        { to: null },
        new Date(AT),
        await seedActivityActor(tx),
      );
      await fireGroup(tx, venue.cfg, venue.party.partyId, group.id, {
        operatorId: OPERATOR,
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevisionOf(tx, venue.party.partyId),
      });
      return { groupId: group.id, chips: chips!.id, chipsLine: chips!.lineId };
    });
    const fireAlerts = await closedStationAlerts(venue.party.tabId);
    expect(fireAlerts).toEqual([
      expect.objectContaining({
        code: "route.waiting_at_closed_station",
        params: expect.objectContaining({ station: "Fryer", dishes: "Chips" }),
      }),
    ]);
    const every = await passOn(venue, "Every pass", null);
    const card = await cardOf(every, placed.groupId);
    expect(card.releaseTicketItemIds).toEqual([placed.chips]);
    expect(card.releaseContext).toMatch(/^[0-9a-f]{64}$/);
    await expect(
      withTransaction(db, (tx) =>
        moveDishesToStation(
          tx,
          venue.cfg,
          venue.party.tabId,
          {
            submissionId: randomUUID(),
            lineIds: [placed.chipsLine],
            stationId: venue.stations.kitchen,
          },
          mover(venue),
        ),
      ),
    ).rejects.toMatchObject({ code: "ticket.extra_not_movable" });

    const before = await printed(venue);
    vi.setSystemTime(new Date(LATER));
    await release(venue, every, askOf(card));
    const added = gained(before, await printed(venue));
    const chips = `${`Split extras · Order 1 · Fryer`.padEnd(37)}${LATER_CLOCK}\nGROUP 1\nCHIPS × 1\n  > for BURG at Grill\n  Contains: Cereals containing gluten\n            (Wheat)\n`;
    expect(added).toEqual({ ...nothing, fryer: [chips], pass: [chips] });
    expect((await rows([placed.chips]))[0]).toMatchObject({
      stationId: venue.stations.fryer,
      firedAt: LATER,
    });
    expect(await closedStationAlerts(venue.party.tabId)).toEqual(fireAlerts);
  });

  it.each([true, false])(
    "raises the closed-station alert at the waiter's fire, and never again (Grill waits: %s)",
    async (waits) => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
      const venue = await setupSplitExtrasVenue();
      const placed = await withTransaction(db, async (tx) => {
        await tx
          .update(kitchenStations)
          .set({ isDefault: false })
          .where(eq(kitchenStations.id, venue.stations.kitchen));
        const group = (
          await placeGroups(tx, venue.cfg, venue.party.partyId, {
            operatorId: OPERATOR,
            groups: [{ lines: [dish(venue, "burger")], release: "hold" }],
          })
        ).groups[0]!;
        if (waits) await setStationsWaitForPass(tx, true, [venue.stations.grill]);
        await setStationToday(
          tx,
          venue.stations.grill,
          { to: null },
          new Date(AT),
          await seedActivityActor(tx),
        );
        await fireGroup(tx, venue.cfg, venue.party.partyId, group.id, {
          operatorId: OPERATOR,
          submissionId: randomUUID(),
          expectedPartyRevision: await partyRevisionOf(tx, venue.party.partyId),
        });
        return { groupId: group.id, item: await ticketItemOf(tx, group.lineIds[0]!) };
      });
      expect((await rows([placed.item]))[0]).toMatchObject({
        stationId: venue.stations.grill,
        requestedAt: AT,
        firedAt: waits ? null : AT,
      });
      const alerts = await closedStationAlerts(venue.party.tabId);
      expect(alerts).toEqual([
        expect.objectContaining({
          code: waits ? "route.waiting_at_closed_station" : "route.released_at_closed_station",
        }),
      ]);
      if (!waits) return;
      const every = await passOn(venue, "Every pass", null);
      const card = await cardOf(every, placed.groupId);
      expect(card.releaseTicketItemIds).toEqual([]);
      await expect(
        release(venue, every, {
          ...askOf(card),
          ticketItemIds: [placed.item],
          expectedContext: "0".repeat(64),
        }),
      ).rejects.toMatchObject({ code: "ticket.pass_context_changed" });
      expect(await closedStationAlerts(venue.party.tabId)).toEqual(alerts);
    },
  );

  it.each([
    [true, "route.waiting_at_closed_station"],
    [false, "route.released_at_closed_station"],
  ] as const)(
    "names the extras a closed Fryer keeps under one alert code (Fryer waits: %s)",
    async (waits, code) => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
      const venue = await setupSplitExtrasVenue();
      await withTransaction(db, async (tx) => {
        const group = (
          await placeGroups(tx, venue.cfg, venue.party.partyId, {
            operatorId: OPERATOR,
            groups: [{ lines: [dish(venue, "burger", true)], release: "hold" }],
          })
        ).groups[0]!;
        if (waits) await setStationsWaitForPass(tx, true, [venue.stations.fryer]);
        await setStationToday(
          tx,
          venue.stations.fryer,
          { to: null },
          new Date(AT),
          await seedActivityActor(tx),
        );
        await fireGroup(tx, venue.cfg, venue.party.partyId, group.id, {
          operatorId: OPERATOR,
          submissionId: randomUUID(),
          expectedPartyRevision: await partyRevisionOf(tx, venue.party.partyId),
        });
      });
      const [order] = await withTransaction(db, (tx) =>
        tx
          .select({ orderNumber: workingOrders.orderNumber, label: workingOrders.label })
          .from(workingOrders)
          .where(eq(workingOrders.id, venue.party.tabId)),
      );
      const alerts = await closedStationAlerts(venue.party.tabId);
      expect(alerts.map((alert) => ({ code: alert.code, params: alert.params }))).toEqual([
        {
          code,
          params: {
            station: "Fryer",
            dishes: "Chips",
            workingOrderId: venue.party.tabId,
            orderNumber: order!.orderNumber,
            ...(waits ? {} : { orderLabel: order!.label }),
          },
        },
      ]);
    },
  );

  it("raises one alert of each code when a waiting and a non-waiting closed station keep dishes", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const venue = await setupSplitExtrasVenue();
    await withTransaction(db, async (tx) => {
      await tx
        .update(kitchenStations)
        .set({ isDefault: false })
        .where(eq(kitchenStations.id, venue.stations.kitchen));
      const group = (
        await placeGroups(tx, venue.cfg, venue.party.partyId, {
          operatorId: OPERATOR,
          groups: [{ lines: [dish(venue, "burger", true)], release: "hold" }],
        })
      ).groups[0]!;
      await setStationsWaitForPass(tx, true, [venue.stations.grill]);
      await setStationToday(
        tx,
        venue.stations.grill,
        { to: null },
        new Date(AT),
        await seedActivityActor(tx),
      );
      await setStationToday(
        tx,
        venue.stations.fryer,
        { to: null },
        new Date(AT),
        await seedActivityActor(tx),
      );
      const waitingReads = vi.spyOn(kitchenRelease, "passWaitingStations");
      try {
        await fireGroup(tx, venue.cfg, venue.party.partyId, group.id, {
          operatorId: OPERATOR,
          submissionId: randomUUID(),
          expectedPartyRevision: await partyRevisionOf(tx, venue.party.partyId),
        });
        const closed = [venue.stations.grill, venue.stations.fryer];
        const closedReads = waitingReads.mock.calls.filter(([, stationIds]) =>
          [...stationIds].some((id) => closed.includes(id)),
        );
        expect(closedReads).toHaveLength(1);
      } finally {
        waitingReads.mockRestore();
      }
    });
    const alerts = await closedStationAlerts(venue.party.tabId);
    expect(
      alerts
        .map((alert) => ({
          code: alert.code,
          station: alert.params.station,
          dishes: alert.params.dishes,
        }))
        .sort((a, b) => a.code.localeCompare(b.code)),
    ).toEqual([
      { code: "route.released_at_closed_station", station: "Fryer", dishes: "Chips" },
      { code: "route.waiting_at_closed_station", station: "Grill", dishes: "Burger" },
    ]);
  });

  it("prints a moved dish under its current bill's number", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const venue = await setupSplitExtrasVenue();
    const placed = await requestedBurger(venue);
    const billId = await withTransaction(
      db,
      async (tx) =>
        (
          await moveDishes(tx, venue.cfg, venue.party.tabId, null, [placed.line], {
            partyId: venue.party.partyId,
            expectedPartyRevision: await partyRevisionOf(tx, venue.party.partyId),
            operatorId: OPERATOR,
          })
        ).billId,
    );
    const [bill] = await withTransaction(db, (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    const every = await passOn(venue, "Every pass", null);
    const card = await cardOf(every, placed.groupId);
    const header = card.orders.find((order) => order.orderId === billId)!;
    expect(header).not.toHaveProperty("formerNumbers");
    const before = await printed(venue);
    await release(venue, every, askOf(card));
    const added = gained(before, await printed(venue));
    const [tab] = await withTransaction(db, (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, venue.party.tabId)),
    );
    expect(bill!.orderNumber).not.toBe(tab!.orderNumber);
    expect({ ...added, grill: [], pass: [] }).toEqual(nothing);
    for (const name of ["grill", "pass"] as const)
      expect(added[name]).toEqual([
        `${`Split extras · Order ${bill!.orderNumber} · Grill`.padEnd(37)}${AT_CLOCK}\nGROUP 1\nBURG × 1\n`,
      ]);
  });

  it("prints one ticket per bill at each output, each under its own bill's number", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const venue = await setupSplitExtrasVenue();
    const placed = await withTransaction(db, async (tx) => {
      await setStationsWaitForPass(tx, true, [venue.stations.grill]);
      const group = (
        await placeGroups(tx, venue.cfg, venue.party.partyId, {
          operatorId: OPERATOR,
          groups: [
            {
              lines: [dish(venue, "burger"), dish(venue, "burger"), dish(venue, "burger")],
              release: "fire",
            },
          ],
        })
      ).groups[0]!;
      return { groupId: group.id, moved: group.lineIds[2]! };
    });
    vi.setSystemTime(new Date("2026-03-14T12:01:00.000Z"));
    const billId = await withTransaction(
      db,
      async (tx) =>
        (
          await moveDishes(tx, venue.cfg, venue.party.tabId, null, [placed.moved], {
            partyId: venue.party.partyId,
            expectedPartyRevision: await partyRevisionOf(tx, venue.party.partyId),
            operatorId: OPERATOR,
          })
        ).billId,
    );
    const numberOf = async (orderId: string) =>
      (
        await withTransaction(db, (tx) =>
          tx
            .select({ orderNumber: workingOrders.orderNumber })
            .from(workingOrders)
            .where(eq(workingOrders.id, orderId)),
        )
      )[0]!.orderNumber;
    const [tabNumber, billNumber] = [await numberOf(venue.party.tabId), await numberOf(billId)];
    expect(tabNumber).not.toBe(billNumber);
    const every = await passOn(venue, "Every pass", null);
    const card = await cardOf(every, placed.groupId);
    expect(card.releaseTicketItemIds).toHaveLength(3);

    const before = await printed(venue);
    vi.setSystemTime(new Date(LATER));
    await release(venue, every, askOf(card));
    const added = gained(before, await printed(venue));
    const ticket = (orderNumber: unknown, quantity: string) =>
      `${`Split extras · Order ${orderNumber} · Grill`.padEnd(37)}${LATER_CLOCK}\nGROUP 1\nBURG × ${quantity}\n`;
    expect(added).toEqual({
      ...nothing,
      grill: [ticket(tabNumber, "2"), ticket(billNumber, "1")],
      pass: [ticket(tabNumber, "2"), ticket(billNumber, "1")],
    });
  });
});

const refusedWith = (code: string) => ({
  status: "rejected",
  reason: expect.objectContaining({ code }),
});
const fulfilled = { status: "fulfilled" };

/** A kitchen display whose pass shows `stationIds`, and its profile. */
async function passWithProfile(venue: AnyVenue, name: string, stationIds: string[]) {
  const [profile] = await withTransaction(db, (tx) =>
    seedDeviceProfiles(tx, { name: `${name} profile`, formFactor: "kds", capabilities: ALL_PASS }),
  );
  const joined = await enrolDeviceForTest(db, venue.cfg, {
    name,
    profileId: profile!.id,
    kitchenScreen: { kind: "pass", stationIds, zoneIds: null },
  });
  return {
    profileId: profile!.id,
    by: { deviceId: joined.deviceId, personId: null } satisfies PassActor,
  };
}

const GRILL_FIRE = `${`Split extras · Order 1 · Grill`.padEnd(37)}${AT_CLOCK}\nGROUP 1\nBURG × 1\n`;

const releasedRow = <T extends object>(row: T) => ({ ...row, firedAt: AT, queuedAt: AT });

describe("A773 pass release: races", () => {
  for (const order of ["first", "second"] as const)
    it(`lets one of two Fires of the same card win, the ${order} submitted committing first`, async () => {
      const f = await hotAndCold();
      const [card] = await toFire(f.hot);
      const asks = [askOf(card!), askOf(card!)];
      const [winner, loser] = order === "first" ? asks : [asks[1]!, asks[0]!];
      const before = await rows([f.burger, f.salad]);
      const start = await printed(f.venue);
      const outcome = await parkedRace(
        db,
        (tx) => releasePassItems(tx, f.venue.cfg, f.hot, winner),
        (tx) => releasePassItems(tx, f.venue.cfg, f.hot, loser),
      );
      expect(outcome).toMatchObject([
        { status: "fulfilled", value: { releasedTicketItemIds: [f.burger] } },
        refusedWith("ticket.pass_context_changed"),
      ]);
      expect(await rows([f.burger, f.salad])).toEqual(
        before.map((row) => (row.id === f.burger ? releasedRow(row) : row)),
      );
      expect(gained(start, await printed(f.venue))).toEqual({
        ...nothing,
        grill: [GRILL_FIRE],
        pass: [GRILL_FIRE],
      });
    });

  for (const order of ["hot", "cold"] as const)
    it(`releases a hot and a cold pass's disjoint parts of one card, the ${order} pass committing first`, async () => {
      const f = await hotAndCold();
      const coldPrinter = await withTransaction(db, async (tx) => {
        const printer = await createPrinter(tx, {
          name: "Cold paper",
          transport: "cloud_poll",
          pollId: randomUUID(),
        });
        await attachPrinterToStation(tx, {
          stationId: f.cold,
          printerId: printer.id,
        });
        return printer.id;
      });
      const [hotCard] = await toFire(f.hot);
      const [coldCard] = await toFire(f.coldPass);
      const hot = (tx: Transaction) => releasePassItems(tx, f.venue.cfg, f.hot, askOf(hotCard!));
      const cold = (tx: Transaction) =>
        releasePassItems(tx, f.venue.cfg, f.coldPass, askOf(coldCard!));
      const before = await rows([f.burger, f.salad]);
      const start = await printed(f.venue);
      const outcome =
        order === "hot" ? await parkedRace(db, hot, cold) : await parkedRace(db, cold, hot);
      const [hotOutcome, coldOutcome] = [
        { status: "fulfilled", value: { releasedTicketItemIds: [f.burger] } },
        { status: "fulfilled", value: { releasedTicketItemIds: [f.salad] } },
      ];
      expect(outcome).toEqual(
        order === "hot" ? [hotOutcome, coldOutcome] : [coldOutcome, hotOutcome],
      );
      expect(await rows([f.burger, f.salad])).toEqual(before.map(releasedRow));
      expect(gained(start, await printed(f.venue))).toEqual({
        ...nothing,
        grill: [GRILL_FIRE],
        pass: [GRILL_FIRE],
      });
      expect(await printedAt(coldPrinter)).toEqual([
        `${`Split extras · Order 1 · Cold`.padEnd(37)}${AT_CLOCK}\nGROUP 1\nCHED × 1\n`,
      ]);
    });

  /** A Requested burger at Grill; a kitchen display's pass that shows Grill (and Fryer, both
   *  waiting for the pass), or a signed-in till's pass that shows every station; and its card. */
  async function burgerCard(withFryer = false, onTill = false) {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const venue = await setupSplitExtrasVenue();
    const placed = await requestedBurger(venue);
    const shown = [venue.stations.grill, ...(withFryer ? [venue.stations.fryer] : [])];
    await withTransaction(db, (tx) => setStationsWaitForPass(tx, true, shown));
    const pass = onTill
      ? await signedInTillPass(venue, "Till pass")
      : await passWithProfile(venue, "Hot pass", shown);
    const card = await cardOf(pass.by, placed.groupId);
    expect(card.releaseTicketItemIds).toEqual([placed.item]);
    const fire = (tx: Transaction) => releasePassItems(tx, venue.cfg, pass.by, askOf(card));
    return {
      venue,
      placed,
      pass,
      fire,
      before: await rows([placed.item]),
      start: await printed(venue),
    };
  }

  for (const order of ["move", "release"] as const)
    it(`settles a Fire against a move between two of its stations, the ${order} committing first`, async () => {
      const f = await burgerCard(true);
      const move = (tx: Transaction) =>
        moveDishesToStation(
          tx,
          f.venue.cfg,
          f.venue.party.tabId,
          {
            submissionId: randomUUID(),
            lineIds: [f.placed.line],
            stationId: f.venue.stations.fryer,
          },
          mover(f.venue),
        );
      const outcome =
        order === "move" ? await parkedRace(db, move, f.fire) : await parkedRace(db, f.fire, move);
      expect(outcome).toMatchObject(
        order === "move"
          ? [fulfilled, refusedWith("ticket.pass_context_changed")]
          : [fulfilled, fulfilled],
      );
      const atFryer = { stationId: f.venue.stations.fryer, stationChosenAt: AT };
      expect(await rows([f.placed.item])).toEqual(
        f.before.map((row) =>
          order === "move" ? { ...row, ...atFryer } : { ...releasedRow(row), ...atFryer },
        ),
      );
      const moved = `*** MOVED TO FRYER ***\n${`Split extras · Order 1 · Grill`.padEnd(37)}${AT_CLOCK}\nBURG × 1\n`;
      const fromGrill = `${`Split extras · Order 1 · Fryer`.padEnd(37)}${AT_CLOCK}\nFrom Grill\nGROUP 1\nBURG × 1\n`;
      expect(gained(f.start, await printed(f.venue))).toEqual(
        order === "move"
          ? nothing
          : {
              ...nothing,
              grill: [GRILL_FIRE, moved],
              fryer: [fromGrill],
              pass: [GRILL_FIRE, moved, fromGrill],
            },
      );
    });

  const narrowings = {
    /** The profile's pass no longer offers Grill, which the device's pass screen showed. */
    screen: {
      code: "ticket.pass_context_changed",
      narrow: (tx: Transaction, venue: Venue, profileId: string) =>
        VENUE_SERVICE.setProfileKitchenScreens(tx, profileId, {
          pass: { stationIds: [venue.stations.fryer], zoneIds: null },
        }),
    },
    /** The till profile serves only another department's zone (a display's profile has no
     *  service zones to narrow). */
    zones: {
      code: "service_zone.not_allowed",
      narrow: async (tx: Transaction, _venue: Venue, profileId: string) => {
        const deli = await createDepartment(tx, { name: "Deli" });
        const zone = await createServiceZone(tx, {
          name: "Deli counter",
          departmentId: deli.id,
        });
        await setProfileServiceAccess(tx, profileId, {
          departmentId: deli.id,
          allowedZoneIds: null,
          startingZoneId: zone.id,
        });
      },
    },
  } as const;

  for (const [kind, narrowing] of Object.entries(narrowings))
    for (const order of ["narrowing", "release"] as const)
      it(`settles a Fire against its pass's ${kind} narrowed after the card was read, the ${order} committing first`, async () => {
        const f = await burgerCard(true, kind === "zones");
        const narrow = async (tx: Transaction): Promise<unknown> =>
          narrowing.narrow(tx, f.venue, f.pass.profileId);
        const outcome =
          order === "narrowing"
            ? await parkedRace(db, narrow, f.fire)
            : await parkedRace(db, f.fire, narrow);
        expect(outcome).toMatchObject(
          order === "narrowing" ? [fulfilled, refusedWith(narrowing.code)] : [fulfilled, fulfilled],
        );
        expect(await rows([f.placed.item])).toEqual(
          order === "narrowing" ? f.before : f.before.map(releasedRow),
        );
        expect(gained(f.start, await printed(f.venue))).toEqual(
          order === "narrowing" ? nothing : { ...nothing, grill: [GRILL_FIRE], pass: [GRILL_FIRE] },
        );
        const screen = (
          await withTransaction(db, (tx) =>
            VENUE_SERVICE.readDeviceKitchenScreens(tx, f.pass.by.deviceId),
          )
        ).find((candidate) => candidate.kind === "pass")!;
        expect(screen.available).toBe(true);
        const shows = (stationId: string) =>
          screen.stations.find((slot) => slot.id === stationId)?.available;
        expect([shows(f.venue.stations.grill), shows(f.venue.stations.fryer)]).toEqual([
          kind === "zones" ? true : undefined,
          true,
        ]);
      });

  const burgers = (quantity: string) =>
    `${`Split extras · Order 1 · Grill`.padEnd(37)}${AT_CLOCK}\nBURG × ${quantity}\n`;

  /** Two burgers in one round of the bill, waiting at Grill outside any group, and their card. */
  async function twoBurgersCard() {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const venue = await setupSplitExtrasVenue();
    const placed = await withTransaction(db, async (tx) => {
      await setStationsWaitForPass(tx, true, [venue.stations.grill]);
      await addGroupedTabRound(tx, venue.cfg, venue.party.tabId, [
        { ...dish(venue, "burger"), quantity: "2" },
      ]);
      const [line] = await tx
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.productId, venue.products.burger));
      return { line: line!.id, item: await ticketItemOf(tx, line!.id) };
    });
    const pass = await passWithProfile(venue, "Hot pass", [venue.stations.grill]);
    const card = async () => {
      const cards = await toFire(pass.by);
      expect(cards.map((one) => one.releaseTicketItemIds)).toEqual([[placed.item]]);
      return cards[0]!;
    };
    const first = await card();
    return {
      venue,
      placed,
      pass,
      card,
      fire: (tx: Transaction) => releasePassItems(tx, venue.cfg, pass.by, askOf(first)),
      before: await rows([placed.item]),
      start: await printed(venue),
    };
  }

  const serveCommand = async (tx: Transaction, venue: Venue) => ({
    operatorId: OPERATOR,
    submissionId: randomUUID(),
    expectedPartyRevision: await partyRevisionOf(tx, venue.party.partyId),
  });
  const serveOne =
    (venue: Venue, lineId: string, undo = false) =>
    async (tx: Transaction) =>
      (undo ? unmarkServed : markServed)(
        tx,
        venue.cfg,
        venue.party.partyId,
        [{ lineId, quantity: "1" }],
        await serveCommand(tx, venue),
      );

  for (const order of ["serve", "release"] as const)
    it(`settles a Fire against a partial serve of its dish, the ${order} committing first`, async () => {
      const f = await twoBurgersCard();
      const serve = serveOne(f.venue, f.placed.line);
      const outcome =
        order === "serve"
          ? await parkedRace(db, serve, f.fire)
          : await parkedRace(db, f.fire, serve);
      expect(outcome).toMatchObject(
        order === "serve"
          ? [fulfilled, refusedWith("ticket.pass_context_changed")]
          : [fulfilled, fulfilled],
      );
      if (order === "serve") {
        expect(await rows([f.placed.item])).toEqual(f.before);
        expect(gained(f.start, await printed(f.venue))).toEqual(nothing);
        await release(f.venue, f.pass.by, askOf(await f.card()));
      }
      expect(await rows([f.placed.item])).toEqual(f.before.map(releasedRow));
      const paper = [burgers(order === "serve" ? "1" : "2")];
      expect(gained(f.start, await printed(f.venue))).toEqual({
        ...nothing,
        grill: paper,
        pass: paper,
      });
    });

  it("refuses a Fire whose card an undone serve changed again, and prints the restored quantity", async () => {
    const f = await twoBurgersCard();
    await withTransaction(db, serveOne(f.venue, f.placed.line));
    const served = await f.card();
    const fire = (tx: Transaction) => releasePassItems(tx, f.venue.cfg, f.pass.by, askOf(served));
    expect(await parkedRace(db, serveOne(f.venue, f.placed.line, true), fire)).toMatchObject([
      fulfilled,
      refusedWith("ticket.pass_context_changed"),
    ]);
    expect(await rows([f.placed.item])).toEqual(f.before);
    expect(gained(f.start, await printed(f.venue))).toEqual(nothing);
    const restored = await f.card();
    expect(restored.releaseContext).not.toBe(served.releaseContext);
    await release(f.venue, f.pass.by, askOf(restored));
    expect(await rows([f.placed.item])).toEqual(f.before.map(releasedRow));
    expect(gained(f.start, await printed(f.venue))).toEqual({
      ...nothing,
      grill: [burgers("2")],
      pass: [burgers("2")],
    });
  });

  for (const order of ["cancel", "release"] as const)
    it(`settles a Fire against a cancel of its dish, the ${order} committing first`, async () => {
      const f = await burgerCard();
      const ask = await withTransaction(db, async (tx) => {
        const [bill] = await tx
          .select({ revision: workingOrders.revision })
          .from(workingOrders)
          .where(eq(workingOrders.id, f.venue.party.tabId));
        return {
          admission: testTradingAdmission(),
          quantity: "1",
          outcome: "remove_charge" as const,
          expectedEdit: await readBillEditState(tx, f.venue.party.tabId),
          expectedPartyRevision: await partyRevisionOf(tx, f.venue.party.partyId),
          expectedBillRevision: bill!.revision,
          expectedContext: await readCancellationContext(tx, f.venue.party.partyId, f.placed.line),
          submissionId: randomUUID(),
        };
      });
      const cancel = (tx: Transaction) =>
        cancelItem(tx, f.venue.cfg, f.venue.party.partyId, f.placed.line, ask, OPERATOR);
      const outcome =
        order === "cancel"
          ? await parkedRace(db, cancel, f.fire)
          : await parkedRace(db, f.fire, cancel);
      expect(outcome).toMatchObject(
        order === "cancel"
          ? [fulfilled, refusedWith("ticket.pass_context_changed")]
          : [fulfilled, refusedWith("tab.cancel_context_changed")],
      );
      expect(await rows([f.placed.item])).toEqual(
        order === "cancel" ? [] : f.before.map(releasedRow),
      );
      expect(gained(f.start, await printed(f.venue))).toEqual(
        order === "cancel" ? nothing : { ...nothing, grill: [GRILL_FIRE], pass: [GRILL_FIRE] },
      );
    });

  it("keeps Fire ahead of its HOLD correction at both printers, even on retry", async () => {
    const f = await burgerCard();
    const fire = askOf(await cardOf(f.pass.by, f.placed.groupId));
    await release(f.venue, f.pass.by, fire);
    const undo = { ...fire, submissionId: randomUUID(), undoOf: fire.submissionId };
    const fired = await rows([f.placed.item]);
    await withTransaction(db, (tx) =>
      tx.run(
        sql`create trigger probe_hold before insert on print_jobs begin select raise(abort, 'no slip'); end`,
      ),
    );
    try {
      await expect(release(f.venue, f.pass.by, undo)).rejects.toThrow("no slip");
    } finally {
      await withTransaction(db, (tx) => tx.run(sql`drop trigger probe_hold`));
    }
    expect(await rows([f.placed.item])).toEqual(fired);
    await release(f.venue, f.pass.by, undo);
    await release(f.venue, f.pass.by, undo);
    const paper = [GRILL_FIRE, `*** FIRE CANCELLED · HOLD ***\n${GRILL_FIRE}`];
    expect(gained(f.start, await printed(f.venue))).toEqual({
      ...nothing,
      grill: paper,
      pass: paper,
    });

    const held = await printed(f.venue);
    await withTransaction(db, (tx) =>
      cancelItemForTest(tx, f.venue.cfg, f.venue.party.tabId, 1, undefined, OPERATOR),
    );
    const lifted = [`*** HOLD LIFTED ***\n${GRILL_FIRE}`];
    expect(gained(held, await printed(f.venue))).toEqual({
      ...nothing,
      grill: lifted,
      pass: lifted,
    });
  });

  it("refuses the whole Undo when an original printer is switched off", async () => {
    const f = await burgerCard();
    const fire = askOf(await cardOf(f.pass.by, f.placed.groupId));
    await release(f.venue, f.pass.by, fire);
    await withTransaction(db, (tx) =>
      tx.update(printers).set({ active: false }).where(eq(printers.id, f.venue.printers.pass)),
    );
    await refusedWhole(
      release(f.venue, f.pass.by, {
        ...fire,
        submissionId: randomUUID(),
        undoOf: fire.submissionId,
      }),
      "printer.not_found",
      fire.ticketItemIds,
    );
  });

  it("reprints the HOLD after undoing the first paper for the group", async () => {
    const f = await burgerCard();
    const fire = askOf(await cardOf(f.pass.by, f.placed.groupId));
    vi.setSystemTime(new Date(LATER));
    await release(f.venue, f.pass.by, fire);
    await release(f.venue, f.pass.by, {
      ...fire,
      submissionId: randomUUID(),
      undoOf: fire.submissionId,
    });
    vi.setSystemTime(new Date(Date.parse(LATER) + 60000));
    await withTransaction(db, (tx) => reprintOrderTickets(tx, f.venue.cfg, f.venue.party.tabId));
    expect((await printed(f.venue)).grill!.at(-1)).toContain("HOLD");
    expect((await printed(f.venue)).grill!.at(-1)).toContain(LATER_CLOCK);
    expect((await printed(f.venue)).grill!.at(-1)).toContain("REPRINT");
  });

  it("keeps the dish on HOLD at the remaining table after Undo and a split", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    const v = await setupSplitExtrasVenue();
    const { partyId, zoneId } = v.party;
    const extra = await withTransaction(db, (tx) => createTable(tx, { label: "Extra", zoneId }));
    const placed = await requestedBurger(v);
    vi.setSystemTime(new Date(Date.parse(AT) + 500));
    const joining = await commandFor({ db }, partyId);
    await withTransaction(db, (tx) =>
      joinTables(tx, v.cfg, partyId, extra.id, { ...joining, otherPartyId: null }),
    );
    vi.setSystemTime(new Date(LATER));
    const by = await passOn(v, "Pass", null);
    const fire = askOf(await cardOf(by, placed.groupId));
    await release(v, by, fire);
    await release(v, by, { ...fire, submissionId: randomUUID(), undoOf: fire.submissionId });
    const before = await printed(v);
    const leaving = await commandFor({ db }, partyId);
    await withTransaction(db, (tx) =>
      splitTable(tx, v.cfg, partyId, v.party.tableId, null, leaving),
    );
    const moved = `*** MOVED ***\n${"Order 1 · Grill".padEnd(37)}13:05\nFrom: Split extras, Extra · To: Extra\nHOLD\nGROUP 1\nBURG × 1\n`;
    expect(await printed(v)).toEqual({
      ...before,
      grill: [...before.grill!, moved],
      pass: [...before.pass!, moved],
    });
  });

  it("rolls the whole Fire back when its ticket cannot be queued, and the same Fire then prints once", async () => {
    const f = await burgerCard();
    const ask = askOf(await cardOf(f.pass.by, f.placed.groupId));
    const commands = () =>
      withTransaction(db, (tx) =>
        tx.select().from(serviceCommands).where(eq(serviceCommands.submissionId, ask.submissionId)),
      );
    await withTransaction(db, (tx) =>
      tx.run(
        sql`create trigger probe_fail before insert on print_jobs begin select raise(abort, 'probe'); end`,
      ),
    );
    try {
      await expect(release(f.venue, f.pass.by, ask)).rejects.toThrow("probe");
    } finally {
      await withTransaction(db, (tx) => tx.run(sql`drop trigger probe_fail`));
    }
    expect(await rows([f.placed.item])).toEqual(f.before);
    expect(await commands()).toEqual([]);
    expect(gained(f.start, await printed(f.venue))).toEqual(nothing);
    expect(await release(f.venue, f.pass.by, ask)).toEqual({
      releasedTicketItemIds: [f.placed.item],
    });
    expect(await rows([f.placed.item])).toEqual(f.before.map(releasedRow));
    expect(await commands()).toHaveLength(1);
    expect(gained(f.start, await printed(f.venue))).toEqual({
      ...nothing,
      grill: [GRILL_FIRE],
      pass: [GRILL_FIRE],
    });
  });

  /** A waiter's edit of one line, made from the bill's edit state and revision read before. */
  async function pendingEdit(venue: Venue, lineId: string, patch: OrderLinePatch) {
    const read = await withTransaction(db, async (tx) => {
      const [bill] = await tx
        .select({ revision: workingOrders.revision })
        .from(workingOrders)
        .where(eq(workingOrders.id, venue.party.tabId));
      const [line] = await tx
        .select({ lineNo: workingOrderLines.lineNo })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.id, lineId));
      return {
        revision: bill!.revision,
        lineNo: line!.lineNo,
        expectedEdit: await readBillEditState(tx, venue.party.tabId),
      };
    });
    return (tx: Transaction) =>
      updateOrderLine(tx, venue.cfg, venue.party.tabId, read.lineNo, patch, read.revision, {
        operatorId: OPERATOR,
        expectedEdit: read.expectedEdit,
        admission: testTradingAdmission(),
      });
  }

  /** A burger waiting at Grill, and a water on the same bill outside its group. */
  async function burgerAndWater(add = addTabRound) {
    const f = await burgerCard();
    const water = await withTransaction(db, async (tx) => {
      await add(tx, f.venue.cfg, f.venue.party.tabId, [
        { menuItemId: f.venue.tables.offerFor(f.venue.products.water), quantity: "1" },
      ]);
      const [line] = await tx
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.productId, f.venue.products.water));
      return line!.id;
    });
    const card = await cardOf(f.pass.by, f.placed.groupId);
    const fire = (tx: Transaction) => releasePassItems(tx, f.venue.cfg, f.pass.by, askOf(card));
    return { ...f, water, fire, start: await printed(f.venue) };
  }

  it("lets a waiter's edit read before a Fire commit after it", async () => {
    const f = await burgerAndWater(addGroupedTabRound);
    const edit = await pendingEdit(f.venue, f.water, { portionLineNos: [], quantity: "2" });
    expect(await parkedRace(db, f.fire, edit)).toMatchObject([fulfilled, fulfilled]);
    expect(await rows([f.placed.item])).toEqual(f.before.map(releasedRow));
    const [water] = await withTransaction(db, (tx) =>
      tx
        .select({ quantity: workingOrderLines.quantity })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.id, f.water)),
    );
    expect(water!.quantity).toBe(2000);
    expect(gained(f.start, await printed(f.venue))).toEqual({
      ...nothing,
      grill: [GRILL_FIRE],
      pass: [GRILL_FIRE],
    });
  });

  for (const touched of [false, true])
    it(`settles a waiter's edit committed before a Fire that ${touched ? "touched" : "left"} its dish`, async () => {
      const f = await burgerAndWater();
      const edit = touched
        ? await pendingEdit(f.venue, f.placed.line, { portionLineNos: [], quantity: "2" })
        : await pendingEdit(f.venue, f.water, { portionLineNos: [], quantity: "2" });
      expect(await parkedRace(db, edit, f.fire)).toMatchObject(
        touched ? [fulfilled, refusedWith("ticket.pass_context_changed")] : [fulfilled, fulfilled],
      );
      expect(await rows([f.placed.item])).toEqual(touched ? f.before : f.before.map(releasedRow));
      expect(gained(f.start, await printed(f.venue))).toEqual(
        touched ? nothing : { ...nothing, grill: [GRILL_FIRE], pass: [GRILL_FIRE] },
      );
    });

  it("fires a dish whose note changed after its card was read, printing the note as it now reads", async () => {
    const f = await burgerAndWater();
    const read = await cardOf(f.pass.by, f.placed.groupId);
    expect(read.items.map((item) => item.note)).toEqual([null]);
    const edit = await pendingEdit(f.venue, f.placed.line, { portionLineNos: [], note: "No salt" });
    expect(await parkedRace(db, edit, f.fire)).toMatchObject([fulfilled, fulfilled]);
    expect(await rows([f.placed.item])).toEqual(
      f.before.map((row) => releasedRow({ ...row, note: "No salt" })),
    );
    const noted = `${GRILL_FIRE}  * No salt\n`;
    expect(gained(f.start, await printed(f.venue))).toEqual({
      ...nothing,
      grill: [noted],
      pass: [noted],
    });
    const board = await withTransaction(db, async (tx) => {
      const screen = (await VENUE_SERVICE.readDeviceKitchenScreens(tx, f.pass.by.deviceId)).find(
        (candidate) => candidate.kind === "pass",
      )!;
      return readScopedPassBoard(tx, passScopeOf(screen));
    });
    expect(board.toFire).toEqual([]);
    expect(board.inProgress.map((card) => [card.key, card.items.map((item) => item.note)])).toEqual(
      [[read.key, ["No salt"]]],
    );
  });
});
