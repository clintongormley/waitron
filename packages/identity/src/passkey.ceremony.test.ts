import { startManagementSession, withOutsideDashboard } from "./management-session.js";
/**
 * Each passkey ceremony accepts only a challenge its own begin issued, checked with the real
 * WebAuthn verifier: the responses here are built and signed with `node:crypto`, not mocked.
 */
import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  CORE_MIGRATIONS,
  persons,
  withTransaction,
  dashboardSessions,
  webauthnCredentials,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  readPasskeySignals,
  beginOwnPasskeyCheck,
  beginPasskeyAuthentication,
  beginPasskeyRegistration,
  finishPasskeyAuthentication,
  finishPasskeyRegistration,
  verifyOwnPasskey,
  verifyPasskeyAssertion,
} from "./passkey.js";
import { codeOf, openManagementSession, seedPerson, TOTP_KEY_RING } from "../test/fixtures.js";
import { signedRegistration, signingPasskey } from "../test/passkey-signer.js";

const RP_ID = "localhost";
const ORIGIN = "http://localhost";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

const run = <T>(fn: (tx: Transaction) => Promise<T>): Promise<T> => withTransaction(suite.db, fn);

const registrationResponse = (challenge: string, origin = ORIGIN) =>
  signedRegistration(RP_ID, challenge, origin);

/** Stores a passkey for `personId` and returns a signer of assertions from it. */
async function seedSigningPasskey(
  personId: string,
  counter = 0,
  outsideAddress: string | null = null,
) {
  const passkey = signingPasskey(RP_ID);
  await suite.db.insert(webauthnCredentials).values({
    personId,
    outsideAddress,
    credentialId: passkey.credentialId,
    publicKey: passkey.publicKey,
    counter,
  });
  return (challenge: string, origin = ORIGIN, verified = true) =>
    passkey.assert(challenge, origin, verified);
}

const enrol = (token: string, challengeHandle: string, challenge: string) => {
  const response = registrationResponse(challenge);
  return {
    response,
    finish: () =>
      run((tx) =>
        finishPasskeyRegistration(tx, {
          managementSessionId: token,
          challengeHandle,
          response,
          rpId: RP_ID,
          origin: ORIGIN,
        }),
      ),
  };
};

const credentialsWithId = (credentialId: string) =>
  suite.db
    .select()
    .from(webauthnCredentials)
    .where(eq(webauthnCredentials.credentialId, credentialId));

describe("enrolling a passkey", () => {
  it("enrols it against a registration challenge the same session began", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const begun = await run((tx) =>
      beginPasskeyRegistration(tx, { managementSessionId: token, rpId: RP_ID, rpName: "Waitron" }),
    );
    const { response, finish } = enrol(token, begun.challengeHandle, begun.options.challenge);

    expect((await finish()).credentialId).toBe(response.id);
    expect(await credentialsWithId(response.id)).toHaveLength(1);
  });

  it("refuses a fresh sign-in check's challenge, enrolling nothing", async () => {
    const { personId, token } = await openManagementSession(suite.db, "admin");
    await seedSigningPasskey(personId);
    const begun = await run((tx) =>
      beginOwnPasskeyCheck(tx, { managementSessionId: token, rpId: RP_ID }),
    );
    const { response, finish } = enrol(token, begun.challengeHandle, begun.options.challenge);

    expect(await codeOf(finish)).toBe("passkey.verification_failed");
    expect(await credentialsWithId(response.id)).toHaveLength(0);
  });

  it("refuses the public sign-in's challenge, enrolling nothing", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const begun = await run((tx) => beginPasskeyAuthentication(tx, { rpId: RP_ID }));
    const { response, finish } = enrol(token, begun.challengeHandle, begun.options.challenge);

    expect(await codeOf(finish)).toBe("passkey.verification_failed");
    expect(await credentialsWithId(response.id)).toHaveLength(0);
  });

  it("refuses a registration challenge another person's session began, enrolling nothing", async () => {
    const { token } = await openManagementSession(suite.db, "admin");
    const other = await openManagementSession(suite.db, "admin");
    const theirs = await run((tx) =>
      beginPasskeyRegistration(tx, {
        managementSessionId: other.token,
        rpId: RP_ID,
        rpName: "Waitron",
      }),
    );
    const { response, finish } = enrol(token, theirs.challengeHandle, theirs.options.challenge);

    expect(await codeOf(finish)).toBe("passkey.verification_failed");
    expect(await credentialsWithId(response.id)).toHaveLength(0);
  });
});

