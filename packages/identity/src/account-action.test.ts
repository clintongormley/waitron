import { foldForUniqueness } from "@waitron/db";
import { randomBytes, randomUUID, randomInt, scrypt } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
  CORE_CHANGE_SOURCES,
  CORE_MIGRATIONS,
  installChangeFeed,
  removeChangeFeed,
  readActivityForPerson,
  outgoingMail,
  captureError,
  engineErrorMessage,
  triggerRaised,
  withTransaction,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedTaxpayer } from "@waitron/db/testing/seed.js";
import { isAppError, quoteLiteral } from "@waitron/shared";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  assertPasswordResetAttemptAvailable,
  completeInvitationByCode,
  completePasswordResetByCode,
  completePinRecoveryByCode,
  checkPinRecoveryCode,
  checkTemporaryPassword,
  confirmEmailChangeByCode,
  issueAccountAction,
  queueAccountMail,
  queueOutsideCode,
  completeDashboardPasswordReset,
  issueQueuedAccountAction,
  queueAccountRecovery,
  queueInvitation,
  type AccountMailParams,
} from "./account-action.js";
import { withOutsideDashboard } from "./management-session.js";
import { checkManagerPassword, loginManager } from "./manager-login.js";
import { replacePersonPin, updatePersonDetails } from "./staff.js";
import { hashPin, verifyPin } from "./verify-pin.js";
import { hashSessionToken } from "./session-token.js";
import { codeOf, seedManager, seedPerson, TOTP_KEY_RING } from "../test/fixtures.js";

vi.mock("node:crypto", async (original) => {
  const actual = await original<typeof import("node:crypto")>();
  return { ...actual, scrypt: vi.fn(actual.scrypt), randomInt: vi.fn(actual.randomInt) };
});

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS],
  setup: async (db) => {
    await seedTaxpayer(db);
  },
});

function run<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(suite.db, fn);
}

async function queuedRecoveryAction(
  tx: Transaction,
  input: { email: string; now?: Date; keyRing?: typeof TOTP_KEY_RING },
) {
  const before = new Set(
    (await tx.select({ id: outgoingMail.id }).from(outgoingMail)).map((row) => row.id),
  );
  await queueAccountRecovery(tx, { ...input, origin: "https://entry.test" });
  const rows = await tx.select().from(outgoingMail);
  const queued = rows.find((row) => !before.has(row.id));
  return queued === undefined
    ? null
    : issueQueuedAccountAction(
        tx,
        { personId: queued.personId!, params: queued.params as AccountMailParams },
        { now: input.now ?? new Date(), keyRing: input.keyRing ?? TOTP_KEY_RING },
      );
}

async function makePending(personId: string): Promise<void> {
  await suite.db.execute(
    sql`update persons set status = 'pending', password_hash = null, pin_hash = null where id = ${personId}`,
  );
}

