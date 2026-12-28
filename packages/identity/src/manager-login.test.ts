import { scrypt, timingSafeEqual } from "node:crypto";
import { verifySync } from "otplib";
import {
  checkTemporaryPassword,
  completeDashboardPasswordReset,
  completeInvitationByCode,
  issueAccountAction,
} from "./account-action.js";
import { replaceRecoveryCodes } from "./mfa.js";
import { withOutsideDashboard } from "./management-session.js";
import { sealText } from "@waitron/credentials";
import { CORE_MIGRATIONS, withTransaction, dashboardSessions, persons } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { isUuid } from "@waitron/shared";
import { generateSecret, generateSync } from "otplib";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  codeOf,
  refusalOf,
  seedManager,
  seedPerson,
  seedPersonWithPassword,
  TOTP_KEY_RING,
} from "../test/fixtures.js";
import {
  authorizeManager,
  loginOutsideManager,
  checkManagerPassword,
  loginManager,
  loginManagerById,
  personIdForLoginEmail,
} from "./manager-login.js";
import { verifyPassword } from "./verify-password.js";

import { hashSessionToken } from "./session-token.js";

// Spy on verifyPassword while delegating to the real KDF, so the timing-equalization KDF runs are
// observable.
vi.mock("./verify-password.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./verify-password.js")>();
  return { ...actual, verifyPassword: vi.fn(actual.verifyPassword) };
});

vi.mock("node:crypto", async (original) => {
  const crypto = await original<typeof import("node:crypto")>();
  return {
    ...crypto,
    scrypt: vi.fn(crypto.scrypt),
    timingSafeEqual: vi.fn(crypto.timingSafeEqual),
  };
});
vi.mock("otplib", async (original) => {
  const otp = await original<typeof import("otplib")>();
  return { ...otp, verifySync: vi.fn(otp.verifySync) };
});

async function checkedWork<T>(attempt: () => Promise<T>) {
  vi.mocked(scrypt).mockClear();
  vi.mocked(verifySync).mockClear();
  vi.mocked(timingSafeEqual).mockClear();
  const result = await attempt();
  expect(scrypt).toHaveBeenCalledTimes(1);
  expect(verifySync).toHaveBeenCalledTimes(1);
  // Recovery hashes are compared as 64 hex characters, password and reset digests as raw bytes.
  expect(vi.mocked(timingSafeEqual).mock.calls.filter(([a]) => a.byteLength === 64)).toHaveLength(
    10,
  );
  return result;
}

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS],
});
// `Promise<T> | T`: `tx.execute` is synchronous on this engine and a `Promise<T>`-only parameter
// refuses it.
const run = <T>(fn: (tx: Transaction) => Promise<T> | T): Promise<T> =>
  withTransaction(suite.db, fn);

describe("personIdForLoginEmail", () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it("answers an active account's id, however the address is spelled, with no password hash", async () => {
    const personId = await seedManager(suite.db, { email: "lookup-active@x.com" });
    vi.mocked(verifyPassword).mockClear();
    expect(await personIdForLoginEmail(suite.db, "  LOOKUP-Active@x.com ")).toBe(personId);
    expect(verifyPassword).not.toHaveBeenCalled();
  });

  it("answers one id for an unknown address, with no password hash", async () => {
    vi.mocked(verifyPassword).mockClear();
    const first = await personIdForLoginEmail(suite.db, "lookup-nobody@x.com");
    const second = await personIdForLoginEmail(suite.db, "lookup-nobody@x.com");
    expect(first).toMatch(UUID);
    expect(isUuid(first)).toBe(true);
    expect(second).toBe(first);
    expect(verifyPassword).not.toHaveBeenCalled();
  });

  it("answers two ids for two unknown addresses, including two a case fold keeps apart", async () => {
    const answers = await Promise.all(
      ["lookup-nobody-a@x.com", "lookup-nobody-b@x.com", "lopez@x.com", "l\u00f3pez@x.com"].map(
        (email) => personIdForLoginEmail(suite.db, email),
      ),
    );
    expect(new Set(answers).size).toBe(answers.length);
  });

  it("treats the spellings the account lookup treats as one address as one unknown address", async () => {
    const spellings = (local: string) => [
      `${local}-\u00e9@x.com`,
      `${local}-\u00c9@X.COM`,
      `${local}-e\u0301@x.com`,
      `  ${local.toUpperCase()}-\u00e9@x.com\t`,
    ];
    const personId = await seedManager(suite.db, { email: "lookup-spelled-\u00e9@x.com" });
    for (const spelling of spellings("lookup-spelled")) {
      expect(await personIdForLoginEmail(suite.db, spelling), spelling).toBe(personId);
    }
    const [first, ...rest] = spellings("lookup-unknown-spelled");
    const id = await personIdForLoginEmail(suite.db, first as string);
    for (const spelling of rest) {
      expect(await personIdForLoginEmail(suite.db, spelling), spelling).toBe(id);
    }
  });

  it("answers an id no person holds, which signs nobody in", async () => {
    const id = await personIdForLoginEmail(suite.db, "lookup-nobody-signs-in@x.com");
    expect(await suite.db.select().from(persons).where(eq(persons.id, id))).toEqual([]);
    expect(
      await refusalOf(() =>
        run((tx) =>
          loginManagerById(tx, {
            personId: id,
            password: "correct horse",
            totpKeyRing: TOTP_KEY_RING,
          }),
        ),
      ),
    ).toEqual({ code: "password.invalid", params: {}, reason: "unknown_account" });
  });

  it("derives an unknown address's id under a key of this process, so another process answers another id", async () => {
    const here = await personIdForLoginEmail(suite.db, "lookup-other-process@x.com");
    vi.resetModules();
    const another = await import("./manager-login.js");
    expect(another.personIdForLoginEmail).not.toBe(personIdForLoginEmail);
    const there = await another.personIdForLoginEmail(suite.db, "lookup-other-process@x.com");
    expect(there).toMatch(UUID);
    expect(there).not.toBe(here);
  });

  it("answers a suspended account as it answers an unknown address, never that account's id", async () => {
    const personId = await seedManager(suite.db, {
      email: "lookup-suspended@x.com",
      status: "suspended",
    });
    const answer = await personIdForLoginEmail(suite.db, "lookup-suspended@x.com");
    expect(answer).toMatch(UUID);
    expect(answer).not.toBe(personId);
    expect(await personIdForLoginEmail(suite.db, "LOOKUP-suspended@x.com")).toBe(answer);
  });
});

