import { createCourse } from "./kitchen.js";
import { setDining } from "./testing/takeaway-menu.js";
import { getBillBalance } from "./bill-balance.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { serveLine } from "./testing/serve-line.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { parseDraftLines } from "./order-drafts.js";
import { deleteStation } from "./station-delete.js";
import { readPartyAllergyView } from "./party-allergy.js";
import { discardDayCloseDraft } from "./day-close-draft.js";
import { TORTE } from "./testing/venue-dessert.js";
import { createProduct } from "@waitron/menu";
import { offerProducts } from "./testing/zone-offers.js";
import { readBillEditState } from "./bill-editing.js";
import { observedDraftCommandBody } from "./testing/draft-command-fixture.js";
import { createOpenOrder } from "./working-order-open.js";
import { firstOpenBillOf } from "./testing/party-bill-of.js";
import { observedGroupSender } from "./testing/group-composition-fixture.js";
import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  activityLog,
  billPayments,
  devices,
  kitchenStations,
  orderDraftLines,
  orderDrafts,
  orderGroups,
  parties,
  products,
  printJobs,
  serviceCommands,
  ticketItems,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { clearRoutingCell, setRoutingCell, setStationToday } from "@waitron/venue-service";
import { PERSON_HEADER } from "@waitron/shared";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedWorkingOrder, seedActivityActor } from "@waitron/db/testing/seed.js";
import { createTable } from "./testing/live-table.js";
import {
  fiscalRecordCount,
  inTx,
  provisionBillVenue,
  send as rawGroupSend,
  type BillVenue,
  withTablePayFirst,
} from "./testing/bill-venue.js";
import { SESSION_COOKIE } from "./till-session.js";
import { expectClosedByButton } from "./testing/exactly-paid-fixture.js";
import "./errors.js";
import { splitBill } from "./testing/bill-action-fixture.js";
import { withoutRefundNeeds } from "./testing/refund-advice.js";

// The HTTP layer of the draft routes: body parsing, the operator taken from the session, the draft
// scoped to the party in the path, and the status each refusal maps to. What the commands do is
// pinned in `order-drafts.db.test.ts`.
let venue: BillVenue;
/** A second person's session: the provisioned administrator's. */
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    const session = await withTransaction(db, (tx) =>
      loginWithPin(tx, { deviceId: venue.deviceId, personId: venue.adminId, pin: "1234" }),
    );
    adminCookie = `${SESSION_COOKIE}=${session.token}; ${venue.cookie.split("; ").slice(1).join("; ")}`;
  },
});

interface Seated {
  partyId: string;
  tabId: string;
  revision: number;
}

interface DraftAnswer {
  id: string;
  partyId: string;
  billId: string;
  ownerId: string;
  ownerName: string;
  revision: number;
  lines: {
    id: string;
    menuItemId: string;
    quantity: string;
    custom?: { name: string; unitPriceGross: string; productId: string };
  }[];
}

async function seated(): Promise<Seated> {
  const { id: tableId } = await inTx(venue, (tx) =>
    createTable(tx, { label: `D-${randomUUID().slice(0, 8)}`, zoneId: venue.zoneId }),
  );
  const seat = await send(venue.app, venue.cookie, "POST", `/api/tables/${tableId}/seat`, {});
  expect(seat.status).toBe(200);
  return seat.json as unknown as Seated;
}

/** Anna, the venue's staff session. */
async function anna(method: string, path: string, body?: unknown) {
  return send(venue.app, venue.cookie, method, path, await draftBody(method, path, body));
}

async function admin(method: string, path: string, body?: unknown) {
  return send(venue.app, adminCookie, method, path, await draftBody(method, path, body));
}

async function draftBody(method: string, path: string, body: unknown) {
  if (
    path.endsWith("/take-over") &&
    body !== null &&
    typeof body === "object" &&
    !Array.isArray(body)
  )
    body = { submissionId: randomUUID(), ...body };
  return observedDraftCommandBody(venue.db, method, path, body);
}
async function anotherBill(partyId: string): Promise<string> {
  const billId = randomUUID();
  await inTx(venue, (tx) =>
    createOpenOrder(tx, venue.cfg, billId, [], "", { partyId, existingService: true }),
  );
  return billId;
}
const dish = (name: string, quantity = "1") => ({ menuItemId: venue.offerFor(name), quantity });

/** A new draft of the caller's on the party, holding the lines. */
async function newDraft(
  caller: typeof anna,
  partyId: string,
  lines: ReturnType<typeof dish>[],
  billId?: string,
): Promise<DraftAnswer> {
  const saved = await caller("PUT", `/api/parties/${partyId}/drafts`, {
    billId: billId ?? (await openBillOf(partyId)),
    draftId: null,
    revision: 0,
    lines,
  });
  expect(saved.status).toBe(200);
  return saved.json.draft as unknown as DraftAnswer;
}

async function revisionOf(partyId: string): Promise<number> {
  const [row] = await inTx(venue, (tx) =>
    tx.select({ revision: parties.revision }).from(parties).where(eq(parties.id, partyId)),
  );
  return row!.revision;
}

async function submitBody(partyId: string, draft: DraftAnswer, lineIds = draft.lines) {
  return {
    dining: "eat_in",
    submissionId: randomUUID(),
    draftRevision: draft.revision,
    expectedPartyRevision: await revisionOf(partyId),
    allergy: { party: { answer: "none", guests: [] }, ticks: [] },
    groups: [{ lineIds: lineIds.map((line) => line.id), release: "fire" }],
  };
}

/** Every row of every table in the venue database, so a refusal can be shown to write none. */
async function snapshot() {
  return inTx(venue, async (tx) => {
    const tables = await tx.all<{ name: string }>(
      sql`select name from sqlite_master where type = 'table' order by name`,
    );
    const rows: Record<string, unknown[]> = {};
    for (const { name } of tables) {
      rows[name] = await tx.all(sql`select * from ${sql.identifier(name)} order by rowid`);
    }
    return rows;
  });
}

async function lineNames(billId: string): Promise<string[]> {
  const rows = await inTx(venue, (tx) =>
    tx
      .select({ name: workingOrderLines.name })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(asc(workingOrderLines.lineNo)),
  );
  return rows.map((row) => row.name);
}

async function openBillOf(partyId: string): Promise<string | null> {
  return inTx(venue, (tx) => firstOpenBillOf(tx, partyId));
}

function refusal(code: string, params?: Record<string, unknown>) {
  return params === undefined ? expect.objectContaining({ code }) : { code, params };
}

describe("draft metadata for closing a joined party", () => {
  it("includes retained bill versions from its closed family without acquiring an editor", async () => {
    const current = await seated();
    const historical = await seated();
    const unrelated = await seated();
    await inTx(venue, async (tx) => {
      await tx
        .update(workingOrders)
        .set({ editorId: null, editorVersion: 6 })
        .where(eq(workingOrders.id, historical.tabId));
      await tx
        .update(workingOrders)
        .set({ status: "abandoned" })
        .where(eq(workingOrders.id, historical.tabId));
      await tx
        .update(parties)
        .set({
          state: "closed",
          closedAt: "2026-10-18T00:00:00.000Z",
          mergedIntoPartyId: current.partyId,
        })
        .where(eq(parties.id, historical.partyId));
    });
    const before = await snapshot();
    const read = await anna("GET", `/api/parties/${current.partyId}/drafts`);
    expect(read.status).toBe(200);
    expect(read.json).toEqual({
      drafts: [],
      billEdits: expect.arrayContaining([
        {
          billId: current.tabId,
          editorId: null,
          editorName: null,
          editorVersion: 0,
          draftId: null,
          draftRevision: null,
        },
        {
          billId: historical.tabId,
          editorId: null,
          editorName: null,
          editorVersion: 6,
          draftId: null,
          draftRevision: null,
        },
      ]),
    });
    const edits = read.json.billEdits as unknown as { billId: string }[];
    expect(edits).toHaveLength(2);
    expect(edits.map((edit) => edit.billId)).not.toContain(unrelated.tabId);
    expect(await snapshot()).toEqual(before);
  });
});

