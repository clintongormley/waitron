import { withOutsideDashboard } from "./management-session.js";
import { CORE_MIGRATIONS, withTransaction, webauthnCredentials } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { describe, expect, it } from "vitest";
import { markPasskeyOffered, shouldOfferPasskey } from "./passkey-offer.js";
import { seedPerson } from "../test/fixtures.js";

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS],
});

function run<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(suite.db, fn);
}

async function seedPasskey(input: { personId: string }): Promise<void> {
  await withTransaction(suite.db, (tx) =>
    tx.insert(webauthnCredentials).values({
      personId: input.personId,
      credentialId: `cred-${crypto.randomUUID()}`,
      publicKey: "AQID",
    }),
  );
}

describe("the passkey offer", () => {
  it("offers a person who holds no passkey and has never been offered", async () => {
    const personId = await seedPerson(suite.db);

    await expect(run((tx) => shouldOfferPasskey(tx, { personId }))).resolves.toBe(true);
  });

  it("does not offer twice", async () => {
    const personId = await seedPerson(suite.db);

    await run((tx) => markPasskeyOffered(tx, { personId }));

    await expect(run((tx) => shouldOfferPasskey(tx, { personId }))).resolves.toBe(false);
  });

  it("does not offer a person who already holds a passkey", async () => {
    const personId = await seedPerson(suite.db);
    await seedPasskey({ personId });
    expect(
      await withOutsideDashboard("staff.example.org", () =>
        run((tx) => shouldOfferPasskey(tx, { personId })),
      ),
    ).toBe(true);

    await expect(run((tx) => shouldOfferPasskey(tx, { personId }))).resolves.toBe(false);
  });

  it("stamps only the named person", async () => {
    const personId = await seedPerson(suite.db);
    const colleagueId = await seedPerson(suite.db);

    await run((tx) => markPasskeyOffered(tx, { personId }));

    await expect(run((tx) => shouldOfferPasskey(tx, { personId: colleagueId }))).resolves.toBe(
      true,
    );
  });
});

it("settles the offer independently at each outside address and locally", async () => {
  const personId = await seedPerson(suite.db);
  const offer = () => run((tx) => shouldOfferPasskey(tx, { personId }));
  const settle = () => run((tx) => markPasskeyOffered(tx, { personId }));
  for (const address of ["a.example.org", "b.example.org"]) {
    await withOutsideDashboard(address, async () => {
      expect(await offer()).toBe(true);
      await settle();
      expect(await offer()).toBe(false);
    });
  }
  expect(await offer()).toBe(true);
  await settle();
  expect(await withOutsideDashboard("a.example.org", offer)).toBe(false);
  expect(await withOutsideDashboard("c.example.org", offer)).toBe(true);
});