describe("management account actions", () => {
  it("refuses A's code when the pending address changed underneath it", async () => {
    const personId = await seedManager(suite.db, { email: "hash-original@x.com" });
    const keyRing = { current: { version: 1, key: Buffer.alloc(32, 17) } };
    await suite.db.execute(
      sql`update persons set pending_email='hash-a@x.com', pending_email_folded = 'hash-a@x.com' where id=${personId}`,
    );
    const issued = await run((tx) =>
      issueQueuedAccountAction(
        tx,
        { personId, params: { purpose: "email_change" } },
        { keyRing, now: new Date() },
      ),
    );
    expect(issued).not.toHaveProperty("token");
    await suite.db.execute(
      sql`update persons set pending_email='hash-b@x.com', pending_email_folded = 'hash-b@x.com' where id=${personId}`,
    );
    expect(
      await run((tx) => confirmEmailChangeByCode(tx, { personId, keyRing, code: issued!.code! })),
    ).toBeNull();
    expect(
      suite.db.get(sql`select email, pending_email from persons where id=${personId}`),
    ).toEqual({ email: "hash-original@x.com", pending_email: "hash-b@x.com" });
    expect(
      suite.db.get(sql`select code_attempts, used_at from account_actions where id=${issued!.id}`),
    ).toEqual({ code_attempts: 1, used_at: null });
  });

  it("refuses A's code after a newer address was asked for, then confirms B", async () => {
    const personId = await seedManager(suite.db, { email: "newer-original@x.com" });
    const keyRing = { current: { version: 1, key: Buffer.alloc(32, 18) } };
    vi.mocked(randomInt)
      .mockImplementationOnce(() => 123456)
      .mockImplementationOnce(() => 654321);
    await suite.db.execute(
      sql`update persons set pending_email='newer-a@x.com', pending_email_folded = 'newer-a@x.com' where id=${personId}`,
    );
    const a = await run((tx) =>
      issueQueuedAccountAction(
        tx,
        { personId, params: { purpose: "email_change" } },
        { keyRing, now: new Date() },
      ),
    );
    await suite.db.execute(
      sql`update persons set pending_email='newer-b@x.com', pending_email_folded = 'newer-b@x.com' where id=${personId}`,
    );
    const b = await run((tx) =>
      issueQueuedAccountAction(
        tx,
        { personId, params: { purpose: "email_change" } },
        { keyRing, now: new Date() },
      ),
    );
    expect(
      await run((tx) => confirmEmailChangeByCode(tx, { personId, keyRing, code: a!.code! })),
    ).toBeNull();
    expect(suite.db.get(sql`select email from persons where id=${personId}`)).toEqual({
      email: "newer-original@x.com",
    });
    expect(
      await run((tx) => confirmEmailChangeByCode(tx, { personId, keyRing, code: b!.code! })),
    ).toBe("newer-b@x.com");
  });

  it("completing a password reset deletes the person's dashboard sessions", async () => {
    const email = "reset-sessions@x.com";
    const personId = await seedManager(suite.db, { email });
    await run((tx) =>
      loginManager(tx, {
        email,
        password: "correct horse",
        totpKeyRing: TOTP_KEY_RING,
      }),
    );
    const proof = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "password_reset", keyRing: TOTP_KEY_RING }),
    );
    await run((tx) =>
      completePasswordResetByCode(tx, {
        email: proof.email,
        code: proof.code!,
        keyRing: TOTP_KEY_RING,
        password: "a replacement password",
      }),
    );
    expect(
      suite.db.all(sql`select id from dashboard_sessions where person_id=${personId}`),
    ).toEqual([]);
    expect(
      await readActivityForPerson(suite.db, personId, { kinds: ["dashboard.signed_out"] }),
    ).toEqual([
      expect.objectContaining({
        personId,
        subjectId: personId,
        data: { reason: "account_action_completed" },
      }),
    ]);
    expect(
      suite.db.all(
        sql`select params from outgoing_mail where kind='security_change' and person_id=${personId}`,
      ),
    ).toEqual([{ params: JSON.stringify({ change: "password_changed" }) }]);
    const login = (password: string) =>
      run((tx) => loginManager(tx, { email, password, totpKeyRing: TOTP_KEY_RING }));
    await expect(login("correct horse")).rejects.toMatchObject({ code: "password.invalid" });
    await expect(login("a replacement password")).resolves.toMatchObject({ personId });
  });

  it("issues the pending invitee a six-digit code valid for 24 hours", async () => {
    const personId = await seedManager(suite.db, { email: "invitation-code@x.com" });
    await makePending(personId);
    const now = new Date("2026-12-14T08:30:00Z");
    vi.mocked(randomInt).mockImplementationOnce(() => 12345);

    const issued = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "invitation", keyRing: TOTP_KEY_RING, now }),
    );

    expect(issued).not.toHaveProperty("token");
    expect(issued.code).toBe("012345");
    expect(issued.codeExpiresAt).toBe("2026-12-15T08:30:00.000Z");
    expect(suite.db.get(sql`select code_hash from account_actions where id=${issued.id}`)).toEqual({
      code_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
  });

  describe("redeeming invitation codes", () => {
    const keyRing = TOTP_KEY_RING;
    const now = new Date("2026-12-14T08:30:00Z");
    const redeem = (email: string, code: string, at: Date) =>
      run((tx) =>
        completeInvitationByCode(tx, {
          email,
          code,
          now: at,
          keyRing,
          password: "a new secure password",
          pin: "4321",
        }),
      );

    it("redeems the newest code exactly once before the deadline", async () => {
      const email = "invite-latest@x.com";
      const personId = await seedManager(suite.db, { email });
      await makePending(personId);
      vi.mocked(randomInt)
        .mockImplementationOnce(() => 123456)
        .mockImplementationOnce(() => 654321);
      for (const at of [new Date(now.getTime() - 1_000), now])
        await run((tx) =>
          issueAccountAction(tx, { personId, purpose: "invitation", keyRing, now: at }),
        );

      const beforeExpiry = new Date("2026-12-15T08:29:59.999Z");
      const check = (code: string, at: Date) =>
        checkTemporaryPassword(suite.db, { email, code, keyRing, now: at });
      await expect(check("123456", now)).resolves.toBeNull();
      await expect(check("654321", beforeExpiry)).resolves.toBe("invitation");
      await expect(redeem(email, "654321", beforeExpiry)).resolves.toMatchObject({
        personId,
        session: { token: expect.any(String) },
      });
      expect(
        suite.db.get(sql`select used_at from account_actions
        where person_id=${personId} and purpose='invitation' and created_at=${now.toISOString()}`),
      ).toEqual({ used_at: beforeExpiry.toISOString() });
      await expect(check("654321", beforeExpiry)).resolves.toBeNull();
    });

    it("refuses an unspent code at its deadline", async () => {
      const email = "invite-expired@x.com";
      const personId = await seedManager(suite.db, { email });
      await makePending(personId);
      const issued = await run((tx) =>
        issueAccountAction(tx, { personId, purpose: "invitation", keyRing, now }),
      );
      await expect(
        redeem(email, issued.code!, new Date("2026-12-15T08:30:00Z")),
      ).resolves.toBeNull();
    });

    it("retires an invitation at five refused entries even after the address block ends", async () => {
      const email = "invite-retired@x.com";
      const personId = await seedManager(suite.db, { email });
      await makePending(personId);
      vi.mocked(randomInt)
        .mockImplementationOnce(() => 123456)
        .mockImplementationOnce(() => 654321);
      const issue = (at: Date) =>
        run((tx) =>
          issueAccountAction(tx, {
            personId,
            purpose: "invitation",
            keyRing,
            now: at,
          }),
        );
      const check = (code: string, at: Date) =>
        checkTemporaryPassword(suite.db, { email, code, keyRing, now: at });
      const first = await issue(now);
      for (let attempt = 0; attempt < 5; attempt++) {
        await expect(check("000000", now)).resolves.toBeNull();
      }
      const afterBlock = new Date("2026-12-14T09:00:00Z");
      await expect(check(first.code!, afterBlock)).resolves.toBeNull();
      const fresh = await issue(afterBlock);
      await expect(check(fresh.code!, afterBlock)).resolves.toBe("invitation");
      await expect(redeem(email, fresh.code!, afterBlock)).resolves.toMatchObject({ personId });
    });

    it("shares the Dashboard attempt limit and preserves it when a manager resends an invitation", async () => {
      const email = "invite-limit@x.com";
      const personId = await seedManager(suite.db, { email });
      await makePending(personId);
      vi.mocked(randomInt)
        .mockImplementationOnce(() => 123456)
        .mockImplementationOnce(() => 654321);
      const issue = () =>
        run((tx) =>
          issueQueuedAccountAction(
            tx,
            { personId, params: { purpose: "invitation" } },
            { keyRing, now },
          ),
        );
      await issue();
      for (let attempt = 0; attempt < 5; attempt++)
        await expect(redeem(email, "000000", now)).resolves.toBeNull();

      const resent = await issue();
      expect(resent?.code).toBe("654321");
      await expect(redeem(email, "654321", now)).rejects.toMatchObject({
        code: "account_action.rate_limited",
      });
      await expect(
        run((tx) => assertPasswordResetAttemptAvailable(tx, email, now)),
      ).rejects.toMatchObject({ code: "account_action.rate_limited" });
      await expect(
        redeem(email, "654321", new Date("2026-12-14T09:00:00Z")),
      ).resolves.toMatchObject({ personId });
    });
  });

  it("does one password derivation for temporary password refusals", async () => {
    const active = "temporary-active@x.com";
    const pending = "temporary-pending@x.com";
    await seedManager(suite.db, { email: active });
    await makePending(await seedManager(suite.db, { email: pending }));
    for (const email of [active, pending, "temporary-unknown@x.com"]) {
      vi.mocked(scrypt).mockClear();
      await expect(
        checkTemporaryPassword(suite.db, { email, code: "012345", keyRing: TOTP_KEY_RING }),
      ).resolves.toBeNull();
      expect(scrypt).toHaveBeenCalledTimes(1);
    }
  });

  describe("PIN recovery codes", () => {
    const now = new Date("2026-03-10T12:00:00.000Z");
    const keyRing = TOTP_KEY_RING;

    it("shares the invitation attempt count between Dashboard and till", async () => {
      const email = "till-invitation-attempts@x.com";
      const personId = await seedManager(suite.db, { email });
      await makePending(personId);
      const issued = await run((tx) =>
        issueAccountAction(tx, { personId, purpose: "invitation", keyRing, now }),
      );
      const wrong = issued.code === "000000" ? "111111" : "000000";
      for (let attempt = 0; attempt < 4; attempt++) {
        await expect(
          run((tx) => checkPinRecoveryCode(tx, { email, code: wrong, keyRing, now }, "invitation")),
        ).resolves.toBe(false);
      }
      await expect(
        checkTemporaryPassword(suite.db, { email, code: wrong, keyRing, now }),
      ).resolves.toBeNull();
      await expect(
        run((tx) =>
          checkPinRecoveryCode(tx, { email, code: issued.code!, keyRing, now }, "invitation"),
        ),
      ).rejects.toMatchObject({
        code: "account_action.rate_limited",
        params: { retryAfterSeconds: 1800 },
      });
      const later = new Date(now.getTime() + 30 * 60_000);
      await expect(
        checkTemporaryPassword(suite.db, { email, code: issued.code!, keyRing, now: later }),
      ).resolves.toBeNull();
    });

    it("checks a code without using it, then uses it once to replace the PIN", async () => {
      const email = "pin-save@x.com";
      const personId = await seedManager(suite.db, { email });
      const issued = await run((tx) =>
        issueAccountAction(tx, { personId, purpose: "pin_recovery", keyRing, now }),
      );
      const input = { email, code: issued.code!, keyRing, now };
      await expect(run((tx) => checkPinRecoveryCode(tx, input))).resolves.toBe(true);
      const pinHash = hashPin("2468");
      await expect(run((tx) => completePinRecoveryByCode(tx, { ...input, pinHash }))).resolves.toBe(
        personId,
      );
      const stored = suite.db.get<{ pin_hash: string }>(
        sql`select pin_hash from persons where id=${personId}`,
      );
      await expect(verifyPin("2468", stored!.pin_hash)).resolves.toBe(true);
      await expect(run((tx) => checkPinRecoveryCode(tx, input))).resolves.toBe(false);
    });

    it("expires the code at ten minutes and retires it when the PIN changes", async () => {
      const email = "pin-retire@x.com";
      const personId = await seedManager(suite.db, { email });
      const issued = await run((tx) =>
        issueAccountAction(tx, { personId, purpose: "pin_recovery", keyRing, now }),
      );
      expect(issued.code).toMatch(/^\d{6}$/);
      const expiresAt = "2026-03-10T12:10:00.000Z";
      expect(issued.codeExpiresAt).toBe(expiresAt);
      const input = { email, code: issued.code!, keyRing, now };
      await expect(
        run((tx) => checkPinRecoveryCode(tx, { ...input, now: new Date(expiresAt) })),
      ).resolves.toBe(false);
      await run((tx) => replacePersonPin(tx, personId, hashPin("2468")));
      await expect(run((tx) => checkPinRecoveryCode(tx, input))).resolves.toBe(false);
    });

    it("refuses to issue or redeem a code after the person loses their PIN", async () => {
      const email = "pin-cleared-after-issue@x.com";
      const personId = await seedManager(suite.db, { email });
      const issue = () =>
        run((tx) => issueAccountAction(tx, { personId, purpose: "pin_recovery", keyRing, now }));
      const { code } = await issue();
      await suite.db.execute(sql`update persons set pin_hash=null where id=${personId}`);
      await expect(issue()).rejects.toMatchObject({ code: "person.transition_invalid" });
      const input = { email, code: code!, keyRing, now };
      await expect(run((tx) => checkPinRecoveryCode(tx, input))).resolves.toBe(false);
      const pinHash = hashPin("2468");
      await expect(
        run((tx) => completePinRecoveryByCode(tx, { ...input, pinHash })),
      ).resolves.toBeNull();
    });

    it("blocks lookup and resend after five bad codes without blocking password reset", async () => {
      const email = "pin-attempts@x.com";
      const personId = await seedManager(suite.db, { email });
      const issue = () =>
        run((tx) => issueAccountAction(tx, { personId, purpose: "pin_recovery", keyRing, now }));
      const issued = await issue();
      const wrong = issued.code === "000000" ? "111111" : "000000";
      for (let attempt = 0; attempt < 5; attempt++) {
        await expect(
          run((tx) =>
            checkPinRecoveryCode(tx, { email: email.toUpperCase(), code: wrong, keyRing, now }),
          ),
        ).resolves.toBe(false);
      }
      await expect(issue()).rejects.toMatchObject({
        code: "account_action.rate_limited",
        params: { retryAfterSeconds: 1800 },
      });
      await expect(
        run((tx) => checkPinRecoveryCode(tx, { email, code: issued.code!, keyRing, now })),
      ).rejects.toMatchObject({ code: "account_action.rate_limited" });
      await expect(
        run((tx) => issueAccountAction(tx, { personId, purpose: "password_reset", keyRing, now })),
      ).resolves.toMatchObject({
        code: expect.stringMatching(/^[2-9A-HJKMNP-Z]{4}(?:-[2-9A-HJKMNP-Z]{4}){2}$/),
      });
    });
  });

  describe("password reset codes", () => {
    const keyRing = TOTP_KEY_RING;
    const now = new Date("2026-03-10T12:00:00.000Z");
    const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

    async function issue(personId: string, issuedAt = now) {
      const action = await run((tx) =>
        issueAccountAction(tx, { personId, purpose: "password_reset", keyRing, now: issuedAt }),
      );
      expect(action.code).toEqual(
        expect.stringMatching(/^[2-9A-HJKMNP-Z]{4}(?:-[2-9A-HJKMNP-Z]{4}){2}$/),
      );
      return action;
    }

    function wrong(code: string) {
      return code === "AAAA-BBBB-CCCC" ? "DDDD-EEEE-FFFF" : "AAAA-BBBB-CCCC";
    }

    function redeem(email: string, code: string, attemptedAt = now) {
      return run((tx) =>
        completePasswordResetByCode(tx, {
          email,
          code,
          password: "a replacement password",
          keyRing,
          now: attemptedAt,
        }),
      );
    }

    it("only accepts the newest code for its intended account and consumes it once", async () => {
      const email = "code-owner@x.com";
      const personId = await seedManager(suite.db, { email });
      await seedManager(suite.db, { email: "code-other@x.com" });
      for (let i = 0; i < 24; i++) vi.mocked(randomInt).mockImplementationOnce(() => i);
      const older = await issue(personId);
      const newest = await issue(personId, later(1));
      expect(newest.code).toBe("EFGH-JKMN-PQRS");
      const typed = newest.code.toLowerCase().replaceAll("-", "");
      expect(
        await checkTemporaryPassword(suite.db, { email, code: typed, keyRing, now: later(1) }),
      ).toBe("password_reset");
      await expect(
        run((tx) =>
          completePasswordResetByCode(tx, {
            email,
            code: typed,
            password: newest.code!,
            keyRing,
            now: later(1),
          }),
        ),
      ).rejects.toMatchObject({ code: "password.temporary" });
      expect(await redeem("code-other@x.com", newest.code!, later(1))).toBeNull();
      for (let attempt = 0; attempt < 4; attempt++) {
        expect(await redeem(email, older.code!, later(1))).toBeNull();
      }
      expect(await redeem(` ${email.toUpperCase()} `, typed, later(1))).toEqual({
        personId,
        session: null,
      });
      expect(await redeem(email, newest.code!, later(1))).toBeNull();
      const fresh = await issue(personId, later(2));
      expect(await redeem(email, fresh.code!, later(2))).toMatchObject({ personId });
    });

    it("does the same password work with and without a pending reset or account", async () => {
      const active = "reset-active@x.com";
      const issued = "reset-issued@x.com";
      await seedManager(suite.db, { email: active });
      const reset = await issue(await seedManager(suite.db, { email: issued }));
      const code = wrong(reset.code);
      // Prune expired attempts from earlier cases before measuring writes.
      expect(
        await checkTemporaryPassword(suite.db, { email: issued, code: reset.code, keyRing, now }),
      ).toBe("password_reset");
      const writes = () => suite.db.all<{ n: number }>(sql`select total_changes() as n`)[0]!.n;
      const changes: number[] = [];
      for (const email of [active, issued, "reset-absent@x.com"]) {
        const before = writes();
        vi.mocked(scrypt).mockClear();
        expect(await checkTemporaryPassword(suite.db, { email, code, keyRing, now })).toBeNull();
        expect(scrypt).toHaveBeenCalledTimes(1);
        changes.push(writes() - before);
      }
      expect(changes[0]).toBeGreaterThan(0);
      expect(changes).toEqual([changes[0], changes[0], changes[0]]);
    });

    it("counts a suspended account's former code as a refusal", async () => {
      const email = "code-suspended@x.com";
      const personId = await seedManager(suite.db, { email });
      const action = await issue(personId);
      await suite.db.execute(sql`update persons set status = 'suspended' where id = ${personId}`);
      for (let attempt = 0; attempt < 5; attempt++) {
        expect(await redeem(email, action.code!)).toBeNull();
      }
      await expect(redeem(email, action.code!)).rejects.toMatchObject({
        code: "account_action.rate_limited",
      });
    });

    it("clears a future attempt count and refuses a future code after a clock correction", async () => {
      const email = "code-clock-correction@x.com";
      const personId = await seedManager(suite.db, { email });
      const action = await issue(personId);
      for (let attempt = 0; attempt < 5; attempt++) {
        expect(await redeem(email, wrong(action.code))).toBeNull();
      }
      await expect(redeem(email, action.code!)).rejects.toMatchObject({
        code: "account_action.rate_limited",
      });
      expect(await redeem("code-other-clock@x.com", wrong(action.code))).toBeNull();
      const corrected = new Date(now.getTime() - 1_000);
      await expect(
        run((tx) => assertPasswordResetAttemptAvailable(tx, email, corrected)),
      ).resolves.toBeUndefined();
      expect(await redeem(email, action.code!, corrected)).toBeNull();
      expect(
        suite.db.get(
          sql`select count from password_reset_attempts where expires_at=${later(30).toISOString()}`,
        ),
      ).toBeUndefined();
      expect(await redeem(email, action.code!)).toMatchObject({ personId });
    });

    it("expires after ten minutes and carries the attempt limit through another send", async () => {
      const email = "code-limit@x.com";
      const personId = await seedManager(suite.db, { email });
      const first = await issue(personId);
      expect(first.codeExpiresAt).toBe(later(10).toISOString());
      expect(await redeem(email, wrong(first.code))).toBeNull();
      expect(await redeem(email, first.code!, later(10))).toBeNull();
      const next = await issue(personId, later(29));
      expect(next.codeExpiresAt).toBe(later(39).toISOString());
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(await redeem(email, wrong(next.code), later(29))).toBeNull();
      }
      expect(await redeem(email, wrong(next.code), later(30))).toBeNull();
      await expect(redeem(email, next.code!, later(30))).rejects.toMatchObject({
        code: "account_action.rate_limited",
      });
      expect(
        await run((tx) =>
          issueQueuedAccountAction(
            tx,
            {
              personId,
              params: { purpose: "password_reset" },
            },
            { keyRing, now: later(59) },
          ),
        ),
      ).toBeNull();
      const fresh = await issue(personId, later(60));
      expect(await redeem(email, fresh.code!, later(60))).toMatchObject({ personId });
      expect(
        suite.db.get(
          sql`select count from password_reset_attempts where expires_at=${later(60).toISOString()}`,
        ),
      ).toBeUndefined();
    });
  });

  it("accepts the email-change code once and counts wrong guesses", async () => {
    const keyRing = { current: { version: 1, key: Buffer.alloc(32, 7) } };
    const personId = await seedManager(suite.db, { email: "code@x.com" });
    await suite.db.execute(
      sql`update persons set pending_email = 'changed@x.com', pending_email_folded = 'changed@x.com' where id = ${personId}`,
    );
    const issued = await run((tx) =>
      issueAccountAction(tx, {
        personId,
        purpose: "email_change",
        keyRing,
      }),
    );
    expect(issued.code).toMatch(/^\d{6}$/);

    await expect(
      run((tx) =>
        confirmEmailChangeByCode(tx, {
          personId,
          code: issued.code === "000000" ? "111111" : "000000",
          keyRing,
        }),
      ),
    ).resolves.toBeNull();
    const attempts = await suite.db.execute<{ code_attempts: number }>(
      sql`select code_attempts from account_actions where id = ${issued.id}`,
    );
    expect(attempts.rows[0]!.code_attempts).toBe(1);

    await expect(
      run((tx) =>
        confirmEmailChangeByCode(tx, {
          personId,
          code: issued.code!,
          keyRing,
        }),
      ),
    ).resolves.toBe("changed@x.com");
    await expect(
      run((tx) =>
        confirmEmailChangeByCode(tx, {
          personId,
          code: issued.code!,
          keyRing,
        }),
      ),
    ).resolves.toBeNull();
  });

  it("requires an invitation PIN and activates a pending account only after complete setup", async () => {
    const personId = await seedManager(suite.db, { email: "pending@x.com" });
    await makePending(personId);
    const issued = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "invitation", keyRing: TOTP_KEY_RING }),
    );

    await expect(
      run((tx) =>
        completeInvitationByCode(tx, {
          email: issued.email,
          code: issued.code!,
          keyRing: TOTP_KEY_RING,
          password: "a new secure password",
          pin: "",
        }),
      ),
    ).rejects.toMatchObject({ code: "pin.too_short" });

    vi.mocked(scrypt).mockClear();
    const completion = await run((tx) =>
      completeInvitationByCode(tx, {
        email: issued.email,
        code: issued.code!,
        keyRing: TOTP_KEY_RING,
        password: "a new secure password",
        pin: "4321",
      }),
    );
    expect(vi.mocked(scrypt).mock.calls.map(([secret]) => secret)).toEqual(
      expect.arrayContaining(["a new secure password", "4321"]),
    );
    expect(completion).toMatchObject({ personId, session: { personId } });
    const rows = await suite.db.execute<{ status: string; pin_hash: string | null }>(
      sql`select status, pin_hash from persons where id = ${personId}`,
    );
    expect(rows.rows[0]).toMatchObject({ status: "active", pin_hash: expect.any(String) });
    expect(
      suite.db.all(
        sql`select id from outgoing_mail where kind='security_change' and person_id=${personId}`,
      ),
    ).toEqual([]);
  });

  it("stores only a code hash and consumes an invitation into a fresh session", async () => {
    await seedManager(suite.db, { email: "usable-admin@example.test", role: "admin" });
    const personId = await seedManager(suite.db, {
      email: "new-person@x.com",
    });
    const oldSession = await run((tx) =>
      loginManager(tx, {
        email: "new-person@x.com",
        password: "correct horse",
        totpKeyRing: TOTP_KEY_RING,
      }),
    );
    await makePending(personId);
    const issued = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "invitation", keyRing: TOTP_KEY_RING }),
    );

    const stored = await suite.db.execute<{ code_hash: string; used_at: string | null }>(
      sql`select code_hash, used_at from account_actions where id = ${issued.id}`,
    );
    expect(stored.rows[0]!.code_hash).not.toBe(issued.code);
    expect(stored.rows[0]!.used_at).toBeNull();

    const completion = await run((tx) =>
      completeInvitationByCode(tx, {
        email: issued.email,
        code: issued.code!,
        keyRing: TOTP_KEY_RING,
        password: "a new secure password",
        pin: "4321",
      }),
    );
    expect(completion).toMatchObject({ personId, session: { personId } });
    const session = completion!.session!;
    expect(
      (await readActivityForPerson(suite.db, personId, { kinds: ["dashboard.signed_in"] })).map(
        (entry) => entry.data,
      ),
    ).toEqual([{ method: "password" }, { method: "invitation" }]);

    await expect(
      run((tx) =>
        loginManager(tx, {
          email: "new-person@x.com",
          password: "a new secure password",
          totpKeyRing: TOTP_KEY_RING,
        }),
      ),
    ).resolves.toMatchObject({ personId });
    const verified = await suite.db.execute<{ email_verified_at: string | null }>(
      sql`select email_verified_at from persons where id = ${personId}`,
    );
    expect(verified.rows[0]!.email_verified_at).not.toBeNull();
    const sessions = await suite.db.execute<{ token_hash: string; ended_at: string | null }>(
      sql`select token_hash, ended_at from dashboard_sessions
          where person_id = ${personId} order by created_at`,
    );
    expect(sessions.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ token_hash: hashSessionToken(session.token), ended_at: null }),
      ]),
    );

    expect(sessions.rows.some((row) => row.token_hash === hashSessionToken(oldSession.token))).toBe(
      false,
    );
    expect(
      await readActivityForPerson(suite.db, personId, { kinds: ["dashboard.signed_out"] }),
    ).toEqual([
      expect.objectContaining({
        data: { reason: "account_action_completed" },
        subjectId: personId,
        personId,
      }),
    ]);

    const outstanding = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "password_reset", keyRing: TOTP_KEY_RING }),
    );
    await suite.db
      .execute(sql`update dashboard_sessions set proved_at = ${new Date(Date.now() - 60_000).toISOString()}
      where token_hash = ${hashSessionToken(session.token)}`);
    await run((tx) =>
      updatePersonDetails(tx, {
        managementSessionId: session.token,
        personId,
        displayName: "New person",
        firstNames: "New",
        lastNames: "Person",
        telephone: null,
        email: "replacement@x.com",

        status: "active",
      }),
    );
    const changed = await suite.db.execute<{ email_verified_at: string | null }>(
      sql`select email_verified_at from persons where id = ${personId}`,
    );
    expect(changed.rows[0]!.email_verified_at).toBeNull();
    expect(
      suite.db.get(sql`select used_at from account_actions where id=${outstanding.id}`),
    ).toEqual({ used_at: expect.any(String) });
  });

  it("queues recovery without making a link, and leaves no mail for an unknown address", async () => {
    const personId = await seedManager(suite.db, { email: "queue-known@x.com" });
    const now = new Date("2026-11-09T12:00:00.000Z");
    await run((tx) =>
      queueAccountRecovery(tx, { email: " QUEUE-KNOWN@X.COM ", origin: "https://entry.test", now }),
    );
    const rows = suite.db.all(
      sql`select person_id, params, queued_at, not_after from outgoing_mail where person_id=${personId}`,
    );
    expect(rows).toEqual([
      {
        person_id: personId,
        params: JSON.stringify({ purpose: "password_reset", origin: "https://entry.test" }),
        queued_at: now.toISOString(),
        not_after: "2026-11-09T12:30:00.000Z",
      },
    ]);
    expect(suite.db.all(sql`select id from account_actions where person_id=${personId}`)).toEqual(
      [],
    );
    const before = suite.db.all(sql`select id from outgoing_mail`);
    await run((tx) =>
      queueAccountRecovery(tx, { email: "queue-unknown@x.com", origin: "https://entry.test", now }),
    );
    expect(suite.db.all(sql`select id from outgoing_mail`)).toEqual(before);
  });

  it("records the session's person as requested_by on an invitation", async () => {
    const inviter = await seedManager(suite.db, { email: "queue-inviter@x.com", role: "admin" });
    const personId = await seedManager(suite.db, { email: "queue-invited@x.com" });
    await makePending(personId);
    const session = await run((tx) =>
      loginManager(tx, {
        email: "queue-inviter@x.com",
        password: "correct horse",
        totpKeyRing: TOTP_KEY_RING,
      }),
    );
    await run((tx) =>
      queueInvitation(tx, {
        managementSessionId: session.token,
        personId,
        origin: "https://staff.test",
      }),
    );
    expect(
      suite.db.all(sql`select requested_by, params from outgoing_mail where person_id=${personId}`),
    ).toEqual([
      {
        requested_by: inviter,
        params: JSON.stringify({ purpose: "invitation", origin: "https://staff.test" }),
      },
    ]);
    expect(suite.db.all(sql`select id from account_actions where person_id=${personId}`)).toEqual(
      [],
    );
  });

  it("finds password-reset accounts by normalized email without revealing unknown addresses", async () => {
    const personId = await seedManager(suite.db, { email: "known@x.com" });
    await suite.db.execute(
      sql`update persons set email = 'Known@X.com', email_folded = 'known@x.com' where id = ${personId}`,
    );
    await expect(
      run((tx) => queuedRecoveryAction(tx, { email: "  KNOWN@X.COM  " })),
    ).resolves.toMatchObject({ personId, email: "Known@X.com", purpose: "password_reset" });
    await expect(
      run((tx) => queuedRecoveryAction(tx, { email: "unknown@x.com" })),
    ).resolves.toBeNull();
  });

  it("uses password recovery to issue an invitation code for a pending account", async () => {
    const personId = await seedManager(suite.db, { email: "recovery-pending@x.com" });
    await makePending(personId);
    const now = new Date("2026-09-11T12:00:00Z");
    const issued = await run((tx) =>
      queuedRecoveryAction(tx, {
        email: " RECOVERY-PENDING@X.COM ",
        now,
        keyRing: TOTP_KEY_RING,
      }),
    );
    expect(issued).toMatchObject({
      personId,
      purpose: "invitation",
      code: expect.stringMatching(/^\d{6}$/),
    });
    await expect(
      run((tx) =>
        completeInvitationByCode(tx, {
          email: issued!.email,
          code: issued!.code!,
          keyRing: TOTP_KEY_RING,
          password: "a replacement password",
          pin: "1234",
          now,
        }),
      ),
    ).resolves.toMatchObject({ personId, session: { personId } });
  });

  it("writes and then removes one reset row, for a person nobody has, when the address has no account", async () => {
    try {
      await suite.db.execute(
        sql`create table tmp_recovery_writes (op text not null, person_id text not null, mail_id text not null)`,
      );
      await suite.db
        .execute(sql`create trigger tmp_recovery_writes_insert after insert on outgoing_mail
        begin insert into tmp_recovery_writes values ('insert', new.person_id, new.id); end`);
      await suite.db
        .execute(sql`create trigger tmp_recovery_writes_delete after delete on outgoing_mail
        begin insert into tmp_recovery_writes values ('delete', old.person_id, old.id); end`);
      const known = await seedManager(suite.db, { email: "decoy-known@x.com" });
      await expect(
        run((tx) => queuedRecoveryAction(tx, { email: "decoy-unknown@x.com" })),
      ).resolves.toBeNull();
      const writes = (
        await suite.db.execute<{ op: string; person_id: string; mail_id: string }>(
          sql`select op, person_id, mail_id from tmp_recovery_writes order by rowid`,
        )
      ).rows;
      expect(writes.map((w) => w.op)).toEqual(["insert", "delete"]);
      expect(writes[1]).toMatchObject({
        person_id: writes[0]!.person_id,
        mail_id: writes[0]!.mail_id,
      });
      const owner = await suite.db.execute(
        sql`select id from persons where id = ${writes[0]!.person_id}`,
      );
      expect(owner.rows).toEqual([]);

      // A known address queues one mail and removes nothing.
      await suite.db.execute(sql`delete from tmp_recovery_writes`);
      await run((tx) => queuedRecoveryAction(tx, { email: "decoy-known@x.com" }));
      const knownWrites = (
        await suite.db.execute<{ op: string; person_id: string }>(
          sql`select op, person_id from tmp_recovery_writes order by rowid`,
        )
      ).rows;
      expect(knownWrites).toEqual([{ op: "insert", person_id: known }]);
    } finally {
      await suite.db.execute(sql`drop trigger if exists tmp_recovery_writes_insert`);
      await suite.db.execute(sql`drop trigger if exists tmp_recovery_writes_delete`);
      await suite.db.execute(sql`drop table if exists tmp_recovery_writes`);
    }
  });

  it("leaves none of the unknown address's decoy ids in the database file, before or after the checkpoint", async () => {
    // Read by another process: closing a descriptor this process opened on a live SQLite file can
    // release the engine's locks on it.
    const fileBytes = (files: string[]) =>
      Buffer.concat(
        files
          .filter((f) => existsSync(f))
          .map((f) => execFileSync("cat", [f], { maxBuffer: 1024 * 1024 * 1024 })),
      );
    const databaseFiles = async () => {
      const [{ file }] = (
        await suite.db.execute<{ file: string }>(
          sql`select file from pragma_database_list where name = 'main'`,
        )
      ).rows as [{ file: string }];
      return [file, `${file}-wal`];
    };
    // Scanned before the checkpoint too: the backup stream copies new pages out of the write-ahead file.
    const scans = async () => {
      const files = await databaseFiles();
      const beforeCheckpoint = fileBytes(files);
      const [checkpoint] = (
        await suite.db.execute<{ busy: number }>(sql`pragma wal_checkpoint(TRUNCATE)`)
      ).rows;
      expect(checkpoint!.busy).toBe(0);
      return { beforeCheckpoint, afterCheckpoint: fileBytes(files) };
    };
    const captured = async () =>
      (
        await suite.db.execute<{ person_id: string; mail_id: string; dedupe_key: string }>(
          sql`select person_id, mail_id, dedupe_key from decoy_ids order by rowid`,
        )
      ).rows;
    try {
      // Captured in the connection's temp database, so the capture writes nothing to the main file.
      await suite.db.execute(
        sql`create temp table decoy_ids (person_id text, mail_id text, dedupe_key text)`,
      );
      await suite.db
        .execute(sql`create temp trigger decoy_ids_insert after insert on main.outgoing_mail
        begin insert into decoy_ids values (new.person_id, new.id, new.dedupe_key); end`);
      // As on a box, so the change feed's own insert and delete rows are scanned too.
      await installChangeFeed(suite.db, CORE_CHANGE_SOURCES);
      await seedManager(suite.db, { email: "bytes-known@x.com" });
      await run((tx) =>
        queueAccountRecovery(tx, { email: "bytes-unknown@x.com", origin: "https://entry.test" }),
      );
      const [decoy] = await captured();
      const afterDecoy = await scans();
      // A failing run names the scan and the decoy id found in it.
      const found = Object.entries(afterDecoy).flatMap(([scan, bytes]) =>
        [decoy!.person_id, decoy!.mail_id, decoy!.dedupe_key]
          .filter((id) => bytes.includes(id))
          .map((id) => `${scan}: ${id}`),
      );
      expect(found).toEqual([]);

      // The known address's live mail is the control: a scan that finds nothing proves nothing.
      await run((tx) =>
        queueAccountRecovery(tx, { email: "bytes-known@x.com", origin: "https://entry.test" }),
      );
      const [, real] = await captured();
      const afterReal = await scans();
      expect(afterReal.beforeCheckpoint.includes(real!.mail_id)).toBe(true);
      expect(afterReal.afterCheckpoint.includes(real!.mail_id)).toBe(true);
    } finally {
      // Drops only the triggers that exist, so it is safe when the install never ran.
      await removeChangeFeed(suite.db);
      await suite.db.execute(sql`drop trigger if exists temp.decoy_ids_insert`);
      await suite.db.execute(sql`drop table if exists temp.decoy_ids`);
    }
  });

  it("leaves no reset link behind for an address with no account, and the next write still checks its person at once", async () => {
    const count = async () =>
      (
        await suite.db.execute<{ n: string }>(
          sql`select cast(count(*) as text) as n from account_actions`,
        )
      ).rows[0]!.n;
    const before = await count();
    await expect(
      run((tx) => queuedRecoveryAction(tx, { email: "nobody-at-all@x.com" })),
    ).resolves.toBeNull();
    expect(await count()).toBe(before);
    // Refused at the statement, not deferred to commit: the deferral ended with the decoy's
    // transaction. The delete lets a deferred check pass at commit, so only the statement can fail.
    const ghostId = randomUUID();
    const error = await captureError(() =>
      run(async (tx) => {
        await tx.execute(sql`insert into account_actions
          (id, person_id, purpose, code_hash, code_expires_at, created_at, expires_at)
          values (${ghostId}, ${randomUUID()}, 'password_reset', ${"0".repeat(64)}, '2026-10-01T00:10:00.000Z',
                  '2026-10-01T00:00:00.000Z', '2026-10-02T00:00:00.000Z')`);
        await tx.execute(sql`delete from account_actions where id = ${ghostId}`);
      }),
    );
    expect(engineErrorMessage(error)).toBe("FOREIGN KEY constraint failed");
    expect(await count()).toBe(before);
  });

  it("does not issue recovery actions for suspended or malformed accounts", async () => {
    const personId = await seedManager(suite.db, { email: "recovery-suspended@x.com" });
    await suite.db.execute(sql`update persons set status = 'suspended' where id = ${personId}`);
    for (const email of ["recovery-suspended@x.com", "malformed"]) {
      await expect(run((tx) => queuedRecoveryAction(tx, { email }))).resolves.toBeNull();
    }
  });
});

