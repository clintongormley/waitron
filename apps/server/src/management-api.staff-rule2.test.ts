import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import {
  CORE_MIGRATIONS,
  departments,
  outgoingMail,
  personRoles,
  persons,
  roles,
  withTransaction,
  withFoldedPersonChanges,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { registerModulePermissions } from "@waitron/identity";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import { jobOrigin } from "@waitron/shared";
import { WorkforceBackend, WORKFORCE_MIGRATIONS } from "@waitron/workforce";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { mountManagementApi } from "./management-api.js";
import { readDuringWrite } from "./testing/read-during-write.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { TOTP_KEY_RING } from "./testing/authenticator.js";

registerModulePermissions([{ permission: "fiscal.remedy", defaultHolders: [] }]);
const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS] });
const operations = [
  "email",
  "status",
  "reset-pin",
  "reset-login",
  "reactivate",
  "invitation",
  "deactivate",
] as const;
type Operation = (typeof operations)[number];

async function fixture(
  operation: Operation,
  targetKind: "waiter" | "accountant" | "admin",
  emailPermission = true,
  askedAgain = true,
) {
  const [manager, target] = await seedPersons(suite.db, [
    {
      displayName: "Manager",
      role: "manager",
      email: "manager@example.test",
      passwordHash: fixturePasswordHash("correct horse"),
    },
    {
      displayName: "Target",
      firstNames: "Target",
      lastNames: "Person",
      role: targetKind === "admin" ? "admin" : "staff",
      email: "target@example.test",
      pinHash: fixturePinHash("1234"),
      status:
        operation === "reactivate"
          ? "suspended"
          : operation === "invitation"
            ? "pending"
            : "active",
    },
  ]);
  const [managerRole] = await suite.db.select().from(roles).where(eq(roles.builtInKey, "manager"));
  await suite.db
    .update(roles)
    .set({
      permissions: [...managerRole!.permissions, ...(emailPermission ? ["person.email"] : [])],
    })
    .where(eq(roles.id, managerRole!.id));
  if (targetKind === "accountant") {
    const [accountant] = await suite.db
      .insert(roles)
      .values({
        name: "Accountant",
        nameFolded: "accountant",
        permissions: ["report.view", "fiscal.remedy"],
      })
      .returning();
    await suite.db.insert(personRoles).values({ personId: target!.id, roleId: accountant!.id });
  }
  await seedPersons(suite.db, {
    displayName: "Other Admin",
    role: "admin",
    passwordHash: fixturePasswordHash("other admin password"),
  });
  const app = new Hono();
  mountManagementApi(
    app,
    {
      db: suite.db,
      cfg: { nodeId: "00000000-0000-0000-0000-000000000000" },
      secureCookies: false,
      rpId: "localhost",
      origin: "http://localhost",
      credentialKeyRing: TOTP_KEY_RING,
      accountMailMode: async () => "smtp",
    },
    () => {},
  );
  const login = await app.request("/management-api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: manager!.email, password: "correct horse" }),
  });
  expect(login.status).toBe(200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  if (askedAgain) await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie));
  const send = (path: string, method = "POST", body?: unknown) =>
    app.request(path, {
      method,
      headers: { cookie, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return {
    cookie,
    manager: manager!,
    target: { ...target!, role: targetKind === "admin" ? "admin" : "staff" },
    send,
  };
}

async function change(operation: Operation, f: Awaited<ReturnType<typeof fixture>>) {
  const path = `/management-api/staff/${f.target.id}`;
  if (operation === "email" || operation === "status")
    return f.send(path, "PUT", {
      displayName: f.target.displayName,
      firstNames: "Target",
      lastNames: "Person",
      telephone: null,
      email: operation === "email" ? "changed@example.test" : f.target.email,
      role: f.target.role,
      status: operation === "status" ? "suspended" : f.target.status,
    });
  return f.send(`${path}/${operation}`);
}

it.each(operations)("a Manager covering a waiter can change %s", async (operation) => {
  const f = await fixture(operation, "waiter");
  const response = await change(operation, f);
  expect(response.status).toBe(
    ["reset-login", "reactivate", "invitation"].includes(operation) ? 200 : 204,
  );
  const [after] = await suite.db.select().from(persons).where(eq(persons.id, f.target.id));
  if (operation === "email") expect(after!.email).toBe("changed@example.test");
  if (["status", "deactivate"].includes(operation)) expect(after!.status).toBe("suspended");
  if (operation === "reset-pin") expect(after!.pinHash).toBeNull();
  if (["reset-login", "reactivate", "invitation"].includes(operation)) {
    expect(await response.json()).toEqual({ invitationSent: true, delivery: "queued" });
    expect(after!.status).toBe("pending");
    expect(
      await suite.db
        .select({ personId: outgoingMail.personId, requestedBy: outgoingMail.requestedBy })
        .from(outgoingMail),
    ).toEqual([{ personId: f.target.id, requestedBy: f.manager.id }]);
  }
});

it.each(
  operations.flatMap((operation) =>
    (["accountant", "admin"] as const).map((targetKind) => ({ operation, targetKind })),
  ),
)("a Manager cannot change $operation for an $targetKind", async ({ operation, targetKind }) => {
  const f = await fixture(operation, targetKind);
  const before = await suite.db.select().from(persons).where(eq(persons.id, f.target.id));
  const response = await change(operation, f);
  expect(await response.json()).toMatchObject({
    error: { code: "person.holds_more", params: { personId: f.target.id } },
  });
  expect(response.status).toBe(403);
  expect(await suite.db.select().from(persons).where(eq(persons.id, f.target.id))).toEqual(before);
  expect(await suite.db.select().from(outgoingMail)).toEqual([]);
});

it.each([
  ["email", "yourself", 400],
  ["reset-login", "yourself", 400],
  ["email", "somebody else", 204],
  ["reset-login", "somebody else", 200],
] as const)(
  "straight after a login, changing the %s of %s answers %i",
  async (operation, whose, status) => {
    const f = await fixture(operation, "waiter", true, false);
    // In capitals, which the address also accepts.
    if (whose === "yourself")
      f.target = { ...f.manager, id: f.manager.id.toUpperCase(), role: "manager" };
    const response = await change(operation, f);
    expect(response.status).toBe(status);
    if (whose === "somebody else") return;
    expect(await response.json()).toEqual({
      error: { code: "management_session.proof_required", params: {} },
    });
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, f.cookie));
    const stored = () => suite.db.select().from(persons).where(eq(persons.id, f.manager.id));
    const [before] = await stored();
    // With email set up, the invitation needs the session this reset has just ended, so all is undone.
    expect((await change(operation, f)).status).toBe(operation === "email" ? 204 : 401);
    const [after] = await stored();
    if (operation === "email") expect(after!.email).toBe("changed@example.test");
    else expect(after).toEqual(before);
  },
);

