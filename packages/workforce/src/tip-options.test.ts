import { CORE_MIGRATIONS, departments, withTransaction } from "@waitron/db";
import { seedNode, seedTaxpayer } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { expect, it, onTestFinished, vi } from "vitest";
import { insertTimeEntry, seedFixtureVenue } from "../test/fixtures.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import {
  activeTipPersonIds,
  tipOptions,
  saveTipChoice,
  readTipHistory,
  joinTipLists,
  leaveTipLists,
} from "./tip-options.js";
import { tipMembers, tipRules } from "./schema/tip-sharing.js";
import { tipChoiceOn } from "./tip-periods.js";

const venue = useVenueDb({ migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS] });

it("offers active people and departments by name once anyone has clocked in, even a leaver", async () => {
  const { db } = venue;
  await seedTaxpayer(db);
  await seedFixtureVenue(db);
  const nodeId = await seedNode(db);
  const [sam, alex, former] = await seedPersons(db, [
    { displayName: "Sam" },
    { displayName: "Alex" },
    { displayName: "Former", status: "suspended" },
    { displayName: "Invited", status: "pending" },
  ]);
  const [restaurant, deli] = await db
    .insert(departments)
    .values([
      { name: "Restaurant", tradingName: "Main" },
      { name: "Deli", tradingName: "Main" },
      { name: "Bar", tradingName: "Main", active: false },
    ])
    .returning();
  expect(await withTransaction(db, tipOptions)).toBeNull();
  await insertTimeEntry(db, { nodeId, personId: former!.id, entryKind: "in" });
  expect(await withTransaction(db, tipOptions)).toEqual({
    people: [
      { id: alex!.id, displayName: "Alex" },
      { id: sam!.id, displayName: "Sam" },
    ],
    departments: [
      { id: deli!.id, name: "Deli" },
      { id: restaurant!.id, name: "Restaurant" },
    ],
  });
});

it("refuses a department before the first clock-in and after it is switched off", async () => {
  const { db } = venue;
  await seedTaxpayer(db);
  await seedFixtureVenue(db);
  const nodeId = await seedNode(db);
  const [sam] = await seedPersons(db, [{ displayName: "Sam" }]);
  const [deli] = await db
    .insert(departments)
    .values({ name: "Deli", tradingName: "Main" })
    .returning();
  const options = () => withTransaction(db, (tx) => activeTipPersonIds(tx, deli!.id));
  const invalid = expect.objectContaining({
    code: "management.request_invalid",
    params: { field: "departmentId" },
  });
  await expect(options()).rejects.toThrow(invalid);
  await insertTimeEntry(db, { nodeId, personId: sam!.id, entryKind: "in" });
  expect(await options()).toEqual([sam!.id]);
  await db.update(departments).set({ active: false });
  await db.insert(departments).values({ name: "Bar", tradingName: "Main" });
  await expect(options()).rejects.toThrow(invalid);
});

it("keeps earlier shares and other departments when someone leaves and a join is backdated", async () => {
  const { db } = venue;
  await seedTaxpayer(db);
  await seedFixtureVenue(db);
  const nodeId = await seedNode(db);
  const [sam, alex, taylor] = await seedPersons(db, [
    { displayName: "Sam" },
    { displayName: "Alex" },
    { displayName: "Taylor" },
  ]);
  await insertTimeEntry(db, { nodeId, personId: sam!.id, entryKind: "in" });
  const [deli, bar] = await db
    .insert(departments)
    .values([
      { name: "Deli", tradingName: "Main" },
      { name: "Bar", tradingName: "Main" },
    ])
    .returning();
  const first = "2026-12-01",
    fifth = "2026-12-05",
    tenth = "2026-12-10";
  const initial = { method: "hours", from: first, personIds: [sam!.id, alex!.id].sort() } as const;
  const read = (id: string) => withTransaction(db, (tx) => readTipHistory(tx, id));
  await withTransaction(db, (tx) => saveTipChoice(tx, deli!.id, first, initial));
  expect(tipChoiceOn(await read(bar!.id), first)).toBeNull();
  await withTransaction(db, (tx) =>
    saveTipChoice(tx, bar!.id, first, { ...initial, method: "own" }),
  );
  await withTransaction(db, (tx) => leaveTipLists(tx, sam!.id, new Date("2026-12-10T12:00:00Z")));
  await withTransaction(db, (tx) =>
    saveTipChoice(tx, deli!.id, tenth, {
      method: "own",
      from: tenth,
      personIds: [alex!.id],
    }),
  );
  const changed = {
    method: "equal",
    from: fifth,
    personIds: [alex!.id, taylor!.id].sort(),
  } as const;
  await withTransaction(db, (tx) => saveTipChoice(tx, deli!.id, tenth, changed));
  const history = await read(deli!.id);
  expect(tipChoiceOn(history, first)).toEqual(initial);
  expect(tipChoiceOn(history, fifth)).toEqual({
    ...changed,
    personIds: [...changed.personIds, sam!.id].sort(),
  });
  expect(tipChoiceOn(history, tenth)).toEqual({ ...changed, from: tenth });
  expect(tipChoiceOn(await read(bar!.id), tenth)).toEqual({
    method: "own",
    from: tenth,
    personIds: [alex!.id],
  });
});

