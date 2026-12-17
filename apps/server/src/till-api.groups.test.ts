import { seedPendingCardPayment } from "./testing/bill-payment-fixture.js";
import * as lineServiceState from "./line-service-state.js";
import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { ensureFixtureJobRole } from "@waitron/db/testing/seed.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import {
  observedGroupCompositionBody,
  placeGroupedRound,
} from "./testing/group-composition-fixture.js";
import { deleteCourse } from "./course-delete.js";
import { clearRoutingCell, resolveMakers, setRoutingCell } from "@waitron/venue-service";
import { tillSessions, setProfileAdmission } from "@waitron/identity";
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  kitchenStations,
  orderEvents,
  orderGroups,
  devices,
  deviceProfiles,
  products,
  lineServiceCancellations,
  serviceCommands,
  ticketItems,
  parties,
  workingOrderLines,
  workingOrders,
  billPayments,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createCourse, setProductCourse } from "./kitchen.js";
import type { GroupLine } from "./order-group-submission.js";
import { createTable } from "./testing/live-table.js";
import {
  inTx,
  provisionBillVenue,
  send,
  tabWith,
  withTablePayFirst,
  type BillVenue,
} from "./testing/bill-venue.js";

import "./errors.js";
import { AppError, PERSON_HEADER } from "@waitron/shared";
import { VENUE_SERVICE } from "./modules.js";
import { splitBill } from "./testing/bill-action-fixture.js";

// The HTTP layer of the order-group routes: body parsing, the operator taken from the session, the
// status each refusal maps to, and the answer's shape. What the commands do is pinned in
// the `order-group-*.test.ts` suites.
let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    const [device] = await db.select().from(devices).where(eq(devices.id, venue.deviceId));
    const [profile] = await db
      .select()
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, device!.deviceProfileId));
    await db
      .update(deviceProfiles)
      .set({ capabilities: [...(profile!.capabilities as string[]), "run-the-pass"] })
      .where(eq(deviceProfiles.id, profile!.id));
  },
});

interface Seated {
  partyId: string;
  tabId: string;
  revision: number;
}

async function seated(): Promise<Seated> {
  const { id: tableId } = await inTx(venue, (tx) =>
    createTable(tx, { label: `G-${randomUUID().slice(0, 8)}`, zoneId: venue.zoneId }),
  );
  const seat = await send(venue.app, venue.cookie, "POST", `/api/tables/${tableId}/seat`, {});
  expect(seat.status).toBe(200);
  await inTx(venue, (tx) =>
    VENUE_SERVICE.writePartyAllergy(
      tx,
      seat.json.partyId as string,
      { answer: "none", guests: [] },
      venue.operatorId,
    ),
  );
  return seat.json as unknown as Seated;
}

async function call(method: string, path: string, body?: unknown) {
  return send(
    venue.app,
    venue.cookie,
    method,
    path,
    await observedGroupCompositionBody(venue.db, path, body),
  );
}

async function revisionOf(partyId: string): Promise<number> {
  const [row] = await inTx(venue, (tx) =>
    tx.select({ revision: parties.revision }).from(parties).where(eq(parties.id, partyId)),
  );
  return row!.revision;
}

const dish = (name: string, quantity = "1") => ({ menuItemId: venue.offerFor(name), quantity });

/** Submits groups over the route at the party's current revision; answers the route's answer. */
async function submit(
  partyId: string,
  groups: { lines: GroupLine[]; release: "fire" | "hold" }[],
  extra: Record<string, unknown> = {},
) {
  return call("POST", `/api/parties/${partyId}/groups`, {
    submissionId: randomUUID(),
    expectedPartyRevision: await revisionOf(partyId),
    groups,
    ...extra,
  });
}

/**
 * Places each group as {@link placeGroupedRound} does, one row per input line, and answers in the
 * route's shape: its status is always 200, and the party's revision is not moved.
 */
async function submitGrouped(
  party: Seated,
  groups: { lines: ReturnType<typeof dish>[]; release: "fire" | "hold" }[],
) {
  const placed = await inTx(venue, async (tx) => {
    const answers = [];
    for (const group of groups)
      answers.push(
        ...(await placeGroupedRound(tx, venue.cfg, party, group, venue.operatorId)).groups,
      );
    return answers;
  });
  const answer = { tabId: party.tabId, revision: await revisionOf(party.partyId), groups: placed };
  return { status: 200, json: answer as unknown as Record<string, unknown> };
}

interface SubmitAnswer {
  tabId: string;
  revision: number;
  groups: { id: string; state: string; lineIds: string[] }[];
}

/** A seated party holding a fired Small beer group and held Tarta and Croquettes groups, in that order. */
async function withGroups(earlierCourseId?: string) {
  const party = await seated();
  const submitted = await submit(party.partyId, [
    { lines: [{ ...dish("Small beer"), courseId: earlierCourseId }], release: "fire" },
    { lines: [dish("Tarta")], release: "hold" },
    { lines: [dish("Croquettes")], release: "hold" },
  ]);
  expect(submitted.status).toBe(200);
  const [fired, cake, croquettes] = (submitted.json as unknown as SubmitAnswer).groups;
  return { ...party, fired: fired!, cake: cake!, croquettes: croquettes! };
}

async function dishLines(tabId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({
        id: workingOrderLines.id,
        name: workingOrderLines.name,
        groupId: workingOrderLines.groupId,
        creditedTo: workingOrderLines.creditedTo,
      })
      .from(workingOrderLines)
      .where(
        and(eq(workingOrderLines.workingOrderId, tabId), isNull(workingOrderLines.parentLineId)),
      )
      .orderBy(asc(workingOrderLines.lineNo)),
  );
}

async function eventCount(partyId: string): Promise<number> {
  const rows = await inTx(venue, (tx) =>
    tx
      .select({ id: orderEvents.id })
      .from(orderEvents)
      .where(and(eq(orderEvents.partyId, partyId), sql`${orderEvents.kind} like 'group.%'`)),
  );
  return rows.length;
}

async function commandCount(partyId: string): Promise<number> {
  const rows = await inTx(venue, (tx) =>
    tx
      .select({ id: serviceCommands.id })
      .from(serviceCommands)
      .where(eq(serviceCommands.scopeId, partyId)),
  );
  return rows.length;
}

/** Everything a refused or replayed command must leave as it was. */
async function snapshot(party: { partyId: string; tabId: string }) {
  return {
    revision: await revisionOf(party.partyId),
    lines: await dishLines(party.tabId),
    events: await eventCount(party.partyId),
    commands: await commandCount(party.partyId),
    groups: (await call("GET", `/api/parties/${party.partyId}/groups`)).json,
  };
}

function refusal(code: string, params?: Record<string, unknown>) {
  return params === undefined ? expect.objectContaining({ code }) : { code, params };
}

describe("POST /api/parties/:id/groups", () => {
  it("puts each group's lines on the party's tab, credited to the session's operator, and answers the tab, revision and groups", async () => {
    const party = await seated();

    const answer = await call("POST", `/api/parties/${party.partyId}/groups`, {
      submissionId: randomUUID(),
      expectedPartyRevision: party.revision,
      // A body naming an operator is not who acts: the session's person is.
      operatorId: venue.adminId,
      groups: [
        { lines: [dish("Small beer", "2")], release: "fire" },
        { lines: [dish("Tarta"), dish("Croquettes")], release: "hold" },
      ],
    });

    expect(answer.status).toBe(200);
    const lines = await dishLines(party.tabId);
    expect(answer.json).toEqual({
      tabId: party.tabId,
      revision: party.revision + 1,
      groups: [
        {
          id: lines[0]!.groupId,
          position: 1,
          displayNumber: 1,
          numberPartyId: party.partyId,
          state: "fired",
          firedAt: expect.any(String),
          remindAt: null,
          // Small beer ×2 is two portions, each its own line (A803).
          lineIds: [lines[0]!.id, lines[1]!.id],
          courseIds: [],
          summary: "Small beer\u00a0×\u00a02",
        },
        {
          id: lines[2]!.groupId,
          position: 2,
          displayNumber: 2,
          numberPartyId: party.partyId,
          state: "held",
          firedAt: null,
          remindAt: null,
          lineIds: [lines[2]!.id, lines[3]!.id],
          courseIds: [],
          summary: "Tarta, Croquettes",
        },
      ],
    });
    expect(lines.map((line) => line.creditedTo)).toEqual([
      venue.operatorId,
      venue.operatorId,
      venue.operatorId,
      venue.operatorId,
    ]);
  });

  it("answers a repeat of the same submission with the first answer and writes nothing, though its revision is now stale", async () => {
    const party = await seated();
    const body = {
      submissionId: randomUUID(),
      expectedPartyRevision: party.revision,
      groups: [{ lines: [dish("Octopus")], release: "hold" }],
    };
    const first = await call("POST", `/api/parties/${party.partyId}/groups`, body);
    const before = await snapshot(party);

    const again = await call("POST", `/api/parties/${party.partyId}/groups`, body);

    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(again.json).toEqual(first.json);
    expect(await snapshot(party)).toEqual(before);
  });

  it("refuses 409 submission.id_reused for the same submission id with other lines, writing nothing", async () => {
    const party = await seated();
    const submissionId = randomUUID();
    await call("POST", `/api/parties/${party.partyId}/groups`, {
      submissionId,
      expectedPartyRevision: party.revision,
      groups: [{ lines: [dish("Octopus")], release: "hold" }],
    });
    const before = await snapshot(party);

    const reused = await call("POST", `/api/parties/${party.partyId}/groups`, {
      submissionId,
      expectedPartyRevision: party.revision + 1,
      groups: [{ lines: [dish("Octopus", "2")], release: "hold" }],
    });

    expect(reused.status).toBe(409);
    expect(reused.json).toEqual(refusal("submission.id_reused", { submissionId }));
    expect(await snapshot(party)).toEqual(before);
  });

  it("puts the lines on the bill of the party billId names, and refuses the same id naming another bill 409 submission.id_reused", async () => {
    const party = await seated();
    await submit(party.partyId, [
      { lines: [dish("Small beer"), dish("Octopus")], release: "fire" },
    ]);
    const command = {
      expectedPartyRevision: await revisionOf(party.partyId),
      operatorId: venue.operatorId,
    };
    const { billId: checkId } = await inTx(venue, (tx) =>
      splitBill(tx, venue.cfg, party.tabId, [{ lineNo: 2 }], command),
    );
    const submissionId = randomUUID();
    const body = {
      submissionId,
      expectedPartyRevision: await revisionOf(party.partyId),
      billId: checkId.toUpperCase(),
      groups: [{ lines: [dish("Tarta")], release: "hold" }],
    };

    const named = await call("POST", `/api/parties/${party.partyId}/groups`, body);
    expect(named.status).toBe(200);
    expect((named.json as unknown as SubmitAnswer).tabId).toBe(checkId);
    expect((await dishLines(checkId)).map((line) => line.name)).toEqual(["Octopus", "Tarta"]);
    const before = await snapshot(party);

    const reused = await call("POST", `/api/parties/${party.partyId}/groups`, {
      ...body,
      billId: party.tabId,
    });

    expect(reused.status).toBe(409);
    expect(reused.json).toEqual(refusal("submission.id_reused", { submissionId }));
    expect(await snapshot(party)).toEqual(before);
    expect((await dishLines(checkId)).map((line) => line.name)).toEqual(["Octopus", "Tarta"]);
  });

  it.each([null, "bill-1", 7])(
    "refuses the billId %j 400 management.request_invalid, writing nothing",
    async (billId) => {
      const party = await seated();
      const before = await snapshot(party);

      const refused = await submit(
        party.partyId,
        [{ lines: [dish("Small beer")], release: "fire" }],
        {
          billId,
        },
      );

      expect(refused.status).toBe(400);
      expect(refused.json).toEqual(refusal("management.request_invalid", { field: "billId" }));
      expect(await snapshot(party)).toEqual(before);
    },
  );

  it("refuses 409 party.out_of_date for a revision another command has moved past, writing nothing", async () => {
    const party = await seated();
    await submit(party.partyId, [{ lines: [dish("Octopus")], release: "hold" }]);
    const before = await snapshot(party);

    const stale = await call("POST", `/api/parties/${party.partyId}/groups`, {
      submissionId: randomUUID(),
      expectedPartyRevision: party.revision,
      groups: [{ lines: [dish("Tarta")], release: "hold" }],
    });

    expect(stale.status).toBe(409);
    expect(stale.json).toEqual(
      refusal("party.out_of_date", { partyId: party.partyId, revision: party.revision + 1 }),
    );
    expect(await snapshot(party)).toEqual(before);
  });

  it("joins a held group named by joinGroupId, and refuses a fired one 409 group.not_held and an unknown one 400 group.not_found", async () => {
    const party = await withGroups();

    const joined = await submit(party.partyId, [{ lines: [dish("Octopus")], release: "hold" }], {
      joinGroupId: party.cake.id,
    });
    const before = await snapshot(party);
    const toFired = await submit(party.partyId, [{ lines: [dish("Octopus")], release: "hold" }], {
      joinGroupId: party.fired.id,
    });
    const missing = randomUUID();
    const toMissing = await submit(party.partyId, [{ lines: [dish("Octopus")], release: "hold" }], {
      joinGroupId: missing,
    });

    expect(joined.status).toBe(200);
    expect((joined.json as unknown as SubmitAnswer).groups.map((group) => group.id)).toEqual([
      party.cake.id,
    ]);
    expect(toFired.status).toBe(409);
    expect(toFired.json).toEqual(refusal("group.not_held", { groupId: party.fired.id }));
    expect(toMissing.status).toBe(400);
    expect(toMissing.json).toEqual(refusal("group.not_found", { groupId: missing }));
    expect(await snapshot(party)).toEqual(before);
  });

  it("refuses 409 party.not_open for a party that does not exist, and for an id that is not one", async () => {
    for (const partyId of [randomUUID(), "not-a-uuid"]) {
      const refused = await call("POST", `/api/parties/${partyId}/groups`, {
        submissionId: randomUUID(),
        expectedPartyRevision: 0,
        groups: [{ lines: [dish("Octopus")], release: "hold" }],
      });

      expect(refused.status).toBe(409);
      expect(refused.json).toEqual(refusal("party.not_open", { partyId }));
    }
  });

  it.each([
    ["body", null],
    ["body", [1]],
    ["submissionId", { expectedPartyRevision: 0, groups: [] }],
    ["submissionId", { submissionId: "", expectedPartyRevision: 0, groups: [] }],
    ["submissionId", { submissionId: 7, expectedPartyRevision: 0, groups: [] }],
    ["expectedPartyRevision", { submissionId: "s", groups: [] }],
    ["expectedPartyRevision", { submissionId: "s", expectedPartyRevision: "0", groups: [] }],
    ["groups", { submissionId: "s", expectedPartyRevision: 0 }],
    ["groups", { submissionId: "s", expectedPartyRevision: 0, groups: {} }],
    ["groups", { submissionId: "s", expectedPartyRevision: 0, groups: [null] }],
    ["lines", { submissionId: "s", expectedPartyRevision: 0, groups: [{ release: "fire" }] }],
    [
      "lines",
      { submissionId: "s", expectedPartyRevision: 0, groups: [{ lines: [3], release: "fire" }] },
    ],
    ["release", { submissionId: "s", expectedPartyRevision: 0, groups: [{ lines: [] }] }],
    [
      "release",
      { submissionId: "s", expectedPartyRevision: 0, groups: [{ lines: [], release: "now" }] },
    ],
    [
      "joinGroupId",
      {
        submissionId: "s",
        expectedPartyRevision: 0,
        groups: [{ lines: [], release: "hold" }],
        joinGroupId: 4,
      },
    ],
  ] as const)("refuses 400 management.request_invalid naming %s for %j", async (field, body) => {
    const party = await seated();
    const before = await snapshot(party);

    const refused = await call("POST", `/api/parties/${party.partyId}/groups`, body);

    expect(refused.status).toBe(400);
    expect(refused.json).toEqual(refusal("management.request_invalid", { field }));
    expect(await snapshot(party)).toEqual(before);
  });
});

