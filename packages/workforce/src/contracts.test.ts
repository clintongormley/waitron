import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { CORE_MIGRATIONS, dayCutoverChanges, newId, withTransaction } from "@waitron/db";
import { seedBusinessDay, seedNode, seedTaxpayer } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { persons } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { jobOrigin } from "@waitron/shared";
import { routed } from "../test/contracts.js";
import { insertTimeEntry, seedFixtureVenue } from "../test/fixtures.js";
import { type ContractDraft, readPersonContracts, savePersonContracts } from "./contracts.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { closePayPeriod } from "./pay-period-close.js";
import type { LimitValues, PersonLimit } from "./person-limits.js";
import { employments } from "./schema/employments.js";
import { balanceCorrections } from "./schema/hours-owed.js";
import { personLimits } from "./schema/person-limits.js";
import { employmentTerms, ruleProfiles, ruleProfileVersions } from "./schema/work-rules.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS] });
const TODAY = "2026-12-30";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T14:00:00Z`));
});
afterEach(() => void vi.useRealTimers());

type Terms = ContractDraft["terms"][number];
const terms = (startsOn: string, values: Partial<Terms> = {}): Terms => ({
  id: null,
  startsOn,
  fullTime: false,
  minutesPerWeek: 1800,
  profileId: null,
  differences: {},
  ...values,
});
const contract = (
  startDate: string,
  endDate: string | null = null,
  rows = [terms(startDate)],
): ContractDraft => ({ id: null, startDate, endDate, terms: rows });

async function worker(displayName: string, status?: "pending" | "suspended") {
  const [person] = await seedPersons(suite.db, { displayName, pinHash: "scrypt$00$00", status });
  return person!.id;
}

async function floorProfile() {
  const [profile] = await suite.db
    .insert(ruleProfiles)
    .values({ name: "Floor", nameFolded: "floor" })
    .returning();
  const [version] = await suite.db
    .insert(ruleProfileVersions)
    .values({
      profileId: profile!.id,
      startsOn: "0001-01-01",
      figures: NEUTRAL_WORK_RULES.profileStart,
    })
    .returning();
  return { id: profile!.id, versionId: version!.id };
}

interface Window {
  today: string;
  person: { personId: string; name: string; status: string };
  revision: number;
  contracts: (ContractDraft & { id: string })[];
  limits: PersonLimit[];
  profiles: { id: string; name: string; versions: unknown[] }[];
}

async function manager() {
  const { app, cookie } = await routed(suite.db, "manager");
  const request = (method: string, suffix: string, body?: unknown) =>
    app.request("/management-api/contracts" + suffix, {
      method,
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const ana = await worker("Ana");
  const read = async (personId = ana) => {
    const response = await request("GET", "/" + personId);
    expect(response.status).toBe(200);
    return (await response.json()) as Window;
  };
  const save = (revision: number, contracts: unknown, personId = ana) =>
    request("PUT", "/" + personId, { revision, contracts });
  const refusal = async (response: Response) => {
    const { error } = (await response.json()) as { error: { code: string; params: unknown } };
    return { status: response.status, code: error.code, params: error.params };
  };
  return {
    ana,
    request,
    read,
    save,
    refusal,
    /** Saves the first set of a person's contracts and answers it as it is then read. */
    async start(contracts: ContractDraft[], personId = ana) {
      expect((await save(0, contracts, personId)).status).toBe(200);
      return (await read(personId)).contracts;
    },
    async refused(revision: number, contracts: unknown) {
      const before = await read();
      const answer = await refusal(await save(revision, contracts));
      expect(await read()).toEqual(before);
      return answer;
    },
  };
}

const limit = (values: Partial<LimitValues & { id: string | null }> = {}) => ({
  id: null as string | null,
  kind: "cannot",
  weekdays: [2],
  startsAt: null,
  endsAt: null,
  fromDate: null,
  untilDate: null,
  ...values,
});

const invalid = (field: string) => ({ status: 400, code: "contract.invalid", params: { field } });

it.each([2250, 2265, 0, 10_080])("saves and reads %i minutes a week", async (minutesPerWeek) => {
  const { ana, read, save } = await manager();
  const profile = await floorProfile();
  expect(await read()).toEqual({
    today: TODAY,
    dayCutover: "06:00",
    countryCode: "ES",
    firstClockIns: { venue: null, person: null },
    correctedHolidayYears: {},
    person: { personId: ana, name: "Ana", status: "active" },
    revision: 0,
    contracts: [],
    limits: [],
    profiles: [
      {
        id: profile.id,
        name: "Floor",
        revision: 1,
        versions: [
          {
            id: profile.versionId,
            startsOn: "0001-01-01",
            figures: NEUTRAL_WORK_RULES.profileStart,
          },
        ],
      },
    ],
  });
  const values = {
    fullTime: true,
    minutesPerWeek,
    profileId: profile.id,
    differences: { minRestMinutes: 600, maxDayMinutes: null },
  };
  const draft = contract("2026-01-01", "2027-06-30", [terms("2026-01-01", values)]);
  const saved = await save(0, [draft]);
  expect([saved.status, await saved.json()]).toEqual([200, { revision: 1 }]);
  const after = await read();
  expect(after.revision).toBe(1);
  expect(after.contracts).toEqual([
    {
      id: expect.any(String),
      startDate: "2026-01-01",
      endDate: "2027-06-30",
      terms: [{ id: expect.any(String), startsOn: "2026-01-01", ...values }],
    },
  ]);
  const typedBy = await suite.db
    .select({ name: persons.displayName })
    .from(employmentTerms)
    .leftJoin(persons, eq(employmentTerms.createdByPersonId, persons.id));
  expect(typedBy).toEqual([{ name: "manager" }]);
});

const bad = (values: Record<string, unknown>) => [{ ...contract("2026-01-01"), ...values }];
const badTerms = (values: Record<string, unknown>) =>
  bad({ terms: [{ ...terms("2026-01-01"), ...values }] });
it.each<[string, unknown]>([
  ["contracts", undefined],
  ["contracts", [null]],
  ["id", bad({ id: undefined })],
  ["startDate", bad({ startDate: undefined })],
  ["startDate", bad({ startDate: "2026-02-30" })],
  ["endDate", bad({ endDate: undefined })],
  ["endDate", bad({ endDate: "2025-12-31" })],
  ["terms", bad({ terms: null })],
  ["terms", bad({ terms: [] })],
  ["terms", bad({ terms: [null] })],
  ["id", badTerms({ id: undefined })],
  ["startsOn", badTerms({ startsOn: "2026-01-02" })],
  ["startsOn", bad({ terms: [terms("2026-01-01"), terms("2026-01-01")] })],
  ["startsOn", bad({ terms: [terms("2026-01-01"), terms("2026-02-30")] })],
  ["startsOn", bad({ endDate: "2026-01-31", terms: [terms("2026-01-01"), terms("2026-02-01")] })],
  ["fullTime", badTerms({ fullTime: 1 })],
  ["minutesPerWeek", badTerms({ minutesPerWeek: 2250.5 })],
  ["minutesPerWeek", badTerms({ minutesPerWeek: -30 })],
  ["minutesPerWeek", badTerms({ minutesPerWeek: 10_081 })],
  ["minutesPerWeek", badTerms({ minutesPerWeek: null })],
  ["profileId", badTerms({ profileId: undefined })],
  ["profileId", badTerms({ profileId: "not-a-profile" })],
])("refuses a wrong %s and saves nothing: %j", async (field, contracts) => {
  const { refused } = await manager();
  expect(await refused(0, contracts)).toEqual(invalid(field));
});

it("refuses differing rules that are missing or not a figure", async () => {
  const { refused, save } = await manager();
  const answer = { status: 400, code: "work_rules.invalid" };
  expect(await refused(0, badTerms({ differences: undefined }))).toEqual({
    ...answer,
    params: { field: "differences" },
  });
  expect(await refused(0, badTerms({ differences: { minRestMinutes: -1 } }))).toEqual({
    ...answer,
    params: { field: "minRestMinutes" },
  });
  for (const noticeDays of [0, 61]) {
    const response = await save(0, badTerms({ differences: { noticeDays } }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "work_rules.invalid", params: { field: "noticeDays" } },
    });
  }
});

it("refuses two contracts that share a day, naming the other one's dates", async () => {
  const { start, refused, save, read } = await manager();
  const [first] = await start([contract("2026-01-01", "2026-01-31")]);
  expect(await refused(1, [first, contract("2026-01-31")])).toEqual({
    status: 409,
    code: "contract.overlaps",
    params: { startDate: "2026-01-01", endDate: "2026-01-31" },
  });
  expect((await save(1, [contract("2026-02-01"), first])).status).toBe(200);
  const both = (await read()).contracts;
  expect(both.map(({ startDate }) => startDate)).toEqual(["2026-01-01", "2026-02-01"]);
  expect(await refused(2, [{ ...both[0]!, endDate: null }, both[1]])).toEqual({
    status: 409,
    code: "contract.overlaps",
    params: { startDate: "2026-02-01", endDate: null },
  });
});

it("keeps a contract from the day it starts, and removes one that starts tomorrow", async () => {
  const { start, refused, save, read } = await manager();
  const [current, next] = await start([contract(TODAY, TODAY), contract("2026-12-31")]);
  expect(await refused(1, [next])).toEqual({ status: 409, code: "contract.started", params: {} });
  expect((await save(1, [current])).status).toBe(200);
  expect((await read()).contracts).toEqual([current]);
});

it("keeps terms from the day they start, and removes ones that start tomorrow", async () => {
  const { start, refused, save, read } = await manager();
  const rows = [terms("2026-01-01"), terms(TODAY), terms("2026-12-31")];
  const [saved] = await start([contract("2026-01-01", null, rows)]);
  const [first, current, next] = saved!.terms;
  expect(await refused(1, [{ ...saved, terms: [first, next] }])).toEqual({
    status: 409,
    code: "contract.started",
    params: {},
  });
  expect((await save(1, [{ ...saved, terms: [first, current] }])).status).toBe(200);
  expect((await read()).contracts).toEqual([{ ...saved, terms: [first, current] }]);
});

it("refuses a save made from an older reading and changes nothing", async () => {
  const { start, refused, save, read } = await manager();
  const [saved] = await start([contract("2026-01-01")]);
  expect((await save(1, [{ ...saved, endDate: "2027-01-31" }])).status).toBe(200);
  expect(await refused(1, [{ ...saved, endDate: "2027-03-31" }])).toEqual({
    status: 409,
    code: "contract.changed",
    params: {},
  });
  expect(await read()).toMatchObject({ revision: 2, contracts: [{ endDate: "2027-01-31" }] });
});

it("accepts one of two saves made at the same moment", async () => {
  const { save, read, refusal } = await manager();
  const answers = await Promise.all([
    save(0, [contract("2026-01-01")]),
    save(0, [contract("2026-02-01")]),
  ]);
  const lost = answers.filter(({ ok }) => !ok);
  expect(await Promise.all(lost.map(refusal))).toEqual([
    { status: 409, code: "contract.changed", params: {} },
  ]);
  const { revision, contracts } = await read();
  expect([revision, contracts.length]).toEqual([1, 1]);
});

const three = () =>
  contract("2026-01-01", null, [
    terms("2026-01-01", { minutesPerWeek: 2400 }),
    terms("2026-03-01", { minutesPerWeek: 1200 }),
    terms("2027-02-01", { minutesPerWeek: 2160 }),
  ]);

it("corrects terms that have started but keeps every one and its day", async () => {
  const { start, refused, save, read } = await manager();
  const [saved] = await start([three()]);
  const [first, second, planned] = saved!.terms;
  const started = { status: 409, code: "contract.started", params: {} };
  const having = (...rows: unknown[]) => [{ ...saved, terms: rows }];
  expect(await refused(1, having(first, planned))).toEqual(started);
  expect(await refused(1, having({ ...second, startsOn: "2026-01-01" }, planned))).toEqual(started);
  expect(await refused(1, having({ ...first, id: null }, second, planned))).toEqual(started);
  expect(await refused(1, having(first, { ...second, startsOn: "2026-04-01" }, planned))).toEqual(
    invalid("startsOn"),
  );
  expect(await refused(1, having(first, second, second))).toEqual(invalid("id"));
  const corrected = { ...second, minutesPerWeek: 1440, fullTime: true };
  expect((await save(1, having(first, corrected, planned))).status).toBe(200);
  expect((await read()).contracts).toEqual([{ ...saved, terms: [first, corrected, planned] }]);
});

it("replaces a planned change on its own day and adds one for days already past", async () => {
  const { start, save, read } = await manager();
  const [saved] = await start([three()]);
  const [first, second, planned] = saved!.terms;
  const rows = [
    first,
    second,
    terms("2026-12-15", { minutesPerWeek: 900 }),
    { ...planned!, id: null, minutesPerWeek: 600 },
  ];
  expect((await save(1, [{ ...saved, terms: rows }])).status).toBe(200);
  const after = (await read()).contracts[0]!.terms;
  expect(after.map((row) => [row.startsOn, row.minutesPerWeek])).toEqual([
    ["2026-01-01", 2400],
    ["2026-03-01", 1200],
    ["2026-12-15", 900],
    ["2027-02-01", 600],
  ]);
  expect(after.slice(0, 2)).toEqual([first, second]);
});

it.each<[string, number[]]>([
  ["2025-11-01", [2400, 1200, 2160]],
  ["2026-02-28", [2400, 1200, 2160]],
  ["2026-03-01", [1200, 2160]],
  ["2026-04-01", [1200, 2160]],
])("moves the start to %s and drops only terms that ended before it", async (day, hours) => {
  const { start, refused, save, read } = await manager();
  const [saved] = await start([three()]);
  const kept = saved!.terms.slice(-hours.length);
  const moved = { ...saved!, startDate: day, terms: [{ ...kept[0]!, startsOn: day }] };
  moved.terms.push(...kept.slice(1));
  const tooFew = { ...moved, terms: [{ ...kept[1]!, startsOn: day }, ...kept.slice(2)] };
  expect((await refused(1, [tooFew])).code).toBe("contract.started");
  expect((await save(1, [moved])).status).toBe(200);
  const after = (await read()).contracts;
  expect(after).toEqual([moved]);
  expect(after[0]!.terms.map((row) => row.minutesPerWeek)).toEqual(hours);
});

it("refuses a planned change moved onto the contract's start", async () => {
  const { start, refused } = await manager();
  const rows = [terms("2026-01-01"), terms("2027-01-01", { minutesPerWeek: 2400 })];
  const [saved] = await start([contract("2026-01-01", null, rows)]);
  const [first, planned] = saved!.terms;
  const startDate = "2025-12-01";
  const moved = { ...saved, startDate, terms: [{ ...planned, startsOn: startDate }, first] };
  expect(await refused(1, [moved])).toEqual(invalid("startsOn"));
});

it("starts a contract that has not started with its planned change", async () => {
  const { start, save, read } = await manager();
  const rows = [
    terms("2027-02-01", { minutesPerWeek: 1800 }),
    terms("2027-06-01", { minutesPerWeek: 2400 }),
  ];
  const [saved] = await start([contract("2027-02-01", null, rows)]);
  const moved = { ...saved!, terms: [{ ...saved!.terms[1]!, startsOn: "2027-02-01" }] };
  expect((await save(1, [moved])).status).toBe(200);
  expect((await read()).contracts).toEqual([moved]);
});

it("ends a contract before terms that had started, and drops them", async () => {
  const { start, refused, save, read } = await manager();
  const [saved] = await start([three()]);
  const [first, second] = saved!.terms;
  const lastDay = { ...saved!, endDate: "2026-03-01", terms: [first] };
  expect((await refused(1, [lastDay])).code).toBe("contract.started");
  expect(await refused(1, [{ ...saved, endDate: "2026-02-28", terms: [first, second] }])).toEqual(
    invalid("startsOn"),
  );
  const ended = { ...saved!, endDate: "2026-02-28", terms: [first] };
  expect((await save(1, [ended])).status).toBe(200);
  expect((await read()).contracts).toEqual([ended]);
});

it("never touches another person's contract or terms", async () => {
  const { start, refused, read, save, refusal } = await manager();
  const ben = await worker("Ben");
  const [his] = await start([contract("2026-01-01")], ben);
  const [hers] = await start([contract("2026-01-01")]);
  const hisTerms = { ...his!.terms[0]!, minutesPerWeek: 60 };
  for (const contracts of [
    [his],
    [hers, { ...contract("2027-01-01"), id: his!.id }],
    [{ ...hers, terms: [hisTerms] }],
    [{ ...contract("2025-01-01", "2025-12-31"), terms: [{ ...hisTerms, startsOn: "2025-01-01" }] }],
    [hers, hers],
  ])
    expect(await refused(1, contracts)).toEqual(invalid("id"));
  expect((await read(ben)).contracts).toEqual([his]);
  expect(await refusal(await save(0, [], newId()))).toMatchObject({
    status: 404,
    code: "person.not_found",
  });
});

it("keeps custom pay rules until the contract returns to the profile", async () => {
  const { start, save, read } = await manager();
  const differences = {
    fullTimeYearMinutes: null,
    allowanceEnabled: false,
    holidayDays: 23,
    publicHolidaysUseLeave: true,
    extraHours: { kind: "time_off", backMinutesPerHour: 90, months: 4 },
    night: { startMinute: 1320, endMinute: 360, warn: true, extraBasisPoints: 0 },
    holidayExtraBasisPoints: null,
  } as const;
  const [saved] = await start([
    { ...contract("2026-01-01"), terms: [terms("2026-01-01", { differences })] },
  ]);
  expect(saved!.terms[0]!.differences).toEqual(differences);
  expect((await save(1, [{ ...saved, terms: [{ ...saved!.terms[0], differences: {} }] }])).ok).toBe(
    true,
  );
  expect((await read()).contracts[0]!.terms[0]!.differences).toEqual({});
});

it("changes and removes personal annual limits independently on each date", async () => {
  const { start, save, read } = await manager();
  const [saved] = await start([contract("2026-01-01")]);
  const first = saved!.terms[0]!;
  await suite.db
    .update(employmentTerms)
    .set({ differences: { yearToleranceBasisPoints: 35, minRestMinutes: 600 } })
    .where(eq(employmentTerms.id, first.id!));
  const rows = [
    {
      ...first,
      differences: { maxDayMinutes: 480, yearToleranceBasisPoints: 99, allowanceEnabled: true },
    },
    terms("2027-01-01", { differences: { maxWeekMinutes: null } }),
  ];
  expect((await save(1, [{ ...saved, terms: rows }])).status).toBe(200);
  expect((await read()).contracts[0]!.terms.map((row) => row.differences)).toEqual([
    { yearToleranceBasisPoints: 99, allowanceEnabled: true, maxDayMinutes: 480 },
    { maxWeekMinutes: null },
  ]);
});

it("lists active and invited people by name with their contracts", async () => {
  const { ana, request, start, read, save } = await manager();
  const zoe = await worker("Zoe", "pending");
  const sam = await worker("Sam", "suspended");
  const profile = await floorProfile();
  const contracts = await start([contract("2026-01-01")]);
  const [his] = await start([contract("2026-01-01")], sam);
  const list = await request("GET", "");
  expect(list.status).toBe(200);
  expect(await list.json()).toEqual({
    today: TODAY,
    countryCode: "ES",
    people: [
      { personId: ana, name: "Ana", status: "active", contracts, limits: [] },
      { personId: zoe, name: "Zoe", status: "pending", contracts: [], limits: [] },
      {
        personId: expect.any(String),
        name: "manager",
        status: "active",
        contracts: [],
        limits: [],
      },
    ],
    profiles: [{ id: profile.id, name: "Floor" }],
  });
  expect((await save(1, [{ ...his, endDate: TODAY }], sam)).status).toBe(200);
  expect(await read(sam)).toMatchObject({
    person: { personId: sam, name: "Sam", status: "suspended" },
    contracts: [{ id: his!.id, endDate: TODAY }],
  });
  expect((await request("GET", "/" + newId())).status).toBe(404);
});

it("takes the business day, not the calendar day, as today", async () => {
  vi.setSystemTime(new Date("2026-12-31T01:00:00Z"));
  const { read } = await manager();
  expect((await read()).today).toBe(TODAY);
});

it("stores an ended contract's terms and the next one's under their own contracts", async () => {
  const { start, save } = await manager();
  const stored = () =>
    suite.db
      .select({
        start: employments.startDate,
        minutes: employmentTerms.minutesPerWeek,
        fullTime: employmentTerms.fullTime,
      })
      .from(employmentTerms)
      .innerJoin(employments, eq(employmentTerms.employmentId, employments.id))
      .orderBy(employmentTerms.startsOn);
  const [saved] = await start([three()]);
  expect(await stored()).toEqual([
    { start: "2026-01-01", minutes: 2400, fullTime: false },
    { start: "2026-01-01", minutes: 1200, fullTime: false },
    { start: "2026-01-01", minutes: 2160, fullTime: false },
  ]);
  const ended = {
    ...saved,
    endDate: "2026-02-28",
    terms: [{ ...saved!.terms[0], fullTime: true }],
  };
  const next = contract("2027-01-01", null, [terms("2027-01-01", { minutesPerWeek: 300 })]);
  expect((await save(1, [ended, next])).status).toBe(200);
  expect(await stored()).toEqual([
    { start: "2026-01-01", minutes: 2400, fullTime: true },
    { start: "2027-01-01", minutes: 300, fullTime: false },
  ]);
});

async function closeNovember() {
  await seedTaxpayer(suite.db);
  const nodeId = await seedNode(suite.db);
  await withTransaction(suite.db, (tx) =>
    closePayPeriod(tx, {
      nodeId,
      period: { start: "2026-11-01", end: "2026-12-01" },
      clock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
      now: "2026-12-01T05:00:00Z",
      paidBreakPolicy: null,
      origin: jobOrigin("dashboard"),
    }),
  );
}

/** Every row of every table, by table. */
function everything() {
  const tables = suite.db.all<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' order by name`,
  );
  return tables.map(({ name }) => [name, suite.db.all(sql`select * from ${sql.identifier(name)}`)]);
}