it("changing an existing email also needs person.email", async () => {
  const f = await fixture("email", "waiter", false);
  const response = await change("email", f);
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({
    error: { code: "authorization.not_permitted", params: { permission: "person.email" } },
  });
  expect((await suite.db.select().from(persons).where(eq(persons.id, f.target.id)))[0]!.email).toBe(
    "target@example.test",
  );
});

it("a Manager with person.admin can invite someone new without person.email", async () => {
  const f = await fixture("email", "waiter", false);
  const response = await f.send("/management-api/staff", "POST", {
    displayName: "New starter",
    firstNames: "New",
    lastNames: "Starter",
    telephone: null,
    email: "new@example.test",
    roleIds: [(await suite.db.select().from(roles)).find((r) => r.builtInKey === "staff")!.id],
  });
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({ id: expect.any(String), invitationSent: true });
  expect(
    await suite.db
      .select({ email: persons.email, status: persons.status })
      .from(persons)
      .where(eq(persons.email, "new@example.test")),
  ).toEqual([{ email: "new@example.test", status: "pending" }]);
  expect(await suite.db.all(sql`select * from tip_members`)).toEqual([]);
});

it("the membership route cannot demote the last usable Admin", async () => {
  const f = await fixture("email", "admin");
  await setBuiltInRoleForTest(suite.db, f.manager.id, "admin");
  await suite.db.update(persons).set(withFoldedPersonChanges({ passwordHash: null }));
  await suite.db
    .update(persons)
    .set(withFoldedPersonChanges({ passwordHash: "target-password" }))
    .where(eq(persons.id, f.target.id));
  const builtIns = await suite.db.select().from(roles);
  const response = await f.send(`/management-api/staff/${f.target.id}`, "PUT", {
    accessRoles: {
      roleIds: [builtIns.find((role) => role.builtInKey === "manager")!.id],
      expectedRoleIds: [builtIns.find((role) => role.builtInKey === "admin")!.id],
    },
  });
  expect(await response.json()).toMatchObject({ error: { code: "person.last_admin" } });
  expect(response.status).toBe(409);
  const [adminRole] = await suite.db.select().from(roles).where(eq(roles.builtInKey, "admin"));
  expect(
    await suite.db.select().from(personRoles).where(eq(personRoles.personId, f.target.id)),
  ).toEqual([{ personId: f.target.id, roleId: adminRole!.id }]);
  expect(await suite.db.select().from(outgoingMail)).toEqual([]);
});