describe("loginManager", () => {
  it("logs in with a correct email + password (no TOTP enrolled)", async () => {
    const personId = await seedManager(suite.db, { email: "owner-basic@x.com" });
    const session = await run((tx) =>
      loginManager(tx, {
        email: "owner-basic@x.com",
        password: "correct horse",
        totpKeyRing: TOTP_KEY_RING,
      }),
    );
    expect(session.personId).toBe(personId);
  });
  it("logs in case-insensitively (email normalised before lookup)", async () => {
    const personId = await seedManager(suite.db, { email: "owner-ci@x.com" });
    const session = await run((tx) =>
      loginManager(tx, {
        email: "  OWNER-CI@X.com  ",
        password: "correct horse",
        totpKeyRing: TOTP_KEY_RING,
      }),
    );
    expect(session.personId).toBe(personId);
  });
  it("throws password.invalid for an unknown email (no enumeration)", async () => {
    await seedManager(suite.db, { email: "owner-known@x.com" });
    const code = await run((tx) =>
      codeOf(() =>
        loginManager(tx, {
          email: "ghost@x.com",
          password: "correct horse",
          totpKeyRing: TOTP_KEY_RING,
        }),
      ),
    );
    expect(code).toBe("password.invalid");
  });
  it("runs the password KDF on an unknown email (timing equalization, no oracle)", async () => {
    const spy = vi.mocked(verifyPassword);
    spy.mockClear();
    await seedManager(suite.db, { email: "owner-timing@x.com" });
    const code = await run((tx) =>
      codeOf(() =>
        loginManager(tx, {
          email: "nobody-timing@x.com",
          password: "some password",
          totpKeyRing: TOTP_KEY_RING,
        }),
      ),
    );
    expect(code).toBe("password.invalid");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith("some password", expect.any(String));
  });
  it("rejects a wrong password with password.invalid", async () => {
    await seedManager(suite.db, { email: "owner-wrongpw@x.com" });
    const code = await run((tx) =>
      codeOf(() =>
        loginManager(tx, {
          email: "owner-wrongpw@x.com",
          password: "wrong",
          totpKeyRing: TOTP_KEY_RING,
        }),
      ),
    );
    expect(code).toBe("password.invalid");
  });
  it("rejects password.invalid when no password is set, and still runs one KDF", async () => {
    // A till-only person with an email but a null password_hash.
    const personId = await seedPerson(suite.db, "manager");
    await run((tx) =>
      tx.execute(
        sql`update persons set email = 'owner-nopw@x.com', email_folded = 'owner-nopw@x.com' where id = ${personId}`,
      ),
    );
    const spy = vi.mocked(verifyPassword);
    spy.mockClear();
    const code = await run((tx) =>
      codeOf(() =>
        loginManager(tx, {
          email: "owner-nopw@x.com",
          password: "anything",
          totpKeyRing: TOTP_KEY_RING,
        }),
      ),
    );
    expect(code).toBe("password.invalid");
    expect(spy).toHaveBeenCalledTimes(1);
  });
  it("makes a pending account pay for one KDF and return the generic password failure", async () => {
    const personId = await seedPerson(suite.db, "manager");
    await run((tx) =>
      tx.execute(
        sql`update persons set email = 'owner-pending@x.com', email_folded = 'owner-pending@x.com', status = 'pending' where id = ${personId}`,
      ),
    );
    const spy = vi.mocked(verifyPassword);
    spy.mockClear();
    const code = await run((tx) =>
      codeOf(() =>
        loginManager(tx, {
          email: "owner-pending@x.com",
          password: "anything",
          totpKeyRing: TOTP_KEY_RING,
        }),
      ),
    );
    expect(code).toBe("password.invalid");
    expect(spy).toHaveBeenCalledTimes(1);
  });
  it("requires a valid TOTP when one is enrolled", async () => {
    const personId = await seedManager(suite.db, { email: "owner-totp@x.com" });
    const secret = generateSecret();
    const totpKeyRing = { current: { version: 1, key: Buffer.alloc(32, 8) } };
    await run((tx) =>
      tx.execute(
        sql`update persons set totp_secret = ${sealText({ current: totpKeyRing.current }, "totp", secret)} where id = ${personId}`,
      ),
    );
    const missing = await run((tx) =>
      codeOf(() =>
        loginManager(tx, {
          email: "owner-totp@x.com",
          password: "correct horse",
          totpKeyRing,
        }),
      ),
    );
    expect(missing).toBe("totp.required");
    const session = await run((tx) =>
      loginManager(tx, {
        email: "owner-totp@x.com",
        password: "correct horse",
        totp: generateSync({ secret }),
        totpKeyRing,
      }),
    );
    expect(session.personId).toBe(personId);
  });
  it("makes a suspended email login indistinguishable from a wrong password", async () => {
    await seedManager(suite.db, { email: "owner-suspended@x.com", status: "suspended" });
    const spy = vi.mocked(verifyPassword);
    spy.mockClear();
    const code = await run((tx) =>
      codeOf(() =>
        loginManager(tx, {
          email: "owner-suspended@x.com",
          password: "correct horse",
          totpKeyRing: TOTP_KEY_RING,
        }),
      ),
    );
    expect(code).toBe("password.invalid");
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("the manager logins' timing equalization", () => {
  // A refusal that settled before its KDF finished would be told apart from a wrong password by its
  // time, which is the oracle the dummy check exists to close.
  async function refusalWaitsForTheKdf(login: (tx: Transaction) => Promise<unknown>) {
    const spy = vi.mocked(verifyPassword);
    let finish: ((matched: boolean) => void) | undefined;
    spy.mockImplementationOnce(() => new Promise<boolean>((resolve) => (finish = resolve)));
    let settled = false;
    const refused = run((tx) => codeOf(() => login(tx))).finally(() => (settled = true));
    try {
      await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
      await new Promise((resolve) => setImmediate(resolve));
      expect(settled).toBe(false);
    } finally {
      // Release the held check, or drop it unused, so no later login waits on it.
      if (finish === undefined) spy.mockReset();
      else finish(false);
    }
    expect(await refused).toBe("password.invalid");
  }
  const byEmail = (email: string) => (tx: Transaction) =>
    loginManager(tx, { email, password: "some password", totpKeyRing: TOTP_KEY_RING });
  const byId = (personId: string) => (tx: Transaction) =>
    loginManagerById(tx, { personId, password: "some password", totpKeyRing: TOTP_KEY_RING });
  it("waits for the KDF before refusing an unknown email", async () => {
    await refusalWaitsForTheKdf(byEmail("nobody-waits@x.com"));
  });
  it("waits for the KDF before refusing a suspended account", async () => {
    await seedManager(suite.db, { email: "owner-suspended-waits@x.com", status: "suspended" });
    await refusalWaitsForTheKdf(byEmail("owner-suspended-waits@x.com"));
  });
  it("waits for the KDF before refusing a pending account", async () => {
    const personId = await seedPerson(suite.db, "manager");
    await run((tx) =>
      tx.execute(
        sql`update persons set email = 'owner-pending-waits@x.com', email_folded = 'owner-pending-waits@x.com', status = 'pending' where id = ${personId}`,
      ),
    );
    await refusalWaitsForTheKdf(byEmail("owner-pending-waits@x.com"));
  });
  it("waits for the KDF before refusing an account with no password", async () => {
    const personId = await seedPerson(suite.db, "manager");
    await run((tx) =>
      tx.execute(
        sql`update persons set email = 'owner-nopw-waits@x.com', email_folded = 'owner-nopw-waits@x.com' where id = ${personId}`,
      ),
    );
    await refusalWaitsForTheKdf(byEmail("owner-nopw-waits@x.com"));
  });
  it("waits for the KDF before refusing an unknown id", async () => {
    await refusalWaitsForTheKdf(byId(crypto.randomUUID()));
  });
  it("waits for the KDF before refusing a suspended account by id", async () => {
    await refusalWaitsForTheKdf(
      byId(await seedManager(suite.db, { email: "id-suspended-waits@x.com", status: "suspended" })),
    );
  });
});

interface LoginAttempt {
  personId: string;
  email: string;
  password: string;
  totp?: string;
  recoveryCode?: string;
}

async function withAuthenticator(personId: string): Promise<string> {
  const secret = generateSecret();
  await run((tx) =>
    tx.execute(
      sql`update persons set totp_secret = ${sealText({ current: TOTP_KEY_RING.current }, "totp", secret)} where id = ${personId}`,
    ),
  );
  return secret;
}

// A well-formed six-digit code that is not the one the authenticator shows now.
function wrongCodeFor(secret: string): string {
  return String((Number(generateSync({ secret })) + 500_000) % 1_000_000).padStart(6, "0");
}

// Each refusal cause, with the right password wherever the account has one, so only the cause
// differs.
async function refusalCauses(): Promise<Record<string, LoginAttempt>> {
  const account = async (status: "active" | "pending" | "suspended" = "active") => {
    const email = `refusal-${crypto.randomUUID()}@x.com`;
    const personId = await seedManager(suite.db, { email, status });
    return { personId, email, password: "correct horse" };
  };
  const noPassword = await account();
  const suspendedNoPassword = await account("suspended");
  await run((tx) =>
    tx.execute(
      sql`update persons set password_hash = null where id in (${noPassword.personId}, ${suspendedNoPassword.personId})`,
    ),
  );
  const wrongCode = await account();
  const wrongRecoveryCode = await account();
  await withAuthenticator(wrongRecoveryCode.personId);
  const unreadableSecret = await account();
  await run((tx) =>
    tx.execute(
      sql`update persons set totp_secret = 'v1.not-a-secret' where id = ${unreadableSecret.personId}`,
    ),
  );
  return {
    unknown: {
      personId: crypto.randomUUID(),
      email: `nobody-${crypto.randomUUID()}@x.com`,
      password: "correct horse",
    },
    suspended: await account("suspended"),
    pending: await account("pending"),
    noPassword,
    suspendedNoPassword,
    wrongPassword: { ...(await account()), password: "wrong" },
    wrongCode: { ...wrongCode, totp: wrongCodeFor(await withAuthenticator(wrongCode.personId)) },
    wrongRecoveryCode: { ...wrongRecoveryCode, recoveryCode: "AAAA-BBBB-CCCC-DDDD" },
    unreadableSecret: { ...unreadableSecret, totp: "123456" },
  };
}

// The same answer for every cause; only the log-only reason tells them apart.
const refused = (reason: string) => ({ code: "password.invalid", params: {}, reason });
const EVERY_CAUSE_REFUSED = {
  unknown: refused("unknown_account"),
  suspended: refused("suspended"),
  pending: refused("pending"),
  noPassword: refused("no_password"),
  suspendedNoPassword: refused("suspended"),
  wrongPassword: refused("wrong_password"),
  wrongCode: refused("wrong_code"),
  wrongRecoveryCode: refused("wrong_recovery_code"),
  unreadableSecret: refused("unreadable_secret"),
};

describe("the manager logins' refusals", () => {
  it("are one answer by email, whatever the cause", async () => {
    const refusals: Record<string, unknown> = {};
    for (const [cause, { email, password, totp, recoveryCode }] of Object.entries(
      await refusalCauses(),
    )) {
      refusals[cause] = await refusalOf(() =>
        run((tx) =>
          loginManager(tx, { email, password, totp, recoveryCode, totpKeyRing: TOTP_KEY_RING }),
        ),
      );
    }
    expect(refusals).toEqual(EVERY_CAUSE_REFUSED);
  });

  it("are one answer by id, whatever the cause, a missing authenticator code included", async () => {
    const missingCode = await seedPersonWithPassword(suite.db, "admin");
    await withAuthenticator(missingCode);
    const causes: Record<string, LoginAttempt> = {
      ...(await refusalCauses()),
      missingCode: { personId: missingCode, email: "", password: "correct horse" },
    };
    const refusals: Record<string, unknown> = {};
    for (const [cause, { personId, password, totp, recoveryCode }] of Object.entries(causes)) {
      refusals[cause] = await refusalOf(() =>
        run((tx) =>
          loginManagerById(tx, {
            personId,
            password,
            totp,
            recoveryCode,
            totpKeyRing: TOTP_KEY_RING,
          }),
        ),
      );
    }
    expect(refusals).toEqual({ ...EVERY_CAUSE_REFUSED, missingCode: refused("missing_code") });
  });

  it("ask by id for the authenticator code only once the password is right, when asked to", async () => {
    const missingCode = await seedPersonWithPassword(suite.db, "admin");
    await withAuthenticator(missingCode);
    const wrongPasswordNoCode = await seedPersonWithPassword(suite.db, "admin");
    await withAuthenticator(wrongPasswordNoCode);
    const suspendedNoCode = await seedManager(suite.db, {
      email: `suspended-${crypto.randomUUID()}@x.com`,
      status: "suspended",
    });
    await withAuthenticator(suspendedNoCode);
    const causes: Record<string, LoginAttempt> = {
      ...(await refusalCauses()),
      missingCode: { personId: missingCode, email: "", password: "correct horse" },
      wrongPasswordNoCode: { personId: wrongPasswordNoCode, email: "", password: "wrong" },
      suspendedNoCode: { personId: suspendedNoCode, email: "", password: "correct horse" },
    };
    const refusals: Record<string, unknown> = {};
    for (const [cause, { personId, password, totp, recoveryCode }] of Object.entries(causes)) {
      refusals[cause] = await refusalOf(() =>
        run((tx) =>
          loginManagerById(tx, {
            personId,
            password,
            totp,
            recoveryCode,
            totpKeyRing: TOTP_KEY_RING,
            askForCode: true,
          }),
        ),
      );
    }
    expect(refusals).toEqual({
      ...EVERY_CAUSE_REFUSED,
      missingCode: { code: "totp.required", params: {}, reason: "missing_code" },
      wrongPasswordNoCode: refused("wrong_password"),
      suspendedNoCode: refused("suspended"),
    });
  });
});

describe("loginManagerById", () => {
  it("logs in a low-level fixture by id + password without depending on email", async () => {
    const personId = await seedPersonWithPassword(suite.db, "admin");
    const session = await run((tx) =>
      loginManagerById(tx, { personId, password: "correct horse", totpKeyRing: TOTP_KEY_RING }),
    );
    expect(session.personId).toBe(personId);
  });
  it("rejects an unknown id with password.invalid, after one KDF", async () => {
    const spy = vi.mocked(verifyPassword);
    spy.mockClear();
    const code = await run((tx) =>
      codeOf(() =>
        loginManagerById(tx, {
          personId: "00000000-0000-0000-0000-000000000000",
          password: "correct horse",
          totpKeyRing: TOTP_KEY_RING,
        }),
      ),
    );
    expect(code).toBe("password.invalid");
    expect(spy).toHaveBeenCalledTimes(1);
  });
  it("rejects a wrong password with password.invalid", async () => {
    const personId = await seedPersonWithPassword(suite.db, "admin");
    const code = await run((tx) =>
      codeOf(() =>
        loginManagerById(tx, { personId, password: "wrong", totpKeyRing: TOTP_KEY_RING }),
      ),
    );
    expect(code).toBe("password.invalid");
  });
  it("rejects a suspended person with password.invalid, after one KDF, starting no session", async () => {
    const personId = await seedPersonWithPassword(suite.db, "admin");
    await run((tx) =>
      tx.execute(sql`update persons set status = 'suspended' where id = ${personId}`),
    );
    const spy = vi.mocked(verifyPassword);
    spy.mockClear();
    const code = await run((tx) =>
      codeOf(() =>
        loginManagerById(tx, { personId, password: "correct horse", totpKeyRing: TOTP_KEY_RING }),
      ),
    );
    expect(code).toBe("password.invalid");
    expect(spy).toHaveBeenCalledTimes(1);
    const sessions = await suite.db.execute<{ n: number }>(
      sql`select count(*) as n from dashboard_sessions where person_id = ${personId}`,
    );
    expect(sessions.rows[0]!.n).toBe(0);
  });
  it("logs in with the right password and authenticator code", async () => {
    const personId = await seedPersonWithPassword(suite.db, "admin");
    const secret = await withAuthenticator(personId);
    const session = await run((tx) =>
      loginManagerById(tx, {
        personId,
        password: "correct horse",
        totp: generateSync({ secret }),
        totpKeyRing: TOTP_KEY_RING,
      }),
    );
    expect(session.personId).toBe(personId);
  });
});

describe("authorizeManager", () => {
  it("permits a manager for person.manage", async () => {
    const personId = await seedManager(suite.db, {
      email: "manager@x.com",
      role: "manager",
    });
    const session = await run((tx) =>
      loginManager(tx, {
        email: "manager@x.com",
        password: "correct horse",
        totpKeyRing: TOTP_KEY_RING,
      }),
    );
    const auth = await run((tx) =>
      authorizeManager(tx, { managementSessionId: session.token, permission: "person.manage" }),
    );
    expect(auth.authorizedBy).toBe(personId);
    expect(auth.authority.permissions.has("person.manage")).toBe(true);
    expect(auth.authority.permissions.has("node.manage")).toBe(false);
  });
  it("refuses a staff role for person.manage", async () => {
    await seedManager(suite.db, { email: "staff@x.com", role: "staff" });
    const session = await run((tx) =>
      loginManager(tx, {
        email: "staff@x.com",
        password: "correct horse",
        totpKeyRing: TOTP_KEY_RING,
      }),
    );
    const code = await run((tx) =>
      codeOf(() =>
        authorizeManager(tx, { managementSessionId: session.token, permission: "person.manage" }),
      ),
    );
    expect(code).toBe("authorization.not_permitted");
  });
  it("leaves last-seen unchanged with touch: false, and still moves it by default", async () => {
    await seedManager(suite.db, { email: "untouched@x.com", role: "manager" });
    const session = await run((tx) =>
      loginManager(tx, {
        email: "untouched@x.com",
        password: "correct horse",
        totpKeyRing: TOTP_KEY_RING,
      }),
    );
    const aged = new Date(Date.now() - 10 * 60_000).toISOString();
    await run((tx) =>
      tx.execute(
        sql`update dashboard_sessions set last_seen_at = ${aged} where token_hash = ${hashSessionToken(session.token)}`,
      ),
    );
    const lastSeen = () =>
      run(async (tx) => {
        const [row] = await tx
          .select({ lastSeenAt: dashboardSessions.lastSeenAt })
          .from(dashboardSessions)
          .where(eq(dashboardSessions.tokenHash, hashSessionToken(session.token)));
        return row!.lastSeenAt;
      });
    await run((tx) =>
      authorizeManager(tx, {
        managementSessionId: session.token,
        permission: "person.manage",
        touch: false,
      }),
    );
    expect(await lastSeen()).toBe(aged);
    await run((tx) =>
      authorizeManager(tx, { managementSessionId: session.token, permission: "person.manage" }),
    );
    expect(await lastSeen()).not.toBe(aged);
  });
});

async function outside(input: Omit<LoginAttempt, "personId">) {
  const checked = await checkManagerPassword(suite.db, input, input.password);
  return withOutsideDashboard("staff.example", () =>
    run((tx) => loginOutsideManager(tx, { ...input, checked, totpKeyRing: TOTP_KEY_RING })),
  );
}

describe("outside password sign-in", () => {
  it("accepts an emailed sign-in code once with the current password until ten minutes", async () => {
    const email = "mail-proof@x.com";
    const personId = await seedManager(suite.db, { email });
    const start = Date.now();
    const issue = () =>
      run((tx) =>
        issueAccountAction(tx, {
          personId,
          purpose: "sign_in",
          keyRing: TOTP_KEY_RING,
          now: new Date(start),
        }),
      );
    const { code } = await issue();
    const input = { email, password: "correct horse", totp: code };
    const clock = vi.spyOn(Date, "now").mockReturnValue(start + 599999);
    try {
      expect(await outside({ ...input, password: "wrong" })).toBeNull();
      expect(await outside({ ...input, recoveryCode: "other" })).toBeNull();
      expect((await outside(input))?.personId).toBe(personId);
      expect(await outside(input)).toBeNull();
      const next = await issue();
      clock.mockReturnValue(start + 600000);
      expect(await outside({ ...input, totp: next.code })).toBeNull();
    } finally {
      clock.mockRestore();
    }
  });

  it("rejects an emailed code after enrolment even when the app key is unavailable", async () => {
    const email = "mail-enrolled@x.com";
    const personId = await seedManager(suite.db, { email });
    const { code } = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "sign_in", keyRing: TOTP_KEY_RING }),
    );
    const otherRing = {
      current: { ...TOTP_KEY_RING.current, version: TOTP_KEY_RING.current.version + 1 },
    };
    await run((tx) =>
      tx
        .update(persons)
        .set({
          totpSecret: sealText(otherRing, "totp", generateSecret()),
        })
        .where(eq(persons.id, personId)),
    );
    const [recoveryCode] = await run((tx) => replaceRecoveryCodes(tx, personId));
    const input = { email, password: "correct horse" };
    expect(await outside({ ...input, totp: code })).toBeNull();
    expect((await outside({ ...input, recoveryCode }))?.personId).toBe(personId);
  });

  it("counts five wrong emailed codes across resends but ignores missing codes", async () => {
    const email = "mail-limit@x.com";
    const personId = await seedManager(suite.db, { email });
    const input = { email, password: "correct horse" };
    const issue = () =>
      run((tx) =>
        issueAccountAction(tx, {
          personId,
          purpose: "sign_in",
          keyRing: TOTP_KEY_RING,
        }),
      );
    const first = await issue();
    expect(await outside(input)).toBeNull();
    const wrong = { ...input, totp: first.code === "111111" ? "222222" : "111111" };
    for (let i = 0; i < 4; i++) expect(await outside(wrong)).toBeNull();
    expect((await outside({ ...input, totp: first.code }))?.personId).toBe(personId);
    const next = await issue();
    expect(
      await outside({ ...input, totp: next.code === "111111" ? "222222" : "111111" }),
    ).toBeNull();
    expect(await outside({ ...input, totp: next.code })).toBeNull();
  });

  it("requires both proofs and runs one password check for every refusal", async () => {
    for (const [cause, attempt] of Object.entries(await refusalCauses())) {
      vi.mocked(verifyPassword).mockClear();
      expect(await checkedWork(() => outside(attempt)), cause).toBeNull();
      expect(verifyPassword, cause).toHaveBeenCalledTimes(1);
    }
    const email = "no-factor@x.com";
    await seedManager(suite.db, { email });
    expect(await outside({ email, password: "correct horse" })).toBeNull();
  });

  it.each([
    ["authenticator", true],
    ["authenticator", false],
    ["recovery", true],
    ["recovery", false],
  ] as const)("spends a concurrent %s proof once, outside first %s", async (kind, first) => {
    const email = kind + "-" + String(first) + "@x.com";
    const personId = await seedManager(suite.db, { email });
    const secret = await withAuthenticator(personId);
    const proof =
      kind === "authenticator"
        ? { totp: generateSync({ secret }) }
        : { recoveryCode: (await run((tx) => replaceRecoveryCodes(tx, personId)))[0]! };
    const input = { email, password: "correct horse", ...proof, totpKeyRing: TOTP_KEY_RING };
    const check = () => checkManagerPassword(suite.db, input, input.password);
    const [home, away] = await Promise.all([check(), check()]);
    const local = () => run((tx) => loginManager(tx, { ...input, checked: home }));
    const remote = () =>
      withOutsideDashboard("staff.example", () =>
        run((tx) => loginOutsideManager(tx, { ...input, checked: away })),
      );
    if (first) {
      const [winner, refusal] = await Promise.all([remote(), codeOf(local)]);
      expect(winner?.personId).toBe(personId);
      expect(refusal).toBe("password.invalid");
    } else {
      const [winner, refusal] = await Promise.all([local(), remote()]);
      expect(winner.personId).toBe(personId);
      expect(refusal).toBeNull();
    }
  });

  it.each([4, 5])("ignores %i failures from before a backward clock correction", async (count) => {
    const email = "clock-" + String(count) + "@x.com";
    const personId = await seedManager(suite.db, { email });
    await withAuthenticator(personId);
    const [recoveryCode] = await run((tx) => replaceRecoveryCodes(tx, personId));
    const input = { email, password: "correct horse" };
    const wrong = { ...input, recoveryCode: "incorrect" };
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 86400000);
    try {
      for (let i = 0; i < count; i++) expect(await outside(wrong)).toBeNull();
    } finally {
      clock.mockRestore();
    }
    expect(await outside(wrong)).toBeNull();
    expect((await outside({ ...input, recoveryCode }))?.personId).toBe(personId);
  });

  it("does the same write work on refused code submissions but counts only second-proof failures", async () => {
    const email = "code-writes@x.com";
    const personId = await seedManager(suite.db, { email });
    const writes = () => suite.db.all<{ n: number }>(sql`select total_changes() as n`)[0]!.n;
    const changes: number[] = [];
    for (const attempt of [
      { email, password: "wrong" },
      { email: "missing-writes@x.com", password: "wrong" },
      { email, password: "correct horse" },
    ]) {
      const before = writes();
      expect(await outside({ ...attempt, totp: "123456" })).toBeNull();
      changes.push(writes() - before);
    }
    expect(changes[2]).toBeGreaterThan(0);
    expect(changes).toEqual([changes[2], changes[2], changes[2]]);
    const [row] = await suite.db
      .select({ failures: persons.outsideFailures })
      .from(persons)
      .where(eq(persons.id, personId));
    expect(row?.failures).toHaveLength(1);
  });

  it("counts only recent second-proof failures across spellings and never prolongs a block", async () => {
    const email = "limit@x.com";
    const personId = await seedManager(suite.db, { email });
    await withAuthenticator(personId);
    const codes = await run((tx) => replaceRecoveryCodes(tx, personId));
    const input = { email, password: "correct horse" };
    const wrong = { ...input, recoveryCode: "incorrect" };
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    try {
      await outside(wrong);
      clock.mockReturnValue(start + 900000);
      await outside({ ...wrong, password: "wrong" });
      await Promise.all(
        Array.from({ length: 4 }, () => outside({ ...wrong, email: " LIMIT@X.COM " })),
      );
      expect(await outside(input)).toBeNull();
      expect((await outside({ ...input, recoveryCode: codes[0] }))?.personId).toBe(personId);
      expect(await outside({ ...input, recoveryCode: codes[0] })).toBeNull();
      clock.mockReturnValue(start + 1799999);
      expect(await checkedWork(() => outside({ ...input, recoveryCode: codes[1] }))).toBeNull();
      expect(
        (
          await run((tx) =>
            loginManager(tx, { ...input, recoveryCode: codes[2], totpKeyRing: TOTP_KEY_RING }),
          )
        ).personId,
      ).toBe(personId);
      clock.mockReturnValue(start + 1800000);
      expect((await outside({ ...input, recoveryCode: codes[1] }))?.personId).toBe(personId);
    } finally {
      clock.mockRestore();
    }
  });
});