describe("POST /api/parties/:id/groups/:gid/fire", () => {
  it("fires a held group and answers the party's revision", async () => {
    const party = await withGroups();
    const revision = await revisionOf(party.partyId);

    const fired = await call("POST", `/api/parties/${party.partyId}/groups/${party.cake.id}/fire`, {
      submissionId: randomUUID(),
      expectedPartyRevision: revision,
      operatorId: venue.adminId,
    });

    expect(fired.status).toBe(200);
    expect(fired.json).toEqual({ revision: revision + 1 });
    const [event] = await inTx(venue, (tx) =>
      tx
        .select({ actorId: orderEvents.actorId })
        .from(orderEvents)
        .where(and(eq(orderEvents.groupId, party.cake.id), eq(orderEvents.kind, "group.fired"))),
    );
    expect(event).toEqual({ actorId: venue.operatorId });
  });

  it("answers a repeat with the first answer and writes nothing; a new id on the fired group is 409 group.not_held", async () => {
    const party = await withGroups();
    const body = { submissionId: randomUUID(), expectedPartyRevision: party.revision + 1 };
    const path = `/api/parties/${party.partyId}/groups/${party.cake.id}/fire`;
    const first = await call("POST", path, body);
    const before = await snapshot(party);

    const again = await call("POST", path, body);
    const refired = await call("POST", path, {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
    });

    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(again.json).toEqual(first.json);
    expect(refired.status).toBe(409);
    expect(refired.json).toEqual(refusal("group.not_held", { groupId: party.cake.id }));
    expect(await snapshot(party)).toEqual(before);
  });

  it("refuses 409 submission.id_reused for an id first used on another group, and 409 party.out_of_date for a stale revision", async () => {
    const party = await withGroups();
    const submissionId = randomUUID();
    await call("POST", `/api/parties/${party.partyId}/groups/${party.cake.id}/fire`, {
      submissionId,
      expectedPartyRevision: await revisionOf(party.partyId),
    });
    const before = await snapshot(party);

    const reused = await call(
      "POST",
      `/api/parties/${party.partyId}/groups/${party.croquettes.id}/fire`,
      { submissionId, expectedPartyRevision: await revisionOf(party.partyId) },
    );
    const stale = await call(
      "POST",
      `/api/parties/${party.partyId}/groups/${party.croquettes.id}/fire`,
      { submissionId: randomUUID(), expectedPartyRevision: party.revision },
    );

    expect(reused.status).toBe(409);
    expect(reused.json).toEqual(refusal("submission.id_reused", { submissionId }));
    expect(stale.status).toBe(409);
    expect(stale.json).toEqual(
      refusal("party.out_of_date", {
        partyId: party.partyId,
        revision: await revisionOf(party.partyId),
      }),
    );
    expect(await snapshot(party)).toEqual(before);
  });

  it("refuses 404 group.not_found for an unknown group and for an id that is not one", async () => {
    const party = await withGroups();
    const before = await snapshot(party);

    for (const groupId of [randomUUID(), "not-a-uuid"]) {
      const refused = await call("POST", `/api/parties/${party.partyId}/groups/${groupId}/fire`, {
        submissionId: randomUUID(),
        expectedPartyRevision: await revisionOf(party.partyId),
      });

      expect(refused.status).toBe(404);
      expect(refused.json).toEqual(refusal("group.not_found", { groupId }));
    }
    expect(await snapshot(party)).toEqual(before);
  });

  it("refuses 409 party.not_open for a party that does not exist", async () => {
    const partyId = randomUUID();

    const refused = await call("POST", `/api/parties/${partyId}/groups/${randomUUID()}/fire`, {
      submissionId: randomUUID(),
      expectedPartyRevision: 0,
    });

    expect(refused.status).toBe(409);
    expect(refused.json).toEqual(refusal("party.not_open", { partyId }));
  });

  it.each([
    ["body", null],
    ["submissionId", { expectedPartyRevision: 0 }],
    ["expectedPartyRevision", { submissionId: "s" }],
    ["expectedPartyRevision", { submissionId: "s", expectedPartyRevision: -1 }],
  ] as const)("refuses 400 management.request_invalid naming %s for %j", async (field, body) => {
    const party = await withGroups();
    const before = await snapshot(party);

    const refused = await call(
      "POST",
      `/api/parties/${party.partyId}/groups/${party.cake.id}/fire`,
      body,
    );

    expect(refused.status).toBe(400);
    expect(refused.json).toEqual(refusal("management.request_invalid", { field }));
    expect(await snapshot(party)).toEqual(before);
  });
});

describe("PUT /api/parties/:id/groups/order", () => {
  it("puts the held groups in the order sent and answers the party's revision", async () => {
    const party = await withGroups();
    const revision = await revisionOf(party.partyId);

    const reordered = await call("PUT", `/api/parties/${party.partyId}/groups/order`, {
      submissionId: randomUUID(),
      expectedPartyRevision: revision,
      heldGroupIds: [party.croquettes.id, party.cake.id],
    });

    expect(reordered.status).toBe(200);
    expect(reordered.json).toEqual({ revision: revision + 1 });
    const listed = await call("GET", `/api/parties/${party.partyId}/groups`);
    expect(
      (listed.json.groups as { id: string; position: number }[]).map((g) => [g.id, g.position]),
    ).toEqual([
      [party.fired.id, 1],
      [party.croquettes.id, 2],
      [party.cake.id, 3],
    ]);
  });

  it("answers a repeat with the first answer and writes nothing, and refuses the id with another order 409 submission.id_reused", async () => {
    const party = await withGroups();
    const submissionId = randomUUID();
    const path = `/api/parties/${party.partyId}/groups/order`;
    const body = {
      submissionId,
      expectedPartyRevision: await revisionOf(party.partyId),
      heldGroupIds: [party.croquettes.id, party.cake.id],
    };
    const first = await call("PUT", path, body);
    const before = await snapshot(party);

    const again = await call("PUT", path, body);
    const reused = await call("PUT", path, {
      ...body,
      heldGroupIds: [party.cake.id, party.croquettes.id],
    });

    expect(again.status).toBe(200);
    expect(again.json).toEqual(first.json);
    expect(reused.status).toBe(409);
    expect(reused.json).toEqual(refusal("submission.id_reused", { submissionId }));
    expect(await snapshot(party)).toEqual(before);
  });

  it("refuses a stale revision 409 party.out_of_date, a fired group 409 group.not_held and an unknown one 400 group.not_found", async () => {
    const party = await withGroups();
    const before = await snapshot(party);
    const path = `/api/parties/${party.partyId}/groups/order`;
    const current = await revisionOf(party.partyId);
    const missing = randomUUID();

    const stale = await call("PUT", path, {
      submissionId: randomUUID(),
      expectedPartyRevision: party.revision,
      heldGroupIds: [party.croquettes.id, party.cake.id],
    });
    const fired = await call("PUT", path, {
      submissionId: randomUUID(),
      expectedPartyRevision: current,
      heldGroupIds: [party.fired.id, party.croquettes.id, party.cake.id],
    });
    const unknown = await call("PUT", path, {
      submissionId: randomUUID(),
      expectedPartyRevision: current,
      heldGroupIds: [missing, party.croquettes.id, party.cake.id],
    });

    expect(stale.status).toBe(409);
    expect(stale.json).toEqual(
      refusal("party.out_of_date", { partyId: party.partyId, revision: current }),
    );
    expect(fired.status).toBe(409);
    expect(fired.json).toEqual(refusal("group.not_held", { groupId: party.fired.id }));
    expect(unknown.status).toBe(400);
    expect(unknown.json).toEqual(refusal("group.not_found", { groupId: missing }));
    expect(await snapshot(party)).toEqual(before);
  });

  it.each([
    ["body", null],
    ["submissionId", { expectedPartyRevision: 0, heldGroupIds: [] }],
    ["expectedPartyRevision", { submissionId: "s", heldGroupIds: [] }],
    ["heldGroupIds", { submissionId: "s", expectedPartyRevision: 0 }],
    ["heldGroupIds", { submissionId: "s", expectedPartyRevision: 0, heldGroupIds: [1] }],
  ] as const)("refuses 400 management.request_invalid naming %s for %j", async (field, body) => {
    const party = await withGroups();
    const before = await snapshot(party);

    const refused = await call("PUT", `/api/parties/${party.partyId}/groups/order`, body);

    expect(refused.status).toBe(400);
    expect(refused.json).toEqual(refusal("management.request_invalid", { field }));
    expect(await snapshot(party)).toEqual(before);
  });
});

describe("the order and move routes on a party that does not exist", () => {
  it.each([
    ["PUT", "order", { heldGroupIds: [] }],
    ["POST", "move", { moves: [{ lineId: randomUUID(), quantity: "1" }], target: "new" }],
  ] as const)(
    "refuse %s …/groups/%s 409 party.not_open, for an unknown id and for an id that is not one",
    async (method, suffix, body) => {
      for (const partyId of [randomUUID(), "not-a-uuid"]) {
        const refused = await call(method, `/api/parties/${partyId}/groups/${suffix}`, {
          submissionId: randomUUID(),
          expectedPartyRevision: 0,
          ...body,
        });

        expect(refused.status).toBe(409);
        expect(refused.json).toEqual(refusal("party.not_open", { partyId }));
      }
    },
  );
});

