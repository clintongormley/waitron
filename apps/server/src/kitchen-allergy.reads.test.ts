import { joinTables } from "./testing/table-action-fixture.js";
import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { kitchenStations, workingOrderLines } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  createExtraList,
  createProduct,
  readContentLanguages,
  updateProduct,
  writeProductModifiers,
} from "@waitron/menu";
import type { KitchenAllergyBlock } from "@waitron/module";
import { readBillEditState } from "./bill-editing.js";
import { submitGroups, type SubmitGroupsInput } from "./order-group-submission.js";
import { listStationQueue, listStationQueues } from "./working-order-station-queue.js";
import { readScopedPassBoard, type PassScope } from "./pass-board.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";
import { boardCards, boardItems, EVERY } from "./testing/pass-board-probe.js";
import { VENUE_SERVICE } from "./modules.js";
import { ALLERGEN_NAMES } from "./i18n/kitchen-allergy.js";
import {
  OPERATOR,
  inTx,
  revisionOf,
  seat,
  split,
  commandFor,
  setupPartyVenue,
  type PartyVenue,
} from "./testing/party-venue.js";
import { createStation } from "./kitchen.js";
import * as serviceState from "./line-service-state.js";
import * as lineNutrition from "./line-nutrition.js";
import { readOrderKitchenNotes } from "./order-kitchen-note.js";
import {
  readHeldAllergies,
  notifyKitchenAllergyDestination,
  resolveKitchenAllergyBlocks,
} from "./kitchen-allergy.js";
import { routeProductTo } from "./testing/zone-offers.js";
import { republishMenus } from "./testing/publish-menu.js";
import { mergeBills } from "./testing/bill-action-fixture.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let v: PartyVenue;
let stationId: string;
const tableWarning = {
  forTable: true,
  guests: [
    {
      who: "Window guest",
      clashes: { milk: {} },
      labels: { en: ["Milk"], es: [ALLERGEN_NAMES.milk.es] },
    },
  ],
};
const original: Extract<KitchenAllergyBlock, { who: string }> = {
  who: "Window guest",
  allergens: { milk: {} },
  note: "Separate pan",
  clashes: { milk: {} },
  labels: {
    en: { avoids: ["Milk"], clashes: ["Milk"] },
    es: { avoids: [ALLERGEN_NAMES.milk.es], clashes: [ALLERGEN_NAMES.milk.es] },
  },
};
const current: Extract<KitchenAllergyBlock, { who: string }> = {
  who: "New guest name",
  allergens: { eggs: {} },
  note: "Different pan",
  clashes: {},
  labels: {
    en: { avoids: ["Eggs"], clashes: [] },
    es: { avoids: [ALLERGEN_NAMES.eggs.es], clashes: [] },
  },
};
beforeEach(async () => {
  v = await setupPartyVenue(suite.db);
  const [station] = await v.db
    .select()
    .from(kitchenStations)
    .where(sql`true`);
  stationId = station!.id;
  await inTx(v, async (tx) => {
    await updateProduct(tx, v.productId("Burger"), { allergens: { milk: {} } });
    await republishMenus(tx);
  });
});

async function sent(
  release: "fire" | "hold" = "fire",
  assigned = true,
  extras?: NonNullable<SubmitGroupsInput["groups"][number]["lines"][number]["extras"]>,
) {
  const tableId = await v.table(`Read ${randomUUID().slice(0, 8)}`);
  const party = await seat(v, tableId);
  const revision = await revisionOf(v, party.partyId);
  await inTx(v, async (tx) =>
    submitGroups(tx, v.cfg, party.partyId, {
      submissionId: randomUUID(),
      expectedPartyRevision: revision,
      operatorId: OPERATOR,
      expectedEdit: await readBillEditState(tx, party.tabId),
      groups: [
        {
          release,
          lines: [
            {
              menuItemId: v.item("Burger"),
              quantity: "1",
              ...(extras === undefined ? {} : { extras }),
            },
            { menuItemId: v.item("Burger"), quantity: "2", note: "Unticked dish" },
          ],
        },
      ],
      allergy: {
        party: {
          answer: "allergies",
          guests: [
            {
              who: original.who,
              allergens: assigned ? original.allergens : { eggs: {} },
              note: original.note,
            },
          ],
        },
        ticks: [0, 1].map((lineIndex) => ({
          line: { kind: "submitted" as const, groupIndex: 0, lineIndex },
          guestIndex: assigned && lineIndex === 0 ? 0 : null,
        })),
      },
    }),
  );
  const tickets = await ticketItemsWithBill(v.db).where(
    eq(workingOrderLines.workingOrderId, party.tabId),
  );
  // The unticked Burger ×2 is two portions, each with its own ticket item.
  expect(tickets).toHaveLength(extras === undefined ? 3 : 4);
  return { ...party, tickets, tableId };
}

