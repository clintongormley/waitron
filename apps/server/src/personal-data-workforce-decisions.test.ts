import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { withTransaction } from "@waitron/db";
import { seedPerson, seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { type ModuleRouteContext, personalDataParts, preparePersonalData } from "@waitron/module";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import {
  absences,
  balanceCorrections,
  beforeWaitron,
  employments,
  employmentTerms,
  payrollAdditions,
  timeOffChoices,
  personLimits,
  rosterVersions,
  ruleProfiles,
  ruleProfileVersions,
  shiftSwaps,
  shifts,
  WORKFORCE_ROUTES,
} from "@waitron/workforce";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it, onTestFinished, vi } from "vitest";
import { ALL_MODULES } from "./modules.js";
import { personalDataServerParts } from "./personal-data-export-api.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const AT = "2026-11-21T19:00:00.000Z";
const FILE = "workforce-decisions.json";

function prepareWorkforceDecisions(personId: string, file = FILE) {
  const parts = [
    ...personalDataParts(ALL_MODULES),
    ...personalDataServerParts(ALL_MODULES, suite.db),
  ].filter(({ part }) => part.files.includes(file));
  return suite.db.withWriteLock(() =>
    preparePersonalData(suite.db, parts, {
      personId,
      language: "en",
      at: new Date(AT),
      timeZone: "UTC",
    }),
  );
}

it("exports only decisions made for other staff after the initial write turn", async () => {
  await withTransaction(suite.db, async (tx) => {
    for (const id of ["ana", "bea", "clara", "dina"]) await seedPerson(tx, { id, displayName: id });
  });
  const build = await prepareWorkforceDecisions("ana");
  await withTransaction(suite.db, async (tx) => {
    const absence = {
      kind: "sick_leave",
      startsOn: "2026-11-23",
      endsOn: "2026-11-24",
      status: "approved",
      decidedAt: AT,
      note: "Private health note",
    } as const;
    await tx.insert(absences).values([
      { ...absence, id: "absence", personId: "bea", decidedByPersonId: "ana" },
      { ...absence, id: "own-absence", personId: "ana", decidedByPersonId: "ana" },
      { ...absence, id: "other-absence", personId: "bea", decidedByPersonId: "clara" },
    ]);
    const period = { periodStart: "2026-11-23", periodEnd: "2026-11-29" };
    await tx.insert(rosterVersions).values([
      {
        ...period,
        id: "second-rota",
        status: "published",
        publishedAt: AT,
        publishedByPersonId: "ana",
      },
      {
        ...period,
        id: "first-rota",
        status: "superseded",
        publishedAt: "2026-11-20T19:00:00.000Z",
        publishedByPersonId: "ana",
      },
      { ...period, id: "draft-rota", publishedByPersonId: "ana" },
      {
        ...period,
        id: "other-rota",
        status: "superseded",
        publishedAt: AT,
        publishedByPersonId: "clara",
      },
    ]);
    const shift = {
      startsAt: "2026-11-23T19:00:00.000Z",
      endsAt: "2026-11-23T23:00:00.000Z",
      startsOffsetMinutes: 60,
      endsOffsetMinutes: 60,
      rosterVersionId: "second-rota",
    };
    await tx.insert(shifts).values([
      { ...shift, id: "bea-shift", personId: "bea" },
      { ...shift, id: "ana-shift", personId: "ana" },
    ]);
    const swap = { status: "approved", decidedAt: AT, decidedByPersonId: "ana" } as const;
    await tx.insert(shiftSwaps).values([
      {
        ...swap,
        id: "swap",
        requestedByPersonId: "bea",
        fromShiftId: "bea-shift",
        toPersonId: "clara",
      },
      {
        ...swap,
        id: "offered-to-ana",
        requestedByPersonId: "bea",
        fromShiftId: "bea-shift",
        toPersonId: "ana",
      },
      {
        ...swap,
        id: "requested-by-ana",
        requestedByPersonId: "ana",
        fromShiftId: "ana-shift",
        toPersonId: "clara",
      },
      {
        ...swap,
        id: "other-swap",
        requestedByPersonId: "bea",
        fromShiftId: "bea-shift",
        toPersonId: "dina",
        decidedByPersonId: "clara",
      },
    ]);
    for (const [id, personId, requestedBy, authorizedBy, action] of [
      ["answer", "bea", "clara", "ana", "approve"],
      ["withdrawal", "bea", "ana", "ana", "propose"],
      ["own-answer", "ana", "ana", "ana", "confirm"],
      ["only-requested", "bea", "ana", "clara", "propose"],
    ]) {
      await tx.run(sql`insert into attendance_answers
        (id, person_id, requested_by_person_id, authorized_by_person_id, action, input, entry_ids, created_at)
        values (${id}, ${personId}, ${requestedBy}, ${authorizedBy}, ${action},
          ${JSON.stringify(id === "withdrawal" ? { action: "propose", withdraw: true } : { reason: "Private attendance note" })}, '["private-entry"]', ${AT})`);
    }
  });

  const files = await build();
  expect(files.map((file) => file.name)).toEqual([FILE]);
  expect(JSON.parse(files[0]!.content as string)).toEqual({
    absences: [{ id: "absence", outcome: "approved", at: AT }],
    swaps: [{ id: "swap", outcome: "approved", at: AT }],
    rotas: [
      {
        id: "first-rota",
        periodStart: "2026-11-23",
        periodEnd: "2026-11-29",
        at: "2026-11-20T19:00:00.000Z",
      },
      { id: "second-rota", periodStart: "2026-11-23", periodEnd: "2026-11-29", at: AT },
    ],
    attendance: [
      { id: "answer", action: "approve", at: AT },
      { id: "withdrawal", action: "withdraw", at: AT },
    ],
    beforeWaitron: [],
    contractTerms: [],
    balanceCorrections: [],
    payrollAdditions: [],
    payrollRemovals: [],
    keptAsTimeOff: [],
    ruleProfileVersions: [],
    personLimits: [],
  });
  await expect((await prepareWorkforceDecisions("dina"))()).resolves.toEqual([]);
});