describe("POST /api/parties/:id/groups/move", () => {
  it("moves a line into another held group, or into a new one, and answers the party's revision", async () => {
    const party = await withGroups();
    const revision = await revisionOf(party.partyId);
    const [cakeLine] = party.cake.lineIds;

    const moved = await call("POST", `/api/parties/${party.partyId}/groups/move`, {
      submissionId: randomUUID(),
      expectedPartyRevision: revision,
      moves: [{ lineId: cakeLine, quantity: "1" }],
      target: { groupId: party.croquettes.id },
    });
    const [croquettesLine] = party.croquettes.lineIds;
    const toNew = await call("POST", `/api/parties/${party.partyId}/groups/move`, {
      submissionId: randomUUID(),
      expectedPartyRevision: revision + 1,
      moves: [{ lineId: croquettesLine, quantity: "1" }],
      target: "new",
    });

    expect(moved.status).toBe(200);
    expect(moved.json).toEqual({ revision: revision + 1 });
    expect(toNew.status).toBe(200);
    expect(toNew.json).toEqual({ revision: revision + 2 });
    const listed = (await call("GET", `/api/parties/${party.partyId}/groups`)).json as {
      groups: { id: string; lineIds: string[] }[];
    };
    expect(listed.groups.map((group) => group.lineIds)).toEqual([
      party.fired.lineIds,
      [cakeLine],
      [croquettesLine],
    ]);
    expect(listed.groups[1]!.id).toBe(party.croquettes.id);
  });

  it("answers a repeat with the first answer and writes nothing, and refuses the id with another target 409 submission.id_reused", async () => {
    const party = await withGroups();
    const submissionId = randomUUID();
    const path = `/api/parties/${party.partyId}/groups/move`;
    const body = {
      submissionId,
      expectedPartyRevision: await revisionOf(party.partyId),
      moves: [{ lineId: party.cake.lineIds[0], quantity: "1" }],
      target: { groupId: party.croquettes.id },
    };
    const first = await call("POST", path, body);
    const before = await snapshot(party);

    const again = await call("POST", path, body);
    const reused = await call("POST", path, { ...body, target: "new" });

    expect(first.status).toBe(200);
    expect(again.json).toEqual(first.json);
    expect(reused.status).toBe(409);
    expect(reused.json).toEqual(refusal("submission.id_reused", { submissionId }));
    expect(await snapshot(party)).toEqual(before);
  });

  it("refuses a stale revision 409 party.out_of_date, a fired target 409 group.not_held and an unknown line or target 400 group.not_found", async () => {
    const party = await withGroups();
    const before = await snapshot(party);
    const path = `/api/parties/${party.partyId}/groups/move`;
    const current = await revisionOf(party.partyId);
    const moves = [{ lineId: party.cake.lineIds[0], quantity: "1" }];
    const missing = randomUUID();

    const stale = await call("POST", path, {
      submissionId: randomUUID(),
      expectedPartyRevision: party.revision,
      moves,
      target: "new",
    });
    const toFired = await call("POST", path, {
      submissionId: randomUUID(),
      expectedPartyRevision: current,
      moves,
      target: { groupId: party.fired.id },
    });
    const unknownLine = await call("POST", path, {
      submissionId: randomUUID(),
      expectedPartyRevision: current,
      moves: [{ lineId: missing, quantity: "1" }],
      target: "new",
    });
    const unknownTarget = await call("POST", path, {
      submissionId: randomUUID(),
      expectedPartyRevision: current,
      moves,
      target: { groupId: missing },
    });

    expect(stale.status).toBe(409);
    expect(stale.json).toEqual(
      refusal("party.out_of_date", { partyId: party.partyId, revision: current }),
    );
    expect(toFired.status).toBe(409);
    expect(toFired.json).toEqual(refusal("group.not_held", { groupId: party.fired.id }));
    expect(unknownLine.status).toBe(400);
    expect(unknownLine.json).toEqual(refusal("group.not_found", { lineId: missing }));
    expect(unknownTarget.status).toBe(400);
    expect(unknownTarget.json).toEqual(refusal("group.not_found", { groupId: missing }));
    expect(await snapshot(party)).toEqual(before);
  });

  it.each([
    ["body", null],
    ["submissionId", { expectedPartyRevision: 0, moves: [], target: "new" }],
    ["expectedPartyRevision", { submissionId: "s", moves: [], target: "new" }],
    ["moves", { submissionId: "s", expectedPartyRevision: 0, target: "new" }],
    ["moves", { submissionId: "s", expectedPartyRevision: 0, moves: [7], target: "new" }],
    [
      "moves",
      { submissionId: "s", expectedPartyRevision: 0, moves: [{ lineId: "x" }], target: "new" },
    ],
    [
      "moves",
      {
        submissionId: "s",
        expectedPartyRevision: 0,
        moves: [{ lineId: 1, quantity: "1" }],
        target: "new",
      },
    ],
    ["target", { submissionId: "s", expectedPartyRevision: 0, moves: [] }],
    ["target", { submissionId: "s", expectedPartyRevision: 0, moves: [], target: "old" }],
    ["target", { submissionId: "s", expectedPartyRevision: 0, moves: [], target: { groupId: 2 } }],
  ] as const)("refuses 400 management.request_invalid naming %s for %j", async (field, body) => {
    const party = await withGroups();
    const before = await snapshot(party);

    const refused = await call("POST", `/api/parties/${party.partyId}/groups/move`, body);

    expect(refused.status).toBe(400);
    expect(refused.json).toEqual(refusal("management.request_invalid", { field }));
    expect(await snapshot(party)).toEqual(before);
  });
});

describe("GET /api/parties/:id/groups", () => {
  it("answers the party's revision and its groups in sequence", async () => {
    const party = await withGroups();

    const listed = await call("GET", `/api/parties/${party.partyId}/groups`);

    expect(listed.status).toBe(200);
    const lines = await dishLines(party.tabId);
    expect(listed.json).toEqual({
      revision: await revisionOf(party.partyId),
      groups: [
        {
          id: party.fired.id,
          position: 1,
          displayNumber: 1,
          numberPartyId: party.partyId,
          state: "fired",
          firedAt: expect.any(String),
          remindAt: null,
          lineIds: [lines[0]!.id],
          courseIds: [],
          summary: "Small beer",
        },
        {
          id: party.cake.id,
          position: 2,
          displayNumber: 2,
          numberPartyId: party.partyId,
          state: "held",
          firedAt: null,
          remindAt: null,
          lineIds: [lines[1]!.id],
          courseIds: [],
          summary: "Tarta",
        },
        {
          id: party.croquettes.id,
          position: 3,
          displayNumber: 3,
          numberPartyId: party.partyId,
          state: "held",
          firedAt: null,
          remindAt: null,
          lineIds: [lines[2]!.id],
          courseIds: [],
          summary: "Croquettes",
        },
      ],
      printProblems: [],
      nextPrintCheckInMs: null,
    });
  });

  it("refuses 409 party.not_open for a party that does not exist, and for an id that is not one", async () => {
    for (const partyId of [randomUUID(), "not-a-uuid"]) {
      const refused = await call("GET", `/api/parties/${partyId}/groups`);

      expect(refused.status).toBe(409);
      expect(refused.json).toEqual(refusal("party.not_open", { partyId }));
    }
  });
});

describe("GET /api/working-orders/:id/lines", () => {
  it("names the group each line belongs to, and none on a bill with no party", async () => {
    const party = await withGroups();
    const counter = await tabWith(venue, "Seafood rice");

    const tab = await call("GET", `/api/working-orders/${party.tabId}/lines`);
    const noParty = await call("GET", `/api/working-orders/${counter}/lines`);

    expect(tab.status).toBe(200);
    expect(
      (tab.json.lines as { lineNo: number; groupId: string | null }[]).map(
        ({ lineNo, groupId }) => ({ lineNo, groupId }),
      ),
    ).toEqual([
      { lineNo: 1, groupId: party.fired.id },
      { lineNo: 2, groupId: party.cake.id },
      { lineNo: 3, groupId: party.croquettes.id },
    ]);
    expect(
      (noParty.json.lines as { lineNo: number; groupId: string | null }[]).map(
        ({ lineNo, groupId }) => ({ lineNo, groupId }),
      ),
    ).toEqual([{ lineNo: 1, groupId: null }]);
  });

  it("names each line by the id its group's lineIds and a move speak", async () => {
    const party = await withGroups();

    const tab = await call("GET", `/api/working-orders/${party.tabId}/lines`);

    expect(
      (tab.json.lines as { lineNo: number; id: string }[]).map(({ lineNo, id }) => ({
        lineNo,
        id,
      })),
    ).toEqual([
      { lineNo: 1, id: party.fired.lineIds[0] },
      { lineNo: 2, id: party.cake.lineIds[0] },
      { lineNo: 3, id: party.croquettes.lineIds[0] },
    ]);
  });
});

describe("the tab routes that release lines, on a party with groups", () => {
  it("refuses 409 group.line_held for a held line sent on its own, writing nothing", async () => {
    const party = await withGroups();
    const lineNo = (
      (await call("GET", `/api/working-orders/${party.tabId}/lines`)).json.lines as {
        lineNo: number;
        groupId: string | null;
      }[]
    ).find((line) => line.groupId === party.croquettes.id)!.lineNo;
    const before = await snapshot(party);

    const refused = await call("POST", `/api/working-orders/${party.tabId}/lines/send`, {
      lineNos: [lineNo],
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
    });

    expect(refused.status).toBe(409);
    expect(refused.json).toEqual(refusal("group.line_held", { tabId: party.tabId, lineNo }));
    expect(await snapshot(party)).toEqual(before);
  });

  it("fires the held group holding a course's dish through waiter group Fire, as the signed-in operator", async () => {
    const [cake] = await inTx(venue, (tx) =>
      tx
        .select({ id: products.id, courseId: products.courseId })
        .from(products)
        .where(eq(products.name, "Tarta")),
    );
    const courseId = await inTx(venue, async (tx) => {
      const course = await createCourse(tx, {
        name: `Desserts-${randomUUID().slice(0, 6)}`,
        displayOrder: 9,
      });
      await setProductCourse(tx, cake!.id, course.id);
      return course.id;
    });
    try {
      const party = await withGroups();
      const revision = await revisionOf(party.partyId);

      const fired = await call(
        "POST",
        `/api/parties/${party.partyId}/groups/${party.cake.id}/fire`,
        { submissionId: randomUUID(), expectedPartyRevision: revision },
      );

      expect(fired.status).toBe(200);
      expect(await revisionOf(party.partyId)).toBe(revision + 1);
      const listed = (await call("GET", `/api/parties/${party.partyId}/groups`)).json as {
        groups: { id: string; state: string }[];
      };
      expect(listed.groups.map((group) => [group.id, group.state])).toEqual([
        [party.fired.id, "fired"],
        [party.cake.id, "fired"],
        [party.croquettes.id, "held"],
      ]);
      const [event] = await inTx(venue, (tx) =>
        tx
          .select({ actorId: orderEvents.actorId, detail: orderEvents.detail })
          .from(orderEvents)
          .where(and(eq(orderEvents.groupId, party.cake.id), eq(orderEvents.kind, "group.fired"))),
      );
      expect(event).toEqual({
        actorId: venue.operatorId,
        detail: {},
      });
    } finally {
      // The venue is shared by the whole file.
      await inTx(venue, async (tx) => {
        await setProductCourse(tx, cake!.id, cake!.courseId);
        await deleteCourse(tx, courseId);
      });
    }
  });
});

