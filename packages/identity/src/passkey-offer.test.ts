import {
  resolveManagementSession,
  startManagementSession,
  withOutsideDashboard,
} from "./management-session.js";
import { CORE_MIGRATIONS, withTransaction, webauthnCredentials } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { describe, expect, it, vi } from "vitest";
import {
  freshOutsidePasskeyOffer,
  markPasskeyOffered,
  shouldOfferPasskey,
} from "./passkey-offer.js";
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

it("offers a passkey for the first fifteen minutes after outside sign-in", async () => {
  const personId = await seedPerson(suite.db, "manager");
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const start = Date.now();
    const address = "staff.example.org";
    const { token } = await withOutsideDashboard(address, () =>
      run((tx) => startManagementSession(tx, { personId, method: "password" })),
    );
    const offer = () => run((tx) => freshOutsidePasskeyOffer(tx, token));
    expect(await offer()).toBe(false);
    vi.setSystemTime(start + 899_999);
    expect(await withOutsideDashboard(address, offer)).toBe(true);
    vi.setSystemTime(start + 900_000);
    expect(await withOutsideDashboard(address, offer)).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it("offers again after a reset until the person settles the offer", async () => {
  const personId = await seedPerson(suite.db, "manager");
  await withOutsideDashboard("staff.example.org", async () => {
    await run((tx) => markPasskeyOffered(tx, { personId }));
    const { token } = await run((tx) =>
      startManagementSession(tx, { personId, method: "password", resetPasskeyOffer: true }),
    );
    const offer = () => run((tx) => freshOutsidePasskeyOffer(tx, token));
    expect(await offer()).toBe("reset");
    const session = await run((tx) => resolveManagementSession(tx, token));
    await run((tx) => markPasskeyOffered(tx, session));
    expect(await offer()).toBe(false);
  });
});
