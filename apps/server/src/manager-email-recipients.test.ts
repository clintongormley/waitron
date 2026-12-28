import { webauthnCredentials } from "@waitron/identity";
import { seedPersons, type PersonSeed } from "@waitron/identity/test/person-rows.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withTransaction } from "@waitron/db";
import { seedTaxpayer } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  readManagerEmailRecipient,
  readManagerEmailRecipients,
} from "./manager-email-recipients.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

async function person(displayName: string, values: Partial<PersonSeed>): Promise<string> {
  const [row] = await seedPersons(suite.db, { displayName, ...values });
  return row!.id;
}

beforeEach(async () => {
  await seedTaxpayer(suite.db);
});

describe("readManagerEmailRecipients", () => {
  it("names every active manager and admin with an address, trimmed, in their own language or the venue's", async () => {
    const admin = await person("Admin", {
      role: "admin",
      email: "  ana@example.test ",
      locale: "es-ES",
    });
    const manager = await person("Manager", {
      role: "manager",
      email: "manager@example.test",
      locale: "en-GB",
    });
    const plain = await person("Plain", { role: "manager", email: "plain@example.test" });
    await person("Staff", { role: "staff", email: "staff@example.test" });
    await person("Gone", { role: "manager", status: "suspended", email: "gone@example.test" });
    await person("Blank", { role: "manager", email: "   " });

    const recipients = await withTransaction(suite.db, (tx) =>
      readManagerEmailRecipients(tx, "es"),
    );

    expect([...recipients].sort((a, b) => a.email.localeCompare(b.email))).toEqual([
      { personId: admin, email: "ana@example.test", language: "es" },
      { personId: manager, email: "manager@example.test", language: "en" },
      { personId: plain, email: "plain@example.test", language: "es" },
    ]);
  });
});

it("uses at most two selects to find eligible email recipients", async () => {
  const managerId = await person("Manager", { role: "manager", email: "manager@example.test" });
  await person("Staff", { role: "staff", email: "staff@example.test" });
  await withTransaction(suite.db, async (tx) => {
    const reads = vi.spyOn(tx, "select");
    try {
      expect(await readManagerEmailRecipients(tx, "en")).toEqual([
        { personId: managerId, email: "manager@example.test", language: "en" },
      ]);
      expect(reads.mock.calls.length).toBeLessThanOrEqual(2);
    } finally {
      reads.mockRestore();
    }
  });
});

it("keeps the venue fallback for senders without regional wording", async () => {
  const personId = await person("Manager", {
    role: "manager",
    email: "manager@example.test",
    locale: "ca-ES",
  });
  expect(await readManagerEmailRecipients(suite.db, "es")).toEqual([
    { personId, email: "manager@example.test", language: "es", regionalLocale: "ca-ES" },
  ]);
});

it("does not give a Galician manager Catalan mail when Galician wording is unavailable", async () => {
  const personId = await person("Manager", {
    role: "manager",
    email: "manager@example.test",
    locale: "gl-ES",
  });
  expect(await readManagerEmailRecipients(suite.db, "ca-ES")).toEqual([
    { personId, email: "manager@example.test", language: "en" },
  ]);
});

it.each([
  ["password and mail", "https://staff.test"],
  ["password", undefined],
  ["password and app", "https://staff.test"],
  ["app alone", undefined],
  ["staff.test", "https://staff.test"],
  ["old.test", undefined],
  ["local", undefined],
  ["none", undefined],
] as const)("chooses the manager's Dashboard address for %s", async (proof, origin) => {
  const id = await person("Manager", {
    role: "manager",
    email: "manager@example.test",
    passwordHash: proof.startsWith("password") ? "hash" : null,
    totpSecret: proof.includes("app") ? "sealed" : null,
  });
  const other = await person("Other", { role: "admin", email: "other@example.test" });
  await suite.db.insert(webauthnCredentials).values({
    personId: other,
    outsideAddress: "staff.test",
    credentialId: "other",
    publicKey: "AQID",
  });
  if (proof === "local" || proof.endsWith(".test"))
    await suite.db.insert(webauthnCredentials).values({
      personId: id,
      outsideAddress: proof === "local" ? null : proof,
      credentialId: "key",
      publicKey: "AQID",
    });
  const recipient = await readManagerEmailRecipient(suite.db, id, "en", "system.manage", {
    outsideHostname: () => "staff.test",
    signInMail: async () => proof === "password and mail",
  });
  expect(recipient!.outsideOrigin).toBe(origin);
});
