import { CORE_MIGRATIONS, personRoles, roles, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { isNull, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { refusalOf } from "../test/fixtures.js";
import { seedPersons } from "../test/person-rows.js";
import * as identity from "./index.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

it.each([
  ["not JSON", { built_in_key: null, name: "Accountant", permissions: "[" }, "roles.permissions"],
  [
    "not a list",
    { built_in_key: null, name: "Accountant", permissions: "{}" },
    "roles.permissions",
  ],
  ["not text", { built_in_key: null, name: "Accountant", permissions: "[1]" }, "roles.permissions"],
  [
    "undeclared",
    { built_in_key: null, name: "Accountant", permissions: '["roles_import_test.unknown"]' },
    "roles.permissions",
  ],
  ["an unknown built-in", { built_in_key: "owner", permissions: "[]" }, "roles.built_in_key"],
])("refuses an imported role whose permissions or key are %s", async (_name, source, field) => {
  expect(
    await refusalOf(() => withTransaction(suite.db, (tx) => identity.importAccessRole(tx, source))),
  ).toEqual({ code: "setup.request_invalid", params: { field }, reason: undefined });
  expect(await suite.db.select().from(roles).where(isNull(roles.builtInKey))).toEqual([]);
});

it("imports the admin built-in onto its local id without giving it permissions", async () => {
  const builtIns = await withTransaction(suite.db, identity.ensureBuiltInRoles);
  const id = await withTransaction(suite.db, (tx) =>
    identity.importAccessRole(tx, { built_in_key: "admin", permissions: '["report.view"]' }),
  );
  expect(id).toBe(builtIns.admin);
  const stored = await suite.db.execute(sql`select permissions from roles where id = ${id}`);
  expect(stored.rows).toEqual([{ permissions: "[]" }]);
});

it("clears every membership but the named administrators' admin role, and every custom role, before an import", async () => {
  const [admin, other] = await seedPersons(suite.db, [
    { displayName: "Admin", role: "admin" },
    { displayName: "Other", role: "manager" },
  ]);
  const builtIns = await withTransaction(suite.db, identity.ensureBuiltInRoles);
  const custom = await withTransaction(suite.db, (tx) =>
    identity.importAccessRole(tx, {
      built_in_key: null,
      name: "Accountant",
      permissions: "[]",
      created_at: "2026-11-13T00:00:00Z",
    }),
  );
  await suite.db.insert(personRoles).values([
    { personId: admin!.id, roleId: builtIns.staff },
    { personId: admin!.id, roleId: custom },
  ]);

  expect(await suite.db.select().from(personRoles)).toHaveLength(4);
  expect((await identity.readPersonAuthority(suite.db, other!.id)).roleIds).toEqual([
    builtIns.manager,
  ]);

  await withTransaction(suite.db, (tx) => identity.prepareAccessRoleImport(tx, [admin!.id]));

  expect(
    await suite.db
      .select({ personId: personRoles.personId, roleId: personRoles.roleId })
      .from(personRoles),
  ).toEqual([{ personId: admin!.id, roleId: builtIns.admin }]);
  expect(await suite.db.select().from(roles).where(isNull(roles.builtInKey))).toEqual([]);
});