describe("GET /api/parties/:id/drafts", () => {
  it("returns the empty bill's editing state without acquiring it or recording activity", async () => {
    const party = await seated();
    await inTx(venue, (tx) =>
      tx
        .update(devices)
        .set({ lastSeenAt: "2020-01-01T00:00:00.000Z" })
        .where(eq(devices.id, venue.deviceId)),
    );
    const before = await snapshot();
    const read = await anna("GET", `/api/parties/${party.partyId}/drafts`);
    expect(read.status).toBe(200);
    expect(await snapshot()).toEqual(before);
    expect(read.json).toEqual({
      drafts: [],
      billEdits: [
        {
          billId: party.tabId,
          editorId: null,
          editorName: null,
          editorVersion: 0,
          draftId: null,
          draftRevision: null,
        },
      ],
    });
    expect((await anna("GET", `/api/parties/${party.partyId.toUpperCase()}/drafts`)).json).toEqual(
      read.json,
    );
    expect(await snapshot()).toEqual(before);
  });

  it("returns separate editors and empty bills in bill order, excluding another party", async () => {
    const party = await seated();
    const foreign = await seated();
    const [main] = await inTx(venue, (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, party.tabId)),
    );
    const secondId = "eeeeeeee-0000-4000-8000-000000000002";
    const emptyId = "dddddddd-0000-4000-8000-000000000003";
    await inTx(venue, async (tx) => {
      await seedWorkingOrder(tx, {
        id: emptyId,
        source: "dashboard",
        partyId: party.partyId,
        orderNumber: main!.orderNumber + 3,
        openedAt: main!.openedAt,
      });
      await seedWorkingOrder(tx, {
        id: secondId,
        source: "dashboard",
        partyId: party.partyId,
        orderNumber: main!.orderNumber + 2,
        openedAt: main!.openedAt,
      });
    });
    const first = await newDraft(anna, party.partyId, [dish("Small beer")]);
    const saved = await admin("PUT", `/api/parties/${party.partyId}/drafts`, {
      billId: secondId,
      draftId: null,
      revision: 0,
      lines: [dish("Octopus")],
    });
    expect(saved.status).toBe(200);
    const second = saved.json.draft as unknown as DraftAnswer;
    await newDraft(admin, foreign.partyId, [dish("Small beer")]);
    await inTx(venue, async (tx) => {
      for (const { billId, ...row } of [
        { billId: secondId, editorId: venue.adminId, editorVersion: 8 },
        { billId: party.tabId, editorId: venue.operatorId, editorVersion: 3 },
        { billId: foreign.tabId, editorId: venue.adminId, editorVersion: 12 },
      ])
        await tx.update(workingOrders).set(row).where(eq(workingOrders.id, billId));
    });
    const before = await snapshot();
    const read = await anna("GET", `/api/parties/${party.partyId}/drafts`);
    expect(read.status).toBe(200);
    const { drafts, billEdits } = read.json as unknown as {
      drafts: DraftAnswer[];
      billEdits: unknown[];
    };
    expect([...drafts].sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      [first, second].sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(billEdits).toEqual([
      {
        billId: party.tabId,
        editorId: venue.operatorId,
        editorName: "Anna",
        editorVersion: 3,
        draftId: first.id,
        draftRevision: first.revision,
      },
      {
        billId: secondId,
        editorId: venue.adminId,
        editorName: "Administrator",
        editorVersion: 8,
        draftId: second.id,
        draftRevision: second.revision,
      },
      {
        billId: emptyId,
        editorId: null,
        editorName: null,
        editorVersion: 0,
        draftId: null,
        draftRevision: null,
      },
    ]);
    expect(await snapshot()).toEqual(before);
  });

  it("retains a released version without creating rows", async () => {
    const party = await seated();
    await inTx(venue, (tx) =>
      tx.update(workingOrders).set({ editorVersion: 9 }).where(eq(workingOrders.id, party.tabId)),
    );
    const before = await snapshot();
    const read = await anna("GET", `/api/parties/${party.partyId}/drafts`);
    expect(read.status).toBe(200);
    expect(read.json).toEqual({
      drafts: [],
      billEdits: [
        {
          billId: party.tabId,
          editorId: null,
          editorName: null,
          editorVersion: 9,
          draftId: null,
          draftRevision: null,
        },
      ],
    });
    expect(await snapshot()).toEqual(before);
  });

  it("requires the current session before revealing bill editor facts", async () => {
    const party = await seated();
    const read = await send(venue.app, "", "GET", `/api/parties/${party.partyId}/drafts`);
    expect(read.status).toBe(401);
    expect(read.json).toEqual({ code: "session.required", params: {} });
  });

  it("answers every open draft on the party, each person's, with the owner's name", async () => {
    const party = await seated();
    const annas = await newDraft(anna, party.partyId, [dish("Small beer", "2")]);
    const admins = await newDraft(
      admin,
      party.partyId,
      [dish("Octopus")],
      await anotherBill(party.partyId),
    );

    const read = await anna("GET", `/api/parties/${party.partyId}/drafts`);
    const upper = await anna("GET", `/api/parties/${party.partyId.toUpperCase()}/drafts`);

    expect(read.status).toBe(200);
    const { drafts } = read.json as unknown as { drafts: DraftAnswer[] };
    expect([...drafts].sort((a, b) => a.ownerName.localeCompare(b.ownerName))).toEqual([
      admins,
      annas,
    ]);
    expect(annas).toMatchObject({ ownerId: venue.operatorId, ownerName: "Anna" });
    expect(admins).toMatchObject({ ownerId: venue.adminId, ownerName: "Administrator" });
    expect(upper).toEqual(read);
  });

  it("refuses 409 party.not_open for an id that is not one", async () => {
    const refused = await anna("GET", "/api/parties/not-a-uuid/drafts");

    expect(refused.status).toBe(409);
    expect(refused.json).toEqual(refusal("party.not_open", { partyId: "not-a-uuid" }));
  });
});

