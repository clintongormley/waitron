import { foldForUniqueness } from "@waitron/db";
import { startManagementSession } from "./management-session.js";
import { hashSessionToken } from "./session-token.js";
import { readPersonAuthority } from "./authority.js";
import { ensureBuiltInRoles, setPersonAccessRoles } from "./roles.js";
import { builtInRoleForTest } from "../test/person-rows.js";
import { eq, sql } from "drizzle-orm";
import {
  CORE_MIGRATIONS,
  activityLog,
  readActivityForPerson,
  outgoingMail,
  roles,
  captureError,
  checkFailed,
  withTransaction,
  recoveryCodes,
  signInChallenges,
  webauthnCredentials,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { seedTaxpayer } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { isAppError } from "@waitron/shared";
import { describe, expect, it } from "vitest";
import {
  clearPersonPin,
  deactivatePerson,
  invitePerson,
  listPersons,
  reactivatePersonForInvitation,
  requireLoginEmail,
  resetPersonLogin,
  updatePersonDetails,
} from "./staff.js";
import { loginWithPin } from "./login.js";
import { loginManager } from "./manager-login.js";
import {
  codeOf,
  openFreshManagementSession as openManagementSession,
  openManagementSession as openUnprovedManagementSession,
  openSession,
  seedPerson,
  seedSessionDevice,
  TOTP_KEY_RING,
} from "../test/fixtures.js";

// Reset per test (the default), deliberately: the last-admin guard counts every admin in the
// database, so admins created by earlier tests would be counted too.
const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
});

function run<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(suite.db, fn);
}

