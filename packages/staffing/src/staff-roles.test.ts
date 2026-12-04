import { seedRosterWeek } from "@waitron/workforce/test/fixtures.js";
import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import {
  deviceProfileAdmissionRoles,
  activityLog,
  kitchenStations,
  personStaffRoles,
  staffRoles,
} from "@waitron/db";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, withTransaction, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { WORKFORCE_MIGRATIONS, shifts, staffingBlocks, staffingDays } from "@waitron/workforce";
import { createLabelComparator } from "@waitron/shared";
import { specialDayDates, specialDays } from "@waitron/venue-service";
import { saveSeasonStaffing, saveSpecialDayStaffing } from "./paint.js";
import { seedVenueWithStaff } from "../test/seed.js";
import {
  createStaffRole,
  createStarterStaffRole,
  deleteStaffRole,
  profilesLeftEmptyBy,
  listStaffRoles,
  listStaffRolesWithHolderNames,
  setStaffRoleHolders,
  setPersonStaffRoles,
  staffRolesNamed,
  updateStaffRole,
} from "./staff-roles.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS],
});

const inTx = <T>(fn: (tx: Transaction) => Promise<T>): Promise<T> => withTransaction(suite.db, fn);

type Venue = Awaited<ReturnType<typeof seedVenueWithStaff>>;

/** One painted block for `staffRoleId` on the venue's department, on `weekday` of its season. */
async function paintBlock(v: Venue, staffRoleId: string, weekday = 1) {
  await inTx(async (tx) => {
    const [day] = await tx
      .insert(staffingDays)
      .values({ departmentId: v.departmentId, seasonId: v.seasonId, weekday })
      .returning({ id: staffingDays.id });
    await tx.insert(staffingBlocks).values({
      dayId: day!.id,
      staffRoleId,
      headcount: 2,
      startsAt: "12:00:00",
      endsAt: "16:00:00",
    });
  });
}

/** A shift for `personId` that fills `staffRoleId` in the venue's department. */
async function assignShift(v: Venue, personId: string, staffRoleId: string) {
  await inTx(async (tx) => {
    const [shift] = await tx
      .insert(shifts)
      .values({
        rosterVersionId: await seedRosterWeek(tx, "2026-10-14"),
        personId,
        startsAt: "2026-10-14T08:00:00Z",
        startsOffsetMinutes: 120,
        endsAt: "2026-10-14T16:00:00Z",
        endsOffsetMinutes: 120,
      })
      .returning({ id: shifts.id });
    await tx
      .update(shifts)
      .set({ departmentId: v.departmentId, staffRoleId })
      .where(eq(shifts.id, shift!.id));
  });
}