const startingOn = (saved: ContractDraft, startDate: string): ContractDraft => ({
  ...saved,
  startDate,
  terms: [{ ...saved.terms[0]!, startsOn: startDate }],
});

it.each<[string, string, string | null, string]>([
  ["a whole closed month", "2026-11-01", null, "2026-12-01"],
  ["days before the last closed day", "2026-11-01", null, "2026-11-30"],
  ["the last closed day", "2026-11-30", null, "2026-12-01"],
  ["the first closed day", "2026-10-01", null, "2026-11-02"],
  ["the last day of an ended contract", "2026-10-01", "2026-11-01", "2026-12-15"],
  ["every day it had begun, by starting tomorrow", "2026-11-01", null, "2026-12-31"],
])("refuses a later start that leaves out %s", async (_, from, endDate, to) => {
  const { start, save, refusal } = await manager();
  const [saved] = await start([contract(from, endDate)]);
  await closeNovember();
  const before = everything();
  const moved = { ...startingOn(saved!, to), endDate: endDate && "2026-12-31" };
  expect(await refusal(await save(1, [moved]))).toEqual({
    status: 409,
    code: "contract.start_closed",
    params: {},
  });
  expect(everything()).toEqual(before);
});

it("refuses a later start over a closed month even when a new contract covers the days", async () => {
  const { start, save, refusal } = await manager();
  const [saved] = await start([contract("2026-11-01")]);
  await closeNovember();
  const before = everything();
  const drafts = [contract("2026-11-01", "2026-11-30"), startingOn(saved!, "2026-12-01")];
  expect(await refusal(await save(1, drafts))).toEqual({
    status: 409,
    code: "contract.start_closed",
    params: {},
  });
  expect(everything()).toEqual(before);
});

