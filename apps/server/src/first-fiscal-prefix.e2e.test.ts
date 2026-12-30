import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Agent } from "undici";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { nodes, openVenueDatabase, withTransaction } from "@waitron/db";
import { emptyDrainResult } from "@waitron/fiscal";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import { filedNumbers, steadyClock } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { nodeId, seriesCodesFor } from "@waitron/shared";
import { PASSWORD, request } from "../test/first-fiscal.js";
import { ownedHourSetup } from "../test/owned-hour-setup.js";
import { startServer } from "./boot.js";
import { layOutSaleReceipt } from "./receipt-print.js";
import { copyMigrationsRoot } from "./testing/boot-harness.js";
import { decodeTicket, printedCommands, readQr } from "./testing/decode-ticket.js";
import { freePorts } from "./testing/free-ports.js";
import { sell } from "./testing/go-live.js";
import { createHourTestClock, type HourTestClock } from "./testing/hour-test-clock.js";
import { useTestProducer } from "./testing/test-producer.js";

useTestProducer();
vi.mock("@waitron/composition", async (original) => {
  const actual = await original<typeof import("@waitron/composition")>();
  const standIns = {
    provisioningSecret: {
      required: () => true,
      inspect: async () => ({ taxId: request.taxId }),
      validate: (raw: unknown) => ({ ...(raw as object), certKind: "sello" }),
      seal: async () => {},
    },
    drain: async () => ({ ...emptyDrainResult(), recordsAccepted: 1 }),
  };
  return {
    ...actual,
    ALL_MODULES: actual.ALL_MODULES.map((module) =>
      module.name === "fiscal-verifactu"
        ? { ...module, fiscal: { ...module.fiscal!, ...standIns } }
        : module,
    ),
  };
});
const time = vi.hoisted(() => ({ clock: undefined as unknown as HourTestClock }));
vi.mock("@waitron/fiscal-verifactu/src/hour-clock-time-service.js", () => ({
  observeTimeServiceHourClock: async () => ({
    source: "internet",
    result: "usable",
    instantMs: time.clock.wall(),
    uncertaintyMs: 500,
    wallStartedMs: time.clock.wall(),
    wallFinishedMs: time.clock.wall(),
    monotonicStartedMs: time.clock.monotonic(),
    monotonicFinishedMs: time.clock.monotonic(),
  }),
}));
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));

const deploymentEnvironment = "production";
let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "first-prefix-"));
  time.clock = createHourTestClock(Date.now());
});
afterEach(() => rm(root, { recursive: true, force: true }));

/** Sets a live venue up through the setup page's own requests. */
async function setUp(letters: string) {
  const state = join(root, "state");
  const migrations = join(root, "migrations");
  await copyMigrationsRoot(migrations);
  const [port] = await freePorts(1);
  const restart = vi.fn();
  const env = {
    WAITRON_ENV: deploymentEnvironment,
    WAITRON_STATE_DIR: state,
    WAITRON_VENUE_DIR: join(root, "venue"),
    WAITRON_MIGRATIONS_DIR: migrations,
    WAITRON_HTTP_HOST: "127.0.0.1",
    WAITRON_HTTP_PORT: String(port),
    WAITRON_HTTP_LANDING_PORT: "0",
    WAITRON_MANAGEMENT_RP_ID: "localhost",
    WAITRON_MANAGEMENT_ORIGIN: "https://localhost",
  };
  const server = await startServer(env, {}, { testClock: time.clock, restart });
  const agent = new Agent({ connect: { ca: await readFile(join(state, "tls/ca.crt")) } });
  try {
    const send = ((input, options) =>
      fetch(input, { ...options, dispatcher: agent } as RequestInit)) as typeof fetch;
    const url = `https://127.0.0.1:${port}`;
    const venue = { ...request, ...seriesCodesFor(letters) };
    const { headers } = await ownedHourSetup(send, url, venue, PASSWORD, undefined, time.clock);
    const aeatCert = { pfxBase64: "c3ludGhldGlj", passphrase: "synthetic" };
    const body = JSON.stringify({ mode: "live", aeatCert });
    for (const step of ["fiscal-test", "provision"]) {
      const answer = await send(`${url}/setup-api/${step}`, { method: "POST", headers, body });
      expect(answer.status, await answer.text()).toBe(200);
    }
    await vi.waitFor(() => expect(restart).toHaveBeenCalledWith("signal"));
  } finally {
    await server.close();
    await agent.close();
  }
}

// Six letters make the longest number, so the largest QR code.
it.each(["B2", "ABC123"])(
  "a venue set up with %s has the letters in its first invoice's number, receipt, QR code and filed box number",
  async (letters) => {
    await setUp(letters);
    const store = await openVenueDatabase(join(root, "venue"));
    try {
      const db = store.venue;
      await sell(db, deploymentEnvironment);
      const [record] = await filedNumbers(db);
      const minute = record!.box.slice(letters.length + 1);
      expect(minute).toMatch(/^[0-9A-Z]{5}$/);
      expect(record!.box).toBe(`${letters}-${minute}`);
      expect(record!.number).toBe(`${letters}-S-${minute}/1`);
      const [node] = await db.select({ id: nodes.id }).from(nodes);
      const cfg = { nodeId: nodeId(node!.id), locale: "es-ES", simplifiedInvoiceLimit: null };
      const backend = new VerifactuBackend({ db, clock: steadyClock, deploymentEnvironment });
      const printer = { paperWidth: "58mm", resolution: "203dpi" } as const;
      const receipt = await withTransaction(db, (tx) =>
        layOutSaleReceipt(backend, tx, cfg, record!.saleId, false, printer, null),
      );
      expect(decodeTicket(receipt)).toContain(record!.number);
      const codes = printedCommands(receipt).flatMap((command) =>
        command.widthDots === undefined ? [] : (readQr(command) ?? []),
      );
      const inCodes = codes.map((code) => new URL(code).searchParams.get("numserie"));
      expect(inCodes).toEqual([record!.number]);
    } finally {
      await store.close();
    }
  },
);
