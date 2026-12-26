import { withOutsideDashboard } from "./management-session.js";
import { sealText } from "@waitron/credentials";
import { sql } from "drizzle-orm";
import { CORE_MIGRATIONS, readActivityForPerson, withTransaction } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { describe, expect, it } from "vitest";
import {
  beginGoogleLink,
  beginGoogleLogin,
  claimGoogleState,
  completeGoogleLink,
  loginWithGoogle,
} from "./google-oidc.js";
import { codeOf, openManagementSession, seedPerson, TOTP_KEY_RING } from "../test/fixtures.js";
import { hashSessionToken } from "./session-token.js";

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS],
});
const run = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, fn);
const config = {
  clientId: "client.apps.googleusercontent.com",
  redirectUri: "https://waitron.example/management-api/google/callback",
};

describe("Google OpenID Connect state", () => {
  it("creates a PKCE authorization request and stores only a digest of its one-time state", async () => {
    const begun = await run((tx) => beginGoogleLogin(tx, { ...config }));
    const url = new URL(begun.authorizationUrl);
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")).toBe("openid email");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("nonce")).toBeTruthy();
    expect(url.searchParams.get("state")).toBe(begun.state);
    const rows = await suite.db.execute<{ state_hash: string }>(
      sql`select state_hash from sign_in_challenges`,
    );
    expect(rows.rows.at(-1)!.state_hash).toHaveLength(64);
    expect(rows.rows.at(-1)!.state_hash).not.toBe(begun.state);
  });

  it("keeps a local Google callback local", async () => {
    const { state } = await run((tx) => beginGoogleLogin(tx, config));
    const claim = () => run((tx) => claimGoogleState(tx, { state }));
    await expect(withOutsideDashboard("staff.example.org", claim)).rejects.toMatchObject({
      code: "google.invalid",
    });
    expect((await claim()).mode).toBe("login");
  });

  it("binds a link ceremony to the signed-in person and consumes state once", async () => {
    const owner = await openManagementSession(suite.db, "staff");
    await suite.db.run(
      sql`update dashboard_sessions set proved_at=${new Date(Date.now() - 60_000).toISOString()} where token_hash=${hashSessionToken(owner.token)}`,
    );
    const begun = await run((tx) =>
      beginGoogleLink(tx, {
        managementSessionId: owner.token,
        ...config,
        keyRing: TOTP_KEY_RING,
      }),
    );
    const claimed = await run((tx) => claimGoogleState(tx, { state: begun.state }));
    expect(claimed.personId).toBe(owner.personId);
    expect(claimed.mode).toBe("link");
    expect(await codeOf(() => run((tx) => claimGoogleState(tx, { state: begun.state })))).toBe(
      "google.invalid",
    );
  });

  it("requires confirmation before starting a link ceremony", async () => {
    const owner = await openManagementSession(suite.db, "staff");
    expect(
      await codeOf(() =>
        run((tx) =>
          beginGoogleLink(tx, {
            managementSessionId: owner.token,
            ...config,
            keyRing: TOTP_KEY_RING,
          }),
        ),
      ),
    ).toBe("management_session.proof_required");
  });

  it("links by stable subject, prevents duplicates, and signs an active linked person in", async () => {
    const first = await seedPerson(suite.db, "staff");
    const second = await seedPerson(suite.db, "staff");
    await run((tx) => completeGoogleLink(tx, { personId: first, subject: "google-123" }));
    expect(
      await codeOf(() =>
        run((tx) => completeGoogleLink(tx, { personId: second, subject: "google-123" })),
      ),
    ).toBe("google.already_linked");
    await expect(
      withOutsideDashboard("staff.example.org", () =>
        run((tx) => loginWithGoogle(tx, { subject: "google-123" })),
      ),
    ).rejects.toMatchObject({ code: "google.invalid" });
    const session = await run((tx) => loginWithGoogle(tx, { subject: "google-123" }));
    expect(session.personId).toBe(first);
    expect(
      await readActivityForPerson(suite.db, first, { kinds: ["dashboard.signed_in"] }),
    ).toEqual([
      expect.objectContaining({ subjectId: first, personId: first, data: { method: "google" } }),
    ]);

    await run((tx) => completeGoogleLink(tx, { personId: first, subject: "google-123" }));
    expect(
      suite.db.all(
        sql`select person_id, params from outgoing_mail where kind='security_change' and person_id in (${first},${second})`,
      ),
    ).toEqual([{ person_id: first, params: JSON.stringify({ change: "google_connected" }) }]);
  });

  it("refuses to link a person who is not active, or who does not exist, and writes no subject", async () => {
    const suspended = await seedPerson(suite.db, "staff", "suspended");
    for (const personId of [suspended, "00000000-0000-4000-8000-000000000000"]) {
      expect(
        await codeOf(() =>
          run((tx) => completeGoogleLink(tx, { personId, subject: "google-refused" })),
        ),
      ).toBe("google.invalid");
    }
    const linked = await suite.db.execute<{ id: string }>(
      sql`select id from persons where google_subject = 'google-refused'`,
    );
    expect(linked.rows).toEqual([]);
  });

  it("does not let Google bypass an enrolled Waitron authenticator", async () => {
    const personId = await seedPerson(suite.db, "staff");
    const encrypted = sealText(
      {
        current: {
          version: 1,
          key: Buffer.alloc(32, 5),
        },
      },
      "totp",
      "JBSWY3DPEHPK3PXP",
    );
    await suite.db.execute(
      sql`update persons set google_subject = 'google-mfa', totp_secret = ${encrypted} where id = ${personId}`,
    );
    expect(await codeOf(() => run((tx) => loginWithGoogle(tx, { subject: "google-mfa" })))).toBe(
      "google.second_factor_required",
    );
  });

  it("makes a suspended Google login indistinguishable from an unknown subject", async () => {
    const personId = await seedPerson(suite.db, "staff");
    await suite.db.execute(
      sql`update persons set google_subject = 'google-suspended', status = 'suspended' where id = ${personId}`,
    );
    expect(
      await codeOf(() => run((tx) => loginWithGoogle(tx, { subject: "google-suspended" }))),
    ).toBe("google.invalid");
  });
});