describe("PUT /api/parties/:id/drafts", () => {
  it("returns the bill supplied by the till and refuses another party's bill", async () => {
    const party = await seated();
    const other = await seated();
    const first = await anna("PUT", `/api/parties/${party.partyId}/drafts`, {
      billId: party.tabId.toUpperCase(),
      draftId: null,
      revision: 0,
      lines: [dish("Small beer")],
    });
    expect(first.status).toBe(200);
    expect(first.json.draft).toMatchObject({ partyId: party.partyId, billId: party.tabId });
    const foreign = await anna("PUT", `/api/parties/${party.partyId}/drafts`, {
      billId: other.tabId,
      draftId: null,
      revision: 0,
      lines: [dish("Octopus")],
    });
    expect(foreign.status).toBe(409);
    expect(foreign.json).toEqual(refusal("bill.other_party", { workingOrderId: other.tabId }));
    const read = await anna("GET", `/api/parties/${party.partyId}/drafts`);
    expect(read.json).toEqual({ drafts: [first.json.draft], billEdits: expect.any(Array) });
  });

  describe.each(["joinGroupId", "afterGroupId"] as const)("stored %s target", (field) => {
    it.each(["foreign", "missing", "fired", "removed"] as const)(
      "refuses %s without changing any venue row",
      async (state) => {
        const party = await seated();
        const foreign = await seated();
        const groupId = randomUUID();
        if (state !== "missing") {
          await inTx(venue, (tx) =>
            tx.insert(orderGroups).values({
              id: groupId,
              partyId: state === "foreign" ? foreign.partyId : party.partyId,
              position: 1,
              state: state === "foreign" ? "held" : state,
              firedAt: state === "fired" ? "2026-10-17T00:00:00.000Z" : null,
              submittedBy: venue.operatorId,
            }),
          );
        }
        const draft = await newDraft(anna, party.partyId, [dish("Octopus")]);
        const before = await snapshot();
        const answer = await anna("PUT", `/api/parties/${party.partyId}/drafts`, {
          billId: await openBillOf(party.partyId),
          draftId: draft.id,
          revision: draft.revision,
          lines: [
            { ...dish("Small beer"), slot: field === "afterGroupId" ? 1 : 0, [field]: groupId },
          ],
        });
        expect(answer.status).toBe(state === "foreign" || state === "missing" ? 400 : 409);
        expect(answer.json).toEqual(
          refusal(
            state === "foreign" || state === "missing" ? "group.not_found" : "group.not_held",
            { groupId },
          ),
        );
        expect(await snapshot()).toEqual(before);
      },
    );
  });

  it("returns saved placement on every line through PUT, GET, resave and takeover", async () => {
    const party = await seated();
    const groupId = randomUUID();
    await inTx(venue, (tx) =>
      tx.insert(orderGroups).values({
        id: groupId,
        partyId: party.partyId,
        position: 1,
        state: "held",
        submittedBy: venue.operatorId,
      }),
    );
    const places = [
      { slot: 0, joinGroupId: null, afterGroupId: null },
      { slot: 2, joinGroupId: null, afterGroupId: null },
      { slot: 0, joinGroupId: groupId, afterGroupId: null },
      { slot: 3, joinGroupId: null, afterGroupId: groupId },
    ];
    const saved = await anna("PUT", `/api/parties/${party.partyId}/drafts`, {
      billId: await openBillOf(party.partyId),
      draftId: null,
      revision: 0,
      lines: places.map((place, index) => ({
        ...dish("Small beer"),
        quantity: ["2", "0.375", "1", "1"][index],
        ...place,
      })),
    });
    expect(saved.status).toBe(200);
    const draft = saved.json.draft as unknown as DraftAnswer;
    expect(draft.lines).toMatchObject(places);
    expect(draft.lines).toHaveLength(4);
    expect(draft.lines.map((line) => line.quantity)).toEqual(["2.000", "0.375", "1.000", "1.000"]);
    const again = await anna("PUT", `/api/parties/${party.partyId}/drafts`, {
      billId: await openBillOf(party.partyId),
      draftId: draft.id,
      revision: draft.revision,
      lines: draft.lines,
    });
    expect(again.status).toBe(200);
    const reread = await anna("GET", `/api/parties/${party.partyId}/drafts`);
    expect(reread.status).toBe(200);
    expect(reread.json).toEqual({ drafts: [again.json.draft], billEdits: expect.any(Array) });
    expect((again.json.draft as unknown as DraftAnswer).lines).toMatchObject(places);
    const taken = await admin(
      "POST",
      `/api/parties/${party.partyId}/drafts/${draft.id}/take-over`,
      {
        revision: (again.json.draft as unknown as DraftAnswer).revision,
      },
    );
    expect(taken.status).toBe(200);
    expect((taken.json.draft as unknown as DraftAnswer).lines).toMatchObject(places);
  });

  it.each([
    [{ slot: null }, "lines.0.slot"],
    [{ slot: -1 }, "lines.0.slot"],
    [{ joinGroupId: "held" }, "lines.0.joinGroupId"],
    [{ slot: 1, joinGroupId: "aaaaaaaa-0000-4000-8000-000000000001" }, "lines.0.slot"],
    [{ afterGroupId: "aaaaaaaa-0000-4000-8000-000000000001" }, "lines.0.afterGroupId"],
  ] as const)("refuses malformed placement %j as 400 naming %s", async (place, field) => {
    const party = await seated();
    const draft = await newDraft(anna, party.partyId, [dish("Octopus")]);
    const before = await snapshot();
    const answer = await anna("PUT", `/api/parties/${party.partyId}/drafts`, {
      billId: await openBillOf(party.partyId),
      draftId: draft.id,
      revision: draft.revision,
      lines: [{ ...dish("Small beer"), ...place }],
    });
    expect(answer.status).toBe(400);
    expect(answer.json).toEqual(refusal("management.request_invalid", { field }));
    expect(await snapshot()).toEqual(before);
  });

  it("keeps a chosen station through re-minting and keeps identical dishes at different stations apart", async () => {
    const party = await seated();
    const [bar] = await inTx(venue, (tx) =>
      tx
        .insert(kitchenStations)
        .values({
          name: `Upstairs bar ${randomUUID()}`,
        })
        .returning({ id: kitchenStations.id }),
    );
    const saved = await anna("PUT", `/api/parties/${party.partyId}/drafts`, {
      billId: await openBillOf(party.partyId),
      draftId: null,
      revision: 0,
      lines: [{ ...dish("Small beer"), makeAt: bar!.id }, dish("Small beer")],
    });
    expect(saved.status).toBe(200);
    const answer = saved.json.draft as { id: string; lines: { makeAt: string | null }[] };
    expect(answer.lines.map((line) => line.makeAt)).toEqual([bar!.id, null]);
    const stored = await inTx(venue, (tx) =>
      tx
        .select({ makeAt: orderDraftLines.makeAtStationId })
        .from(orderDraftLines)
        .where(eq(orderDraftLines.draftId, answer.id)),
    );
    expect(stored.map((line) => line.makeAt)).toEqual([bar!.id, null]);
  });

  it("keeps a draft saveable after its already chosen station is switched off", async () => {
    const party = await seated();
    const [bar] = await inTx(venue, (tx) =>
      tx
        .insert(kitchenStations)
        .values({
          name: `Closing bar ${randomUUID()}`,
        })
        .returning({ id: kitchenStations.id }),
    );
    const first = await anna("PUT", `/api/parties/${party.partyId}/drafts`, {
      billId: await openBillOf(party.partyId),
      draftId: null,
      revision: 0,
      lines: [{ ...dish("Small beer"), makeAt: bar!.id }],
    });
    expect(first.status).toBe(200);
    const draft = first.json.draft as unknown as DraftAnswer;
    await inTx(venue, (tx) =>
      tx.update(kitchenStations).set({ active: false }).where(eq(kitchenStations.id, bar!.id)),
    );
    const second = await anna("PUT", `/api/parties/${party.partyId}/drafts`, {
      billId: await openBillOf(party.partyId),
      draftId: draft.id,
      revision: draft.revision,
      lines: [{ ...dish("Small beer"), quantity: "2", makeAt: bar!.id }],
    });
    expect(second.status).toBe(200);
    expect(second.json.draft).toMatchObject({ lines: [{ quantity: "2.000", makeAt: bar!.id }] });
    const updated = second.json.draft as unknown as DraftAnswer;
    const newChoice = await anna("PUT", `/api/parties/${party.partyId}/drafts`, {
      billId: await openBillOf(party.partyId),
      draftId: draft.id,
      revision: updated.revision,
      lines: [
        { ...dish("Small beer"), quantity: "2", makeAt: bar!.id },
        { ...dish(TORTE), makeAt: bar!.id },
      ],
    });
    expect(newChoice.status).toBe(409);
    expect(newChoice.json).toMatchObject({
      code: "route.station_inactive",
      params: { stationId: bar!.id },
    });
  });

  it("refuses 409 session.person_not_signed_in for a new order saved for someone else, writing nothing", async () => {
    const party = await seated();
    const billId = (await openBillOf(party.partyId))!;
    const before = await snapshot();

    const refused = await send(
      venue.app,
      adminCookie,
      "PUT",
      `/api/parties/${party.partyId}/drafts`,
      {
        billId,
        draftId: null,
        revision: 0,
        lines: [dish("Octopus")],
        expectedEdit: { billId, editorVersion: 0, draftId: null, draftRevision: null },
      },
      { [PERSON_HEADER]: venue.operatorId },
    );

    expect(refused.status).toBe(409);
    expect(refused.json).toEqual(
      refusal("session.person_not_signed_in", { personId: venue.operatorId }),
    );
    expect(await snapshot()).toEqual(before);
  });

  it("refuses 409 session.person_not_signed_in for an empty save for someone else", async () => {
    const party = await seated();
    const billId = (await openBillOf(party.partyId))!;
    const before = await snapshot();

    const refused = await send(
      venue.app,
      adminCookie,
      "PUT",
      `/api/parties/${party.partyId}/drafts`,
      {
        billId,
        draftId: null,
        revision: 0,
        lines: [],
        expectedEdit: { billId, editorVersion: 0, draftId: null, draftRevision: null },
      },
      { [PERSON_HEADER]: venue.operatorId },
    );

    expect(refused.status).toBe(409);
    expect(refused.json).toEqual(
      refusal("session.person_not_signed_in", { personId: venue.operatorId }),
    );
    expect(await snapshot()).toEqual(before);
  });

  it("still saves the signed-in person's own new order, whatever case the id is written in", async () => {
    const party = await seated();
    const billId = (await openBillOf(party.partyId))!;

    const saved = await send(
      venue.app,
      venue.cookie,
      "PUT",
      `/api/parties/${party.partyId}/drafts`,
      {
        billId,
        draftId: null,
        revision: 0,
        lines: [dish("Octopus")],
        expectedEdit: { billId, editorVersion: 0, draftId: null, draftRevision: null },
      },
      { [PERSON_HEADER]: venue.operatorId.toUpperCase() },
    );

    expect(saved.status).toBe(200);
    expect(saved.json.draft).toMatchObject({ ownerId: venue.operatorId });
  });

  it("saves a draft whose body names nobody when the header names the session's person", async () => {
    const party = await seated();
    const billId = (await openBillOf(party.partyId))!;

    const saved = await send(
      venue.app,
      venue.cookie,
      "PUT",
      `/api/parties/${party.partyId}/drafts`,
      {
        billId,
        draftId: null,
        revision: 0,
        lines: [dish("Octopus")],
        expectedEdit: { billId, editorVersion: 0, draftId: null, draftRevision: null },
      },
      { [PERSON_HEADER]: venue.operatorId },
    );

    expect(saved.status).toBe(200);
    expect(saved.json.draft).toMatchObject({ ownerId: venue.operatorId });
  });

  it("saves the session's person's draft, whatever operatorId the body carries", async () => {
    const party = await seated();

    const saved = await anna("PUT", `/api/parties/${party.partyId}/drafts`, {
      billId: await openBillOf(party.partyId),
      draftId: null,
      revision: 0,
      operatorId: venue.adminId,
      lines: [dish(TORTE)],
    });

    expect(saved.status).toBe(200);
    expect(saved.json.draft).toMatchObject({
      partyId: party.partyId,
      ownerId: venue.operatorId,
      revision: 0,
      lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1.000", unavailable: false }],
    });
  });

  it("refuses 409 draft.taken_over for a save or a submit by someone other than the owner, writing nothing", async () => {
    const party = await seated();
    const annas = await newDraft(anna, party.partyId, [dish("Small beer")]);
    const before = await snapshot();
    const taken = refusal("draft.taken_over", {
      billId: party.tabId,
      edit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
      draftId: annas.id,
      ownerId: venue.operatorId,
      ownerName: "Anna",
    });

    const saved = await admin("PUT", `/api/parties/${party.partyId}/drafts`, {
      billId: await openBillOf(party.partyId),
      draftId: annas.id,
      revision: annas.revision,
      operatorId: venue.operatorId,
      lines: [dish("Octopus")],
    });
    const submitted = await admin(
      "POST",
      `/api/parties/${party.partyId}/drafts/${annas.id}/submit`,
      {
        ...(await submitBody(party.partyId, annas)),
        operatorId: venue.operatorId,
      },
    );

    expect(saved.status).toBe(409);
    expect(saved.json).toEqual(taken);
    expect(submitted.status).toBe(409);
    expect(submitted.json).toEqual(taken);
    expect(await snapshot()).toEqual(before);
  });
});