describe("signing in and checking a passkey", () => {
  const checkOwn = (token: string, challengeHandle: string, response: unknown) =>
    run((tx) =>
      verifyOwnPasskey(tx, {
        managementSessionId: token,
        challengeHandle,
        response: response as never,
        rpId: RP_ID,
        origin: ORIGIN,
        keyRing: TOTP_KEY_RING,
      }),
    );

  it("confirms outside only with a passkey for this address", async () => {
    const personId = await seedPerson(suite.db, "admin");
    const local = await seedSigningPasskey(personId);
    const address = "staff.example.org";
    await withOutsideDashboard(address, async () => {
      const { token } = await run((tx) =>
        startManagementSession(tx, { personId, method: "password" }),
      );
      const begin = () =>
        run((tx) => beginOwnPasskeyCheck(tx, { managementSessionId: token, rpId: RP_ID }));
      expect(await codeOf(begin)).toBe("passkey.not_registered");
      const remote = await seedSigningPasskey(personId, 0, address);
      const confirm = async (sign: typeof local) => {
        const { challengeHandle, options } = await begin();
        return checkOwn(token, challengeHandle, sign(options.challenge));
      };
      expect(await codeOf(() => confirm(local))).toBe("passkey.verification_failed");
      await expect(confirm(remote)).resolves.toBeUndefined();
    });
  });

  it("accepts a signed assertion against the check's own challenge", async () => {
    const { personId, token } = await openManagementSession(suite.db, "admin");
    const assert = await seedSigningPasskey(personId);
    const begun = await run((tx) =>
      beginOwnPasskeyCheck(tx, { managementSessionId: token, rpId: RP_ID }),
    );

    await expect(
      checkOwn(token, begun.challengeHandle, assert(begun.options.challenge)),
    ).resolves.toBeUndefined();
  });

  it("refuses a check against the same person's registration challenge", async () => {
    const { personId, token } = await openManagementSession(suite.db, "admin");
    const assert = await seedSigningPasskey(personId);
    const begun = await run((tx) =>
      beginPasskeyRegistration(tx, { managementSessionId: token, rpId: RP_ID, rpName: "Waitron" }),
    );

    expect(
      await codeOf(() => checkOwn(token, begun.challengeHandle, assert(begun.options.challenge))),
    ).toBe("passkey.verification_failed");
  });

  const signIn = (challengeHandle: string, response: unknown) =>
    run((tx) =>
      finishPasskeyAuthentication(tx, {
        challengeHandle,
        response: response as never,
        rpId: RP_ID,
        origin: ORIGIN,
      }),
    );

  const sessionCount = async () => (await suite.db.select().from(dashboardSessions)).length;

  it("signs in with a signed assertion against the public sign-in's own challenge", async () => {
    const { personId } = await openManagementSession(suite.db, "admin");
    const assert = await seedSigningPasskey(personId);
    const begun = await run((tx) => beginPasskeyAuthentication(tx, { rpId: RP_ID }));

    expect((await signIn(begun.challengeHandle, assert(begun.options.challenge))).personId).toBe(
      personId,
    );
  });

  it("requires user verification even when the outside passkey signature is valid", async () => {
    const personId = await seedPerson(suite.db, "admin");
    const address = "staff.example.org";
    const sign = await seedSigningPasskey(personId, 0, address);
    await withOutsideDashboard(address, async () => {
      const login = async (verified: boolean) => {
        const { challengeHandle, options } = await run((tx) =>
          beginPasskeyAuthentication(tx, { rpId: RP_ID }),
        );
        return signIn(challengeHandle, sign(options.challenge, ORIGIN, verified));
      };
      expect(await codeOf(() => login(false))).toBe("passkey.verification_failed");
      expect(await sessionCount()).toBe(0);
      expect((await login(true)).personId).toBe(personId);
    });
  });

  it("finishes an outside sign-in after 64 other connections from one address fill their slots", async () => {
    const personId = await seedPerson(suite.db, "admin");
    const address = "staff.example.org";
    const sign = await seedSigningPasskey(personId, 0, address);
    await withOutsideDashboard(address, async () => {
      const begin = (connection: object) =>
        run((tx) => beginPasskeyAuthentication(tx, { rpId: RP_ID, connection }));
      const first = await begin({});
      for (let i = 0; i < 64; i++) {
        const connection = { remoteAddress: "192.0.2.1" };
        for (let slot = 0; slot < 4; slot++) await begin(connection);
      }
      expect((await signIn(first.challengeHandle, sign(first.options.challenge))).personId).toBe(
        personId,
      );
    });
  });

  it.each([900000, -1, 86400000])(
    "accepts passkeys during a password block and after expiry or clock correction (%i ms)",
    async (offset) => {
      const personId = await seedPerson(suite.db, "admin");
      const address = "staff.example.org";
      const local = await seedSigningPasskey(personId);
      const remote = await seedSigningPasskey(personId, 0, address);
      const login = async (sign: typeof local) => {
        const begun = await run((tx) => beginPasskeyAuthentication(tx, { rpId: RP_ID }));
        return signIn(begun.challengeHandle, sign(begun.options.challenge));
      };
      const deadline = (until: number) =>
        suite.db
          .update(persons)
          .set({ outsideFailures: { until } })
          .where(eq(persons.id, personId));
      await deadline(Date.now() + offset);
      const outside = () => withOutsideDashboard(address, () => login(remote));
      expect((await outside()).personId).toBe(personId);
      expect(await sessionCount()).toBe(1);
      expect((await login(local)).personId).toBe(personId);
    },
  );

  it("refuses a sign-in against a fresh sign-in check's challenge, starting no session", async () => {
    const { personId, token } = await openManagementSession(suite.db, "admin");
    const assert = await seedSigningPasskey(personId);
    const begun = await run((tx) =>
      beginOwnPasskeyCheck(tx, { managementSessionId: token, rpId: RP_ID }),
    );
    const sessionsBefore = await sessionCount();

    expect(await codeOf(() => signIn(begun.challengeHandle, assert(begun.options.challenge)))).toBe(
      "passkey.verification_failed",
    );
    expect(await sessionCount()).toBe(sessionsBefore);
  });
});