describe("invited person lifecycle", () => {
  it("stores legal and contact details as Pending with no usable PIN", async () => {
    await seedTaxpayer(suite.db);
    const { token } = await openManagementSession(suite.db, "admin");
    const { id } = await run(async (tx) =>
      invitePerson(tx, {
        managementSessionId: token,
        displayName: "  Ada  ",
        firstNames: " Ada ",
        lastNames: " Lovelace ",
        telephone: " +44 7700 900123 ",
        roleIds: [(await ensureBuiltInRoles(tx)).manager],
        email: " ADA@example.com ",
      }),
    );

    const result = await suite.db.execute<{
      display_name: string;
      first_names: string;
      last_names: string;
      telephone: string;
      email: string;
      status: string;
      pin_hash: string | null;
    }>(sql`select display_name, first_names, last_names, telephone, email, status, pin_hash
           from persons where id = ${id}`);
    expect(result.rows).toEqual([
      {
        display_name: "Ada",
        first_names: "Ada",
        last_names: "Lovelace",
        telephone: "+44 7700 900123",
        email: "ada@example.com",
        status: "pending",
        pin_hash: null,
      },
    ]);
  });

  it("records each role an invitation gives without emailing the invited person about them", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const builtIns = await run(ensureBuiltInRoles);
    await run(async (tx) =>
      invitePerson(tx, {
        managementSessionId: token,
        displayName: "Ana",
        firstNames: "Ana",
        lastNames: "Garcia",
        telephone: null,
        roleIds: [builtIns.staff, builtIns.supervisor],
        email: "ana@example.com",
      }),
    );
    expect(
      (await suite.db.select().from(activityLog)).filter(
        (entry) => entry.kind === "access_role.member_added",
      ),
    ).toHaveLength(2);
    expect(await suite.db.select().from(outgoingMail)).toEqual([]);
  });

  it("allows duplicate legal names but rejects duplicate active-or-pending display names", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const base = {
      managementSessionId: token,
      firstNames: "Alex",
      lastNames: "Smith",
      telephone: null,
      roleIds: [(await run(ensureBuiltInRoles)).staff],
    };
    await run((tx) =>
      invitePerson(tx, { ...base, displayName: "Alex", email: "alex.one@example.com" }),
    );
    await run((tx) =>
      invitePerson(tx, { ...base, displayName: "Alex S", email: "alex.two@example.com" }),
    );
    expect(
      await codeOf(() =>
        run((tx) =>
          invitePerson(tx, {
            ...base,
            displayName: " alex ",
            email: "alex.three@example.com",
          }),
        ),
      ),
    ).toBe("person.display_name_taken");
  });

  it("rejects reactivating an inactive account whose display name is now in use", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const inactiveId = await seedPerson(suite.db, "staff", "suspended");
    await suite.db.execute(
      sql`update persons set display_name = 'Shared name', display_name_folded = 'shared name', email = 'old-shared@example.com', email_folded = 'old-shared@example.com' where id = ${inactiveId}`,
    );
    const currentId = await seedPerson(suite.db, "staff");
    await suite.db.execute(
      sql`update persons set display_name = 'Shared name', display_name_folded = 'shared name', email = 'new-shared@example.com', email_folded = 'new-shared@example.com' where id = ${currentId}`,
    );

    expect(
      await codeOf(() =>
        run((tx) =>
          reactivatePersonForInvitation(tx, {
            managementSessionId: token,
            personId: inactiveId,
          }),
        ),
      ),
    ).toBe("person.display_name_taken");
  });

  it("returns the administrative fields without credential material", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const created = await run(async (tx) =>
      invitePerson(tx, {
        managementSessionId: token,
        displayName: "Grace",
        firstNames: "Grace Brewster",
        lastNames: "Hopper",
        telephone: null,
        roleIds: [(await ensureBuiltInRoles(tx)).staff],
        email: "grace@example.com",
      }),
    );
    const roster = await run((tx) => listPersons(tx, { managementSessionId: token }));
    expect(roster.find((person) => person.personId === created.id)).toMatchObject({
      displayName: "Grace",
      firstNames: "Grace Brewster",
      lastNames: "Hopper",
      telephone: null,
      email: "grace@example.com",
      status: "pending",
    });
    expect(JSON.stringify(roster)).not.toContain("pinHash");
  });

  it("does not allow a Pending account through normal password or PIN login", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const created = await run(async (tx) =>
      invitePerson(tx, {
        managementSessionId: token,
        displayName: "Pending login",
        firstNames: "Pending",
        lastNames: "Login",
        telephone: null,
        roleIds: [(await ensureBuiltInRoles(tx)).staff],
        email: "pending-login@example.com",
      }),
    );
    const deviceId = await seedSessionDevice(suite.db);
    expect(
      await codeOf(() =>
        run((tx) => loginWithPin(tx, { deviceId, personId: created.id, pin: "1234" })),
      ),
    ).toBe("pin.invalid");
    expect(
      await codeOf(() =>
        run((tx) =>
          loginManager(tx, {
            email: "pending-login@example.com",
            password: "correct horse",
            totpKeyRing: TOTP_KEY_RING,
          }),
        ),
      ),
    ).toBe("password.invalid");
  });

  it("updates administrative details and access roles while preserving Pending", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const created = await run(async (tx) =>
      invitePerson(tx, {
        managementSessionId: token,
        displayName: "Edit me",
        firstNames: "Edith",
        lastNames: "Old",
        telephone: null,
        roleIds: [(await ensureBuiltInRoles(tx)).staff],
        email: "edit-me@example.com",
      }),
    );
    await run((tx) =>
      updatePersonDetails(tx, {
        managementSessionId: token,
        personId: created.id,
        displayName: "Edie",
        firstNames: "Edith Mary",
        lastNames: "New",
        telephone: "+34 600 000 000",
        email: "edie@example.com",
        status: "pending",
      }),
    );
    const builtIns = await run(ensureBuiltInRoles);
    await run((tx) =>
      setPersonAccessRoles(tx, {
        managementSessionId: token,
        personId: created.id,
        roleIds: [builtIns.supervisor],
        expectedRoleIds: [builtIns.staff],
      }),
    );
    const roster = await run((tx) => listPersons(tx, { managementSessionId: token }));
    expect(roster.find((person) => person.personId === created.id)).toMatchObject({
      displayName: "Edie",
      firstNames: "Edith Mary",
      lastNames: "New",
      telephone: "+34 600 000 000",
      email: "edie@example.com",
      roleIds: [builtIns.supervisor],
      status: "pending",
    });
  });

  it.each(["123", "512 345 678"])("rejects telephone %s on invite and update", async (phone) => {
    await seedTaxpayer(suite.db);
    const { token } = await openManagementSession(suite.db, "admin");
    await expect(
      run(async (tx) =>
        invitePerson(tx, {
          managementSessionId: token,
          displayName: "Bad Phone",
          firstNames: "Bad",
          lastNames: "Phone",
          telephone: phone,
          roleIds: [(await ensureBuiltInRoles(tx)).staff],
          email: "bad-phone@example.com",
        }),
      ),
    ).rejects.toMatchObject({ code: "person.telephone_invalid" });
    const created = await run(async (tx) =>
      invitePerson(tx, {
        managementSessionId: token,
        displayName: "Good Phone",
        firstNames: "Good",
        lastNames: "Phone",
        telephone: null,
        roleIds: [(await ensureBuiltInRoles(tx)).staff],
        email: "good-phone@example.com",
      }),
    );
    const input = {
      managementSessionId: token,
      personId: created.id,
      displayName: "Good Phone",
      firstNames: "Good",
      lastNames: "Phone",
      telephone: phone,
      email: "good-phone@example.com",
      status: "pending" as const,
    };
    await expect(run((tx) => updatePersonDetails(tx, input))).rejects.toMatchObject({
      code: "person.telephone_invalid",
    });
    await suite.db.run(sql`update persons set telephone = ${phone} where id = ${created.id}`);
    await run((tx) => updatePersonDetails(tx, { ...input, firstNames: "Renamed" }));
    expect(
      await suite.db.get(sql`select first_names, telephone from persons where id = ${created.id}`),
    ).toEqual({ first_names: "Renamed", telephone: phone });
  });

  it("does not let the only active admin demote or deactivate themselves", async () => {
    const { personId, token } = await openManagementSession(suite.db, "admin");
    const attempt = (role: "staff" | "admin", status: "active" | "suspended") =>
      withTransaction(suite.db, async (tx) =>
        role === "staff"
          ? setPersonAccessRoles(tx, {
              managementSessionId: token,
              personId,
              roleIds: [(await ensureBuiltInRoles(tx)).staff],
              expectedRoleIds: [(await ensureBuiltInRoles(tx)).admin],
            })
          : updatePersonDetails(tx, {
              managementSessionId: token,
              personId: personId.toUpperCase(),
              displayName: "Owner",
              firstNames: "Only",
              lastNames: "Owner",
              telephone: null,
              email: "only-owner@example.com",
              status,
            }),
      );
    expect(await codeOf(() => attempt("staff", "active"))).toBe("person.last_admin");
    expect(await codeOf(() => attempt("admin", "suspended"))).toBe("person.self_deactivation");
  });

  it("ends dashboard and till sessions when an administrator marks a person inactive", async () => {
    const { token, personId: actorId } = await openManagementSession(suite.db, "admin");
    const target = await openManagementSession(suite.db, "staff");
    await run((tx) =>
      startManagementSession(tx, { personId: target.personId, method: "password" }),
    );
    const deviceId = await seedSessionDevice(suite.db);
    const tillSession = await run((tx) =>
      loginWithPin(tx, { deviceId, personId: target.personId, pin: "1234" }),
    );

    await run((tx) =>
      deactivatePerson(tx, { managementSessionId: token, personId: target.personId }),
    );

    // The COLUMN, not `ended_at is not null`, which answers 0 or 1 on this engine.
    const rows = await suite.db.execute<{ ended_at: string | null }>(
      sql`select ended_at from till_sessions where id = ${tillSession.id}`,
    );
    expect(rows.rows).toEqual([{ ended_at: expect.any(String) }]);
    expect(
      suite.db.all(sql`select id from dashboard_sessions where person_id=${target.personId}`),
    ).toEqual([]);
    const entries = await readActivityForPerson(suite.db, target.personId, {
      kinds: ["dashboard.signed_out"],
    });
    expect(entries).toEqual(
      [1, 2].map(() =>
        expect.objectContaining({
          personId: actorId,
          subjectKind: "person",
          subjectId: target.personId,
          data: { reason: "access_removed" },
        }),
      ),
    );
  });

  it("clears a PIN instead of letting an administrator choose its replacement", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const created = await run(async (tx) =>
      invitePerson(tx, {
        managementSessionId: token,
        displayName: "Reset pin",
        firstNames: "Reset",
        lastNames: "Pin",
        telephone: null,
        roleIds: [(await ensureBuiltInRoles(tx)).staff],
        email: "reset-pin@example.com",
      }),
    );
    await suite.db.execute(sql`update persons set pin_hash = 'old-hash' where id = ${created.id}`);
    await run((tx) => clearPersonPin(tx, { managementSessionId: token, personId: created.id }));
    const row = await suite.db.execute<{ pin_hash: string | null }>(
      sql`select pin_hash from persons where id = ${created.id}`,
    );
    expect(row.rows[0]!.pin_hash).toBeNull();
  });

  it("reset login returns an account to Pending and removes its login credentials", async () => {
    const actor = await openManagementSession(suite.db, "admin");
    const target = await withTransaction(suite.db, async (tx) =>
      invitePerson(tx, {
        managementSessionId: actor.token,
        displayName: "Reset login",
        firstNames: "Reset",
        lastNames: "Login",
        telephone: null,
        roleIds: [(await ensureBuiltInRoles(tx)).manager],
        email: "reset-login@example.com",
      }),
    );
    await suite.db.execute(sql`update persons
      set status = 'active', pin_hash = 'pin', password_hash = 'password', totp_secret = 'totp'
      where id = ${target.id}`);
    await withTransaction(suite.db, (tx) =>
      resetPersonLogin(tx, { managementSessionId: actor.token, personId: target.id }),
    );
    const row = await suite.db.execute<{
      status: string;
      pin_hash: string | null;
      password_hash: string | null;
      totp_secret: string | null;
    }>(
      sql`select status, pin_hash, password_hash, totp_secret from persons where id = ${target.id}`,
    );
    expect(row.rows[0]).toEqual({
      status: "pending",
      pin_hash: null,
      password_hash: null,
      totp_secret: null,
    });
  });

  it("keeps inactive accounts inactive unless the explicit reactivation action is used", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const target = await seedPerson(suite.db, "staff", "suspended");
    expect(
      await codeOf(() =>
        run((tx) => resetPersonLogin(tx, { managementSessionId: token, personId: target })),
      ),
    ).toBe("person.transition_invalid");
    await run((tx) =>
      reactivatePersonForInvitation(tx, { managementSessionId: token, personId: target }),
    );
    const row = await suite.db.execute<{ status: string }>(
      sql`select status from persons where id = ${target}`,
    );
    expect(row.rows[0]).toEqual({ status: "pending" });
  });

  it("does not let a manager promote themselves to admin", async () => {
    const actor = await openManagementSession(suite.db, "manager");
    expect(
      await codeOf(() =>
        run(async (tx) =>
          setPersonAccessRoles(tx, {
            managementSessionId: actor.token,
            personId: actor.personId,
            roleIds: [(await ensureBuiltInRoles(tx)).admin],
            expectedRoleIds: [(await ensureBuiltInRoles(tx)).manager],
          }),
        ),
      ),
    ).toBe("role.not_permitted");
  });
});