it.each<[string, string, string | null, string]>([
  ["later, after the closed month", "2026-12-01", null, "2026-12-15"],
  ["later, up to the first closed day", "2026-10-01", null, "2026-11-01"],
  ["later, over a closed month it had ended before", "2026-10-01", "2026-10-31", "2026-12-01"],
  ["earlier, before the closed month", "2026-11-01", null, "2026-10-01"],
  ["earlier, into the closed month", "2026-12-01", null, "2026-11-15"],
])("moves a start %s", async (_, from, endDate, to) => {
  const { start, save, read } = await manager();
  const [saved] = await start([contract(from, endDate)]);
  await closeNovember();
  const moved = { ...startingOn(saved!, to), endDate: endDate && "2026-12-31" };
  expect((await save(1, [moved])).status).toBe(200);
  expect(await read()).toMatchObject({ revision: 2, contracts: [moved] });
});

it("moves a start past a month nobody has closed", async () => {
  const { start, save, read } = await manager();
  const [saved] = await start([contract("2026-11-01")]);
  const moved = startingOn(saved!, "2026-12-01");
  expect((await save(1, [moved])).status).toBe(200);
  expect((await read()).contracts).toEqual([moved]);
});

const split = NEUTRAL_WORK_RULES.profileStart.split;
const reversed = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).reverse()) as T;

