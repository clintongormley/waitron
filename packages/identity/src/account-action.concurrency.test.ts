/**
 * Two account-recovery requests for one account leave exactly ONE live action.
 *
 * Weaker than its name: it checks that outcome only. Nothing here shows that the second request
 * waited for the first — a queued caller is indistinguishable here from one that has not started.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, withTransaction, accountActions, outgoingMail } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedTaxpayer } from "@waitron/db/testing/seed.js";
import { seedManager, TOTP_KEY_RING } from "../test/fixtures.js";
import { withOutsideDashboard } from "./management-session.js";
import {
  queueAccountRecovery,
  issueAccountAction,
  checkTemporaryPassword,
  issueQueuedAccountAction,
  type AccountMailParams,
} from "./account-action.js";

const EMAIL = "reset-race@x.com";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

let personId: string;

beforeEach(async () => {
  await seedTaxpayer(suite.db);
  personId = await seedManager(suite.db, { email: EMAIL });
});

async function liveActions(purpose: string): Promise<number> {
  const rows = await suite.db
    .select({ id: accountActions.id })
    .from(accountActions)
    .where(
      and(
        eq(accountActions.personId, personId),
        eq(accountActions.purpose, purpose),
        isNull(accountActions.usedAt),
      ),
    );
  return rows.length;
}

describe("account-action issuance under concurrent requests", () => {
  it.each([
    ["active", "password_reset"],
    ["pending", "invitation"],
  ] as const)(
    "serialises %s account recovery so only the newest action remains live",
    async (status, purpose) => {
      if (status === "pending") {
        await suite.db.run(
          sql`update persons set status = 'pending', password_hash = null, pin_hash = null
              where id = ${personId}`,
        );
      }

      await Promise.all([
        withTransaction(suite.db, (tx) =>
          queueAccountRecovery(tx, { email: EMAIL, origin: "https://entry.test" }),
        ),
        withTransaction(suite.db, (tx) =>
          queueAccountRecovery(tx, { email: EMAIL, origin: "https://entry.test" }),
        ),
      ]);
      const rows = await suite.db.select().from(outgoingMail);
      expect(rows).toHaveLength(2);
      const [first, second] = await Promise.all(
        rows.map((row) =>
          withTransaction(suite.db, (tx) =>
            issueQueuedAccountAction(
              tx,
              { personId: row.personId!, params: row.params as AccountMailParams },
              { now: new Date(), keyRing: TOTP_KEY_RING },
            ),
          ),
        ),
      );

      // Both issuers found the account — neither was silently refused, which would make the count
      // below 1 for a reason that has nothing to do with supersession.
      expect(first?.personId).toBe(personId);
      expect(second?.personId).toBe(personId);
      expect(await liveActions(purpose)).toBe(1);
    },
  );
});

describe("outside reset mail", () => {
  async function queueOutside() {
    await withOutsideDashboard("staff.example.org", () =>
      withTransaction(suite.db, (tx) => queueAccountRecovery(tx, { email: EMAIL })),
    );
    const [row] = await suite.db.select().from(outgoingMail);
    return (now: Date) =>
      withTransaction(suite.db, (tx) =>
        issueQueuedAccountAction(
          tx,
          { personId: row!.personId!, params: row!.params as AccountMailParams },
          { now, keyRing: TOTP_KEY_RING },
        ),
      );
  }

  it.each(["password_reset", "invitation"] as const)(
    "leaves a local %s issued after queueing usable",
    async (purpose) => {
      if (purpose === "invitation")
        await suite.db.run(
          sql`update persons set status = 'pending', password_hash = null, pin_hash = null where id = ${personId}`,
        );
      const claim = await queueOutside();
      const now = new Date();
      const local = await withTransaction(suite.db, (tx) =>
        issueAccountAction(tx, { personId, purpose, keyRing: TOTP_KEY_RING, now }),
      );
      expect(await claim(now)).toBeNull();
      expect(
        await checkTemporaryPassword(suite.db, {
          email: EMAIL,
          code: local.code,
          keyRing: TOTP_KEY_RING,
          now,
        }),
      ).toBe(purpose);
    },
  );

  it("issues a reset when the ten-minute code expires", async () => {
    const now = new Date();
    const first = await withTransaction(suite.db, (tx) =>
      issueAccountAction(tx, { personId, purpose: "password_reset", keyRing: TOTP_KEY_RING, now }),
    );
    expect(first.purpose).toBe("password_reset");
    const next = await (await queueOutside())(new Date(now.getTime() + 600_000));
    expect(next?.purpose).toBe("password_reset");
    expect(next?.id).not.toBe(first.id);
  });
});
