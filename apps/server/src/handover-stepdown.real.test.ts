import { seedModuleSettings } from "../test/module-settings.js";
// The card capture is held by a stand-in card provider passed through `StartServerSeams.cardPool`:
// the simulator holds a capture only on a Demo or Prepare box, and neither of those files with AEAT.
import { randomUUID } from "node:crypto";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { sql } from "drizzle-orm";
import type { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loadKeyRing, putCredential } from "@waitron/credentials";
import { seedPendingEnvios } from "@waitron/fiscal-verifactu/test/drain-fixtures.js";
import type { HandoverBinding } from "@waitron/handover";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { reconciliationRuns } from "@waitron/payments";
import { readHandoverRestriction } from "@waitron/node-db";
import { FakePaymentProvider } from "@waitron/payments/src/testing/fake-provider.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { readBillEditState } from "./bill-editing.js";
import type { StartedServer } from "./boot.js";
import type { StepDownRequest, StepDownResult } from "./handover-stepdown.js";
import { beginHandover } from "./handover-store.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { holdChartNamingMainBox } from "./testing/membership-doc-fixture.js";
import {
  capturedPendingPayment,
  fiscalRecordCount,
  provisionBillVenue,
  tabWith,
  type BillVenue,
} from "./testing/bill-venue.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { VENUE_MODE_HEADER } from "@waitron/shared";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { beforeServerStarts, startServer, httpPort } = ephemeralServerFixture();

/** Every call each outside stand-in received, by `Date.now()` when it was made. */
const outside = vi.hoisted(() => ({
  submits: [] as number[],
  reconciles: [] as number[],
  sweeps: [] as number[],
  holdSubmit: null as Promise<void> | null,
  holdSettle: null as Promise<void> | null,
  settleHeld: false,
  holdReconcile: null as (() => Promise<void>) | null,
  atGateClose: null as { submits: number; reconciles: number; sweeps: number } | null,
}));

// The suite stands for a box that prepared the handover while it was running, so its start does not
// abandon the operation seeded at `prepared` (`repairAtStart`); the `peerCheck` seam below keeps it
// from waiting on that operation.
vi.mock("./start-peer-check.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./start-peer-check.js")>()),
  repairAtStart: () => Promise.resolve(),
}));

// The card follow-up job sleeps at most 50 ms between passes, so a loop nobody stopped sweeps again
// inside the window the test holds open after the stepdown.
vi.mock("./card-follow-up.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./card-follow-up.js")>();
  return {
    ...actual,
    cardFollowUpJob: (...args: Parameters<typeof actual.cardFollowUpJob>) => {
      const job = actual.cardFollowUpJob(...args);
      return { ...job, minSleepMs: 50, maxSleepMs: 50 };
    },
  };
});

// The card follow-up's settle step, held at its start: boot's own wiring decides which stop signal
// the real pass receives.
vi.mock("./bill-payments-loop.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./bill-payments-loop.js")>();
  return {
    ...actual,
    settlePendingBillPayments: async (
      ...args: Parameters<typeof actual.settlePendingBillPayments>
    ) => {
      const held = outside.holdSettle;
      outside.holdSettle = null;
      if (held !== null) {
        outside.settleHeld = true;
        await held;
      }
      return actual.settlePendingBillPayments(...args);
    },
  };
});

// The real drain and its loop, with AEAT's transport replaced by a fake that counts submissions
// and holds the first answer, and a batch cap of three so the seeded records are three batches due.
vi.mock("@waitron/module", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/module")>();
  return {
    ...actual,
    fiscalSlot: (...args: Parameters<typeof actual.fiscalSlot>) => {
      const real = actual.fiscalSlot(...args);
      if (real.id !== "verifactu") return real;
      const drainHere: typeof real.drain = async (
        { db, environment, skipRetryMs, signal },
        now,
      ) => {
        // Imported here: the fiscal package imports this mocked module, so a factory-time import
        // never settles.
        const { drain } = await import("@waitron/fiscal-verifactu");
        const { createFakeAeat } = await import("@waitron/verifactu/testing");
        const fake = createFakeAeat({ serverNow: new Date("2026-07-21T00:00:00Z") }).client();
        const client = {
          ...fake,
          submit: async (...submitted: Parameters<typeof fake.submit>) => {
            outside.submits.push(Date.now());
            const hold = outside.holdSubmit;
            outside.holdSubmit = null;
            if (hold !== null) await hold;
            return fake.submit(...submitted);
          },
        };
        return drain(
          {
            db,
            resolveClient: () => Promise.resolve(client),
            skipRetryMs,
            environment,
            maxRegistrosPorEnvio: 3,
            ...(signal === undefined ? {} : { signal }),
          },
          now,
        );
      };
      return { ...real, drain: drainHere };
    },
  };
});

