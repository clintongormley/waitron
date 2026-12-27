import { seedRosterWeek } from "@waitron/workforce/test/fixtures.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { nowIso, withTransaction } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import { absences, rosterVersions, shiftSwaps, shifts, WorkforceBackend } from "@waitron/workforce";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import type { Logger } from "./logger.js";
import { ALL_MODULES } from "./modules.js";
import { mountWorkforceApi } from "./workforce-api.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import "./errors.js";

/**
 * The workforce write group's `schedule.manage` gate, swept over EVERY route of each write group with
 * a staff cookie (the sibling `workforce-api.test.ts` refuses one route per group), plus what a decide
 * writes and a populated planned-vs-actual row, each read back THROUGH the route.
 */
const LOCALE = "es-ES";
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const noopLog: Logger = () => {};

interface Venue {
  personId: string;
  managerCookie: string;
  staffCookie: string;
}

async function setupVenue(): Promise<Venue> {
  await applyVenue(
    planVenue(
      {
        country: "ES",
        taxId: "72000001K",
        legalName: "Deli Test SL",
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
  const seeded = await withTransaction(suite.db, async (tx) => {
    // Through the table definitions, not raw SQL: every `id` and `created_at` here is a JavaScript
    // `$defaultFn` generator on this engine, which a raw insert never reaches.
    const [mgr] = await seedPersons(tx, {
      displayName: "The Manager",
      pinHash: fixturePinHash("1234"),
      role: "manager",
    });
    const [stf] = await seedPersons(tx, {
      displayName: "The Clerk",
      pinHash: fixturePinHash("1234"),
      role: "staff",
    });
    const mSes = await startManagementSession(tx, { method: "password", personId: mgr!.id });
    const sSes = await startManagementSession(tx, { method: "password", personId: stf!.id });
    return { personId: mgr!.id, mSid: mSes.token, sSid: sSes.token };
  });
  return {
    personId: seeded.personId,
    managerCookie: `${MANAGEMENT_COOKIE}=${seeded.mSid}`,
    staffCookie: `${MANAGEMENT_COOKIE}=${seeded.sSid}`,
  };
}

function mountApp(): Hono {
  const app = new Hono();
  // A placeholder nodeId: no route here appends a clock event (only roster/swap/absence), so it is
  // plumbed into cfg but never reaches the chain.
  mountWorkforceApi(
    app,
    { db: suite.db, cfg: { nodeId: "00000000-0000-4000-8000-000000000000" } },
    noopLog,
  );
  return app;
}

async function send(
  app: Hono,
  method: string,
  path: string,
  cookie: string,
  body?: unknown,
): Promise<Response> {
  const headers: Record<string, string> = { cookie };
  if (body !== undefined) headers["content-type"] = "application/json";
  return app.request(path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function seedAcceptedSwap(personId: string): Promise<string> {
  const versionId = await seedRosterWeek(suite.db, "2026-03-02");
  const [shift] = await suite.db
    .insert(shifts)
    .values({
      rosterVersionId: versionId,
      personId,
      startsAt: "2026-03-02T09:00:00Z",
      startsOffsetMinutes: 0,
      endsAt: "2026-03-02T13:00:00Z",
      endsOffsetMinutes: 0,
    })
    .returning({ id: shifts.id });
  const [swap] = await suite.db
    .insert(shiftSwaps)
    .values({
      requestedByPersonId: personId,
      fromShiftId: shift!.id,
      toPersonId: personId,
      status: "accepted",
    })
    .returning({ id: shiftSwaps.id });
  await withTransaction(suite.db, (tx) => new WorkforceBackend().publishRoster(tx, { versionId }));
  return swap!.id;
}
async function seedRequestedAbsence(personId: string): Promise<string> {
  const [r] = await suite.db
    .insert(absences)
    .values({
      personId,
      kind: "holiday",
      startsOn: "2026-03-02",
      endsOn: "2026-03-04",
    })
    .returning({ id: absences.id });
  return r!.id;
}

describe("Workforce API — the schedule.manage gates, the decider columns, planned-vs-actual", () => {
  it("refuses every roster write route to a staff-role session — 403 authorization.not_permitted", async () => {
    const { staffCookie } = await setupVenue();
    const app = mountApp();
    const missing = "00000000-0000-0000-0000-000000000000";
    const expect403 = async (res: Response) => {
      expect(res.status).toBe(403);
      expect((await res.json()) as { error: { code: string } }).toMatchObject({
        error: { code: "authorization.not_permitted" },
      });
    };
    await expect403(
      await send(app, "GET", `/management-api/roster?period=2026-03-02`, staffCookie),
    );
    await expect403(
      await send(
        app,
        "GET",
        `/management-api/roster/breaches?extra=${missing}&period=2026-03-02`,
        staffCookie,
      ),
    );
    await expect403(
      await send(app, "POST", "/management-api/roster", staffCookie, {
        period: "2026-03-02",
      }),
    );
    await expect403(
      await send(app, "POST", `/management-api/roster/${missing}/shifts`, staffCookie, {
        personId: missing,
        startsAt: "2026-03-02T09:00:00Z",
        startsOffsetMinutes: 0,
        endsAt: "2026-03-02T13:00:00Z",
        endsOffsetMinutes: 0,
      }),
    );
    await expect403(
      await send(app, "DELETE", `/management-api/roster/shifts/${missing}`, staffCookie),
    );
    await expect403(
      await send(app, "POST", `/management-api/roster/${missing}/publish`, staffCookie),
    );
  });

  it("a manager decides a swap and an absence — the decider columns come back through the route", async ({
    onTestFinished,
  }) => {
    vi.setSystemTime(new Date("2026-01-01T10:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const a = await setupVenue();
    const swapA = await seedAcceptedSwap(a.personId);
    const absA = await seedRequestedAbsence(a.personId);
    const appA = mountApp();

    // A positive control that the queues surface the seeded rows at all, so the decides below act on
    // a swap the route really listed rather than on an id nothing ever returned.
    const aSwaps = (
      (await (await send(appA, "GET", "/management-api/swaps", a.managerCookie)).json()) as {
        id: string;
      }[]
    ).map((r) => r.id);
    expect(aSwaps).toContain(swapA);

    // The decide route stamps the decider on the row it approves; the stamp is read back here.
    const aDecides = await send(
      appA,
      "POST",
      `/management-api/swaps/${swapA}/decide`,
      a.managerCookie,
      {
        decision: "approved",
      },
    );
    expect(aDecides.status).toBe(204);
    const decided = await suite.db.execute<{
      status: string;
      decided_by_person_id: string | null;
      decided_at: string | null;
    }>(sql`select status, decided_by_person_id, decided_at from shift_swaps where id = ${swapA}`);
    expect(decided.rows[0]!.status).toBe("approved");
    expect(decided.rows[0]!.decided_by_person_id).toBe(a.personId);
    expect(decided.rows[0]!.decided_at).not.toBeNull();

    // And the absence decide lands its decider column too — a separate route and a separate table.
    const aDecidesAbs = await send(
      appA,
      "POST",
      `/management-api/absences/${absA}/decide`,
      a.managerCookie,
      { decision: "rejected" },
    );
    expect(aDecidesAbs.status).toBe(204);
    const decidedAbs = await suite.db.execute<{
      status: string;
      decided_by_person_id: string | null;
    }>(sql`select status, decided_by_person_id from absences where id = ${absA}`);
    expect(decidedAbs.rows[0]!.status).toBe("rejected");
    expect(decidedAbs.rows[0]!.decided_by_person_id).toBe(a.personId);
  });

  it("refuses the swap + absence + planned-vs-actual routes to a staff-role session — 403", async () => {
    // Three separate gate mechanisms stand behind these five routes: the shared `gated` helper and the
    // inline swap-decide and absence-decide composes.
    const { staffCookie } = await setupVenue();
    const app = mountApp();
    const missing = "00000000-0000-0000-0000-000000000000";
    const expect403 = async (res: Response) => {
      expect(res.status).toBe(403);
      expect((await res.json()) as { error: { code: string } }).toMatchObject({
        error: { code: "authorization.not_permitted" },
      });
    };
    await expect403(await send(app, "GET", "/management-api/swaps", staffCookie));
    await expect403(
      await send(app, "POST", `/management-api/swaps/${missing}/decide`, staffCookie, {
        decision: "approved",
      }),
    );
    await expect403(await send(app, "GET", "/management-api/absences", staffCookie));
    await expect403(
      await send(app, "POST", `/management-api/absences/${missing}/decide`, staffCookie, {
        decision: "approved",
      }),
    );
    await expect403(
      await send(
        app,
        "GET",
        "/management-api/planned-vs-actual?from=2026-03-02&to=2026-03-09",
        staffCookie,
      ),
    );
  });

  it("assembles the venue's planned-vs-actual", async () => {
    // Seed one shift on a PUBLISHED roster version — the planned side is published-only, so a
    // null-version draft would be excluded — and assert it comes back as a no-show. The windowing and
    // scoping logic itself is covered in `workforce-api.test.ts`.
    const v = await setupVenue();
    // `published_at` is a text column, and `nowIso()` is the canonical spelling its writers use.
    const [version] = await suite.db
      .insert(rosterVersions)
      .values({
        periodStart: "2026-03-02",
        periodEnd: "2026-03-08",
        status: "published",
        publishedAt: nowIso(),
      })
      .returning({ id: rosterVersions.id });
    await suite.db.insert(shifts).values({
      personId: v.personId,
      startsAt: "2026-03-02T09:00:00Z",
      startsOffsetMinutes: 0,
      endsAt: "2026-03-02T13:00:00Z",
      endsOffsetMinutes: 0,
      rosterVersionId: version!.id,
    });
    const res = await send(
      mountApp(),
      "GET",
      "/management-api/planned-vs-actual?from=2026-03-02&to=2026-03-09",
      v.managerCookie,
    );
    expect(res.status).toBe(200);
    const rows = (await res.json()) as {
      personId: string;
      workDate: string;
      noShow: boolean;
      plannedMinutes: number;
    }[];
    const row = rows.find((r) => r.personId === v.personId && r.workDate === "2026-03-02");
    expect(row).toBeDefined();
    expect(row!.noShow).toBe(true);
    expect(row!.plannedMinutes).toBe(240);
  });
});
