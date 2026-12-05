import { isNotNull } from "drizzle-orm";
import { mergeOf as mergeColumns } from "@waitron/db";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { observedMoveBillBody } from "./testing/move-bill-fixture.js";
import { oneBill, observedTableActionBody } from "./testing/table-action-fixture.js";
import { observedClosingBody } from "./testing/party-close-fixture.js";
import { Hono } from "hono";
import { beforeAll, describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { TrustedClock } from "@waitron/fiscal";
import { saveLayout } from "./floor-plan.js";
import { defaultLayout } from "./testing/floor-sets.js";
import { floorLabelSuffix } from "./testing/floor-label.js";
import {
  diningTables,
  tableMerges,
  partyTables,
  partyTableLabels,
  workingOrders,
  todayColumns,
  todaySet,
} from "@waitron/db";
import { kitchenNotices } from "@waitron/venue-service";
import { setNeedsClearingInEveryDepartment } from "./testing/needs-clearing.js";
import { and, asc, eq, ne } from "drizzle-orm";
import { hashPin, loginWithPin } from "@waitron/identity";
import { ALL_MODULES, enabledTableRemovals } from "./modules.js";
import { mountTillApi } from "./till-api.js";
import { withMovedSlips } from "./moved-slips.js";
import { partyRevision } from "./parties.js";
import {
  counterOrder,
  inTx,
  order,
  pay,
  seat as seatParty,
  setupPartyVenue,
  tableRow,
  type PartyVenue,
} from "./testing/party-venue.js";
import {
  mergeOf,
  plannedZone,
  todayRow,
  withFloorRevision,
  withRevision,
  zoneRevisionOf,
} from "./testing/floor-today-venue.js";
import { seedSessionDevice, sessionCookieForTest } from "./testing/session-device.js";
import "./errors.js";

let v: PartyVenue;
let app: Hono;
let cookie: string;

const NOW = new Date("2026-10-10T12:00:00Z");
const REMOVALS = enabledTableRemovals(ALL_MODULES);

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await setupPartyVenue(db);
  },
});

beforeAll(async () => {
  // Fixed so a run across the venue's 05:00 day change keeps the room it read:
  // docs/developers/testing-guide.md#a-floor-test-pins-the-till-apis-clock-away-from-the-day-change
  const clock: TrustedClock = { ...v.clock, now: () => ({ ...v.clock.now(), instant: NOW }) };
  app = new Hono();
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: v.db,
      backend: v.backend,
      clock,
      cfg: v.cfg,
      tableRemovals: REMOVALS,
      secureCookies: false,
      venueLocale: v.cfg.locale,
    },
    () => {},
  );
  const deviceId = await seedSessionDevice(v.db);
  const session = await inTx(v, async (tx) => {
    const [person] = await seedPersons(tx, {
      displayName: "Anna",
      pinHash: hashPin("5555"),
      role: "staff",
    });
    return loginWithPin(tx, { deviceId, personId: person!.id, pin: "5555" });
  });
  cookie = await sessionCookieForTest(v.db, session.token);
});

/** A POST; a change to today's floor carries the room's revision unless the body names one. */
async function post(path: string, body: unknown): Promise<Response> {
  return app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(
      await observedTableActionBody(
        v.db,
        path,
        await observedMoveBillBody(
          v.db,
          path,
          await observedClosingBody(v.db, path, await withFloorRevision(v, path, body)),
        ),
      ),
    ),
  });
}

async function ok(answer: Response | Promise<Response>, status = 200): Promise<unknown> {
  const settled = await answer;
  expect(settled.status, await settled.clone().text()).toBe(status);
  return status === 204 ? null : settled.json();
}

async function refusal(answer: Promise<Response>): Promise<{ status: number; body: unknown }> {
  const settled = await answer;
  return { status: settled.status, body: await settled.json() };
}

async function seat(tableId: string): Promise<string> {
  const { partyId } = (await ok(post(`/api/tables/${tableId}/seat`, { guestCount: 2 }))) as {
    partyId: string;
  };
  return partyId;
}

async function revision(partyId: string): Promise<number> {
  return inTx(v, (tx) => partyRevision(tx, partyId));
}

/** A join; one carrying a merge carries the room's revision of `tableId` unless the body names one. */
async function join(partyId: string, body: Record<string, unknown>): Promise<Response> {
  const sent =
    "merge" in body && typeof body.tableId === "string"
      ? await withRevision(v, body.tableId, body)
      : body;
  return post(`/api/parties/${partyId}/join`, sent);
}

/** The party the floor read shows at each table, in the order asked. */
async function holders(...tableIds: string[]): Promise<(string | null)[]> {
  const answer = await app.request("/api/tables/state", { headers: { cookie } });
  expect(answer.status, await answer.clone().text()).toBe(200);
  const tables = (await answer.json()) as { id: string; party: { id: string } | null }[];
  return tableIds.map((id) => tables.find((t) => t.id === id)!.party?.id ?? null);
}

async function place(tableId: string) {
  const row = await todayRow(v, tableId);
  return { x: row!.x, y: row!.y, rotation: row!.rotation };
}

async function tables(...entries: { key: string; x: number; fixed?: boolean }[]) {
  const { table } = await plannedZone(
    v,
    entries.map((e) => ({ key: e.key, place: { x: e.x, y: 0 }, fixed: e.fixed ?? false })),
    NOW,
  );
  return table as Record<string, string>;
}