async function sessionEndedAt(sessionId: string): Promise<string | null> {
  const rows = await suite.db.execute<{ ended_at: string | null }>(
    sql`select ended_at from till_sessions where id = ${sessionId}`,
  );
  return rows.rows[0]!.ended_at;
}

async function statusOf(personId: string): Promise<string> {
  const rows = await suite.db.execute<{ status: string }>(
    sql`select status from persons where id = ${personId}`,
  );
  return rows.rows[0]!.status;
}

async function seedStaffWithSession(
  email: string,
): Promise<{ personId: string; tillSessionId: string }> {
  const personId = await seedPerson(suite.db, "staff");
  await suite.db.execute(
    sql`update persons set email = ${email}, email_folded = ${foldForUniqueness(email)} where id = ${personId}`,
  );
  const deviceId = await seedSessionDevice(suite.db);
  const tillSessionId = await openSession(suite.db, deviceId, personId);
  return { personId, tillSessionId };
}

function details(
  token: string,
  personId: string,
  overrides: Partial<Parameters<typeof updatePersonDetails>[1]> = {},
): Parameters<typeof updatePersonDetails>[1] {
  return {
    managementSessionId: token,
    personId,
    displayName: "Edited",
    firstNames: "Edited",
    lastNames: "Person",
    telephone: null,
    email: "edited@example.com",
    status: "active",
    ...overrides,
  };
}