const passBoard = (scope: PassScope) => inTx(v, (tx) => readScopedPassBoard(tx, scope));
const monitorBoard = (scope: PassScope) =>
  inTx(v, (tx) => readScopedPassBoard(tx, scope, { release: false }));

/** A Side product offered as an extra on the Burger and routed to its own station. */
const routedExtra = () =>
  inTx(v, async (tx) => {
    const { defaultLanguage } = await readContentLanguages(tx, v.cfg.locale);
    const side = await createProduct(tx, {
      categoryId: null,
      name: "Side staff",
      customerName: { [defaultLanguage]: "Side customer" },
      kitchenName: "SIDE COOK",
      pricingUnit: "each",
      unitPrice: "1.00",
      allergens: { milk: {} },
    });
    const list = await createExtraList(
      tx,
      {
        name: "Sides",
        customerName: null,
        kitchenName: null,
        minPicks: 0,
        maxPicks: 1,
        active: true,
        items: [{ productId: side.id, maxQuantity: 1, preselected: false, price: "1.00" }],
      },
      v.cfg.locale,
    );
    await writeProductModifiers(tx, v.productId("Burger"), [{ kind: "extras", id: list.id }]);
    const station = await createStation(tx, { name: "Side station" });
    await routeProductTo(tx, side.id, station.id);
    await republishMenus(tx);
    return { side, list, station };
  });

it("reads held guest warnings for two tables in one query and keeps them separate", async () => {
  const first = await sent("hold");
  const second = await sent("hold", false);
  const ids = [first.tabId, second.tabId];
  await inTx(v, async (tx) => {
    const notes = await readOrderKitchenNotes(tx, ids);
    const reads = vi.spyOn(tx, "select");
    try {
      const warnings = await readHeldAllergies(tx, ids, notes);
      expect(warnings.get(first.tabId)).toEqual([{ who: original.who, allergens: { milk: {} } }]);
      expect(warnings.get(second.tabId)).toEqual([{ who: original.who, allergens: { eggs: {} } }]);
      expect(reads).toHaveBeenCalledTimes(1);
    } finally {
      reads.mockRestore();
    }
  });
});