it("moves the first rule and its whole list together until a later join", async () => {
  const { db } = venue;
  await seedTaxpayer(db);
  await seedFixtureVenue(db);
  const nodeId = await seedNode(db);
  const [sam, alex, jo] = await seedPersons(db, [
    { displayName: "Sam" },
    { displayName: "Alex" },
    { displayName: "Jo" },
  ]);
  await insertTimeEntry(db, { nodeId, personId: sam!.id, entryKind: "in" });
  const [deli] = await db
    .insert(departments)
    .values({ name: "Deli", tradingName: "Main" })
    .returning();
  const today = "2026-12-26";
  const first = "2026-12-01";
  const people = [sam!.id, alex!.id].sort();
  const save = (from: string, personIds = people) =>
    withTransaction(db, (tx) =>
      saveTipChoice(tx, deli!.id, today, { method: "hours", from, personIds }),
    );
  const fifth = async () =>
    tipChoiceOn(await withTransaction(db, (tx) => readTipHistory(tx, deli!.id)), "2026-12-05");
  await save(today);
  await save(first, [...people].reverse());
  expect(await fifth()).toEqual({ method: "hours", from: first, personIds: people });
  await save("2026-12-10");
  expect(await fifth()).toBeNull();
  const all = [...people, jo!.id];
  await save(today, all);
  await expect(save(first, all)).rejects.toMatchObject({
    code: "management.request_invalid",
    params: { field: "from" },
  });
});

it("adds a person to every chosen list from today, or to none if one cannot take them", async () => {
  onTestFinished(() => void vi.useRealTimers());
  vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));
  const { db } = venue;
  await seedTaxpayer(db);
  await seedFixtureVenue(db);
  const nodeId = await seedNode(db);
  const [sam, alex] = await seedPersons(db, [{ displayName: "Sam" }, { displayName: "Alex" }]);
  const [bar, deli, later, shut] = (
    await db
      .insert(departments)
      .values(
        [true, true, true, false].map((active, i) => ({ name: `D${i}`, tradingName: "", active })),
      )
      .returning()
  ).map(({ id }) => id) as [string, string, string, string];
  const from = "2026-12-10";
  await db.insert(tipRules).values([
    { departmentId: bar, from, method: "equal" },
    { departmentId: deli, from, method: "equal" },
    { departmentId: later, from: "2026-12-11", method: "equal" },
    { departmentId: shut, from, method: "equal" },
  ]);
  const join = (...ids: string[]) => withTransaction(db, (tx) => joinTipLists(tx, sam!.id, ids));
  const refused = { code: "management.request_invalid", params: { field: "tipDepartmentIds" } };
  await expect(join(bar), "nobody has clocked in").rejects.toMatchObject(refused);
  await insertTimeEntry(db, { nodeId, personId: alex!.id, entryKind: "in" });
  await expect(join(bar, later), "starts tomorrow").rejects.toMatchObject(refused);
  await expect(join(bar, shut), "switched off").rejects.toMatchObject(refused);
  expect(await db.select().from(tipMembers)).toEqual([]);
  await join(bar, deli, bar);
  const joined = await db.select().from(tipMembers);
  expect(joined).toHaveLength(2);
  for (const departmentId of [bar, deli])
    expect(joined).toContainEqual({ departmentId, personId: sam!.id, from, until: null });
});