describe("custom items at a table", () => {
  async function basket() {
    const { partyId } = await seated();
    const draft = await newDraft(anna, partyId, [dish(TORTE)]);
    const url = `/api/parties/${partyId}/drafts`;
    const billId = draft.billId;
    async function add(name: string, unitPriceGross: string, makeAt: string | null = null) {
      const body = {
        billId,
        submissionId: randomUUID(),
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
        custom: { name, unitPriceGross, takeawayRateBp: null },
        makeAt,
      };
      const post = (approval = true) =>
        anna(
          "POST",
          url + "/custom-item",
          approval
            ? {
                ...body,
                customItemApproval: { override: { personId: venue.adminId, pin: "1234" } },
              }
            : body,
        );
      return post;
    }
    return { partyId, billId, draft, url, add };
  }

  it("keeps an empty menu ID out of the parked order placement parser", () => {
    expect(() => parseDraftLines([{ menuItemId: "", quantity: "1" }])).toThrow(
      expect.objectContaining({
        code: "management.request_invalid",
        params: { field: "lines.0.menuItemId" },
      }),
    );
  });

  it("refuses fractional custom items in both the quote and the save", async () => {
    const { partyId, billId, url, add } = await basket();
    const accepted = await (await add("Flowers", "5.00"))();
    const draft = accepted.json.draft as DraftAnswer;
    const lines = [{ id: draft.lines[1]!.id, menuItemId: "", quantity: "0.5" }];
    const refusal = {
      status: 400,
      json: { code: "management.request_invalid", params: { field: "quantity" } },
    };
    expect(
      await anna("POST", `/api/parties/${partyId}/bills/${billId}/draft-preview`, { lines }),
    ).toMatchObject(refusal);
    expect(
      await anna("PUT", url, { billId, draftId: draft.id, revision: draft.revision, lines }),
    ).toMatchObject(refusal);
  });

  it("keeps a custom item out of a bill with a different dining choice", async () => {
    const { partyId, billId, url, add } = await basket();
    const accepted = await (await add("Flowers", "5.00"))();
    const draft = accepted.json.draft as DraftAnswer;
    const target = randomUUID();
    await inTx(venue, async (tx) => {
      await createOpenOrder(tx, venue.cfg, target, [], null, {
        partyId,
        existingService: true,
        copyServiceContextFrom: billId,
      });
      await setDining(tx, target, "takeaway");
    });
    const move = async () =>
      anna("POST", url + "/" + draft.id + "/split", {
        expectedPartyRevision: await revisionOf(partyId),
        submissionId: randomUUID(),
        expectedEdit: accepted.json.edit,
        destinationEdit: await inTx(venue, (tx) => readBillEditState(tx, target)),
        lineIds: [draft.lines[1]!.id],
      });
    const moved = await move();
    expect(moved.json).toMatchObject({
      code: "order.dining_differs",
      params: { fromOrderId: billId, toOrderId: target },
    });
    await inTx(venue, (tx) => setDining(tx, target, "eat_in"));
    const allowed = await move();
    expect(allowed.status, JSON.stringify(allowed.json)).toBe(200);
    const original = draft.lines[1]!.custom;
    expect(original).toMatchObject({
      name: "Flowers",
      unitPriceGross: "5.00",
      productId: expect.any(String),
    });
    expect((await anna("GET", url)).json.drafts).toContainEqual(
      expect.objectContaining({
        billId: target,
        lines: [expect.objectContaining({ custom: original })],
      }),
    );
  });

  it("requires permission and records each approved Add once across retries, edits and Send", async () => {
    const { partyId, billId, draft, url, add } = await basket();
    const first = await add("Minimum spend", "20.00");
    expect(await first(false)).toMatchObject({
      status: 403,
      json: { code: "authorization.not_permitted" },
    });
    const accepted = await first();
    expect(accepted.status, JSON.stringify(accepted.json)).toBe(200);
    expect(await first(false)).toMatchObject({ status: 200, json: accepted.json });
    const second = await (await add("Flowers", "5.00"))();
    expect(second.status).toBe(200);
    const saved = second.json.draft as DraftAnswer;
    const course = await inTx(venue, (tx) => createCourse(tx, { name: "After dinner" }));
    const lines = saved.lines.map(({ id, menuItemId, quantity }, index) => ({
      id,
      menuItemId,
      quantity,
      courseId: index === 2 ? course.id : null,
    }));
    const edit = await anna("PUT", url, {
      billId,
      draftId: draft.id,
      revision: saved.revision,
      lines,
    });
    expect(edit.status, JSON.stringify(edit.json)).toBe(200);
    const current = edit.json.draft as DraftAnswer;
    expect((await anna("GET", url)).json).toMatchObject({
      drafts: [
        {
          lines: [
            { menuItemId: venue.offerFor(TORTE) },
            { custom: { name: "Minimum spend", unitPriceGross: "20.00" }, unavailable: false },
            { custom: { name: "Flowers", unitPriceGross: "5.00" }, unavailable: false },
          ],
        },
      ],
    });
    const preview = await anna("POST", `/api/parties/${partyId}/bills/${billId}/draft-preview`, {
      lines,
    });
    expect(preview.json).toMatchObject({
      lines: [
        { draftLineId: lines[0]!.id },
        { draftLineId: lines[1]!.id, charge: "20.00" },
        { draftLineId: lines[2]!.id, charge: "5.00" },
      ],
    });
    const sent = await anna(
      "POST",
      url + "/" + draft.id + "/submit",
      await submitBody(partyId, current),
    );
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    expect(
      venue.db
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, billId))
        .orderBy(workingOrderLines.lineNo)
        .all(),
    ).toMatchObject([
      { name: TORTE },
      { name: "Minimum spend", unitPriceGross: 2000 },
      { name: "Flowers", unitPriceGross: 500, courseId: course.id },
    ]);
    expect(
      venue.db
        .select()
        .from(activityLog)
        .where(eq(activityLog.kind, "order.custom_item_added"))
        .all()
        .filter((row) => row.subjectId === billId),
    ).toMatchObject(
      lines.slice(1).map(({ id }) => ({
        personId: venue.operatorId,
        data: { authorizedBy: venue.adminId, lineId: id },
      })),
    );
  });

  it("shows the typed name and unknown allergens before sending", async () => {
    const { partyId, add } = await basket();
    expect((await (await add("Flowers", "5.00"))()).status).toBe(200);
    const view = await inTx(venue, (tx) => readPartyAllergyView(tx, partyId));
    expect(view.dishes).toMatchObject([{ name: TORTE }, { name: "Flowers", allergens: null }]);
  });

  it("sends two cakes with their note to the chosen station and only cancels before service", async () => {
    const { partyId, billId, url, add } = await basket();
    const [bar] = await venue.db
      .insert(kitchenStations)
      .values({ name: "Bar " + randomUUID() })
      .returning();
    const saved = (await (await add("Cake", "8.00", bar!.id))()).json.draft as DraftAnswer;
    const edit = await anna("PUT", url, {
      billId,
      draftId: saved.id,
      revision: saved.revision,
      lines: saved.lines.map(({ id, menuItemId, quantity }) =>
        menuItemId === ""
          ? { id, menuItemId, quantity: "2", note: "Candles", makeAt: bar!.id }
          : { id, menuItemId, quantity },
      ),
    });
    expect(edit.status, JSON.stringify(edit.json)).toBe(200);
    const sent = await anna(
      "POST",
      url + "/" + saved.id + "/submit",
      await submitBody(partyId, edit.json.draft as DraftAnswer),
    );
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    const cakes = venue.db
      .select({
        lineNo: workingOrderLines.lineNo,
        name: workingOrderLines.name,
        note: ticketItems.note,
        quantity: ticketItems.quantity,
      })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(eq(ticketItems.stationId, bar!.id))
      .orderBy(workingOrderLines.lineNo)
      .all();
    expect(cakes).toMatchObject([
      { name: "Cake", note: "Candles", quantity: 1000 },
      { name: "Cake", note: "Candles", quantity: 1000 },
    ]);
    const total = async () =>
      Number((await getBillBalance(venue, billId, { now: new Date() })).total);
    const before = await total();
    const discounted = await settledBillSteps(() => venue).discountDish(billId, "Cake", "1.00");
    expect(discounted.status, JSON.stringify(discounted.json)).toBe(200);
    expect(await total()).toBe(before - 1);
    const reasonId = await inTx(venue, cancelReasonId);
    const cancel = (line: number) =>
      cancelItemHttp(venue.db, venue.app, venue.cookie, billId, line, "1", {
        reasonId,
        approver: { personId: venue.adminId, pin: "1234" },
      });
    expect(await cancel(cakes[1]!.lineNo)).toMatchObject({ status: 200 });
    expect(await total()).toBe(before - 9);
    await inTx(venue, (tx) => serveLine(tx, venue.cfg, billId, cakes[0]!.lineNo));
    expect(await cancel(cakes[0]!.lineNo)).toMatchObject({
      json: { code: "ticket.already_served" },
    });
  });

  it("names a custom item at a closed station and skips one sent nowhere", async () => {
    const { partyId, draft, add } = await basket();
    const [bar] = await venue.db
      .insert(kitchenStations)
      .values({ name: "Bar " + randomUUID() })
      .returning();
    const [pastry] = await venue.db
      .insert(kitchenStations)
      .values({ name: "Pastry " + randomUUID() })
      .returning();
    expect((await (await add("Flowers", "5.00"))()).status).toBe(200);
    const result = await (await add("Cake", "8.00", pastry!.id))();
    expect(result.status).toBe(200);
    const saved = result.json.draft as DraftAnswer;
    await inTx(venue, (tx) => deleteStation(tx, pastry!.id));
    const cell = { row: { kind: "all" as const }, zoneId: venue.zoneId };
    const fallback = eq(kitchenStations.isDefault, true);
    await inTx(venue, async (tx) => {
      await setRoutingCell(tx, cell, { kind: "station", stationId: bar!.id });
      await setStationToday(tx, bar!.id, { to: null }, new Date(), await seedActivityActor(tx));
      await tx.update(kitchenStations).set({ active: false }).where(fallback);
    });
    try {
      const answer = await anna("POST", "/api/dead-ends/draft", {
        partyId,
        draftId: draft.id,
        lineIds: saved.lines.slice(1).map((l) => l.id),
      });
      expect(answer.json).toMatchObject({ deadEnds: [{ name: "Cake", stationId: bar!.id }] });
      expect(
        venue.db
          .select()
          .from(orderDraftLines)
          .where(eq(orderDraftLines.id, saved.lines[2]!.id))
          .get()?.makeAtStationId,
      ).toBe(pastry!.id);
    } finally {
      await inTx(venue, async (tx) => {
        await tx.update(kitchenStations).set({ active: true }).where(fallback);
        await clearRoutingCell(tx, cell);
      });
    }
  });

  it("names the unsent custom item at day close without charging it", async () => {
    const { billId, add } = await basket();
    expect((await (await add("Flowers", "5.00"))()).status).toBe(200);
    expect(await inTx(venue, (tx) => discardDayCloseDraft(tx, billId))).toMatchObject([
      { name: TORTE },
      { name: "Flowers", total: null },
    ]);
  });
});