it("does not allow two outside guesses in one attempt or spend either code on refusal", async () => {
  const email = "two@x.com";
  const personId = await seedManager(suite.db, { email });
  const secret = await withAuthenticator(personId);
  const [recoveryCode] = await run((tx) => replaceRecoveryCodes(tx, personId));
  const input = { email, password: "correct horse" };
  const totp = generateSync({ secret });
  expect(await outside({ ...input, totp, recoveryCode })).toBeNull();
  expect((await outside({ ...input, totp }))?.personId).toBe(personId);
  const attempts = await Promise.all([
    outside({ ...input, recoveryCode }),
    run((tx) => loginManager(tx, { ...input, recoveryCode, totpKeyRing: TOTP_KEY_RING })).catch(
      (error: unknown) => {
        expect(error).toMatchObject({ code: "password.invalid" });
        return null;
      },
    ),
  ]);
  expect(attempts.filter(Boolean)).toHaveLength(1);
});

async function temporary(email: string) {
  const personId = await seedManager(suite.db, { email });
  const secret = await withAuthenticator(personId);
  const [recoveryCode] = await run((tx) => replaceRecoveryCodes(tx, personId));
  const keyRing = TOTP_KEY_RING;
  const { code } = await run((tx) =>
    issueAccountAction(tx, { personId, keyRing, purpose: "password_reset" }),
  );
  const issueCookie = vi.fn<(value: string) => void>();
  const input = { email, code, keyRing, issueCookie, onRefusal: vi.fn() };
  const save = (resetCookie = issueCookie.mock.calls[0]?.[0], address = "staff.example") =>
    withOutsideDashboard(address, () =>
      completeDashboardPasswordReset(suite.db, {
        ...input,
        resetCookie,
        password: "replacement password",
      }),
    );
  return { personId, secret, recoveryCode, input, save };
}

