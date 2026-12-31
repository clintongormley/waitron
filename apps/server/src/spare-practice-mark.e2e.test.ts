// A practice main box and a spare that joins it over HTTPS, both started in this process, then the
// spare's emergency switch, and a cash sale and a card sale on it, never sent to AEAT. The spare's
// first copy is placed by the test, where a real one comes from the spare's store. That store needs
// versitygw (`node scripts/setup-s3-test-server.mjs`): without it the case is SKIPPED, or fails with
// CI=true or WAITRON_REQUIRE_TEST_TOOLS=1.
import { savedSubmissionCounts } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { loadKeyRing } from "@waitron/credentials";
import {
  deviceProfiles,
  devices,
  nodes,
  printJobs,
  sales,
  stampDeployment,
  withTransaction,
} from "@waitron/db";
import { FISCAL_ROUTES, FISCAL_SLOT } from "@waitron/fiscal-verifactu";
import { readNodeMode } from "@waitron/node-db";
import { cardReaders } from "@waitron/payments";
import type { VenueRequest } from "@waitron/provisioning";
import { PERSON_HEADER } from "@waitron/shared";
import { PAIR_COPY_DIR, VENUE_FILE } from "@waitron/store";
import { loadBoxEnv } from "./box-env.js";
import { parseEnvFile } from "./env-file.js";
import { PENDING_ADOPTION_FILE } from "./finish-adoption.js";
import { PAIR_COPY_READY_FILE } from "./spare-copy.js";
import {
  CERTIFICATE_CARD,
  SENDING_RUN_MS,
  aeatNetwork,
  expectOnlyTheSampleInvoice,
  firstCertificate,
  sendingRun,
  standInForAeat,
} from "./testing/aeat-stand-in.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { resolveVersitygw } from "./testing/s3-test-server.js";
import { waitUntil } from "./testing/scenario-stages.js";
import { JoinPairs } from "./testing/spare-join-pair.js";
import {
  ADMIN,
  BOOT_MS,
  VENUE_M,
  WAIT_POLL_MS,
  boundedStart,
  managementHeaders,
  readOutside,
  seedCounterTill,
  type TestBox,
} from "./testing/spare-join-scenario.js";
import type { BoxDirs } from "./testing/stream-box.js";
import { connectSumUp, standInForSumUp } from "./testing/sumup-stand-in.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { useTestProducer } from "./testing/test-producer.js";
import { writeTradingEnv } from "./trading-config.js";

// The emergency switch asks the main box by its `.local` name, which only a venue's network answers.
vi.mock("./box-lookup.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./box-lookup.js")>()),
  lookupBoxName: async () => ({ addresses: ["127.0.0.1"], remembered: false }),
}));

vi.mock("undici", async (original) =>
  (await import("./testing/aeat-stand-in.js")).undiciWithoutNetwork(original),
);

// A source checkout carries no release date, without which no installation name is chosen.
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));

const REQUIRED = process.env.CI === "true" || process.env.WAITRON_REQUIRE_TEST_TOOLS === "1";
const INSTALL = "node scripts/setup-s3-test-server.mjs";
const versitygw = await resolveVersitygw(process.env);
if (!versitygw.ok && !REQUIRED)
  console.warn(`practice spare test SKIPPED: ${versitygw.reason}. Install with: ${INSTALL}`);

const MARK = "DOCUMENTO DE PRUEBA";
const VENUE: VenueRequest = {
  ...VENUE_M,
  country: "ES",
  taxId: "89890001K",
  legalName: "Practice SL",
  fiscalTerritory: "ES-common",
  invoiceLocales: ["es-ES"],
  addressLine1: "Calle Mayor 1",
  postalCode: "28013",
  city: "Madrid",
  province: "Madrid",
  timeZone: "Europe/Madrid",
  seriesCode: "FA",
  correctiveSeriesCode: "RF",
};
const ON_READER = { method: "card", entry: "reader" };
const UNTIMED_MS = 60_000;
// M starts twice; S starts for setup, after joining, twice around its copy and once promoted; M's
// record of its spare and two runs of S's sending job are waited for too.
const TIMEOUT_MS = 9 * BOOT_MS + 2 * SENDING_RUN_MS + UNTIMED_MS;

const waited = <T>(what: string, ms: number, probe: () => Promise<T | undefined>) =>
  waitUntil(what, ms, probe, undefined, WAIT_POLL_MS);

useTestProducer();