describe("POST /api/dead-ends/draft", () => {
  it.each([
    ["no draft", () => randomUUID()],
    ["a malformed draft id", () => "draft-1"],
  ])("answers 400 draft.not_found for a body naming %s", async (_label, draftIdOf) => {
    const party = await seated();
    const draftId = draftIdOf();
    const answer = await anna("POST", "/api/dead-ends/draft", {
      partyId: party.partyId,
      draftId,
      lineIds: [],
    });
    expect(answer.status).toBe(400);
    expect(answer.json).toEqual(refusal("draft.not_found", { draftId }));
  });
  it("answers a selected draft line with the closed station and current station choices", async () => {
    const party = await seated();
    const fish = await inTx(venue, async (tx) => {
      const product = await createProduct(tx, {
        name: "Fresh fish",
        categoryId: null,
        customerName: { es: "Customer fish" },
        kitchenName: "Kitchen fish",
        pricingUnit: "weight",
        unitPrice: "12.00",
      });
      const offers = await offerProducts(tx, { zone: "tables", productIds: [product.id] });
      return { id: product.id, menuItemId: offers.offerFor(product.id) };
    });
    const draft = await newDraft(anna, party.partyId, [
      { menuItemId: fish.menuItemId, quantity: "1" },
    ]);
    const [bar] = await inTx(venue, (tx) =>
      tx
        .insert(kitchenStations)
        .values({
          name: `Upstairs bar ${randomUUID()}`,
        })
        .returning({ id: kitchenStations.id, name: kitchenStations.name }),
    );
    await inTx(venue, async (tx) => {
      await setRoutingCell(
        tx,
        { row: { kind: "product", productId: fish.id }, zoneId: null },
        { kind: "station", stationId: bar!.id },
      );
      await setStationToday(tx, bar!.id, { to: null }, new Date(), await seedActivityActor(tx));
    });
    const [defaultStation] = await inTx(venue, (tx) =>
      tx
        .select({ id: kitchenStations.id })
        .from(kitchenStations)
        .where(eq(kitchenStations.isDefault, true)),
    );
    await inTx(venue, (tx) =>
      tx
        .update(kitchenStations)
        .set({ active: false })
        .where(eq(kitchenStations.id, defaultStation!.id)),
    );
    try {
      const response = await anna("POST", "/api/dead-ends/draft", {
        partyId: party.partyId,
        draftId: draft.id,
        lineIds: [draft.lines[0]!.id],
      });
      expect(response.status).toBe(200);
      expect(response.json).toMatchObject({
        sends: true,
        deadEnds: [
          {
            key: draft.lines[0]!.id,
            name: "Fresh fish",
            unitName: { es: "kg" },
            quantity: "1.000",
            stationId: bar!.id,
            stationName: bar!.name,
            why: "closed",
          },
        ],
        stations: expect.arrayContaining([{ id: bar!.id, name: bar!.name, open: false }]),
      });
    } finally {
      await inTx(venue, async (tx) => {
        await clearRoutingCell(tx, {
          row: { kind: "product", productId: fish.id },
          zoneId: null,
        });
        await setStationToday(tx, bar!.id, null, new Date(), await seedActivityActor(tx));
      });
      await inTx(venue, (tx) =>
        tx
          .update(kitchenStations)
          .set({ active: true })
          .where(eq(kitchenStations.id, defaultStation!.id)),
      );
    }
  });
});

describe("a draft's chosen station at submission", () => {
  it("sends a dish to its chosen active station after that station closes, and refuses it without a choice", async () => {
    const party = await seated();
    const [bar] = await inTx(venue, (tx) =>
      tx
        .insert(kitchenStations)
        .values({
          name: `Draft bar ${randomUUID()}`,
        })
        .returning({ id: kitchenStations.id }),
    );
    const [beer] = await inTx(venue, (tx) =>
      tx.select({ id: products.id }).from(products).where(eq(products.name, "Small beer")),
    );
    await inTx(venue, async (tx) => {
      await setRoutingCell(
        tx,
        { row: { kind: "product", productId: beer!.id }, zoneId: null },
        { kind: "station", stationId: bar!.id },
      );
      await setStationToday(tx, bar!.id, { to: null }, new Date(), await seedActivityActor(tx));
    });
    const chosen = await anna("PUT", `/api/parties/${party.partyId}/drafts`, {
      billId: await openBillOf(party.partyId),
      draftId: null,
      revision: 0,
      lines: [{ ...dish("Small beer"), makeAt: bar!.id }],
    });
    expect(chosen.status).toBe(200);
    const draft = chosen.json.draft as unknown as DraftAnswer;
    const sent = await anna(
      "POST",
      `/api/parties/${party.partyId}/drafts/${draft.id}/submit`,
      await submitBody(party.partyId, draft),
    );
    expect(sent.status).toBe(200);
    const items = await inTx(venue, (tx) =>
      tx
        .select({ stationId: ticketItems.stationId })
        .from(ticketItems)
        .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
        .where(eq(workingOrderLines.workingOrderId, party.tabId)),
    );
    expect(items.map((item) => item.stationId)).toContain(bar!.id);
    const [defaultStation] = await inTx(venue, (tx) =>
      tx
        .select({ id: kitchenStations.id })
        .from(kitchenStations)
        .where(eq(kitchenStations.isDefault, true)),
    );
    await inTx(venue, (tx) =>
      tx
        .update(kitchenStations)
        .set({ active: false })
        .where(eq(kitchenStations.id, defaultStation!.id)),
    );
    try {
      const another = await newDraft(anna, party.partyId, [dish("Small beer")]);
      const before = await snapshot();
      const refused = await anna(
        "POST",
        `/api/parties/${party.partyId}/drafts/${another.id}/submit`,
        await submitBody(party.partyId, another),
      );
      expect(refused.status).toBe(409);
      expect(refused.json).toMatchObject({ code: "station.no_default" });
      expect(await snapshot()).toEqual(before);
    } finally {
      await inTx(venue, async (tx) => {
        await clearRoutingCell(tx, {
          row: { kind: "product", productId: beer!.id },
          zoneId: null,
        });
        await setStationToday(tx, bar!.id, null, new Date(), await seedActivityActor(tx));
      });
      await inTx(venue, (tx) =>
        tx
          .update(kitchenStations)
          .set({ active: true })
          .where(eq(kitchenStations.id, defaultStation!.id)),
      );
    }
  });
});