it("requires the same authenticator enrolment at Save", async () => {
  const { personId, recoveryCode, input, save } = await temporary("replaced-app@x.com");
  await withOutsideDashboard("staff.example", async () => {
    expect(await checkTemporaryPassword(suite.db, { ...input, recoveryCode })).toBe(
      "password_reset",
    );
    await withAuthenticator(personId);
    expect(await save()).toBeNull();
  });
});

it("allows an outside reset without an app only in the browser that checked the password", async () => {
  const { personId, input, save } = await temporary("no-app-reset@x.com");
  await suite.db.update(persons).set({ totpSecret: null }).where(eq(persons.id, personId));
  await withOutsideDashboard("staff.example", async () => {
    expect(await save("")).toBeNull();
    expect(await checkTemporaryPassword(suite.db, input)).toBe("password_reset");
    expect(await save("")).toBeNull();
    expect((await save())?.personId).toBe(personId);
    expect(await save()).toBeNull();
  });
});

it("refuses the temporary password at Save outside without spending the reset", async () => {
  const { personId, recoveryCode, input, save } = await temporary("reuse@x.com");
  await withOutsideDashboard("staff.example", async () => {
    expect(await checkTemporaryPassword(suite.db, { ...input, recoveryCode })).toBe(
      "password_reset",
    );
    await expect(
      completeDashboardPasswordReset(suite.db, {
        ...input,
        resetCookie: input.issueCookie.mock.calls[0]![0],
        password: input.code,
      }),
    ).rejects.toMatchObject({ code: "password.temporary" });
    expect((await save())?.personId).toBe(personId);
  });
});