it("lists access roles and saves several memberships independently of details", async () => {
  const f = await fixture("email", "waiter", false);
  const listed = await f.send("/management-api/access-roles", "GET");
  expect(listed.status).toBe(200);
  const choices = (await listed.json()) as {
    id: string;
    builtInKey: string;
    holderCount: number;
    permissions: string[];
  }[];
  expect(choices.map((role) => role.builtInKey)).toEqual([
    "staff",
    "supervisor",
    "manager",
    "admin",
  ]);
  expect(choices[0]!.holderCount).toBe(1);
  const roleIds = choices.slice(0, 2).map((role) => role.id);
  const response = await f.send(`/management-api/staff/${f.target.id}`, "PUT", {
    accessRoles: {
      roleIds,
      expectedRoleIds: roleIds.slice(0, 1),
    },
  });
  expect(response.status).toBe(204);
  const roster = await f.send("/management-api/staff", "GET");
  const target = ((await roster.json()) as { personId: string; roleIds: string[] }[]).find(
    (p) => p.personId === f.target.id,
  )!;
  expect(target.roleIds.sort()).toEqual([...roleIds].sort());
  expect(target).not.toHaveProperty("role");
});

it("membership saves require a fresh sign-in while name-only saves do not", async () => {
  const f = await fixture("email", "waiter", false);
  await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, f.cookie, false));
  const membership = await f.send(`/management-api/staff/${f.target.id}`, "PUT", {
    accessRoles: {
      roleIds: [],
      expectedRoleIds: [],
    },
  });
  expect(membership.status).toBe(400);
  expect(await membership.json()).toMatchObject({
    error: { code: "management_session.proof_required" },
  });
  const details = await f.send(`/management-api/staff/${f.target.id}`, "PUT", {
    displayName: "Updated target",
    firstNames: "Target",
    lastNames: "Person",
    telephone: null,
    email: f.target.email,
    status: f.target.status,
  });
  expect(details.status).toBe(204);
  expect(
    (await suite.db.select().from(persons).where(eq(persons.id, f.target.id)))[0]!.displayName,
  ).toBe("Updated target");
});

