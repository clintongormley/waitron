import { CORE_MIGRATIONS, outgoingMail, personRoles, persons, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { refusalOf } from "../test/fixtures.js";
import { removeBuiltInPermissionForTest, seedPersons } from "../test/person-rows.js";
import type { BuiltInRoleKey } from "./permissions.js";
import { ensureBuiltInRoles } from "./roles.js";
import { listManagerPinStaff, setManagerPin } from "./staff.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

async function seed(
  displayName: string,
  role: BuiltInRoleKey,
  options: { pinHash?: string | null; status?: "active" | "suspended" | "pending" } = {},
): Promise<string> {
  const [row] = await seedPersons(suite.db, {
    displayName,
    role,
    pinHash: options.pinHash === undefined ? "old-pin-hash" : options.pinHash,
    status: options.status ?? "active",
  });
  return row!.id;
}

async function pinHashOf(personId: string) {
  const [row] = await suite.db
    .select({ pinHash: persons.pinHash })
    .from(persons)
    .where(eq(persons.id, personId));
  return row!.pinHash;
}

describe("listManagerPinStaff", () => {
  it("lists the active and pending colleagues the manager covers, once each, in name order", async () => {
    const manager = await seed("Marta", "manager");
    const staff = await seed("Carla", "staff");
    const supervisor = await seed("Bea", "supervisor", { pinHash: null });
    const twoRoles = await seed("Dora", "staff");
    const builtIns = await withTransaction(suite.db, (tx) => ensureBuiltInRoles(tx));
    await suite.db.insert(personRoles).values({ personId: twoRoles, roleId: builtIns.supervisor });
    const roleless = await seed("Ana", "staff");
    await suite.db.delete(personRoles).where(eq(personRoles.personId, roleless));
    await seed("Admin", "admin");
    await seed("Eva", "staff", { status: "suspended" });
    const pending = await seed("Fay", "staff", { status: "pending", pinHash: null });

    const rows = await withTransaction(suite.db, (tx) => listManagerPinStaff(tx, manager, "en"));

    expect(rows).toEqual([
      { personId: roleless, displayName: "Ana", firstNames: null, hasPin: true },
      { personId: supervisor, displayName: "Bea", firstNames: null, hasPin: false },
      { personId: staff, displayName: "Carla", firstNames: null, hasPin: true },
      { personId: twoRoles, displayName: "Dora", firstNames: null, hasPin: true },
      { personId: pending, displayName: "Fay", firstNames: null, hasPin: false },
    ]);
  });

  it("lists nobody for a holder of person.manage without person.admin", async () => {
    const manager = await seed("Marta", "manager");
    await seed("Carla", "staff");
    await withTransaction(suite.db, (tx) =>
      removeBuiltInPermissionForTest(tx, "manager", "person.admin"),
    );

    expect(await withTransaction(suite.db, (tx) => listManagerPinStaff(tx, manager, "en"))).toEqual(
      [],
    );
  });

  it("refuses a person without person.manage", async () => {
    const staff = await seed("Carla", "staff");

    expect(
      await refusalOf(() =>
        withTransaction(suite.db, (tx) => listManagerPinStaff(tx, staff, "en")),
      ),
    ).toEqual({
      code: "authorization.not_permitted",
      params: { permission: "person.manage" },
      reason: undefined,
    });
  });
});

describe("setManagerPin", () => {
  it("replaces a colleague's PIN and emails them the manager's name when they had one", async () => {
    const manager = await seed("Marta", "manager");
    const staff = await seed("Carla", "staff");

    await withTransaction(suite.db, (tx) =>
      setManagerPin(tx, { actorId: manager, personId: staff, pinHash: "new-pin-hash" }),
    );

    expect(await pinHashOf(staff)).toBe("new-pin-hash");
    const mail = await suite.db.select().from(outgoingMail);
    expect(mail.map(({ kind, personId, params }) => ({ kind, personId, params }))).toEqual([
      {
        kind: "security_change",
        personId: staff,
        params: { change: "pin_changed_by_manager", editorName: "Marta" },
      },
    ]);
  });

  it("sets a first PIN without an email", async () => {
    const manager = await seed("Marta", "manager");
    const staff = await seed("Carla", "staff", { pinHash: null });

    await withTransaction(suite.db, (tx) =>
      setManagerPin(tx, { actorId: manager, personId: staff, pinHash: "new-pin-hash" }),
    );

    expect(await pinHashOf(staff)).toBe("new-pin-hash");
    expect(await suite.db.select().from(outgoingMail)).toEqual([]);
  });

  it("activates a pending colleague when the manager sets their first PIN", async () => {
    const manager = await seed("Marta", "manager");
    const [invitee] = await seedPersons(suite.db, {
      displayName: "Fay",
      email: "fay@example.test",
      role: "staff",
      status: "pending",
    });

    await withTransaction(suite.db, (tx) =>
      setManagerPin(tx, { actorId: manager, personId: invitee!.id, pinHash: "new-pin-hash" }),
    );

    const [saved] = await suite.db.select().from(persons).where(eq(persons.id, invitee!.id));
    expect(saved).toMatchObject({
      status: "active",
      pinHash: "new-pin-hash",
      emailVerifiedAt: null,
      passwordHash: null,
    });
    expect(await suite.db.select().from(outgoingMail)).toEqual([]);
  });

  it("refuses the manager's own PIN, an inactive colleague, one holding more, and a non-manager", async () => {
    const manager = await seed("Marta", "manager");
    const suspended = await seed("Eva", "staff", { status: "suspended" });
    const admin = await seed("Admin", "admin");
    const staff = await seed("Carla", "staff");
    const set = (actorId: string, personId: string) =>
      refusalOf(() =>
        withTransaction(suite.db, (tx) =>
          setManagerPin(tx, { actorId, personId, pinHash: "new-pin-hash" }),
        ),
      );

    expect(await set(manager, manager)).toEqual({
      code: "authorization.not_permitted",
      params: { permission: "person.admin" },
      reason: undefined,
    });
    expect(await set(manager, suspended)).toEqual({
      code: "person.not_found",
      params: { personId: suspended },
      reason: undefined,
    });
    expect(await set(manager, admin)).toEqual({
      code: "person.holds_more",
      params: { personId: admin },
      reason: undefined,
    });
    expect(await set(staff, suspended)).toEqual({
      code: "authorization.not_permitted",
      params: { permission: "person.manage" },
      reason: undefined,
    });
    for (const id of [manager, suspended, admin]) expect(await pinHashOf(id)).toBe("old-pin-hash");
    expect(await suite.db.select().from(outgoingMail)).toEqual([]);
  });
});