it("commits the factor before issuing a reset cookie", async () => {
  const { input, recoveryCode, personId, save } = await temporary("commit@x.com");
  input.issueCookie.mockImplementationOnce(() => {
    throw new Error("no reply");
  });
  const check = () =>
    withOutsideDashboard("staff.example", () =>
      checkTemporaryPassword(suite.db, { ...input, recoveryCode }),
    );
  await expect(check()).rejects.toThrow("no reply");
  expect(await check()).toBeNull();
  const next = await run((tx) =>
    issueAccountAction(tx, { personId, keyRing: input.keyRing, purpose: "password_reset" }),
  );
  input.code = next.code;
  expect(await save()).toBeNull();
});

it.each(["totp", "recovery"])("spends %s once and binds Save to the address", async (kind) => {
  const { personId, secret, recoveryCode, input, save } = await temporary(kind + "-reset@x.com");
  const proof = kind === "totp" ? { totp: generateSync({ secret }) } : { recoveryCode };
  const check = () =>
    withOutsideDashboard("staff.example", () =>
      checkTemporaryPassword(suite.db, { ...input, ...proof }),
    );
  expect(await checkedWork(check)).toBe("password_reset");
  expect(await checkedWork(() => save(""))).toBeNull();
  expect(await checkedWork(check)).toBeNull();
  const other = await temporary(kind + "-other@x.com");
  expect(await other.save(input.issueCookie.mock.calls[0]![0])).toBeNull();
  expect(other.input.onRefusal).toHaveBeenCalledWith("reset_cookie_invalid");
  expect(await checkedWork(() => save(undefined, "other.example"))).toBeNull();
  expect((await checkedWork(() => save()))?.personId).toBe(personId);
  expect(
    await outside({ email: input.email, password: "replacement password", ...proof }),
  ).toBeNull();
});

