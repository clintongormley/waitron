import { seedPersons } from "../test/person-rows.js";
import { createHash } from "node:crypto";
import {
  CORE_MIGRATIONS,
  recordActivity,
  withTransaction,
  persons,
  signInChallenges,
  webauthnCredentials,
  recoveryCodes,
  tillSessions,
  dashboardSessions,
  accountActions,
  withFoldedPersonChanges,
} from "@waitron/db";
import type { Database } from "@waitron/db";
import { seedDevice, seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { IDENTITY_PERSONAL_DATA } from "./personal-data.js";
import { SECRET_HASH_PREFIX } from "./secret-hash.js";
import { openFreshManagementSession, openManagementSession } from "../test/fixtures.js";
import { endManagementSession, startManagementSession } from "./management-session.js";
import { deactivatePerson } from "./staff.js";
import { codeOf } from "../test/fixtures.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

/** A 64-character hex value unique to `seed`, the shape the hash columns require. */
const hash64 = (seed: string): string => createHash("sha256").update(seed).digest("hex");

/** A timestamp unique to `year` and `n`: every row in the fixture gets its own. */
const at = (year: number, n: number): string =>
  new Date(Date.UTC(year, 0, 1, 0, n, 0)).toISOString();

interface Seeded {
  readonly personId: string;
  /** Every secret written for this person; none may appear in any file. */
  readonly secrets: readonly string[];
  /** Values distinct to this person, for the "only hers" check. */
  readonly distinct: readonly string[];
}

async function seedFixtureVenue(db: Database): Promise<void> {
  await seedVenue(db, {
    name: "Main",
    invoiceLocales: ["en"],
  });
}

/** A person with a distinct value in every exported column, and rows in every table. */
async function seedFull(db: Database, who: string, year: number): Promise<Seeded> {
  const s = (name: string) => `${who}-${name}`;
  const t = (n: number) => at(year, n);
  const secrets = {
    pinHash: `${SECRET_HASH_PREFIX}${s("pin-salt-secret")}$${s("pin-hash-secret")}`,
    passwordHash: s("password-hash-secret"),
    totpSecret: s("totp-ciphertext-secret"),
    googleSubject: s("google-subject-secret"),
    credentialIds: [s("credential-id-one"), s("credential-id-two")],
    publicKeys: [s("public-key-one"), s("public-key-two")],
    recoveryHashes: [1, 2, 3, 4, 5].map((n) => hash64(s(`recovery-${n}`))),
    deviceTokens: [hash64(s("device-session-token")), hash64(s("device-session-token-two"))],
    dashboardTokens: [hash64(s("dashboard-token-open")), hash64(s("dashboard-token-ended"))],
    actionTokens: ["invitation", "reset", "change"].map((p) => hash64(s(`action-token-${p}`))),
    actionCodes: ["invitation", "reset", "change"].map((p) => hash64(s(`action-code-${p}`))),
    enrollmentCiphertexts: [s("enrollment-ciphertext-one"), s("enrollment-ciphertext-two")],
    challenges: [
      s("passkey-challenge-one"),
      s("passkey-challenge-two"),
      s("passkey-check-challenge"),
    ],
    stateHashes: [hash64(s("google-state-one")), hash64(s("google-state-two"))],
    nonces: [s("google-nonce-one"), s("google-nonce-two")],
    verifiers: [s("google-verifier-one"), s("google-verifier-two")],
  };
  const [person] = await seedPersons(db, {
    displayName: s("Display"),
    displayNameFolded: s("display").toLowerCase(),
    firstNames: s("First"),
    lastNames: s("Last"),
    telephone: `+44 7700 ${year}`,
    pinHash: secrets.pinHash,
    passwordHash: secrets.passwordHash,
    totpSecret: secrets.totpSecret,
    locale: who === "marta" ? "es" : "en",
    passkeyOfferedAt: t(1),
    email: `${who}@example.test`,
    pendingEmail: `${who}.new@example.test`,
    emailVerifiedAt: t(2),
    googleSubject: secrets.googleSubject,
    role: who === "marta" ? "supervisor" : "manager",
    status: "active",
    createdAt: t(0),
  });
  const personId = person!.id;

  // Inserted later-first, so the export's ordering is what puts them in order.
  await db.insert(webauthnCredentials).values([
    {
      personId,
      credentialId: secrets.credentialIds[1]!,
      publicKey: secrets.publicKeys[1]!,
      counter: 7,
      transports: '["usb"]',
      aaguid: null,
      createdAt: t(4),
      lastUsedAt: null,
    },
    {
      personId,
      credentialId: secrets.credentialIds[0]!,
      publicKey: secrets.publicKeys[0]!,
      counter: 3,
      transports: '["internal"]',
      aaguid:
        who === "marta"
          ? "bada5566-a7aa-401f-bd96-45619a55120d"
          : "d548826e-79b4-db40-a3d8-11116f7e8349",
      createdAt: t(3),
      lastUsedAt: t(5),
    },
  ]);

  await db.insert(recoveryCodes).values(
    secrets.recoveryHashes.map((codeHash, i) => ({
      personId,
      codeHash,
      createdAt: t(6 + i),
      usedAt: i < 2 ? t(11 + i) : null,
    })),
  );

  const { deviceId } = await seedDevice(db, {
    label: s("Bar tablet"),
  });
  const { deviceId: secondDeviceId } = await seedDevice(db, {
    label: s("Kitchen phone"),
  });
  // Later-first, as for every list below.
  await db.insert(tillSessions).values([
    {
      personId,
      deviceId: secondDeviceId,
      tokenHash: secrets.deviceTokens[1]!,
      openedAt: t(34),
      endedAt: null,
    },
    {
      personId,
      deviceId,
      tokenHash: secrets.deviceTokens[0]!,
      openedAt: t(13),
      endedAt: t(14),
    },
  ]);

  await db.insert(dashboardSessions).values([
    {
      personId,
      tokenHash: secrets.dashboardTokens[0]!,
      createdAt: t(17),
      lastSeenAt: t(18),
      provedAt: t(18),
      proofMethod: "password",
      endedAt: null,
    },
    {
      personId,
      tokenHash: secrets.dashboardTokens[1]!,
      createdAt: t(15),
      lastSeenAt: t(16),
      endedAt: t(19),
    },
  ]);

  await withTransaction(db, async (tx) => {
    await recordActivity(tx, {
      kind: "dashboard.signed_out",
      subjectId: personId,
      personId,
      data: { reason: "signed_out" },
      at: new Date(t(19)),
    });
    await recordActivity(tx, {
      kind: "dashboard.signed_in",
      subjectId: personId,
      personId,
      data: { method: "passkey" },
      at: new Date(t(17)),
    });
    await recordActivity(tx, {
      kind: "dashboard.signed_in",
      subjectId: personId,
      personId,
      data: { method: "password" },
      at: new Date(t(15)),
    });
  });

  await db.insert(accountActions).values([
    {
      personId,
      purpose: "email_change",
      tokenHash: secrets.actionTokens[2]!,
      codeHash: secrets.actionCodes[2]!,
      codeExpiresAt: t(28),
      codeAttempts: 3,
      createdAt: t(26),
      expiresAt: t(27),
      usedAt: null,
    },
    {
      personId,
      purpose: "invitation",
      tokenHash: secrets.actionTokens[0]!,
      codeHash: secrets.actionCodes[0]!,
      codeExpiresAt: t(22),
      codeAttempts: 1,
      createdAt: t(20),
      expiresAt: t(21),
      usedAt: t(23),
    },
    {
      personId,
      purpose: "password_reset",
      tokenHash: secrets.actionTokens[1]!,
      codeHash: secrets.actionCodes[1]!,
      codeExpiresAt: t(25),
      codeAttempts: 2,
      createdAt: t(24),
      expiresAt: t(29),
      usedAt: null,
    },
  ]);

  await db.insert(signInChallenges).values([
    {
      personId,
      kind: "totp_enrolment",
      encryptedSecret: secrets.enrollmentCiphertexts[0]!,
      createdAt: t(30),
      expiresAt: t(31),
    },
  ]);
  // The third is a fresh sign-in check of a passkey the person already holds, not a setup.
  await db.insert(signInChallenges).values([
    {
      personId,
      challenge: secrets.challenges[1]!,
      createdAt: t(37),
      expiresAt: t(38),
      kind: "passkey_registration",
    },
    {
      personId,
      challenge: secrets.challenges[0]!,
      createdAt: t(32),
      expiresAt: t(33),
      kind: "passkey_registration",
    },
    {
      personId,
      challenge: secrets.challenges[2]!,
      createdAt: t(39),
      expiresAt: t(40),
      kind: "passkey_check",
    },
  ]);
  await db.insert(signInChallenges).values(
    [1, 0].map((i) => ({
      personId,
      kind: "google_link" as const,
      createdAt: t(0),
      stateHash: secrets.stateHashes[i]!,
      nonce: secrets.nonces[i]!,
      verifier: secrets.verifiers[i]!,
      expiresAt: i === 0 ? t(33) : t(38),
    })),
  );

  return {
    personId,
    secrets: Object.values(secrets).flat(),
    distinct: [
      personId,
      s("Display"),
      s("First"),
      s("Last"),
      `+44 7700 ${year}`,
      `${who}@example.test`,
      `${who}.new@example.test`,
      `${who}.changed@example.test`,
      s("Laptop key"),
      s("Phone key"),
      s("Bar tablet"),
      s("Kitchen phone"),
      ...(who === "marta" ? [] : ["Bitwarden"]),
      ...Array.from({ length: 39 }, (_, n) => t(n)),
    ],
  };
}

/** Rows that name nobody: a passkey sign-in challenge and a Google sign-in state. */
async function seedSignInsWithNoPerson(db: Database): Promise<string[]> {
  const challenge = "nobody-sign-in-challenge-secret";
  const stateHash = hash64("nobody-google-state");
  await db.insert(signInChallenges).values({
    personId: null,
    challenge,
    createdAt: at(2024, 1),
    expiresAt: at(2024, 2),
    kind: "passkey_login",
  });
  await db.insert(signInChallenges).values({
    personId: null,
    kind: "google_login",
    createdAt: at(2024, 1),
    stateHash,
    nonce: "nobody-nonce-secret",
    verifier: "nobody-verifier-secret",
    expiresAt: at(2024, 2),
  });
  return [challenge, stateHash, "nobody-nonce-secret", "nobody-verifier-secret"];
}

const subject = (personId: string) => ({
  personId,
  language: "en" as const,
  at: new Date("2026-10-24T10:00:00.000Z"),
  timeZone: "UTC",
});

async function download(personId: string): Promise<{ name: string; text: string }[]> {
  const build = await withTransaction(suite.db, (tx) =>
    IDENTITY_PERSONAL_DATA.prepare(tx, subject(personId)),
  );
  const files = await build();
  return files.map((f) => {
    if (typeof f.content !== "string") throw new Error(`${f.name} is not text`);
    return { name: f.name, text: f.content };
  });
}

async function downloadParsed(personId: string): Promise<{ profile: unknown; signIn: unknown }> {
  const files = await download(personId);
  expect(files.map((f) => f.name)).toEqual(["profile.json", "sign-in.json"]);
  for (const f of files) expect(f.text.endsWith("}\n")).toBe(true);
  return { profile: JSON.parse(files[0]!.text), signIn: JSON.parse(files[1]!.text) };
}

async function seedBoth() {
  await seedFixtureVenue(suite.db);
  const marta = await seedFull(suite.db, "marta", 2021);
  const colleague = await seedFull(suite.db, "colleague", 2022);
  const nobody = await seedSignInsWithNoPerson(suite.db);
  return { marta, colleague, nobody };
}

describe("IDENTITY_PERSONAL_DATA", () => {
  it("lists sign-in events for the subject, excluding sign-outs the administrator forced on others", async () => {
    await seedFixtureVenue(suite.db);
    const admin = await openFreshManagementSession(suite.db, "admin");
    const staff = await openManagementSession(suite.db, "staff");
    await withTransaction(suite.db, (tx) => endManagementSession(tx, staff.token, "signed_out"));
    await withTransaction(suite.db, (tx) =>
      startManagementSession(tx, { personId: staff.personId, method: "passkey" }),
    );
    await withTransaction(suite.db, (tx) =>
      deactivatePerson(tx, { managementSessionId: admin.token, personId: staff.personId }),
    );
    const mine = (await downloadParsed(admin.personId)).signIn;
    expect(mine).not.toHaveProperty("dashboardSessions");
    expect(mine).toHaveProperty("dashboardSignIns", [
      { at: expect.any(String), event: "signed_in", method: "password", reason: null },
    ]);
    const theirs = (await downloadParsed(staff.personId)).signIn;
    expect(theirs).toHaveProperty("dashboardSignIns", [
      { at: expect.any(String), event: "signed_in", method: "password", reason: null },
      { at: expect.any(String), event: "signed_out", method: null, reason: "signed_out" },
      { at: expect.any(String), event: "signed_in", method: "passkey", reason: null },
      { at: expect.any(String), event: "signed_out", method: null, reason: "access_removed" },
    ]);
  });

  it("exports when till visits end through Done or inactivity", async () => {
    const { marta } = await seedBoth();
    const openedAt = at(2021, 34);
    const expiry = at(2021, 35);
    await suite.db
      .update(tillSessions)
      .set({ visitExpiresAt: at(2021, 15) })
      .where(eq(tillSessions.openedAt, at(2021, 13)));
    await suite.db
      .update(tillSessions)
      .set({ visitExpiresAt: expiry })
      .where(eq(tillSessions.openedAt, openedAt));
    expect((await downloadParsed(marta.personId)).signIn).toHaveProperty("deviceSessions", [
      { device: "marta-Bar tablet", openedAt: at(2021, 13), endedAt: at(2021, 14) },
      { device: "marta-Kitchen phone", openedAt, endedAt: expiry },
    ]);
    await suite.db
      .update(tillSessions)
      .set({ visitExpiresAt: "2026-10-24T10:00:01.000Z" })
      .where(eq(tillSessions.openedAt, openedAt));
    const { signIn } = await downloadParsed(marta.personId);
    expect(signIn).toHaveProperty("deviceSessions.1.endedAt", null);
  });

  it("declares its two files", () => {
    expect(IDENTITY_PERSONAL_DATA.files).toEqual(["profile.json", "sign-in.json"]);
  });

  it("builds exactly the expected files, with every list in its order", async () => {
    const { marta } = await seedBoth();
    const t = (n: number) => at(2021, n);
    const expectedProfile = {
      id: marta.personId,
      displayName: "marta-Display",
      firstNames: "marta-First",
      lastNames: "marta-Last",
      email: "marta@example.test",
      pendingEmail: "marta.new@example.test",
      emailVerifiedAt: t(2),
      telephone: "+44 7700 2021",
      locale: "es",
      status: "active",
      createdAt: t(0),
      accessRoles: ["supervisor"],
    };
    const expectedSignIn = {
      pinSet: true,
      passwordSet: true,
      twoFactorOn: true,
      googleLinked: true,
      passkeyOfferedAt: t(1),
      passkeys: [
        { provider: "1Password", createdAt: t(3), lastUsedAt: t(5) },
        { provider: null, createdAt: t(4), lastUsedAt: null },
      ],
      recoveryCodes: { unused: 3, used: 2 },
      dashboardSignIns: [
        { at: t(15), event: "signed_in", method: "password", reason: null },
        { at: t(17), event: "signed_in", method: "passkey", reason: null },
        { at: t(19), event: "signed_out", method: null, reason: "signed_out" },
      ],
      deviceSessions: [
        { device: "marta-Bar tablet", openedAt: t(13), endedAt: t(14) },
        { device: "marta-Kitchen phone", openedAt: t(34), endedAt: null },
      ],
      accountEmails: [
        {
          purpose: "invitation",
          createdAt: t(20),
          expiresAt: t(21),
          usedAt: t(23),
          codeExpiresAt: t(22),
          codeAttempts: 1,
        },
        {
          purpose: "password_reset",
          createdAt: t(24),
          expiresAt: t(29),
          usedAt: null,
          codeExpiresAt: t(25),
          codeAttempts: 2,
        },
        {
          purpose: "email_change",
          createdAt: t(26),
          expiresAt: t(27),
          usedAt: null,
          codeExpiresAt: t(28),
          codeAttempts: 3,
        },
      ],
      unfinishedSetups: [
        { kind: "two-factor", startedAt: t(30), expiresAt: t(31) },
        { kind: "passkey", startedAt: t(32), expiresAt: null },
        { kind: "passkey", startedAt: t(37), expiresAt: null },
        { kind: "google-link", startedAt: null, expiresAt: t(33) },
        { kind: "google-link", startedAt: null, expiresAt: t(38) },
      ],
    };
    const { profile, signIn } = await downloadParsed(marta.personId);
    expect(profile).toEqual(expectedProfile);
    expect(signIn).toEqual(expectedSignIn);
    // toEqual ignores key order, which the export fixes: compare the text too.
    expect((await download(marta.personId)).map((f) => f.text)).toEqual([
      `${JSON.stringify(expectedProfile, null, 2)}\n`,
      `${JSON.stringify(expectedSignIn, null, 2)}\n`,
    ]);
  });

  it("contains no secret of anyone, while the person's own telephone is found", async () => {
    const { marta, colleague, nobody } = await seedBoth();
    const text = (await download(marta.personId)).map((f) => f.text).join("\n");
    expect(text).toContain("+44 7700 2021");
    const secrets = [...marta.secrets, ...colleague.secrets, ...nobody];
    expect(secrets.length).toBeGreaterThan(30);
    expect(secrets.filter((secret) => text.includes(secret))).toEqual([]);
  });

  it("contains nothing of a colleague's", async () => {
    const { marta, colleague } = await seedBoth();
    const text = (await download(marta.personId)).map((f) => f.text).join("\n");
    expect(text).toContain(marta.personId);
    expect(colleague.distinct.filter((value) => text.includes(value))).toEqual([]);
  });

  it("gives a person with only a display name both files, empty", async () => {
    await seedBoth();
    const [row] = await seedPersons(suite.db, { displayName: "Only A Name" });
    const { profile, signIn } = await downloadParsed(row!.id);
    expect(profile).toEqual({
      id: row!.id,
      displayName: "Only A Name",
      firstNames: null,
      lastNames: null,
      email: null,
      pendingEmail: null,
      emailVerifiedAt: null,
      telephone: null,
      locale: null,
      accessRoles: ["staff"],
      status: "active",
      createdAt: row!.createdAt,
    });
    expect(signIn).toEqual({
      pinSet: false,
      passwordSet: false,
      twoFactorOn: false,
      googleLinked: false,
      passkeyOfferedAt: null,
      passkeys: [],
      recoveryCodes: { unused: 0, used: 0 },
      dashboardSignIns: [],
      deviceSessions: [],
      accountEmails: [],
      unfinishedSetups: [],
    });
  });

  it("gives a suspended person the same files", async () => {
    const { marta } = await seedBoth();
    const active = await downloadParsed(marta.personId);
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ status: "suspended" }))
      .where(eq(persons.id, marta.personId));
    const suspended = await downloadParsed(marta.personId);
    expect(suspended.profile).toEqual({
      ...(active.profile as Record<string, unknown>),
      status: "suspended",
    });
    expect(suspended.signIn).toEqual(active.signIn);
  });

  it("does not count the configuration import's placeholder as a PIN", async () => {
    await seedBoth();
    const [row] = await seedPersons(suite.db, {
      displayName: "Imported Person",
      pinHash: `disabled-import:${crypto.randomUUID()}`,
      status: "suspended",
    });
    const { signIn } = await downloadParsed(row!.id);
    expect(signIn).toMatchObject({ pinSet: false });
  });

  it("does not count a stored value no PIN can match as a PIN", async () => {
    await seedBoth();
    const [row] = await seedPersons(suite.db, {
      displayName: "Mirror Viewer",
      pinHash: "mirror-viewer-never-logs-in",
    });
    const { signIn } = await downloadParsed(row!.id);
    expect(signIn).toMatchObject({ pinSet: false });
  });

  it("refuses an id with no person as person.not_found", async () => {
    expect(
      await codeOf(() =>
        withTransaction(suite.db, (tx) =>
          IDENTITY_PERSONAL_DATA.prepare(tx, subject("00000000-0000-4000-8000-000000000000")),
        ),
      ),
    ).toBe("person.not_found");
  });
});