/** Terms from January and from March that Ana typed at `TODAY`, saved again by Bob a minute later. */
async function savedAgainByBob(change: (saved: ContractDraft, profileId: string) => ContractDraft) {
  await seedFixtureVenue(suite.db);
  const [ana, bob, carol] = [await worker("Ana"), await worker("Bob"), await worker("Carol")];
  const { id: profileId } = await floorProfile();
  const differences = { minRestMinutes: 600, split };
  const rows = [terms("2026-01-01", { differences }), terms("2026-03-01", { differences })];
  const save = (by: string, revision: number, draft: ContractDraft) =>
    withTransaction(suite.db, (tx) =>
      savePersonContracts(tx, by, carol, { revision, contracts: [draft] }),
    );
  await save(ana, 0, contract("2026-01-01", null, rows));
  const { contracts } = await withTransaction(suite.db, (tx) => readPersonContracts(tx, carol));
  vi.setSystemTime(new Date(`${TODAY}T14:01:00Z`));
  await save(bob, 1, change(contracts[0]!, profileId));
  return suite.db
    .select({ by: persons.displayName, at: employmentTerms.createdAt })
    .from(employmentTerms)
    .innerJoin(persons, eq(employmentTerms.createdByPersonId, persons.id))
    .orderBy(employmentTerms.startsOn);
}
const byAna = { by: "Ana", at: `${TODAY}T14:00:00.000Z` };
const byBob = { by: "Bob", at: `${TODAY}T14:01:00.000Z` };

it.each<[string, (profileId: string) => Partial<Terms>]>([
  ["weekly hours", () => ({ minutesPerWeek: 999 })],
  ["full or part time", () => ({ fullTime: true })],
  ["rule profile", (profileId) => ({ profileId })],
  ["differing rules", () => ({ differences: { minRestMinutes: 600 } })],
  [
    "one figure inside a differing rule",
    () => ({ differences: { minRestMinutes: 600, split: { ...split, minPartMinutes: 1 } } }),
  ],
])("names whoever changed the %s of some terms, and only of those", async (_, values) => {
  const rows = await savedAgainByBob((saved, profileId) => {
    const [first, second] = saved.terms;
    return { ...saved, terms: [first!, { ...second!, ...values(profileId) }] };
  });
  expect(rows).toEqual([byAna, byBob]);
});

it("names whoever moved a contract's start on its first terms only", async () => {
  const rows = await savedAgainByBob((saved) => {
    const [first, second] = saved.terms;
    const startDate = "2026-01-15";
    return { ...saved, startDate, terms: [{ ...first!, startsOn: startDate }, second!] };
  });
  expect(rows).toEqual([byBob, byAna]);
});

it("keeps who typed terms sent back with the same values in another order", async () => {
  const rows = await savedAgainByBob((saved) => ({
    ...saved,
    endDate: "2027-12-31",
    terms: saved.terms.map((row) =>
      reversed({ ...row, differences: reversed({ ...row.differences, split: reversed(split) }) }),
    ),
  }));
  expect(rows).toEqual([byAna, byAna]);
});

const salary = {
  unit: "month",
  amountCents: 150000,
  paymentsPerYear: 14,
  extraHourCents: 1800,
  socialSecurityBasisPoints: 0,
};

async function payAccess() {
  const limited = await manager();
  const { app, cookie } = await routed(suite.db, "admin");
  const url = "/management-api/contracts";
  const one = url + "/" + limited.ana;
  const read = async (all = false) =>
    (await app.request(all ? url : one, { headers: { cookie } })).json();
  const save = (revision: number, draft: unknown, limits?: unknown) =>
    app.request(one, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ revision, contracts: [draft], limits }),
    });
  const first = terms("2026-01-01", { minutesPerWeek: 2400 });
  const initial = contract(first.startsOn, null, [first]);
  return { limited, read, save, initial, first };
}

it("refuses even a pay removal or confirmation without the right, including the rest of the save", async () => {
  const { limited, initial, first } = await payAccess();
  for (const patch of [{ pay: null }, { pay: salary }, { keepPay: true }]) {
    expect((await limited.save(0, [{ ...initial, terms: [{ ...first, ...patch }] }])).status).toBe(
      403,
    );
  }
  expect(await limited.read()).toMatchObject({ revision: 0, contracts: [] });
});

it.each([
  [salary, true],
  [{ ...salary, unit: "year", paymentsPerYear: null, amountCents: 2100000 }, true],
  [{ ...salary, unit: "hour", paymentsPerYear: null, amountCents: 1200 }, false],
] as const)("copies %j when hours change without pay access, check = %s", async (pay, toCheck) => {
  const { limited, read, save, initial, first } = await payAccess();
  expect((await save(0, { ...initial, terms: [{ ...first, pay }] })).status).toBe(200);
  const hidden = async (response: Response, expected = 200) => {
    expect(response.status).toBe(expected);
    expect(await response.text()).not.toMatch(
      /"pay|extra_hour_pay|social_security_rate|socialSecurityBasisPoints/i,
    );
  };
  await hidden(await limited.request("GET", ""));
  await hidden(await limited.request("GET", "/" + limited.ana));
  const [stored] = (await limited.read()).contracts;
  const change = [{ ...stored, terms: [...stored!.terms, terms("2026-02-01")] }];
  await hidden(await limited.save(1, change));
  await hidden(await limited.save(1, change), 409);
  const contracts = [
    { terms: [{ pay: { ...pay, toCheck: false } }, { pay: { ...pay, toCheck } }] },
  ];
  expect(await read()).toMatchObject({ revision: 2, socialSecurityBasisPoints: 3223, contracts });
  const list = (await read(true)) as { people: { personId: string }[] };
  expect(list).toMatchObject({ socialSecurityBasisPoints: 3223 });
  expect(list.people.find((row) => row.personId === limited.ana)).toMatchObject({ contracts });
});

it("checks pay input before saving and lets a pay holder clear it", async () => {
  const { read, save, initial, first } = await payAccess();
  const create = (pay: unknown) => save(0, { ...initial, terms: [{ ...first, pay }] });
  for (const pay of [
    false,
    { ...salary, unit: "week" },
    { ...salary, amountCents: 0 },
    { ...salary, amountCents: 100_000_000_000_000 },
    { ...salary, extraHourCents: 100_000_000_000_000 },
    { ...salary, paymentsPerYear: 11 },
    { ...salary, unit: "hour" },
    { ...salary, extraHourCents: 1.2 },
    { ...salary, socialSecurityBasisPoints: 10001 },
  ]) {
    expect((await create(pay)).status).toBe(400);
  }
  expect((await create(salary)).status).toBe(200);
  const {
    contracts: [row],
  } = (await read()) as Window;
  expect((await save(1, { ...row, terms: [{ ...row!.terms[0], pay: null }] })).status).toBe(200);
  expect(await read()).toMatchObject({ contracts: [{ terms: [{ pay: null }] }] });
});