it("lists contract and payroll decisions for others and the manager’s rule profile versions", async () => {
  await withTransaction(suite.db, async (tx) => {
    for (const id of ["ana", "bea", "clara", "dina"]) await seedPerson(tx, { id, displayName: id });
    const contract = {
      startDate: "2026-01-01",
    };
    await tx.insert(employments).values([
      { ...contract, id: "ana-contract", personId: "ana" },
      { ...contract, id: "bea-contract", personId: "bea" },
      { ...contract, id: "dina-contract", personId: "dina" },
    ]);
    const choice = {
      employmentId: "bea-contract",
      month: "2026-11-01",
      createdByPersonId: "ana",
      createdAt: AT,
    };
    const addition = { ...choice, kind: "hours" as const, minutes: 150 };
    const later = "2026-11-22T19:00:00.000Z";
    await tx.insert(payrollAdditions).values([
      { ...addition, id: "added", removedAt: later, removedByPersonId: "clara" },
      {
        ...addition,
        id: "removed",
        createdByPersonId: "clara",
        removedAt: later,
        removedByPersonId: "ana",
      },
      {
        ...addition,
        id: "own",
        employmentId: "ana-contract",
        removedAt: later,
        removedByPersonId: "ana",
      },
    ]);
    await tx.insert(timeOffChoices).values([
      { ...choice, id: "kept" },
      { ...choice, id: "own", employmentId: "ana-contract" },
      { ...choice, id: "other", employmentId: "dina-contract", createdByPersonId: "clara" },
    ]);
    await tx.insert(ruleProfiles).values({ id: "floor", name: "Floor", nameFolded: "floor" });
    const recorded = { createdByPersonId: "ana", createdAt: AT };
    const correction = {
      ...recorded,
      employmentId: "bea-contract",
      side: "time_off" as const,
      fromAmount: 360,
      toAmount: 240,
      reason: "Counted twice",
    };
    await tx.insert(balanceCorrections).values([
      { ...correction, id: "corrected" },
      { ...correction, id: "own", employmentId: "ana-contract" },
      { ...correction, id: "another", createdByPersonId: "clara" },
    ]);
    const earlier = "2026-11-20T19:00:00.000Z";
    const balance = { ...recorded, employmentId: "bea-contract", holidayDays: 3 };
    await tx.insert(beforeWaitron).values([
      { ...balance, id: "revised", holidayDays: 5 },
      { ...balance, id: "original", createdAt: earlier },
      { ...balance, id: "own", employmentId: "ana-contract" },
      { ...balance, id: "other", createdByPersonId: "clara" },
    ]);
    const version = { ...recorded, profileId: "floor", figures: NEUTRAL_WORK_RULES.profileStart };
    await tx.insert(ruleProfileVersions).values([
      { ...version, id: "second-version", startsOn: "2026-12-01" },
      { ...version, id: "first-version", startsOn: "2026-11-01", createdAt: earlier },
      { ...version, id: "other-version", startsOn: "2027-01-01", createdByPersonId: "clara" },
    ]);
    const terms = { ...recorded, fullTime: true, minutesPerWeek: 2400, profileId: "floor" };
    await tx.insert(employmentTerms).values([
      { ...terms, id: "second-terms", employmentId: "bea-contract", startsOn: "2026-12-01" },
      {
        ...terms,
        id: "first-terms",
        employmentId: "bea-contract",
        startsOn: "2026-01-01",
        createdAt: earlier,
      },
      { ...terms, id: "own-terms", employmentId: "ana-contract", startsOn: "2026-01-01" },
      {
        ...terms,
        id: "other-terms",
        employmentId: "bea-contract",
        startsOn: "2027-01-01",
        createdByPersonId: "clara",
      },
      {
        ...terms,
        id: "dina-own-terms",
        employmentId: "dina-contract",
        startsOn: "2026-01-01",
        createdByPersonId: "dina",
      },
    ]);
    const limit = { ...recorded, kind: "cannot" as const, weekdays: [2] };
    await tx.insert(personLimits).values([
      { ...limit, id: "second-limit", personId: "bea" },
      { ...limit, id: "first-limit", personId: "bea", createdAt: earlier },
      { ...limit, id: "own-limit", personId: "ana" },
      { ...limit, id: "other-limit", personId: "bea", createdByPersonId: "clara" },
    ]);
  });

  const files = await (await prepareWorkforceDecisions("ana"))();
  expect(files.map((file) => file.name)).toEqual([FILE]);
  expect(JSON.parse(files[0]!.content as string)).toEqual({
    absences: [],
    swaps: [],
    rotas: [],
    attendance: [],
    balanceCorrections: [{ id: "corrected", at: AT }],
    payrollAdditions: [{ id: "added", at: AT }],
    payrollRemovals: [{ id: "removed", at: "2026-11-22T19:00:00.000Z" }],
    keptAsTimeOff: [{ id: "kept", at: AT }],
    beforeWaitron: [
      { id: "original", at: "2026-11-20T19:00:00.000Z" },
      { id: "revised", at: AT },
    ],
    contractTerms: [
      { id: "first-terms", at: "2026-11-20T19:00:00.000Z" },
      { id: "second-terms", at: AT },
    ],
    ruleProfileVersions: [
      { id: "first-version", at: "2026-11-20T19:00:00.000Z" },
      { id: "second-version", at: AT },
    ],
    personLimits: [
      { id: "first-limit", at: "2026-11-20T19:00:00.000Z" },
      { id: "second-limit", at: AT },
    ],
  });
  await expect((await prepareWorkforceDecisions("dina"))()).resolves.toEqual([]);
});

