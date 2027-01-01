import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { reprintOrderTickets } from "./kitchen-ticket-reprint.js";
import * as corrections from "./kitchen-ticket-corrections.js";
import { moveBill, moveSettledBillToCounter } from "./move-bill.js";
import { copyAllergyWorkingTicks, resolveKitchenAllergyBlocks } from "./kitchen-allergy.js";
import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { sessionCookieForTest } from "./testing/session-device.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, sql, inArray } from "drizzle-orm";
import {
  kitchenStations,
  printers,
  parties,
  printJobs,
  ticketItems,
  workingOrderLines,
  workingOrders,
  lineServiceCancellations,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { hashSessionToken, tillSessions } from "@waitron/identity";
import { createPrinter } from "@waitron/printing";
import {
  createExtraList,
  createProduct,
  readContentLanguages,
  writeProductModifiers,
  updateProduct,
} from "@waitron/menu";
import type { AllergyGuestInput, AllergyPatch, KitchenAllergyBlock } from "@waitron/module";
import { mountTillApi } from "./till-api.js";
import { readBillEditState } from "./bill-editing.js";
import { createStation } from "./kitchen.js";
import { routeProductTo } from "./testing/zone-offers.js";
import { republishMenus } from "./testing/publish-menu.js";
import { joinTables } from "./testing/table-action-fixture.js";
import { submitGroups } from "./order-group-submission.js";
import { placeGroupedRound } from "./testing/group-submit-fixture.js";
import { VENUE_SERVICE } from "./modules.js";
import { readWholePortionLines } from "./order-portions.js";
import { moveDishesToStation } from "./station-move.js";
import {
  OPERATOR,
  inTx,
  commandFor,
  revisionOf,
  counterOrder,
  seat,
  setupPartyVenue,
  type PartyVenue,
} from "./testing/party-venue.js";
import { attachPrinterToStation } from "./station-printers.js";
import { saveDraftForTest } from "./testing/draft-command-fixture.js";
import { printedLines } from "./testing/decode-ticket.js";
import { KITCHEN_ALLERGY_WORDS, ALLERGEN_NAMES } from "./i18n/kitchen-allergy.js";
import { setStationPrinting } from "./testing/station-printing.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let v: PartyVenue;
let app: Hono;
let cookie: string;
let stationId: string;
const guest: AllergyGuestInput = {
  who: "Window guest",
  allergens: { milk: {} },
  note: "Separate pan",
};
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
const original: KitchenAllergyBlock = {
  ...guest,
  clashes: { milk: {} },
  labels: {
    en: { avoids: ["Milk"], clashes: ["Milk"] },
    es: { avoids: [ALLERGEN_NAMES.milk.es], clashes: [ALLERGEN_NAMES.milk.es] },
  },
};
beforeEach(async () => {
  await seedPersons(suite.db, { id: OPERATOR, displayName: "Test operator", role: "staff" });
  v = await setupPartyVenue(suite.db);
  const token = randomUUID();
  await v.db
    .update(tillSessions)
    .set({ tokenHash: hashSessionToken(token) })
    .where(eq(tillSessions.id, v.operator.sessionId));
  cookie = await sessionCookieForTest(v.db, token);
  const [station] = await v.db
    .select()
    .from(kitchenStations)
    .where(and(eq(kitchenStations.isDefault, true)));
  stationId = station!.id;
  await inTx(v, async (tx) => {
    await updateProduct(tx, v.productId("Burger"), { allergens: { milk: {} } });
    await republishMenus(tx);
  });
  app = new Hono();
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: v.db,
      cfg: v.cfg,
      backend: v.backend,
      clock: v.clock,
      venueLocale: "en-GB",
      secureCookies: false,
    },
    () => {},
  );
});
async function printer() {
  return inTx(v, async (tx) => {
    const p = await createPrinter(tx, {
      name: "Allergy printer",
      transport: "cloud_poll",
      pollId: randomUUID(),
    });
    await attachPrinterToStation(tx, { stationId, printerId: p.id });
    return p;
  });
}
async function sent(
  release: "fire" | "hold" = "fire",
  assigned = true,
  extras?: { listId: string; picks: { productId: string; quantity: number }[] }[],
  shape?: "grouped",
) {
  const tableId = await v.table(`Notice ${randomUUID().slice(0, 8)}`);
  const p = await seat(v, tableId);
  const group = {
    release,
    lines: [
      {
        menuItemId: v.item("Burger"),
        quantity: "3",
        note: "Dish note",
        ...(extras === undefined ? {} : { extras }),
      },
    ],
  };
  const allergy: AllergyPatch = {
    party: { answer: "allergies", guests: [guest] },
    ticks: [
      {
        line: { kind: "submitted", groupIndex: 0, lineIndex: 0 },
        guestIndex: assigned ? 0 : null,
      },
    ],
  };
  await inTx(v, async (tx) =>
    shape === "grouped"
      ? placeGroupedRound(tx, v.cfg, p, group, OPERATOR, allergy)
      : submitGroups(tx, v.cfg, p.partyId, {
          submissionId: randomUUID(),
          expectedPartyRevision: p.revision,
          operatorId: OPERATOR,
          expectedEdit: await readBillEditState(tx, p.tabId),
          groups: [group],
          allergy,
        }),
  );
  const [ticket] = await ticketItemsWithBill(v.db).where(
    eq(workingOrderLines.workingOrderId, p.tabId),
  );
  const snap = await inTx(v, (tx) => VENUE_SERVICE.readPartyAllergy(tx, p.partyId));
  return { ...p, tableId, ticket: ticket!, guest: snap.guests[0]! };
}
type Sent = Awaited<ReturnType<typeof sent>>;
// Burger ×3 is three portions; acting on "the dish" names all of them.
async function dishLines(p: Sent) {
  const lines = await v.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, p.tabId));
  return lines.filter((line) => line.parentLineId === null).sort((a, b) => a.lineNo - b.lineNo);
}
async function request(path: string, body: unknown, method = "POST") {
  const response = await app.request(path, {
    method,
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const answer: unknown = await response.json();
  expect(response.status, JSON.stringify(answer)).toBe(200);
  return answer;
}
async function edit(p: Sent, allergy: AllergyPatch) {
  return request(
    `/api/parties/${p.partyId}/allergy`,
    { submissionId: randomUUID(), expectedPartyRevision: await revisionOf(v, p.partyId), allergy },
    "PUT",
  );
}
async function notices() {
  return inTx(v, (tx) => VENUE_SERVICE.listStationNotices(tx, stationId));
}
function patch(p: Sent, overrides: Partial<AllergyGuestInput> = {}): AllergyPatch {
  return { party: { answer: "allergies", guests: [{ ...p.guest, ...overrides }] }, ticks: [] };
}
async function copies(p: Sent) {
  return (await inTx(v, (tx) => VENUE_SERVICE.readTicketAllergies(tx, [p.ticket.id]))).get(
    p.ticket.id,
  );
}

describe("A669 notices", () => {
  it.each(["queued", "preparing", "ready"] as const)(
    "guest edits notify %s work without replacing its original",
    async (state) => {
      const p = await sent();
      await v.db
        .update(ticketItems)
        .set({ state })
        .where(
          inArray(
            ticketItems.workingOrderLineId,
            sql`(select id from working_order_lines where working_order_id = ${p.tabId})`,
          ),
        );
      await edit(p, patch(p, { who: "Corrected guest", note: "Separate tools" }));
      const block = { ...original, who: "Corrected guest", note: "Separate tools" };
      expect(
        (await notices()).map(
          ({ stationId: at, workingOrderId, kind, quantity, wasStarted, allergyBlock }) => ({
            at,
            workingOrderId,
            kind,
            quantity,
            wasStarted,
            allergyBlock,
          }),
        ),
      ).toEqual([
        {
          at: stationId,
          workingOrderId: p.tabId,
          kind: "allergy_changed",
          quantity: "3.000",
          wasStarted: state !== "queued",
          allergyBlock: block,
        },
      ]);
      expect(await copies(p)).toEqual({ originalBlock: original, currentBlock: block });
    },
  );
  it.each(["untick", "delete", "none"] as const)(
    "%s replaces the guest warning with any remaining table clash",
    async (mode) => {
      const p = await sent();
      const lines = await dishLines(p);
      const allergy: AllergyPatch =
        mode === "untick"
          ? {
              ticks: lines.map((line) => ({
                line: { kind: "working" as const, id: line.id },
                guestIndex: null,
              })),
            }
          : { party: { answer: mode === "none" ? "none" : "allergies", guests: [] }, ticks: [] };
      await edit(p, allergy);
      const currentBlock = mode === "untick" ? tableWarning : null;
      expect(
        (await notices()).map(({ kind, allergyBlock, quantity }) => ({
          kind,
          allergyBlock,
          quantity,
        })),
      ).toEqual([
        {
          kind: currentBlock ? "allergy_changed" : "allergy_removed",
          allergyBlock: currentBlock,
          quantity: "3.000",
        },
      ]);
      expect(await copies(p)).toEqual({ originalBlock: original, currentBlock });
    },
  );
  it.each([true, false])(
    "keeps the latest warning on an unanswered Counter move, paid=%s",
    async (paid) => {
      await printer();
      const p = await sent("fire", false);
      await edit(p, patch(p, { who: "May" }));
      const expectedPartyRevision = await revisionOf(v, p.partyId);
      if (paid)
        await v.db
          .update(workingOrders)
          .set({ status: "settled", settledAt: new Date().toISOString() })
          .where(eq(workingOrders.id, p.tabId));
      await inTx(v, async (tx) => {
        const expected = await readBillEditState(tx, p.tabId);
        if (paid)
          await moveSettledBillToCounter(
            tx,
            v.cfg,
            p.tabId,
            { partyId: p.partyId },
            expected,
            OPERATOR,
          );
        else
          await moveBill(
            tx,
            v.cfg,
            p.tabId,
            { counter: { zoneId: null } },
            {
              partyId: p.partyId,
              expectedPartyRevision,
              expectedEdits: [expected],
              operatorId: OPERATOR,
            },
          );
      });
      const jobs = await v.db
        .select()
        .from(printJobs)
        .orderBy(sql`${printJobs}.rowid`);
      const moved = printedLines(jobs.at(-1)!.payload).join(" ");
      expect(moved).toContain(kitchenTicketWords(v.cfg.locale).moved);
      expect(moved).toContain("May");
      expect(jobs).toHaveLength(3);
      expect(moved).not.toContain(KITCHEN_ALLERGY_WORDS.es.tableHeading);
      expect((await copies(p))!.currentBlock).toEqual({
        forTable: false,
        guests: [{ ...tableWarning.guests[0], who: "May" }],
      });
      expect((await notices()).map((n) => n.kind)).not.toContain("allergy_removed");
    },
  );
  it("removes a shared warning when the guest no longer avoids milk", async () => {
    await printer();
    const p = await sent("fire", false);
    const command = {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(v, p.partyId),
      allergy: patch(p, { allergens: { eggs: {} } }),
    };
    const send = () => request(`/api/parties/${p.partyId}/allergy`, command, "PUT");
    const result = await send();
    expect(await send()).toEqual(result);
    await inTx(v, (tx) => reprintOrderTickets(tx, v.cfg, p.tabId));
    const jobs = await v.db
      .select()
      .from(printJobs)
      .orderBy(sql`${printJobs}.rowid`);
    expect(jobs).toHaveLength(3);
    expect(printedLines(jobs[1]!.payload).join(" ")).toContain(KITCHEN_ALLERGY_WORDS.es.removed);
    expect(printedLines(jobs[2]!.payload).join(" ")).toContain(guest.who);
    expect(await copies(p)).toEqual({ originalBlock: tableWarning, currentBlock: null });
    expect((await notices()).map((n) => n.kind)).toEqual(["allergy_removed"]);
  });
  it.each(["join", "move"])("adds a warning to arriving shared dishes on %s", async (action) => {
    const p = await sent("fire", false);
    await edit(p, { party: { answer: "none", guests: [] }, ticks: [] });
    const tableId = await v.table("Milk guest");
    const into = await seat(v, tableId);
    await inTx(v, (tx) =>
      VENUE_SERVICE.writePartyAllergy(
        tx,
        into.partyId,
        { answer: "allergies", guests: [{ ...guest, who: "May" }] },
        OPERATOR,
      ),
    );
    const command = await commandFor(v, into.partyId);
    const expectedOtherPartyRevision = await revisionOf(v, p.partyId);
    if (action === "move") {
      await inTx(v, async (tx) =>
        moveBill(
          tx,
          v.cfg,
          p.tabId,
          { tableId },
          {
            partyId: p.partyId,
            expectedPartyRevision: expectedOtherPartyRevision,
            otherPartyId: into.partyId,
            expectedOtherPartyRevision: command.expectedPartyRevision,
            operatorId: OPERATOR,
            expectedEdits: [
              await readBillEditState(tx, p.tabId),
              await readBillEditState(tx, into.tabId),
            ],
          },
        ),
      );
    } else
      await inTx(v, (tx) =>
        joinTables(tx, v.cfg, into.partyId, p.tableId, {
          ...command,
          otherPartyId: p.partyId,
          expectedOtherPartyRevision,
        }),
      );
    expect((await copies(p))!.currentBlock).toEqual({
      forTable: true,
      guests: [{ ...tableWarning.guests[0], who: "May" }],
    });
    expect(
      (await notices()).filter((n) => n.kind.startsWith("allergy_")).map((n) => n.kind),
    ).toEqual(["allergy_removed", "allergy_changed"]);
  });
  it("reticking a frozen unticked item sends the new block", async () => {
    const p = await sent("fire", false);
    await edit(p, {
      ticks: [{ line: { kind: "working", id: p.ticket.workingOrderLineId }, guestIndex: 0 }],
    });
    expect((await notices()).map(({ kind, allergyBlock }) => ({ kind, allergyBlock }))).toEqual([
      { kind: "allergy_changed", allergyBlock: original },
    ]);
    expect(await copies(p)).toEqual({ originalBlock: tableWarning, currentBlock: original });
  });
  it("identical presentation with a replacement guest id sends no correction", async () => {
    const p = await sent();
    await edit(p, {
      party: { answer: "allergies", guests: [guest] },
      ticks: (await dishLines(p)).map((line) => ({
        line: { kind: "working" as const, id: line.id },
        guestIndex: 0,
      })),
    });
    expect(await notices()).toEqual([]);
    expect(await copies(p)).toEqual({ originalBlock: original, currentBlock: original });
  });
  it("corrects only remaining service quantity after serving and cancellation", async () => {
    const p = await sent("fire", true, undefined, "grouped");
    await v.db
      .update(workingOrderLines)
      .set({ servedQuantity: 1000 })
      .where(eq(workingOrderLines.id, p.ticket.workingOrderLineId));
    await v.db.insert(lineServiceCancellations).values({
      lineId: p.ticket.workingOrderLineId,
      quantity: 1000,
      actorId: OPERATOR,
      wasStarted: false,
      cancelledAt: new Date().toISOString(),
    });
    await edit(p, patch(p, { note: "Fresh tools" }));
    expect((await notices()).map(({ quantity }) => quantity)).toEqual(["1.000"]);
  });
  it.each(["served", "cancelled", "collected", "closed", "made-here", "unprinted-hold"] as const)(
    "%s work produces no correction",
    async (kind) => {
      const p = await sent(kind === "unprinted-hold" ? "hold" : "fire");
      const lines = await dishLines(p);
      if (kind === "served")
        await v.db
          .update(workingOrderLines)
          .set({ servedQuantity: 1000 })
          .where(eq(workingOrderLines.workingOrderId, p.tabId));
      if (kind === "cancelled")
        await v.db.insert(lineServiceCancellations).values(
          lines.map((line) => ({
            lineId: line.id,
            quantity: 1000,
            actorId: OPERATOR,
            wasStarted: false,
            cancelledAt: new Date().toISOString(),
          })),
        );
      if (kind === "collected")
        await v.db
          .update(workingOrders)
          .set({ collectedAt: new Date().toISOString() })
          .where(eq(workingOrders.id, p.tabId));
      if (kind === "closed")
        await v.db
          .update(parties)
          .set({ state: "closed", closedAt: new Date().toISOString(), closedBy: OPERATOR })
          .where(eq(parties.id, p.partyId));
      if (kind === "made-here")
        await v.db
          .update(ticketItems)
          .set({ madeHere: true })
          .where(
            inArray(
              ticketItems.workingOrderLineId,
              sql`(select id from working_order_lines where working_order_id = ${p.tabId})`,
            ),
          );
      if (kind === "closed") {
        const response = await app.request(`/api/parties/${p.partyId}/allergy`, {
          method: "PUT",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify({
            submissionId: randomUUID(),
            expectedPartyRevision: await revisionOf(v, p.partyId),
            allergy: patch(p, { note: "Fresh tools" }),
          }),
        });
        expect(await response.json()).toMatchObject({ error: { code: "party.not_open" } });
        expect(await notices()).toEqual([]);
        return;
      }
      await edit(p, patch(p, { note: "Fresh tools" }));
      expect(await notices()).toEqual([]);
    },
  );
  it("a queued HOLD copy notifies even after its printer is removed", async () => {
    const device = await printer();
    await inTx(v, (tx) => setStationPrinting(tx, { printHeldWork: true }));
    const p = await sent("hold");
    await v.db.update(printers).set({ active: false }).where(eq(printers.id, device.id));
    await edit(p, patch(p, { note: "Fresh tools" }));
    expect((await notices()).map(({ kind, quantity }) => ({ kind, quantity }))).toEqual([
      { kind: "allergy_changed", quantity: "3.000" },
    ]);
  });
  it.each(["fire", "hold"] as const)(
    "%s routes allergy corrections to exactly the exposed dish/extra stations",
    async (release) => {
      const extra = await inTx(v, async (tx) => {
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
            maxPicks: 2,
            active: true,
            items: [{ productId: side.id, maxQuantity: 2, preselected: false, price: "1.00" }],
          },
          v.cfg.locale,
        );
        await writeProductModifiers(tx, v.productId("Burger"), [{ kind: "extras", id: list.id }]);
        const station = await createStation(tx, { name: "Sides kitchen" });
        await routeProductTo(tx, side.id, station.id);
        await republishMenus(tx);
        return { side, list, station };
      });
      await printer();
      if (release === "hold")
        await inTx(v, (tx) => setStationPrinting(tx, { printHeldWork: true }));
      const p = await sent(
        release,
        true,
        [{ listId: extra.list.id, picks: [{ productId: extra.side.id, quantity: 2 }] }],
        release === "fire" ? "grouped" : undefined,
      );
      const tickets = await ticketItemsWithBill(v.db).where(
        eq(workingOrderLines.workingOrderId, p.tabId),
      );
      // Fire builds today's grouped line (dish + side); hold sends three portions, each with its
      // own side.
      expect(tickets).toHaveLength(release === "fire" ? 2 : 6);
      const side = tickets.find((item) => item.stationId === extra.station.id)!;
      expect(side).toBeDefined();
      if (release === "fire") {
        await v.db
          .update(workingOrderLines)
          .set({ servedQuantity: 1000 })
          .where(eq(workingOrderLines.id, p.ticket.workingOrderLineId));
        await v.db
          .update(workingOrderLines)
          .set({ servedQuantity: 2000 })
          .where(eq(workingOrderLines.id, side.workingOrderLineId));
        await v.db.insert(lineServiceCancellations).values({
          lineId: p.ticket.workingOrderLineId,
          quantity: 1000,
          actorId: OPERATOR,
          wasStarted: false,
          cancelledAt: new Date().toISOString(),
        });
      }
      await edit(p, patch(p, { note: "Fresh tools" }));
      const byStation = await inTx(v, (tx) =>
        VENUE_SERVICE.listStationsNotices(tx, [stationId, extra.station.id]),
      );
      expect(
        byStation.get(stationId)!.map(({ quantity, allergyBlock }) => ({ quantity, allergyBlock })),
      ).toEqual([
        {
          quantity: release === "hold" ? "3.000" : "1.000",
          allergyBlock: { ...original, note: "Fresh tools" },
        },
      ]);
      expect(
        byStation
          .get(extra.station.id)!
          .map(({ quantity, allergyBlock }) => ({ quantity, allergyBlock })),
      ).toEqual(
        release === "hold"
          ? []
          : [{ quantity: "2.000", allergyBlock: { ...original, note: "Fresh tools" } }],
      );
      const jobs = await v.db.select().from(printJobs);
      expect(jobs).toHaveLength(2);
    },
  );
  it("deleting one guest corrects only that guest's dish", async () => {
    const p = await sent();
    const revision = await revisionOf(v, p.partyId);
    await inTx(v, async (tx) =>
      submitGroups(tx, v.cfg, p.partyId, {
        submissionId: randomUUID(),
        expectedPartyRevision: revision,
        operatorId: OPERATOR,
        expectedEdit: await readBillEditState(tx, p.tabId),
        groups: [
          {
            release: "fire",
            lines: [{ menuItemId: v.item("Burger"), quantity: "1", note: "Second guest's dish" }],
          },
        ],
        allergy: {
          party: {
            answer: "allergies",
            guests: [p.guest, { who: "Door guest", allergens: { eggs: {} }, note: "Other tools" }],
          },
          ticks: [{ line: { kind: "submitted", groupIndex: 0, lineIndex: 0 }, guestIndex: 1 }],
        },
      }),
    );
    const snapshot = await inTx(v, (tx) => VENUE_SERVICE.readPartyAllergy(tx, p.partyId));
    await edit(p, { party: { answer: "allergies", guests: [snapshot.guests[1]!] }, ticks: [] });
    expect(
      (await notices()).map(({ kind, quantity, allergyBlock }) => ({
        kind,
        quantity,
        allergyBlock,
      })),
    ).toEqual([{ kind: "allergy_removed", quantity: "3.000", allergyBlock: null }]);
  });
  it("keeps a milk confirmation when eggs are added but never revives it after milk is removed", async () => {
    const p = await sent();
    const [line] = await dishLines(p);
    await inTx(v, (tx) =>
      VENUE_SERVICE.setAllergyLineTicks(tx, p.partyId, [
        {
          workingLineId: line!.id,
          guestId: p.guest.id,
          acceptedClashes: { milk: {} },
        },
      ]),
    );
    const confirmation = async () =>
      (await inTx(v, (tx) => VENUE_SERVICE.readPartyAllergy(tx, p.partyId))).ticks.find(
        (tick) => tick.workingLineId === line!.id,
      )?.acceptedClashes;
    await edit(p, patch(p, { allergens: { milk: {}, eggs: {} } }));
    expect(await confirmation()).toEqual({ milk: {} });
    await edit(p, patch(p, { allergens: { eggs: {} } }));
    expect(await confirmation()).toBeUndefined();
    await edit(p, patch(p));
    expect(await confirmation()).toBeUndefined();
    expect((await copies(p))!.currentBlock).not.toHaveProperty("sentAnyway");
  });
  it("reordered kinds with the same presentation do not create another correction", async () => {
    const p = await sent();
    await edit(p, patch(p, { allergens: { gluten: { kinds: ["wheat", "rye"] }, milk: {} } }));
    const before = await notices();
    expect(before).toHaveLength(1);
    await edit(p, patch(p, { allergens: { milk: {}, gluten: { kinds: ["rye", "wheat"] } } }));
    expect(await notices()).toEqual(before);
  });
  it("batches print metadata for all corrections of one order", async () => {
    await printer();
    const p = await sent();
    const revision = await revisionOf(v, p.partyId);
    await inTx(v, async (tx) =>
      submitGroups(tx, v.cfg, p.partyId, {
        submissionId: randomUUID(),
        expectedPartyRevision: revision,
        operatorId: OPERATOR,
        expectedEdit: await readBillEditState(tx, p.tabId),
        groups: [
          {
            release: "fire",
            lines: [{ menuItemId: v.item("Burger"), quantity: "1", note: "Other dish" }],
          },
        ],
        allergy: {
          ticks: [{ line: { kind: "submitted", groupIndex: 0, lineIndex: 0 }, guestIndex: 0 }],
        },
      }),
    );
    const read = vi.spyOn(VENUE_SERVICE, "readTicketAllergies");
    try {
      await edit(p, patch(p, { note: "Fresh tools" }));
      expect(
        (await notices())
          .map(({ quantity, allergyBlock }) => ({ quantity, allergyBlock }))
          .sort((a, b) => b.quantity.localeCompare(a.quantity)),
      ).toEqual([
        { quantity: "3.000", allergyBlock: { ...original, note: "Fresh tools" } },
        { quantity: "1.000", allergyBlock: { ...original, note: "Fresh tools" } },
      ]);
      expect(read).toHaveBeenCalledTimes(2);
    } finally {
      read.mockRestore();
    }
  });
  it("a paid bill brought across by a merge follows the surviving party's correction", async () => {
    const p = await sent();
    await v.db
      .update(workingOrders)
      .set({ status: "settled", settledAt: new Date().toISOString() })
      .where(eq(workingOrders.id, p.tabId));
    const into = await seat(v, await v.table("Surviving party"));
    const command = await commandFor(v, into.partyId);
    const oldRevision = await revisionOf(v, p.partyId);
    await inTx(v, (tx) =>
      joinTables(tx, v.cfg, into.partyId, p.tableId, {
        ...command,
        otherPartyId: p.partyId,
        expectedOtherPartyRevision: oldRevision,
      }),
    );
    const [bill] = await v.db.select().from(workingOrders).where(eq(workingOrders.id, p.tabId));
    expect(bill!.partyId).toBe(into.partyId);
    await edit({ ...p, partyId: into.partyId }, patch(p, { note: "Fresh tools" }));
    expect(
      (await notices())
        .filter((row) => row.kind.startsWith("allergy_"))
        .map(({ kind, allergyBlock, quantity }) => ({ kind, allergyBlock, quantity })),
    ).toEqual([
      {
        kind: "allergy_changed",
        allergyBlock: { ...original, note: "Fresh tools" },
        quantity: "3.000",
      },
    ]);
    expect(await copies(p)).toEqual({
      originalBlock: original,
      currentBlock: { ...original, note: "Fresh tools" },
    });
  });
  it.each(["groups", "draft", "release", "move"] as const)(
    "%s HTTP caller corrects an older dish before its new output",
    async (path) => {
      const p = await sent();
      const allergy = patch(p, { note: "Fresh tools" });
      let url: string;
      let body: Record<string, unknown>;
      if (path === "move") {
        const billId = await counterOrder(v, "Burger");
        url = `/api/bills/${billId}/move`;
        body = {
          submissionId: randomUUID(),
          partyId: null,
          otherPartyId: p.partyId,
          expectedOtherPartyRevision: await revisionOf(v, p.partyId),
          to: { tableId: p.tableId },
          allergy,
          expectedEdits: await inTx(v, async (tx) =>
            [await readBillEditState(tx, billId), await readBillEditState(tx, p.tabId)].sort(
              (a, b) => a.billId.localeCompare(b.billId),
            ),
          ),
        };
      } else if (path === "draft") {
        const d = await inTx(v, (tx) =>
          saveDraftForTest(tx, p.partyId, OPERATOR, {
            billId: p.tabId,
            draftId: null,
            revision: 0,
            lines: [
              {
                sourceLineId: null,
                menuItemId: v.item("Burger"),
                variantId: null,
                menuVersionId: null,
                options: [],
                extras: [],
                note: "New draft",
                quantity: "1",
                courseId: null,
                noMerge: true,
                slot: 0,
                joinGroupId: null,
                afterGroupId: null,
              },
            ],
          }),
        );
        url = `/api/parties/${p.partyId}/drafts/${d.id}/submit`;
        body = {
          dining: "eat_in",
          submissionId: randomUUID(),
          expectedPartyRevision: await revisionOf(v, p.partyId),
          draftRevision: d.revision,
          expectedEdit: await inTx(v, (tx) => readBillEditState(tx, p.tabId)),
          groups: [{ release: "fire", lineIds: d.lines.map((line) => line.id) }],
          allergy,
        };
      } else if (path === "release") {
        const revision = await revisionOf(v, p.partyId);
        const group = await inTx(v, async (tx) =>
          submitGroups(tx, v.cfg, p.partyId, {
            submissionId: randomUUID(),
            expectedPartyRevision: revision,
            operatorId: OPERATOR,
            expectedEdit: await readBillEditState(tx, p.tabId),
            groups: [
              {
                release: "hold",
                lines: [{ menuItemId: v.item("Burger"), quantity: "1", note: "New held dish" }],
              },
            ],
          }),
        );
        url = `/api/parties/${p.partyId}/groups/${group.groups[0]!.id}/fire`;
        body = {
          submissionId: randomUUID(),
          expectedPartyRevision: await revisionOf(v, p.partyId),
          allergy,
        };
      } else {
        url = `/api/parties/${p.partyId}/groups`;
        body = {
          submissionId: randomUUID(),
          expectedPartyRevision: await revisionOf(v, p.partyId),
          expectedEdit: await inTx(v, (tx) => readBillEditState(tx, p.tabId)),
          groups: [
            {
              release: "fire",
              lines: [{ menuItemId: v.item("Burger"), quantity: "1", note: "New dish" }],
            },
          ],
          allergy,
        };
      }
      await request(url, body);
      expect(
        (await notices())
          .filter((row) => row.kind.startsWith("allergy_"))
          .map(({ workingOrderId, quantity, allergyBlock }) => ({
            workingOrderId,
            quantity,
            allergyBlock,
          })),
      ).toEqual([
        {
          workingOrderId: p.tabId,
          quantity: "3.000",
          allergyBlock: { ...original, note: "Fresh tools" },
        },
      ]);
      expect(await copies(p)).toEqual({
        originalBlock: original,
        currentBlock: { ...original, note: "Fresh tools" },
      });
    },
  );
  it("queues a changed slip and a removal slip without changing old job bytes", async () => {
    await printer();
    const p = await sent();
    const before = await v.db.select().from(printJobs);
    await edit(p, patch(p, { who: "Corrected guest" }));
    await edit(p, { party: { answer: "none", guests: [] }, ticks: [] });
    const after = await v.db.select().from(printJobs);
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after).toHaveLength(before.length + 2);
    const text = after.slice(before.length).map((job) => printedLines(job.payload));
    expect(text[0]!.join("\n")).toContain(KITCHEN_ALLERGY_WORDS.es.changed);
    expect(text[0]!.join("\n")).toContain("Corrected guest");
    expect(text[1]!.join("\n")).toContain(KITCHEN_ALLERGY_WORDS.es.removed);
    expect(text[1]!.join("\n")).not.toContain("Window guest");
  });
});