it("keeps a different later salary marked and confirms matching pay without adding terms", async () => {
  const { limited, read, save, initial, first } = await payAccess();
  const higher = { ...salary, amountCents: 170000 };
  const rows = [first, terms("2026-03-01"), terms("2026-05-01")].map((row, i) => ({
    ...row,
    pay: i === 2 ? higher : salary,
  }));
  expect((await save(0, { ...initial, terms: rows })).status).toBe(200);
  const [stored] = (await limited.read()).contracts;
  const profile = await floorProfile();
  const updated = stored!.terms.map((row, i) =>
    i === 0 ? { ...row, profileId: profile.id } : { ...row, minutesPerWeek: 1500 },
  );
  updated.splice(1, 0, terms("2026-02-01"));
  expect((await limited.save(1, [{ ...stored, terms: updated }])).status).toBe(200);
  const check = async (revision: number, marks: boolean[]) => {
    expect(await read()).toMatchObject({
      revision,
      contracts: [
        {
          terms: marks.map((toCheck, i) => ({ pay: { ...(i === 3 ? higher : salary), toCheck } })),
        },
      ],
    });
  };
  await check(2, [false, true, true, true]);
  const [draft] = (await limited.read()).contracts;
  const edit = (revision: number, index: number, patch: object) =>
    save(revision, {
      ...draft,
      terms: draft!.terms.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    });
  expect((await edit(2, 1, { pay: salary })).status).toBe(200);
  await check(3, [false, true, true, true]);
  const authors = () =>
    suite.db
      .select({ by: employmentTerms.createdByPersonId, at: employmentTerms.createdAt })
      .from(employmentTerms)
      .orderBy(employmentTerms.startsOn);
  const before = await authors();
  expect((await edit(3, 1, { keepPay: true })).status).toBe(200);
  await check(4, [false, false, false, true]);
  expect(await authors()).toEqual(before);
  expect((await edit(4, 3, { pay: salary })).status).toBe(200);
  expect(await read()).toMatchObject({
    revision: 5,
    contracts: [{ terms: Array(4).fill({ pay: { ...salary, toCheck: false } }) }],
  });
});

it("rejects a malformed pay confirmation", async () => {
  const { save, initial, first } = await payAccess();
  expect((await save(0, { ...initial, terms: [{ ...first, keepPay: "yes" }] })).status).toBe(400);
});

it("copies the revised pay to new terms in the same save", async () => {
  const { limited, read, save, initial, first } = await payAccess();
  expect((await save(0, { ...initial, terms: [{ ...first, pay: salary }] })).status).toBe(200);
  const [stored] = (await limited.read()).contracts;
  const pay = { ...salary, amountCents: 170000 };
  expect(
    (await save(1, { ...stored, terms: [{ ...stored!.terms[0], pay }, terms("2026-03-01")] }))
      .status,
  ).toBe(200);
  expect(await read()).toMatchObject({ contracts: [{ terms: [{ pay }, { pay }] }] });
});

it("keeps the pay of planned terms replaced on their own day, and copies it to later new ones", async () => {
  const { limited, read, save, initial, first } = await payAccess();
  const raise = { ...salary, amountCents: 170000 };
  const march = terms("2027-03-01");
  const rows = [
    { ...first, pay: salary },
    { ...march, pay: raise },
  ];
  expect((await save(0, { ...initial, terms: rows })).status).toBe(200);
  const [stored] = (await limited.read()).contracts;
  const replaced = [
    stored!.terms[0],
    terms("2027-02-01"),
    { ...march, minutesPerWeek: 900 },
    terms("2027-04-01", { minutesPerWeek: 900 }),
  ];
  expect((await save(1, { ...stored, terms: replaced })).status).toBe(200);
  expect(await read()).toMatchObject({
    contracts: [
      {
        terms: [
          { startsOn: "2026-01-01", pay: salary },
          { startsOn: "2027-02-01", pay: salary },
          { startsOn: "2027-03-01", minutesPerWeek: 900, pay: raise },
          { startsOn: "2027-04-01", pay: raise },
        ],
      },
    ],
  });
});

it("copies the new pay to terms on the day the first terms moved away from", async () => {
  const { limited, read, save } = await payAccess();
  const first = { ...terms("2026-02-01"), pay: salary };
  expect((await save(0, { ...contract("2026-02-01"), terms: [first] })).status).toBe(200);
  const [stored] = (await limited.read()).contracts;
  const startDate = "2026-01-01";
  const pay = { ...salary, amountCents: 190000 };
  const rows = [{ ...stored!.terms[0], startsOn: startDate, pay }, terms("2026-02-01")];
  expect((await save(1, { ...stored, startDate, terms: rows })).status).toBe(200);
  expect(await read()).toMatchObject({ contracts: [{ terms: [{ pay }, { pay }] }] });
});

it.each([150000, 170000])(
  "removes planned terms without pay access only if pay is unchanged (%i)",
  async (amountCents) => {
    const { limited, read, save, initial, first } = await payAccess();
    const next = { ...first, startsOn: "2027-03-01", pay: { ...salary, amountCents } };
    expect((await save(0, { ...initial, terms: [{ ...first, pay: salary }, next] })).status).toBe(
      200,
    );
    const [stored] = (await limited.read()).contracts;
    const result = await limited.save(1, [{ ...stored, terms: stored!.terms.slice(0, 1) }]);
    if (amountCents === 150000) {
      expect(result.status).toBe(200);
      expect(await read()).toMatchObject({
        revision: 2,
        contracts: [{ terms: [{ pay: salary }] }],
      });
    } else {
      expect(result.status).toBe(409);
      const body = await result.text();
      expect(body).not.toMatch(/150000|170000|amountCents/);
      expect(JSON.parse(body)).toMatchObject({
        error: { code: "contract.pay_change", params: { startsOn: next.startsOn } },
      });
      expect(await read()).toMatchObject({
        revision: 1,
        contracts: [{ terms: [{ pay: salary }, { pay: next.pay }] }],
      });
    }
  },
);

it("does not lose pay when a future contract is sent back as new without pay access", async () => {
  const { limited, save, read } = await payAccess();
  const first = terms("2027-01-01");
  const draft = contract(first.startsOn, null, [first]);
  expect((await save(0, { ...draft, terms: [{ ...first, pay: salary }] })).status).toBe(200);
  expect(await limited.refused(1, [draft])).toEqual({
    status: 409,
    code: "contract.pay_change",
    params: { startsOn: first.startsOn },
  });
  expect(await read()).toMatchObject({ revision: 1, contracts: [{ terms: [{ pay: salary }] }] });
});

it.each([
  ["one new contract", [contract("2027-02-01")]],
  [
    "two new contracts sent latest first",
    [contract("2027-04-01"), contract("2027-02-01", "2027-03-31")],
  ],
])("names the first day whose pay would change: %s", async (_, drafts) => {
  const { limited, save } = await payAccess();
  const rows = [
    { ...terms("2027-01-01"), pay: salary },
    { ...terms("2027-03-01"), pay: { ...salary, amountCents: 170000 } },
  ];
  expect((await save(0, { ...contract("2027-01-01"), terms: rows })).status).toBe(200);
  expect(await limited.refused(1, drafts)).toEqual({
    status: 409,
    code: "contract.pay_change",
    params: { startsOn: "2027-02-01" },
  });
});

it.each(["end", "start", "cancel", "replace terms"])(
  "allows a manager to %s without changing pay on any retained day",
  async (action) => {
    const { limited, save, read } = await payAccess();
    const first = terms("2027-01-01");
    const later = terms("2027-03-01");
    const raise = { ...salary, amountCents: 170000 };
    const draft = {
      ...contract(first.startsOn),
      terms: [
        { ...first, pay: salary },
        { ...later, pay: raise },
      ],
    };
    expect((await save(0, draft)).status).toBe(200);
    const [stored] = (await limited.read()).contracts;
    const [jan, march] = stored!.terms;
    const changes =
      action === "cancel"
        ? []
        : action === "end"
          ? [{ ...stored, endDate: "2027-01-31", terms: [jan] }]
          : action === "start"
            ? [{ ...stored, startDate: later.startsOn, terms: [march] }]
            : [{ ...stored, terms: [jan, later] }];
    expect((await limited.save(1, changes)).status).toBe(200);
    const remaining = action === "end" ? [salary] : action === "start" ? [raise] : [salary, raise];
    expect(await read()).toMatchObject({
      revision: 2,
      contracts: action === "cancel" ? [] : [{ terms: remaining.map((pay) => ({ pay })) }],
    });
  },
);

