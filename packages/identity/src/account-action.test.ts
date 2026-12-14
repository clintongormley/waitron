import { foldForUniqueness } from "@waitron/db";
import { randomBytes, randomUUID, randomInt, scrypt } from "node:crypto";
import {
  CORE_MIGRATIONS,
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
  ACCOUNT_ACTION_TTL_MS,
  assertPasswordResetAttemptAvailable,
  completeAccountAction,
  completeInvitationByCode,
  completePasswordResetByCode,
  completePinRecoveryByCode,
  checkPinRecoveryCode,
  checkTemporaryPassword,
  confirmEmailChangeByCode,
  inspectAccountAction,
  issueAccountAction,
  queueAccountMail,
  issueQueuedAccountAction,
  queueAccountRecovery,
  queueInvitation,
  type AccountMailParams,
} from "./account-action.js";
import { loginManager } from "./manager-login.js";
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

async function queuedRecoveryAction(tx: Transaction, input: { email: string; now?: Date }) {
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
        { now: input.now ?? new Date() },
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
    const personId = await seedManager(suite.db, { email: "reset-sessions@x.com" });
    await run((tx) =>
      loginManager(tx, {
        email: "reset-sessions@x.com",
        password: "correct horse",
        totpKeyRing: TOTP_KEY_RING,
      }),
    );
    const proof = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "password_reset" }),
    );
    await run((tx) =>
      completeAccountAction(tx, {
        token: proof.token,
        purpose: "password_reset",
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
  });

  it("issues the pending invitee a six-digit code valid for 24 hours", async () => {
    const personId = await seedManager(suite.db, { email: "invitation-code@x.com" });
    await makePending(personId);
    const now = new Date("2026-12-14T08:30:00Z");
    vi.mocked(randomInt).mockImplementationOnce(() => 12345);

    const issued = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "invitation", keyRing: TOTP_KEY_RING, now }),
    );

    expect(issued.code).toBe("012345");
    expect(issued.codeExpiresAt).toBe("2026-12-15T08:30:00.000Z");
    expect(suite.db.get(sql`select code_hash from account_actions where id=${issued.id}`)).toEqual({
      code_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    await expect(
      run((tx) => inspectAccountAction(tx, { token: issued.token, purpose: "invitation", now })),
    ).rejects.toMatchObject({ code: "account_action.invalid" });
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
      ).resolves.toMatchObject({ code: expect.stringMatching(/^\d{6}$/) });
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
      expect(action.code).toEqual(expect.stringMatching(/^\d{6}$/));
      return action;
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
      vi.mocked(randomInt)
        .mockImplementationOnce(() => 123456)
        .mockImplementationOnce(() => 987);
      const older = await issue(personId);
      const newest = await issue(personId, later(1));
      expect(newest.code).toBe("000987");
      const link = { token: newest.token, purpose: "password_reset" as const, now: later(1) };
      await expect(run((tx) => inspectAccountAction(tx, link))).rejects.toMatchObject({
        code: "account_action.invalid",
      });
      await expect(
        run((tx) => completeAccountAction(tx, { ...link, password: "a replacement password" })),
      ).rejects.toMatchObject({ code: "account_action.invalid" });
      expect(await redeem("code-other@x.com", newest.code!, later(1))).toBeNull();
      for (let attempt = 0; attempt < 4; attempt++) {
        expect(await redeem(email, older.code!, later(1))).toBeNull();
      }
      expect(await redeem(` ${email.toUpperCase()} `, newest.code!, later(1))).toEqual({
        personId,
        session: null,
      });
      expect(await redeem(email, newest.code!, later(1))).toBeNull();
      const fresh = await issue(personId, later(2));
      expect(await redeem(email, fresh.code!, later(2))).toMatchObject({ personId });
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
      vi.mocked(randomInt).mockImplementationOnce(() => 123456);
      const action = await issue(personId);
      for (let attempt = 0; attempt < 5; attempt++) {
        expect(await redeem(email, "654321")).toBeNull();
      }
      await expect(redeem(email, action.code!)).rejects.toMatchObject({
        code: "account_action.rate_limited",
      });
      expect(await redeem("code-other-clock@x.com", "654321")).toBeNull();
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
      vi.mocked(randomInt)
        .mockImplementationOnce(() => 123456)
        .mockImplementationOnce(() => 567890)
        .mockImplementationOnce(() => 246810);
      const first = await issue(personId);
      expect(first.codeExpiresAt).toBe(later(10).toISOString());
      expect(await redeem(email, "654321")).toBeNull();
      expect(await redeem(email, first.code!, later(10))).toBeNull();
      const next = await issue(personId, later(29));
      expect(next.codeExpiresAt).toBe(later(39).toISOString());
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(await redeem(email, "654321", later(29))).toBeNull();
      }
      expect(await redeem(email, "654321", later(30))).toBeNull();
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

  it("inspects an invitation proof without consuming it, then completes the same action", async () => {
    const personId = await seedManager(suite.db, { email: "inspect@x.com" });
    await makePending(personId);
    const issued = await run((tx) => issueAccountAction(tx, { personId, purpose: "invitation" }));
    await expect(
      run((tx) => inspectAccountAction(tx, { token: issued.token, purpose: "invitation" })),
    ).resolves.toEqual({ email: "inspect@x.com", purpose: "invitation" });
    await expect(
      run((tx) =>
        completeAccountAction(tx, {
          token: issued.token,
          purpose: "invitation",
          password: "a new secure password",
          pin: "4321",
        }),
      ),
    ).resolves.toMatchObject({ personId });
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
    const issued = await run((tx) => issueAccountAction(tx, { personId, purpose: "invitation" }));

    await expect(
      run((tx) =>
        completeAccountAction(tx, {
          token: issued.token,
          purpose: "invitation",
          password: "a new secure password",
        }),
      ),
    ).rejects.toMatchObject({ code: "pin.too_short" });

    vi.mocked(scrypt).mockClear();
    const completion = await run((tx) =>
      completeAccountAction(tx, {
        token: issued.token,
        purpose: "invitation",
        password: "a new secure password",
        pin: "4321",
      }),
    );
    expect(vi.mocked(scrypt).mock.calls.map(([secret]) => secret)).toEqual(
      expect.arrayContaining(["a new secure password", "4321"]),
    );
    expect(completion.personId).toBe(personId);
    expect(completion.session).not.toBeNull();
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

  it("stores only a token hash and consumes an invitation into a fresh session", async () => {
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
    const issued = await run((tx) => issueAccountAction(tx, { personId, purpose: "invitation" }));

    const stored = await suite.db.execute<{ token_hash: string; used_at: string | null }>(
      sql`select token_hash, used_at from account_actions where id = ${issued.id}`,
    );
    expect(stored.rows[0]!.token_hash).not.toContain(issued.token);
    expect(stored.rows[0]!.used_at).toBeNull();

    const completion = await run((tx) =>
      completeAccountAction(tx, {
        token: issued.token,
        purpose: "invitation",
        password: "a new secure password",
        pin: "4321",
      }),
    );
    expect(completion.personId).toBe(personId);
    expect(completion.session).not.toBeNull();
    const session = completion.session!;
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
      issueAccountAction(tx, { personId, purpose: "password_reset" }),
    );
    await suite.db.execute(sql`update dashboard_sessions set proved_at = ${new Date().toISOString()}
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
      await codeOf(() =>
        run((tx) =>
          completeAccountAction(tx, {
            token: outstanding.token,
            purpose: "password_reset",
            password: "another secure password",
          }),
        ),
      ),
    ).toBe("account_action.invalid");
  });

  it("invalidates an earlier action of the same purpose", async () => {
    const personId = await seedManager(suite.db, { email: "resend@x.com" });
    await makePending(personId);
    const first = await run((tx) => issueAccountAction(tx, { personId, purpose: "invitation" }));
    const second = await run((tx) => issueAccountAction(tx, { personId, purpose: "invitation" }));
    expect(
      await codeOf(() =>
        run((tx) =>
          completeAccountAction(tx, {
            token: first.token,
            purpose: "invitation",
            password: "a new secure password",
            pin: "4321",
          }),
        ),
      ),
    ).toBe("account_action.invalid");
    await expect(
      run((tx) =>
        completeAccountAction(tx, {
          token: second.token,
          purpose: "invitation",
          password: "a new secure password",
          pin: "4321",
        }),
      ),
    ).resolves.toMatchObject({ personId });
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

  it("uses the recovery entry to issue a setup link for a pending account", async () => {
    const personId = await seedManager(suite.db, { email: "recovery-pending@x.com" });
    await makePending(personId);
    const now = new Date("2026-09-11T12:00:00Z");
    const issued = await run((tx) =>
      queuedRecoveryAction(tx, { email: " RECOVERY-PENDING@X.COM ", now }),
    );
    expect(issued).toMatchObject({ personId, purpose: "invitation" });
    expect(issued?.code).toBeUndefined();
    expect(Date.parse(issued!.expiresAt) - now.getTime()).toBe(ACCOUNT_ACTION_TTL_MS.invitation);
    await expect(
      run((tx) =>
        completeAccountAction(tx, {
          token: issued!.token,
          purpose: "password_reset",
          password: "a replacement password",
          now,
        }),
      ),
    ).rejects.toMatchObject({ code: "account_action.invalid" });
    await expect(
      run((tx) =>
        completeAccountAction(tx, {
          token: issued!.token,
          purpose: "invitation",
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
          (id, person_id, purpose, token_hash, created_at, expires_at)
          values (${ghostId}, ${randomUUID()}, 'password_reset', ${"0".repeat(64)},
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

  it("changes the password without opening a session that bypasses an enrolled authenticator", async () => {
    const personId = await seedManager(suite.db, { email: "mfa-reset@x.com" });
    await suite.db.execute(
      sql`update persons set totp_secret = 'sealed-placeholder' where id = ${personId}`,
    );
    const issued = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "password_reset" }),
    );
    await expect(
      run((tx) =>
        completeAccountAction(tx, {
          token: issued.token,
          purpose: "password_reset",
          password: "a replacement secure password",
        }),
      ),
    ).resolves.toEqual({ personId, session: null });
    const person = await suite.db.execute<{ totp_secret: string | null }>(
      sql`select totp_secret from persons where id = ${personId}`,
    );
    expect(person.rows[0]!.totp_secret).toBe("sealed-placeholder");
    expect(
      suite.db.all(
        sql`select person_id, params from outgoing_mail where kind='security_change' and person_id=${personId}`,
      ),
    ).toEqual([{ person_id: personId, params: JSON.stringify({ change: "password_changed" }) }]);
    await expect(
      run((tx) =>
        completeAccountAction(tx, {
          token: issued.token,
          purpose: "password_reset",
          password: "a replacement secure password",
        }),
      ),
    ).rejects.toMatchObject({ code: "account_action.invalid" });
    expect(
      suite.db.all(
        sql`select id from outgoing_mail where kind='security_change' and person_id=${personId}`,
      ),
    ).toHaveLength(1);
  });

  it("refuses an expired token", async () => {
    const personId = await seedManager(suite.db, { email: "expired@x.com" });
    const now = new Date("2026-09-08T12:00:00.000Z");
    const issued = await run((tx) =>
      issueAccountAction(tx, {
        personId,
        purpose: "password_reset",
        now,
      }),
    );
    expect(Date.parse(issued.expiresAt) - now.getTime()).toBe(ACCOUNT_ACTION_TTL_MS.password_reset);
    expect(
      await codeOf(() =>
        run((tx) =>
          completeAccountAction(tx, {
            token: issued.token,
            purpose: "password_reset",
            password: "a new secure password",
            now: new Date(Date.parse(issued.expiresAt) + 1),
          }),
        ),
      ),
    ).toBe("account_action.invalid");
  });

  it("refuses a valid token presented for the wrong purpose without consuming it", async () => {
    const personId = await seedManager(suite.db, { email: "purpose@x.com" });
    await makePending(personId);
    const issued = await run((tx) => issueAccountAction(tx, { personId, purpose: "invitation" }));
    expect(
      await codeOf(() =>
        run((tx) =>
          completeAccountAction(tx, {
            token: issued.token,
            purpose: "password_reset",
            password: "a new secure password",
          }),
        ),
      ),
    ).toBe("account_action.invalid");
    await expect(
      run((tx) =>
        completeAccountAction(tx, {
          token: issued.token,
          purpose: "invitation",
          password: "a new secure password",
          pin: "4321",
        }),
      ),
    ).resolves.toMatchObject({ personId });
  });
});

describe("issuing an account action refuses an account that cannot receive one", () => {
  it("refuses a person id that matches nobody", async () => {
    const personId = randomUUID();
    await expect(
      run((tx) => issueAccountAction(tx, { personId, purpose: "password_reset" })),
    ).rejects.toMatchObject({ code: "person.not_found", params: { personId } });
  });

  it("refuses every purpose for a suspended person", async () => {
    const personId = await seedManager(suite.db, {
      email: "issue-suspended@x.com",
      status: "suspended",
    });
    for (const purpose of ["password_reset", "invitation", "email_change"] as const) {
      await expect(
        run((tx) => issueAccountAction(tx, { personId, purpose })),
      ).rejects.toMatchObject({ code: "person.suspended", params: { personId } });
    }
  });

  it("issues an invitation only to a pending person and an email change only to an active one", async () => {
    const activeId = await seedManager(suite.db, { email: "issue-active@x.com" });
    expect(
      await codeOf(() =>
        run((tx) => issueAccountAction(tx, { personId: activeId, purpose: "invitation" })),
      ),
    ).toBe("person.transition_invalid");
    const pendingId = await seedManager(suite.db, { email: "issue-pending@x.com" });
    await makePending(pendingId);
    expect(
      await codeOf(() =>
        run((tx) =>
          issueAccountAction(tx, {
            personId: pendingId,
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
        run((tx) => issueAccountAction(tx, { personId, purpose: "password_reset" })),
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
          run((tx) => issueAccountAction(tx, { personId, purpose: "email_change" })),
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
      (id, person_id, purpose, token_hash, created_at, expires_at, used_at)
      values (${id}, ${personId}, ${purpose}, ${randomBytes(32).toString("hex")},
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
      run((tx) => issueAccountAction(tx, { personId, purpose: "password_reset", now }));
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
    await run((tx) => issueAccountAction(tx, { personId, purpose: "password_reset", now: NOW }));
    const ids = async (person: string, purpose: string) =>
      (await actionsOf(person, purpose)).map((row) => row.id).sort();
    expect(await ids(personId, "invitation")).toEqual([...kept.invitation].sort());
    expect(await ids(personId, "email_change")).toEqual([...kept.email_change].sort());
    expect(await ids(otherId, "password_reset")).toEqual([...kept.other].sort());
  });
});

describe("inspecting an account action", () => {
  it("accepts a password-reset proof for an active person without consuming it", async () => {
    const personId = await seedManager(suite.db, { email: "inspect-reset@x.com" });
    const issued = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "password_reset" }),
    );
    await expect(
      run((tx) => inspectAccountAction(tx, { token: issued.token, purpose: "password_reset" })),
    ).resolves.toEqual({ email: "inspect-reset@x.com", purpose: "password_reset" });
    const row = await suite.db.execute<{ used_at: string | null }>(
      sql`select used_at from account_actions where id = ${issued.id}`,
    );
    expect(row.rows).toEqual([{ used_at: null }]);
  });

  it("refuses an unknown token", async () => {
    expect(
      await codeOf(() =>
        run((tx) =>
          inspectAccountAction(tx, { token: "no-such-token", purpose: "password_reset" }),
        ),
      ),
    ).toBe("account_action.invalid");
  });

  it("refuses a live proof whose person has since lost their login email", async () => {
    const personId = await seedManager(suite.db, { email: "inspect-no-email@x.com" });
    const issued = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "password_reset" }),
    );
    await suite.db.execute(
      sql`update persons set email = null, email_folded = null where id = ${personId}`,
    );
    expect(
      await codeOf(() =>
        run((tx) => inspectAccountAction(tx, { token: issued.token, purpose: "password_reset" })),
      ),
    ).toBe("account_action.invalid");
  });

  it("refuses a live invitation whose person is no longer pending", async () => {
    const personId = await seedManager(suite.db, { email: "inspect-activated@x.com" });
    await makePending(personId);
    const issued = await run((tx) => issueAccountAction(tx, { personId, purpose: "invitation" }));
    await suite.db.execute(sql`update persons set status = 'active' where id = ${personId}`);
    expect(
      await codeOf(() =>
        run((tx) => inspectAccountAction(tx, { token: issued.token, purpose: "invitation" })),
      ),
    ).toBe("account_action.invalid");
  });
});

describe("completing an account action whose person changed after it was issued", () => {
  it("refuses a password reset for a person suspended since, leaving the password and the proof untouched", async () => {
    const personId = await seedManager(suite.db, { email: "complete-suspended@x.com" });
    const issued = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "password_reset" }),
    );
    const before = await suite.db.execute<{ password_hash: string }>(
      sql`select password_hash from persons where id = ${personId}`,
    );
    await suite.db.execute(sql`update persons set status = 'suspended' where id = ${personId}`);
    expect(
      await codeOf(() =>
        run((tx) =>
          completeAccountAction(tx, {
            token: issued.token,
            purpose: "password_reset",
            password: "a replacement secure password",
          }),
        ),
      ),
    ).toBe("account_action.invalid");
    const after = await suite.db.execute<{ password_hash: string }>(
      sql`select password_hash from persons where id = ${personId}`,
    );
    expect(after.rows).toEqual(before.rows);
    const action = await suite.db.execute<{ used_at: string | null }>(
      sql`select used_at from account_actions where id = ${issued.id}`,
    );
    expect(action.rows).toEqual([{ used_at: null }]);
  });

  it("refuses an invitation whose person was activated since", async () => {
    const personId = await seedManager(suite.db, { email: "complete-activated@x.com" });
    await makePending(personId);
    const issued = await run((tx) => issueAccountAction(tx, { personId, purpose: "invitation" }));
    await suite.db.execute(sql`update persons set status = 'active' where id = ${personId}`);
    expect(
      await codeOf(() =>
        run((tx) =>
          completeAccountAction(tx, {
            token: issued.token,
            purpose: "invitation",
            password: "a new secure password",
            pin: "4321",
          }),
        ),
      ),
    ).toBe("account_action.invalid");
  });

  it("refuses a password reset for a person who has lost their login email since, leaving the password and the proof untouched", async () => {
    const personId = await seedManager(suite.db, { email: "complete-no-email@x.com" });
    const issued = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "password_reset" }),
    );
    const before = await suite.db.execute<{ password_hash: string }>(
      sql`select password_hash from persons where id = ${personId}`,
    );
    await suite.db.execute(
      sql`update persons set email = null, email_folded = null where id = ${personId}`,
    );
    expect(
      await codeOf(() =>
        run((tx) =>
          completeAccountAction(tx, {
            token: issued.token,
            purpose: "password_reset",
            password: "a replacement secure password",
          }),
        ),
      ),
    ).toBe("account_action.invalid");
    const after = await suite.db.execute<{ password_hash: string }>(
      sql`select password_hash from persons where id = ${personId}`,
    );
    expect(after.rows).toEqual(before.rows);
    const action = await suite.db.execute<{ used_at: string | null }>(
      sql`select used_at from account_actions where id = ${issued.id}`,
    );
    expect(action.rows).toEqual([{ used_at: null }]);
  });

  it("refuses an invitation for a person who has lost their login email since, leaving them pending", async () => {
    const personId = await seedManager(suite.db, { email: "complete-invite-no-email@x.com" });
    await makePending(personId);
    const issued = await run((tx) => issueAccountAction(tx, { personId, purpose: "invitation" }));
    await suite.db.execute(
      sql`update persons set email = null, email_folded = null where id = ${personId}`,
    );
    expect(
      await codeOf(() =>
        run((tx) =>
          completeAccountAction(tx, {
            token: issued.token,
            purpose: "invitation",
            password: "a new secure password",
            pin: "4321",
          }),
        ),
      ),
    ).toBe("account_action.invalid");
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

  it("still replaces the password of a person who keeps their login email", async () => {
    const email = "complete-keeps-email@x.com";
    const personId = await seedManager(suite.db, { email });
    const issued = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "password_reset" }),
    );
    await run((tx) =>
      completeAccountAction(tx, {
        token: issued.token,
        purpose: "password_reset",
        password: "a replacement secure password",
      }),
    );
    await expect(
      run((tx) =>
        loginManager(tx, {
          email,
          password: "a replacement secure password",
          totpKeyRing: TOTP_KEY_RING,
        }),
      ),
    ).resolves.toMatchObject({ personId });
    expect(
      await codeOf(() =>
        run((tx) =>
          loginManager(tx, { email, password: "correct horse", totpKeyRing: TOTP_KEY_RING }),
        ),
      ),
    ).toBe("password.invalid");
  });

  it("refuses a claimed proof whose person row does not exist", async () => {
    // The foreign key refuses this state, so it is built inside ONE transaction with
    // `defer_foreign_keys` moving the check to commit: the proof is pointed at an id no person has,
    // completion refuses first, and the rollback means the check never runs.
    const personId = await seedManager(suite.db, { email: "complete-ghost@x.com" });
    const issued = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "password_reset" }),
    );
    const ghost = randomUUID();
    expect(
      await codeOf(() =>
        run(async (tx) => {
          await tx.run(sql`pragma defer_foreign_keys = on`);
          await tx.run(
            sql`update account_actions set person_id = ${ghost} where id = ${issued.id}`,
          );
          return completeAccountAction(tx, {
            token: issued.token,
            purpose: "password_reset",
            password: "a replacement secure password",
          });
        }),
      ),
    ).toBe("account_action.invalid");
  });

  it("refuses when the person's credential write touches no row", async () => {
    // Nothing between the status read and the write can remove the row inside one transaction, so
    // a trigger that silently skips the write stands in for it. Dropped in the `finally`.
    const personId = await seedManager(suite.db, { email: "complete-no-write@x.com" });
    const issued = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "password_reset" }),
    );
    await suite.db.execute(
      sql.raw(`create trigger tmp_skip_person_write before update on persons for each row
          when old.id = ${quoteLiteral(personId)} begin select raise(ignore); end`),
    );
    try {
      expect(
        await codeOf(() =>
          run((tx) =>
            completeAccountAction(tx, {
              token: issued.token,
              purpose: "password_reset",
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
      issueAccountAction(tx, { personId, purpose: "password_reset", now: issuedAt }),
    );
    return { personId, issued };
  }

  async function outcome(fn: () => Promise<unknown>): Promise<string> {
    try {
      await fn();
      return "accepted";
    } catch (error) {
      return isAppError(error) ? error.code : `not an AppError: ${String(error)}`;
    }
  }
  const complete = (token: string, purpose: "password_reset" | "invitation", now: Date) =>
    outcome(() =>
      run((tx) =>
        completeAccountAction(tx, {
          token,
          purpose,
          password: "a new secure password",
          ...(purpose === "invitation" ? { pin: "4321" } : {}),
          now,
        }),
      ),
    );
  const inspect = (token: string, purpose: "password_reset" | "invitation", now: Date) =>
    outcome(() => run((tx) => inspectAccountAction(tx, { token, purpose, now })));

  it("refuses a password-reset link whose expiry lies more than its lifetime ahead of the clock", async () => {
    const { issued } = await issueReset("step-reset@x.com", later(400 * DAY_MS));
    expect(await inspect(issued.token, "password_reset", NOW)).toBe("account_action.invalid");
    expect(await complete(issued.token, "password_reset", NOW)).toBe("account_action.invalid");
  });

  it("refuses a link issued one millisecond ahead of the clock, and accepts one issued at it", async () => {
    const ahead = await issueReset("step-reset-1ms@x.com", later(1));
    expect(await inspect(ahead.issued.token, "password_reset", NOW)).toBe("account_action.invalid");
    expect(await complete(ahead.issued.token, "password_reset", NOW)).toBe(
      "account_action.invalid",
    );
    const atClock = await issueReset("step-reset-at@x.com", NOW);
    expect(await inspect(atClock.issued.token, "password_reset", NOW)).toBe("accepted");
    expect(await complete(atClock.issued.token, "password_reset", NOW)).toBe("accepted");
  });

  it("measures an invitation against the invitation's own day, not a reset's half hour", async () => {
    const personId = await seedManager(suite.db, { email: "step-invite@x.com" });
    await makePending(personId);
    const issued = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "invitation", now: NOW }),
    );
    const anHourEarlier = later(-60 * 60 * 1000);
    expect(await inspect(issued.token, "invitation", anHourEarlier)).toBe("account_action.invalid");
    expect(await inspect(issued.token, "invitation", NOW)).toBe("accepted");
    expect(await complete(issued.token, "invitation", NOW)).toBe("accepted");
  });

  it("refuses an email-change code whose link lies more than its lifetime ahead of the clock", async () => {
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
      issueAccountAction(tx, { personId, purpose: "password_reset", now: NOW }),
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

  it("deletes a link stamped beyond its lifetime when the next one is issued, as it deletes an expired one", async () => {
    const { personId, issued } = await issueReset("step-history@x.com", later(400 * DAY_MS));
    const next = await run((tx) =>
      issueAccountAction(tx, { personId, purpose: "password_reset", now: NOW }),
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
          { now },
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
        issueQueuedAccountAction(tx, { personId, params: { purpose: "email_change" } }, { now }),
      ),
    ).toMatchObject({ email: "new-address@x.com", purpose: "email_change" });
  });
});