async function freeMerge(movingId: string, targetId: string): Promise<void> {
  await ok(post(`/api/tables/${movingId}/today/merge`, { targetId, side: "right", seats: 8 }), 200);
}

describe("a join that merges", () => {
  it("a seated table dragged onto a free one: the party extends and the two merge", async () => {
    const { a, b } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 });
    const p = await seat(a!);

    await ok(
      join(p, {
        tableId: b,
        expectedPartyRevision: await revision(p),
        otherPartyId: null,
        merge: { moving: a, target: b, side: "left", seats: 8 },
      }),
    );

    expect(await holders(a!, b!)).toEqual([p, p]);
    expect(await place(a!)).toEqual({ x: 12, y: 0, rotation: 0 });
    expect(await place(b!)).toEqual({ x: 20, y: 0, rotation: 0 });
    const merge = await mergeOf(v, a!);
    expect(merge?.seats).toBe(8);
    expect(merge?.members.map((m) => m.tableId)).toEqual([a, b].sort());
  });

  it("a free table dragged onto a seated one joins the party", async () => {
    const { a, b } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 });
    const p = await seat(a!);

    await ok(
      join(p, {
        tableId: b,
        expectedPartyRevision: await revision(p),
        otherPartyId: null,
        merge: { moving: b, target: a, side: "right", seats: 6 },
      }),
    );

    expect(await holders(a!, b!)).toEqual([p, p]);
    expect(await place(b!)).toEqual({ x: 8, y: 0, rotation: 0 });
    expect(await place(a!)).toEqual({ x: 0, y: 0, rotation: 0 });
    expect((await mergeOf(v, b!))?.seats).toBe(6);
  });

  it("two seated tables combine, keeping both bills open, and the tables merge", async () => {
    const { a, b } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 });
    const p = await seat(a!);
    const q = await seat(b!);

    const answer = (await ok(
      join(q, {
        tableId: a,
        expectedPartyRevision: await revision(q),
        otherPartyId: p,
        expectedOtherPartyRevision: await revision(p),
        merge: { moving: a, target: b, side: "left", seats: 8 },
      }),
    )) as { partyId: string };

    expect(answer.partyId).toBe(q);
    expect(await holders(a!, b!)).toEqual([q, q]);
    const bills = (await ok(app.request(`/api/parties/${q}/bills`, { headers: { cookie } }))) as {
      status: string;
    }[];
    expect(bills.filter((bill) => bill.status === "open")).toHaveLength(2);
    expect((await mergeOf(v, a!))?.joinId).toBe((await mergeOf(v, b!))?.joinId);
    expect(await place(a!)).toEqual({ x: 12, y: 0, rotation: 0 });
  });

  it.each(["free", "party"] as const)(
    "%s join tells the kitchen about a delivery to a non-contact table",
    async (kind) => {
      const { a, b, c, d } = await tables(
        ...["a", "b", "c", "d"].map((key, index) => ({ key, x: index * 20 })),
      );
      await freeMerge(b!, a!);
      await freeMerge(d!, c!);
      const name = `Window group ${floorLabelSuffix()}`;
      await ok(post(`/api/tables/${c}/today/name`, { name }));
      const bill = await counterOrder(v, "Paella");
      await inTx(v, (tx) =>
        tx.update(workingOrders).set({ deliveryTableId: a! }).where(eq(workingOrders.id, bill)),
      );
      await pay(v, bill, "20.00");

      if (kind === "free") {
        await ok(post(`/api/tables/${b}/today/merge`, { targetId: c, side: "left", seats: 16 }));
      } else {
        const partyId = await seat(c!);
        await ok(
          join(partyId, {
            tableId: b,
            expectedPartyRevision: await revision(partyId),
            otherPartyId: null,
            merge: { moving: b, target: c, side: "left", seats: 16 },
          }),
        );
      }

      const notices = await inTx(v, (tx) =>
        tx
          .select({ movedTo: kitchenNotices.movedTo })
          .from(kitchenNotices)
          .where(and(eq(kitchenNotices.workingOrderId, bill), eq(kitchenNotices.kind, "moved"))),
      );
      expect(notices).toEqual([{ movedTo: name }]);
    },
  );

  it("a party joined to a table of a free merge holds every table of it", async () => {
    const { a, b, c } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 }, { key: "c", x: 40 });
    await freeMerge(c!, b!);
    const p = await seat(a!);

    await ok(join(p, { tableId: b, expectedPartyRevision: await revision(p), otherPartyId: null }));

    expect(await holders(a!, b!, c!)).toEqual([p, p, p]);
  });

  it("a party moved to a table of a free merge holds every table of it", async () => {
    const { a, c, d } = await tables({ key: "a", x: 0 }, { key: "c", x: 40 }, { key: "d", x: 60 });
    await freeMerge(d!, c!);
    const p = await seat(a!);

    await ok(
      post(`/api/parties/${p}/move`, {
        toTableId: c,
        expectedPartyRevision: await revision(p),
        otherPartyId: null,
      }),
    );

    expect(await holders(a!, c!, d!)).toEqual([null, p, p]);
  });

  it("refuses a merge that names neither the party's table nor the body's, and joins nothing", async () => {
    const { a, b, x } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 }, { key: "x", x: 40 });
    const p = await seat(a!);
    const body = {
      tableId: b,
      expectedPartyRevision: await revision(p),
      otherPartyId: null,
    };

    for (const merge of [
      { moving: x, target: b, side: "left", seats: 8 },
      { moving: b, target: x, side: "left", seats: 8 },
      { moving: b, target: b, side: "left", seats: 8 },
      "b",
      null,
    ]) {
      expect(await refusal(join(p, { ...body, merge })), JSON.stringify(merge)).toEqual({
        status: 400,
        body: { error: { code: "management.request_invalid", params: { field: "merge" } } },
      });
    }
    expect(await holders(a!, b!, x!)).toEqual([p, null, null]);
    expect(await mergeOf(v, b!)).toBeNull();
  });

  it("names each malformed field of a merge, and joins nothing", async () => {
    const { a, b } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 });
    const p = await seat(a!);
    const body = { tableId: b, expectedPartyRevision: await revision(p), otherPartyId: null };
    const invalid = (field: string) => ({
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field } } },
    });
    const notFound = (tableId: string) => ({
      status: 404,
      body: { error: { code: "table.not_found", params: { tableId } } },
    });

    for (const [merge, answer] of [
      [{ target: a, side: "left" }, invalid("merge.moving")],
      [{ moving: b, side: "left" }, invalid("merge.target")],
      [{ moving: "nope", target: a, side: "left" }, notFound("nope")],
      [{ moving: b, target: 7, side: "left" }, notFound("7")],
      [{ moving: null, target: a, side: "left" }, notFound("null")],
      [{ moving: b, target: a, side: "middle", seats: 8 }, invalid("merge.side")],
      [{ moving: b, target: a, side: "left", seats: 0 }, invalid("merge.seats")],
      [{ moving: b, target: a, side: "left", seats: 1.5 }, invalid("merge.seats")],
      [{ moving: b, target: a, side: "left", seats: 1000 }, invalid("merge.seats")],
    ] as const) {
      expect(await refusal(join(p, { ...body, merge })), JSON.stringify(merge)).toEqual(answer);
    }
    expect(await holders(a!, b!)).toEqual([p, null]);
    expect(await mergeOf(v, b!)).toBeNull();
  });

  it("undoes the join when the merge is refused", async () => {
    const { a, b } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 });
    const p = await seat(a!);

    expect(
      await refusal(
        join(p, {
          tableId: b,
          expectedPartyRevision: await revision(p),
          otherPartyId: null,
          merge: { moving: b, target: a, side: "right" },
        }),
      ),
    ).toEqual({
      status: 400,
      body: { error: { code: "merge.seats_required", params: {} } },
    });
    expect(await holders(a!, b!)).toEqual([p, null]);
    expect(await place(b!)).toEqual({ x: 20, y: 0, rotation: 0 });
    expect(await mergeOf(v, b!)).toBeNull();
  });
});