describe("issuing an account action refuses an account that cannot receive one", () => {
  it("refuses a person id that matches nobody", async () => {
    const personId = randomUUID();
    await expect(
      run((tx) =>
        issueAccountAction(tx, { personId, purpose: "password_reset", keyRing: TOTP_KEY_RING }),
      ),
    ).rejects.toMatchObject({ code: "person.not_found", params: { personId } });
  });

  it("refuses every purpose for a suspended person", async () => {
    const personId = await seedManager(suite.db, {
      email: "issue-suspended@x.com",
      status: "suspended",
    });
    for (const purpose of ["password_reset", "invitation", "email_change"] as const) {
      await expect(
        run((tx) => issueAccountAction(tx, { personId, purpose, keyRing: TOTP_KEY_RING })),
      ).rejects.toMatchObject({ code: "person.suspended", params: { personId } });
    }
  });

  it("issues an invitation only to a pending person and an email change only to an active one", async () => {
    const activeId = await seedManager(suite.db, { email: "issue-active@x.com" });
    expect(
      await codeOf(() =>
        run((tx) =>
          issueAccountAction(tx, {
            personId: activeId,
            purpose: "invitation",
            keyRing: TOTP_KEY_RING,
          }),
        ),
      ),
    ).toBe("person.transition_invalid");
    const pendingId = await seedManager(suite.db, { email: "issue-pending@x.com" });
    await makePending(pendingId);
    expect(
      await codeOf(() =>
        run((tx) =>
          issueAccountAction(tx, {
            personId: pendingId,
            keyRing: TOTP_KEY_RING,
            purpose: "email_change",
          }),
        ),
      ),
    ).toBe("person.transition_invalid");
  });

  it("refuses a person with no login email", async () => {
    const personId = await seedPerson(suite.db, "manager");
    expect(
      await codeOf(() =>
        run((tx) =>
          issueAccountAction(tx, { personId, purpose: "password_reset", keyRing: TOTP_KEY_RING }),
        ),
      ),
    ).toBe("person.email_invalid");
  });

  it("refuses an email change whose target address is missing or malformed", async () => {
    const personId = await seedManager(suite.db, { email: "issue-target@x.com" });
    for (const pendingEmail of [null, "not-an-address"]) {
      await suite.db.execute(
        sql`update persons set pending_email=${pendingEmail}, pending_email_folded = ${pendingEmail === null ? null : foldForUniqueness(pendingEmail)} where id=${personId}`,
      );
      expect(
        await codeOf(() =>
          run((tx) =>
            issueAccountAction(tx, { personId, purpose: "email_change", keyRing: TOTP_KEY_RING }),
          ),
        ),
      ).toBe("person.email_invalid");
    }
    const rows = await suite.db.execute<{ id: string }>(
      sql`select id from account_actions where person_id = ${personId}`,
    );
    expect(rows.rows).toEqual([]);
  });
});

