import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { CORE_MIGRATIONS, newId, withTransaction } from "@waitron/db";
import { seedNode, seedTaxpayer } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { persons } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { jobOrigin } from "@waitron/shared";
import { routed } from "../test/contracts.js";
import { seedFixtureVenue } from "../test/fixtures.js";
import { type ContractDraft, readPersonContracts, savePersonContracts } from "./contracts.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { closePayPeriod } from "./pay-period-close.js";
import { employments } from "./schema/employments.js";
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

const invalid = (field: string) => ({ status: 400, code: "contract.invalid", params: { field } });

it.each([2250, 2265, 0, 10_080])("saves and reads %i minutes a week", async (minutesPerWeek) => {
  const { ana, read, save } = await manager();
  const profile = await floorProfile();
  expect(await read()).toEqual({
    today: TODAY,
    person: { personId: ana, name: "Ana", status: "active" },
    revision: 0,
    contracts: [],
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
  const { refused } = await manager();
  const answer = { status: 400, code: "work_rules.invalid" };
  expect(await refused(0, badTerms({ differences: undefined }))).toEqual({
    ...answer,
    params: { field: "differences" },
  });
  expect(await refused(0, badTerms({ differences: { minRestMinutes: -1 } }))).toEqual({
    ...answer,
    params: { field: "minRestMinutes" },
  });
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

it("keeps the differing rules the window does not show yet", async () => {
  const { start, save, read } = await manager();
  const [saved] = await start([contract("2026-01-01")]);
  const first = saved!.terms[0]!;
  await suite.db
    .update(employmentTerms)
    .set({ differences: { holidayDays: 35, minRestMinutes: 600 } })
    .where(eq(employmentTerms.id, first.id!));
  const rows = [
    { ...first, differences: { maxDayMinutes: 480, holidayDays: 99 } },
    terms("2027-01-01", { differences: { maxWeekMinutes: null } }),
  ];
  expect((await save(1, [{ ...saved, terms: rows }])).status).toBe(200);
  expect((await read()).contracts[0]!.terms.map((row) => row.differences)).toEqual([
    { holidayDays: 35, maxDayMinutes: 480 },
    { holidayDays: 35, maxWeekMinutes: null },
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
    people: [
      { personId: ana, name: "Ana", status: "active", contracts },
      { personId: zoe, name: "Zoe", status: "pending", contracts: [] },
      { personId: expect.any(String), name: "manager", status: "active", contracts: [] },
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
