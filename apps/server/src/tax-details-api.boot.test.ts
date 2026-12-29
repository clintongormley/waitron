import { sql } from "drizzle-orm";
import { afterEach, expect, it, vi } from "vitest";
import { withTransaction } from "@waitron/db";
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
import { provisionBillVenue } from "./testing/bill-venue.js";
import {
  ephemeralServerFixture,
  withTradingBootServer,
} from "./testing/ephemeral-server-fixture.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";

vi.mock("@hono/node-server", async () =>
  (await import("./testing/ephemeral-listener.js")).ephemeralHttpMock(),
);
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
])(
  "a main box in %s answers a check over its own server",
  async (_mode, set, status, answer) => {
    standInForAeat();
    const venue = await provisionBillVenue(suite.db);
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
    await withTradingBootServer(box, async () => {
      const url = `http://127.0.0.1:${httpPort()}/management-api/fiscal-certificate/check`;
      const response = await fetch(url, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ legalName: "New SL", taxId: "B12345674", pfxBase64, passphrase }),
      });
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject(answer);
    });
    if (status === 200) expectOnlyTheCertificateCheck();
    else expect(aeatNetwork.asked).toEqual([]);
    const saved = suite.db.all(sql`select tax_id from taxpayer`);
    expect(saved).toEqual([{ tax_id: "61000002T" }]);
  },
  90_000,
);