describe.each(["prepare", "demo"] as const)("a %s venue's spare takes over", (mode) => {
  const pairs = new JoinPairs();
  beforeAll(() => pairs.open("waitron-spare-practice-"));
  afterAll(() => pairs.close("spare practice mark teardown failed"));
  let drain: MockInstance<typeof FISCAL_SLOT.drain>;
  beforeEach(() => {
    standInForAeat();
    drain = vi.spyOn(FISCAL_SLOT, "drain");
  });
  afterEach(() => {
    aeatNetwork.aeat = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** Asks `box`, as its administrator. */
  async function manage(
    box: TestBox,
    path: string,
    sent?: { method: string; body: object },
  ): Promise<Record<string, unknown>> {
    const url = `https://127.0.0.1:${box.port}`;
    const via = await pairs.viaNow(box.dirs);
    const answer = await fetch(`${url}${path}`, {
      ...via,
      headers: await managementHeaders(url, box.origin, via),
      ...(sent === undefined ? {} : { method: sent.method, body: JSON.stringify(sent.body) }),
    });
    const text = await answer.text();
    expect(answer.status, text).toBe(200);
    return JSON.parse(text) as Record<string, unknown>;
  }

  /** Checks a first certificate on `box` and saves it, as the dashboard's window does. */
  async function installCertificate(box: TestBox): Promise<void> {
    const certificate = firstCertificate(VENUE.taxId);
    const { pfxBase64, passphrase } = certificate;
    const taxpayer = { legalName: VENUE.legalName, taxId: VENUE.taxId };
    const check = { method: "POST", body: { ...taxpayer, pfxBase64, passphrase } };
    expect(await manage(box, `${CERTIFICATE_CARD}/check`, check)).toMatchObject({
      reason: "valid",
    });
    const body = { ...taxpayer, expected: taxpayer, certificate };
    await manage(box, "/management-api/venue-details/tax-details", { method: "PUT", body });
  }

  /** Rings up one sale on `box` and answers the receipt its till shows, as JSON, and the printed one. */
  async function receiptOfASaleOn(
    box: TestBox,
    till: Awaited<ReturnType<typeof seedCounterTill>>,
    how: object = { method: "cash", tendered: "5.00" },
  ): Promise<{ shown: string; printed: string }> {
    const url = `https://127.0.0.1:${box.port}`;
    const via = await pairs.viaNow(box.dirs);
    const headers = {
      "content-type": "application/json",
      cookie: till.cookie,
      [PERSON_HEADER]: till.personId,
    };
    const orderId = randomUUID();
    const sold = await fetch(`${url}/api/working-orders/${orderId}/payments`, {
      ...via,
      method: "POST",
      headers,
      body: JSON.stringify({
        dining: "eat_in",
        submissionId: orderId,
        kind: "share",
        shareOf: 1,
        ...how,
        basket: { zoneId: till.zoneId, lines: [{ menuItemId: till.menuItemId, quantity: "1" }] },
      }),
    });
    expect(sold.status, await sold.text()).toBe(200);
    const read = await fetch(`${url}/api/sales/${orderId}?receiptPreview=1`, { ...via, headers });
    const answer = (await read.json()) as { receiptPreview: unknown[] };
    expect(read.status, JSON.stringify(answer)).toBe(200);
    const print = await fetch(`${url}/api/sales/${orderId}/receipt`, {
      ...via,
      method: "POST",
      headers,
      body: "{}",
    });
    expect(print.status, await print.text()).toBe(200);
    const jobs = await readOutside(box.dirs.venue, ({ venue }) =>
      venue
        .select({ payload: printJobs.payload })
        .from(printJobs)
        .innerJoin(sales, eq(sales.id, printJobs.saleId))
        .where(eq(sales.workingOrderId, orderId)),
    );
    expect(jobs).toHaveLength(1);
    return {
      shown: JSON.stringify(answer.receiptPreview),
      printed: decodeTicket(jobs[0]!.payload),
    };
  }

  /** Connects a SumUp account to the main box and gives its till one of that account's readers. */
  async function giveTillARealReader(dirs: BoxDirs) {
    const ring = loadKeyRing(await loadBoxEnv({}, dirs.state));
    await readOutside(dirs.venue, async ({ venue }) => {
      await withTransaction(venue, async (tx) => {
        const [device] = await tx.select().from(devices);
        const [profile] = await tx
          .select()
          .from(deviceProfiles)
          .where(eq(deviceProfiles.id, device!.deviceProfileId));
        const [reader] = await tx
          .insert(cardReaders)
          .values({
            provider: "sumup",
            providerRef: "not-a-reader",
            name: "Bar reader",
            heldByDeviceId: device!.id,
          })
          .returning({ id: cardReaders.id });
        await tx
          .update(deviceProfiles)
          .set({
            cardReaders: { ids: [reader!.id], defaultId: reader!.id },
            capabilities: [
              ...(profile!.capabilities as string[]),
              "integrated-card-payment",
              "print-receipt",
            ],
          })
          .where(eq(deviceProfiles.id, profile!.id));
      });
      await connectSumUp(venue, ring);
    });
  }

  /** The emergency switch the spare's own page makes, from its preview to its activation: refused
   * while `main` answers, then made with it stopped. */
  async function switchFrom(main: TestBox, spare: TestBox, sourceId: string, targetNodeId: string) {
    const via = await pairs.viaNow(spare.dirs);
    const post = async (path: string, body: object, expected = 200) => {
      const answer = await fetch(`https://127.0.0.1:${spare.port}/api/node/handover/${path}`, {
        ...via,
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, signIn: ADMIN }),
      });
      const text = await answer.text();
      expect(answer.status, text).toBe(expected);
      return JSON.parse(text) as Record<string, unknown>;
    };
    // Also how the spare learns the address the main box answers at, which it must later find silent.
    expect(await post("emergency/preview", {}, 409)).toMatchObject({
      error: { code: "handover.source_still_answering" },
    });
    await main.stopForRestart();
    const operationId = randomUUID();
    const { copy } = await post("emergency/preview", {});
    await post("emergency/declare", {
      operationId,
      expectedCopy: copy,
      statements: { sourceSwitchedOff: true, noParallelRecovery: true, missingTailAccepted: true },
      reason: "The main box is switched off",
      locale: "en",
    });
    const binding = {
      module: "fiscal-verifactu",
      action: "promote",
      eventId: operationId,
      sourceId,
      targetNodeId,
    };
    const prepare = (proposal: unknown) =>
      post(`${operationId}/preparation`, { moduleOperation: { binding, input: null }, proposal });
    const challenge = await prepare({ action: "clock-challenge" });
    const compared = await prepare({
      action: "compare-clocks",
      browser: { challengeId: challenge.id, instantMs: Date.now() },
    });
    const selected = await prepare({ action: "select", comparisonId: compared.id });
    expect(selected, JSON.stringify(selected)).toMatchObject({ status: "selected" });
    await post(`${operationId}/activate`, { moduleOperation: { binding, input: selected.input } });
  }

  it(
    "it marks receipts as practice and charges the pretend reader, as the main box does, and never sends its sales to AEAT",
    async (ctx) => {
      if (!versitygw.ok) {
        if (REQUIRED) throw new Error(`${versitygw.reason}. CI installs it with: ${INSTALL}`);
        return ctx.skip(`${versitygw.reason} — install with: ${INSTALL}`);
      }
      const mounts = vi.spyOn(FISCAL_ROUTES, "mount");
      const pair = await pairs.start(
        mode,
        "preproduction",
        undefined,
        {
          // Test submissions on, so the policy would let a spare that knew no mode send.
          set: {
            WAITRON_VERSITYGW_BIN: versitygw.bin,
            WAITRON_FISCAL_TEST_SUBMISSIONS: "enabled",
          },
          seams: { boxHost: synchronisedBoxHost() },
        },
        VENUE,
      );
      const { boxM, boxS, dirsM, dirsS } = pair;
      await boxM.stopForRestart();
      const till = await seedCounterTill(dirsM.venue, pair.m);
      await giveTillARealReader(dirsM);
      const sumup = standInForSumUp();
      // As a practice setup writes them: the mode in the database, and in the main box's file.
      await readOutside(dirsM.venue, ({ venue }) => stampDeployment(venue, "preproduction", mode));
      await writeTradingEnv(dirsM.state, {
        nodeId: pair.m.nodeId,
        environment: "preproduction",
        onboardingIntent: mode,
      });
      await boundedStart(boxM.start(), "M's start in practice");
      async function checkReport(box: TestBox, accepted: number) {
        const url = `https://127.0.0.1:${box.port}`;
        const via = await pairs.viaNow(box.dirs);
        const headers = await managementHeaders(url, box.origin, via);
        const response = await fetch(url + "/management-api/fiscal-filing", { ...via, headers });
        expect(await response.json()).toMatchObject({
          practice: true,
          filing: false,
          progress: { counts: { pendiente: 0, aceptado: accepted } },
        });
        expect(
          await readOutside(box.dirs.venue, async ({ venue }) => savedSubmissionCounts(venue)),
        ).toEqual([{ state: "pendiente", n: accepted }]);
        return headers;
      }
      const onMain = await receiptOfASaleOn(boxM, till);
      expect(onMain.shown).toContain("Coffee");
      expect(onMain.shown).toContain(MARK);
      expect(onMain.printed).toContain("Coffee");
      expect(onMain.printed).toContain(MARK);
      const onMainCard = await receiptOfASaleOn(boxM, till, ON_READER);
      expect(onMainCard.shown).toContain(MARK);
      expect(onMainCard.printed).toContain(MARK);

      let checkedAt: unknown;
      if (mode === "prepare") {
        await installCertificate(boxM);
        // The check's sample invoice is sent by the module's own `drain`: the only call so far.
        expect(drain.mock.calls).toEqual([
          [expect.objectContaining({ setupSample: expect.anything() }), expect.any(Date)],
        ]);
        drain.mockClear();
        const { installed } = await manage(boxM, CERTIFICATE_CARD);
        expect(installed).toMatchObject({ source: "dashboard", checkedAt: expect.any(String) });
        checkedAt = (installed as Record<string, unknown>).checkedAt;
      }

      const headers = await checkReport(boxM, 2);
      const joined = await pair.adopt();
      expect(joined.status, JSON.stringify(joined.body)).toBe(200);
      const spareId = parseEnvFile(
        await readFile(join(dirsS.state, "trading.env"), "utf8"),
      ).WAITRON_NODE_ID!;

      await waited("M to record its spare", BOOT_MS, () =>
        readOutside(dirsM.venue, async ({ venue }) =>
          (await venue.select({ id: nodes.id }).from(nodes).where(eq(nodes.id, spareId))).length > 0
            ? true
            : undefined,
        ),
      );

      await boxS.stopForRestart();
      // Staged as a downloaded first copy is, so S's own start places it.
      const staged = join(dirsS.state, PAIR_COPY_DIR);
      await rm(staged, { recursive: true, force: true });
      await mkdir(staged, { recursive: true });
      await readOutside(dirsM.venue, async ({ venue }) =>
        venue.run(sql`vacuum into ${join(staged, VENUE_FILE)}`),
      );
      await writeFile(join(staged, PAIR_COPY_READY_FILE), "{}");

      // Finishing the join asks for a restart while this start runs; `restart` queues that one.
      await boundedStart(boxS.restart(), "S's start on its copy");
      const mirror = await waited("S to finish joining and restart", BOOT_MS, async () =>
        boxS.server?.promoteMirrorToPrimary === undefined ? undefined : boxS.server,
      );
      expect(existsSync(join(dirsS.state, PENDING_ADOPTION_FILE))).toBe(false);

      const spareContext = mounts.mock.calls.find(
        ([, ctx]) => ctx.recordGeneration?.nodeId === spareId,
      )?.[1];
      // Exercise the mounted report without the public mirror gate.
      const app = new Hono();
      FISCAL_ROUTES.mount(app, spareContext!, () => {});
      const mirrorReport = await app.request("/management-api/fiscal-filing", { headers });
      expect(await mirrorReport.json()).toMatchObject({ practice: true, filing: false });
      await switchFrom(boxM, boxS, pair.m.nodeId, spareId);
      await waited("S to start as the main box", BOOT_MS, async () =>
        boxS.server === undefined || boxS.server === mirror ? undefined : true,
      );
      expect(
        await readOutside(dirsS.venue, ({ node }) => readNodeMode(node, spareId)),
      ).toMatchObject({ mode: "primary", singletonRole: "primary" });

      const onSpare = await receiptOfASaleOn(boxS, till);
      expect(onSpare.shown).toContain("Coffee");
      expect(onSpare.shown).toContain(MARK);
      expect(onSpare.printed).toContain("Coffee");
      expect(onSpare.printed).toContain(MARK);
      // Read between the two sales, so the next run began with the first one recorded.
      const before = await sendingRun(boxS.server!);
      const onSpareCard = await receiptOfASaleOn(boxS, till, ON_READER);
      expect(onSpareCard.shown).toContain(MARK);
      expect(onSpareCard.printed).toContain(MARK);
      await checkReport(boxS, 4);
      expect(drain).not.toHaveBeenCalled();
      expect(sumup.checkouts()).toEqual([]);

      await sendingRun(boxS.server!, before);
      expect(drain).not.toHaveBeenCalled();
      const card = await manage(boxS, CERTIFICATE_CARD);
      if (mode === "prepare") {
        expect(card).toMatchObject({ filing: true, practice: true, installed: { checkedAt } });
        expectOnlyTheSampleInvoice();
      } else {
        expect(card).toMatchObject({ filing: false });
        expect(aeatNetwork.asked).toEqual([]);
      }
    },
    TIMEOUT_MS,
  );
});