describe("a ceremony verified against a list of origins", () => {
  const VENUE = "https://waitron.local";
  const BOX = "https://box-abcd.waitron.local";
  const LISTED = [VENUE, BOX];
  const UNLISTED = "https://box-ef01.waitron.local";

  const enrolAt = async (origin: string) => {
    const { token } = await openManagementSession(suite.db, "admin");
    const begun = await run((tx) =>
      beginPasskeyRegistration(tx, { managementSessionId: token, rpId: RP_ID, rpName: "Waitron" }),
    );
    return run((tx) =>
      finishPasskeyRegistration(tx, {
        managementSessionId: token,
        challengeHandle: begun.challengeHandle,
        response: registrationResponse(begun.options.challenge, origin),
        rpId: RP_ID,
        origin: LISTED,
      }),
    );
  };

  const signInAt = async (origin: string) => {
    const { personId } = await openManagementSession(suite.db, "admin");
    const assert = await seedSigningPasskey(personId);
    const begun = await run((tx) => beginPasskeyAuthentication(tx, { rpId: RP_ID }));
    return run((tx) =>
      finishPasskeyAuthentication(tx, {
        challengeHandle: begun.challengeHandle,
        response: assert(begun.options.challenge, origin),
        rpId: RP_ID,
        origin: LISTED,
      }),
    );
  };

  const checkOwnAt = async (origin: string) => {
    const { personId, token } = await openManagementSession(suite.db, "admin");
    const assert = await seedSigningPasskey(personId);
    const begun = await run((tx) =>
      beginOwnPasskeyCheck(tx, { managementSessionId: token, rpId: RP_ID }),
    );
    return run((tx) =>
      verifyOwnPasskey(tx, {
        managementSessionId: token,
        challengeHandle: begun.challengeHandle,
        response: assert(begun.options.challenge, origin),
        rpId: RP_ID,
        origin: LISTED,
        keyRing: TOTP_KEY_RING,
      }),
    );
  };

  it.each(LISTED)("enrols a passkey made at %s", async (origin) => {
    expect((await enrolAt(origin)).credentialId).toBeTruthy();
  });

  it("refuses to enrol a passkey made at an origin the list does not hold", async () => {
    expect(await codeOf(() => enrolAt(UNLISTED))).toBe("passkey.verification_failed");
  });

  it.each(LISTED)("signs in with an assertion made at %s", async (origin) => {
    expect((await signInAt(origin)).token).toBeTruthy();
  });

  it("refuses a sign-in made at an origin the list does not hold", async () => {
    expect(await codeOf(() => signInAt(UNLISTED))).toBe("passkey.verification_failed");
  });

  it.each(LISTED)("accepts the person's own passkey checked at %s", async (origin) => {
    await expect(checkOwnAt(origin)).resolves.toBeUndefined();
  });

  it("refuses the person's own passkey checked at an origin the list does not hold", async () => {
    expect(await codeOf(() => checkOwnAt(UNLISTED))).toBe("passkey.verification_failed");
  });
});