describe("POST /api/parties/:id/drafts/:did/take-over", () => {
  it("transfers a chosen station in place while retaining the taker's other bill draft", async () => {
    const party = await seated();
    const [bar] = await inTx(venue, (tx) =>
      tx
        .insert(kitchenStations)
        .values({
          name: `Taken bar ${randomUUID()}`,
        })
        .returning({ id: kitchenStations.id }),
    );
    const own = await newDraft(
      anna,
      party.partyId,
      [dish(TORTE)],
      await anotherBill(party.partyId),
    );
    const other = await admin("PUT", `/api/parties/${party.partyId}/drafts`, {
      billId: await openBillOf(party.partyId),
      draftId: null,
      revision: 0,
      lines: [{ ...dish("Small beer"), makeAt: bar!.id }],
    });
    expect(other.status).toBe(200);
    const otherDraft = other.json.draft as unknown as DraftAnswer;
    const taken = await anna(
      "POST",
      `/api/parties/${party.partyId}/drafts/${otherDraft.id}/take-over`,
      { revision: otherDraft.revision },
    );
    expect(taken.status).toBe(200);
    expect(taken.json.draft).toMatchObject({
      id: otherDraft.id,
      billId: otherDraft.billId,
      ownerId: venue.operatorId,
      lines: [
        { id: otherDraft.lines[0]!.id, menuItemId: venue.offerFor("Small beer"), makeAt: bar!.id },
      ],
    });
    const read = await anna("GET", `/api/parties/${party.partyId}/drafts`);
    expect((read.json.drafts as DraftAnswer[]).find((d) => d.id === own.id)).toEqual(own);
  });

  it("makes the session's person the owner, and refuses 409 draft.out_of_date for a stale revision and current released facts for a sent draft", async () => {
    const party = await seated();
    const annas = await newDraft(anna, party.partyId, [dish("Croquettes")]);

    const taken = await admin(
      "POST",
      `/api/parties/${party.partyId}/drafts/${annas.id}/take-over`,
      {
        revision: annas.revision,
      },
    );

    expect(taken.status).toBe(200);
    const admins = taken.json.draft as unknown as DraftAnswer;
    expect(admins).toMatchObject({
      id: annas.id,
      ownerId: venue.adminId,
      revision: annas.revision + 1,
    });
    const before = await snapshot();
    const stale = await anna("POST", `/api/parties/${party.partyId}/drafts/${annas.id}/take-over`, {
      revision: annas.revision,
    });
    expect(stale.status).toBe(409);
    expect(stale.json).toEqual(
      refusal("draft.out_of_date", {
        billId: party.tabId,
        edit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
        draftId: annas.id,
        revision: admins.revision,
      }),
    );
    expect(await snapshot()).toEqual(before);

    const sent = await admin(
      "POST",
      `/api/parties/${party.partyId}/drafts/${annas.id}/submit`,
      await submitBody(party.partyId, admins),
    );
    expect(sent.status).toBe(200);
    const afterSending = await snapshot();
    const late = await anna("POST", `/api/parties/${party.partyId}/drafts/${annas.id}/take-over`, {
      revision: admins.revision + 1,
    });
    expect(late.status).toBe(409);
    expect(late.json).toEqual(
      refusal("draft.out_of_date", {
        billId: party.tabId,
        draftId: null,
        revision: null,
        edit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
      }),
    );
    expect(await snapshot()).toEqual(afterSending);
  });

  it("refuses 409 session.person_not_signed_in for a take-over naming someone else, changing nothing, and goes through once it names the session's person", async () => {
    const party = await seated();
    const annas = await newDraft(anna, party.partyId, [dish("Croquettes")]);
    const path = `/api/parties/${party.partyId}/drafts/${annas.id}/take-over`;
    const owner = async () => {
      const [row] = await inTx(venue, (tx) =>
        tx
          .select({ ownerId: orderDrafts.ownerId })
          .from(orderDrafts)
          .where(eq(orderDrafts.id, annas.id)),
      );
      return row!.ownerId;
    };
    const editor = async () =>
      (await inTx(venue, (tx) => readBillEditState(tx, party.tabId))).editorId;
    const takeOverNaming = async (personId: string) =>
      send(
        venue.app,
        adminCookie,
        "POST",
        path,
        await draftBody("POST", path, { revision: annas.revision }),
        { [PERSON_HEADER]: personId },
      );
    const recorded = async () =>
      (await inTx(venue, (tx) => tx.select().from(serviceCommands))).length;
    const before = await snapshot();
    const recordedBefore = await recorded();

    for (const named of [venue.operatorId, venue.operatorId.toUpperCase()]) {
      const refused = await takeOverNaming(named);
      expect(refused.status).toBe(409);
      expect(refused.json).toEqual(
        refusal("session.person_not_signed_in", { personId: venue.operatorId }),
      );
    }
    expect(await owner()).toBe(venue.operatorId);
    expect(await editor()).toBe(venue.operatorId);
    expect(await snapshot()).toEqual(before);

    const taken = await takeOverNaming(venue.adminId);
    expect(taken.status).toBe(200);
    expect(await owner()).toBe(venue.adminId);
    expect(await editor()).toBe(venue.adminId);
    expect(await recorded()).toBe(recordedBefore + 1);
  });

  it("goes through when the session's person is named with a capitalised id", async () => {
    const party = await seated();
    const annas = await newDraft(anna, party.partyId, [dish("Croquettes")]);
    const path = `/api/parties/${party.partyId}/drafts/${annas.id}/take-over`;

    const taken = await send(
      venue.app,
      adminCookie,
      "POST",
      path,
      await draftBody("POST", path, { revision: annas.revision }),
      { [PERSON_HEADER]: venue.adminId.toUpperCase() },
    );

    expect(taken.status).toBe(200);
    expect(taken.json.draft).toMatchObject({ id: annas.id, ownerId: venue.adminId });
  });
});

describe("POST /api/parties/:id/drafts/:did/submit", () => {
  it("saves the entire pay-and-send round without giving the kitchen any dishes before payment", async () => {
    await withTablePayFirst(venue, async () => {
      const party = await seated();
      const draft = await newDraft(admin, party.partyId, [dish("Octopus"), dish("Croquettes")]);
      const path = `/api/parties/${party.partyId}/drafts/${draft.id}/submit`;
      const body = await submitBody(party.partyId, draft);
      const stage = () => admin("POST", path, { ...body, intent: "pay-and-send" });
      const jobs = () => inTx(venue, (tx) => tx.select({ id: printJobs.id }).from(printJobs));
      const before = await jobs();

      expect(await admin("POST", path, body)).toMatchObject({
        status: 409,
        json: { code: "bill.pay_before_send" },
      });
      const staged = await stage();
      expect(staged.status).toBe(200);
      expect(staged.json).toMatchObject({ tabId: party.tabId, groups: [], draft: null });
      const savedLines = () =>
        venue.db.all<{ sentAt: string | null; ticket: string | null }>(sql`
        select l.group_id as groupId, l.sent_at as sentAt, t.id as ticket
          from working_order_lines l left join ticket_items t on t.working_order_line_id = l.id
          where l.working_order_id = ${party.tabId} order by l.line_no`);
      const lines = savedLines();
      expect(lines).toEqual([
        { groupId: null, sentAt: null, ticket: null },
        { groupId: null, sentAt: null, ticket: null },
      ]);
      expect(await jobs()).toEqual(before);
      expect((await stage()).json).toEqual(staged.json);
      const billPath = `/api/working-orders/${party.tabId}`;
      expect(
        await admin("POST", `${billPath}/place`, {
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
        }),
      ).toMatchObject({ status: 409, json: { code: "bill.pay_before_send" } });

      const pay = (payment: Record<string, unknown>) =>
        rawGroupSend(venue.app, adminCookie, "POST", `${billPath}/payments`, {
          tip: "0.00",
          ...payment,
        });
      const calls = venue.card.collectCalls.length;
      venue.card.failNextCollect();
      const answerCard = venue.card.holdNextCollect();
      const card = pay({
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "30.00",
        method: "card",
        entry: "reader",
        applied: "30.00",
      });
      try {
        await vi.waitFor(() => expect(venue.card.collectCalls).toHaveLength(calls + 1));
        expect(savedLines()).toEqual(lines);
      } finally {
        answerCard();
        await card;
      }
      expect((await card).json).toMatchObject({ outcome: "declined" });
      expect(savedLines()).toEqual(lines);

      const [octopus] = await inTx(venue, (tx) =>
        tx.select({ id: products.id }).from(products).where(eq(products.name, "Octopus")),
      );
      const productId = octopus!.id;
      const cash = {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "20.00",
        applied: "20.00",
      };
      const payCash = () => pay(cash);
      const part = await pay({
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "10.00",
        method: "cash",
        tendered: "10.00",
        applied: "10.00",
      });
      expect(part.json).toMatchObject({ outcome: "received", balance: { outstanding: "20.00" } });
      expect(savedLines()).toEqual(lines);

      const setProductActive = (active: boolean) =>
        inTx(venue, (tx) => tx.update(products).set({ active }).where(eq(products.id, productId)));
      await setProductActive(false);
      try {
        expect(await payCash()).toMatchObject({
          status: 409,
          json: { code: "product.unavailable", params: { productId } },
        });
        expect(savedLines()).toEqual(lines);
      } finally {
        await setProductActive(true);
      }
      const paid = await payCash();
      expect(paid.json).toMatchObject({ outcome: "received", invoice: { total: "30.00" } });
      expect(await payCash()).toEqual(withoutRefundNeeds(paid));
      const sent = { sentAt: expect.any(String), ticket: expect.any(String) };
      expect(savedLines().map(({ sentAt, ticket }) => ({ sentAt, ticket }))).toEqual([sent, sent]);
      expect(venue.db.all(sql`select state from parties where id = ${party.partyId}`)).toEqual([
        { state: "open" },
      ]);
      const partyAction = async (action: string, fields: Record<string, unknown> = {}) =>
        admin("POST", `/api/parties/${party.partyId}/${action}`, {
          expectedPartyRevision: await revisionOf(party.partyId),
          ...fields,
        });
      const next = await partyAction("bills");
      expect(next.status).toBe(200);
      expect(next.json.billId).toEqual(expect.any(String));
      expect(next.json.billId).not.toBe(party.tabId);
      const finish = () => partyAction("finish");
      const unserved = await finish();
      expect(unserved).toMatchObject({ status: 409, json: { code: "party.unserved_dishes" } });
      const { dishes } = unserved.json.params as { dishes: { lineId: string; quantity: string }[] };
      expect(dishes).toHaveLength(2);
      const served = await partyAction("served", {
        submissionId: randomUUID(),
        items: dishes.map(({ lineId, quantity }) => ({ lineId, quantity })),
      });
      expect(served.status).toBe(200);
      expect(await finish()).toMatchObject({ status: 200, json: { state: "closed" } });
    });
  });

  it("sends the named lines as groups, answers the groups and the draft left, and replays a retry with the first answer", async () => {
    const party = await seated();
    const annas = await newDraft(anna, party.partyId, [dish("Small beer"), dish("Octopus")]);
    const body = await submitBody(party.partyId, annas, [annas.lines[0]!]);

    const first = await anna(
      "POST",
      `/api/parties/${party.partyId}/drafts/${annas.id}/submit`,
      body,
    );

    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({
      tabId: party.tabId,
      revision: party.revision + 1,
      groups: [{ state: "fired", summary: "Small beer" }],
      draft: { id: annas.id, revision: annas.revision + 1, lines: [annas.lines[1]] },
    });
    const before = await snapshot();
    // The retry spells both ids in upper case: the path's party is folded as it is stored.
    const again = await anna(
      "POST",
      `/api/parties/${party.partyId.toUpperCase()}/drafts/${annas.id.toUpperCase()}/submit`,
      body,
    );
    expect(again.status).toBe(200);
    expect(again.json).toEqual(first.json);
    expect(await snapshot()).toEqual(before);
  });

  it("adds the lines to the held group joinGroupId names", async () => {
    const party = await seated();
    const annas = await newDraft(anna, party.partyId, [dish(TORTE), dish("Croquettes")]);
    const held = await anna("POST", `/api/parties/${party.partyId}/drafts/${annas.id}/submit`, {
      ...(await submitBody(party.partyId, annas, [annas.lines[0]!])),
      groups: [{ lineIds: [annas.lines[0]!.id], release: "hold" }],
    });
    const heldAnswer = held.json as unknown as { groups: { id: string }[]; draft: DraftAnswer };

    const joined = await anna("POST", `/api/parties/${party.partyId}/drafts/${annas.id}/submit`, {
      ...(await submitBody(party.partyId, heldAnswer.draft)),
      groups: [{ lineIds: [annas.lines[1]!.id], release: "hold" }],
      joinGroupId: heldAnswer.groups[0]!.id,
    });

    expect(joined.status).toBe(200);
    expect(joined.json).toMatchObject({
      groups: [{ id: heldAnswer.groups[0]!.id, summary: "Torte, Croquettes" }],
      draft: null,
    });
  });
});