describe("a table taken off today", () => {
  it("is refused to a join, and nobody takes it", async () => {
    const { a, b } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 });
    const p = await seat(a!);
    await ok(post(`/api/tables/${b}/today/take-off`, {}), 200);

    expect(
      await refusal(
        join(p, { tableId: b, expectedPartyRevision: await revision(p), otherPartyId: null }),
      ),
    ).toEqual({
      status: 409,
      body: { error: { code: "table.taken_off", params: { tableId: b } } },
    });
    expect(await holders(a!, b!)).toEqual([p, null]);
  });

  it("answers a join's malformed merge before the table taken off", async () => {
    const { a, b, x } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 }, { key: "x", x: 40 });
    const p = await seat(a!);
    await ok(post(`/api/tables/${b}/today/take-off`, {}), 200);

    expect(
      await refusal(
        join(p, {
          tableId: b,
          expectedPartyRevision: await revision(p),
          otherPartyId: null,
          merge: { moving: b, target: x, side: "left", seats: 8 },
        }),
      ),
    ).toEqual({
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field: "merge" } } },
    });
    expect(await holders(a!, b!, x!)).toEqual([p, null, null]);
  });

  it("is refused to a move, and the party stays where it was", async () => {
    const { a, b } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 });
    const p = await seat(a!);
    await ok(post(`/api/tables/${b}/today/take-off`, {}), 200);

    expect(
      await refusal(
        post(`/api/parties/${p}/move`, {
          toTableId: b,
          expectedPartyRevision: await revision(p),
          otherPartyId: null,
        }),
      ),
    ).toEqual({
      status: 409,
      body: { error: { code: "table.taken_off", params: { tableId: b } } },
    });
    expect(await holders(a!, b!)).toEqual([p, null]);
  });

  it("is refused to a bill moved there, and no party starts on it", async () => {
    const { a, b } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 });
    const { partyId: p, tabId } = (await ok(post(`/api/tables/${a}/seat`, { guestCount: 2 }))) as {
      partyId: string;
      tabId: string;
    };
    await ok(post(`/api/tables/${b}/today/take-off`, {}), 200);

    expect(
      await refusal(
        post(`/api/bills/${tabId}/move`, {
          to: { tableId: b },
          expectedPartyRevision: await revision(p),
          partyId: p,
          otherPartyId: null,
        }),
      ),
    ).toEqual({
      status: 409,
      body: { error: { code: "table.taken_off", params: { tableId: b } } },
    });
    expect(await holders(a!, b!)).toEqual([p, null]);
  });
});