describe("Google OpenID Connect state stored before a backward clock step", () => {
  const NOW = new Date("2026-10-01T12:00:00.000Z");
  const DAY_MS = 24 * 60 * 60 * 1000;
  const later = (ms: number) => new Date(NOW.getTime() + ms);

  it("refuses a state whose expiry lies more than its ten minutes ahead of the clock", async () => {
    const far = await run((tx) => beginGoogleLogin(tx, { ...config, now: later(400 * DAY_MS) }));
    expect(
      await codeOf(() => run((tx) => claimGoogleState(tx, { state: far.state, now: NOW }))),
    ).toBe("google.invalid");
    const justAhead = await run((tx) => beginGoogleLogin(tx, { ...config, now: later(1) }));
    expect(
      await codeOf(() => run((tx) => claimGoogleState(tx, { state: justAhead.state, now: NOW }))),
    ).toBe("google.invalid");
  });

  it("accepts a state begun at the clock", async () => {
    const begun = await run((tx) => beginGoogleLogin(tx, { ...config, now: NOW }));
    const claimed = await run((tx) => claimGoogleState(tx, { state: begun.state, now: NOW }));
    expect(claimed.mode).toBe("login");
  });

  it("keeps a state whose expiry is exactly its ten minutes ahead when the next ceremony begins", async () => {
    const first = await run((tx) => beginGoogleLogin(tx, { ...config, now: NOW }));
    await run((tx) => beginGoogleLogin(tx, { ...config, now: NOW }));
    const claimed = await run((tx) => claimGoogleState(tx, { state: first.state, now: NOW }));
    expect(claimed.mode).toBe("login");
  });

  it("sweeps a state stamped beyond its ten minutes when the next ceremony begins, as it sweeps an expired one", async () => {
    await run((tx) => beginGoogleLogin(tx, { ...config, now: later(400 * DAY_MS) }));
    const ceiling = later(10 * 60 * 1000).toISOString();
    const ahead = () =>
      suite.db.execute<{ n: number }>(
        sql`select count(*) as n from sign_in_challenges where expires_at > ${ceiling}`,
      );
    expect((await ahead()).rows[0]!.n).toBeGreaterThan(0);
    await run((tx) => beginGoogleLogin(tx, { ...config, now: NOW }));
    expect((await ahead()).rows[0]!.n).toBe(0);
  });
});