describe("an assertion checked against a given challenge, writing nothing", () => {
  const CHALLENGE = "c3dpdGNoLWNoYWxsZW5nZQ";
  const VENUE = "https://waitron.local";
  const BOX = "https://box-abcd.waitron.local";

  const verifyAt = (response: unknown, challenge = CHALLENGE, origin: string[] = [VENUE, BOX]) =>
    run((tx) =>
      verifyPasskeyAssertion(tx, { challenge, response: response as never, rpId: RP_ID, origin }),
    );

  /** Every row of every table, so a write anywhere shows as a difference. */
  const everyRow = () => {
    const tables = suite.db.all<{ name: string }>(
      sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name`,
    );
    return Object.fromEntries(
      tables.map(({ name }) => [name, suite.db.all(sql.raw(`select * from "${name}"`))]),
    );
  };

  it("returns the person whose passkey made an assertion over the given challenge", async () => {
    const personId = await seedPerson(suite.db, "admin");
    const assert = await seedSigningPasskey(personId);

    expect(await verifyAt(assert(CHALLENGE, BOX))).toEqual({ personId });
  });

  it("changes no row in any table, so the counter, challenges and sessions stay as they were", async () => {
    const personId = await seedPerson(suite.db, "admin");
    const assert = await seedSigningPasskey(personId);
    const pending = await run((tx) => beginPasskeyAuthentication(tx, { rpId: RP_ID }));
    const before = everyRow();

    await verifyAt(assert(pending.options.challenge, VENUE), pending.options.challenge);

    expect(everyRow()).toEqual(before);
  });

  it("refuses an assertion over another challenge", async () => {
    const personId = await seedPerson(suite.db, "admin");
    const assert = await seedSigningPasskey(personId);

    expect(await codeOf(() => verifyAt(assert("b3RoZXItY2hhbGxlbmdl", VENUE)))).toBe(
      "passkey.verification_failed",
    );
  });

  it("refuses an assertion made at an origin the list does not hold", async () => {
    const personId = await seedPerson(suite.db, "admin");
    const assert = await seedSigningPasskey(personId);

    expect(await codeOf(() => verifyAt(assert(CHALLENGE, "https://box-ef01.waitron.local")))).toBe(
      "passkey.verification_failed",
    );
  });

  // The signer reports a counter of 1.
  it.each([1, 2])("refuses an assertion whose counter is not above a stored %i", async (stored) => {
    const personId = await seedPerson(suite.db, "admin");
    const assert = await seedSigningPasskey(personId, stored);

    expect(await codeOf(() => verifyAt(assert(CHALLENGE, VENUE)))).toBe(
      "passkey.verification_failed",
    );
  });

  it("refuses a passkey whose person is not active", async () => {
    const personId = await seedPerson(suite.db, "admin", "suspended");
    const assert = await seedSigningPasskey(personId);

    expect(await codeOf(() => verifyAt(assert(CHALLENGE, VENUE)))).toBe(
      "passkey.verification_failed",
    );
  });

  it("refuses a credential no one enrolled", async () => {
    const stranger = signingPasskey(RP_ID);

    expect(await codeOf(() => verifyAt(stranger.assert(CHALLENGE, VENUE)))).toBe(
      "passkey.not_registered",
    );
  });
});

describe("Dashboard passkey addresses", () => {
  const outside = <T>(fn: () => T) => withOutsideDashboard("staff.example.org", fn);
  const begin = () => run((tx) => beginPasskeyAuthentication(tx, { rpId: RP_ID }));

  it("only finishes a login challenge where it began", async () => {
    const sign = await seedSigningPasskey(await seedPerson(suite.db, "admin"));
    const finish = ({ challengeHandle, options }: Awaited<ReturnType<typeof begin>>) =>
      run((tx) =>
        finishPasskeyAuthentication(tx, {
          challengeHandle,
          rpId: RP_ID,
          origin: ORIGIN,
          response: sign(options.challenge),
        }),
      );
    const local = await begin();
    const remote = await outside(begin);
    expect(await codeOf(() => outside(() => finish(local)))).toBe("passkey.verification_failed");
    expect(await codeOf(() => finish(remote))).toBe("passkey.verification_failed");
    expect(
      await codeOf(() => withOutsideDashboard("other.example.org", () => finish(remote))),
    ).toBe("passkey.verification_failed");
    expect(await codeOf(() => outside(() => finish(remote)))).toBe("passkey.not_registered");
    await finish(local);
  });

  it("only lists credentials enrolled at the current address", async () => {
    const { personId, token } = await openManagementSession(suite.db, "admin");
    await seedSigningPasskey(personId);
    const signals = (managementSessionId: string) =>
      run((tx) => readPasskeySignals(tx, { managementSessionId }));
    await outside(async () => {
      const session = await run((tx) =>
        startManagementSession(tx, { personId, method: "password" }),
      );
      const begun = await run((tx) =>
        beginPasskeyRegistration(tx, {
          managementSessionId: session.token,
          rpId: RP_ID,
          rpName: "Waitron",
        }),
      );
      expect(begun.options.excludeCredentials).toEqual([]);
      const { credentialId } = await enrol(
        session.token,
        begun.challengeHandle,
        begun.options.challenge,
      ).finish();
      expect((await signals(session.token)).credentialIds).toEqual([credentialId]);
    });
    expect((await signals(token)).credentialIds).toHaveLength(1);
  });
});