describe("the line-editing routes act as the session's operator", () => {
  async function tabLines(tabId: string) {
    const answer = await call("GET", `/api/working-orders/${tabId}/lines`);
    return answer.json as unknown as {
      revision: number;
      lines: { id: string; lineNo: number; groupId: string | null }[];
    };
  }

  async function eventsOfGroup(groupId: string) {
    return inTx(venue, (tx) =>
      tx
        .select({ kind: orderEvents.kind, actorId: orderEvents.actorId })
        .from(orderEvents)
        .where(eq(orderEvents.groupId, groupId))
        .orderBy(asc(orderEvents.at)),
    );
  }

  it("removes the held group a void empties, naming the operator, and moves the party on", async () => {
    const party = await withGroups();
    const lineNo = (await tabLines(party.tabId)).lines.find(
      (line) => line.groupId === party.croquettes.id,
    )!.lineNo;
    const revision = await revisionOf(party.partyId);

    const voided = await cancelItemHttp(venue.db, venue.app, venue.cookie, party.tabId, lineNo);

    expect(voided.status).toBe(200);
    expect(await eventsOfGroup(party.croquettes.id)).toEqual([
      { kind: "group.submitted", actorId: venue.operatorId },
      { kind: "group.removed", actorId: venue.operatorId },
    ]);
    expect(await revisionOf(party.partyId)).toBe(revision + 1);
  });

  it("puts a fired line's raised quantity in a new fired group credited to the operator", async () => {
    const party = await withGroups();
    const tab = await tabLines(party.tabId);
    const beerLine = tab.lines.find((line) => line.groupId === party.fired.id)!;

    const changed = await call(
      "PUT",
      `/api/working-orders/${party.tabId}/lines/${beerLine.lineNo}`,
      {
        portionLineNos: [],
        quantity: "2",
        revision: tab.revision,
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
      },
    );

    expect(changed.status).toBe(200);
    const added = (await dishLines(party.tabId)).at(-1)!;
    expect(added).toMatchObject({ name: "Small beer", creditedTo: venue.operatorId });
    expect(added.groupId).not.toBe(party.fired.id);
    expect(await eventsOfGroup(added.groupId!)).toEqual([
      { kind: "group.submitted", actorId: venue.operatorId },
    ]);
  });

  it("credits a dish a whole-order save adds to the operator, never to one the body names", async () => {
    const party = await withGroups();
    const tab = await tabLines(party.tabId);
    const kept = (await dishLines(party.tabId)).map((line) => ({
      workingOrderLineId: line.id,
      menuItemId: venue.offerFor(line.name),
      quantity: "1",
    }));

    const saved = await call("PUT", `/api/working-orders/${party.tabId}`, {
      dining: "eat_in",
      lines: [...kept, dish("Octopus")],
      revision: tab.revision,
      operatorId: venue.adminId,
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
    });

    expect(saved.status).toBe(200);
    expect((await dishLines(party.tabId)).at(-1)).toMatchObject({
      name: "Octopus",
      creditedTo: venue.operatorId,
    });
  });

  it("refuses new dishes and portions while allowing corrections and held groups to finish in a pay-first zone", async () => {
    const party = await withGroups();
    const before = await dishLines(party.tabId);
    const kept = before.map((line) => ({
      workingOrderLineId: line.id,
      menuItemId: venue.offerFor(line.name),
      quantity: "1",
    }));
    await withTablePayFirst(venue, async () => {
      const saved = await call("PUT", `/api/working-orders/${party.tabId}`, {
        dining: "eat_in",
        lines: [...kept, dish("Octopus")],
        revision: (await tabLines(party.tabId)).revision,
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
      });
      const octopusTickets = venue.db.all(sql`
        select t.id from ticket_items t join working_order_lines l on t.working_order_line_id = l.id
          where l.working_order_id = ${party.tabId} and l.name = 'Octopus'`);
      expect.soft(octopusTickets).toEqual([]);
      expect(saved).toMatchObject({ status: 409, json: { code: "bill.pay_before_send" } });
      expect(await dishLines(party.tabId)).toEqual(before);
      const edit = async (groupId: string, quantity: string, note?: string) => {
        const tab = await tabLines(party.tabId);
        const { lineNo } = tab.lines.find((line) => line.groupId === groupId)!;
        return call("PUT", `/api/working-orders/${party.tabId}/lines/${lineNo}`, {
          portionLineNos: [],
          quantity,
          note,
          revision: tab.revision,
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
        });
      };
      expect(await edit(party.cake.id, "2")).toMatchObject({
        status: 409,
        json: { code: "bill.pay_before_send" },
      });
      expect((await edit(party.fired.id, "1", "Use a clean glass")).status).toBe(200);
      const fired = await call(
        "POST",
        `/api/parties/${party.partyId}/groups/${party.cake.id}/fire`,
        {
          submissionId: randomUUID(),
          expectedPartyRevision: await revisionOf(party.partyId),
        },
      );
      expect(fired.status).toBe(200);
    });
  });

  it("credits a parked order's lines to the operator, never to one the body names", async () => {
    const id = randomUUID();

    const parked = await call("POST", "/api/working-orders", {
      dining: "eat_in",
      id,
      lines: [dish("Tarta")],
      zoneId: venue.zoneId,
      operatorId: venue.adminId,
    });

    expect(parked.status).toBe(200);
    expect(await dishLines(id)).toMatchObject([
      { name: "Tarta", groupId: null, creditedTo: venue.operatorId },
    ]);
  });
});

/** What a bill-level write would move: the bill's revision, and the card payment state. */
async function billOf(tabId: string) {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({
        revision: workingOrders.revision,
        paymentState: billPayments.state,
      })
      .from(workingOrders)
      .leftJoin(billPayments, eq(billPayments.workingOrderId, workingOrders.id))
      .where(eq(workingOrders.id, tabId)),
  );
  return row!;
}

/** How much of a line is served, and whether all of it. */
async function servedOf(lineId: string) {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({
        servedQuantity: workingOrderLines.servedQuantity,
        servedAt: workingOrderLines.servedAt,
      })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.id, lineId)),
  );
  return row!;
}

describe("POST /api/parties/:id/served, /unserved and /groups/:gid/served", () => {
  it("serves a line, takes it back, then serves its group, answering the party's revision each time", async () => {
    const party = await withGroups();
    const lineId = party.fired.lineIds[0]!;
    const revision = await revisionOf(party.partyId);
    const items = [{ lineId, quantity: "1" }];

    const served = await call("POST", `/api/parties/${party.partyId}/served`, {
      submissionId: randomUUID(),
      expectedPartyRevision: revision,
      items,
    });
    expect(served.status).toBe(200);
    expect(served.json).toEqual({ revision: revision + 1 });
    expect(await servedOf(lineId)).toEqual({ servedQuantity: 1000, servedAt: expect.any(String) });

    const unserved = await call("POST", `/api/parties/${party.partyId}/unserved`, {
      submissionId: randomUUID(),
      expectedPartyRevision: revision + 1,
      items,
    });
    expect(unserved.status).toBe(200);
    expect(unserved.json).toEqual({ revision: revision + 2 });
    expect(await servedOf(lineId)).toEqual({ servedQuantity: 0, servedAt: null });

    const whole = await call(
      "POST",
      `/api/parties/${party.partyId}/groups/${party.fired.id}/served`,
      { submissionId: randomUUID(), expectedPartyRevision: revision + 2 },
    );
    expect(whole.status).toBe(200);
    expect(whole.json).toEqual({ revision: revision + 3 });
    expect(await servedOf(lineId)).toEqual({ servedQuantity: 1000, servedAt: expect.any(String) });
  });

  it("answers a repeat with the first answer and writes nothing, even at a revision since moved on", async () => {
    const party = await withGroups();
    const lineId = party.fired.lineIds[0]!;
    const body = {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
      items: [{ lineId, quantity: "1" }],
    };
    const first = await call("POST", `/api/parties/${party.partyId}/served`, body);
    const before = { ...(await snapshot(party)), served: await servedOf(lineId) };

    const again = await call("POST", `/api/parties/${party.partyId}/served`, body);

    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(again.json).toEqual(first.json);
    expect({ ...(await snapshot(party)), served: await servedOf(lineId) }).toEqual(before);
  });

  it("answers each refusal with its status, writing nothing", async () => {
    const party = await withGroups();
    const lineId = party.fired.lineIds[0]!;
    const held = party.cake.lineIds[0]!;
    const [cakeLine] = await inTx(venue, (tx) =>
      tx
        .select({ lineNo: workingOrderLines.lineNo, tabId: workingOrderLines.workingOrderId })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.id, held)),
    );
    const [beerLine] = await inTx(venue, (tx) =>
      tx
        .select({ lineNo: workingOrderLines.lineNo })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.id, lineId)),
    );
    const used = randomUUID();
    await call("POST", `/api/parties/${party.partyId}/served`, {
      submissionId: used,
      expectedPartyRevision: await revisionOf(party.partyId),
      items: [{ lineId, quantity: "1" }],
    });
    const before = { ...(await snapshot(party)), served: await servedOf(lineId) };
    const revision = await revisionOf(party.partyId);
    const at = (extra: Record<string, unknown>) => ({
      submissionId: randomUUID(),
      expectedPartyRevision: revision,
      ...extra,
    });
    const base = `/api/parties/${party.partyId}`;

    const cases: [string, unknown, number, unknown][] = [
      [
        `${base}/served`,
        at({ items: [{ lineId, quantity: "1" }] }),
        400,
        refusal("tab.serve_quantity_invalid", {
          tabId: party.tabId,
          lineNo: beerLine!.lineNo,
          quantity: "1",
        }),
      ],
      [
        `${base}/unserved`,
        at({ items: [{ lineId, quantity: "2" }] }),
        400,
        refusal("tab.serve_quantity_invalid", {
          tabId: party.tabId,
          lineNo: beerLine!.lineNo,
          quantity: "2",
        }),
      ],
      [
        `${base}/served`,
        at({ items: [{ lineId: held, quantity: "1" }] }),
        409,
        refusal("group.line_held", { tabId: cakeLine!.tabId, lineNo: cakeLine!.lineNo }),
      ],
      [
        `${base}/groups/${party.cake.id}/served`,
        at({}),
        409,
        refusal("group.line_held", { tabId: cakeLine!.tabId, lineNo: cakeLine!.lineNo }),
      ],
      [
        `${base}/served`,
        at({ items: [{ lineId: randomUUID(), quantity: "1" }] }),
        400,
        refusal("group.not_found"),
      ],
      [
        `${base}/unserved`,
        at({ items: [{ lineId: randomUUID(), quantity: "1" }] }),
        400,
        refusal("group.not_found"),
      ],
      [
        `${base}/groups/not-a-uuid/served`,
        at({}),
        404,
        refusal("group.not_found", { groupId: "not-a-uuid" }),
      ],
      [
        `${base}/served`,
        { submissionId: randomUUID(), expectedPartyRevision: revision - 1, items: [] },
        409,
        refusal("party.out_of_date", { partyId: party.partyId, revision }),
      ],
      [
        `${base}/unserved`,
        { submissionId: used, expectedPartyRevision: revision, items: [{ lineId, quantity: "1" }] },
        409,
        refusal("submission.id_reused", { submissionId: used }),
      ],
      [
        `${base}/served`,
        { expectedPartyRevision: revision, items: [] },
        400,
        refusal("management.request_invalid", { field: "submissionId" }),
      ],
      [
        `${base}/groups/${party.fired.id}/served`,
        { submissionId: randomUUID() },
        400,
        refusal("management.request_invalid", { field: "expectedPartyRevision" }),
      ],
      [
        `${base}/served`,
        at({ items: {} }),
        400,
        refusal("management.request_invalid", { field: "items" }),
      ],
      [
        `${base}/served`,
        at({ items: [] }),
        400,
        refusal("management.request_invalid", { field: "items" }),
      ],
    ];
    for (const [path, body, status, error] of cases) {
      const answer = await call("POST", path, body);
      expect([path, answer.status, answer.json]).toEqual([path, status, error]);
    }
    expect({ ...(await snapshot(party)), served: await servedOf(lineId) }).toEqual(before);
  });
});

describe("POST /api/parties/:id/served refusals that need their own setup", () => {
  it("refuses 409 group.line_held for a held line outside any group that needs no kitchen", async () => {
    const party = await seated();
    const [octopusProduct] = await inTx(venue, (tx) =>
      tx.select({ id: products.id }).from(products).where(eq(products.name, "Octopus")),
    );
    const octopusRoutingCell = {
      row: { kind: "product" as const, productId: octopusProduct!.id },
      zoneId: null,
    };
    await inTx(venue, (tx) => setRoutingCell(tx, octopusRoutingCell, { kind: "no_preparation" }));
    try {
      const makers = await inTx(venue, (tx) =>
        resolveMakers(tx, null, [octopusProduct!.id], new Date()),
      );
      expect(makers.get(octopusProduct!.id)).toMatchObject({
        kind: "made",
        route: { kind: "no_preparation" },
      });
      await inTx(venue, (tx) =>
        addTabRound(tx, venue.cfg, party.tabId, [{ ...dish("Octopus"), hold: true }]),
      );
    } finally {
      await inTx(venue, (tx) => clearRoutingCell(tx, octopusRoutingCell));
    }
    const [line] = await inTx(venue, (tx) =>
      tx
        .select({ id: workingOrderLines.id, lineNo: workingOrderLines.lineNo })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, party.tabId)),
    );
    const beforeServe = await snapshot(party);

    const refused = await call("POST", `/api/parties/${party.partyId}/served`, {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
      items: [{ lineId: line!.id, quantity: "1" }],
    });

    expect(refused.status).toBe(409);
    expect(refused.json).toEqual(
      refusal("group.line_held", { tabId: party.tabId, lineNo: line!.lineNo }),
    );
    expect(await snapshot(party)).toEqual(beforeServe);
  });

  it("refuses 404 group.not_found for another party's group", async () => {
    const party = await withGroups();
    const other = await withGroups();
    const before = await snapshot(party);

    const refused = await call(
      "POST",
      `/api/parties/${party.partyId}/groups/${other.fired.id}/served`,
      { submissionId: randomUUID(), expectedPartyRevision: await revisionOf(party.partyId) },
    );

    expect(refused.status).toBe(404);
    expect(refused.json).toEqual(refusal("group.not_found", { groupId: other.fired.id }));
    expect(await snapshot(party)).toEqual(before);
  });
});