it("keeps Save, local reset and ordinary login available after five outside mistakes", async () => {
  const { personId, recoveryCode, input, save, secret } = await temporary("save-limit@x.com");
  const check = (code: string, recovery?: string) =>
    withOutsideDashboard("staff.example", () =>
      checkTemporaryPassword(suite.db, { ...input, code, recoveryCode: recovery }),
    );
  const original = input.code;
  const wrong = original.replace(/^./, original.startsWith("A") ? "B" : "A");
  for (let i = 0; i < 4; i++) expect(await check(wrong)).toBeNull();
  expect(await check(original, recoveryCode)).toBe("password_reset");
  input.code = wrong;
  expect(await save()).toBeNull();
  input.code = original;
  expect(await checkTemporaryPassword(suite.db, input)).toBe("password_reset");
  const login = { email: input.email, password: "correct horse", totp: generateSync({ secret }) };
  expect((await outside(login))?.personId).toBe(personId);
  expect((await checkedWork(() => save()))?.personId).toBe(personId);
});

it("accepts an outside reset after five misses without a pending reset", async () => {
  const email = "later-reset@x.com";
  const personId = await seedManager(suite.db, { email });
  const keyRing = TOTP_KEY_RING;
  await withOutsideDashboard("staff.example", async () => {
    const check = (code: string) => checkTemporaryPassword(suite.db, { email, keyRing, code });
    for (let i = 0; i < 5; i++) expect(await check("AAAA-BBBB-CCCC")).toBeNull();
    const { code } = await run((tx) =>
      issueAccountAction(tx, { personId, keyRing, purpose: "password_reset" }),
    );
    expect(await check(code)).toBe("password_reset");
  });
});