describe("issuing an account action keeps a person's history of that purpose bounded", () => {
  const NOW = new Date("2026-10-01T12:00:00.000Z");

  async function seedAction(
    personId: string,
    purpose: "invitation" | "password_reset" | "email_change",
    state: "used" | "expired",
  ): Promise<string> {
    const id = randomUUID();
    const expiresAt = state === "expired" ? "2026-10-01T11:00:00.000Z" : "2026-10-01T13:00:00.000Z";
    const usedAt = state === "used" ? "2026-10-01T10:30:00.000Z" : null;
    await suite.db.execute(sql`insert into account_actions
      (id, person_id, purpose, code_hash, code_expires_at, created_at, expires_at, used_at)
      values (${id}, ${personId}, ${purpose}, ${randomBytes(32).toString("hex")}, ${expiresAt},
              '2026-10-01T10:00:00.000Z', ${expiresAt}, ${usedAt})`);
    return id;
  }

  async function actionsOf(
    personId: string,
    purpose: string,
  ): Promise<{ id: string; used_at: string | null }[]> {
    return (
      await suite.db.execute<{ id: string; used_at: string | null }>(
        sql`select id, used_at from account_actions
            where person_id = ${personId} and purpose = ${purpose} order by created_at, id`,
      )
    ).rows;
  }

  it("deletes the person's used and expired links of that purpose, leaving only the new one", async () => {
    const personId = await seedManager(suite.db, { email: "history-pruned@x.com" });
    for (let i = 0; i < 25; i++) {
      await seedAction(personId, "password_reset", "used");
      await seedAction(personId, "password_reset", "expired");
    }
    expect(await actionsOf(personId, "password_reset")).toHaveLength(50);
    const issued = await run((tx) =>
      queuedRecoveryAction(tx, { email: "history-pruned@x.com", now: NOW }),
    );
    expect(await actionsOf(personId, "password_reset")).toEqual([
      { id: issued!.id, used_at: null },
    ]);
  });

  it("retires a still-live link rather than deleting it, and deletes it on the issue after", async () => {
    const personId = await seedManager(suite.db, { email: "history-retired@x.com" });
    const issue = (now: Date) =>
      run((tx) =>
        issueAccountAction(tx, {
          personId,
          purpose: "password_reset",
          now,
          keyRing: TOTP_KEY_RING,
        }),
      );
    const first = await issue(NOW);
    const second = await issue(new Date(NOW.getTime() + 1_000));
    expect(await actionsOf(personId, "password_reset")).toEqual([
      { id: first.id, used_at: new Date(NOW.getTime() + 1_000).toISOString() },
      { id: second.id, used_at: null },
    ]);
    const third = await issue(new Date(NOW.getTime() + 2_000));
    expect(await actionsOf(personId, "password_reset")).toEqual([
      { id: second.id, used_at: new Date(NOW.getTime() + 2_000).toISOString() },
      { id: third.id, used_at: null },
    ]);
  });

  it("leaves dead links of another purpose, and another person's dead links, in place", async () => {
    const personId = await seedManager(suite.db, { email: "history-kept@x.com" });
    const otherId = await seedManager(suite.db, { email: "history-other@x.com" });
    const kept = {
      invitation: [
        await seedAction(personId, "invitation", "used"),
        await seedAction(personId, "invitation", "expired"),
      ],
      email_change: [
        await seedAction(personId, "email_change", "used"),
        await seedAction(personId, "email_change", "expired"),
      ],
      other: [
        await seedAction(otherId, "password_reset", "used"),
        await seedAction(otherId, "password_reset", "expired"),
      ],
    };
    await run((tx) =>
      issueAccountAction(tx, {
        personId,
        purpose: "password_reset",
        now: NOW,
        keyRing: TOTP_KEY_RING,
      }),
    );
    const ids = async (person: string, purpose: string) =>
      (await actionsOf(person, purpose)).map((row) => row.id).sort();
    expect(await ids(personId, "invitation")).toEqual([...kept.invitation].sort());
    expect(await ids(personId, "email_change")).toEqual([...kept.email_change].sort());
    expect(await ids(otherId, "password_reset")).toEqual([...kept.other].sort());
  });
});