describe("staff roles", () => {
  it("names only live profiles whose sole visible job is being deleted", async () => {
    await seedVenueWithStaff(suite.db);
    await inTx(async (tx) => {
      const team = await createStaffRole(tx, { name: "Team", colour: "blue" }, { personId: null });
      const other = await createStaffRole(tx, { name: "Chef", colour: "red" }, { personId: null });
      const [hidden] = await tx
        .insert(staffRoles)
        .values({ name: "Old job", hiddenAt: new Date().toISOString() })
        .returning();
      const profiles = await seedDeviceProfiles(tx, [
        ...["Till", "Handheld", "Kitchen"].map((name) => ({
          name,
          formFactor: "pos" as const,
          admitted: [team.id],
        })),
        { name: "Both jobs", formFactor: "pos", admitted: [team.id, other.id] },
        { name: "Hidden alternative", formFactor: "pos", admitted: [team.id, hidden!.id] },
        { name: "Already empty", formFactor: "pos", admitted: [] },
        {
          name: "Retired",
          formFactor: "pos",
          retiredAt: new Date().toISOString(),
          admitted: [team.id],
        },
      ]);
      expect(await profilesLeftEmptyBy(tx, team.id)).toEqual(
        [profiles[1]!, profiles[4]!, profiles[2]!, profiles[0]!].map(({ id, name }) => ({
          id,
          name,
        })),
      );
      expect(await profilesLeftEmptyBy(tx, other.id)).toEqual([]);
      await expect(profilesLeftEmptyBy(tx, randomUUID())).rejects.toMatchObject({
        code: "staff_role.not_found",
      });
    });
  });

  it("never names a kitchen profile as left empty", async () => {
    await seedVenueWithStaff(suite.db);
    await inTx(async (tx) => {
      const team = await createStaffRole(tx, { name: "Team", colour: "blue" }, { personId: null });
      const [, till] = await seedDeviceProfiles(tx, [
        { name: "Pass", formFactor: "kds", capabilities: [], admitted: [team.id] },
        { name: "Counter", formFactor: "pos", admitted: [team.id] },
      ]);
      expect(await profilesLeftEmptyBy(tx, team.id)).toEqual([{ id: till!.id, name: "Counter" }]);
    });
  });

  it("logs lifecycle and each holder change by id, but no-op saves log nothing", async () => {
    const v = await seedVenueWithStaff(suite.db);
    const actor = { personId: v.ana };
    const role = await inTx((tx) => createStaffRole(tx, { name: "Waiter", colour: "blue" }, actor));
    await inTx((tx) => updateStaffRole(tx, role.id, { name: "Runner", colour: "red" }, actor));
    await inTx((tx) => setStaffRoleHolders(tx, role.id, [v.ana, v.marc], actor));
    const before = await suite.db.select().from(activityLog);
    await inTx((tx) => setStaffRoleHolders(tx, role.id, [v.marc, v.ana], actor));
    await inTx((tx) => updateStaffRole(tx, role.id, { name: "Runner", colour: "red" }, actor));
    expect(await suite.db.select().from(activityLog)).toEqual(before);
    await inTx((tx) => setStaffRoleHolders(tx, role.id, [v.marc], actor));
    await inTx((tx) => deleteStaffRole(tx, role.id, actor));
    const logs = await suite.db.select().from(activityLog);
    expect(
      logs.map(({ kind, subjectKind, subjectId, personId, data }) => ({
        kind,
        subjectKind,
        subjectId,
        personId,
        data,
      })),
    ).toEqual(
      expect.arrayContaining([
        {
          kind: "job_role.created",
          subjectKind: "job_role",
          subjectId: role.id,
          personId: v.ana,
          data: { name: "Waiter" },
        },
        {
          kind: "job_role.renamed",
          subjectKind: "job_role",
          subjectId: role.id,
          personId: v.ana,
          data: { from: "Waiter", to: "Runner" },
        },
        ...[v.ana, v.marc].flatMap((subjectId) =>
          ["job_role.member_added", "job_role.member_removed"].map((kind) => ({
            kind,
            subjectKind: "person",
            subjectId,
            personId: v.ana,
            data: { staffRoleId: role.id, name: "Runner" },
          })),
        ),
        {
          kind: "job_role.deleted",
          subjectKind: "job_role",
          subjectId: role.id,
          personId: v.ana,
          data: { name: "Runner" },
        },
      ]),
    );
    expect(logs.filter((l) => l.kind.startsWith("job_role."))).toHaveLength(7);
  });

  it("hiding a role logs a removal for each of its three holders", async () => {
    const v = await seedVenueWithStaff(suite.db);
    const [third] = await inTx((tx) =>
      seedPersons(tx, { jobRoles: [], displayName: "Alex", role: "staff" }),
    );
    const actor = { personId: v.ana };
    const role = await inTx((tx) => createStaffRole(tx, { name: "Waiter", colour: "blue" }, actor));
    const holders = [v.ana, v.marc, third!.id];
    await inTx((tx) => setStaffRoleHolders(tx, role.id, holders, actor));
    await assignShift(v, v.ana, role.id);
    await inTx((tx) => deleteStaffRole(tx, role.id, actor));
    const logs = await suite.db.select().from(activityLog);
    expect(
      logs
        .filter((l) => l.kind === "job_role.member_removed")
        .map((l) => l.subjectId)
        .sort(),
    ).toEqual(holders.sort());
    expect(logs.find((l) => l.kind === "job_role.hidden")).toMatchObject({
      personId: v.ana,
      subjectId: role.id,
      data: { name: "Waiter" },
    });
    const ordered = await suite.db.execute<{ kind: string }>(
      sql`select kind from activity_log where kind like 'job_role.%' order by rowid`,
    );
    expect(ordered.rows.map((row) => row.kind).slice(-4)).toEqual([
      "job_role.member_removed",
      "job_role.member_removed",
      "job_role.member_removed",
      "job_role.hidden",
    ]);
  });

  it("refuses stale per-person saves and treats reordered sets as no change", async () => {
    const v = await seedVenueWithStaff(suite.db);
    const a = await inTx((tx) =>
      createStaffRole(tx, { name: "Waiter", colour: "blue" }, { personId: null }),
    );
    const b = await inTx((tx) =>
      createStaffRole(tx, { name: "Cook", colour: "red" }, { personId: null }),
    );
    const save = (staffRoleIds: string[], expectedStaffRoleIds: string[]) =>
      inTx((tx) =>
        setPersonStaffRoles(tx, {
          personId: v.marc,
          staffRoleIds,
          expectedStaffRoleIds,
          actorId: v.ana,
        }),
      );
    expect(await save([a.id, b.id], [])).toEqual([a.id, b.id].sort());
    const before = await suite.db.select().from(activityLog);
    expect(await save([b.id, a.id], [b.id, a.id])).toEqual([a.id, b.id].sort());
    expect(await suite.db.select().from(activityLog)).toEqual(before);
    await expect(save([], [])).rejects.toMatchObject({
      code: "person.job_roles_changed",
      params: {},
    });
    await expect(save([randomUUID()], [a.id, b.id])).rejects.toMatchObject({
      code: "staff_role.not_found",
    });
    expect(await save([b.id], [a.id, b.id])).toEqual([b.id]);
    expect(
      (await suite.db.select().from(activityLog)).filter(
        (l) => l.kind === "job_role.member_removed",
      ),
    ).toEqual([
      expect.objectContaining({
        subjectId: v.marc,
        personId: v.ana,
        data: { staffRoleId: a.id, name: "Waiter" },
      }),
    ]);
    await expect(
      inTx((tx) =>
        setPersonStaffRoles(tx, {
          personId: randomUUID(),
          staffRoleIds: [],
          expectedStaffRoleIds: [],
          actorId: v.ana,
        }),
      ),
    ).rejects.toMatchObject({ code: "person.not_found" });
  });

  it("creates and lists roles with each role's holders", async () => {
    const v = await seedVenueWithStaff(suite.db);
    const chef = await inTx((tx) =>
      createStaffRole(tx, { name: "Head chef", colour: "purple" }, { personId: null }),
    );
    const sous = await inTx((tx) =>
      createStaffRole(tx, { name: "  Sous chef ", colour: "green" }, { personId: null }),
    );
    expect(chef).toEqual({
      id: chef.id,
      name: "Head chef",
      colour: "purple",
      worksIn: null,
      holderIds: [],
    });
    expect(sous).toMatchObject({ name: "Sous chef", worksIn: null });
    const held = await inTx((tx) =>
      setStaffRoleHolders(tx, sous.id, [v.ana, v.marc], { personId: null }),
    );
    expect(held.holderIds).toEqual([v.ana, v.marc].sort());
    const listed = await inTx((tx) => listStaffRoles(tx));
    expect(listed.map((r) => r.name)).toEqual(["Head chef", "Sous chef"]);
    expect(listed).toEqual([{ ...chef }, { ...sous, holderIds: [v.ana, v.marc].sort() }]);
  });

  it("gives the starter role the first unused colour among visible staff roles", async () => {
    await seedVenueWithStaff(suite.db);
    await inTx(async (tx) => {
      await tx.insert(staffRoles).values([
        { name: "Cook", colour: "blue" },
        { name: "Retired", colour: "green", hiddenAt: "2026-11-01T00:00:00Z" },
      ]);
      const id = await createStarterStaffRole(tx, "Team");
      const roles = await listStaffRoles(tx);
      expect(roles.find((role) => role.id === id)?.colour).toBe("green");
    });
  });

  it("lists roles by name even when they were created in reverse order", async () => {
    await seedVenueWithStaff(suite.db);
    await inTx(async (tx) => {
      for (const name of ["Waiter", "cook"])
        await createStaffRole(tx, { name, colour: "grey" }, { personId: null });
    });
    expect((await inTx(listStaffRoles)).map((role) => role.name)).toEqual(["cook", "Waiter"]);
    expect((await inTx(listStaffRolesWithHolderNames)).staffRoles.map((role) => role.name)).toEqual(
      ["cook", "Waiter"],
    );
  });

  it("keeps a role available where it is painted until both season and special-day paint are cleared", async () => {
    const v = await seedVenueWithStaff(suite.db);
    const actor = { personId: null };
    const role = await inTx((tx) => createStaffRole(tx, { name: "Cook", colour: "blue" }, actor));
    await paintBlock(v, role.id);
    const station = { kind: "station" as const, id: v.stationId };
    const { specialDayId, dateId } = await inTx(async (tx) => {
      await tx
        .update(kitchenStations)
        .set({ name: "Dining room" })
        .where(eq(kitchenStations.id, v.stationId));
      const [day] = await tx.insert(specialDays).values({ name: "Fiesta" }).returning();
      const [date] = await tx
        .insert(specialDayDates)
        .values({ specialDayId: day!.id, date: "2026-08-15" })
        .returning();
      await saveSpecialDayStaffing(tx, day!.id, [
        {
          area: station,
          dateId: date!.id,
          blocks: [{ staffRoleId: role.id, headcount: 1, startsAt: "12:00", endsAt: "16:00" }],
        },
      ]);
      return { specialDayId: day!.id, dateId: date!.id };
    });
    const worksIn = await inTx(async (tx) => {
      const [prep] = await tx
        .insert(kitchenStations)
        .values({ name: "Cold prep" })
        .returning({ id: kitchenStations.id });
      return [{ kind: "station" as const, id: prep!.id }];
    });
    const input = { name: "Cook", colour: "blue" as const, worksIn };
    const narrow = () => inTx((tx) => updateStaffRole(tx, role.id, input, actor));
    await expect(narrow()).rejects.toMatchObject({
      code: "staff_role.areas_in_use",
      params: {
        role: "Cook",
        places: [
          { areaLabel: "Dining room", kind: "department" },
          { areaLabel: "Dining room", kind: "station" },
        ],
      },
    });
    await inTx((tx) =>
      saveSeasonStaffing(tx, v.seasonId, [
        { area: { kind: "department", id: v.departmentId }, weekday: 1, blocks: [] },
      ]),
    );
    await expect(narrow()).rejects.toMatchObject({
      code: "staff_role.areas_in_use",
      params: { role: "Cook", places: [{ areaLabel: "Dining room", kind: "station" }] },
    });
    await inTx((tx) =>
      saveSpecialDayStaffing(tx, specialDayId, [{ area: station, dateId, blocks: null }]),
    );
    await expect(narrow()).resolves.toMatchObject({ worksIn });
  });

  it("lists the venue's roles", async () => {
    await seedVenueWithStaff(suite.db);
    const waiter = await inTx((tx) =>
      createStaffRole(tx, { name: "Waiter", colour: "blue" }, { personId: null }),
    );
    expect(await inTx((tx) => listStaffRoles(tx))).toEqual([waiter]);
  });

  it("refuses a duplicate name as staff_role.name_taken", async () => {
    await seedVenueWithStaff(suite.db);
    await inTx((tx) => createStaffRole(tx, { name: "Waiter", colour: "blue" }, { personId: null }));
    await expect(
      inTx((tx) => createStaffRole(tx, { name: " Waiter ", colour: "red" }, { personId: null })),
    ).rejects.toMatchObject({ code: "staff_role.name_taken", params: { name: "Waiter" } });
  });

  it("plans the name check on the name index, not a scan", async () => {
    await seedVenueWithStaff(suite.db);
    for (const except of [null, randomUUID()]) {
      const plan = await inTx(async (tx) => {
        const emitted = staffRolesNamed(tx, "Waiter", except).toSQL();
        const parts = emitted.sql.split("?");
        const statement = sql.raw(`explain query plan ${parts[0]}`);
        emitted.params.forEach((param, i) => {
          statement.append(sql`${param}`);
          statement.append(sql.raw(parts[i + 1]!));
        });
        return tx.execute<{ detail: string }>(statement);
      });
      const details = plan.rows.map((row) => row.detail);
      expect(details.some((d) => d.includes("USING INDEX staff_roles_name_key"))).toBe(true);
      expect(details.some((d) => d.includes("SCAN staff_roles"))).toBe(false);
    }
  });

  it("refuses a blank name and an unknown colour as staffing.invalid", async () => {
    await seedVenueWithStaff(suite.db);
    await expect(
      inTx((tx) => createStaffRole(tx, { name: "   ", colour: "blue" }, { personId: null })),
    ).rejects.toMatchObject({ code: "staffing.invalid", params: { field: "name" } });
    await expect(
      inTx((tx) =>
        createStaffRole(tx, { name: "Waiter", colour: "beige" as "blue" }, { personId: null }),
      ),
    ).rejects.toMatchObject({ code: "staffing.invalid", params: { field: "colour" } });
    const staffRole = await inTx((tx) =>
      createStaffRole(tx, { name: "Waiter", colour: "blue" }, { personId: null }),
    );
    await expect(
      inTx((tx) =>
        updateStaffRole(tx, staffRole.id, { name: "", colour: "blue" }, { personId: null }),
      ),
    ).rejects.toMatchObject({ code: "staffing.invalid", params: { field: "name" } });
  });

  it("saves a role in a newer calendar colour and reads it back", async () => {
    await seedVenueWithStaff(suite.db);
    const created = await inTx((tx) =>
      createStaffRole(tx, { name: "Waiter", colour: "teal" }, { personId: null }),
    );
    expect(created.colour).toBe("teal");
    expect(
      (await inTx((tx) => listStaffRoles(tx))).map(({ name, colour }) => [name, colour]),
    ).toEqual([["Waiter", "teal"]]);
    await inTx((tx) =>
      updateStaffRole(tx, created.id, { name: "Waiter", colour: "pink" }, { personId: null }),
    );
    expect(
      (await inTx((tx) => listStaffRoles(tx))).map(({ name, colour }) => [name, colour]),
    ).toEqual([["Waiter", "pink"]]);
    await inTx((tx) =>
      updateStaffRole(tx, created.id, { name: "Waiter", colour: "yellow" }, { personId: null }),
    );
    expect(
      (await inTx((tx) => listStaffRoles(tx))).map(({ name, colour }) => [name, colour]),
    ).toEqual([["Waiter", "yellow"]]);
  });

  it("updates a role's name and colour, keeping its own name free to itself", async () => {
    const v = await seedVenueWithStaff(suite.db);
    const waiter = await inTx((tx) =>
      createStaffRole(tx, { name: "Waiter", colour: "blue" }, { personId: null }),
    );
    await inTx((tx) => createStaffRole(tx, { name: "Runner", colour: "red" }, { personId: null }));
    await inTx((tx) => setStaffRoleHolders(tx, waiter.id, [v.ana], { personId: null }));
    const same = await inTx((tx) =>
      updateStaffRole(tx, waiter.id, { name: "Waiter", colour: "amber" }, { personId: null }),
    );
    expect(same).toMatchObject({
      name: "Waiter",
      colour: "amber",
      worksIn: null,
      holderIds: [v.ana],
    });
    const renamed = await inTx((tx) =>
      updateStaffRole(
        tx,
        waiter.id,
        { name: " Head waiter ", colour: "amber" },
        { personId: null },
      ),
    );
    expect(renamed.name).toBe("Head waiter");
    await expect(
      inTx((tx) =>
        updateStaffRole(tx, waiter.id, { name: "Runner", colour: "amber" }, { personId: null }),
      ),
    ).rejects.toMatchObject({ code: "staff_role.name_taken", params: { name: "Runner" } });
  });

  it("answers staff_role.not_found for an unknown id", async () => {
    const v = await seedVenueWithStaff(suite.db);
    await inTx((tx) => createStaffRole(tx, { name: "Waiter", colour: "blue" }, { personId: null }));
    for (const staffRoleId of [randomUUID()]) {
      const notFound = { code: "staff_role.not_found", params: { staffRoleId } };
      await expect(
        inTx((tx) =>
          updateStaffRole(tx, staffRoleId, { name: "X", colour: "blue" }, { personId: null }),
        ),
      ).rejects.toMatchObject(notFound);
      await expect(
        inTx((tx) => setStaffRoleHolders(tx, staffRoleId, [v.ana], { personId: null })),
      ).rejects.toMatchObject(notFound);
      await expect(
        inTx((tx) => deleteStaffRole(tx, staffRoleId, { personId: null })),
      ).rejects.toMatchObject(notFound);
    }
    expect(await inTx((tx) => listStaffRoles(tx))).toHaveLength(1);
  });

  it("replaces the holder set, de-duplicating repeated ids", async () => {
    const v = await seedVenueWithStaff(suite.db);
    const staffRole = await inTx((tx) =>
      createStaffRole(tx, { name: "Waiter", colour: "blue" }, { personId: null }),
    );
    await inTx((tx) => setStaffRoleHolders(tx, staffRole.id, [v.ana, v.marc], { personId: null }));
    const replaced = await inTx((tx) =>
      setStaffRoleHolders(tx, staffRole.id, [v.marc, v.marc], { personId: null }),
    );
    expect(replaced.holderIds).toEqual([v.marc]);
    const emptied = await inTx((tx) =>
      setStaffRoleHolders(tx, staffRole.id, [], { personId: null }),
    );
    expect(emptied.holderIds).toEqual([]);
  });

  it("refuses holders that are not persons as staffing.invalid {field: personIds}", async () => {
    const v = await seedVenueWithStaff(suite.db);
    const staffRole = await inTx((tx) =>
      createStaffRole(tx, { name: "Waiter", colour: "blue" }, { personId: null }),
    );
    await inTx((tx) => setStaffRoleHolders(tx, staffRole.id, [v.ana], { personId: null }));
    await expect(
      inTx((tx) =>
        setStaffRoleHolders(tx, staffRole.id, [v.marc, randomUUID()], { personId: null }),
      ),
    ).rejects.toMatchObject({ code: "staffing.invalid", params: { field: "personIds" } });
    const [kept] = await inTx((tx) => listStaffRoles(tx));
    expect(kept!.holderIds).toEqual([v.ana]);
  });

  it("deleting a staff role deletes its blocks and holders", async () => {
    const v = await seedVenueWithStaff(suite.db);
    const staffRole = await inTx((tx) =>
      createStaffRole(tx, { name: "Waiter", colour: "blue" }, { personId: null }),
    );
    const kept = await inTx((tx) =>
      createStaffRole(tx, { name: "Cook", colour: "red" }, { personId: null }),
    );
    await inTx((tx) => setStaffRoleHolders(tx, staffRole.id, [v.ana], { personId: null }));
    await inTx((tx) => setStaffRoleHolders(tx, kept.id, [v.ana], { personId: null }));
    await paintBlock(v, staffRole.id);
    expect(await inTx((tx) => deleteStaffRole(tx, staffRole.id, { personId: null }))).toEqual({
      outcome: "deleted",
      removedFrom: 1,
    });
    expect(await suite.db.select().from(staffRoles).where(eq(staffRoles.id, staffRole.id))).toEqual(
      [],
    );
    expect((await inTx((tx) => listStaffRoles(tx))).map((r) => r.id)).toEqual([kept.id]);
    expect(
      await suite.db
        .select()
        .from(staffingBlocks)
        .where(eq(staffingBlocks.staffRoleId, staffRole.id)),
    ).toEqual([]);
    expect(
      await suite.db
        .select()
        .from(personStaffRoles)
        .where(eq(personStaffRoles.staffRoleId, staffRole.id)),
    ).toEqual([]);
  });

  it("hides a role a shift has used, clears its holders and blocks and permits its name again", async () => {
    const v = await seedVenueWithStaff(suite.db);
    const role = await inTx((tx) =>
      createStaffRole(tx, { name: "Waiter", colour: "blue" }, { personId: null }),
    );
    await inTx((tx) => setStaffRoleHolders(tx, role.id, [v.ana, v.marc], { personId: null }));
    await paintBlock(v, role.id);
    await assignShift(v, v.ana, role.id);
    const [profile] = await seedDeviceProfiles(suite.db, {
      name: "Counter",
      formFactor: "pos",
      capabilities: [],
      admitted: [role.id],
    });

    expect(await inTx((tx) => deleteStaffRole(tx, role.id, { personId: null }))).toEqual({
      outcome: "hidden",
      removedFrom: 2,
    });
    expect(
      await suite.db
        .select()
        .from(deviceProfileAdmissionRoles)
        .where(eq(deviceProfileAdmissionRoles.deviceProfileId, profile!.id)),
    ).toEqual([]);
    const [stored] = await suite.db.select().from(staffRoles).where(eq(staffRoles.id, role.id));
    expect(stored).toMatchObject({ name: "Waiter", hiddenAt: expect.any(String) });
    expect(await suite.db.select().from(personStaffRoles)).toEqual([]);
    expect(await suite.db.select().from(staffingBlocks)).toEqual([]);
    expect(await suite.db.select({ staffRoleId: shifts.staffRoleId }).from(shifts)).toEqual([
      { staffRoleId: role.id },
    ]);
    expect(await inTx(listStaffRoles)).toEqual([]);
    expect((await inTx(listStaffRolesWithHolderNames)).staffRoles).toEqual([]);
    await expect(
      inTx((tx) =>
        setPersonStaffRoles(tx, {
          personId: v.ana,
          staffRoleIds: [role.id],
          expectedStaffRoleIds: [],
          actorId: v.marc,
        }),
      ),
    ).rejects.toMatchObject({ code: "staff_role.not_found", params: { staffRoleId: role.id } });
    const replacement = await inTx((tx) =>
      createStaffRole(tx, { name: "Waiter", colour: "red" }, { personId: null }),
    );
    expect((await inTx(listStaffRoles)).map((r) => r.id)).toEqual([replacement.id]);
    for (const write of [
      (tx: Transaction) => setStaffRoleHolders(tx, role.id, [v.ana], { personId: null }),
      (tx: Transaction) =>
        updateStaffRole(tx, role.id, { name: "Other", colour: "blue" }, { personId: null }),
      (tx: Transaction) => deleteStaffRole(tx, role.id, { personId: null }),
    ])
      await expect(inTx<unknown>(write)).rejects.toMatchObject({ code: "staff_role.not_found" });
  });

  it("names every holder of each role in label order", async () => {
    await seedVenueWithStaff(suite.db);
    const person = (
      displayName: string,
      status: "active" | "pending" | "suspended" = "active",
      id: string = randomUUID(),
    ) =>
      inTx(async (tx) => {
        const [row] = await seedPersons(tx, {
          jobRoles: [],
          id,
          displayName,
          role: "staff",
          status,
        });
        return row!.id;
      });
    const marc = await person("Marc");
    const alvaro = await person("Álvaro", "suspended");
    const ana = await person("ana", "pending");
    // The comparator ignores case, so the three Paus tie and only the person id orders them.
    // Here the engine scans person_staff_roles in write order (its query plan printed SCAN psr),
    // so the higher ids are written first and that order cannot pass for id order.
    const [lowId, midId, highId] = [randomUUID(), randomUUID(), randomUUID()].sort();
    const twinA = await person("Pau", "active", highId);
    const twinB = await person("pau", "suspended", lowId);
    const twinC = await person("Pau", "suspended", midId);
    const sous = await inTx((tx) =>
      createStaffRole(tx, { name: "Sous chef", colour: "green" }, { personId: null }),
    );
    const head = await inTx((tx) =>
      createStaffRole(tx, { name: "Head chef", colour: "purple" }, { personId: null }),
    );
    const waiter = await inTx((tx) =>
      createStaffRole(tx, { name: "Waiter", colour: "blue" }, { personId: null }),
    );
    await inTx((tx) => setStaffRoleHolders(tx, sous.id, [marc, alvaro, ana], { personId: null }));
    await inTx((tx) =>
      setStaffRoleHolders(tx, waiter.id, [twinA, ana, twinC, twinB], { personId: null }),
    );

    const { staffRoles: listed } = await inTx(listStaffRolesWithHolderNames);
    const plain = await inTx((tx) => listStaffRoles(tx));
    const compare = createLabelComparator();
    const sousNames = ["Marc", "Álvaro", "ana"].sort(compare);
    expect(compare("Pau", "pau")).toBe(0);
    expect(twinB < twinC && twinC < twinA).toBe(true);
    const waiterNames = ["ana", "pau", "Pau", "Pau"];
    expect(listed).toEqual([
      { ...plain[0]!, holderNames: [], places: [] },
      { ...plain[1]!, holderNames: sousNames, places: [] },
      { ...plain[2]!, holderNames: waiterNames, places: [] },
    ]);
    expect(plain.map((r) => r.id)).toEqual([head.id, sous.id, waiter.id]);
  });
});