describe("limits", () => {
  it("saves them for somebody without a contract, and keeps them when a save leaves them out", async () => {
    const { ana, request, read, save } = await manager();
    const evenings = limit({ weekdays: [5, 1], startsAt: "19:00", endsAt: "02:00" });
    const past = limit({ kind: "prefers", fromDate: "2026-01-01", untilDate: "2026-06-30" });
    const body = { revision: 0, contracts: [], limits: [evenings, past] };
    const saved = await request("PUT", "/" + ana, body);
    expect([saved.status, await saved.json()]).toEqual([200, { revision: 1 }]);
    const { contracts, limits } = await read();
    expect(contracts).toEqual([]);
    const own = { id: expect.any(String), personId: ana };
    expect(limits).toHaveLength(2);
    expect(limits).toEqual(
      expect.arrayContaining([
        { ...evenings, ...own, weekdays: [1, 5] },
        { ...past, ...own },
      ]),
    );
    const [typedBy] = await suite.db
      .select({ name: persons.displayName })
      .from(personLimits)
      .innerJoin(persons, eq(personLimits.createdByPersonId, persons.id));
    expect(typedBy).toEqual({ name: "manager" });

    expect((await save(1, [contract("2026-01-01")])).status).toBe(200);
    expect((await read()).limits).toEqual(limits);
    const list = (await (await request("GET", "")).json()) as {
      people: { personId: string; limits: PersonLimit[] }[];
    };
    expect(list.people.map(({ personId, limits: listed }) => [personId, listed])).toEqual([
      [ana, limits],
      [expect.any(String), []],
    ]);
  });

  it("changes, adds and removes them as one set", async () => {
    const { ana, request, read } = await manager();
    const put = (revision: number, limits: unknown) =>
      request("PUT", "/" + ana, { revision, contracts: [], limits });
    await put(0, [limit(), limit({ weekdays: [3] })]);
    const [kept] = (await read()).limits;
    expect(
      (await put(1, [{ ...kept, kind: "prefers_not" }, limit({ weekdays: [6] })])).status,
    ).toBe(200);
    const after = (await read()).limits;
    expect(after).toHaveLength(2);
    expect(after).toContainEqual({ ...kept, kind: "prefers_not" });
    expect(after).toContainEqual({
      ...limit({ weekdays: [6] }),
      id: expect.any(String),
      personId: ana,
    });
    expect((await put(2, [])).status).toBe(200);
    expect((await read()).limits).toEqual([]);
  });

  it("names whoever changed one, and keeps who typed those sent back with the same values", async () => {
    await seedFixtureVenue(suite.db);
    const [ana, bob, carol] = [await worker("Ana"), await worker("Bob"), await worker("Carol")];
    const save = (by: string, revision: number, limits: unknown[]) =>
      withTransaction(suite.db, (tx) =>
        savePersonContracts(tx, by, carol, { revision, contracts: [], limits }),
      );
    await save(ana, 0, [limit({ weekdays: [1, 5] }), limit({ kind: "prefers" })]);
    const { limits } = await withTransaction(suite.db, (tx) => readPersonContracts(tx, carol));
    const same = limits.find(({ kind }) => kind === "cannot")!;
    const changed = limits.find(({ kind }) => kind === "prefers")!;

    vi.setSystemTime(new Date(`${TODAY}T14:01:00Z`));
    await save(bob, 1, [
      reversed({ ...same, weekdays: [5, 1] }),
      { ...changed, untilDate: "2027-01-31" },
    ]);
    const rows = await suite.db
      .select({ id: personLimits.id, by: persons.displayName, at: personLimits.createdAt })
      .from(personLimits)
      .innerJoin(persons, eq(personLimits.createdByPersonId, persons.id));
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        { id: same.id, ...byAna },
        { id: changed.id, ...byBob },
      ]),
    );
  });

  it.each<[string, unknown]>([
    ["limits", null],
    ["limits", [null]],
    ["id", [limit({ id: undefined })]],
    ["id", [limit({ id: "nobody's" })]],
    ["untilDate", [limit({ untilDate: undefined })]],
    ["endsAt", [limit(), limit({ startsAt: "22:00", endsAt: "12:00" })]],
  ])("refuses a set wrong at %s and saves nothing of it", async (field, limits) => {
    const { ana, request, read, refusal } = await manager();
    const before = await read();
    const body = { revision: 0, contracts: [contract("2026-01-01")], limits };
    expect(await refusal(await request("PUT", "/" + ana, body))).toEqual({
      status: 400,
      code: "person_limit.invalid",
      params: { field },
    });
    expect(await read()).toEqual(before);
  });

  it("refuses the id of another person's limit and leaves it alone", async () => {
    const { ana, request, read, refusal } = await manager();
    const ben = await worker("Ben");
    await request("PUT", "/" + ben, { revision: 0, contracts: [], limits: [limit()] });
    const theirs = await read(ben);
    const body = { revision: 0, contracts: [], limits: [{ ...theirs.limits[0], kind: "prefers" }] };
    expect(await refusal(await request("PUT", "/" + ana, body))).toEqual({
      status: 400,
      code: "person_limit.invalid",
      params: { field: "id" },
    });
    expect(await read(ben)).toEqual(theirs);
    expect((await read()).limits).toEqual([]);
  });

  it("adds one, and then refuses a contract save from before it with both limits still there", async () => {
    const { ana, request, read, refusal } = await manager();
    await request("PUT", "/" + ana, { revision: 0, contracts: [], limits: [limit()] });
    const open = await read();
    const evening = limit({ startsAt: "19:00", endsAt: "00:00", fromDate: "2027-01-04" });
    const added = await request("POST", `/${ana}/limits`, evening);
    const answer = (await added.json()) as { limit: PersonLimit };
    expect([added.status, answer]).toEqual([
      200,
      { revision: 2, limit: { ...evening, id: expect.any(String), personId: ana } },
    ]);

    const stale = { revision: 1, contracts: [], limits: open.limits };
    const refused = await refusal(await request("PUT", "/" + ana, stale));
    expect(refused).toEqual({ status: 409, code: "contract.changed", params: {} });
    const after = await read();
    expect(after.revision).toBe(2);
    expect(after.limits).toHaveLength(2);
    expect(after.limits).toEqual(expect.arrayContaining([...open.limits, answer.limit]));
  });

  it("refuses to add a wrong one, or one for nobody", async () => {
    const { ana, request, read, save, refusal } = await manager();
    await save(0, []);
    const add = async (body: unknown, personId = ana) =>
      refusal(await request("POST", `/${personId}/limits`, body));
    expect(await add(limit({ weekdays: [] }))).toEqual({
      status: 400,
      code: "person_limit.invalid",
      params: { field: "weekdays" },
    });
    expect(await add(limit(), newId())).toMatchObject({
      status: 404,
      code: "person.not_found",
    });
    expect(await read()).toMatchObject({ revision: 1, limits: [] });
  });

  it("checks new times against the changeover in force, and keeps an unchanged limit it cuts", async () => {
    const { ana, request, read, refusal } = await manager();
    const put = (revision: number, limits: unknown) =>
      request("PUT", "/" + ana, { revision, contracts: [], limits });
    const night = limit({ weekdays: [1, 5], startsAt: "22:00", endsAt: "05:00" });
    await seedBusinessDay(suite.db, { dayCutover: "06:00" });
    expect((await put(0, [night])).status).toBe(200);
    await seedBusinessDay(suite.db, { dayCutover: "04:00" });
    const { limits } = await read();
    expect((await put(1, limits)).status).toBe(200);
    expect((await put(2, [{ ...limits[0], weekdays: [5, 1] }])).status).toBe(200);
    expect((await read()).limits).toEqual(limits);
    for (const wrong of [night, { ...limits[0], weekdays: [3] }])
      expect(await refusal(await put(3, [wrong]))).toMatchObject({
        code: "person_limit.invalid",
        params: { field: "endsAt" },
      });
    expect(await refusal(await request("POST", `/${ana}/limits`, night))).toEqual({
      status: 400,
      code: "person_limit.invalid",
      params: { field: "endsAt" },
    });
    expect(await read()).toMatchObject({ revision: 3, limits });
  });

  it("keeps the old limits and contracts when the database refuses the contracts sent with new ones", async () => {
    const { ana, request, read } = await manager();
    const put = (revision: number, contracts: unknown, limits: unknown) =>
      request("PUT", "/" + ana, { revision, contracts, limits });
    const old = [limit(), limit({ weekdays: [3] })];
    expect((await put(0, [contract("2026-01-01", "2026-06-30")], old)).status).toBe(200);
    const before = await read();
    const [changed] = before.limits;
    suite.db.run(sql`create trigger refuse_terms before insert on employment_terms
      when exists (select 1 from person_limits where kind = 'prefers')
      begin select raise(abort, 'refused after the limits'); end`);
    try {
      const contracts = [...before.contracts, contract("2027-01-01")];
      const limits = [{ ...changed, kind: "prefers" }, limit({ weekdays: [6] })];
      expect((await put(1, contracts, limits)).status).toBe(500);
    } finally {
      suite.db.run(sql`drop trigger refuse_terms`);
    }
    expect(await read()).toEqual(before);
  });

  it("checks new times against today's changeover, not an earlier or a coming one", async () => {
    const { ana, request, read } = await manager();
    await seedBusinessDay(suite.db, { dayCutover: "04:00" });
    await suite.db.insert(dayCutoverChanges).values([
      { effectiveBusinessDay: "2020-01-01", dayCutover: "06:00:00" },
      { effectiveBusinessDay: "2999-01-01", dayCutover: "04:00:00" },
    ]);
    const night = limit({ startsAt: "22:00", endsAt: "05:00" });
    expect((await request("POST", `/${ana}/limits`, night)).status).toBe(200);
    expect((await read()).limits).toMatchObject([{ startsAt: "22:00", endsAt: "05:00" }]);
  });
});