describe("the served routes while a card payment runs on the bill", () => {
  it("takes each served route while a card payment runs on the bill, moving the party's revision and never the bill's", async () => {
    const party = await seated();
    const submitted = await submitGrouped(party, [
      { lines: [dish("Small beer", "2")], release: "fire" },
    ]);
    const fired = (submitted.json as unknown as SubmitAnswer).groups[0]!;
    const lineId = fired.lineIds[0]!;
    // Taken before the setup serve, so a stray write every served mark makes alike still shows.
    const before = await snapshot(party);
    // One of the two served, so a serve, an undo and the group's serve are each valid.
    await call("POST", `/api/parties/${party.partyId}/served`, {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
      items: [{ lineId, quantity: "1" }],
    });
    const paymentId = await inTx(venue, (tx) => seedPendingCardPayment(tx, party.tabId));
    try {
      const bill = await billOf(party.tabId);
      const base = `/api/parties/${party.partyId}`;
      for (const [path, extra, servedAfter] of [
        [`${base}/served`, { items: [{ lineId, quantity: "1" }] }, true],
        [`${base}/unserved`, { items: [{ lineId, quantity: "1" }] }, false],
        [`${base}/groups/${fired.id}/served`, {}, true],
      ] as const) {
        const revision = await revisionOf(party.partyId);
        const taken = await call("POST", path, {
          submissionId: randomUUID(),
          expectedPartyRevision: revision,
          ...extra,
        });
        expect([path, taken.status, taken.json]).toEqual([path, 200, { revision: revision + 1 }]);
        expect([path, (await servedOf(lineId)).servedAt !== null]).toEqual([path, servedAfter]);
      }
      expect(await billOf(party.tabId)).toEqual(bill);
      // The setup serve and the three routes each record a command and bump the party, whose
      // revision the groups answer carries.
      expect({ ...(await snapshot(party)), served: await servedOf(lineId) }).toEqual({
        ...before,
        revision: before.revision + 4,
        commands: before.commands + 4,
        groups: { ...before.groups, revision: before.revision + 4 },
        served: { servedQuantity: 2000, servedAt: expect.any(String) },
      });
    } finally {
      await inTx(venue, (tx) =>
        tx
          .update(billPayments)
          .set({ state: "failed", failedAt: new Date().toISOString() })
          .where(eq(billPayments.id, paymentId)),
      );
    }
  });

  it("takes a served mark while a card is at the reader for the bill, and the card then completes on it", async () => {
    const party = await seated();
    const submitted = await submit(party.partyId, [
      { lines: [dish("Small beer", "2")], release: "fire" },
    ]);
    const fired = (submitted.json as unknown as SubmitAnswer).groups[0]!;
    const release = venue.card.holdNextCollect();
    const calls = venue.card.collectCalls.length;
    const paying = call("POST", `/api/working-orders/${party.tabId}/payments`, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "3.00",
      method: "card",
      entry: "reader",
      applied: "3.00",
      tip: "0.00",
    });
    await vi.waitFor(() => expect(venue.card.collectCalls.length).toBe(calls + 1));

    const served = await call("POST", `/api/parties/${party.partyId}/groups/${fired.id}/served`, {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
    });
    release();
    const paid = await paying;

    expect(served.status).toBe(200);
    expect((await servedOf(fired.lineIds[0]!)).servedAt).not.toBeNull();
    expect(paid.status).toBe(200);
    expect(paid.json).toMatchObject({
      outcome: "received",
      payment: { state: "received", applied: "3.00" },
      balance: { received: "3.00", reserved: "0.00", outstanding: "3.00" },
    });
  });
});

describe("the group routes without a session", () => {
  it("refuse every route 401 session.required, writing nothing", async () => {
    const party = await withGroups();
    const before = await snapshot(party);
    const body = {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
    };
    const base = `/api/parties/${party.partyId}/groups`;

    const answers = [
      await send(venue.app, "", "GET", base),
      await send(venue.app, "", "POST", base, {
        ...body,
        groups: [{ lines: [dish("Octopus")], release: "hold" }],
      }),
      await send(venue.app, "", "POST", `${base}/${party.cake.id}/fire`, body),
      await send(venue.app, "", "PUT", `${base}/order`, {
        ...body,
        heldGroupIds: [party.croquettes.id, party.cake.id],
      }),
      await send(venue.app, "", "POST", `${base}/move`, {
        ...body,
        moves: [{ lineId: party.cake.lineIds[0], quantity: "1" }],
        target: "new",
      }),
    ];

    for (const answer of answers) {
      expect(answer.status).toBe(401);
      expect(answer.json).toMatchObject({ code: "session.required" });
    }
    expect(await snapshot(party)).toEqual(before);
  });
});

/** The kitchen's items for a group's dishes. */
async function groupTickets(groupId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({
        state: ticketItems.state,
        firedAt: ticketItems.firedAt,
      })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(eq(workingOrderLines.groupId, groupId))
      .orderBy(ticketItems.id),
  );
}

async function passSnapshot(party: { partyId: string; tabId: string }, groupId: string) {
  return { ...(await snapshot(party)), tickets: await groupTickets(groupId) };
}

describe.each(["ready"] as const)("POST /api/parties/:id/groups/:gid/%s", (step) => {
  const path = (partyId: string, groupId: string) =>
    `/api/parties/${partyId}/groups/${groupId}/${step}`;

  it("answers a repeat with the first answer and writes nothing", async () => {
    const party = await withGroups();
    const body = { submissionId: randomUUID(), expectedPartyRevision: party.revision + 1 };
    const first = await call("POST", path(party.partyId, party.fired.id), body);
    const before = await passSnapshot(party, party.fired.id);

    const again = await call("POST", path(party.partyId, party.fired.id), body);

    expect(first.status).toBe(200);
    expect(first.json).toEqual({ revision: party.revision + 2 });
    expect(again.status).toBe(200);
    expect(again.json).toEqual(first.json);
    expect(await passSnapshot(party, party.fired.id)).toEqual(before);
  });

  it("refuses 409 submission.id_reused for an id first used on another group, and 409 party.out_of_date for a stale revision", async () => {
    const party = await withGroups();
    const submissionId = randomUUID();
    await call("POST", path(party.partyId, party.fired.id), {
      submissionId,
      expectedPartyRevision: await revisionOf(party.partyId),
    });
    const before = await passSnapshot(party, party.fired.id);

    const reused = await call("POST", path(party.partyId, party.cake.id), {
      submissionId,
      expectedPartyRevision: await revisionOf(party.partyId),
    });
    const stale = await call("POST", path(party.partyId, party.fired.id), {
      submissionId: randomUUID(),
      expectedPartyRevision: party.revision,
    });

    expect(reused.status).toBe(409);
    expect(reused.json).toEqual(refusal("submission.id_reused", { submissionId }));
    expect(stale.status).toBe(409);
    expect(stale.json).toEqual(
      refusal("party.out_of_date", {
        partyId: party.partyId,
        revision: await revisionOf(party.partyId),
      }),
    );
    expect(await passSnapshot(party, party.fired.id)).toEqual(before);
  });

  it("refuses 404 group.not_found for an unknown group and for an id that is not one", async () => {
    const party = await withGroups();
    const before = await snapshot(party);

    for (const groupId of [randomUUID(), "not-a-uuid"]) {
      const refused = await call("POST", path(party.partyId, groupId), {
        submissionId: randomUUID(),
        expectedPartyRevision: await revisionOf(party.partyId),
      });

      expect(refused.status).toBe(404);
      expect(refused.json).toEqual(refusal("group.not_found", { groupId }));
    }
    expect(await snapshot(party)).toEqual(before);
  });

  it("refuses 409 party.not_open for a party that does not exist", async () => {
    const partyId = randomUUID();

    const refused = await call("POST", path(partyId, randomUUID()), {
      submissionId: randomUUID(),
      expectedPartyRevision: 0,
    });

    expect(refused.status).toBe(409);
    expect(refused.json).toEqual(refusal("party.not_open", { partyId }));
  });

  it.each([
    ["body", null],
    ["submissionId", { expectedPartyRevision: 0 }],
    ["expectedPartyRevision", { submissionId: "s" }],
  ] as const)("refuses 400 management.request_invalid naming %s for %j", async (field, body) => {
    const party = await withGroups();
    const before = await snapshot(party);

    const refused = await call("POST", path(party.partyId, party.fired.id), body);

    expect(refused.status).toBe(400);
    expect(refused.json).toEqual(refusal("management.request_invalid", { field }));
    expect(await snapshot(party)).toEqual(before);
  });

  it("refuses 401 session.required without a session, writing nothing", async () => {
    const party = await withGroups();
    const before = await passSnapshot(party, party.fired.id);

    const refused = await send(venue.app, "", "POST", path(party.partyId, party.fired.id), {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
    });

    expect(refused.status).toBe(401);
    expect(refused.json).toMatchObject({ code: "session.required" });
    expect(await passSnapshot(party, party.fired.id)).toEqual(before);
  });
});

describe("the pass routes, one after the other", () => {
  it.each(["queued", "ready", "held", "stale", "reused", "unknown"] as const)(
    "retired group Away cannot write or replay for %s work",
    async (state) => {
      const party = await withGroups();
      const submissionId = randomUUID();
      if (state === "ready" || state === "reused") {
        const readied = await call(
          "POST",
          `/api/parties/${party.partyId}/groups/${party.fired.id}/ready`,
          { submissionId, expectedPartyRevision: await revisionOf(party.partyId) },
        );
        expect(readied.status).toBe(200);
      }
      const groupId =
        state === "held" ? party.cake.id : state === "unknown" ? randomUUID() : party.fired.id;
      const body = {
        submissionId,
        expectedPartyRevision: state === "stale" ? 0 : await revisionOf(party.partyId),
      };
      const stored = () =>
        inTx(venue, async (tx) => ({
          party: await tx.select().from(parties).where(eq(parties.id, party.partyId)),
          groups: await tx.select().from(orderGroups).where(eq(orderGroups.partyId, party.partyId)),
          items: await ticketItemsWithBill(tx).where(
            eq(workingOrderLines.workingOrderId, party.tabId),
          ),
          events: await tx
            .select()
            .from(orderEvents)
            .where(
              and(eq(orderEvents.partyId, party.partyId), sql`${orderEvents.kind} like 'group.%'`),
            ),
          commands: await tx
            .select()
            .from(serviceCommands)
            .where(eq(serviceCommands.scopeId, party.partyId)),
        }));
      const before = await stored();

      for (const cookie of [venue.cookie, ""]) {
        for (let attempt = 0; attempt < 2; attempt++) {
          const response = await venue.app.request(
            `/api/parties/${party.partyId}/groups/${groupId}/away`,
            {
              method: "POST",
              headers: { cookie, "content-type": "application/json" },
              body: JSON.stringify(body),
            },
          );

          expect(response.status).toBe(404);
          expect(await response.text()).toBe("404 Not Found");
          expect(await stored()).toEqual(before);
        }
      }
    },
  );

  it("bumps fired food ready, then refuses retired Away without changing the party", async () => {
    const party = await withGroups();
    const before = await groupTickets(party.fired.id);
    expect(before.length).toBeGreaterThan(0);
    expect(before.every((item) => item.state === "queued" && item.firedAt !== null)).toBe(true);

    const readied = await call(
      "POST",
      `/api/parties/${party.partyId}/groups/${party.fired.id}/ready`,
      {
        submissionId: randomUUID(),
        expectedPartyRevision: party.revision + 1,
      },
    );

    expect(readied.status).toBe(200);
    expect(readied.json).toEqual({ revision: party.revision + 2 });
    expect((await groupTickets(party.fired.id)).map((item) => [item.state])).toEqual(
      before.map(() => ["ready"]),
    );
    const listed = (await call("GET", `/api/parties/${party.partyId}/groups`)).json as unknown as {
      groups: { id: string; ready?: boolean }[];
    };
    expect(listed.groups.map((group) => group.ready ?? false)).toEqual([true, false, false]);

    const beforeAway = await passSnapshot(party, party.fired.id);
    const sent = await venue.app.request(
      `/api/parties/${party.partyId}/groups/${party.fired.id}/away`,
      {
        method: "POST",
        headers: { cookie: venue.cookie, "content-type": "application/json" },
        body: JSON.stringify({
          submissionId: randomUUID(),
          expectedPartyRevision: party.revision + 2,
        }),
      },
    );

    expect(sent.status).toBe(404);
    expect(await passSnapshot(party, party.fired.id)).toEqual(beforeAway);
  });
});

/** The held or fired groups' reminders, as the groups read shows them. */
async function remindAts(partyId: string) {
  const listed = (await call("GET", `/api/parties/${partyId}/groups`)).json as unknown as {
    groups: { id: string; remindAt: string | null }[];
  };
  return Object.fromEntries(listed.groups.map((group) => [group.id, group.remindAt]));
}