describe("a split that puts the table back", () => {
  it("a split table goes back to where it stood before the merge", async () => {
    const { a, b } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 });
    const p = await seat(a!);
    await ok(
      join(p, {
        tableId: b,
        expectedPartyRevision: await revision(p),
        otherPartyId: null,
        merge: { moving: b, target: a, side: "right", seats: 8 },
      }),
    );
    expect(await place(b!)).toEqual({ x: 8, y: 0, rotation: 0 });

    const split = (await ok(
      post(`/api/parties/${p}/split-table`, {
        tableId: b,
        selection: oneBill(null),
        expectedPartyRevision: await revision(p),
      }),
    )) as { partyId: string };

    expect(await place(b!)).toEqual({ x: 20, y: 0, rotation: 0 });
    expect(await place(a!)).toEqual({ x: 0, y: 0, rotation: 0 });
    expect(await mergeOf(v, a!)).toBeNull();
    expect(await mergeOf(v, b!)).toBeNull();
    expect(await holders(a!, b!)).toEqual([p, split.partyId]);
  });
});

describe("a fixed table never moves", () => {
  it("a fixed table sent a move anyway is refused by every route, and nothing moves", async () => {
    const { f, m, n } = await tables(
      { key: "f", x: 0, fixed: true },
      { key: "m", x: 20 },
      { key: "n", x: 40 },
    );
    const p = await seat(m!);
    const before = await todayRow(v, f!);
    const fixed = { status: 409, body: { error: { code: "table.fixed", params: { tableId: f } } } };

    expect(await refusal(post(`/api/tables/${f}/today/move`, { x: 100, y: 100 }))).toEqual(fixed);
    expect(await refusal(post(`/api/tables/${f}/today/rotate`, {}))).toEqual(fixed);
    expect(
      await refusal(post(`/api/tables/${f}/today/merge`, { targetId: n, side: "left", seats: 8 })),
    ).toEqual(fixed);
    expect(
      await refusal(post(`/api/tables/${n}/today/merge`, { targetId: f, side: "left", seats: 8 })),
    ).toEqual(fixed);
    expect(
      await refusal(
        join(p, {
          tableId: f,
          expectedPartyRevision: await revision(p),
          otherPartyId: null,
          merge: { moving: f, target: m, side: "left", seats: 8 },
        }),
      ),
    ).toEqual(fixed);

    expect(await holders(f!, m!)).toEqual([null, p]);
    expect(await todayRow(v, f!)).toEqual(before);
    expect(await mergeOf(v, f!)).toBeNull();
  });

  it("a fixed table as the target of a join's merge is refused, and nothing is held or moved", async () => {
    const { f, n } = await tables({ key: "f", x: 0, fixed: true }, { key: "n", x: 20 });
    const p = await seat(f!);
    const before = [await todayRow(v, f!), await todayRow(v, n!)];

    expect(
      await refusal(
        join(p, {
          tableId: n,
          expectedPartyRevision: await revision(p),
          otherPartyId: null,
          merge: { moving: n, target: f, side: "right", seats: 8 },
        }),
      ),
    ).toEqual({ status: 409, body: { error: { code: "table.fixed", params: { tableId: f } } } });
    expect(await holders(f!, n!)).toEqual([p, null]);
    expect([await todayRow(v, f!), await todayRow(v, n!)]).toEqual(before);
    expect(await mergeOf(v, n!)).toBeNull();
  });

  it("joining a fixed table without a merge links the party and moves nothing, and the link ends when it leaves", async () => {
    const { f1, f2 } = await tables(
      { key: "f1", x: 0, fixed: true },
      { key: "f2", x: 20, fixed: true },
    );
    const p = await seat(f1!);
    const before = [await todayRow(v, f1!), await todayRow(v, f2!)];

    await ok(
      join(p, { tableId: f2, expectedPartyRevision: await revision(p), otherPartyId: null }),
    );
    expect(await holders(f1!, f2!)).toEqual([p, p]);
    expect([await todayRow(v, f1!), await todayRow(v, f2!)]).toEqual(before);

    await ok(post(`/api/parties/${p}/finish`, { expectedPartyRevision: await revision(p) }));
    expect(await holders(f1!, f2!)).toEqual([null, null]);
    expect(await mergeOf(v, f1!)).toBeNull();
    expect(await mergeOf(v, f2!)).toBeNull();
  });
});

describe("a join carrying a merge from a stale read", () => {
  it("answers party.out_of_date when the party moved since the read", async () => {
    const { a, b, c } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 }, { key: "c", x: 40 });
    const p = await seat(a!);
    const old = await revision(p);
    await ok(
      post(`/api/parties/${p}/move`, {
        toTableId: c,
        expectedPartyRevision: old,
        otherPartyId: null,
      }),
    );

    const answer = await refusal(
      join(p, {
        tableId: b,
        expectedPartyRevision: old,
        otherPartyId: null,
        merge: { moving: a, target: b, side: "left", seats: 8 },
      }),
    );
    expect(answer.status).toBe(409);
    expect((answer.body as { error: { code: string } }).error.code).toBe("party.out_of_date");
    expect(await holders(a!, b!, c!)).toEqual([null, null, p]);
  });

  it("answers party.not_open when the party has finished", async () => {
    const { a, b } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 });
    const p = await seat(a!);
    await ok(post(`/api/parties/${p}/finish`, { expectedPartyRevision: await revision(p) }));

    const answer = await refusal(
      join(p, {
        tableId: b,
        expectedPartyRevision: await revision(p),
        otherPartyId: null,
        merge: { moving: a, target: b, side: "left", seats: 8 },
      }),
    );
    expect(answer.status).toBe(409);
    expect((answer.body as { error: { code: string } }).error.code).toBe("party.not_open");
    expect(await holders(a!, b!)).toEqual([null, null]);
  });
});