const MISSING_ID = "00000000-0000-4000-8000-000000000000";

describe("updatePersonDetails refusals and side effects", () => {
  it("saves or clears a person's locale atomically while absent locale keeps the saved choice", async () => {
    await openManagementSession(suite.db, "admin");
    const { token } = await openUnprovedManagementSession(suite.db, "manager");
    const target = await seedPerson(suite.db, "staff");
    await suite.db.execute(
      sql`update persons set email = 'kept@example.com', email_folded = 'kept@example.com' where id = ${target}`,
    );
    const listed = async () =>
      (await run((tx) => listPersons(tx, { managementSessionId: token }))).find(
        (p) => p.personId === target,
      )!;
    expect((await listed()).locale).toBeNull();
    await run((tx) =>
      updatePersonDetails(
        tx,
        details(token, target, { email: "kept@example.com", locale: "es-ES" }),
      ),
    );
    expect((await listed()).locale).toBe("es-ES");
    await run((tx) =>
      updatePersonDetails(
        tx,
        details(token, target, { email: "kept@example.com", displayName: "Renamed" }),
      ),
    );
    expect((await listed()).locale).toBe("es-ES");
    await expect(
      run((tx) =>
        updatePersonDetails(
          tx,
          details(token, target, {
            email: "kept@example.com",
            displayName: "Rejected name",
            locale: "xx-XX",
          }),
        ),
      ),
    ).rejects.toMatchObject({ code: "locale.unsupported" });
    expect(await listed()).toMatchObject({ displayName: "Renamed", locale: "es-ES" });
    await run((tx) =>
      updatePersonDetails(tx, details(token, target, { email: "kept@example.com", locale: null })),
    );
    expect((await listed()).locale).toBeNull();
  });

  it.each(["email", "role", "status"] as const)(
    "requires proof for a changed %s but permits contact edits",
    async (field) => {
      const { token } = await openUnprovedManagementSession(suite.db, "admin");
      const target = await seedPerson(suite.db, "staff");
      await suite.db.execute(
        sql`update persons set email = 'kept@example.com', email_folded = 'kept@example.com' where id = ${target}`,
      );
      const before = (await suite.db.execute(sql`select * from persons where id = ${target}`)).rows;
      const input = details(token, target, {
        email: field === "email" ? "new@example.com" : "kept@example.com",
        status: field === "status" ? "suspended" : "active",
      });
      await expect(
        run(async (tx) =>
          field === "role"
            ? setPersonAccessRoles(tx, {
                managementSessionId: token,
                personId: target,
                roleIds: [(await ensureBuiltInRoles(tx)).supervisor],
                expectedRoleIds: (await readPersonAuthority(tx, target)).roleIds,
              })
            : updatePersonDetails(tx, input),
        ),
      ).rejects.toMatchObject({
        code: "management_session.proof_required",
      });
      expect(
        (await suite.db.execute(sql`select * from persons where id = ${target}`)).rows,
      ).toEqual(before);
      await run((tx) =>
        updatePersonDetails(tx, details(token, target, { email: " KEPT@example.com " })),
      );
      const saved = (
        await suite.db.execute(sql`select display_name, email from persons where id = ${target}`)
      ).rows;
      expect(saved).toEqual([{ display_name: "Edited", email: "kept@example.com" }]);
    },
  );

  it("refuses an edit to a person who does not exist", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    await expect(
      run((tx) => updatePersonDetails(tx, details(token, MISSING_ID))),
    ).rejects.toMatchObject({ code: "person.not_found", params: { personId: MISSING_ID } });
  });

  it("refuses to move a Pending account straight to Active", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const target = await seedPerson(suite.db, "staff", "pending");
    expect(
      await codeOf(() =>
        run((tx) => updatePersonDetails(tx, details(token, target, { status: "active" }))),
      ),
    ).toBe("person.transition_invalid");
    expect(await statusOf(target)).toBe("pending");
  });

  it("keeps the email-verified stamp when the address is unchanged", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const { personId } = await seedStaffWithSession("kept@example.com");
    await suite.db.execute(
      sql`update persons set email_verified_at = '2026-09-01T00:00:00.000Z' where id = ${personId}`,
    );
    await run((tx) =>
      updatePersonDetails(tx, details(token, personId, { email: "kept@example.com" })),
    );
    const rows = await suite.db.execute<{ email_verified_at: string | null }>(
      sql`select email_verified_at from persons where id = ${personId}`,
    );
    expect(rows.rows).toEqual([{ email_verified_at: "2026-09-01T00:00:00.000Z" }]);
  });

  it("leaves the person's sessions open when neither the address nor the status changes", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const { personId, tillSessionId } = await seedStaffWithSession("same@example.com");
    await run((tx) =>
      updatePersonDetails(
        tx,
        details(token, personId, { displayName: "Renamed", email: "same@example.com" }),
      ),
    );
    expect(await sessionEndedAt(tillSessionId)).toBeNull();
  });

  it("ends the person's sessions when only the status changes", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const { personId, tillSessionId } = await seedStaffWithSession("same@example.com");
    await run((tx) =>
      updatePersonDetails(
        tx,
        details(token, personId, { email: "same@example.com", status: "suspended" }),
      ),
    );
    expect(await sessionEndedAt(tillSessionId)).toEqual(expect.any(String));
  });

  it("lets a manager edit an admin's non-login details when sign-in details stay the same", async () => {
    const { token } = await openManagementSession(suite.db, "manager");
    const admin = await seedPerson(suite.db, "admin");
    await suite.db.execute(
      sql`update persons set email = ${details(token, admin).email}, email_folded = ${foldForUniqueness(details(token, admin).email)}, password_hash = 'admin-password' where id = ${admin}`,
    );
    await run((tx) =>
      updatePersonDetails(
        tx,
        details(token, admin, { displayName: "Only admin", status: "active" }),
      ),
    );
    const rows = await suite.db.execute<{
      display_name: string;
      role: string | null;
      status: string;
    }>(sql`select display_name, status from persons where id = ${admin}`);
    for (const person of rows.rows) person.role = await builtInRoleForTest(suite.db, admin);
    expect(rows.rows).toEqual([{ display_name: "Only admin", role: "admin", status: "active" }]);
  });
});

