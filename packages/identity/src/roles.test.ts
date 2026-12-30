import { CORE_MIGRATIONS, activityLog, outgoingMail, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import * as identity from "./index.js";
import { openFreshManagementSession, openManagementSession, seedPerson } from "../test/fixtures.js";
import { seedPersons } from "../test/person-rows.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

it("creates each built-in once and preserves its edited permissions", async () => {
  const first = await withTransaction(suite.db, identity.ensureBuiltInRoles);
  await suite.db.execute(sql`update roles set permissions = '[]' where built_in_key = 'staff'`);
  expect(await withTransaction(suite.db, identity.ensureBuiltInRoles)).toEqual(first);
  const rows = await suite.db.execute<{ built_in_key: string; name: null; permissions: string }>(
    sql`select built_in_key, name, permissions from roles order by built_in_key`,
  );
  expect(rows.rows).toHaveLength(4);
  expect(rows.rows.map((r) => r.built_in_key)).toEqual(["admin", "manager", "staff", "supervisor"]);
  expect(rows.rows.every((r) => r.name === null)).toBe(true);
  expect(rows.rows.find((r) => r.built_in_key === "staff")!.permissions).toBe("[]");
  expect(rows.rows.find((r) => r.built_in_key === "admin")!.permissions).toBe("[]");
  expect(JSON.parse(rows.rows.find((r) => r.built_in_key === "supervisor")!.permissions)).toContain(
    "sale.refund",
  );
});

it("combines stored roles and filters undeclared permissions, with no grants without a membership", async () => {
  const personId = await seedPerson(suite.db, "staff");
  await suite.db.execute(sql`insert into roles (id, name, name_folded, permissions, created_at)
    values ('accountant', 'Accountant', 'accountant', '["report.view","role_test.retired"]', '2026-11-13T00:00:00Z')`);
  await suite.db.execute(sql`insert into person_roles values (${personId}, 'accountant')`);
  const authority = await identity.readPersonAuthority(suite.db, personId);
  expect(authority.roleIds).toContain("accountant");
  expect(authority.admin).toBe(false);
  expect(identity.holds(authority, "payment.take")).toBe(true);
  expect(identity.holds(authority, "report.view")).toBe(true);
  expect(authority.permissions.has("role_test.retired")).toBe(false);
  await suite.db.execute(sql`delete from person_roles where person_id = ${personId}`);
  expect(await identity.readPersonAuthority(suite.db, personId)).toEqual({
    personId,
    admin: false,
    roleIds: [],
    permissions: new Set(),
  });
});

it("replaces only the built-in membership", async () => {
  const personId = await seedPerson(suite.db, "staff");
  await suite.db.execute(sql`insert into roles (id, name, name_folded, created_at)
    values ('accountant', 'Accountant', 'accountant', '2026-11-13T00:00:00Z')`);
  await suite.db.execute(sql`insert into person_roles values (${personId}, 'accountant')`);
  const actor = await openFreshManagementSession(suite.db, "admin");
  const builtIns = await withTransaction(suite.db, identity.ensureBuiltInRoles);
  await withTransaction(suite.db, (tx) =>
    identity.setPersonAccessRoles(tx, {
      managementSessionId: actor.token,
      personId,
      roleIds: [builtIns.manager, "accountant"],
      expectedRoleIds: [builtIns.staff, "accountant"],
    }),
  );
  expect((await identity.readPersonAuthority(suite.db, personId)).roleIds).toContain(
    builtIns.manager,
  );
  const authority = await identity.readPersonAuthority(suite.db, personId);
  expect(authority.roleIds).toHaveLength(2);
  expect(authority.roleIds).toContain("accountant");
  expect((await identity.readPersonAuthority(suite.db, crypto.randomUUID())).roleIds).toEqual([]);
});

it("normalises an imported custom role name instead of trusting its folded value", async () => {
  const id = await withTransaction(suite.db, (tx) =>
    identity.importAccessRole(tx, {
      built_in_key: null,
      name: "  ACCOUNTANT  ",
      name_folded: "WRONG",
      permissions: "[]",
      created_at: "2026-11-13T00:00:00Z",
    }),
  );
  const rows = await suite.db.execute(sql`select name, name_folded from roles where id = ${id}`);
  expect(rows.rows).toEqual([{ name: "ACCOUNTANT", name_folded: "accountant" }]);
});

it("imports an edited built-in onto its local id and logs its membership without mail", async () => {
  const [person] = await seedPersons(suite.db, {
    displayName: "Imported supervisor",
    email: "supervisor@example.test",
  });
  const builtIns = await withTransaction(suite.db, identity.ensureBuiltInRoles);
  const otherRoles = sql`select id, permissions from roles
    where built_in_key <> 'supervisor' order by id`;
  const before = await suite.db.execute(otherRoles);
  const roleId = await withTransaction(suite.db, async (tx) => {
    const id = await identity.importAccessRole(tx, {
      id: "source-supervisor",
      built_in_key: "supervisor",
      permissions: '["report.view"]',
    });
    await identity.importAccessRoleMembership(tx, person!.id, id);
    return id;
  });
  expect(roleId).toBe(builtIns.supervisor);
  const stored = await suite.db.execute(sql`select permissions from roles where id = ${roleId}`);
  expect(stored.rows).toEqual([{ permissions: '["report.view"]' }]);
  expect((await suite.db.execute(otherRoles)).rows).toEqual(before.rows);
  expect((await identity.readPersonAuthority(suite.db, person!.id)).roleIds).toContain(roleId);
  const entries = await suite.db.select().from(activityLog);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({
    kind: "access_role.member_added",
    personId: null,
    subjectKind: "person",
    subjectId: person!.id,
  });
  expect(entries[0]!.data).toEqual({ roleId, builtInKey: "supervisor", name: null });
  expect(await suite.db.select().from(outgoingMail)).toEqual([]);
});

it("lists all access roles with holder counts and declared grants, built-ins before custom names", async () => {
  const { token } = await openManagementSession(suite.db, "admin");
  await seedPerson(suite.db, "staff");
  await suite.db
    .execute(sql`insert into roles (id, name, name_folded, permissions, created_at) values
    ('z-role', 'Zed', 'zed', '["report.view","role_test.retired"]', '2026-11-14T00:00:00Z'),
    ('a-role', 'Accountant', 'accountant', '[]', '2026-11-14T00:00:00Z')`);
  const choices = await withTransaction(suite.db, (tx) => identity.listAccessRoles(tx, token));
  expect(choices.map((role) => [role.builtInKey, role.name, role.holderCount])).toEqual([
    ["staff", null, 1],
    ["supervisor", null, 0],
    ["manager", null, 0],
    ["admin", null, 1],
    [null, "Accountant", 0],
    [null, "Zed", 0],
  ]);
  expect(choices.find((role) => role.id === "z-role")!.permissions).toEqual(["report.view"]);
  expect(choices.find((role) => role.builtInKey === "admin")!.permissions).toContain(
    "person.admin",
  );
});

it.each(["person.manage", "person.admin", null])(
  "lists access roles with either grant, refusing neither (%s)",
  async (permission) => {
    const { token } = await openManagementSession(suite.db, "manager");
    await suite.db.execute(
      sql`update roles set permissions = ${JSON.stringify(permission === null ? [] : [permission])} where built_in_key = 'manager'`,
    );
    const read = () => withTransaction(suite.db, (tx) => identity.listAccessRoles(tx, token));
    if (permission === null)
      await expect(read()).rejects.toMatchObject({
        code: "authorization.not_permitted",
        params: { permission: "person.manage" },
      });
    else
      expect((await read()).map((role) => role.builtInKey)).toEqual([
        "staff",
        "supervisor",
        "manager",
        "admin",
      ]);
  },
);

it.each([["person.admin"], ["person.manage"], ["person.admin", "person.manage"]])(
  "shows holder names only with both staff rights (%s, %s)",
  async (...rights) => {
    const { token } = await openManagementSession(suite.db, "manager");
    await suite.db.execute(
      sql`update roles set permissions = ${JSON.stringify(rights)} where built_in_key = 'manager'`,
    );
    await seedPersons(suite.db, [
      { displayName: "Zoe" },
      { displayName: "Alex" },
      { displayName: "Álvaro" },
    ]);
    const roles = await withTransaction(suite.db, (tx) => identity.listAccessRoles(tx, token));
    expect(roles[0]?.holderCount).toBe(3);
    if (rights.length === 2) {
      expect(roles[0]?.holderNames).toEqual(["Alex", "Álvaro", "Zoe"]);
      expect(roles[1]?.holderNames).toEqual([]);
    } else {
      for (const role of roles) expect(role).not.toHaveProperty("holderNames");
    }
  },
);