it("accepts a reissued temporary password immediately after five outside mistakes", async () => {
  const { personId, input, recoveryCode, save } = await temporary("reissue-limit@x.com");
  const check = (code: string, now: Date, recovery?: string) =>
    withOutsideDashboard("staff.example", () =>
      checkTemporaryPassword(suite.db, { ...input, code, now, recoveryCode: recovery }),
    );
  const start = new Date();
  const wrong = input.code.replace(/^./, input.code.startsWith("A") ? "B" : "A");
  for (let i = 0; i < 4; i++) expect(await check(wrong, start)).toBeNull();
  expect(await check(input.code, start, recoveryCode)).toBe("password_reset");
  expect((await save())?.personId).toBe(personId);
  const fifth = new Date(start.getTime() + 1000);
  const replacement = await run((tx) =>
    issueAccountAction(tx, {
      personId,
      keyRing: input.keyRing,
      purpose: "password_reset",
      now: fifth,
    }),
  );
  expect(await check(replacement.code === wrong ? input.code : wrong, fifth)).toBeNull();
  const [fresh] = await run((tx) => replaceRecoveryCodes(tx, personId));
  expect(await checkedWork(() => check(replacement.code, fifth, fresh))).toBe("password_reset");
});

it("shares the outside limit across checks and login, enforcing it at Save without blocking local reset", async () => {
  const { recoveryCode, input, save, secret } = await temporary("shared-limit@x.com");
  const check = (code: string, recovery?: string) =>
    withOutsideDashboard("staff.example", () =>
      checkTemporaryPassword(suite.db, { ...input, code, recoveryCode: recovery }),
    );
  for (let i = 0; i < 5; i++)
    expect(await check(input.code === "000000" ? "111111" : "000000")).toBeNull();
  expect(await check(input.code, recoveryCode)).toBe("password_reset");
  for (let i = 0; i < 4; i++) expect(await check(input.code, "incorrect")).toBeNull();
  expect(await checkedWork(() => save(""))).toBeNull();
  const login = { email: input.email, password: "correct horse" };
  expect(await outside({ ...login, recoveryCode: "incorrect" })).toBeNull();
  expect(await outside({ ...login, totp: generateSync({ secret }) })).toBeNull();
  expect(await checkedWork(() => check(input.code, recoveryCode))).toBeNull();
  expect(await checkedWork(() => save())).toBeNull();
  expect(await checkTemporaryPassword(suite.db, input)).toBe("password_reset");
});