describe("deactivatePerson refusals", () => {
  it("refuses a person who does not exist", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    await expect(
      run((tx) => deactivatePerson(tx, { managementSessionId: token, personId: MISSING_ID })),
    ).rejects.toMatchObject({ code: "person.not_found", params: { personId: MISSING_ID } });
  });

  it("refuses to let a manager deactivate themselves, whatever the case of the id", async () => {
    const { token, personId } = await openManagementSession(suite.db, "manager");
    expect(
      await codeOf(() =>
        run((tx) =>
          deactivatePerson(tx, {
            managementSessionId: token,
            personId: personId.toUpperCase(),
          }),
        ),
      ),
    ).toBe("person.self_deactivation");
    expect(await statusOf(personId)).toBe("active");
  });

  it("refuses to let an admin deactivate themselves while another active admin remains", async () => {
    const { token, personId } = await openManagementSession(suite.db, "admin");
    await seedPerson(suite.db, "admin");
    expect(
      await codeOf(() =>
        run((tx) => deactivatePerson(tx, { managementSessionId: token, personId })),
      ),
    ).toBe("person.self_deactivation");
    expect(await statusOf(personId)).toBe("active");
  });

  it("deactivates another person whose id arrived in upper case", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const target = await seedPerson(suite.db, "staff");
    await seedSignInDetails(target, "upper-case@example.com");
    await run((tx) =>
      deactivatePerson(tx, { managementSessionId: token, personId: target.toUpperCase() }),
    );
    expect(await signInDetailsOf(target)).toEqual(
      withClearedSignInFactors("suspended", VERIFIED_AT),
    );
  });

  it("refuses a staff actor with authorization.not_permitted, leaving the person active", async () => {
    const { token } = await openManagementSession(suite.db, "staff");
    const target = await seedPerson(suite.db, "staff");
    expect(
      await codeOf(() =>
        run((tx) => deactivatePerson(tx, { managementSessionId: token, personId: target })),
      ),
    ).toBe("authorization.not_permitted");
    expect(await statusOf(target)).toBe("active");
  });

  it("refuses a Manager holding person.admin before considering the last Admin", async () => {
    const { token } = await openManagementSession(suite.db, "manager");
    const admin = await seedPerson(suite.db, "admin");
    await suite.db
      .update(roles)
      .set({ permissions: ["person.manage", "person.admin"] })
      .where(eq(roles.builtInKey, "manager"));
    expect(
      await codeOf(() =>
        run((tx) => deactivatePerson(tx, { managementSessionId: token, personId: admin })),
      ),
    ).toBe("person.holds_more");
    expect(await statusOf(admin)).toBe("active");
  });

  it("deactivates an admin while another active admin remains", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const admin = await seedPerson(suite.db, "admin");
    await run((tx) => deactivatePerson(tx, { managementSessionId: token, personId: admin }));
    expect(await statusOf(admin)).toBe("suspended");
  });

  it("leaves an already inactive account inactive and its sessions as they were", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const { personId, tillSessionId } = await seedStaffWithSession("inactive@example.com");
    await suite.db.execute(sql`update persons set status = 'suspended' where id = ${personId}`);
    await run((tx) => deactivatePerson(tx, { managementSessionId: token, personId }));
    expect(await statusOf(personId)).toBe("suspended");
    expect(await sessionEndedAt(tillSessionId)).toBeNull();
  });
});