describe("completing an account action whose person changed after it was issued", () => {
  it("refuses an invitation for a person who has lost their login email since, leaving them pending", async () => {
    const personId = await seedManager(suite.db, { email: "complete-invite-no-email@x.com" });
    await makePending(personId);
    const issued = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "invitation", keyRing: TOTP_KEY_RING }),
    );
    await suite.db.execute(
      sql`update persons set email = null, email_folded = null where id = ${personId}`,
    );
    await expect(
      run((tx) =>
        completeInvitationByCode(tx, {
          email: issued.email,
          code: issued.code!,
          keyRing: TOTP_KEY_RING,
          password: "a new secure password",
          pin: "4321",
        }),
      ),
    ).resolves.toBeNull();
    const person = await suite.db.execute<{
      status: string;
      password_hash: string | null;
      pin_hash: string | null;
    }>(sql`select status, password_hash, pin_hash from persons where id = ${personId}`);
    expect(person.rows).toEqual([{ status: "pending", password_hash: null, pin_hash: null }]);
    const action = await suite.db.execute<{ used_at: string | null }>(
      sql`select used_at from account_actions where id = ${issued.id}`,
    );
    expect(action.rows).toEqual([{ used_at: null }]);
  });

  it("refuses when the person's credential write touches no row", async () => {
    // Nothing between the status read and the write can remove the row inside one transaction, so
    // a trigger that silently skips the write stands in for it. Dropped in the `finally`.
    const personId = await seedManager(suite.db, { email: "complete-no-write@x.com" });
    const issued = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "password_reset", keyRing: TOTP_KEY_RING }),
    );
    await suite.db.execute(
      sql.raw(`create trigger tmp_skip_person_write before update on persons for each row
          when old.id = ${quoteLiteral(personId)} begin select raise(ignore); end`),
    );
    try {
      expect(
        await codeOf(() =>
          run((tx) =>
            completePasswordResetByCode(tx, {
              email: issued.email,
              code: issued.code!,
              keyRing: TOTP_KEY_RING,
              password: "a replacement secure password",
            }),
          ),
        ),
      ).toBe("account_action.invalid");
    } finally {
      await suite.db.execute(sql`drop trigger tmp_skip_person_write`);
    }
    const action = await suite.db.execute<{ used_at: string | null }>(
      sql`select used_at from account_actions where id = ${issued.id}`,
    );
    expect(action.rows).toEqual([{ used_at: null }]);
  });
});