describe("A669 reads", () => {
  it("an unpublished product edit does not reach the allergy check", async () => {
    await inTx(v, (tx) => updateProduct(tx, v.productId("Burger"), { allergens: { fish: {} } }));
    const { tickets } = await sent();
    const items = (await inTx(v, (tx) => listStationQueue(tx, stationId))).flatMap(
      (order) => order.items,
    );
    expect(items.map((item) => ({ id: item.id, allergy: item.allergy }))).toEqual(
      tickets.map((ticket, n) => ({ id: ticket.id, allergy: n === 0 ? original : tableWarning })),
    );
  });

  it("clashes nothing for a line no menu version holds, whatever its product declares", async () => {
    const { tickets, tabId } = await sent();
    await v.db
      .update(workingOrderLines)
      .set({ menuVersionId: null })
      .where(eq(workingOrderLines.workingOrderId, tabId));
    const lineIds = tickets.map((ticket) => ticket.workingOrderLineId);
    const { blocks, nutrition } = await inTx(v, async (tx) => ({
      blocks: await resolveKitchenAllergyBlocks(tx, [tickets[0]!.id]),
      nutrition: await lineNutrition.readLineNutrition(tx, lineIds),
    }));
    expect(blocks.get(tickets[0]!.id)).toEqual({
      ...original,
      clashes: {},
      labels: {
        en: { ...original.labels.en, clashes: [] },
        es: { ...original.labels.es, clashes: [] },
      },
    });
    expect([...nutrition]).toEqual([]);
  });

  it("shows a sent dish's newly published declarations on the kitchen screen, never an unpublished edit", async () => {
    await sent();
    await inTx(v, async (tx) => {
      await updateProduct(tx, v.productId("Burger"), {
        allergens: { eggs: {} },
        dietaryDeclarations: ["halal"],
      });
      await republishMenus(tx);
      await updateProduct(tx, v.productId("Burger"), {
        allergens: { fish: {} },
        dietaryDeclarations: ["kosher"],
      });
    });
    const items = (await inTx(v, (tx) => listStationQueue(tx, stationId))).flatMap(
      (order) => order.items,
    );
    expect(items).toHaveLength(3);
    for (const item of items) {
      expect(item.asServed.allergens).toEqual({ eggs: {} });
      expect(item.asServedDiet?.halal).toBe("yes");
      expect(item.asServedDiet?.kosher).toBeUndefined();
    }
  });

  it("keeps a routed extra's frozen copy at its own station and on every pass projection", async () => {
    const extra = await routedExtra();
    const p = await sent("fire", true, [
      { listId: extra.list.id, picks: [{ productId: extra.side.id, quantity: 1 }] },
    ]);
    const sides = p.tickets.filter((ticket) => ticket.stationId === extra.station.id);
    expect(sides).toHaveLength(1);
    const station = await inTx(v, (tx) => listStationQueue(tx, extra.station.id));
    expect(station[0]!.items.map((item) => ({ id: item.id, allergy: item.allergy }))).toEqual([
      { id: sides[0]!.id, allergy: original },
    ]);
    for (const board of [
      await passBoard(EVERY),
      await passBoard({ stationIds: [extra.station.id], zoneIds: null }),
      await monitorBoard({ stationIds: [extra.station.id], zoneIds: null }),
    ]) {
      expect(
        boardItems(board, { inView: true })
          .filter((item) => item.id === sides[0]!.id)
          .map((item) => item.allergy),
      ).toEqual([original]);
    }
  });

  it("returns both original copies after whole-line bill splitting and merging", async () => {
    const p = await sent();
    const lines = await v.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, p.tabId));
    const other = await split(v, p.partyId, p.tabId, [lines[0]!.lineNo]);
    const command = await commandFor(v, p.partyId);
    await inTx(v, (tx) => mergeBills(tx, v.cfg, p.tabId, other, command));
    const items = (await inTx(v, (tx) => listStationQueue(tx, stationId))).flatMap(
      (order) => order.items,
    );
    expect(new Map(items.map((item) => [item.id, item.allergy]))).toEqual(
      new Map(p.tickets.map((ticket, n) => [ticket.id, n === 0 ? original : tableWarning])),
    );
    expect(
      new Map(boardItems(await passBoard(EVERY)).map((item) => [item.id, item.allergy])),
    ).toEqual(new Map(items.map((item) => [item.id, item.allergy])));
  });

  it("returns guest and table copies on single and batched station reads", async () => {
    const p = await sent();
    const empty = await inTx(v, (tx) => createStation(tx, { name: "Empty station" }));
    const single = await inTx(v, (tx) => listStationQueue(tx, stationId));
    const batch = await inTx(v, (tx) => listStationQueues(tx, [stationId, empty.id]));
    expect(batch.get(stationId)).toEqual(single);
    expect(batch.get(empty.id)).toEqual([]);
    expect(
      single
        .flatMap((order) => order.items)
        .map((item) => ({ id: item.id, allergy: Reflect.get(item, "allergy") })),
    ).toEqual(
      p.tickets.map((ticket, n) => ({ id: ticket.id, allergy: n === 0 ? original : tableWarning })),
    );
    expect(await inTx(v, (tx) => listStationQueues(tx, []))).toEqual(new Map());
  });

  it.each(["every", "pass", "monitor"] as const)(
    "returns the same copy on the %s board after corrections and live edits",
    async (mode) => {
      const p = await sent();
      await inTx(v, async (tx) => {
        await VENUE_SERVICE.setTicketAllergyCurrent(tx, p.tickets[0]!.id, current);
        await VENUE_SERVICE.writePartyAllergy(
          tx,
          p.partyId,
          { answer: "none", guests: [] },
          OPERATOR,
        );
        await updateProduct(tx, v.productId("Burger"), { allergens: { eggs: {} } });
        await republishMenus(tx);
      });
      const oldName = ALLERGEN_NAMES.milk.en;
      ALLERGEN_NAMES.milk.en = "Future dictionary label";
      try {
        const scope = { stationIds: [stationId], zoneIds: null };
        const board =
          mode === "every"
            ? await passBoard(EVERY)
            : mode === "pass"
              ? await passBoard(scope)
              : await monitorBoard(scope);
        const items = boardItems(board, { inView: true });
        expect(
          items.map((item) => ({ id: item.id, allergy: Reflect.get(item, "allergy") })),
        ).toEqual(
          p.tickets.map((ticket, n) => ({
            id: ticket.id,
            allergy: n === 0 ? original : tableWarning,
          })),
        );
        const station = await inTx(v, (tx) => listStationQueue(tx, stationId));
        expect(station[0]!.items.map((item) => Reflect.get(item, "allergy"))).toEqual([
          original,
          tableWarning,
          tableWarning,
        ]);
      } finally {
        ALLERGEN_NAMES.milk.en = oldName;
      }
    },
  );

  it("held cards follow the joined table's guests, including allergies absent from the dishes", async () => {
    const p = await sent("hold");
    const into = await seat(v, await v.table("Joined"));
    const write = (guests: { who: string; allergens: typeof current.allergens }[]) =>
      inTx(v, (tx) =>
        VENUE_SERVICE.writePartyAllergy(
          tx,
          into.partyId,
          {
            answer: guests.length ? "allergies" : "none",
            guests,
          },
          OPERATOR,
        ),
      );
    const guest = { who: current.who, allergens: current.allergens };
    await write([guest]);
    const command = await commandFor(v, into.partyId);
    const expectedOtherPartyRevision = await revisionOf(v, p.partyId);
    await inTx(v, (tx) =>
      joinTables(tx, v.cfg, into.partyId, p.tableId, {
        ...command,
        otherPartyId: p.partyId,
        expectedOtherPartyRevision,
      }),
    );
    const check = async (expected: unknown) => {
      const station = await inTx(v, (tx) => listStationQueue(tx, stationId));
      const pass = await passBoard({ stationIds: [stationId], zoneIds: null });
      for (const card of [station[0]!, pass.held[0]!]) expect(card.heldAllergies).toEqual(expected);
    };
    await check([guest, { who: original.who, allergens: original.allergens }]);
    await write([{ ...guest, who: "Changed" }]);
    await check([{ ...guest, who: "Changed" }]);
    await write([]);
    await check(undefined);
  });

  it.each([true, false])(
    "omits table answers after release with pass control %s",
    async (waits) => {
      await inTx(v, (tx) => setStationsWaitForPass(tx, waits, [stationId]));
      await sent("fire");
      const [card] = boardCards(await passBoard(EVERY));
      expect(card!.items[0]!.phase).toBe(waits ? "requested" : "waiting");
      expect(card).not.toHaveProperty("heldAllergies");
      const [order] = await inTx(v, (tx) => listStationQueue(tx, stationId));
      expect(order).not.toHaveProperty("heldAllergies");
    },
  );

  it("keeps the table warning off a fired course when the same bill has a held course", async () => {
    const p = await seat(v, await v.table("Two courses"));
    const guest = { who: original.who, allergens: original.allergens };
    await inTx(v, async (tx) =>
      submitGroups(tx, v.cfg, p.partyId, {
        submissionId: randomUUID(),
        expectedPartyRevision: p.revision,
        operatorId: OPERATOR,
        expectedEdit: await readBillEditState(tx, p.tabId),
        groups: (["fire", "hold"] as const).map((release) => ({
          release,
          lines: [{ menuItemId: v.item("Burger"), quantity: "1" }],
        })),
        allergy: {
          party: { answer: "allergies", guests: [{ ...guest, note: original.note }] },
          ticks: [0, 1].map((groupIndex) => ({
            line: { kind: "submitted" as const, groupIndex, lineIndex: 0 },
            guestIndex: 0,
          })),
        },
      }),
    );
    const board = await passBoard(EVERY);
    expect(board.held.map((card) => card.heldAllergies)).toEqual([[guest]]);
    expect(board.inProgress).toHaveLength(1);
    expect(board.inProgress[0]).not.toHaveProperty("heldAllergies");
  });

  it("does not expose a block for held work with no HOLD paper", async () => {
    await sent("hold");
    const station = await inTx(v, (tx) => listStationQueue(tx, stationId));
    expect(station[0]!.items.map((item) => Reflect.get(item, "allergy"))).toEqual([
      null,
      null,
      null,
    ]);
  });

  it("gives a narrowed scope's dishes no other station's allergy, keeps that station's dish on a shared card out of view with its own copy, and reads an empty scope as an empty board", async () => {
    await sent();
    const other = await inTx(v, async (tx) => {
      const station = await createStation(tx, { name: "Other cook" });
      await routeProductTo(tx, v.productId("Burger"), station.id);
      return station;
    });
    const p = await sent("fire", false);
    for (const mode of ["pass", "monitor"] as const) {
      const read = (ids: string[]) =>
        (mode === "pass" ? passBoard : monitorBoard)({ stationIds: ids, zoneIds: null });
      const items = boardItems(await read([other.id]), { inView: true });
      expect(items.map((item) => ({ id: item.id, allergy: Reflect.get(item, "allergy") }))).toEqual(
        p.tickets.map((ticket) => ({ id: ticket.id, allergy: null })),
      );
      expect(await read([])).toEqual({
        held: [],
        toFire: [],
        inProgress: [],
        ready: [],
        overview: [],
      });
    }
    const extra = await routedExtra();
    const shared = await sent("fire", true, [
      { listId: extra.list.id, picks: [{ productId: extra.side.id, quantity: 1 }] },
    ]);
    const side = shared.tickets.find((ticket) => ticket.stationId === extra.station.id)!;
    const ownCopies = new Map(
      (await inTx(v, (tx) => listStationQueue(tx, other.id)))
        .filter((order) => order.orderId === shared.tabId)
        .flatMap((order) => order.items)
        .map((item) => [item.id, item.allergy]),
    );
    expect([...ownCopies.values()].filter((allergy) => allergy !== null)).toEqual([
      original,
      tableWarning,
      tableWarning,
    ]);
    for (const mode of ["pass", "monitor"] as const) {
      const board = await (mode === "pass" ? passBoard : monitorBoard)({
        stationIds: [extra.station.id],
        zoneIds: null,
      });
      expect(
        boardItems(board, { inView: true }).map((item) => ({ id: item.id, allergy: item.allergy })),
      ).toEqual([{ id: side.id, allergy: original }]);
      expect(
        new Map(
          boardItems(board)
            .filter((item) => !item.visible)
            .map((item) => [item.id, item.allergy]),
        ),
      ).toEqual(ownCopies);
    }
  });

  it("keeps an explicit empty copy for each dish without reading ingredients when no guest remains", async () => {
    const p = await sent();
    await inTx(v, async (tx) => {
      await VENUE_SERVICE.writePartyAllergy(
        tx,
        p.partyId,
        { answer: "none", guests: [] },
        OPERATOR,
      );
      const ids = p.tickets.map(({ id }) => id);
      const read = vi.spyOn(lineNutrition, "readLineNutrition");
      try {
        expect(await resolveKitchenAllergyBlocks(tx, ids)).toEqual(
          new Map(ids.map((id) => [id, null])),
        );
        expect(read.mock.calls.length).toBe(0);
      } finally {
        read.mockRestore();
      }
    });
  });

  it("checks cancellations only for changed instructions at the destination", async () => {
    const { tickets } = await sent();
    const ids = tickets.map(({ id }) => id);
    await inTx(v, async (tx) => {
      const read = vi.spyOn(serviceState, "readLineCancellations");
      try {
        await notifyKitchenAllergyDestination(tx, v.cfg, ids);
        expect.soft(read.mock.calls.length).toBe(0);
        read.mockClear();
        await VENUE_SERVICE.setTicketAllergyCurrent(tx, ids[0]!, current);
        await notifyKitchenAllergyDestination(tx, v.cfg, ids);
        expect(read.mock.calls.map(([, lines]) => lines)).toEqual([
          [tickets[0]!.workingOrderLineId],
        ]);
      } finally {
        read.mockRestore();
      }
    });
  });

  it("reads copies once for a station batch and once for the whole pass board", async () => {
    const p = await sent();
    const read = vi.spyOn(VENUE_SERVICE, "readTicketAllergies");
    try {
      await inTx(v, (tx) => listStationQueues(tx, [stationId]));
      expect(read.mock.calls.map((call) => [...call[1]].sort())).toEqual([
        p.tickets.map((ticket) => ticket.id).sort(),
      ]);
      read.mockClear();
      await passBoard(EVERY);
      expect(read.mock.calls.map((call) => [...call[1]].sort())).toEqual([
        p.tickets.map((ticket) => ticket.id).sort(),
      ]);
    } finally {
      read.mockRestore();
    }
  });
});