describe("clearPersonPin refusals", () => {
  it("refuses a person who does not exist", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    await expect(
      run((tx) => clearPersonPin(tx, { managementSessionId: token, personId: MISSING_ID })),
    ).rejects.toMatchObject({ code: "person.not_found", params: { personId: MISSING_ID } });
  });
});

describe("resetPersonLogin refusals", () => {
  it("refuses a person who does not exist", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    await expect(
      run((tx) => resetPersonLogin(tx, { managementSessionId: token, personId: MISSING_ID })),
    ).rejects.toMatchObject({ code: "person.not_found", params: { personId: MISSING_ID } });
  });

  it("refuses to reset the only active admin", async () => {
    const { token, personId: admin } = await openManagementSession(suite.db, "admin");
    expect(
      await codeOf(() =>
        run((tx) => resetPersonLogin(tx, { managementSessionId: token, personId: admin })),
      ),
    ).toBe("person.last_admin");
    expect(await statusOf(admin)).toBe("active");
  });

  it("resets an admin while another active admin remains", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const admin = await seedPerson(suite.db, "admin");
    await run((tx) => resetPersonLogin(tx, { managementSessionId: token, personId: admin }));
    expect(await statusOf(admin)).toBe("pending");
  });
});

describe("reactivatePersonForInvitation refusals", () => {
  it("refuses a person who does not exist", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    await expect(
      run((tx) =>
        reactivatePersonForInvitation(tx, { managementSessionId: token, personId: MISSING_ID }),
      ),
    ).rejects.toMatchObject({ code: "person.not_found", params: { personId: MISSING_ID } });
  });

  it("refuses an account that is not inactive", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const target = await seedPerson(suite.db, "staff");
    expect(
      await codeOf(() =>
        run((tx) =>
          reactivatePersonForInvitation(tx, { managementSessionId: token, personId: target }),
        ),
      ),
    ).toBe("person.transition_invalid");
    expect(await statusOf(target)).toBe("active");
  });
});

describe("requireLoginEmail", () => {
  it("refuses a person with no login email, and passes one with an email or no row", async () => {
    const withoutEmail = await seedPerson(suite.db, "staff", "suspended");
    const withEmail = await seedPerson(suite.db, "staff", "suspended");
    await suite.db.run(
      sql`update persons set email = 'kept@example.com', email_folded = 'kept@example.com'
          where id = ${withEmail}`,
    );
    const activeWithoutEmail = await seedPerson(suite.db, "staff", "active");
    await expect(
      run((tx) => requireLoginEmail(tx, { personId: withoutEmail, change: "reactivate" })),
    ).rejects.toMatchObject({ code: "person.email_missing", params: { personId: withoutEmail } });
    await expect(
      run((tx) => requireLoginEmail(tx, { personId: activeWithoutEmail, change: "reset-login" })),
    ).rejects.toMatchObject({
      code: "person.email_missing",
      params: { personId: activeWithoutEmail },
    });
    await expect(
      run((tx) => requireLoginEmail(tx, { personId: withEmail, change: "reactivate" })),
    ).resolves.toBeUndefined();
    await expect(
      run((tx) => requireLoginEmail(tx, { personId: MISSING_ID, change: "reset-login" })),
    ).resolves.toBeUndefined();
  });

  it("refuses the change itself before the missing email", async () => {
    const suspended = await seedPerson(suite.db, "staff", "suspended");
    const active = await seedPerson(suite.db, "staff", "active");
    await expect(
      run((tx) => requireLoginEmail(tx, { personId: suspended, change: "reset-login" })),
    ).rejects.toMatchObject({ code: "person.transition_invalid" });

    const [returned] = await suite.db.all<{ display_name: string }>(
      sql`select display_name from persons where id = ${suspended}`,
    );
    await suite.db.run(
      sql`update persons set display_name = ${returned!.display_name},
            display_name_folded = ${foldForUniqueness(returned!.display_name)}
          where id = ${active}`,
    );
    await expect(
      run((tx) => requireLoginEmail(tx, { personId: suspended, change: "reactivate" })),
    ).rejects.toMatchObject({
      code: "person.display_name_taken",
      params: { displayName: returned!.display_name },
    });
  });
});

describe("invitePerson required text", () => {
  it.each(["displayName", "firstNames", "lastNames"] as const)(
    "refuses a blank %s, naming the field",
    async (field) => {
      const { token } = await openManagementSession(suite.db, "admin");
      await expect(
        run(async (tx) =>
          invitePerson(tx, {
            managementSessionId: token,
            displayName: "Blank",
            firstNames: "Blank",
            lastNames: "Field",
            telephone: null,
            roleIds: [(await ensureBuiltInRoles(tx)).staff],
            email: "blank@example.com",
            [field]: "   ",
          }),
        ),
      ).rejects.toMatchObject({ code: "profile.invalid", params: { field } });
    },
  );
});

/**
 * A row that lands between a write path's availability pre-check and its write. No second writer
 * can land in that gap for real, so a `before` trigger on `persons` plants it. The trigger text is
 * constant: SQLite binds no value inside a trigger body. It is dropped in `finally` because the
 * per-test reset recreates only the triggers the migrations installed.
 */