describe("POST /api/parties/:id/drafts/:did/submit uses its saved bill", () => {
  it("ignores a body bill override and replays the same submission without that extra field", async () => {
    const party = await seated();
    const annas = await newDraft(anna, party.partyId, [dish("Small beer"), dish("Octopus")]);
    const first = await anna(
      "POST",
      `/api/parties/${party.partyId}/drafts/${annas.id}/submit`,
      await submitBody(party.partyId, annas, [annas.lines[0]!]),
    );
    expect(first.status).toBe(200);
    const left = (first.json as unknown as { draft: DraftAnswer }).draft;
    const command = {
      expectedPartyRevision: await revisionOf(party.partyId),
      operatorId: venue.operatorId,
    };
    const { billId: checkId } = await inTx(venue, (tx) =>
      splitBill(tx, venue.cfg, party.tabId, [{ lineNo: 1 }], command),
    );
    const body = {
      ...(await submitBody(party.partyId, left)),
      billId: checkId.toUpperCase(),
    };

    const named = await anna(
      "POST",
      `/api/parties/${party.partyId}/drafts/${annas.id}/submit`,
      body,
    );

    expect(named.status).toBe(200);
    expect(named.json).toMatchObject({ tabId: party.tabId });
    expect(await lineNames(checkId)).toEqual(["Small beer"]);
    expect(await lineNames(party.tabId)).toEqual(["Octopus"]);
    expect(await openBillOf(party.partyId)).toBe(party.tabId);
    const before = await snapshot();

    // `undefined` leaves the key out of the JSON body.
    const reused = await anna("POST", `/api/parties/${party.partyId}/drafts/${annas.id}/submit`, {
      ...body,
      billId: undefined,
    });

    expect(reused.status).toBe(200);
    expect(reused.json).toEqual(named.json);
    expect(await snapshot()).toEqual(before);
  });
});

describe("a draft named on another party", () => {
  it("refuses a save naming a course that does not exist with 400 course.not_found", async () => {
    const party = await seated();
    const courseId = randomUUID();
    const before = await snapshot();
    const answer = await anna("PUT", `/api/parties/${party.partyId}/drafts`, {
      billId: await openBillOf(party.partyId),
      draftId: null,
      revision: 0,
      lines: [{ ...dish("Small beer"), courseId }],
    });
    expect(answer.status).toBe(400);
    expect(answer.json).toEqual(refusal("course.not_found", { courseId }));
    expect(await snapshot()).toEqual(before);
  });
  it("is refused draft.not_found: 400 by the save, whose body names it, and 404 by the take-over and the submit, as is an id that is not one", async () => {
    const firstParty = await seated();
    const secondParty = await seated();
    const annas = await newDraft(anna, firstParty.partyId, [dish("Small beer")]);
    const before = await snapshot();

    const answers = [
      await anna("PUT", `/api/parties/${secondParty.partyId}/drafts`, {
        billId: await openBillOf(secondParty.partyId),
        draftId: annas.id,
        revision: annas.revision,
        lines: [],
      }),
      await admin("POST", `/api/parties/${secondParty.partyId}/drafts/${annas.id}/take-over`, {
        revision: annas.revision,
      }),
      await anna(
        "POST",
        `/api/parties/${secondParty.partyId}/drafts/${annas.id}/submit`,
        await submitBody(secondParty.partyId, annas),
      ),
    ];
    const notAnId = await admin(
      "POST",
      `/api/parties/${firstParty.partyId}/drafts/draft-1/take-over`,
      {
        revision: 0,
      },
    );

    for (const [index, answer] of answers.entries()) {
      expect(answer.status).toBe(index === 0 ? 400 : 404);
      expect(answer.json).toEqual(refusal("draft.not_found", { draftId: annas.id }));
    }
    expect(notAnId.status).toBe(404);
    expect(notAnId.json).toEqual(refusal("draft.not_found", { draftId: "draft-1" }));
    expect(await snapshot()).toEqual(before);
  });

  it("refuses 404 draft.not_found for a submit to an id that is not one, even under a submission id the party has used", async () => {
    const party = await seated();
    const annas = await newDraft(anna, party.partyId, [dish("Small beer"), dish("Octopus")]);
    const body = await submitBody(party.partyId, annas, [annas.lines[0]!]);
    const sent = await anna(
      "POST",
      `/api/parties/${party.partyId}/drafts/${annas.id}/submit`,
      body,
    );
    expect(sent.status).toBe(200);
    const before = await snapshot();

    const refused = await anna("POST", `/api/parties/${party.partyId}/drafts/draft-1/submit`, body);

    expect(refused.status).toBe(404);
    expect(refused.json).toEqual(refusal("draft.not_found", { draftId: "draft-1" }));
    expect(await snapshot()).toEqual(before);
  });
});

it("marks the field of an unknown menu item and leaves the draft unchanged", async () => {
  const party = await seated();
  const draft = await newDraft(anna, party.partyId, [dish("Small beer")]);
  const before = await snapshot();

  const answer = await anna("PUT", `/api/parties/${party.partyId}/drafts`, {
    billId: await openBillOf(party.partyId),
    draftId: draft.id,
    revision: draft.revision,
    lines: [dish("Octopus"), { ...dish("Small beer"), menuItemId: randomUUID() }],
  });

  expect(answer.status).toBe(400);
  expect(answer.json).toEqual(
    refusal("management.request_invalid", { field: "lines.1.menuItemId" }),
  );
  expect(await snapshot()).toEqual(before);
});

const ID = "cccccccc-0000-4000-8000-000000000001";
const seen = { billId: ID, editorVersion: 0, draftId: null, draftRevision: null };
const opened = { ...seen, draftId: ID, draftRevision: 0 };
const unsaved = { draftId: null, revision: 0, lines: [], billId: ID, expectedEdit: seen };

describe("a malformed body", () => {
  it.each([
    ["body", []],
    ["draftId", { revision: 0, lines: [] }],
    ["draftId", { draftId: 42, revision: 0, lines: [] }],
    ["draftId", { draftId: "draft-1", revision: 0, lines: [] }],
    ["revision", { draftId: null, lines: [] }],
    ["revision", { draftId: null, revision: 1.5, lines: [] }],
    ["revision", { draftId: null, revision: "0", lines: [] }],
    ["lines", { draftId: null, revision: 0, lines: {} }],
    ["billId", { draftId: null, revision: 0, lines: [], billId: null }],
    ["billId", { draftId: null, revision: 0, lines: [], billId: "bill-1" }],
    ["billId", { draftId: null, revision: 0, lines: [] }],
    ["lines.0.quantity", { draftId: null, revision: 0, lines: [{ menuItemId: ID, quantity: 1 }] }],
    [
      "lines.0.sourceLineId",
      { ...unsaved, lines: [{ menuItemId: ID, quantity: "1", sourceLineId: ID }] },
    ],
    ["expectedEdit.billId", { ...unsaved, billId: ID.replace("1", "2") }],
    ["expectedEdit.draftId", { ...unsaved, expectedEdit: opened }],
    ["revision", { ...unsaved, revision: 1 }],
  ] as const)(
    "refuses a save 400 management.request_invalid naming %s for %j",
    async (field, body) => {
      const party = await seated();
      await newDraft(anna, party.partyId, [dish("Small beer")]);
      const before = await snapshot();

      const refused = await admin("PUT", `/api/parties/${party.partyId}/drafts`, body);

      expect(refused.status).toBe(400);
      expect(refused.json).toEqual(refusal("management.request_invalid", { field }));
      expect(await snapshot()).toEqual(before);
    },
  );

  it.each([
    ["body", "revision"],
    ["revision", {}],
    ["revision", { revision: -1 }],
    ["revision", { revision: 0.5 }],
    ["expectedEdit.draftId", { revision: 0, expectedEdit: opened }],
  ] as const)(
    "refuses a take-over 400 management.request_invalid naming %s for %j",
    async (field, body) => {
      const party = await seated();
      const annas = await newDraft(anna, party.partyId, [dish("Small beer")]);
      const before = await snapshot();

      const refused = await admin(
        "POST",
        `/api/parties/${party.partyId}/drafts/${annas.id}/take-over`,
        body,
      );

      expect(refused.status).toBe(400);
      expect(refused.json).toEqual(refusal("management.request_invalid", { field }));
      expect(await snapshot()).toEqual(before);
    },
  );

  const valid = { submissionId: "s", draftRevision: 0, expectedPartyRevision: 0 };
  it.each([
    ["body", null],
    ["submissionId", { ...valid, submissionId: undefined, groups: [] }],
    ["draftRevision", { ...valid, draftRevision: 0.5, groups: [] }],
    ["draftRevision", { ...valid, draftRevision: undefined, groups: [] }],
    ["expectedPartyRevision", { ...valid, expectedPartyRevision: "0", groups: [] }],
    ["groups", { ...valid, groups: {} }],
    ["groups", { ...valid, groups: [null] }],
    ["lineIds", { ...valid, groups: [{ release: "fire" }] }],
    ["lineIds", { ...valid, groups: [{ lineIds: "all", release: "fire" }] }],
    ["lineIds", { ...valid, groups: [{ lineIds: [3], release: "fire" }] }],
    ["release", { ...valid, groups: [{ lineIds: [] }] }],
    ["release", { ...valid, groups: [{ lineIds: [], release: "later" }] }],
    ["joinGroupId", { ...valid, groups: [{ lineIds: [], release: "hold" }], joinGroupId: 4 }],
  ] as const)(
    "refuses a submit 400 management.request_invalid naming %s for %j",
    async (field, body) => {
      const party = await seated();
      const annas = await newDraft(anna, party.partyId, [dish("Small beer")]);
      const before = await snapshot();

      const refused = await anna(
        "POST",
        `/api/parties/${party.partyId}/drafts/${annas.id}/submit`,
        body,
      );

      expect(refused.status).toBe(400);
      expect(refused.json).toEqual(refusal("management.request_invalid", { field }));
      expect(await snapshot()).toEqual(before);
    },
  );
});