it.each([
  ["role.not_found", 404],
  ["person.roles_changed", 409],
  ["role.not_permitted", 403],
] as const)("membership routes map %s", async (code, status) => {
  const f = await fixture("email", "waiter", false);
  const builtIns = await suite.db.select().from(roles);
  const staff = builtIns.find((r) => r.builtInKey === "staff")!.id;
  const admin = builtIns.find((r) => r.builtInKey === "admin")!.id;
  const response = await f.send(`/management-api/staff/${f.target.id}`, "PUT", {
    accessRoles: {
      roleIds: code === "role.not_found" ? [crypto.randomUUID()] : [admin],
      expectedRoleIds: code === "person.roles_changed" ? [] : [staff],
    },
  });
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ error: { code } });
});

it("a default Manager invites several roles but cannot hand out Admin", async () => {
  const f = await fixture("email", "waiter", false);
  const choices = await suite.db.select().from(roles);
  const ids = choices
    .filter((r) => r.builtInKey === "staff" || r.builtInKey === "supervisor")
    .map((r) => r.id);
  const body = {
    displayName: "New member",
    firstNames: "New",
    lastNames: "Member",
    telephone: null,
    email: "member@example.test",
    roleIds: ids,
  };
  const accepted = await f.send("/management-api/staff", "POST", body);
  expect(accepted.status).toBe(201);
  const { id } = (await accepted.json()) as { id: string };
  expect(
    (await suite.db.select().from(personRoles).where(eq(personRoles.personId, id)))
      .map((r) => r.roleId)
      .sort(),
  ).toEqual([...ids].sort());
  const refused = await f.send("/management-api/staff", "POST", {
    ...body,
    displayName: "Forbidden",
    email: "forbidden@example.test",
    roleIds: [choices.find((r) => r.builtInKey === "admin")!.id],
  });
  expect(refused.status).toBe(403);
  expect(await refused.json()).toMatchObject({ error: { code: "role.not_permitted" } });
  expect(
    await suite.db.select().from(persons).where(eq(persons.email, "forbidden@example.test")),
  ).toEqual([]);
});

it("answers the access-role list while a venue write is open", async () => {
  const f = await fixture("email", "waiter", false);
  const response = await readDuringWrite(
    suite.db,
    (tx) =>
      tx
        .insert(roles)
        .values({ name: "Auditor", nameFolded: "auditor", permissions: ["report.view"] }),
    () => f.send("/management-api/access-roles", "GET"),
  );
  expect(response.status).toBe(200);
});

it("refuses the access-role list to a staff session", async () => {
  const f = await fixture("email", "waiter", false);
  await setBuiltInRoleForTest(suite.db, f.manager.id, "staff");
  const response = await f.send("/management-api/access-roles", "GET");
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({
    error: { code: "authorization.not_permitted", params: { permission: "person.manage" } },
  });
});

it.each([
  ["roleIds", null],
  ["expectedRoleIds", [42]],
] as const)("refuses malformed membership %s before writing", async (field, value) => {
  const f = await fixture("email", "waiter", false);
  const before = await suite.db
    .select()
    .from(personRoles)
    .where(eq(personRoles.personId, f.target.id));
  const response = await f.send(`/management-api/staff/${f.target.id}`, "PUT", {
    accessRoles: {
      roleIds: [],
      expectedRoleIds: [],
      [field]: value,
    },
  });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "management.request_invalid", params: { field } },
  });
  expect(
    await suite.db.select().from(personRoles).where(eq(personRoles.personId, f.target.id)),
  ).toEqual(before);
});

it.each(["status", "deactivate"] as const)(
  "ends tip membership on the trading day of %s",
  async (operation) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-10T01:00:00Z"));
      await seedVenue(suite.db, { timeZone: "Europe/Madrid", dayCutover: "05:00" });
      const f = await fixture(operation, "waiter");
      const [bar] = await suite.db
        .insert(departments)
        .values({ name: "Bar", tradingName: "Main" })
        .returning();
      await suite.db.run(sql`insert into tip_members (department_id, person_id, starts_on)
      values (${bar!.id}, ${f.target.id}, '2026-12-01')`);
      expect((await change(operation, f)).status).toBe(204);
      expect(await suite.db.all(sql`select ends_before from tip_members`)).toEqual([
        { ends_before: "2026-12-09" },
      ]);
    } finally {
      vi.useRealTimers();
    }
  },
);