describe("moving guests to one of their own merged tables", () => {
  async function needsClearing(tableId: string): Promise<boolean> {
    const [row] = await inTx(v, (tx) =>
      tx
        .select({ since: diningTables.needsClearingSince })
        .from(diningTables)
        .where(eq(diningTables.id, tableId)),
    );
    return row!.since !== null;
  }

  for (const clearing of [false, true]) {
    it(`shrinks the party to that table and ends the merge (clearing ${clearing ? "on" : "off"})`, async () => {
      await inTx(v, (tx) => setNeedsClearingInEveryDepartment(tx, clearing));
      try {
        const { a, b } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 });
        await freeMerge(a!, b!);
        expect(await place(a!)).toEqual({ x: 28, y: 0, rotation: 0 });
        const p = await seat(a!);
        const old = await revision(p);

        await ok(
          post(`/api/parties/${p}/move`, {
            toTableId: b,
            expectedPartyRevision: old,
            otherPartyId: null,
          }),
        );

        expect(await holders(a!, b!)).toEqual([null, p]);
        expect(await mergeOf(v, a!)).toBeNull();
        expect(await mergeOf(v, b!)).toBeNull();
        expect(await place(a!)).toEqual({ x: 0, y: 0, rotation: 0 });
        expect(await place(b!)).toEqual({ x: 20, y: 0, rotation: 0 });
        expect(await needsClearing(a!)).toBe(clearing);
        expect(await needsClearing(b!)).toBe(false);
        expect(await revision(p)).toBeGreaterThan(old);
      } finally {
        await inTx(v, (tx) => setNeedsClearingInEveryDepartment(tx, false));
      }
    });
  }
});

describe("moving guests off their merge entirely", () => {
  it("leaves the merge standing, free, when the party moves to an unmerged table", async () => {
    const { a, b, c } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 }, { key: "c", x: 60 });
    await freeMerge(a!, b!);
    const p = await seat(a!);
    const merge = await mergeOf(v, a!);
    const placed = [await place(a!), await place(b!)];

    await ok(
      post(`/api/parties/${p}/move`, {
        toTableId: c,
        expectedPartyRevision: await revision(p),
        otherPartyId: null,
      }),
    );

    expect(await holders(a!, b!, c!)).toEqual([null, null, p]);
    expect(await mergeOf(v, a!)).toEqual(merge);
    expect([await place(a!), await place(b!)]).toEqual(placed);
  });

  it("leaves the merge standing, free, when the party moves onto another party's table", async () => {
    const { a, b, d } = await tables({ key: "a", x: 0 }, { key: "b", x: 20 }, { key: "d", x: 60 });
    await freeMerge(a!, b!);
    const p = await seat(a!);
    const q = await seat(d!);
    const merge = await mergeOf(v, a!);
    const placed = [await place(a!), await place(b!)];

    const moved = (await ok(
      post(`/api/parties/${p}/move`, {
        toTableId: d,
        expectedPartyRevision: await revision(p),
        otherPartyId: q,
        expectedOtherPartyRevision: await revision(q),
      }),
    )) as { partyId: string };

    expect(moved.partyId).toBe(q);
    expect(await holders(a!, b!, d!)).toEqual([null, null, q]);
    expect(await mergeOf(v, a!)).toEqual(merge);
    expect([await place(a!), await place(b!)]).toEqual(placed);
  });
});