it("names whoever last changed contract terms or a profile's figures, in both people's copies", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => void vi.useRealTimers());
  vi.setSystemTime(new Date(AT));
  const app = new Hono();
  WORKFORCE_ROUTES.mount(
    app,
    { db: suite.db, cfg: {}, core: {} as ModuleRouteContext["core"] },
    () => {},
  );
  await seedVenue(suite.db);
  const manager = async (displayName: string) => {
    const pinHash = fixturePinHash("1234");
    const [person] = await seedPersons(suite.db, { displayName, pinHash, role: "manager" });
    const personId = person!.id;
    const { token } = await withTransaction(suite.db, (tx) =>
      startManagementSession(tx, { method: "password", personId }),
    );
    const headers = { cookie: `${MANAGEMENT_COOKIE}=${token}`, "content-type": "application/json" };
    return {
      personId,
      async send<T>(method: string, path: string, body?: unknown): Promise<T> {
        const response = await app.request(`/management-api/${path}`, {
          method,
          headers,
          body: JSON.stringify(body),
        });
        expect(response.status).toBeLessThan(300);
        return (await response.json()) as T;
      },
    };
  };
  const [ana, bob] = [await manager("Ana"), await manager("Bob")];
  const carol = await seedPerson(suite.db, { displayName: "Carol" });
  const copy = async (personId: string, file: string) => {
    const files = await (await prepareWorkforceDecisions(personId, file))();
    const found = files.find(({ name }) => name === file);
    return found && JSON.parse(found.content as string);
  };
  interface Contract {
    terms: { id: string; minutesPerWeek: number }[];
  }
  interface Profile {
    id: string;
    name: string;
    versions: { id: string; figures: { maxDayMinutes: number | null } }[];
  }

  const terms = {
    id: null,
    fullTime: false,
    minutesPerWeek: 2265,
    profileId: null,
    differences: {},
  };
  const draft = {
    id: null,
    startDate: "2026-01-01",
    endDate: null,
    terms: [
      { ...terms, startsOn: "2026-01-01" },
      { ...terms, startsOn: "2026-03-01" },
    ],
  };
  await ana.send("PUT", `contracts/${carol}`, { revision: 0, contracts: [draft] });
  await ana.send("POST", "rule-profiles", {
    name: "Floor",
    figures: NEUTRAL_WORK_RULES.profileStart,
  });

  const later = "2026-11-21T19:05:00.000Z";
  vi.setSystemTime(new Date(later));
  const { contracts } = await bob.send<{ contracts: Contract[] }>("GET", `contracts/${carol}`);
  const [first, second] = contracts[0]!.terms;
  await bob.send("PUT", `contracts/${carol}`, {
    revision: 1,
    contracts: [{ ...contracts[0], terms: [first, { ...second, minutesPerWeek: 999 }] }],
  });
  const { profiles } = await bob.send<{ profiles: Profile[] }>("GET", "rule-profiles");
  const { id: profileId, name, versions } = profiles[0]!;
  const version = versions[0]!;
  await bob.send("PUT", `rule-profiles/${profileId}`, {
    revision: 1,
    name,
    versions: [{ ...version, figures: { ...version.figures, maxDayMinutes: 401 } }],
  });

  expect((await copy(carol, "employment.json")).employments[0].terms).toMatchObject([
    { minutesPerWeek: 2265, createdBy: "Ana", createdAt: AT },
    { minutesPerWeek: 999, createdBy: "Bob", createdAt: later },
  ]);
  const nothingElse = {
    balanceCorrections: [],
    beforeWaitron: [],
    payrollAdditions: [],
    payrollRemovals: [],
    keptAsTimeOff: [],
    absences: [],
    swaps: [],
    rotas: [],
    attendance: [],
    personLimits: [],
  };
  expect(await copy(ana.personId, FILE)).toEqual({
    ...nothingElse,
    contractTerms: [{ id: first!.id, at: AT }],
    ruleProfileVersions: [],
  });
  expect(await copy(bob.personId, FILE)).toEqual({
    ...nothingElse,
    contractTerms: [{ id: second!.id, at: later }],
    ruleProfileVersions: [{ id: version.id, at: later }],
  });
});