const PLANT_RACER = {
  insert: "before insert",
  update: "before update",
} as const;

async function withRacerPlanted<T>(
  event: keyof typeof PLANT_RACER,
  fn: () => Promise<T>,
): Promise<T> {
  await suite.db.execute(
    sql.raw(`create trigger tmp_plant_racer ${PLANT_RACER[event]} on persons
      when new.id <> 'racer' and not exists (select 1 from persons where id = 'racer')
      begin
        insert into persons
          (id, display_name, display_name_folded, email, email_folded, status, created_at)
        values
          ('racer', 'Racer', 'racer', 'racer@example.com', 'racer@example.com', 'active',
           '2026-09-23T00:00:00.000Z');
      end`),
  );
  try {
    return await fn();
  } finally {
    await suite.db.execute(sql`drop trigger tmp_plant_racer`);
  }
}

async function personCount(): Promise<number> {
  const rows = await suite.db.execute<{ n: number }>(sql`select count(*) as n from persons`);
  return rows.rows[0]!.n;
}

describe("a colliding row that lands after the pre-check", () => {
  it("invitePerson reports a display-name collision as person.display_name_taken", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const before = await personCount();
    await expect(
      withRacerPlanted("insert", () =>
        run(async (tx) =>
          invitePerson(tx, {
            managementSessionId: token,
            displayName: "Racer",
            firstNames: "Late",
            lastNames: "Comer",
            telephone: null,
            roleIds: [(await ensureBuiltInRoles(tx)).staff],
            email: "late@example.com",
          }),
        ),
      ),
    ).rejects.toMatchObject({
      code: "person.display_name_taken",
      params: { displayName: "Racer" },
    });
    expect(await personCount()).toBe(before);
  });

  it("invitePerson reports a login-email collision as person.email_taken", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    await expect(
      withRacerPlanted("insert", () =>
        run(async (tx) =>
          invitePerson(tx, {
            managementSessionId: token,
            displayName: "Late comer",
            firstNames: "Late",
            lastNames: "Comer",
            telephone: null,
            roleIds: [(await ensureBuiltInRoles(tx)).staff],
            email: " Racer@Example.com ",
          }),
        ),
      ),
    ).rejects.toMatchObject({ code: "person.email_taken", params: { email: "racer@example.com" } });
  });

  it("invitePerson passes a refusal that is not a collision through untranslated", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const error = await captureError(() =>
      run(async (tx) =>
        invitePerson(tx, {
          managementSessionId: token,
          displayName: "\0",
          firstNames: "Bad",
          lastNames: "Role",
          telephone: null,
          roleIds: [(await ensureBuiltInRoles(tx)).staff],
          email: "bad-role@example.com",
        }),
      ),
    );
    expect(isAppError(error)).toBe(false);
    expect(checkFailed(error, "persons_display_name_ck")).toBe(true);
  });

  it("updatePersonDetails reports a display-name collision as person.display_name_taken", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const { personId } = await seedStaffWithSession("editing@example.com");
    await expect(
      withRacerPlanted("update", () =>
        run((tx) =>
          updatePersonDetails(
            tx,
            details(token, personId, { displayName: "Racer", email: "editing@example.com" }),
          ),
        ),
      ),
    ).rejects.toMatchObject({
      code: "person.display_name_taken",
      params: { displayName: "Racer" },
    });
  });

  it("reactivatePersonForInvitation reports a display-name collision as person.display_name_taken", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const target = await seedPerson(suite.db, "staff", "suspended");
    await suite.db.execute(
      sql`update persons set display_name = 'Racer', display_name_folded = 'racer' where id = ${target}`,
    );
    await expect(
      withRacerPlanted("update", () =>
        run((tx) =>
          reactivatePersonForInvitation(tx, { managementSessionId: token, personId: target }),
        ),
      ),
    ).rejects.toMatchObject({
      code: "person.display_name_taken",
      params: { displayName: "Racer" },
    });
    expect(await statusOf(target)).toBe("suspended");
  });
});

const VERIFIED_AT = "2026-09-01T00:00:00.000Z";

async function seedSignInDetails(personId: string, email: string): Promise<void> {
  await suite.db.execute(sql`update persons
    set pin_hash = 'pin', password_hash = 'password', totp_secret = 'totp',
        google_subject = ${`google-${personId}`}, email = ${email}, email_folded = ${foldForUniqueness(email)},
        email_verified_at = ${VERIFIED_AT}
    where id = ${personId}`);
  await suite.db.insert(webauthnCredentials).values({
    personId,
    credentialId: `cred-${personId}`,
    publicKey: "public-key",
  });
  await suite.db.insert(recoveryCodes).values({ personId, codeHash: "a".repeat(64) });
  await suite.db.insert(signInChallenges).values({
    kind: "totp_enrolment",
    createdAt: "2026-11-16T12:00:00.000Z",
    personId,
    encryptedSecret: "enrolment",
    expiresAt: "2099-01-01T00:00:00.000Z",
  });
  await suite.db.insert(signInChallenges).values({
    personId,
    challenge: "challenge",
    kind: "passkey_registration",
    createdAt: "2026-11-16T12:00:00.000Z",
    expiresAt: "2099-01-01T00:00:00.000Z",
  });
  await suite.db.insert(signInChallenges).values({
    kind: "google_link",
    personId,
    stateHash: hashSessionToken(personId),
    nonce: "nonce",
    verifier: "verifier",
    createdAt: "2026-11-16T12:00:00.000Z",
    expiresAt: "2099-01-01T00:00:00.000Z",
  });
}

