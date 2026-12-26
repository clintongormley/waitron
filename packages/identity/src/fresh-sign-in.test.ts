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
import { loginManager } from "./manager-login.js";
import { replaceRecoveryCodes } from "./mfa.js";
import { verifyOwnCredentials } from "./profile.js";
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

const PROOF_REQUIRED = "management_session.proof_required";
const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
type Login = {
  by: "password" | "passkey" | "google";
  authenticator?: true;
  sends?: ("totp" | "wrong-totp" | "recovery-code")[];
};

/** Signs a new administrator in through the login itself. */
async function signIn({ by, authenticator, sends = [] }: Login) {
  const email = `${crypto.randomUUID()}@example.test`;
  const personId = await seedManager(suite.db, { email, role: "admin" });
  const codes = authenticator
    ? await withTransaction(suite.db, async (tx) => {
        const totpSecret = sealText({ current: TOTP_KEY_RING.current }, "totp", SECRET);
        await tx
          .update(persons)
          .set(withFoldedPersonChanges({ totpSecret }))
          .where(eq(persons.id, personId));
        return replaceRecoveryCodes(tx, personId);
      })
    : [];
  const { token } = await withTransaction(suite.db, async (tx) => {
    if (by === "google") {
      await completeGoogleLink(tx, { personId, subject: personId });
      return loginWithGoogle(tx, { subject: personId });
    }
    if (by === "passkey") {
      await tx
        .insert(webauthnCredentials)
        .values({ personId, credentialId: personId, publicKey: "AQID", counter: 0 });
      const { challengeHandle } = await beginPasskeyAuthentication(tx, { rpId: "localhost" });
      return finishPasskeyAuthentication(tx, {
        challengeHandle,
        response: { id: personId } as never,
        rpId: "localhost",
        origin: "http://localhost",
      });
    }
    return loginManager(tx, {
      email,
      password: "correct horse",
      totpKeyRing: TOTP_KEY_RING,
      ...(sends.includes("totp") ? { totp: generateSync({ secret: SECRET }) } : {}),
      ...(sends.includes("wrong-totp") ? { totp: "wrong" } : {}),
      ...(sends.includes("recovery-code") ? { recoveryCode: codes[0] } : {}),
    });
  });
  return { personId, token };
}

const refusedWith = async (
  token: string,
  options?: Parameters<typeof requireFreshManagementSignIn>[2],
) => {
  try {
    await withTransaction(suite.db, (tx) => requireFreshManagementSignIn(tx, token, options));
    return "";
  } catch (error) {
    return (error as { code: string }).code;
  }
};

it.each<[string, Login, { any: boolean; noRecoveryCode: boolean; passwordOnly: boolean }]>([
  ["a password", { by: "password" }, { any: true, noRecoveryCode: true, passwordOnly: true }],
  [
    "a password and the authenticator's code",
    { by: "password", authenticator: true, sends: ["totp"] },
    { any: true, noRecoveryCode: true, passwordOnly: true },
  ],
  [
    "a password and a recovery code",
    { by: "password", authenticator: true, sends: ["recovery-code"] },
    { any: true, noRecoveryCode: false, passwordOnly: false },
  ],
  [
    "a password and a recovery code tried after a wrong code",
    { by: "password", authenticator: true, sends: ["wrong-totp", "recovery-code"] },
    { any: true, noRecoveryCode: false, passwordOnly: false },
  ],
  [
    "a password, the authenticator's code and a recovery code nobody needed",
    { by: "password", authenticator: true, sends: ["totp", "recovery-code"] },
    { any: true, noRecoveryCode: true, passwordOnly: true },
  ],
  ["a passkey", { by: "passkey" }, { any: true, noRecoveryCode: true, passwordOnly: false }],
  [
    "a passkey, with an authenticator set up",
    { by: "passkey", authenticator: true },
    { any: false, noRecoveryCode: false, passwordOnly: false },
  ],
  ["Google", { by: "google" }, { any: false, noRecoveryCode: false, passwordOnly: false }],
])("a login by %s counts as far as what was given", async (_name, login, counts) => {
  const { token } = await signIn(login);
  const answer = (yes: boolean) => (yes ? "" : PROOF_REQUIRED);
  expect({
    any: await refusedWith(token),
    noRecoveryCode: await refusedWith(token, { allowRecoveryCode: false }),
    passwordOnly: await refusedWith(token, { passwordOnly: true }),
  }).toEqual({
    any: answer(counts.any),
    noRecoveryCode: answer(counts.noRecoveryCode),
    passwordOnly: answer(counts.passwordOnly),
  });
});

it.each(["invitation", "setup"] as const)(
  "a session opened by %s does not count",
  async (method) => {
    const { personId } = await openManagementSession(suite.db, "admin");
    const { token } = await withTransaction(suite.db, (tx) =>
      startManagementSession(tx, { method, personId }),
    );
    expect(await refusedWith(token)).toBe(PROOF_REQUIRED);
  },
);

it.each(["password", "passkey"] as const)(
  "a %s login counts for less than 15 minutes, however often it is used",
  async (by) => {
    const { token } = await signIn({ by });
    for (const at of ["12:05:00.000", "12:14:59.000", "12:14:59.999"]) {
      vi.setSystemTime(new Date(`2026-11-09T${at}Z`));
      expect(await refusedWith(token)).toBe("");
    }
    vi.setSystemTime(new Date("2026-11-09T12:15:00.000Z"));
    expect(await refusedWith(token)).toBe(PROOF_REQUIRED);
  },
);

it("a login on one browser proves nothing for an older session of the same person", async () => {
  const older = await openManagementSession(suite.db, "admin");
  const { email } = (
    await suite.db.select().from(persons).where(eq(persons.id, older.personId))
  )[0]!;
  const newer = await withTransaction(suite.db, (tx) =>
    loginManager(tx, { email: email!, password: "correct horse", totpKeyRing: TOTP_KEY_RING }),
  );
  expect(await refusedWith(newer.token)).toBe("");
  expect(await refusedWith(older.token)).toBe(PROOF_REQUIRED);
});

it.each(["password", "passkey"] as const)(
  "changing your own sign-in details asks again after a %s login",
  async (by) => {
    const { token, personId } = await signIn({ by });
    const change = () =>
      withTransaction(suite.db, (tx) =>
        verifyOwnCredentials(tx, { managementSessionId: token, keyRing: TOTP_KEY_RING }),
      );
    expect(await refusedWith(token)).toBe("");
    expect(await refusedWith(token, { loginCounts: false })).toBe(PROOF_REQUIRED);
    expect(await codeOf(change)).toBe(PROOF_REQUIRED);

    vi.setSystemTime(new Date("2026-11-09T12:00:00.001Z"));
    await suite.db
      .update(dashboardSessions)
      .set({ provedAt: new Date().toISOString(), proofMethod: by })
      .where(eq(dashboardSessions.tokenHash, hashSessionToken(token)));
    await expect(change()).resolves.toMatchObject({ id: personId });
  },
);
