import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sealText } from "@waitron/credentials";
import {
  CORE_MIGRATIONS,
  dashboardSessions,
  persons,
  webauthnCredentials,
  withFoldedPersonChanges,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { eq } from "drizzle-orm";
import { generateSync } from "otplib";
import { codeOf, openManagementSession, seedManager, TOTP_KEY_RING } from "../test/fixtures.js";
import { completeGoogleLink, loginWithGoogle } from "./google-oidc.js";
import { loginManager, loginManagerById } from "./manager-login.js";
import { replaceRecoveryCodes } from "./mfa.js";
import {
  beginOwnTotpEnrollment,
  finishOwnTotpEnrollment,
  verifyOwnCredentials,
} from "./profile.js";
import { endManagementSession, startManagementSession } from "./management-session.js";
import { hashSessionToken } from "./session-token.js";
import { requireFreshManagementSignIn } from "./fresh-sign-in.js";

vi.mock("@simplewebauthn/server", async (orig) => ({
  ...(await orig<typeof import("@simplewebauthn/server")>()),
  verifyAuthenticationResponse: async () => ({
    verified: true,
    authenticationInfo: { newCounter: 0 },
  }),
}));

import { beginPasskeyAuthentication, finishPasskeyAuthentication } from "./passkey.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-09T12:00:00.000Z"));
});
afterEach(() => vi.useRealTimers());

it.each([
  [null, "management_session.proof_required"],
  ["2026-11-09T11:45:00.001Z", ""],
  ["2026-11-09T11:45:00.000Z", "management_session.proof_required"],
  ["2026-11-09T12:00:00.001Z", "management_session.proof_required"],
  ["invalid", "management_session.proof_required"],
] as const)("judges session proof %s", async (provedAt, code) => {
  const { token } = await openManagementSession(suite.db, "admin");
  await suite.db
    .update(dashboardSessions)
    .set({ provedAt })
    .where(eq(dashboardSessions.tokenHash, hashSessionToken(token)));
  const check = () => withTransaction(suite.db, (tx) => requireFreshManagementSignIn(tx, token));
  if (code === "") await expect(check()).resolves.toMatchObject({ personId: expect.any(String) });
  else expect(await codeOf(check)).toBe(code);
});

it("proof reuse neither extends the window nor proves another browser, and logout ends it", async () => {
  const { token, personId } = await openManagementSession(suite.db, "admin");
  const other = await withTransaction(suite.db, (tx) =>
    startManagementSession(tx, { method: "password", personId }),
  );
  await suite.db
    .update(dashboardSessions)
    .set({ provedAt: "2026-11-09T11:59:00.000Z" })
    .where(eq(dashboardSessions.tokenHash, hashSessionToken(token)));
  for (let i = 0; i < 2; i++)
    await withTransaction(suite.db, (tx) => requireFreshManagementSignIn(tx, token));
  const [row] = await suite.db
    .select()
    .from(dashboardSessions)
    .where(eq(dashboardSessions.tokenHash, hashSessionToken(token)));
  expect(row!.provedAt).toBe("2026-11-09T11:59:00.000Z");
  expect(await codeOf(() => requireFreshManagementSignIn(suite.db, other.token))).toBe(
    "management_session.proof_required",
  );
  await withTransaction(suite.db, (tx) => endManagementSession(tx, token, "signed_out"));
  expect(await codeOf(() => requireFreshManagementSignIn(suite.db, token))).toBe(
    "management_session.required",
  );
});

it.each([
  ["password", ""],
  ["passkey", ""],
  ["recovery-code", "management_session.proof_required"],
  [null, "management_session.proof_required"],
] as const)("handover requires proof without recovery codes: %s", async (proofMethod, code) => {
  const { token } = await openManagementSession(suite.db, "admin");
  await suite.db
    .update(dashboardSessions)
    .set({ provedAt: "2026-11-09T11:59:00.000Z", proofMethod })
    .where(eq(dashboardSessions.tokenHash, hashSessionToken(token)));
  const check = () =>
    withTransaction(suite.db, (tx) =>
      requireFreshManagementSignIn(tx, token, { allowRecoveryCode: false }),
    );
  if (code === "") await expect(check()).resolves.toMatchObject({ personId: expect.any(String) });
  else expect(await codeOf(check)).toBe(code);
  await expect(
    withTransaction(suite.db, (tx) => requireFreshManagementSignIn(tx, token)),
  ).resolves.toMatchObject({ personId: expect.any(String) });
});

it.each([
  ["password", ""],
  ["passkey", "management_session.proof_required"],
  ["recovery-code", "management_session.proof_required"],
] as const)(
  "a password-only check accepts only a password proof: %s",
  async (proofMethod, code) => {
    const { token } = await openManagementSession(suite.db, "admin");
    await suite.db
      .update(dashboardSessions)
      .set({ provedAt: "2026-11-09T11:59:00.000Z", proofMethod })
      .where(eq(dashboardSessions.tokenHash, hashSessionToken(token)));
    const check = () =>
      withTransaction(suite.db, (tx) =>
        requireFreshManagementSignIn(tx, token, { passwordOnly: true }),
      );
    if (code === "") await expect(check()).resolves.toMatchObject({ personId: expect.any(String) });
    else expect(await codeOf(check)).toBe(code);
  },
);

const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
type By = "password" | "passkey" | "google" | "invitation" | "setup";
type Code = "totp" | "wrong-totp" | "recovery-code";