vi.mock("./handover-gate.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./handover-gate.js")>();
  return {
    ...actual,
    createHandoverGate: (...args: Parameters<typeof actual.createHandoverGate>) => {
      const gate = actual.createHandoverGate(...args);
      gate.closed.addEventListener(
        "abort",
        () => {
          outside.atGateClose = {
            submits: outside.submits.length,
            reconciles: outside.reconciles.length,
            sweeps: outside.sweeps.length,
          };
        },
        { once: true },
      );
      return gate;
    },
  };
});

vi.mock("@waitron/payments", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/payments")>();
  return {
    ...actual,
    runDue: async (...args: Parameters<typeof actual.runDue>) => {
      const pause = outside.holdReconcile;
      if (pause !== null) await pause();
      return actual.runDue(...args);
    },
  };
});

// Stripe's reconciler, counting each call and finding nothing.
vi.mock("@waitron/payments-stripe", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/payments-stripe")>();
  class CountingReconciler {
    readonly provider = "stripe";
    reconcile(period: { from: Date; to: Date }) {
      outside.reconciles.push(Date.now());
      return Promise.resolve({
        period,
        checked: 0,
        unsettled: [],
        lostSettlement: [],
        orphan: [],
        missingLocal: [],
        drift: [],
        incidentsRaised: 0,
        remediated: 0,
        remediationFailures: [],
      });
    }
  }
  return { ...actual, StripeReconciler: CountingReconciler };
});

const migrations = migrationOptionsFor(manifestSets(), null);
const suite = useVenueDb({ migrations, resetPerTest: false });

const KEY_ENV = {
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
};
const DESTINATION = "22222222-2222-4222-8222-222222222222";
const OP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
/** The venue's other box, whose page a till may be on: an origin the held chart admits. */
const OTHER_BOX = "https://spare.example";
const STRANGER = "https://stranger.example";

/** Rejects naming `what` if `promise` has not settled within `ms`. */
async function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} still waiting after ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** How long the server stays up after releasing AEAT and the held settle step, before the sale. */
const WINDOW_MS = 300;

function hold() {
  let release!: () => void;
  const wait = new Promise<void>((done) => (release = done));
  return { release, wait };
}

interface CrossOrigin {
  preflight: { status: number; allowOrigin: string | null };
  payment: { status: number; body: unknown; allowOrigin: string | null };
}

interface Observed {
  stepdown: { status: number; body: unknown };
  billPayment: { status: number; body: unknown; collectCalls: number };
  fromOtherBox: CrossOrigin & { collectCalls: number };
  fromStranger: CrossOrigin;
  sale: { status: number; body: Record<string, unknown> };
  salesForOrder: number;
  restarts: number;
  submitsBeforeStepdown: number;
  reconcilesBeforeStepdown: number;
  sweepsBeforeStepdown: number;
  capturedPayment: { state: string; fiscalRecords: number };
}