describe("A803 portions", () => {
  async function sentBurgers(bound: boolean, count = 2) {
    const tableId = await v.table(`Portions ${randomUUID().slice(0, 8)}`);
    const p = await seat(v, tableId);
    const burger = { menuItemId: v.item("Burger"), note: "Dish note" };
    const allergy = (count: number): AllergyPatch => ({
      party: { answer: "allergies", guests: [guest] },
      ticks: Array.from({ length: count }, (_, lineIndex) => ({
        line: { kind: "submitted" as const, groupIndex: 0, lineIndex },
        guestIndex: 0,
      })),
    });
    await inTx(v, async (tx) =>
      bound
        ? submitGroups(tx, v.cfg, p.partyId, {
            submissionId: randomUUID(),
            expectedPartyRevision: p.revision,
            operatorId: OPERATOR,
            expectedEdit: await readBillEditState(tx, p.tabId),
            groups: [{ release: "fire", lines: [{ ...burger, quantity: String(count) }] }],
            allergy: allergy(1),
          })
        : placeGroupedRound(
            tx,
            v.cfg,
            p,
            {
              release: "fire",
              lines: Array.from({ length: count }, () => ({ ...burger, quantity: "1" })),
            },
            OPERATOR,
            allergy(count),
          ),
    );
    const lines = await v.db
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, p.tabId))
      .orderBy(workingOrderLines.lineNo);
    expect(lines).toHaveLength(count);
    expect(
      await inTx(v, (tx) =>
        readWholePortionLines(
          tx,
          lines.map((line) => line.id),
        ),
      ),
    ).toEqual(new Set(bound ? lines.map((line) => line.id) : []));
    const snap = await inTx(v, (tx) => VENUE_SERVICE.readPartyAllergy(tx, p.partyId));
    const [ticket] = await ticketItemsWithBill(v.db).where(
      eq(workingOrderLines.workingOrderId, p.tabId),
    );
    return {
      ...p,
      tableId,
      ticket: ticket!,
      guest: snap.guests[0]!,
      lineIds: lines.map((l) => l.id),
    };
  }
  const shown = async (at = stationId) =>
    (await inTx(v, (tx) => VENUE_SERVICE.listStationNotices(tx, at))).map(
      ({ kind, quantity, lineName }) => ({ kind, quantity, lineName }),
    );

  it("A803 portions: a guest edit on two identical portions records one notice of 2", async () => {
    const p = await sentBurgers(true);
    await edit(p, patch(p, { note: "Fresh tools" }));
    expect(await shown()).toEqual([
      { kind: "allergy_changed", quantity: "2.000", lineName: "BURG" },
    ]);
  });

  it("A803 portions: the same two dishes unbound keep a notice each, as today", async () => {
    const p = await sentBurgers(false);
    const record = vi.spyOn(VENUE_SERVICE, "recordKitchenNotices");
    try {
      await edit(p, patch(p, { note: "Fresh tools" }));
      expect(record).toHaveBeenCalledTimes(1);
    } finally {
      record.mockRestore();
    }
    expect(await shown()).toEqual([
      { kind: "allergy_changed", quantity: "1.000", lineName: "BURG" },
      { kind: "allergy_changed", quantity: "1.000", lineName: "BURG" },
    ]);
  });

  it("keeps Ann, Bea, Ann in order when matching warnings are separated", async () => {
    const p = await sentBurgers(false, 3);
    // The ticket query has no ordering. Give the notice writer a known order.
    const fold = corrections.foldPortionNotices;
    const spy = vi.spyOn(corrections, "foldPortionNotices");
    try {
      spy.mockImplementation((tx, cfg, items, sameAs) =>
        fold(
          tx,
          cfg,
          [...items].sort(
            (a, b) =>
              p.lineIds.indexOf(a.workingOrderLineId) - p.lineIds.indexOf(b.workingOrderLineId),
          ),
          sameAs,
        ),
      );
      await edit(p, {
        party: {
          answer: "allergies",
          guests: [
            { ...p.guest, who: "Ann" },
            { ...guest, who: "Bea" },
          ],
        },
        ticks: [{ line: { kind: "working", id: p.lineIds[1]! }, guestIndex: 1 }],
      });
    } finally {
      spy.mockRestore();
    }
    expect(await notices()).toMatchObject([
      { allergyBlock: { who: "Ann" } },
      { allergyBlock: { who: "Bea" } },
      { allergyBlock: { who: "Ann" } },
    ]);
  });

  it("A803 portions: identical portions given different instructions keep a notice each", async () => {
    const p = await sentBurgers(true);
    await edit(p, {
      party: {
        answer: "allergies",
        guests: [
          { ...p.guest, note: "Fresh tools" },
          { ...guest, who: "Second guest" },
        ],
      },
      ticks: [{ line: { kind: "working", id: p.lineIds[1]! }, guestIndex: 1 }],
    });
    expect(
      (await notices())
        .map(({ allergyBlock }) =>
          allergyBlock && "who" in allergyBlock ? allergyBlock.who : null,
        )
        .sort(),
    ).toEqual(["Second guest", "Window guest"]);
    expect(await shown()).toEqual([
      { kind: "allergy_changed", quantity: "1.000", lineName: "BURG" },
      { kind: "allergy_changed", quantity: "1.000", lineName: "BURG" },
    ]);
  });

  it("A803 portions: moving two identical, corrected portions to another station tells each station once", async () => {
    const p = await sentBurgers(true);
    await edit(p, patch(p, { note: "Fresh tools" }));
    const next = await inTx(v, (tx) => createStation(tx, { name: "Next cook" }));
    await inTx(v, (tx) =>
      moveDishesToStation(
        tx,
        v.cfg,
        p.tabId,
        { submissionId: randomUUID(), lineIds: p.lineIds, stationId: next.id },
        { kind: "kitchen", deviceId: null, personId: OPERATOR },
      ),
    );
    expect((await shown()).filter(({ kind }) => kind === "rerouted")).toEqual([
      { kind: "rerouted", quantity: "2.000", lineName: "BURG" },
    ]);
    expect(await shown(next.id)).toEqual([
      { kind: "allergy_changed", quantity: "2.000", lineName: "BURG" },
    ]);
  });
});