async function signInDetailsOf(personId: string): Promise<unknown> {
  const columns = await suite.db.execute<Record<string, string | null>>(
    sql`select status, pin_hash, password_hash, totp_secret, google_subject, email_verified_at
        from persons where id = ${personId}`,
  );
  const counts = await suite.db.execute<Record<string, number>>(sql`select
      (select count(*) from webauthn_credentials where person_id = ${personId}) as passkeys,
      (select count(*) from recovery_codes where person_id = ${personId}) as recovery_codes,
      (select count(*) from sign_in_challenges where kind = 'totp_enrolment' and person_id = ${personId}) as totp_setups,
      (select count(*) from sign_in_challenges where kind in ('passkey_registration','passkey_login','passkey_check') and person_id = ${personId}) as challenges,
      (select count(*) from sign_in_challenges where kind='google_link' and person_id=${personId}) as pending_google_links`);
  return { ...columns.rows[0], ...counts.rows[0] };
}

function withClearedSignInFactors(status: string, emailVerifiedAt: string | null): unknown {
  return {
    status,
    pin_hash: null,
    password_hash: null,
    totp_secret: null,
    google_subject: null,
    email_verified_at: emailVerifiedAt,
    passkeys: 0,
    recovery_codes: 0,
    totp_setups: 0,
    challenges: 0,
    // Pending Google links survive factor cleanup (pp2 plan, Task 2).
    pending_google_links: 1,
  };
}

function withEverySignInDetail(personId: string, status: string): unknown {
  return {
    status,
    pin_hash: "pin",
    password_hash: "password",
    totp_secret: "totp",
    google_subject: `google-${personId}`,
    email_verified_at: VERIFIED_AT,
    passkeys: 1,
    recovery_codes: 1,
    totp_setups: 1,
    challenges: 1,
    pending_google_links: 1,
  };
}

describe("disabling a person clears their sign-in factors", () => {
  async function seedPair(
    targetStatus: "active" | "suspended",
  ): Promise<{ token: string; target: string; bystander: string }> {
    const { token } = await openManagementSession(suite.db, "admin");
    const target = await seedPerson(suite.db, "staff", targetStatus);
    const bystander = await seedPerson(suite.db, "staff");
    await seedSignInDetails(target, "target@example.com");
    await seedSignInDetails(bystander, "bystander@example.com");
    return { token, target, bystander };
  }

  const disable = {
    "the Disable action": (token: string, personId: string) =>
      run((tx) => deactivatePerson(tx, { managementSessionId: token, personId })),
    "sending an explicit suspended status": (token: string, personId: string) =>
      run((tx) =>
        updatePersonDetails(
          tx,
          details(token, personId, { email: "target@example.com", status: "suspended" }),
        ),
      ),
  };

  for (const [name, act] of Object.entries(disable)) {
    it(`${name} clears an active person's sign-in factors and nobody else's`, async () => {
      const { token, target, bystander } = await seedPair("active");
      await act(token, target);
      expect(await signInDetailsOf(target)).toEqual(
        withClearedSignInFactors("suspended", VERIFIED_AT),
      );
      expect(await signInDetailsOf(bystander)).toEqual(withEverySignInDetail(bystander, "active"));
    });
  }

  it("the Disable action deletes the sign-in details an already inactive person still holds", async () => {
    const { token, target, bystander } = await seedPair("suspended");
    await disable["the Disable action"](token, target);
    expect(await signInDetailsOf(target)).toEqual(
      withClearedSignInFactors("suspended", VERIFIED_AT),
    );
    expect(await signInDetailsOf(bystander)).toEqual(withEverySignInDetail(bystander, "active"));
  });

  it("sending suspended again for an already inactive person keeps their sign-in details, because only the change into inactive or the Disable action deletes them", async () => {
    const { token, target } = await seedPair("suspended");
    await disable["sending an explicit suspended status"](token, target);
    expect(await signInDetailsOf(target)).toEqual(withEverySignInDetail(target, "suspended"));
  });

  it("re-enabling deletes the sign-in details an inactive person still holds", async () => {
    const { token, target, bystander } = await seedPair("suspended");
    await run((tx) =>
      reactivatePersonForInvitation(tx, { managementSessionId: token, personId: target }),
    );
    expect(await signInDetailsOf(target)).toEqual(withClearedSignInFactors("pending", null));
    expect(await signInDetailsOf(bystander)).toEqual(withEverySignInDetail(bystander, "active"));
  });

  it("reset login clears sign-in factors and keeps its pending Google link", async () => {
    const { token, target, bystander } = await seedPair("active");
    await run((tx) => resetPersonLogin(tx, { managementSessionId: token, personId: target }));
    expect(await signInDetailsOf(target)).toEqual(withClearedSignInFactors("pending", null));
    expect(await signInDetailsOf(bystander)).toEqual(withEverySignInDetail(bystander, "active"));
  });
});