describe("limits beside pay", () => {
  const raise = { ...salary, amountCents: 170000 };

  /** Ana is paid, has a raise planned that only a pay holder sees, and has one limit. */
  async function paidWithLimit() {
    const { limited, read, save, initial, first } = await payAccess();
    const paid = [
      { ...first, pay: salary },
      { ...terms("2027-03-01", { minutesPerWeek: 2400 }), pay: raise },
    ];
    expect((await save(0, { ...initial, terms: paid }, [limit()])).status).toBe(200);
    const readPaid = async () => (await read()) as Window;
    const before = await readPaid();
    expect(before).toMatchObject({
      revision: 1,
      contracts: [{ terms: [{ pay: salary }, { pay: raise }] }],
      limits: [limit({ id: before.limits[0]!.id })],
    });
    const put = (revision: number, contracts: unknown, limits: unknown) =>
      limited.request("PUT", "/" + limited.ana, { revision, contracts, limits });
    return { limited, save, readPaid, before, put };
  }

  it("neither shows nor loses pay when somebody without pay access adds or saves limits", async () => {
    const { limited, readPaid, before, put } = await paidWithLimit();
    const answer = async (response: Response) => {
      const text = await response.text();
      expect([response.status, text]).toEqual([
        200,
        expect.not.stringMatching(/"pay|150000|170000|socialSecurityBasisPoints/i),
      ]);
      return JSON.parse(text) as Window;
    };
    const url = "/" + limited.ana;
    await answer(await limited.request("POST", url + "/limits", limit({ weekdays: [6] })));
    const seen = await answer(await limited.request("GET", url));
    expect(seen.limits).toHaveLength(2);
    await answer(await put(2, seen.contracts, [limit({ kind: "prefers", weekdays: [4] })]));
    await answer(await limited.request("GET", ""));

    const after = await readPaid();
    expect(after).toMatchObject({ revision: 3, limits: [{ kind: "prefers", weekdays: [4] }] });
    expect(after.contracts).toEqual(before.contracts);
  });

  it("keeps the limits when a pay holder saves pay without sending them", async () => {
    const { save, readPaid, before } = await paidWithLimit();
    const [draft] = before.contracts;
    const [now, later] = draft!.terms;
    const terms = [{ ...now, pay: { ...salary, amountCents: 160000 } }, later];
    expect((await save(1, { ...draft, terms })).status).toBe(200);
    const after = await readPaid();
    expect(after).toMatchObject({
      revision: 2,
      contracts: [{ terms: [{ pay: { amountCents: 160000 } }, { pay: raise }] }],
    });
    expect(after.limits).toEqual(before.limits);
  });

  it("changes no limit when the pay sent with it is refused, and no pay when the limit is", async () => {
    const { limited, save, readPaid, before, put } = await paidWithLimit();
    const [seen] = (await limited.read()).contracts;
    const [paid] = before.contracts;
    const changed = [{ ...before.limits[0], kind: "prefers" }, limit({ weekdays: [6] })];
    const withPay = (pay: unknown) => ({
      ...paid,
      terms: [{ ...paid!.terms[0], pay }, paid!.terms[1]],
    });
    const wrong = [limit({ weekdays: [] })];
    const refusals = [
      await put(1, [{ ...seen, terms: [{ ...seen!.terms[0], pay: null }] }], changed),
      await put(1, [{ ...seen, terms: seen!.terms.slice(0, 1) }], changed),
      await save(1, withPay({ ...salary, amountCents: 0 }), changed),
      await save(1, withPay(raise), wrong),
    ];
    expect(await Promise.all(refusals.map(limited.refusal))).toMatchObject([
      { status: 403, code: "authorization.not_permitted" },
      { status: 409, code: "contract.pay_change", params: { startsOn: "2027-03-01" } },
      { status: 400, code: "contract.invalid", params: { field: "pay" } },
      { status: 400, code: "person_limit.invalid", params: { field: "weekdays" } },
    ]);
    expect(await readPaid()).toEqual(before);
  });
});

it("keeps zero apart from blank in Before Waitron and records only changed figures", async () => {
  const { read, save, refused } = await manager();
  vi.setSystemTime(new Date("2026-12-30T14:02:00Z"));
  const beforeWaitron = {
    countFrom: "2026-11-15",
    workedMinutes: 0,
    holidayDays: null,
    owedMinutes: 95,
    owedBy: "2027-02-28",
  };
  expect((await save(0, [{ ...contract("2026-01-01"), beforeWaitron }])).status).toBe(200);
  const first = await read();
  expect(first.contracts[0]).toMatchObject({ beforeWaitron });
  expect((await save(first.revision, first.contracts)).status).toBe(200);
  const changed = [{ ...first.contracts[0], beforeWaitron: { ...beforeWaitron, holidayDays: 0 } }];
  expect(await refused(first.revision, changed)).toMatchObject({ code: "contract.changed" });
  vi.setSystemTime(new Date("2026-12-30T14:01:00Z"));
  expect((await save((await read()).revision, changed)).status).toBe(200);
  expect((await read()).contracts[0]).toMatchObject(changed[0]!);
  expect(await suite.db.all(sql`select holiday_days from before_waitron order by rowid`)).toEqual([
    { holiday_days: null },
    { holiday_days: 0 },
  ]);
});

it.each([
  ["countFrom", "2025-12-31"],
  ["countFrom", "2026-12-31"],
  ["workedMinutes", 8785 * 60],
  ["workedMinutes", 61],
  ["holidayDays", 366],
  ["owedMinutes", -1],
  ["owedBy", null],
  ["owedBy", "2027-02-29"],
] as const)("refuses Before Waitron %s of %s at its field", async (field, value) => {
  const { save } = await manager();
  const beforeWaitron = {
    countFrom: "2026-11-01",
    workedMinutes: null,
    holidayDays: null,
    owedMinutes: 45,
    owedBy: "2027-02-28",
    [field]: value,
  };
  const answer = await save(0, [{ ...contract("2026-01-01"), beforeWaitron }]);
  expect(answer.status).toBe(400);
  expect(await answer.json()).toMatchObject({
    error: { code: "contract.invalid", params: { field } },
  });
});

it("accepts just time off when counting starts on 1 January", async () => {
  const { save, read } = await manager();
  const beforeWaitron = { countFrom: "2026-01-01", owedMinutes: 45, owedBy: "2026-04-30" };
  expect((await save(0, [{ ...contract("2025-08-01"), beforeWaitron }])).status).toBe(200);
  expect((await read()).contracts[0]).toMatchObject({
    beforeWaitron: { ...beforeWaitron, workedMinutes: null, holidayDays: null },
  });
});

it("shares earlier hours across a renewal but starts afresh after a day away", async () => {
  const { save, read, refused } = await manager();
  const beforeWaitron = {
    countFrom: "2026-01-01",
    workedMinutes: null,
    holidayDays: null,
    owedMinutes: 45,
    owedBy: "2026-04-30",
  };
  const january = contract("2026-01-01", "2026-06-30");
  const july = { ...contract("2026-07-01", "2026-10-31"), beforeWaitron };
  const november = contract("2026-11-02");
  expect((await save(0, [july, january, november])).status).toBe(200);
  const { revision, contracts } = await read();
  expect(contracts.map((row) => row.beforeWaitron)).toEqual([
    beforeWaitron,
    beforeWaitron,
    undefined,
  ]);
  expect(
    await refused(revision, [contracts[0], contracts[1], { ...contracts[2], beforeWaitron }]),
  ).toMatchObject({ params: { field: "countFrom" } });
  const corrected = { ...beforeWaitron, owedMinutes: 90 };
  expect(
    (await save(revision, [{ ...contracts[0], beforeWaitron: corrected }, ...contracts.slice(1)]))
      .status,
  ).toBe(200);
  expect((await read()).contracts.map((row) => row.beforeWaitron)).toEqual([
    corrected,
    corrected,
    undefined,
  ]);
});

it("does not give a new contract the holidays earned before a gap", async () => {
  const { save } = await manager();
  const { id } = await floorProfile();
  await suite.db.update(ruleProfileVersions).set({
    figures: { ...NEUTRAL_WORK_RULES.profileStart, holidayDays: 30 },
  });
  const first = contract("2026-01-01", "2026-10-31", [terms("2026-01-01", { profileId: id })]);
  const last = contract("2026-11-02", null, [terms("2026-11-02", { profileId: id })]);
  const beforeWaitron = {
    countFrom: "2026-12-01",
    holidayDays: 6,
    owedMinutes: null,
    owedBy: null,
  };
  const response = await save(0, [first, { ...last, beforeWaitron }]);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { params: { field: "holidayDays" } } });
  expect(
    (await save(0, [first, { ...last, beforeWaitron: { ...beforeWaitron, holidayDays: 5 } }]))
      .status,
  ).toBe(200);
});