describe("a party change that changes a room answers its revision", () => {
  /** Three ordinary tables in a fresh room. */
  async function room() {
    const { zoneId, table } = await plannedZone(
      v,
      [
        { key: "a", place: { x: 0, y: 0 } },
        { key: "b", place: { x: 20, y: 0 } },
        { key: "c", place: { x: 40, y: 0 } },
      ],
      NOW,
    );
    return { zoneId, a: table.a!, b: table.b!, c: table.c! };
  }

  /** Every today's row, split row, group row and party table, to show a refusal wrote nothing. */
  async function everything() {
    const today = await inTx(v, (tx) =>
      tx
        .select(todayColumns)
        .from(diningTables)
        .where(eq(diningTables.onFloor, true))
        .orderBy(asc(diningTables.id)),
    );
    const joins = await inTx(v, (tx) => tx.select().from(tableMerges).orderBy(asc(tableMerges.id)));
    const joinTables = await inTx(v, (tx) =>
      tx
        .select(mergeColumns)
        .from(diningTables)
        .where(isNotNull(diningTables.mergeId))
        .orderBy(asc(diningTables.id)),
    );
    const parties = await inTx(v, (tx) =>
      tx.select().from(partyTables).orderBy(asc(partyTables.id)),
    );
    return { today, joins, joinTables, parties };
  }

  /** The party's one bill that is not abandoned; these cases each leave a party one. */
  async function onlyBill(partyId: string): Promise<string> {
    const rows = await inTx(v, (tx) =>
      tx
        .select({ id: workingOrders.id })
        .from(workingOrders)
        .where(and(eq(workingOrders.partyId, partyId), ne(workingOrders.status, "abandoned"))),
    );
    expect(rows).toHaveLength(1);
    return rows[0]!.id;
  }

  it("a join with a merge answers the room's new revision", async () => {
    const { zoneId, a, b, c } = await room();
    const p = await seat(a);
    const read = (await zoneRevisionOf(v, zoneId))!;
    expect(read).toBeTypeOf("number");

    const answer = await ok(
      join(p, {
        tableId: b,
        expectedPartyRevision: await revision(p),
        otherPartyId: null,
        merge: { moving: b, target: a, side: "right", seats: 8 },
        zoneRevision: read,
      }),
    );

    expect(answer).toEqual({
      partyId: p,
      billIds: [await onlyBill(p)],
      zoneRevisions: { [zoneId]: read + 1 },
    });
    expect((await zoneRevisionOf(v, zoneId))!).toBe(read + 1);
    expect(await holders(a, b, c)).toEqual([p, p, null]);
  });

  it("joins two parties at groups through the touching members and keeps both bills", async () => {
    const { a, b, c, d } = await tables(
      { key: "a", x: 0 },
      { key: "b", x: 20 },
      { key: "c", x: 40 },
      { key: "d", x: 60 },
    );
    await freeMerge(b!, a!);
    await freeMerge(d!, c!);
    const moving = await seat(a!);
    const target = await seat(c!);
    const billIds = [await onlyBill(moving), await onlyBill(target)];
    const { zoneId } = (await tableRow(v, a!))!;
    const read = (await zoneRevisionOf(v, zoneId))!;
    const body = {
      tableId: b,
      expectedPartyRevision: await revision(target),
      otherPartyId: moving,
      expectedOtherPartyRevision: await revision(moving),
      merge: { moving: b, target: c, side: "left", seats: 16 },
    };
    const before = await everything();
    expect(await refusal(join(target, { ...body, zoneRevision: read - 1 }))).toMatchObject({
      status: 409,
      body: { error: { code: "floor_today.out_of_date" } },
    });
    expect(await everything()).toEqual(before);

    const result = (await ok(join(target, { ...body, zoneRevision: read }))) as {
      partyId: string;
      billIds: string[];
    };
    expect(result.partyId).toBe(target);
    expect(result.billIds.sort()).toEqual(billIds.sort());
    expect(await holders(a!, b!, c!, d!)).toEqual([target, target, target, target]);
  });

  it("a join with a merge refuses a table needing clearing without changing the floor", async () => {
    const { zoneId, a, b, c } = await room();
    const p = await seat(a);
    await inTx(v, (tx) =>
      tx
        .update(diningTables)
        .set({ needsClearingSince: NOW.toISOString() })
        .where(eq(diningTables.id, b)),
    );
    const roomBefore = await zoneRevisionOf(v, zoneId);
    const partyBefore = await revision(p);

    expect(
      await refusal(
        join(p, {
          tableId: b,
          expectedPartyRevision: partyBefore,
          otherPartyId: null,
          merge: { moving: a, target: b, side: "left", seats: 8 },
          zoneRevision: roomBefore,
        }),
      ),
    ).toEqual({
      status: 409,
      body: { error: { code: "table.needs_clearing", params: { tableId: b } } },
    });
    expect(await zoneRevisionOf(v, zoneId)).toBe(roomBefore);
    expect(await revision(p)).toBe(partyBefore);
    expect(await mergeOf(v, b)).toBeNull();
    expect(await holders(a, b, c)).toEqual([p, null, null]);
  });

  it("a join with a merge sent from an old revision is refused and writes nothing", async () => {
    const { zoneId, a, b, c } = await room();
    const p = await seat(a);
    const read = (await zoneRevisionOf(v, zoneId))!;
    expect(read).toBeTypeOf("number");
    const before = await everything();
    const partyBefore = await revision(p);

    expect(
      await refusal(
        join(p, {
          tableId: b,
          expectedPartyRevision: partyBefore,
          otherPartyId: null,
          merge: { moving: b, target: a, side: "right", seats: 8 },
          zoneRevision: read - 1,
        }),
      ),
    ).toEqual({
      status: 409,
      body: { error: { code: "floor_today.out_of_date", params: { zoneId, revision: read } } },
    });
    expect(await everything()).toEqual(before);
    expect(await revision(p)).toBe(partyBefore);
    expect(await mergeOf(v, b)).toBeNull();
    expect(await holders(a, b, c)).toEqual([p, null, null]);
    expect((await zoneRevisionOf(v, zoneId))!).toBe(read);
  });

  it("a join sent from the read before a catch-up that changes the room is refused, and the catch-up rolled back", async () => {
    const {
      zoneId,
      table,
      master,
      revision: planRevision,
    } = await plannedZone(
      v,
      [
        { key: "a", place: { x: 0, y: 0 } },
        { key: "b", place: { x: 20, y: 0 } },
        { key: "c", place: { x: 40, y: 0 } },
      ],
      NOW,
    );
    const [a, b, c] = [table.a!, table.b!, table.c!];
    const p = await seat(a);
    const q = await seat(c);
    const labels = [(await tableRow(v, a)).label, (await tableRow(v, b)).label];
    const label = (await tableRow(v, c)).label;
    const entry = (key: string, name: string, x: number) => ({
      id: master[key]!,
      key,
      label: name,
      seats: 4,
      fixed: false,
      placement: { x, y: 0, width: 8, height: 8, shape: "rect" as const, rotation: 0 },
      partKeys: [],
    });
    await inTx(v, async (tx) =>
      saveLayout(
        tx,
        REMOVALS,
        await defaultLayout(tx, zoneId),
        {
          revision: planRevision,
          tables: [
            entry("a", labels[0]!, 0),
            entry("b", labels[1]!, 20),
            entry("c", `${label} b`, 40),
          ],
        },
        NOW,
      ),
    );
    await ok(post(`/api/zones/${zoneId}/today/reset`, {}));
    expect((await tableRow(v, c)).label).toBe(label);
    await ok(post(`/api/parties/${q}/finish`, { expectedPartyRevision: await revision(q) }));
    const read = (await zoneRevisionOf(v, zoneId))!;
    expect(read).toBeTypeOf("number");
    const before = await everything();
    const partyBefore = await revision(p);

    expect(
      await refusal(
        join(p, {
          tableId: b,
          expectedPartyRevision: partyBefore,
          otherPartyId: null,
          merge: { moving: b, target: a, side: "right", seats: 8 },
          zoneRevision: read,
        }),
      ),
    ).toEqual({
      status: 409,
      body: { error: { code: "floor_today.out_of_date", params: { zoneId, revision: read + 1 } } },
    });
    expect((await tableRow(v, c)).label).toBe(label);
    expect(await everything()).toEqual(before);
    expect(await revision(p)).toBe(partyBefore);
    expect((await zoneRevisionOf(v, zoneId))!).toBe(read);
  });

  it("a join without a merge sent from an old revision is refused and writes nothing", async () => {
    const { zoneId, a, b, c } = await room();
    const p = await seat(a);
    const read = (await zoneRevisionOf(v, zoneId))!;
    expect(read).toBeTypeOf("number");
    await ok(post(`/api/tables/${c}/today/move`, { x: 60, y: 0 }));
    const before = await everything();
    const partyBefore = await revision(p);

    expect(
      await refusal(
        join(p, {
          tableId: b,
          expectedPartyRevision: partyBefore,
          otherPartyId: null,
          zoneRevision: read,
        }),
      ),
    ).toEqual({
      status: 409,
      body: { error: { code: "floor_today.out_of_date", params: { zoneId, revision: read + 1 } } },
    });
    expect(await everything()).toEqual(before);
    expect(await revision(p)).toBe(partyBefore);
    expect(await holders(a, b, c)).toEqual([p, null, null]);
    expect((await zoneRevisionOf(v, zoneId))!).toBe(read + 1);
  });

  it("a join with a malformed revision is refused", async () => {
    const { zoneId, a, b, c } = await room();
    const p = await seat(a);
    const read = (await zoneRevisionOf(v, zoneId))!;
    expect(read).toBeTypeOf("number");
    const before = await everything();
    const partyBefore = await revision(p);

    expect(
      await refusal(
        join(p, {
          tableId: b,
          expectedPartyRevision: partyBefore,
          otherPartyId: null,
          merge: { moving: b, target: a, side: "right", seats: 8 },
          zoneRevision: "3",
        }),
      ),
    ).toEqual({
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field: "zoneRevision" } } },
    });
    expect(await everything()).toEqual(before);
    expect(await revision(p)).toBe(partyBefore);
    expect(await holders(a, b, c)).toEqual([p, null, null]);
    expect((await zoneRevisionOf(v, zoneId))!).toBe(read);
  });

  it("a join with a merge and no revision is refused and writes nothing", async () => {
    const { zoneId, a, b, c } = await room();
    const p = await seat(a);
    const read = (await zoneRevisionOf(v, zoneId))!;
    expect(read).toBeTypeOf("number");
    const before = await everything();
    const partyBefore = await revision(p);

    expect(
      await refusal(
        post(`/api/parties/${p}/join`, {
          tableId: b,
          expectedPartyRevision: partyBefore,
          otherPartyId: null,
          merge: { moving: b, target: a, side: "right", seats: 8 },
        }),
      ),
    ).toEqual({
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field: "zoneRevision" } } },
    });
    expect(await everything()).toEqual(before);
    expect(await revision(p)).toBe(partyBefore);
    expect(await holders(a, b, c)).toEqual([p, null, null]);
    expect((await zoneRevisionOf(v, zoneId))!).toBe(read);
  });

  it("a join without a merge answers no zoneRevisions", async () => {
    const { zoneId, a, b, c } = await room();
    const p = await seat(a);
    const read = (await zoneRevisionOf(v, zoneId))!;
    expect(read).toBeTypeOf("number");

    const answer = await ok(
      join(p, { tableId: b, expectedPartyRevision: await revision(p), otherPartyId: null }),
    );

    expect(answer).toEqual({ partyId: p, billIds: [await onlyBill(p)] });
    expect((await zoneRevisionOf(v, zoneId))!).toBe(read);
    expect(await holders(a, b, c)).toEqual([p, p, null]);
  });

  it("Move guests off part of a group ends it and answers the room's new revision", async () => {
    const { zoneId, a, b, c } = await room();
    await freeMerge(a, b);
    const p = await seat(a);
    const read = (await zoneRevisionOf(v, zoneId))!;
    expect(read).toBeTypeOf("number");

    const answer = await ok(
      post(`/api/parties/${p}/move`, {
        toTableId: b,
        expectedPartyRevision: await revision(p),
        otherPartyId: null,
      }),
    );

    expect(answer).toEqual({
      partyId: p,
      billIds: [await onlyBill(p)],
      zoneRevisions: { [zoneId]: read + 1 },
    });
    expect(await mergeOf(v, a)).toBeNull();
    expect(await holders(a, b, c)).toEqual([null, p, null]);
    expect((await zoneRevisionOf(v, zoneId))!).toBe(read + 1);
  });

  it("Split a table that takes a table out of a group answers the room's new revision", async () => {
    const { zoneId, a, b, c } = await room();
    const p = await seat(a);
    await ok(
      join(p, {
        tableId: b,
        expectedPartyRevision: await revision(p),
        otherPartyId: null,
        merge: { moving: b, target: a, side: "right", seats: 8 },
      }),
    );
    const read = (await zoneRevisionOf(v, zoneId))!;
    expect(read).toBeTypeOf("number");

    const split = (await ok(
      post(`/api/parties/${p}/split-table`, {
        tableId: b,
        selection: oneBill(null),
        expectedPartyRevision: await revision(p),
      }),
    )) as { partyId: string; billIds: string[] };

    expect(split).toEqual({
      partyId: split.partyId,
      billIds: [await onlyBill(split.partyId)],
      zoneRevisions: { [zoneId]: read + 1 },
    });
    expect(split.partyId).not.toBe(p);
    expect(await mergeOf(v, a)).toBeNull();
    expect(await holders(a, b, c)).toEqual([p, split.partyId, null]);
    expect((await zoneRevisionOf(v, zoneId))!).toBe(read + 1);
  });

  it("A803 split: the route: a selection that takes a table out of a group answers the room's new revision", async () => {
    const { zoneId, a, b } = await room();
    const p = await seat(a);
    await ok(
      join(p, {
        tableId: b,
        expectedPartyRevision: await revision(p),
        otherPartyId: null,
        merge: { moving: b, target: a, side: "right", seats: 8 },
      }),
    );
    const read = (await zoneRevisionOf(v, zoneId))!;

    const split = (await ok(
      post(`/api/parties/${p}/split-table`, {
        tableId: b,
        selection: { wholeBillIds: [], loose: [] },
        expectedPartyRevision: await revision(p),
      }),
    )) as { partyId: string };

    expect(split).toEqual({
      partyId: split.partyId,
      billIds: [await onlyBill(split.partyId)],
      zoneRevisions: { [zoneId]: read + 1 },
    });
  });
});