describe("a card sale in flight when the box steps down", () => {
  let server: StartedServer | undefined;
  let scratch: string | undefined;
  let observed: Observed | undefined;
  // Released before the close, so a case that failed half-way still lets the server stop.
  const releases: (() => void)[] = [];

  beforeAll(async () => {
    beforeServerStarts();
    const venue: BillVenue = await provisionBillVenue(suite.db);
    const nodeId = venue.cfg.nodeId;
    const ring = loadKeyRing(KEY_ENV);
    // Nine records waiting, three batches at the cap; their wait is cleared by Retry now once the
    // stand-ins have each been reached once, so the drain that holds AEAT is a later pass.
    await seedPendingEnvios(suite.db, {
      count: 9,
      identity: { nodeId, nif: "61000002T" },
      entorno: "preproduction",
    });
    // The fixture adds a standard series of its own; the sale files in the venue's.
    await suite.db.execute(
      sql`update invoice_series set retired_at = ${new Date().toISOString()}
          where node_id = ${nodeId} and purpose = 'standard' and id <> ${venue.seriesId}`,
    );
    const later = new Date(Date.now() + 60 * 60_000).toISOString();
    await suite.db.execute(sql`update verifactu_submissions set proximo_intento_en = ${later}`);
    await withTransaction(suite.db, (tx) =>
      putCredential(tx, ring, {
        personId: null,
        purpose: "payments.stripe",
        value: {
          secretKey: "sk_test_stepdown",
          webhookSecret: "whsec_stepdown",
          successUrl: "https://example.test/ok",
          cancelUrl: "https://example.test/no",
        },
      }),
    );
    const adminSession = await withTransaction(suite.db, (tx) =>
      startManagementSession(tx, { method: "password", personId: venue.adminId }),
    );
    const adminCookie = `${MANAGEMENT_COOKIE}=${adminSession.token}`;
    const binding: HandoverBinding = {
      operationId: OP,
      scenario: "controlled",
      venue: { country: "ES", taxId: "61000002T", environment: "preproduction" },
      sourceNodeId: nodeId,
      destinationNodeId: DESTINATION,
      membership: { term: 3, digest: "a".repeat(64) },
    };
    await beginHandover({ node: suite.node, nodeId }, binding, "source");
    await holdChartNamingMainBox(
      suite.db,
      { nodeId, contactUrl: "https://dashboard.example" },
      { nodeId: DESTINATION, contactUrl: OTHER_BOX },
    );

    scratch = await mkdtemp(join(tmpdir(), "waitron-stepdown-real-"));
    const migrationsRoot = join(scratch, "migrations");
    for (const [index, set] of manifestSets().entries()) {
      await cp(migrations[index]!.migrationsFolder, join(migrationsRoot, set.name), {
        recursive: true,
      });
    }
    await seedModuleSettings(suite.db, { "fiscal-none": false });
    await suite.db.execute(sql`update card_readers set provider = 'stripe'`);
    // A reconcile recorded twenty days ago leaves every day since a gap, and one period a pass
    // keeps the rest due on every pass, so a pass nobody stopped reconciles again.
    const dayStart = Date.UTC(
      new Date().getUTCFullYear(),
      new Date().getUTCMonth(),
      new Date().getUTCDate(),
    );
    const oldPeriod = new Date(dayStart - 20 * 24 * 60 * 60_000);
    await suite.db.insert(reconciliationRuns).values({
      duty: "payments.reconcile.stripe",
      periodFrom: oldPeriod.toISOString(),
      periodTo: new Date(oldPeriod.getTime() + 24 * 60 * 60_000).toISOString(),
      state: "succeeded",
      attempts: 1,
    });
    const billId = await tabWith(venue, "Small beer");
    // A charged card payment the follow-up has yet to settle: its invoice is due on the first pass.
    const capturedBill = await tabWith(venue, "Small beer");
    const captured = await capturedPendingPayment(venue, capturedBill, 300);
    const expectedEdit = await withTransaction(suite.db, (tx) => readBillEditState(tx, billId));
    let restarts = 0;
    const restarted = hold();
    const database = suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file;
    const env: Record<string, string> = {
      ...KEY_ENV,
      WAITRON_HTTP_LANDING_PORT: "0",
      WAITRON_MANAGEMENT_ORIGIN: "https://dashboard.example",
      WAITRON_STATE_DIR: scratch,
      WAITRON_VENUE_DIR: dirname(database),
      WAITRON_NODE_ID: nodeId,
      WAITRON_MIGRATIONS_DIR: migrationsRoot,
      // A live box, because a practice one takes cards on its pretend reader only.
      WAITRON_ENV: "dev",
      WAITRON_ONBOARDING_INTENT: "live",
      WAITRON_CLOUD_ORIGIN: "https://cloud.example",
      WAITRON_FISCAL_TEST_SUBMISSIONS: "enabled",
    };

    const reconcile = hold();
    const reachedScheduler = hold();
    releases.push(reconcile.release);
    outside.holdReconcile = () => {
      if (outside.reconciles.length === 0) return Promise.resolve();
      outside.holdReconcile = null;
      reachedScheduler.release();
      return reconcile.wait;
    };
    // Held across the stepdown, so the pass that settles began before it, and any later sweep is a
    // pass the stopped loop should never have started.
    const settling = hold();
    releases.push(settling.release);
    outside.holdSettle = settling.wait;
    let card: FakePaymentProvider | undefined;
    server = await startServer(env, env, {
      timings: { maxTickMs: 600000, minTickMs: 200, scheduler: { maxPeriodsPerTick: 1 } },
      boxHost: synchronisedBoxHost(),
      peerCheck: () => Promise.resolve({ result: "proceed", successorNodeId: null }),
      // The venue's readers are Stripe's here, so the till's own credential check passes and the
      // card sweep reaches this stand-in through the held Stripe credential.
      cardPool: ({ db }) => {
        card = new FakePaymentProvider(db);
        Object.defineProperty(card, "provider", { value: "stripe" });
        const resolvePending = card.resolvePending.bind(card);
        card.resolvePending = async (now) => {
          outside.sweeps.push(Date.now());
          return resolvePending(now);
        };
        return {
          get: (providerId) =>
            providerId === "stripe"
              ? Promise.resolve(card!)
              : Promise.reject(new Error(`no stand-in for ${providerId}`)),
          evict: () => {},
        };
      },
      stepdown: {
        mount: (app: Hono, stepDown: (request: StepDownRequest) => Promise<StepDownResult>) => {
          app.post("/test/stepdown", async (c) =>
            c.json(await stepDown({ binding, kind: "handed-over", self: c })),
          );
        },
      },
      restart: () => {
        restarts += 1;
        restarted.release();
      },
    });
    const base = `http://127.0.0.1:${httpPort()}`;
    await vi.waitFor(
      async () => {
        expect((await fetch(`${base}/health`)).status).toBe(200);
      },
      { timeout: 10_000 },
    );
    // Each stand-in is reached before the stepdown, so a zero after it is not a stand-in nobody calls.
    await vi.waitFor(
      () => {
        expect(outside.sweeps.length).toBeGreaterThan(0);
        expect(outside.reconciles.length).toBeGreaterThan(0);
        expect(outside.settleHeld).toBe(true);
      },
      { timeout: 10_000 },
    );

    const aeat = hold();
    releases.push(aeat.release);
    outside.holdSubmit = aeat.wait;
    const retry = await fetch(`${base}/management-api/fiscal-outbox/retry`, {
      method: "POST",
      headers: {
        cookie: adminCookie,
        origin: "https://dashboard.example",
        "content-type": "application/json",
      },
      body: "{}",
    });
    expect(retry.status).toBe(200);
    await vi.waitFor(() => expect(outside.submits).toHaveLength(1), { timeout: 10_000 });

    const releaseCard = card!.holdNextCollect();
    releases.push(releaseCard);
    const workingOrderId = randomUUID();
    const paying = fetch(`${base}/api/working-orders/${workingOrderId}/payments`, {
      method: "POST",
      headers: {
        cookie: venue.cookie,
        [VENUE_MODE_HEADER]: "live",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        dining: "eat_in",
        submissionId: workingOrderId,
        kind: "share",
        shareOf: 1,
        method: "card",
        entry: "reader",
        basket: {
          zoneId: venue.zoneId,
          lines: [{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }],
        },
      }),
    });
    await vi.waitFor(() => expect(card!.collectCalls).toHaveLength(1), { timeout: 10_000 });

    await within(reachedScheduler.wait, 10_000, "a reconciliation pass at the scheduler");
    const asked = await fetch(`${base}/test/stepdown`, { method: "POST" });
    const stepdown = { status: asked.status, body: await asked.json() };
    reconcile.release();
    const atGateClose = outside.atGateClose;
    if (atGateClose === null) throw new Error("the handover gate did not close");
    const billPaid = await fetch(`${base}/api/working-orders/${billId}/payments`, {
      method: "POST",
      headers: {
        cookie: venue.cookie2,
        [VENUE_MODE_HEADER]: "live",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "3.00",
        method: "card",
        entry: "reader",
        applied: "3.00",
        tip: "0.00",
        expectedEdit,
      }),
    });
    const billPayment = {
      status: billPaid.status,
      body: await billPaid.json(),
      collectCalls: card!.collectCalls.length,
    };
    const crossOrigin = async (origin: string): Promise<CrossOrigin> => {
      const path = `${base}/api/working-orders/${billId}/payments`;
      const asked = await fetch(path, {
        method: "OPTIONS",
        headers: {
          origin,
          "access-control-request-method": "POST",
          "access-control-request-headers": "content-type",
        },
      });
      const paid = await fetch(path, {
        method: "POST",
        headers: {
          origin,
          cookie: venue.cookie2,
          [VENUE_MODE_HEADER]: "live",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          submissionId: randomUUID(),
          kind: "contribution",
          amount: "3.00",
          method: "card",
          entry: "reader",
          applied: "3.00",
          tip: "0.00",
          expectedEdit,
        }),
      });
      return {
        preflight: {
          status: asked.status,
          allowOrigin: asked.headers.get("access-control-allow-origin"),
        },
        payment: {
          status: paid.status,
          body: await paid.json(),
          allowOrigin: paid.headers.get("access-control-allow-origin"),
        },
      };
    };
    const fromOtherBox = {
      ...(await crossOrigin(OTHER_BOX)),
      collectCalls: card!.collectCalls.length,
    };
    const fromStranger = await crossOrigin(STRANGER);

    aeat.release();
    settling.release();
    // The held sale keeps the server up, so a drain pass or a card loop nobody stopped would
    // reach its stand-in in this window.
    await new Promise((resolve) => setTimeout(resolve, WINDOW_MS));
    releaseCard();
    const paid = await within(paying, 10_000, "the held sale's answer");
    const sale = { status: paid.status, body: (await paid.json()) as Record<string, unknown> };
    await within(restarted.wait, 10_000, "the restart after the stepdown's close");
    // The stepdown closed the server before it restarted; reading the folder now is after close().
    expect(await readHandoverRestriction(suite.node, nodeId)).not.toBeNull();
    const [{ n }] = suite.db.all<{ n: number }>(
      sql`select count(*) as n from sales where working_order_id = ${workingOrderId}`,
    ) as [{ n: number }];
    const [{ state: capturedState }] = suite.db.all<{ state: string }>(
      sql`select state from bill_payments where id = ${captured}`,
    ) as [{ state: string }];
    observed = {
      stepdown,
      billPayment,
      fromOtherBox,
      fromStranger,
      sale,
      salesForOrder: n,
      restarts,
      submitsBeforeStepdown: atGateClose.submits,
      reconcilesBeforeStepdown: atGateClose.reconciles,
      sweepsBeforeStepdown: atGateClose.sweeps,
      capturedPayment: {
        state: capturedState,
        fiscalRecords: fiscalRecordCount(venue, capturedBill),
      },
    };
  }, 120_000);

  afterAll(async () => {
    for (const release of releases) release();
    try {
      if (server !== undefined) await server.close();
    } finally {
      if (scratch !== undefined) await rm(scratch, { recursive: true, force: true });
    }
  });

  const seen = (): Observed => {
    if (observed === undefined) throw new Error("the stepdown was not observed");
    return observed;
  };

  // Control, run locally and not committed: with the gate's close in `stepDown` replaced by
  // `tradingAdmission.requireRestart()`, this case fails with
  //   expected { error: { …(2) } } to not have property "error"
  // receiving { code: "venue.time_zone_not_ready", params: { reason: "restart_required" } }.
  // The sale's second transaction committing here is also the proof that the trading admission
  // still reads ready while the stepdown waits for admitted work.
  it("the sale admitted before the stepdown commits its second transaction", () => {
    expect(seen().sale.body).not.toHaveProperty("error");
    expect(seen().sale.status).toBe(200);
    expect(seen().sale.body.outcome).toBe("received");
    expect(seen().salesForOrder).toBe(1);
  });

  // Control, run locally and not committed: with this payment sent before the stepdown instead,
  // this case fails with
  //   expected { status: 200, body: { …(4) }, …(1) } to deeply equal { status: 503, …(2) }
  // (the received body is the settled bill, its card payment `received`, and collectCalls 2).
  it("a reader bill payment made after the stepdown began is refused handover.stepping_down and asks no reader", () => {
    expect(seen().billPayment).toEqual({
      status: 503,
      body: { error: { code: "handover.stepping_down", params: {} } },
      collectCalls: 1,
    });
  });

  // Control, run locally and not committed: with `{ cors: corsForVenue(allowOrigin) }` dropped from
  // `createHandoverGate` in boot.ts, this case fails with
  //   expected { …(3) } to deeply equal { …(3) }
  // receiving the preflight as status 503 and both allowOrigin values null.
  it("a till on the venue's other box gets its preflight answered and can read the bill payment's refusal, and no reader is asked", () => {
    expect(seen().fromOtherBox).toEqual({
      preflight: { status: 204, allowOrigin: OTHER_BOX },
      payment: {
        status: 503,
        body: { error: { code: "handover.stepping_down", params: {} } },
        allowOrigin: OTHER_BOX,
      },
      collectCalls: 1,
    });
  });

  // Control, run locally and not committed: with the same change, this case fails with
  //   expected { …(2) } to deeply equal { …(2) }
  // receiving the preflight as status 503 rather than 204.
  it("a page on an origin the venue does not admit is named no allowed origin, on the preflight or the refusal", () => {
    expect(seen().fromStranger).toEqual({
      preflight: { status: 204, allowOrigin: null },
      payment: {
        status: 503,
        body: { error: { code: "handover.stepping_down", params: {} } },
        allowOrigin: null,
      },
    });
  });

  it("AEAT receives exactly one submission, the batch held before the stepdown began", () => {
    expect(seen().submitsBeforeStepdown).toBe(1);
    expect(outside.submits).toHaveLength(1);
  });

  // The reconcile is held at the scheduler and the card follow-up's pass in its settle step, both
  // across gate closure. The server's restart bounds the observation.
  it("the Stripe reconcile and the card sweep are not called after the stepdown began", () => {
    expect(seen().reconcilesBeforeStepdown).toBeGreaterThan(0);
    expect(seen().sweepsBeforeStepdown).toBeGreaterThan(0);
    expect({
      reconciles: outside.reconciles.slice(seen().reconcilesBeforeStepdown),
      sweeps: outside.sweeps.slice(seen().sweepsBeforeStepdown),
    }).toEqual({ reconciles: [], sweeps: [] });
  });

  // Control, run locally and not committed: with the stop signal dropped from boot's `settle`
  // wiring (`settle: () => settlePendingBillPayments({ ... })`), this case fails with
  //   expected { state: 'received', fiscalRecords: 1 } to deeply equal { state: 'pending', fiscalRecords: +0 }
  // This case reaches the check before each payment; the check at the start of the payment's
  // transaction is covered by the unit cases in bill-payments-loop.test.ts.
  it("a charged card payment the follow-up had not settled when the stepdown began stays pending, with no invoice", () => {
    expect(seen().capturedPayment).toEqual({ state: "pending", fiscalRecords: 0 });
  });

  it("the request that asked for the stepdown received its answer, and the box restarts once", () => {
    expect(seen().stepdown).toEqual({ status: 200, body: { restarting: true, replayed: false } });
    expect(seen().restarts).toBe(1);
  });
});
