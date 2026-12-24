import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, it, onTestFinished, vi } from "vitest";
import { incidents, printJobs, sales, stampDeployment, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { emptyDrainResult } from "@waitron/fiscal";
import { chainHeads } from "@waitron/fiscal-verifactu/test/drain-fixtures.js";
import {
  acceptedByAeat,
  refusedWithCaseOpen,
} from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { BoxHostClient } from "./box-host-client.js";
import type { StartClockState } from "./start-clock-check.js";
import {
  ephemeralServerFixture,
  withTradingBootServer,
} from "./testing/ephemeral-server-fixture.js";
import { saleOf } from "./testing/full-invoice-give-back.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { seatedWith } from "./testing/bill-venue.js";
import { payForSaladAlone } from "./testing/pay-for-salad.js";
import * as fixture from "./testing/split-after-print-fixture.js";
import { clockServiceAnswer, synchronisedBoxHost } from "./testing/synchronised-box-host.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

// The real drain would skip a sale on this venue's missing AEAT credentials.
vi.mock("@waitron/module", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/module")>();
  return {
    ...actual,
    fiscalSlot: (...args: Parameters<typeof actual.fiscalSlot>) => ({
      ...actual.fiscalSlot(...args),
      drain: async () => emptyDrainResult(),
    }),
  };
});

const box = vi.hoisted(() => ({ fenced: false, start: undefined as StartClockState | undefined }));
vi.mock("./membership-fence.js", async (original) => ({
  ...(await original<typeof import("./membership-fence.js")>()),
  isFenced: () => box.fenced,
}));
vi.mock("./start-clock-check.js", async (original) => {
  const actual = await original<typeof import("./start-clock-check.js")>();
  return {
    ...actual,
    startClockState: (...args: Parameters<typeof actual.startClockState>) =>
      (box.start = actual.startClockState(...args)),
  };
});
// Looks five times a second, where the box looks once a minute.
vi.mock("./refused-correction-job.js", async (original) => {
  const actual = await original<typeof import("./refused-correction-job.js")>();
  return {
    ...actual,
    refusedCorrectionJob: (...args: Parameters<typeof actual.refusedCorrectionJob>) => ({
      ...actual.refusedCorrectionJob(...args),
      maxSleepMs: 200,
    }),
  };
});

const { startServer, httpPort } = ephemeralServerFixture();
let venue: OrderVenue;
const suite = useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db, { printReceipts: true });
    await stampDeployment(db, "preproduction");
  },
});

type JobView = { state: string; lastTurnAt: string | null } | undefined;

/** Starts the box and runs `during` with a wait for the job's next two turns. */
function serving(boxHost: BoxHostClient, during: (turns: () => Promise<JobView>) => Promise<void>) {
  let view!: () => JobView;
  return withTradingBootServer(
    {
      db: suite.db,
      nodeId: venue.cfg.nodeId,
      scratchPrefix: "waitron-refused-correction-",
      start: async (env) => {
        const trading = { ...env, WAITRON_FISCAL_TEST_SUBMISSIONS: "enabled" };
        const server = await startServer(trading, trading, { boxHost });
        view = () => server.health.readJobs?.()["fiscal.refused_corrections"];
        return server;
      },
      httpPort,
    },
    () =>
      during(async () => {
        for (let turn = 0; turn < 2; turn++) {
          const last = view()?.lastTurnAt;
          await vi.waitFor(() => expect(view()?.lastTurnAt).not.toBe(last), { timeout: 10_000 });
        }
        return view();
      }),
  );
}

/** What this box is; a mirror keeps the link to its main box, which nothing answers here. */
function role(mode: "mirror" | "primary", singletonRole: "primary" | "secondary") {
  const at = new Date().toISOString();
  const link = (value: string) => (mode === "mirror" ? value : null);
  suite.node.run(sql`insert or replace into box (node_id, mode, singleton_role, role_changed_at,
      mirror_origin_url, mirror_box_hostname, mirror_box_ca_pem, mirror_origin_node_id, mirror_adopted_at)
    values (${venue.cfg.nodeId}, ${mode}, ${singletonRole}, ${at},
      ${link("https://127.0.0.1:1")}, ${link("box")}, ${link("pem")}, ${link(randomUUID())}, ${link(at)})`);
}

it("issues a refused correction again only on the main box, once its clock comes right", async () => {
  const party = await seatedWith(venue, "Steak", "House salad");
  await fixture.printed(venue, party);
  const billed = await saleOf(venue, party.tabId);
  await payForSaladAlone(venue, party);
  const [{ id: first } = { id: "" }] = await suite.db
    .select()
    .from(sales)
    .where(eq(sales.correctsSaleId, billed));
  await acceptedByAeat(suite.db, billed);
  await withTransaction(suite.db, (tx) => refusedWithCaseOpen(tx, first, new Date()));
  const issued = () => suite.db.select().from(sales).where(eq(sales.repeatsSaleId, first));
  onTestFinished(() => {
    box.fenced = false;
  });

  for (const [mode, singleton, fenced] of [
    ["mirror", "secondary", false],
    ["primary", "secondary", false],
    ["primary", "primary", true],
  ] as const) {
    role(mode, singleton);
    box.fenced = fenced;
    await serving(synchronisedBoxHost(), async (turns) => {
      expect(await turns(), `${mode} ${singleton}`).toMatchObject({ state: "not_applicable" });
      expect(await issued()).toEqual([]);
    });
  }

  role("primary", "primary");
  box.fenced = false;
  const unsynchronised: BoxHostClient = {
    clockStatus: async () => clockServiceAnswer(false),
    setClock: async () => ({ available: false, reason: "missing" }),
  };
  await serving(unsynchronised, async (turns) => {
    expect(await turns()).toMatchObject({ state: "waiting", consecutiveFailures: 0 });
    expect(await issued()).toEqual([]);

    box.start!.confirm("by_person", await chainHeads(suite.db));
    await vi.waitFor(async () => expect(await issued()).toHaveLength(1), { timeout: 10_000 });
    await turns();
    const [again, ...more] = await issued();
    expect(more).toEqual([]);
    const paper = suite.db.select().from(printJobs).where(eq(printJobs.saleId, again!.id));
    expect(await paper).toHaveLength(1);
    const alerts = suite.db.select().from(incidents).where(eq(incidents.saleId, again!.id));
    expect(await alerts).toMatchObject([{ code: "fiscal.correction_issued_again" }]);
  });
}, 120_000);