describe("confirming an email change by code when the account moved on", () => {
  const keyRing = { current: { version: 1, key: Buffer.alloc(32, 23) } };

  async function requestChange(email: string, target: string) {
    const personId = await seedManager(suite.db, { email });
    await suite.db.execute(
      sql`update persons set pending_email = ${target}, pending_email_folded = ${target} where id = ${personId}`,
    );
    const issued = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "email_change", keyRing }),
    );
    return { personId, issued };
  }

  async function emailsOf(personId: string) {
    const rows = await suite.db.execute<{ email: string | null; pending_email: string | null }>(
      sql`select email, pending_email from persons where id = ${personId}`,
    );
    return rows.rows[0];
  }

  it("returns null and changes nothing when the claim on the proof writes no row", async () => {
    // One write transaction runs at a time, so no other writer can consume the proof between the
    // read and the claim; a trigger that silently skips the claim stands in for one. Dropped in the
    // `finally`.
    const { personId, issued } = await requestChange("claim-lost@x.com", "claim-lost-next@x.com");
    await suite.db.execute(
      sql.raw(`create trigger tmp_skip_claim before update of used_at on account_actions
          for each row when old.id = ${quoteLiteral(issued.id)} begin select raise(ignore); end`),
    );
    try {
      await expect(
        run((tx) => confirmEmailChangeByCode(tx, { personId, code: issued.code!, keyRing })),
      ).resolves.toBeNull();
    } finally {
      await suite.db.execute(sql`drop trigger tmp_skip_claim`);
    }
    expect(await emailsOf(personId)).toEqual({
      email: "claim-lost@x.com",
      pending_email: "claim-lost-next@x.com",
    });
  });

  it("refuses without consuming the proof when the pending address is gone", async () => {
    const { personId, issued } = await requestChange("withdrawn@x.com", "withdrawn-next@x.com");
    await suite.db.execute(
      sql`update persons set pending_email = null, pending_email_folded = null where id = ${personId}`,
    );
    await expect(
      run((tx) => confirmEmailChangeByCode(tx, { personId, code: issued.code!, keyRing })),
    ).resolves.toBeNull();
    expect(await emailsOf(personId)).toEqual({ email: "withdrawn@x.com", pending_email: null });
    const action = await suite.db.execute<{ used_at: string | null }>(
      sql`select used_at from account_actions where id = ${issued.id}`,
    );
    expect(action.rows[0]!.used_at).toBeNull();
  });

  it("refuses with person.email_taken when another person now holds the address", async () => {
    const { personId, issued } = await requestChange("race-a@x.com", "race-target@x.com");
    await seedManager(suite.db, { email: "race-target@x.com" });
    await expect(
      run((tx) => confirmEmailChangeByCode(tx, { personId, code: issued.code!, keyRing })),
    ).rejects.toMatchObject({
      code: "person.email_taken",
      params: { email: "race-target@x.com" },
    });
    expect(await emailsOf(personId)).toEqual({
      email: "race-a@x.com",
      pending_email: "race-target@x.com",
    });
    const action = await suite.db.execute<{ used_at: string | null }>(
      sql`select used_at from account_actions where id = ${issued.id}`,
    );
    expect(action.rows).toEqual([{ used_at: null }]);
  });

  it("passes any other refusal of the email write through untranslated", async () => {
    const { personId, issued } = await requestChange("other-refusal@x.com", "other-next@x.com");
    await suite.db.execute(
      sql.raw(`create trigger tmp_refuse_email before update of email on persons for each row
          when old.id = ${quoteLiteral(personId)} begin select raise(abort, 'refused by test trigger'); end`),
    );
    try {
      const error = await captureError(() =>
        run((tx) => confirmEmailChangeByCode(tx, { personId, code: issued.code!, keyRing })),
      );
      expect(isAppError(error)).toBe(false);
      expect(triggerRaised(error, "refused by test trigger")).toBe(true);
    } finally {
      await suite.db.execute(sql`drop trigger tmp_refuse_email`);
    }
  });
});