describe("POST /api/parties/:id/groups/:gid/snooze and GET /api/parties/:id/current-orders", () => {
  it("crosses into Forgotten without another send and drops the warning on closure", async () => {
    const start = Date.now();
    vi.setSystemTime(start);
    try {
      const course = await inTx(venue, (tx) => createCourse(tx, { name: randomUUID() }));
      const party = await withGroups(course.id);
      const url = `/api/parties/${party.partyId}/current-orders`;
      const [station] = await inTx(venue, (tx) =>
        tx
          .select({ limit: kitchenStations.forgottenAfterMinutes })
          .from(ticketItems)
          .innerJoin(kitchenStations, eq(ticketItems.stationId, kitchenStations.id))
          .where(eq(ticketItems.workingOrderLineId, party.fired.lineIds[0]!)),
      );
      const wait = {
        workingOrderId: party.tabId,
        groupId: party.fired.id,
        courseId: course.id,
        waitingSince: new Date(start).toISOString(),
      };
      const fresh = await call("GET", url);
      expect(fresh.status).toBe(200);
      expect(fresh.json).not.toHaveProperty("courseLateness");
      const forgotten = start + station!.limit * 60_000;
      vi.setSystemTime(forgotten - 1);
      expect((await call("GET", url)).json.courseLateness).toEqual([{ ...wait, band: "overdue" }]);
      vi.setSystemTime(forgotten);
      expect((await call("GET", url)).json.courseLateness).toEqual([
        { ...wait, band: "forgotten" },
      ]);
      await inTx(venue, (tx) =>
        tx
          .update(parties)
          .set({ state: "closed", closedAt: new Date().toISOString() })
          .where(eq(parties.id, party.partyId)),
      );
      const closed = await call("GET", url);
      expect(closed.status).toBe(200);
      expect(closed.json).not.toHaveProperty("courseLateness");
    } finally {
      vi.useRealTimers();
    }
  });

  it("includes each sent line's recorded course in the Current orders response", async () => {
    const party = await seated();
    const mains = await inTx(venue, (tx) => createCourse(tx, { name: `Mains-${randomUUID()}` }));
    const submitted = await call("POST", `/api/parties/${party.partyId}/groups`, {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
      groups: [{ release: "hold", lines: [{ ...dish("Tarta"), courseId: mains.id }] }],
    });
    expect(submitted.status).toBe(200);

    const read = await call("GET", `/api/parties/${party.partyId}/current-orders`);

    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({
      groups: [{ rows: [{ courseId: mains.id }] }],
    });
  });

  it("snoozes the group waiting by whole minutes, answering the party's revision, and Current orders shows the reminder once the work ahead is served", async () => {
    const course = await inTx(venue, (tx) => createCourse(tx, { name: "First course" }));
    const party = await withGroups(course.id);
    const revision = await revisionOf(party.partyId);
    const from = Date.now();

    const snoozed = await call(
      "POST",
      `/api/parties/${party.partyId}/groups/${party.cake.id}/snooze`,
      { submissionId: randomUUID(), expectedPartyRevision: revision, minutes: 5 },
    );

    expect(snoozed.status).toBe(200);
    expect(snoozed.json).toEqual({ revision: revision + 1 });
    const remindAt = (await remindAts(party.partyId))[party.cake.id]!;
    const ahead = Date.parse(remindAt) - from;
    expect(ahead).toBeGreaterThanOrEqual(5 * 60_000);
    expect(ahead).toBeLessThanOrEqual(5 * 60_000 + (Date.now() - from));

    const waiting = await call("GET", `/api/parties/${party.partyId}/current-orders`);
    expect(waiting.status).toBe(200);
    expect(waiting.json).toMatchObject({
      revision: revision + 1,
      reminder: { groupId: party.cake.id, dueAt: null },
      groups: [
        { id: party.fired.id, state: "fired", sentAt: expect.any(String), sentBy: "Anna" },
        { id: party.cake.id, state: "held", remindAt, sentAt: expect.any(String), sentBy: "Anna" },
        {
          id: party.croquettes.id,
          state: "held",
          remindAt: null,
          sentAt: expect.any(String),
          sentBy: "Anna",
        },
      ],
      ungrouped: [],
    });

    const served = await call(
      "POST",
      `/api/parties/${party.partyId}/groups/${party.fired.id}/served`,
      { submissionId: randomUUID(), expectedPartyRevision: revision + 1 },
    );
    expect(served.status).toBe(200);
    const { servedAt } = await servedOf(party.fired.lineIds[0]!);
    const naturalDueAt = new Date(Date.parse(servedAt!) + 10 * 60_000).toISOString();
    expect(naturalDueAt > remindAt).toBe(true);
    const due = await call("GET", `/api/parties/${party.partyId}/current-orders`);
    expect(due.json).toMatchObject({
      revision: revision + 2,
      reminder: { groupId: party.cake.id, dueAt: naturalDueAt },
    });
  });

  it("answers each snooze refusal with its status, writing nothing", async () => {
    const party = await withGroups();
    const used = randomUUID();
    await call("POST", `/api/parties/${party.partyId}/groups/${party.cake.id}/snooze`, {
      submissionId: used,
      expectedPartyRevision: await revisionOf(party.partyId),
      minutes: 5,
    });
    const before = { ...(await snapshot(party)), remindAts: await remindAts(party.partyId) };
    const revision = await revisionOf(party.partyId);
    const at = (extra: Record<string, unknown>) => ({
      submissionId: randomUUID(),
      expectedPartyRevision: revision,
      ...extra,
    });
    const base = `/api/parties/${party.partyId}/groups`;
    const cake = `${base}/${party.cake.id}/snooze`;
    const unknown = randomUUID();
    const minutesInvalid = refusal("management.request_invalid", { field: "minutes" });

    const cases: [string, unknown, number, unknown][] = [
      [
        `${base}/not-a-uuid/snooze`,
        at({ minutes: 5 }),
        404,
        refusal("group.not_found", { groupId: "not-a-uuid" }),
      ],
      [
        `${base}/${unknown}/snooze`,
        at({ minutes: 5 }),
        404,
        refusal("group.not_found", { groupId: unknown }),
      ],
      [
        `${base}/${party.fired.id}/snooze`,
        at({ minutes: 5 }),
        409,
        refusal("group.not_held", { groupId: party.fired.id }),
      ],
      [
        `${base}/${party.croquettes.id}/snooze`,
        at({ minutes: 5 }),
        409,
        refusal("group.not_waiting", { groupId: party.croquettes.id }),
      ],
      [cake, at({ minutes: 0 }), 400, minutesInvalid],
      [cake, at({ minutes: 121 }), 400, minutesInvalid],
      [cake, at({ minutes: 2.5 }), 400, minutesInvalid],
      [cake, at({ minutes: "5" }), 400, minutesInvalid],
      [cake, at({ minutes: null }), 400, minutesInvalid],
      [cake, at({}), 400, minutesInvalid],
      [
        cake,
        { submissionId: randomUUID(), expectedPartyRevision: revision - 1, minutes: 5 },
        409,
        refusal("party.out_of_date", { partyId: party.partyId, revision }),
      ],
      [
        cake,
        { submissionId: used, expectedPartyRevision: revision, minutes: 10 },
        409,
        refusal("submission.id_reused", { submissionId: used }),
      ],
      [
        cake,
        { expectedPartyRevision: revision, minutes: 5 },
        400,
        refusal("management.request_invalid", { field: "submissionId" }),
      ],
      [
        cake,
        { submissionId: randomUUID(), minutes: 5 },
        400,
        refusal("management.request_invalid", { field: "expectedPartyRevision" }),
      ],
      [
        `/api/parties/not-a-party/groups/${party.cake.id}/snooze`,
        at({ minutes: 5 }),
        409,
        refusal("party.not_open", { partyId: "not-a-party" }),
      ],
    ];
    for (const [path, body, status, error] of cases) {
      const answer = await call("POST", path, body);
      expect([path, body, answer.status, answer.json]).toEqual([path, body, status, error]);
    }
    expect({ ...(await snapshot(party)), remindAts: await remindAts(party.partyId) }).toEqual(
      before,
    );
  });

  it("refuses 409 party.not_open for Current orders of a party that does not exist, and of an id that is not one", async () => {
    const unknown = randomUUID();

    const absent = await call("GET", `/api/parties/${unknown}/current-orders`);
    const malformed = await call("GET", `/api/parties/not-a-party/current-orders`);

    expect(absent.status).toBe(409);
    expect(absent.json).toEqual(refusal("party.not_open", { partyId: unknown }));
    expect(malformed.status).toBe(409);
    expect(malformed.json).toEqual(refusal("party.not_open", { partyId: "not-a-party" }));
  });

  it("refuses both routes 401 session.required without a session, writing nothing", async () => {
    const party = await withGroups();
    const before = { ...(await snapshot(party)), remindAts: await remindAts(party.partyId) };

    const answers = [
      await send(venue.app, "", "GET", `/api/parties/${party.partyId}/current-orders`),
      await send(
        venue.app,
        "",
        "POST",
        `/api/parties/${party.partyId}/groups/${party.cake.id}/snooze`,
        {
          submissionId: randomUUID(),
          expectedPartyRevision: await revisionOf(party.partyId),
          minutes: 5,
        },
      ),
    ];

    for (const answer of answers) {
      expect(answer.status).toBe(401);
      expect(answer.json).toMatchObject({ code: "session.required" });
    }
    expect({ ...(await snapshot(party)), remindAts: await remindAts(party.partyId) }).toEqual(
      before,
    );
  });
});

describe("POST /api/parties/:id/groups/:gid/unsnooze", () => {
  it("clears the waiting group's snooze, answering the party's revision", async () => {
    const party = await withGroups();
    await call("POST", `/api/parties/${party.partyId}/groups/${party.cake.id}/snooze`, {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
      minutes: 5,
    });
    expect((await remindAts(party.partyId))[party.cake.id]).not.toBeNull();
    const revision = await revisionOf(party.partyId);

    const cleared = await call(
      "POST",
      `/api/parties/${party.partyId}/groups/${party.cake.id}/unsnooze`,
      { submissionId: randomUUID(), expectedPartyRevision: revision },
    );

    expect(cleared.status).toBe(200);
    expect(cleared.json).toEqual({ revision: revision + 1 });
    expect((await remindAts(party.partyId))[party.cake.id]).toBeNull();
  });

  it("answers each unsnooze refusal with its status, writing nothing", async () => {
    const party = await withGroups();
    const used = randomUUID();
    await call("POST", `/api/parties/${party.partyId}/groups/${party.cake.id}/unsnooze`, {
      submissionId: used,
      expectedPartyRevision: await revisionOf(party.partyId),
    });
    await call("POST", `/api/parties/${party.partyId}/groups/${party.cake.id}/snooze`, {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
      minutes: 5,
    });
    const before = { ...(await snapshot(party)), remindAts: await remindAts(party.partyId) };
    const revision = await revisionOf(party.partyId);
    const at = () => ({ submissionId: randomUUID(), expectedPartyRevision: revision });
    const base = `/api/parties/${party.partyId}/groups`;
    const cake = `${base}/${party.cake.id}/unsnooze`;
    const unknown = randomUUID();

    const cases: [string, unknown, number, unknown][] = [
      [
        `${base}/not-a-uuid/unsnooze`,
        at(),
        404,
        refusal("group.not_found", { groupId: "not-a-uuid" }),
      ],
      [`${base}/${unknown}/unsnooze`, at(), 404, refusal("group.not_found", { groupId: unknown })],
      [
        `${base}/${party.fired.id}/unsnooze`,
        at(),
        409,
        refusal("group.not_held", { groupId: party.fired.id }),
      ],
      [
        `${base}/${party.croquettes.id}/unsnooze`,
        at(),
        409,
        refusal("group.not_waiting", { groupId: party.croquettes.id }),
      ],
      [
        cake,
        { submissionId: randomUUID(), expectedPartyRevision: revision - 1 },
        409,
        refusal("party.out_of_date", { partyId: party.partyId, revision }),
      ],
      [
        `${base}/${party.croquettes.id}/unsnooze`,
        { submissionId: used, expectedPartyRevision: revision },
        409,
        refusal("submission.id_reused", { submissionId: used }),
      ],
      [
        cake,
        { expectedPartyRevision: revision },
        400,
        refusal("management.request_invalid", { field: "submissionId" }),
      ],
      [
        cake,
        { submissionId: randomUUID() },
        400,
        refusal("management.request_invalid", { field: "expectedPartyRevision" }),
      ],
      [
        `/api/parties/not-a-party/groups/${party.cake.id}/unsnooze`,
        at(),
        409,
        refusal("party.not_open", { partyId: "not-a-party" }),
      ],
    ];
    for (const [path, body, status, error] of cases) {
      const answer = await call("POST", path, body);
      expect([path, body, answer.status, answer.json]).toEqual([path, body, status, error]);
    }
    expect({ ...(await snapshot(party)), remindAts: await remindAts(party.partyId) }).toEqual(
      before,
    );
  });

  it("refuses 401 session.required without a session, writing nothing", async () => {
    const party = await withGroups();
    const before = { ...(await snapshot(party)), remindAts: await remindAts(party.partyId) };

    const answer = await send(
      venue.app,
      "",
      "POST",
      `/api/parties/${party.partyId}/groups/${party.cake.id}/unsnooze`,
      { submissionId: randomUUID(), expectedPartyRevision: await revisionOf(party.partyId) },
    );

    expect(answer.status).toBe(401);
    expect(answer.json).toMatchObject({ code: "session.required" });
    expect({ ...(await snapshot(party)), remindAts: await remindAts(party.partyId) }).toEqual(
      before,
    );
  });
});