describe("a line's answers of the wrong shape", () => {
  it.each([
    ["options.invalid", "optionSelections", { options: {} }],
    [
      "options.invalid",
      "optionSelections.colour",
      { options: [{ listId: ID, labelId: ID, colour: "red" }] },
    ],
    ["extras.invalid", "extraSelections", { extras: "all" }],
    [
      "extras.invalid",
      "extraSelections.price",
      { extras: [{ listId: ID, picks: [], price: "1" }] },
    ],
  ] as const)(
    "refuses a save 400 %s naming %s, as a group submission pricing the same line does",
    async (code, field, answers) => {
      const party = await seated();
      await newDraft(anna, party.partyId, [dish("Small beer")]);
      const before = await snapshot();
      const line = { ...dish("Small beer"), ...answers };

      const saved = await admin("PUT", `/api/parties/${party.partyId}/drafts`, {
        billId: await openBillOf(party.partyId),
        draftId: null,
        revision: 0,
        lines: [line],
      });
      const priced = await anna("POST", `/api/parties/${party.partyId}/groups`, {
        submissionId: randomUUID(),
        expectedPartyRevision: await revisionOf(party.partyId),
        groups: [{ lines: [line], release: "fire" }],
      });

      expect(saved.status).toBe(400);
      expect(saved.json).toEqual(refusal(code, { field }));
      expect(priced.status).toBe(400);
      expect(priced.json).toEqual(saved.json);
      expect(await snapshot()).toEqual(before);
    },
  );
});

describe("source-backed draft HTTP boundary", () => {
  it.each(["save", "submit"] as const)(
    "leaves the bill a draft %s pays off open, for the button to close once",
    async (operation) => {
      const party = await seated();
      if (operation === "save") {
        const sent = await anna("POST", `/api/parties/${party.partyId}/groups`, {
          submissionId: randomUUID(),
          expectedPartyRevision: await revisionOf(party.partyId),
          allergy: { party: { answer: "none", guests: [] }, ticks: [] },
          groups: [{ release: "fire", lines: [dish("Small beer")] }],
        });
        expect(sent.status).toBe(200);
      }
      const draft = await newDraft(anna, party.partyId, [dish("Small beer")]);
      await venue.db.insert(billPayments).values({
        workingOrderId: party.tabId,
        submissionId: randomUUID(),
        fingerprint: "fixture",
        kind: "contribution",
        method: "cash",
        applied: 300,
        tendered: 300,
        state: "received",
        requestedBy: venue.operatorId,
        source: "device",
        deviceId: venue.deviceId,
        receivedAt: new Date().toISOString(),
      });
      const method = operation === "save" ? "PUT" : "POST";
      const path = `/api/parties/${party.partyId}/drafts${operation === "save" ? "" : `/${draft.id}/submit`}`;
      const body =
        operation === "save"
          ? { billId: party.tabId, draftId: draft.id, revision: draft.revision, lines: [] }
          : await submitBody(party.partyId, draft);
      const answer = await anna(method, path, body);
      const closed = await expectClosedByButton(venue, venue.cookie, party.tabId, answer);
      expect(closed.json).toMatchObject({ invoice: { total: "3.00", invoiceType: "F2" } });
      if (operation === "submit") {
        const before = await snapshot();
        const records = fiscalRecordCount(venue);
        expect(await anna(method, path, body)).toEqual(answer);
        expect(fiscalRecordCount(venue)).toEqual(records);
        expect(await snapshot()).toEqual(before);
      }
    },
  );
});

describe("per-group HTTP destinations draft", () => {
  async function prepared() {
    const party = await seated();
    const initial = await anna("POST", `/api/parties/${party.partyId}/groups`, {
      submissionId: randomUUID(),
      expectedPartyRevision: party.revision,
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [
        { release: "hold", lines: [dish(TORTE)] },
        { release: "hold", lines: [dish("Croquettes")] },
      ],
    });
    expect(initial.status).toBe(200);
    const [first, second] = (initial.json as unknown as { groups: { id: string }[] }).groups;
    return { party, first: first!.id, second: second!.id };
  }

  it("preserves joins and insert-after through the real request", async () => {
    const { party, first, second } = await prepared();
    const draft = await newDraft(anna, party.partyId, [
      dish("Small beer"),
      dish("Octopus"),
      dish("Croquettes"),
      dish(TORTE),
    ]);
    const groups = [
      { release: "fire", lineIds: [draft.lines[0]!.id] },
      { release: "hold", joinGroupId: first.toUpperCase(), lineIds: [draft.lines[1]!.id] },
      { release: "hold", joinGroupId: second, lineIds: [draft.lines[2]!.id] },
      { release: "hold", afterGroupId: first.toUpperCase(), lineIds: [draft.lines[3]!.id] },
    ];
    const body = {
      dining: "eat_in",
      submissionId: randomUUID(),
      expectedPartyRevision: (await submitBody(party.partyId, draft)).expectedPartyRevision,
      groups,
      draftRevision: draft.revision,
    };
    const response = await anna(
      "POST",
      `/api/parties/${party.partyId}/drafts/${draft.id}/submit`,
      body,
    );
    expect(response.status).toBe(200);
    expect(response.json).toMatchObject({
      groups: [
        { state: "fired", displayNumber: 3 },
        { id: first, state: "held", displayNumber: 1 },
        { id: second, state: "held", displayNumber: 2, position: 3 },
        { state: "held", displayNumber: 4, position: 2 },
      ],
      draft: null,
    });
    const before = await snapshot();
    expect(
      await anna("POST", `/api/parties/${party.partyId}/drafts/${draft.id}/submit`, body),
    ).toEqual(response);
    expect(await snapshot()).toEqual(before);
  });

  it("keeps the entire draft and all stored rows when a later join target is missing", async () => {
    const { party, first } = await prepared();
    const draft = await newDraft(anna, party.partyId, [dish("Small beer"), dish("Octopus")]);
    const before = await snapshot();
    const refused = await anna("POST", `/api/parties/${party.partyId}/drafts/${draft.id}/submit`, {
      ...(await submitBody(party.partyId, draft)),
      groups: [
        { release: "hold", joinGroupId: first, lineIds: [draft.lines[0]!.id] },
        { release: "hold", joinGroupId: randomUUID(), lineIds: [draft.lines[1]!.id] },
      ],
    });
    expect(refused.status).toBe(400);
    expect(refused.json).toMatchObject({ code: "group.not_found" });
    expect(await snapshot()).toEqual(before);
  });

  it.each(["joinGroupId", "afterGroupId"] as const)(
    "refuses malformed %s values instead of ignoring them",
    async (field) => {
      const { party } = await prepared();
      const draft = await newDraft(anna, party.partyId, [
        dish("Small beer"),
        dish("Octopus"),
        dish("Croquettes"),
        dish(TORTE),
      ]);
      for (const value of [null, 2, [], {}, "", "missing"]) {
        const before = await snapshot();
        const refused = await anna(
          "POST",
          `/api/parties/${party.partyId}/drafts/${draft.id}/submit`,
          {
            dining: "eat_in",
            submissionId: randomUUID(),
            expectedPartyRevision: (await submitBody(party.partyId, draft)).expectedPartyRevision,
            draftRevision: draft.revision,
            groups: [{ release: "hold", [field]: value, lineIds: [draft.lines[0]!.id] }],
          },
        );
        expect(refused.status).toBe(400);
        expect(refused.json).toMatchObject({
          code: "management.request_invalid",
          params: { field },
        });
        expect(await snapshot()).toEqual(before);
      }
    },
  );
});

const send = observedGroupSender(() => venue.db, rawGroupSend);