it("copies a Counter guest to another portion of their dish", async () => {
  const p = await sent();
  const [first, second] = await dishLines(p);
  await edit(p, { ticks: [{ line: { kind: "working", id: second!.id }, guestIndex: null }] });
  const expectedPartyRevision = await revisionOf(v, p.partyId);
  const ticket = await ticketItemsWithBill(v.db).where(eq(workingOrderLines.id, second!.id));
  await inTx(v, async (tx) => {
    await VENUE_SERVICE.setAllergyLineTicks(tx, p.partyId, [
      { workingLineId: second!.id, guestId: null },
    ]);
    await moveBill(
      tx,
      v.cfg,
      p.tabId,
      { counter: { zoneId: null } },
      {
        partyId: p.partyId,
        expectedPartyRevision,
        expectedEdits: [await readBillEditState(tx, p.tabId)],
        operatorId: OPERATOR,
      },
    );
    const moved = await VENUE_SERVICE.readTicketAllergies(tx, [ticket[0]!.id]);
    expect(moved.get(ticket[0]!.id)!.currentBlock).toEqual({ ...tableWarning, forTable: false });
    await copyAllergyWorkingTicks(tx, [{ from: first!.id, to: second!.id }], "split");
    expect((await VENUE_SERVICE.readPartyAllergy(tx, { orderId: p.tabId })).ticks).toContainEqual(
      expect.objectContaining({ workingLineId: second!.id }),
    );
    expect((await resolveKitchenAllergyBlocks(tx, [ticket[0]!.id])).get(ticket[0]!.id)).toEqual(
      original,
    );
  });
});