describe("POST /api/parties/:id/groups/split-line", () => {
  async function heldTwo() {
    const party = await seated();
    const submitted = await submitGrouped(party, [
      { lines: [dish("Tarta", "2")], release: "hold" },
    ]);
    expect(submitted.status).toBe(200);
    const lineId = (submitted.json as unknown as SubmitAnswer).groups[0]!.lineIds[0]!;
    return { party, lineId };
  }

  /** A split whose body names nobody, sent with the person header naming `personId`. */
  async function splitNamingIn(
    partyId: string,
    lineId: string,
    personId: string,
    expectedPartyRevision: number,
  ) {
    const path = `/api/parties/${partyId}/groups/split-line`;
    return send(
      venue.app,
      venue.cookie,
      "POST",
      path,
      await observedGroupCompositionBody(venue.db, path, {
        submissionId: randomUUID(),
        expectedPartyRevision,
        lineId,
      }),
      { [PERSON_HEADER]: personId },
    );
  }

  it("refuses 409 session.person_not_signed_in for a split naming someone else, changing nothing, and goes through once it names the session's person", async () => {
    const { party, lineId } = await heldTwo();
    const splitNaming = async (personId: string) =>
      splitNamingIn(party.partyId, lineId, personId, await revisionOf(party.partyId));
    const before = await snapshot(party);

    for (const named of [venue.adminId, venue.adminId.toUpperCase()]) {
      const refused = await splitNaming(named);
      expect(refused.status).toBe(409);
      expect(refused.json).toEqual(
        refusal("session.person_not_signed_in", { personId: venue.adminId }),
      );
    }
    expect(await snapshot(party)).toEqual(before);

    const taken = await splitNaming(venue.operatorId);
    expect(taken.status).toBe(200);
    expect(taken.json).toEqual({ revision: before.revision + 1 });
    const after = await snapshot(party);
    expect(after).not.toEqual(before);
    expect(after.lines.length).toBeGreaterThan(before.lines.length);
  });

  it("goes through when the session's person is named with a capitalised id", async () => {
    const { party, lineId } = await heldTwo();
    const expectedPartyRevision = await revisionOf(party.partyId);

    const taken = await splitNamingIn(
      party.partyId,
      lineId,
      venue.operatorId.toUpperCase(),
      expectedPartyRevision,
    );

    expect(taken.status).toBe(200);
    expect(taken.json).toEqual({ revision: expectedPartyRevision + 1 });
  });

  it("splits the stored quantity into single units under one revision and replays without writing", async () => {
    const party = await seated();
    const submitted = await submitGrouped(party, [
      { lines: [dish("Tarta", "4")], release: "hold" },
    ]);
    expect(submitted.status).toBe(200);
    const group = (submitted.json as unknown as SubmitAnswer).groups[0]!;
    const body = {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
      lineId: group.lineIds[0],
    };
    const path = `/api/parties/${party.partyId}/groups/split-line`;
    const beforeCommands = await commandCount(party.partyId);
    const beforeEvents = await eventCount(party.partyId);
    const [billBefore] = await inTx(venue, (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, party.tabId)),
    );
    const [original] = await inTx(venue, (tx) =>
      tx.select().from(workingOrderLines).where(eq(workingOrderLines.id, body.lineId!)),
    );
    const answer = await call("POST", path, body);
    expect(answer.status).toBe(200);
    expect(answer.json).toEqual({ revision: body.expectedPartyRevision + 1 });
    const rows = await inTx(venue, (tx) =>
      tx
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, party.tabId))
        .orderBy(workingOrderLines.lineNo),
    );
    expect(rows.map((row) => [row.quantity, row.groupId, row.unitPriceGross])).toEqual(
      Array.from({ length: 4 }, () => [1000, group.id, original!.unitPriceGross]),
    );
    expect(
      rows.map((row) => [
        row.name,
        row.descriptions,
        row.optionSnapshots,
        row.creditedTo,
        row.classification,
      ]),
    ).toEqual(
      Array.from({ length: 4 }, () => [
        original!.name,
        original!.descriptions,
        original!.optionSnapshots,
        original!.creditedTo,
        original!.classification,
      ]),
    );
    expect(rows.reduce((total, row) => total + row.lineTotal, 0)).toBe(original!.lineTotal);
    expect(rows[0]!.id).toBe(original!.id);
    expect(new Set(rows.map((row) => row.id)).size).toBe(4);
    expect(await commandCount(party.partyId)).toBe(beforeCommands + 1);
    const [billAfter] = await inTx(venue, (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, party.tabId)),
    );
    expect(billAfter!.revision).toBe(billBefore!.revision + 1);
    expect(await eventCount(party.partyId)).toBe(beforeEvents + 1);
    const [event] = await inTx(venue, (tx) =>
      tx
        .select()
        .from(orderEvents)
        .where(
          and(eq(orderEvents.partyId, party.partyId), eq(orderEvents.kind, "group.lines_moved")),
        ),
    );
    expect(event).toMatchObject({
      groupId: group.id,
      actorId: original!.creditedTo,
      detail: { splitLineId: original!.id },
    });
    const before = await snapshot(party);
    expect((await call("POST", path, body)).json).toEqual(answer.json);
    expect(await snapshot(party)).toEqual(before);
    const reused = await call("POST", path, { ...body, lineId: randomUUID() });
    expect(reused.status).toBe(409);
    expect(reused.json).toEqual(
      refusal("submission.id_reused", { submissionId: body.submissionId }),
    );
  });
  it("rolls back the first unit when a later split is refused, including revisions, kitchen items and command history", async () => {
    const party = await seated();
    const submitted = await submitGrouped(party, [
      { lines: [dish("Tarta", "4")], release: "hold" },
    ]);
    expect(submitted.status).toBe(200);
    const group = (submitted.json as unknown as SubmitAnswer).groups[0]!;
    const read = async () => ({
      state: await snapshot(party),
      rows: await inTx(venue, (tx) =>
        tx
          .select()
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, party.tabId))
          .orderBy(workingOrderLines.id),
      ),
      bills: await inTx(venue, (tx) =>
        tx.select().from(workingOrders).where(eq(workingOrders.id, party.tabId)),
      ),
      tickets: await inTx(venue, (tx) =>
        ticketItemsWithBill(tx)
          .where(eq(workingOrderLines.workingOrderId, party.tabId))
          .orderBy(ticketItems.id),
      ),
    });
    const before = await read();
    const copy = lineServiceState.splitLineServiceState;
    let copies = 0;
    const fail = vi
      .spyOn(lineServiceState, "splitLineServiceState")
      .mockImplementation(async (...args) => {
        if (++copies === 2) throw new AppError("group.not_held", { groupId: group.id });
        return copy(...args);
      });
    try {
      const answer = await call("POST", `/api/parties/${party.partyId}/groups/split-line`, {
        submissionId: randomUUID(),
        expectedPartyRevision: await revisionOf(party.partyId),
        lineId: group.lineIds[0],
      });
      expect(answer.status).toBe(409);
      expect(answer.json).toEqual(refusal("group.not_held", { groupId: group.id }));
      expect(copies).toBe(2);
      expect(await read()).toEqual(before);
    } finally {
      fail.mockRestore();
    }
  });

  it.each([1000, 1500])(
    "refuses unsplittable stored quantity %s without writing",
    async (quantity) => {
      const party = await seated();
      const submitted = await submit(party.partyId, [
        { lines: [dish("Tarta", "2")], release: "hold" },
      ]);
      const group = (submitted.json as unknown as SubmitAnswer).groups[0]!;
      const lineId = group.lineIds[0]!;
      await inTx(venue, (tx) =>
        tx.update(workingOrderLines).set({ quantity }).where(eq(workingOrderLines.id, lineId)),
      );
      const before = await snapshot(party);
      const answer = await call("POST", `/api/parties/${party.partyId}/groups/split-line`, {
        submissionId: randomUUID(),
        expectedPartyRevision: await revisionOf(party.partyId),
        lineId,
      });
      expect(answer.status).toBe(400);
      expect(answer.json).toMatchObject({ code: "tab.transfer_quantity_invalid" });
      expect(await snapshot(party)).toEqual(before);
    },
  );

  it.each([undefined, null, 4, "bad-id"])(
    "refuses malformed line id %j with its field and writes nothing",
    async (lineId) => {
      const party = await withGroups();
      const before = await snapshot(party);
      const answer = await call("POST", `/api/parties/${party.partyId}/groups/split-line`, {
        submissionId: randomUUID(),
        expectedPartyRevision: await revisionOf(party.partyId),
        lineId,
      });
      expect(answer.status).toBe(400);
      expect(answer.json).toEqual(refusal("management.request_invalid", { field: "lineId" }));
      expect(await snapshot(party)).toEqual(before);
    },
  );
  it("refuses a missing body line with 400 and accepts the stored UUID in upper case", async () => {
    const party = await seated();
    const submitted = await submitGrouped(party, [
      { lines: [dish("Tarta", "2")], release: "hold" },
    ]);
    expect(submitted.status).toBe(200);
    const group = (submitted.json as unknown as SubmitAnswer).groups[0]!;
    const path = `/api/parties/${party.partyId}/groups/split-line`;
    const command = {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
    };
    const missing = randomUUID();
    const before = await snapshot(party);
    const refused = await call("POST", path, { ...command, lineId: missing });
    expect(refused.status).toBe(400);
    expect(refused.json).toEqual(refusal("group.not_found", { lineId: missing }));
    expect(await snapshot(party)).toEqual(before);
    const answer = await call("POST", path, {
      ...command,
      lineId: group.lineIds[0]!.toUpperCase(),
    });
    expect(answer.status).toBe(200);
    expect(answer.json).toEqual({ revision: command.expectedPartyRevision + 1 });
    expect(await dishLines(party.tabId)).toHaveLength(2);
  });
  it("refuses a fractional quantity before any unit has been copied", async () => {
    const party = await seated();
    const submitted = await submit(party.partyId, [
      { lines: [dish("Tarta", "3")], release: "hold" },
    ]);
    expect(submitted.status).toBe(200);
    const group = (submitted.json as unknown as SubmitAnswer).groups[0]!;
    const lineId = group.lineIds[0]!;
    await inTx(venue, (tx) =>
      tx.update(workingOrderLines).set({ quantity: 2500 }).where(eq(workingOrderLines.id, lineId)),
    );
    const before = await snapshot(party);
    const copy = vi.spyOn(lineServiceState, "splitLineServiceState");
    try {
      const answer = await call("POST", `/api/parties/${party.partyId}/groups/split-line`, {
        submissionId: randomUUID(),
        expectedPartyRevision: await revisionOf(party.partyId),
        lineId,
      });
      expect(answer.status).toBe(400);
      expect(answer.json).toMatchObject({ code: "tab.transfer_quantity_invalid" });
      expect(copy).not.toHaveBeenCalled();
      expect(await snapshot(party)).toEqual(before);
    } finally {
      copy.mockRestore();
    }
  });
  it("splits a part-paid line into single units, its first unit keeping its id", async () => {
    const party = await seated();
    const submitted = await submitGrouped(party, [
      { lines: [dish("Tarta", "5")], release: "hold" },
    ]);
    expect(submitted.status).toBe(200);
    const group = (submitted.json as unknown as SubmitAnswer).groups[0]!;
    const payment = await call("POST", `/api/working-orders/${party.tabId}/payments`, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "18.00",
      method: "cash",
      tendered: "18.00",
      applied: "18.00",
      tip: "0.00",
    });
    expect(payment.status).toBe(200);
    const body = {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
      lineId: group.lineIds[0]!,
    };
    const result = await call("POST", `/api/parties/${party.partyId}/groups/split-line`, body);
    expect(result.status).toBe(200);
    const rows = await inTx(venue, (tx) =>
      tx
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, party.tabId))
        .orderBy(workingOrderLines.lineNo),
    );
    expect(rows.map((row) => row.quantity)).toEqual([1000, 1000, 1000, 1000, 1000]);
    expect(rows[0]!.id).toBe(body.lineId);
    expect(rows.reduce((sum, row) => sum + row.lineTotal, 0)).toBe(9000);
    const balance = await call("GET", `/api/working-orders/${party.tabId}/payments`);
    expect(balance.json).toMatchObject({ received: "18.00" });
  });
});

