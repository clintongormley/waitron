import { sql } from "drizzle-orm";
import { afterEach, expect, it, vi } from "vitest";
import { stampDeployment, withTransaction, writeNodeMembership } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import {
  aeatNetwork,
  expectOnlyTheCertificateCheck,
  firstCertificate,
  standInForAeat,
} from "./testing/aeat-stand-in.js";
import { applyVenueUnderInstallation, provisionBillVenue } from "./testing/bill-venue.js";
import {
  ephemeralServerFixture,
  withTradingBootServer,
} from "./testing/ephemeral-server-fixture.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";

vi.mock("@hono/node-server", async () =>
  (await import("./testing/ephemeral-listener.js")).ephemeralHttpMock(),
);
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));
vi.mock("undici", async (original) =>
  (await import("./testing/aeat-stand-in.js")).undiciWithoutNetwork(original),
);

const { startServer, httpPort } = ephemeralServerFixture();
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
afterEach(() => {
  aeatNetwork.aeat = undefined;
});

it.each([
  ["Preparation", { WAITRON_ONBOARDING_INTENT: "prepare" }, 200, { reason: "valid" }],
  [
    "Demo",
    { WAITRON_ONBOARDING_INTENT: "demo" },
    409,
    { error: { code: "fiscal.certificate_not_used" } },
  ],
  [
    "neither mode, filing to the test service,",
    { WAITRON_FISCAL_TEST_SUBMISSIONS: "enabled" },
    200,
    { reason: "valid" },
  ],
])(
  "a main box in %s answers a check and a save over its own server",
  async (mode, set, status, answer) => {
    const saves = mode === "Preparation";
    const refusal = mode === "Demo" ? answer : { error: { code: "sif.identity_change_waiting" } };
    standInForAeat();
    const venue = await provisionBillVenue(suite.db, {
      apply: applyVenueUnderInstallation("00010"),
    });
    await stampDeployment(suite.db, "preproduction");
    const chart = signedMembershipDoc(0, { signerNodeId: venue.cfg.nodeId });
    await writeNodeMembership(suite.db, chart);
    const cookie = await withTransaction(suite.db, async (tx) => {
      const session = await startManagementSession(tx, {
        method: "password",
        personId: venue.adminId,
      });
      await setFreshManagementSignIn(tx, session.token);
      return `${MANAGEMENT_COOKIE}=${session.token}`;
    });
    const { pfxBase64, passphrase } = firstCertificate("B12345674");
    const box = {
      db: suite.db,
      nodeId: venue.cfg.nodeId,
      scratchPrefix: "waitron-boot-tax-details-",
      httpPort,
      start: (base: NodeJS.ProcessEnv) => {
        const env = { ...base, ...set };
        return startServer(env, env, {
          boxHost: synchronisedBoxHost(),
          requestFromBox: () => false,
        });
      },
    };
    const typed = { legalName: "New SL", taxId: "B12345674" };
    const [shown] = suite.db.all<{ legalName: string; taxId: string }>(
      sql`select legal_name as "legalName", tax_id as "taxId" from taxpayer`,
    );
    await withTradingBootServer(box, async () => {
      const send = (method: string, path: string, body: object) =>
        fetch(`http://127.0.0.1:${httpPort()}/management-api/${path}`, {
          method,
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      const checked = await send("POST", "fiscal-certificate/check", {
        ...typed,
        pfxBase64,
        passphrase,
      });
      expect(checked.status).toBe(status);
      expect(await checked.json()).toMatchObject(answer);
      const certificate = { pfxBase64, passphrase, expectedRevision: null };
      const body = { ...typed, expected: shown, certificate };
      const saved = await send("PUT", "venue-details/tax-details", body);
      expect(await saved.json()).toMatchObject(saves ? { model: { issuer: typed } } : refusal);
      expect(saved.status).toBe(saves ? 200 : 409);
    });
    if (saves) {
      expect(aeatNetwork.asked).toHaveLength(1);
      expect(expectOnlyTheCertificateCheck).toThrow();
      expect(aeatNetwork.asked[0]!.body).toMatch(/>T[0-9a-f]{12}-[^<]+</i);
    } else if (status === 200) expectOnlyTheCertificateCheck();
    else expect(aeatNetwork.asked).toEqual([]);
    const installed = suite.db.all(sql`select tax_id from verifactu_certificates`);
    expect(installed).toEqual(saves ? [{ tax_id: "B12345674" }] : []);
    const names = suite.db.all(sql`select legal_name, tax_id from taxpayer`);
    const now = saves ? typed : shown!;
    expect(names).toEqual([{ legal_name: now.legalName, tax_id: now.taxId }]);
  },
  90_000,
);
