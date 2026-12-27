import { rm, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { stampDeployment } from "@waitron/db";
import { setSingletonRole } from "@waitron/node-db";
import { createProblemReportStore } from "./problem-report-store.js";
import { cardFollowUpJob } from "./card-follow-up.js";
import { emptyDrainResult } from "@waitron/fiscal";
import { FISCAL_SLOT } from "@waitron/fiscal-verifactu/src/slot.js";
import { freePort } from "./testing/free-ports.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import {
  KEY_ENV,
  TRADING_STATE_DIR,
  copyMigrationsRoot,
  freshVenue,
  seedSharedVenue,
} from "./testing/boot-harness.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});
vi.mock("./card-follow-up.js", async (original) => ({
  ...(await original<typeof import("./card-follow-up.js")>()),
  cardFollowUpJob: vi.fn((await original<typeof import("./card-follow-up.js")>()).cardFollowUpJob),
}));
const { startServer, httpPort } = ephemeralServerFixture();
afterAll(async () => {
  await rm(TRADING_STATE_DIR, { recursive: true, force: true });
});

function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("boot's fiscal reconciliation duty", () => {
  it("serves HTTP and runs submission while its startup lookup is pending, then joins it on close", async () => {
    const venue = await freshVenue();
    const migrations = await mkdtemp(join(tmpdir(), "waitron-fiscal-reconciliation-migrations-"));
    const held = gate();
    const called: Date[] = [];
    let lookupSignal: AbortSignal | undefined;
    const create = vi
      .spyOn(FISCAL_SLOT, "createReconciliation")
      .mockImplementation(() => async (at, signal) => {
        lookupSignal = signal;
        called.push(at);
        await held.promise;
        return { nextDueAt: new Date(at.getTime() + 86_400_000) };
      });
    const drain = vi.spyOn(FISCAL_SLOT, "drain").mockResolvedValue(emptyDrainResult());
    let server: Awaited<ReturnType<typeof startServer>> | undefined;
    try {
      await seedSharedVenue(venue.store.venue);
      await copyMigrationsRoot(migrations);
      server = await startServer({
        ...KEY_ENV,
        WAITRON_ENV: "preproduction",
        WAITRON_FISCAL_TEST_SUBMISSIONS: "enabled",
        WAITRON_VENUE_DIR: venue.directory,
        WAITRON_MIGRATIONS_DIR: migrations,
        WAITRON_HTTP_PORT: String(await freePort()),
      });
      await vi.waitFor(() => expect(called).toHaveLength(1));
      await vi.waitFor(() => expect(server!.health.lastPassAt).not.toBeNull());
      const response = await fetch(`http://127.0.0.1:${httpPort()}/api/node`);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ acceptingSales: true });
      expect(drain).toHaveBeenCalled();
      expect(server.health.readJobs?.()).toMatchObject({
        "fiscal.drain": { kind: "job" },
        "payments.reconcile": { kind: "job" },
        "fiscal.reconciliation": { kind: "job", state: "running" },
      });
      expect(create.mock.calls[0]![0]).toMatchObject({
        nodeId: KEY_ENV.WAITRON_NODE_ID,
        environment: "preproduction",
      });
      // Both duties get the one reporter, and what it is told reaches the saved reports.
      const sending = drain.mock.calls[0]![0].reportUnreadableReply;
      expect(sending).toBeTypeOf("function");
      expect(create.mock.calls[0]![0].reportUnreadableReply).toBe(sending);
      void sending!({ code: "fiscal.unreadable_reply.list.html_page", lines: () => ["Reason: x"] });
      const saved = createProblemReportStore(TRADING_STATE_DIR, vi.fn(), () => new Date());
      await vi.waitFor(async () => expect(await saved.list()).toMatchObject([{ fromBox: true }]));
      const [report] = await saved.list();
      expect(await saved.read(report!.reportId)).toBe("Waitron version: unreleased\nReason: x");
      let stopped = false;
      const close = server.close().then(() => {
        stopped = true;
      });
      await vi.waitFor(() => expect(lookupSignal?.aborted).toBe(true));
      expect(stopped).toBe(false);
      held.resolve();
      await close;
      expect(stopped).toBe(true);
      expect(called).toHaveLength(1);
    } finally {
      held.resolve();
      await server?.close();
      create.mockRestore();
      drain.mockRestore();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(migrations, { recursive: true, force: true });
    }
  }, 60_000);

  it.each([
    { intent: undefined, optedIn: false, secondary: false },
    { intent: "demo", optedIn: true, secondary: false },
    { intent: "prepare", optedIn: true, secondary: false },
    { intent: undefined, optedIn: true, secondary: true },
  ])(
    "keeps lookups off for intent $intent, opted-in $optedIn, secondary $secondary",
    async ({ intent, optedIn, secondary }) => {
      const venue = await freshVenue();
      const migrations = await mkdtemp(join(tmpdir(), "waitron-fiscal-reconciliation-policy-"));
      const calls: Date[] = [];
      const create = vi
        .spyOn(FISCAL_SLOT, "createReconciliation")
        .mockImplementation(() => async (at) => {
          calls.push(at);
          return { nextDueAt: new Date(at.getTime() + 86_400_000) };
        });
      let server: Awaited<ReturnType<typeof startServer>> | undefined;
      try {
        await seedSharedVenue(venue.store.venue);
        if (secondary) {
          await stampDeployment(venue.store.venue, "preproduction");
          await setSingletonRole(venue.store, KEY_ENV.WAITRON_NODE_ID, "secondary", "fenced");
        }
        await copyMigrationsRoot(migrations);
        server = await startServer({
          ...KEY_ENV,
          WAITRON_ENV: "preproduction",
          WAITRON_ONBOARDING_INTENT: intent,
          WAITRON_FISCAL_TEST_SUBMISSIONS: optedIn ? "enabled" : undefined,
          WAITRON_VENUE_DIR: venue.directory,
          WAITRON_MIGRATIONS_DIR: migrations,
          WAITRON_HTTP_PORT: String(await freePort()),
        });
        await vi.waitFor(() => expect(server!.health.lastPassAt).not.toBeNull());
        await server.close();
        expect(calls).toEqual([]);
      } finally {
        await server?.close();
        create.mockRestore();
        await venue.store.close();
        await rm(venue.directory, { recursive: true, force: true });
        await rm(migrations, { recursive: true, force: true });
      }
    },
    60_000,
  );
  it("waits for a started lookup when a later boot step throws", async () => {
    const venue = await freshVenue();
    const migrations = await mkdtemp(join(tmpdir(), "waitron-fiscal-reconciliation-failed-start-"));
    const held = gate();
    const started = gate();
    const called: Date[] = [];
    let lookupSignal: AbortSignal | undefined;
    const failure = new Error("later boot step failed");
    const create = vi
      .spyOn(FISCAL_SLOT, "createReconciliation")
      .mockImplementation(() => async (at, signal) => {
        lookupSignal = signal;
        called.push(at);
        started.resolve();
        await held.promise;
        return { nextDueAt: new Date(at.getTime() + 86_400_000) };
      });
    vi.mocked(cardFollowUpJob).mockImplementationOnce(() => {
      throw failure;
    });
    let pending: Promise<unknown> | undefined;
    try {
      await seedSharedVenue(venue.store.venue);
      await copyMigrationsRoot(migrations);
      let settled = false;
      pending = new Promise<void>((resolve) => setTimeout(resolve, 1200))
        .then(async () =>
          startServer({
            ...KEY_ENV,
            WAITRON_ENV: "preproduction",
            WAITRON_FISCAL_TEST_SUBMISSIONS: "enabled",
            WAITRON_VENUE_DIR: venue.directory,
            WAITRON_MIGRATIONS_DIR: migrations,
            WAITRON_HTTP_PORT: String(await freePort()),
          }),
        )
        .then(
          async (server) => {
            await server.close();
            return "unexpected server";
          },
          (error: unknown) => error,
        )
        .then((result) => {
          settled = true;
          return result;
        });
      await Promise.race([started.promise, pending]);
      expect(called).toHaveLength(1);
      await vi.waitFor(() => expect(lookupSignal?.aborted).toBe(true));
      expect(settled).toBe(false);
      held.resolve();
      expect(await pending).toBe(failure);
      expect(settled).toBe(true);
      expect(called).toHaveLength(1);
    } finally {
      held.resolve();
      await pending;
      create.mockRestore();
      await venue.store.close();
      await rm(venue.directory, { recursive: true, force: true });
      await rm(migrations, { recursive: true, force: true });
    }
  }, 60_000);
});