describe("an account action issued before a backward clock step", () => {
  const NOW = new Date("2026-10-01T12:00:00.000Z");
  const DAY_MS = 24 * 60 * 60 * 1000;
  const later = (ms: number) => new Date(NOW.getTime() + ms);

  async function issueReset(email: string, issuedAt: Date) {
    const personId = await seedManager(suite.db, { email });
    const issued = await run((tx) =>
      issueAccountAction(tx, {
        personId,
        purpose: "password_reset",
        now: issuedAt,
        keyRing: TOTP_KEY_RING,
      }),
    );
    return { personId, issued };
  }

  it("refuses a future email-change code after a backward clock step", async () => {
    const keyRing = { current: { version: 1, key: Buffer.alloc(32, 11) } };
    const personId = await seedManager(suite.db, { email: "step-code@x.com" });
    await suite.db.execute(
      sql`update persons set pending_email = 'step-changed@x.com', pending_email_folded = 'step-changed@x.com' where id = ${personId}`,
    );
    const issue = (now: Date) =>
      run((tx) =>
        issueAccountAction(tx, {
          personId,
          purpose: "email_change",
          keyRing,
          now,
        }),
      );
    const ahead = await issue(later(1));
    await expect(
      run((tx) => confirmEmailChangeByCode(tx, { personId, code: ahead.code!, keyRing, now: NOW })),
    ).resolves.toBeNull();
    const atClock = await issue(NOW);
    await expect(
      run((tx) =>
        confirmEmailChangeByCode(tx, { personId, code: atClock.code!, keyRing, now: NOW }),
      ),
    ).resolves.toBe("step-changed@x.com");
  });

  it("retires, rather than deletes, a link whose expiry is exactly its lifetime ahead when the next one is issued", async () => {
    const { personId, issued } = await issueReset("step-history-at@x.com", NOW);
    const next = await run((tx) =>
      issueAccountAction(tx, {
        personId,
        purpose: "password_reset",
        now: NOW,
        keyRing: TOTP_KEY_RING,
      }),
    );
    const rows = await suite.db.execute<{ id: string; used_at: string | null }>(
      sql`select id, used_at from account_actions
          where person_id = ${personId} and purpose = 'password_reset' order by used_at is null, id`,
    );
    expect(rows.rows).toEqual([
      { id: issued.id, used_at: NOW.toISOString() },
      { id: next.id, used_at: null },
    ]);
  });

  it("deletes a proof stamped beyond its lifetime on the next issue", async () => {
    const { personId, issued } = await issueReset("step-history@x.com", later(400 * DAY_MS));
    const next = await run((tx) =>
      issueAccountAction(tx, {
        personId,
        purpose: "password_reset",
        now: NOW,
        keyRing: TOTP_KEY_RING,
      }),
    );
    const rows = await suite.db.execute<{ id: string }>(
      sql`select id from account_actions
          where person_id = ${personId} and purpose = 'password_reset'`,
    );
    expect(rows.rows.map((row) => row.id)).toEqual([next.id]);
    expect(rows.rows.map((row) => row.id)).not.toContain(issued.id);
  });
});