it("keeps the original approval separate from both edits in personal exports", async () => {
  const startsOn = "2026-11-23";
  const first = {
    startsOn,
    endsOn: "2026-11-29",
    lastDay: "2026-11-27",
    changedAt: "2026-11-22T10:00:00.000Z",
  };
  const last = {
    startsOn,
    endsOn: first.lastDay,
    lastDay: null,
    changedAt: "2026-11-22T11:00:00.000Z",
  };
  await withTransaction(suite.db, async (tx) => {
    for (const id of ["ana", "bea", "clara", "dina"])
      await seedPerson(tx, { id, displayName: "Manager " + id });
    await tx.insert(absences).values({
      id: "leave",
      personId: "bea",
      kind: "holiday",
      startsOn,
      endsOn: last.endsOn,
      status: "cancelled",
      decidedAt: AT,
      decidedByPersonId: "ana",
      changes: [
        { ...first, changeId: "first", changedByPersonId: "clara" },
        { ...last, changeId: "last", changedByPersonId: "dina" },
      ],
    });
  });
  const read = async (id: string, file = FILE) => {
    const [part] = await (await prepareWorkforceDecisions(id, file))();
    return (JSON.parse(part!.content as string) as { absences: unknown[] }).absences;
  };
  expect(await read("ana")).toEqual([{ id: "leave", outcome: "approved", at: AT }]);
  expect(await read("clara")).toEqual([{ id: "leave", outcome: "shortened", at: first.changedAt }]);
  expect(await read("dina")).toEqual([{ id: "leave", outcome: "cancelled", at: last.changedAt }]);
  const [booking] = await read("bea", "absences.json");
  expect(booking).toMatchObject({ status: "cancelled", decidedBy: "Manager ana" });
  expect((booking as { changes: unknown }).changes).toEqual([
    { ...first, changedBy: "Manager clara" },
    { ...last, changedBy: "Manager dina" },
  ]);
});