it("uses the first clock-in year for holiday days when the date is blank", async () => {
  const { ana, save, refused } = await manager();
  await seedTaxpayer(suite.db);
  const nodeId = await seedNode(suite.db);
  await insertTimeEntry(suite.db, { nodeId, personId: ana, eventAt: "2025-12-10T09:00:00Z" });
  const { id } = await floorProfile();
  await suite.db.update(ruleProfileVersions).set({
    figures: { ...NEUTRAL_WORK_RULES.profileStart, holidayDays: 30 },
  });
  const hire = contract("2025-11-02", null, [terms("2025-11-02", { profileId: id })]);
  const earlier = (countFrom: string | null, holidayDays: number) => [
    { ...hire, beforeWaitron: { countFrom, holidayDays, owedMinutes: null, owedBy: null } },
  ];
  expect(await refused(0, earlier("2025-12-09", 5))).toMatchObject({
    params: { field: "countFrom" },
  });
  const excess = await save(0, earlier(null, 6));
  expect(excess.status).toBe(400);
  expect(await excess.json()).toMatchObject({ error: { params: { field: "holidayDays" } } });
  expect((await save(0, earlier("2025-12-10", 5))).status).toBe(200);
});

it("refuses a future start that would leave earlier hours on a cancellable contract", async () => {
  const { start, save, read } = await manager();
  const beforeWaitron = {
    countFrom: null,
    workedMinutes: null,
    holidayDays: null,
    owedMinutes: 45,
    owedBy: "2027-02-28",
  };
  const [saved] = await start([{ ...contract("2026-01-01"), beforeWaitron }]);
  const startDate = "2026-12-31";
  const moved = { ...saved, startDate, terms: [{ ...saved!.terms[0], startsOn: startDate }] };
  const response = await save(1, [moved]);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    error: { code: "contract.invalid", params: { field: "startDate" } },
  });
  expect((await read()).contracts).toEqual([saved]);
});

it("refuses earlier hours first submitted with a future start", async () => {
  const { save } = await manager();
  const beforeWaitron = { countFrom: null, owedMinutes: 45, owedBy: "2027-02-28" };
  const response = await save(0, [{ ...contract("2026-12-31"), beforeWaitron }]);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    error: { code: "contract.invalid", params: { field: "startDate" } },
  });
});

it("gives the editor the venue and personal clock dates separately", async () => {
  const { ana, read } = await manager();
  await seedTaxpayer(suite.db);
  const nodeId = await seedNode(suite.db);
  await insertTimeEntry(suite.db, {
    nodeId,
    personId: await worker("Pat"),
    eventAt: "2026-03-01T10:00:00Z",
  });
  await insertTimeEntry(suite.db, { nodeId, personId: ana, eventAt: "2026-04-15T10:00:00Z" });
  expect(await read()).toMatchObject({
    firstClockIns: { venue: "2026-03-01", person: "2026-04-15" },
  });
});

it("warns about a holiday correction through an hours edit until the days are cleared", async () => {
  const { start, read, save } = await manager();
  const beforeWaitron = {
    countFrom: "2026-11-01",
    workedMinutes: null,
    holidayDays: 0,
    owedMinutes: null,
    owedBy: null,
  };
  const [hire] = await start([{ ...contract("2026-01-01"), beforeWaitron }]);
  await suite.db.insert(balanceCorrections).values({
    employmentId: hire!.id,
    side: "holidays",
    holidayYear: 2026,
    fromAmount: 0,
    toAmount: 2,
    reason: "Agreed",
    createdAt: "2026-12-30T14:01:00.000Z",
  });
  vi.setSystemTime(new Date("2026-12-30T14:02:00Z"));
  const changed = { ...beforeWaitron, workedMinutes: 60 };
  expect((await save(1, [{ ...hire, beforeWaitron: changed }])).status).toBe(200);
  expect(await read()).toMatchObject({ correctedHolidayYears: { [hire!.id]: [2026] } });
  await suite.db.update(balanceCorrections).set({ createdAt: "2026-12-30T14:03:00.000Z" });
  expect(
    (await save(2, [{ ...hire, beforeWaitron: { ...changed, holidayDays: null } }])).status,
  ).toBe(200);
  expect(await read()).toMatchObject({ correctedHolidayYears: { [hire!.id]: [] } });
});
it("lets a renewal move into the future when the earlier contract owns the balance", async () => {
  const { start, save, read } = await manager();
  const [first, second] = await start([
    {
      ...contract("2026-01-01", "2026-11-30"),
      beforeWaitron: { countFrom: null, owedMinutes: 45, owedBy: "2027-02-28" },
    },
    contract("2026-12-01"),
  ]);
  const startDate = "2026-12-31";
  const moved = { ...second, startDate, terms: [{ ...second!.terms[0], startsOn: startDate }] };
  expect((await save(1, [first, moved])).status).toBe(200);
  expect((await read()).contracts.map((row) => row.beforeWaitron)).toEqual([
    first!.beforeWaitron,
    undefined,
  ]);
});
it("keeps a saved December date when the first clock-in came in January and the figures change", async () => {
  const { ana, start, save, read } = await manager();
  const [first] = await start([
    {
      ...contract("2025-01-01", "2026-01-31"),
      beforeWaitron: {
        countFrom: "2025-12-30",
        workedMinutes: 60,
        owedMinutes: null,
        owedBy: null,
      },
    },
  ]);
  await seedTaxpayer(suite.db);
  const nodeId = await seedNode(suite.db);
  await insertTimeEntry(suite.db, { nodeId, personId: ana, eventAt: "2026-01-04T09:00:00Z" });
  expect(
    (await save(1, [{ ...first, beforeWaitron: { ...first!.beforeWaitron, workedMinutes: 120 } }]))
      .status,
  ).toBe(200);
  const [current] = (await read()).contracts;
  const renewal = {
    ...contract("2026-02-01"),
    beforeWaitron: { ...current!.beforeWaitron, workedMinutes: 180 },
  };
  expect((await save(2, [current, renewal])).status).toBe(200);
});
it("takes the latest edit when adding a renewal after editing the original", async () => {
  const { save, read } = await manager();
  const earlier = (workedMinutes: number) => ({
    countFrom: "2026-02-01",
    workedMinutes,
    owedBy: null,
    owedMinutes: null,
  });
  expect(
    (
      await save(0, [
        { ...contract("2026-01-01", "2026-08-31"), beforeWaitron: earlier(6000) },
        { ...contract("2026-09-01"), beforeWaitron: earlier(7200) },
      ])
    ).status,
  ).toBe(200);
  expect((await read()).contracts.map((row) => row.beforeWaitron?.workedMinutes)).toEqual([
    7200, 7200,
  ]);
});