describe("a group's other tables join a party in number order", () => {
  /**
   * Three tables in one free group, labelled so that neither id order nor plain text order is
   * number order: the lowest id is Counter 10, then Counter 4, then Counter 3. Table x stands apart
   * in the same room.
   */
  async function counterGroup() {
    const { a, b, c, x } = await tables(
      { key: "a", x: 0 },
      { key: "b", x: 20 },
      { key: "c", x: 40 },
      { key: "x", x: 80 },
    );
    await freeMerge(c!, b!);
    await freeMerge(a!, b!);
    const suffix = floorLabelSuffix();
    const [low, mid, high] = [a!, b!, c!].sort();
    const label = {
      c10: `Counter 10 ${suffix}`,
      c4: `Counter 4 ${suffix}`,
      c3: `Counter 3 ${suffix}`,
    };
    await inTx(v, async (tx) => {
      await tx.update(diningTables).set({ label: label.c10 }).where(eq(diningTables.id, low!));
      await tx.update(diningTables).set({ label: label.c4 }).where(eq(diningTables.id, mid!));
      await tx.update(diningTables).set({ label: label.c3 }).where(eq(diningTables.id, high!));
    });
    return { c10: low!, c4: mid!, c3: high!, x: x!, label };
  }

  const labelsOf = (partyId: string) =>
    inTx(v, async (tx) => (await partyTableLabels(tx, [partyId])).get(partyId));

  it("a party seated at one table of the group holds it first, then the others by number", async () => {
    const { c3, label } = await counterGroup();

    const p = await seat(c3);

    expect(await labelsOf(p)).toEqual([label.c3, label.c4, label.c10]);
  });

  it("a party joining one table of the group takes the others after it, by number", async () => {
    const { c4, x, label } = await counterGroup();
    const p = await seat(x);

    await ok(
      join(p, { tableId: c4, expectedPartyRevision: await revision(p), otherPartyId: null }),
    );

    expect((await labelsOf(p))!.slice(1)).toEqual([label.c4, label.c3, label.c10]);
  });

  it("a MOVED notice names a party seated at the group's tables by number", async () => {
    const { c3, label } = await counterGroup();
    const { partyId, tabId } = await seatParty(v, c3);
    await order(v, tabId, "Burger");
    const window = `Window ${floorLabelSuffix()}`;

    await inTx(v, (tx) =>
      withMovedSlips(tx, v.cfg, { parties: [partyId] }, async () => {
        await tx
          .update(diningTables)
          .set(todaySet({ name: window }))
          .where(eq(diningTables.id, c3));
      }),
    );

    const notices = await inTx(v, (tx) =>
      tx
        .select({ movedTo: kitchenNotices.movedTo })
        .from(kitchenNotices)
        .where(and(eq(kitchenNotices.workingOrderId, tabId), eq(kitchenNotices.kind, "moved"))),
    );
    expect(notices).toEqual([{ movedTo: [window, label.c4, label.c10].join(", ") }]);
  });
});