/** Signs a new administrator in through the login itself; `codes` is null without an authenticator. */
async function signIn(by: By, codes: Code[] | null = null) {
  const email = `${crypto.randomUUID()}@example.test`;
  const personId = await seedManager(suite.db, { email, role: "admin" });
  const { token } = await withTransaction(suite.db, async (tx) => {
    let recovery: string[] = [];
    if (codes !== null) {
      const totpSecret = sealText({ current: TOTP_KEY_RING.current }, "totp", SECRET);
      await tx
        .update(persons)
        .set(withFoldedPersonChanges({ totpSecret }))
        .where(eq(persons.id, personId));
      recovery = await replaceRecoveryCodes(tx, personId);
    }
    if (by === "google") {
      await completeGoogleLink(tx, { personId, subject: personId });
      return loginWithGoogle(tx, { subject: personId });
    }
    if (by === "passkey") {
      await tx
        .insert(webauthnCredentials)
        .values({ personId, credentialId: personId, publicKey: "AQID", counter: 0 });
      const site = { rpId: "localhost", origin: "http://localhost" };
      const { challengeHandle } = await beginPasskeyAuthentication(tx, site);
      const response = { id: personId } as never;
      return finishPasskeyAuthentication(tx, { challengeHandle, response, ...site });
    }
    if (by !== "password") return startManagementSession(tx, { method: by, personId });
    const totp = codes?.includes("totp") ? generateSync({ secret: SECRET }) : "wrong";
    return loginManager(tx, {
      email,
      password: "correct horse",
      totpKeyRing: TOTP_KEY_RING,
      ...(codes?.some((code) => code !== "recovery-code") ? { totp } : {}),
      ...(codes?.includes("recovery-code") ? { recoveryCode: recovery[0] } : {}),
    });
  });
  return { personId, token };
}

const counts = (token: string, options?: Parameters<typeof requireFreshManagementSignIn>[2]) =>
  withTransaction(suite.db, (tx) => requireFreshManagementSignIn(tx, token, options)).then(
    () => true,
    (error: { code?: string }) => {
      if (error.code !== "management_session.proof_required") throw error;
      return false;
    },
  );

it.each<[By, Code[] | null, any: boolean, noRecoveryCode: boolean, passwordOnly: boolean]>([
  ["password", null, true, true, true],
  ["password", ["totp"], true, true, true],
  ["password", ["recovery-code"], true, false, false],
  ["password", ["wrong-totp", "recovery-code"], true, false, false],
  ["password", ["totp", "recovery-code"], true, true, true],
  ["passkey", null, true, true, false],
  ["passkey", [], false, false, false],
  ["google", null, false, false, false],
  ["invitation", null, false, false, false],
  ["setup", null, false, false, false],
])(
  "a login by %s with codes %j counts as far as what was given",
  async (by, codes, ...expected) => {
    const { token } = await signIn(by, codes);
    expect([
      await counts(token),
      await counts(token, { allowRecoveryCode: false }),
      await counts(token, { passwordOnly: true }),
    ]).toEqual(expected);
  },
);

it.each(["password", "passkey"] as const)(
  "a %s login counts for less than 15 minutes, however often it is used",
  async (by) => {
    const { token } = await signIn(by);
    for (const [at, expected] of [
      ["12:05:00.000", true],
      ["12:14:59.000", true],
      ["12:14:59.999", true],
      ["12:15:00.000", false],
    ] as const) {
      vi.setSystemTime(new Date(`2026-11-09T${at}Z`));
      expect(await counts(token), at).toBe(expected);
    }
  },
);

it("a login on one browser proves nothing for an older session of the same person", async () => {
  const { token, personId } = await openManagementSession(suite.db, "admin");
  const login = { personId, password: "correct horse", totpKeyRing: TOTP_KEY_RING };
  const newer = await withTransaction(suite.db, (tx) => loginManagerById(tx, login));
  expect(await counts(newer.token)).toBe(true);
  expect(await counts(token)).toBe(false);
});

it("setting up an authenticator on one browser ends the proof on the person's other sessions, and nobody else's", async () => {
  const { token: other, personId } = await signIn("passkey");
  const { token: colleague } = await signIn("passkey");
  const { token } = await withTransaction(suite.db, (tx) =>
    startManagementSession(tx, { method: "password", personId }),
  );
  await suite.db
    .update(dashboardSessions)
    .set({ provedAt: "2026-11-09T11:59:00.000Z", proofMethod: "password" })
    .where(eq(dashboardSessions.tokenHash, hashSessionToken(token)));
  expect(await counts(other)).toBe(true);
  const own = { managementSessionId: token, keyRing: TOTP_KEY_RING };
  await withTransaction(suite.db, async (tx) => {
    const { enrollmentId, secret } = await beginOwnTotpEnrollment(tx, own);
    await finishOwnTotpEnrollment(tx, { ...own, enrollmentId, code: generateSync({ secret }) });
  });
  expect([await counts(other), await counts(token), await counts(colleague)]).toEqual([
    false,
    true,
    true,
  ]);
});

it.each(["password", "passkey"] as const)(
  "changing your own sign-in details asks again after a %s login",
  async (by) => {
    const { token, personId } = await signIn(by);
    const own = { managementSessionId: token, keyRing: TOTP_KEY_RING };
    const change = () => withTransaction(suite.db, (tx) => verifyOwnCredentials(tx, own));
    expect(await counts(token)).toBe(true);
    expect(await codeOf(change)).toBe("management_session.proof_required");

    vi.setSystemTime(new Date("2026-11-09T12:00:00.001Z"));
    await suite.db
      .update(dashboardSessions)
      .set({ provedAt: new Date().toISOString(), proofMethod: by })
      .where(eq(dashboardSessions.tokenHash, hashSessionToken(token)));
    await expect(change()).resolves.toMatchObject({ id: personId });
  },
);