it("adds an invitee to chosen tip lists from today only with venue.configure", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-12-10T01:00:00Z"));
    await seedVenue(suite.db, { timeZone: "Europe/Madrid", dayCutover: "05:00" });
    const f = await fixture("email", "waiter");
    const nodeId = await seedNode(suite.db);
    await withTransaction(suite.db, (tx) =>
      new WorkforceBackend().clockIn(tx, {
        nodeId,
        personId: f.target.id,
        offsetMinutes: 60,
        origin: jobOrigin("dashboard"),
        at: "2026-12-09T10:00:00Z",
      }),
    );
    const [bar, deli] = await suite.db
      .insert(departments)
      .values([
        { name: "Bar", tradingName: "Main" },
        { name: "Deli", tradingName: "Main" },
      ])
      .returning();
    await suite.db.run(sql`insert into tip_rules (department_id, starts_on, method)
      values (${bar!.id}, '2026-12-01', 'hours')`);
    const builtIns = await suite.db.select().from(roles);
    const manager = builtIns.find((r) => r.builtInKey === "manager")!;
    const invite = (tipDepartmentIds: unknown) =>
      f.send("/management-api/staff", "POST", {
        displayName: "New starter",
        firstNames: "New",
        lastNames: "Starter",
        email: "new@example.test",
        roleIds: [builtIns.find((r) => r.builtInKey === "staff")!.id],
        tipDepartmentIds,
      });
    await suite.db
      .update(roles)
      .set({ permissions: manager.permissions.filter((p) => p !== "venue.configure") })
      .where(eq(roles.id, manager.id));
    expect(await (await invite([bar!.id])).json()).toMatchObject({
      error: { code: "authorization.not_permitted", params: { permission: "venue.configure" } },
    });
    await suite.db
      .update(roles)
      .set({ permissions: manager.permissions })
      .where(eq(roles.id, manager.id));
    for (const invalid of [null, [1], [bar!.id, deli!.id]]) {
      expect(await (await invite(invalid)).json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "tipDepartmentIds" } },
      });
    }
    const response = await invite([bar!.id]);
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };
    expect(await suite.db.all(sql`select * from tip_members`)).toEqual([
      { department_id: bar!.id, person_id: id, starts_on: "2026-12-09", ends_before: null },
    ]);
  } finally {
    vi.useRealTimers();
  }
});

it.each(["reactivate", "invitation"] as const)(
  "a phone edit opened before %s completion keeps the newly active login",
  async (operation) => {
    const { target, send } = await fixture(operation, "waiter");
    const telephone = "+34 600 000 000";
    const details = {
      displayName: target.displayName,
      firstNames: "Target",
      lastNames: "Person",
      email: target.email,
      telephone,
    };
    const before = await send(`/management-api/staff/${target.id}`, "PUT", {
      ...details,
      telephone: "+34 600 000 001",
    });
    expect(before.status).toBe(204);
    const [unchanged] = await suite.db.select().from(persons).where(eq(persons.id, target.id));
    expect(unchanged).toMatchObject({ status: target.status, telephone: "+34 600 000 001" });
    const login = {
      status: "active" as const,
      pinHash: fixturePinHash("4321"),
      passwordHash: fixturePasswordHash("new login"),
    };
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges(login))
      .where(eq(persons.id, target.id));
    const reply = await send(`/management-api/staff/${target.id}`, "PUT", details);
    expect(reply.status).toBe(204);
    const [saved] = await suite.db.select().from(persons).where(eq(persons.id, target.id));
    expect(saved).toMatchObject({ ...login, telephone });
  },
);