it("leaves invitations for local use", async () => {
  const email = "invite-only@x.com";
  const personId = await seedManager(suite.db, { email });
  const keyRing = TOTP_KEY_RING;
  await run((tx) => tx.update(persons).set({ status: "pending" }).where(eq(persons.id, personId)));
  const { code } = await run((tx) =>
    issueAccountAction(tx, { personId, keyRing, purpose: "invitation" }),
  );
  const input = { email, code, keyRing };
  await withOutsideDashboard("staff.example", async () => {
    expect(await checkTemporaryPassword(suite.db, input)).toBeNull();
    expect(
      await run((tx) =>
        completeInvitationByCode(tx, { ...input, password: "replacement password", pin: "1234" }),
      ),
    ).toBeNull();
  });
  expect(await checkTemporaryPassword(suite.db, input)).toBe("invitation");
});

it("lets a local write through while four outside reset passwords are hashing", async () => {
  const personId = await seedManager(suite.db, { email: "local-write@x.com" });
  vi.mocked(scrypt).mockClear();
  const attempts = Array.from({ length: 4 }, (_, i) =>
    withOutsideDashboard("staff.example", () =>
      completeDashboardPasswordReset(suite.db, {
        email: "unknown-" + i + "@x.com",
        code: "000000",
        password: "replacement password",
        keyRing: TOTP_KEY_RING,
      }),
    ),
  );
  expect(scrypt).toHaveBeenCalledTimes(4);
  const local = run(async (tx) => {
    await tx.update(persons).set({ status: "suspended" }).where(eq(persons.id, personId));
    return "local";
  });
  const first = await Promise.race([local, ...attempts]);
  await local;
  expect(await Promise.all(attempts)).toEqual([null, null, null, null]);
  expect(first).toBe("local");
});