describe("queued account actions", () => {
  const now = new Date("2026-11-09T12:00:00.000Z");
  it.each(["suspended", "accepted", "no-pending"])("issues nothing for %s", async (state) => {
    const personId = await seedManager(suite.db, { email: `queue-${state}@x.com` });
    if (state === "suspended")
      await suite.db.execute(sql`update persons set status = 'suspended' where id = ${personId}`);
    expect(
      await run((tx) =>
        issueQueuedAccountAction(
          tx,
          {
            personId,
            params: {
              purpose:
                state === "accepted"
                  ? "invitation"
                  : state === "no-pending"
                    ? "email_change"
                    : "password_reset",
            },
          },
          { now, keyRing: TOTP_KEY_RING },
        ),
      ),
    ).toBeNull();
  });
  it("reads the email change address at claim and stores no queued login", async () => {
    const personId = await seedManager(suite.db, { email: "queue-change@x.com" });
    await run((tx) => queueAccountMail(tx, { personId, purpose: "email_change", now }));
    const queued = await suite.db.execute<{
      params: string;
      recipient: string | null;
      not_after: string;
    }>(sql`select params,recipient,not_after from outgoing_mail where person_id=${personId}`);
    expect(queued.rows).toEqual([
      {
        params: JSON.stringify({ purpose: "email_change" }),
        recipient: null,
        not_after: "2026-11-09T12:30:00.000Z",
      },
    ]);
    await suite.db.execute(
      sql`update persons set pending_email = 'new-address@x.com', pending_email_folded = 'new-address@x.com' where id = ${personId}`,
    );
    expect(
      await run((tx) =>
        issueQueuedAccountAction(
          tx,
          { personId, params: { purpose: "email_change" } },
          { now, keyRing: TOTP_KEY_RING },
        ),
      ),
    ).toMatchObject({ email: "new-address@x.com", purpose: "email_change" });
  });
});

it("keeps the first outside sign-in email until a resend is due", async () => {
  const email = "outside-mail@example.test";
  const personId = await seedManager(suite.db, { email });
  const origin = "https://staff.example.org";
  const start = Date.now();
  const request = async (
    ms: number,
    codeRequest: "login" | "resend",
    password = "correct horse",
  ) => {
    const checked = await checkManagerPassword(suite.db, { email }, password);
    await withOutsideDashboard("staff.example.org", () =>
      run((tx) =>
        queueOutsideCode(tx, {
          email,
          password,
          checked,
          origin,
          now: new Date(start + ms),
          codeRequest,
        }),
      ),
    );
    return suite.db
      .select()
      .from(outgoingMail)
      .where(sql`${outgoingMail.personId} = ${personId}`)
      .orderBy(outgoingMail.seq);
  };
  expect(await request(0, "login", "wrong")).toEqual([]);
  const first = await request(0, "login");
  expect(first).toMatchObject([{ status: "pending", params: { purpose: "sign_in", origin } }]);
  expect(await request(59_999, "resend")).toEqual(first);
  expect(await request(60_000, "login")).toEqual(first);
  expect(await request(60_000, "resend")).toMatchObject([
    { id: first[0]!.id, status: "cancelled" },
    { status: "pending", params: { purpose: "sign_in", origin } },
  ]);
});

it("keeps a live outside reset usable when a second email is requested", async () => {
  const email = "outside-reset@example.test";
  const personId = await seedManager(suite.db, { email });
  await withOutsideDashboard("entry.test", async () => {
    const issue = () => run((tx) => queuedRecoveryAction(tx, { email }));
    const issued = await issue();
    expect(await issue()).toBeNull();
    const input = { email, code: issued!.code, keyRing: TOTP_KEY_RING };
    let resetCookie = "";
    expect(
      await checkTemporaryPassword(suite.db, {
        ...input,
        issueCookie: (value) => {
          resetCookie = value;
        },
      }),
    ).toBe("password_reset");
    const save = (cookie: string) =>
      completeDashboardPasswordReset(suite.db, {
        ...input,
        password: "my new password",
        resetCookie: cookie,
      });
    expect(await save("")).toBeNull();
    expect(await save(resetCookie)).toMatchObject({ personId });
  });
});