describe("per-group HTTP destinations direct", () => {
  async function prepared() {
    const party = await seated();
    const initial = await call("POST", `/api/parties/${party.partyId}/groups`, {
      submissionId: randomUUID(),
      expectedPartyRevision: party.revision,
      groups: [
        { release: "hold", lines: [dish("Tarta")] },
        { release: "hold", lines: [dish("Croquettes")] },
      ],
    });
    expect(initial.status).toBe(200);
    const [first, second] = (initial.json as unknown as { groups: { id: string }[] }).groups;
    return { party, first: first!.id, second: second!.id };
  }

  it("preserves joins and insert-after through the real request", async () => {
    const { party, first, second } = await prepared();

    const groups = [
      { release: "fire", lines: [dish("Small beer")] },
      { release: "hold", joinGroupId: first.toUpperCase(), lines: [dish("Octopus")] },
      { release: "hold", joinGroupId: second, lines: [dish("Croquettes")] },
      { release: "hold", afterGroupId: first.toUpperCase(), lines: [dish("Tarta")] },
    ];
    const body = {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
      groups,
    };
    const response = await call("POST", `/api/parties/${party.partyId}/groups`, body);
    expect(response.status).toBe(200);
    expect(response.json).toMatchObject({
      groups: [
        { state: "fired", displayNumber: 3 },
        { id: first, state: "held", displayNumber: 1 },
        { id: second, state: "held", displayNumber: 2, position: 3 },
        { state: "held", displayNumber: 4, position: 2 },
      ],
    });
    const before = await snapshot(party);
    expect(await call("POST", `/api/parties/${party.partyId}/groups`, body)).toEqual(response);
    expect(await snapshot(party)).toEqual(before);
  });

  it.each(["joinGroupId", "afterGroupId"] as const)(
    "refuses malformed %s values instead of ignoring them",
    async (field) => {
      const { party } = await prepared();

      for (const value of [null, 2, [], {}, "", "missing"]) {
        const before = await snapshot(party);
        const refused = await call("POST", `/api/parties/${party.partyId}/groups`, {
          submissionId: randomUUID(),
          expectedPartyRevision: await revisionOf(party.partyId),
          groups: [{ release: "hold", [field]: value, lines: [dish("Small beer")] }],
        });
        expect(refused.status).toBe(400);
        expect(refused.json).toMatchObject({
          code: "management.request_invalid",
          params: { field },
        });
        expect(await snapshot(party)).toEqual(before);
      }
    },
  );
});

it("direct group HTTP cannot claim an existing bill line using the internal resend field", async () => {
  const party = await seated();
  const existing = await submit(party.partyId, [{ lines: [dish("Small beer")], release: "hold" }]);
  const first = existing.json as unknown as SubmitAnswer;
  const originalId = first.groups[0]!.lineIds[0]!;
  const response = await call("POST", `/api/parties/${party.partyId}/groups`, {
    submissionId: randomUUID(),
    expectedPartyRevision: await revisionOf(party.partyId),
    groups: [{ release: "fire", lines: [dish("Tarta")], existingLineIds: [originalId] }],
  });
  expect(response.status).toBe(200);
  const second = response.json as unknown as SubmitAnswer;
  expect(second.groups[0]!.lineIds).toHaveLength(1);
  expect(second.groups[0]!.lineIds).not.toContain(originalId);
  expect((await dishLines(party.tabId)).find((line) => line.id === originalId)!.groupId).toBe(
    first.groups[0]!.id,
  );
});

describe("POST one held dish's Fire now", () => {
  it.each(["missing", "duplicate", "other-group", "null"] as const)(
    "refuses a grouped Fire now with %s members without writes",
    async (shape) => {
      const party = await withGroups();
      const lineId = party.cake.lineIds[0]!;
      const other = party.croquettes.lineIds[0]!;
      const lineIds = {
        missing: [other],
        duplicate: [lineId, lineId],
        "other-group": [lineId, other],
        null: null,
      }[shape];
      const before = await snapshot(party);
      const answer = await call("POST", `/api/parties/${party.partyId}/groups/fire-line`, {
        lineId,
        lineIds,
        submissionId: randomUUID(),
        expectedPartyRevision: await revisionOf(party.partyId),
      });
      expect(answer.status).toBe(400);
      expect(answer.json).toEqual(refusal("management.request_invalid", { field: "lineIds" }));
      expect(await snapshot(party)).toEqual(before);
    },
  );

  it("replays the same grouped Fire now when members arrive in another order", async () => {
    const party = await seated();
    const submitted = await submit(party.partyId, [
      { lines: [dish("Croquettes"), dish("Croquettes")], release: "hold" },
    ]);
    expect(submitted.status).toBe(200);
    const [group] = (submitted.json as unknown as SubmitAnswer).groups;
    const lineIds = group!.lineIds;
    expect(lineIds).toHaveLength(2);
    const path = `/api/parties/${party.partyId}/groups/fire-line`;
    const command = {
      lineId: lineIds[0]!,
      lineIds,
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
    };
    const answer = await call("POST", path, command);
    expect(answer.status).toBe(200);
    const fired = await dishLines((submitted.json as unknown as SubmitAnswer).tabId);
    expect(fired.map((line) => line.groupId)).toEqual([fired[0]!.groupId, fired[0]!.groupId]);
    expect(fired[0]!.groupId).not.toBe(group!.id);
    const before = await snapshot(party);
    expect(await call("POST", path, { ...command, lineIds: [...lineIds].reverse() })).toEqual(
      answer,
    );
    expect(await snapshot(party)).toEqual(before);
  });

  it("fires the named dish using the authenticated operator, leaves other held groups and replays once", async () => {
    const party = await withGroups();
    const command = {
      lineId: party.cake.lineIds[0]!,
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
      operatorId: randomUUID(),
    };
    const path = `/api/parties/${party.partyId}/groups/fire-line`;
    const answer = await call("POST", path, command);
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({ revision: command.expectedPartyRevision + 1 });
    const held = await venue.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.id, party.croquettes.lineIds[0]!));
    expect(held[0]!.groupId).toBe(party.croquettes.id);
    const fired = await venue.db
      .select()
      .from(orderEvents)
      .where(and(eq(orderEvents.partyId, party.partyId), sql`${orderEvents.kind} like 'group.%'`));
    expect(fired.at(-1)).toMatchObject({ actorId: venue.operatorId });
    const before = await snapshot(party);
    expect(await call("POST", path, command)).toEqual(answer);
    expect(await snapshot(party)).toEqual(before);
  });
  it.each([undefined, null, 3, [], "bad-id"])(
    "refuses invalid lineId %j without writes",
    async (lineId) => {
      const party = await withGroups();
      const before = await snapshot(party);
      const answer = await call("POST", `/api/parties/${party.partyId}/groups/fire-line`, {
        lineId,
        submissionId: randomUUID(),
        expectedPartyRevision: await revisionOf(party.partyId),
      });
      expect(answer.status).toBe(400);
      expect(answer.json).toEqual(refusal("management.request_invalid", { field: "lineId" }));
      expect(await snapshot(party)).toEqual(before);
    },
  );
  it("refuses 400 group.not_found for a held line only the body names", async () => {
    const party = await seated();
    const missing = randomUUID();
    const before = await snapshot(party);
    const refused = await call("POST", `/api/parties/${party.partyId}/groups/fire-line`, {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
      lineId: missing,
    });
    expect(refused.status).toBe(400);
    expect(refused.json).toEqual(refusal("group.not_found", { lineId: missing }));
    expect(await snapshot(party)).toEqual(before);
  });
  it("refuses 409 group.line_cancelled for a held dish cancelled in full", async () => {
    const party = await withGroups();
    const lineId = party.cake.lineIds[0]!;
    const [cake] = await venue.db
      .select({ quantity: workingOrderLines.quantity })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.id, lineId));
    await venue.db.insert(lineServiceCancellations).values({
      lineId,
      quantity: cake!.quantity,
      cancelledAt: "2026-10-17T10:00:00.000Z",
      wasStarted: false,
      actorId: venue.operatorId,
    });
    const before = await snapshot(party);
    const refused = await call("POST", `/api/parties/${party.partyId}/groups/fire-line`, {
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
      lineId,
    });
    expect(refused.status).toBe(409);
    expect(refused.json).toEqual(refusal("group.line_cancelled", { lineId }));
    expect(await snapshot(party)).toEqual(before);
  });
  it("requires a session without touching the kitchen", async () => {
    const party = await withGroups();
    const before = await snapshot(party);
    const answer = await send(
      venue.app,
      "",
      "POST",
      `/api/parties/${party.partyId}/groups/fire-line`,
      {
        lineId: party.cake.lineIds[0],
        submissionId: randomUUID(),
        expectedPartyRevision: await revisionOf(party.partyId),
      },
    );
    expect(answer.status).toBe(401);
    expect(answer.json).toMatchObject({ code: "session.required" });
    expect(await snapshot(party)).toEqual(before);
  });
});

describe("one held dish rechecks admission after reading its request", () => {
  async function stored(party: Seated) {
    return {
      revision: await revisionOf(party.partyId),
      lines: await venue.db
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, party.tabId))
        .orderBy(workingOrderLines.id),
      groups: await venue.db
        .select()
        .from(orderGroups)
        .where(eq(orderGroups.partyId, party.partyId))
        .orderBy(orderGroups.id),
      tickets: await ticketItemsWithBill(venue.db)
        .where(eq(workingOrderLines.workingOrderId, party.tabId))
        .orderBy(ticketItems.id),
      events: await eventCount(party.partyId),
      commands: await commandCount(party.partyId),
    };
  }

  it.each([
    ["ended session", "session.required", 401],
    ["disabled device", "device.unauthorized", 401],
    ["removed action", "device.forbidden_action", 403],
    ["removed admission", "device_profile.not_admitted", 403],
  ] as const)("refuses %s without firing", async (kind, code, status) => {
    const party = await withGroups();
    const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
    const [profile] = await venue.db
      .select()
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, device!.deviceProfileId));
    const [session] = await venue.db
      .select()
      .from(tillSessions)
      .where(
        and(
          eq(tillSessions.deviceId, venue.deviceId),
          eq(tillSessions.personId, venue.operatorId),
          isNull(tillSessions.endedAt),
        ),
      );
    const text = JSON.stringify({
      lineId: party.cake.lineIds[0],
      submissionId: randomUUID(),
      expectedPartyRevision: await revisionOf(party.partyId),
    });
    let entered!: () => void;
    let release!: () => void;
    const reading = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const resume = new Promise<void>((resolve) => {
      release = resolve;
    });
    const request = new Request(`http://localhost/api/parties/${party.partyId}/groups/fire-line`, {
      method: "POST",
      headers: { cookie: venue.cookie, "content-type": "application/json" },
      body: text,
    });
    request.text = async () => {
      entered();
      await resume;
      return text;
    };
    const before = await stored(party);
    const pending = venue.app.request(request);
    try {
      await reading;
      await inTx(venue, async (tx) => {
        if (kind === "ended session")
          await tx
            .update(tillSessions)
            .set({ endedAt: "2026-10-17T10:00:00.000Z" })
            .where(eq(tillSessions.id, session!.id));
        if (kind === "disabled device")
          await tx.update(devices).set({ active: false }).where(eq(devices.id, venue.deviceId));
        if (kind === "removed action")
          await tx
            .update(deviceProfiles)
            .set({
              capabilities: (profile!.capabilities as string[]).filter(
                (cap) => cap !== "take-orders",
              ),
            })
            .where(eq(deviceProfiles.id, profile!.id));
        if (kind === "removed admission")
          await setProfileAdmission(tx, profile!.id, {
            admittedStaffRoleIds: [],
          });
      });
      release();
      const answer = await pending;
      expect(answer.status).toBe(status);
      expect(await answer.json()).toMatchObject({ error: { code } });
      expect(await stored(party)).toEqual(before);
    } finally {
      release();
      await pending;
      await inTx(venue, async (tx) => {
        await tx
          .update(tillSessions)
          .set({ endedAt: null })
          .where(eq(tillSessions.id, session!.id));
        await tx.update(devices).set({ active: true }).where(eq(devices.id, venue.deviceId));
        await tx
          .update(deviceProfiles)
          .set({ capabilities: profile!.capabilities })
          .where(eq(deviceProfiles.id, profile!.id));
        await setProfileAdmission(tx, profile!.id, {
          admittedStaffRoleIds: [await ensureFixtureJobRole(tx)],
        });
      });
    }
  });
});
