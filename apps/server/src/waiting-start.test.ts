import { chromium } from "playwright";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import {
  seedNodeAndSeries,
  seedSale,
  seedVenueWithSeries,
} from "@waitron/reporting/test/fixtures.js";
import { VERIFACTU_HANDOVER } from "@waitron/fiscal-verifactu";
import type { WaitronModule } from "@waitron/module";
import { strFromU8, unzipSync } from "fflate";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { randomUUID } from "node:crypto";
import { Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { TLSSocket } from "node:tls";
import { eq, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { generateSync } from "otplib";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  BUSINESS_DAY_SETTINGS,
  readSettings,
  saveSettings,
  nodes,
  withNodeTransaction,
  withTransaction,
  writeNodeMembership,
  type NodeDatabase,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  beginOwnTotpEnrollment,
  finishOwnTotpEnrollment,
  loginManager,
  persons,
  startManagementSession,
  webauthnCredentials,
} from "@waitron/identity";
import { signingPasskey } from "@waitron/identity/test/passkey-signer.js";
import type { MembershipNode, SignedMembershipDocument } from "@waitron/membership";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  appendHandoverEventTx,
  beginHandoverOperationTx,
  nodeHandoverEvents,
  readHandoverRestriction,
  recordHandoverRestrictionTx,
} from "@waitron/node-db";
import { TOTP_KEY_RING, enrolAuthenticator } from "./testing/authenticator.js";
import { fixturePasswordHash } from "./testing/known-secret-hashes.js";
import { personHolding } from "./testing/session-holding.js";
import { setupVenue } from "./testing/venue-fixtures.js";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { textPart } from "./testing/mail-text.js";
import { saveSmtpForTest } from "./testing/saved-smtp.js";
import { smtpRig } from "./testing/smtp-settings-fixture.js";
import { emailWhileWaitingForSpare } from "./spare-wait-email.js";
import { corsForVenue } from "./cors.js";
import { createHealthState } from "./health.js";
import { DECLARATION_PAGE_WORDS } from "./i18n/declaration-page.js";
import { WAITING_PAGE_WORDS } from "./i18n/waiting-page.js";
import { escapeHtml } from "./html-page.js";
import { OLD_BOX_DATA_WORDS } from "./i18n/old-box-data.js";
import { RESTRICTED_DOWNLOAD_WORDS, RESTRICTED_MAIN_BOX_WORDS } from "./i18n/restricted-page.js";
import { insertFiscalRecord, seedFiscalParents } from "./testing/fiscal-fixtures.js";
import { row } from "./testing/xlsx-rows.js";
import { requireManagementChangeFromOwnPage } from "./own-page.js";
import type { StartPeerCheckOutcome } from "./start-peer-check.js";
import { readBoxAddresses } from "./restricted-page.js";
import { BOX_FORM_STYLE, formLine } from "./guide-pages.js";
import { startWaiting, type WaitingStartDeps } from "./waiting-start.js";

const regionalLocales = ["ca-ES", "ca-ES-valencia"] as const;

vi.mock("./login-locale.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./login-locale.js")>();
  return {
    ...actual,
    resolveLoginLocale: (...args: Parameters<typeof actual.resolveLoginLocale>) => {
      const [tag] = args;
      if (tag === "eu-ES" || tag === "fr-FR") return tag;
      return regionalLocales.find((locale) => locale === tag) ?? actual.resolveLoginLocale(...args);
    },
  };
});

const NODE_ID = "00000000-0000-4000-8000-0000000000aa";
const SPARE_ID = "00000000-0000-4000-8000-0000000000cc";

const CHART = {
  body: {
    term: 3,
    nodes: [
      { nodeId: NODE_ID, contactUrl: "https://box.example", standing: "serving-primary" },
      { nodeId: SPARE_ID, contactUrl: "https://spare.example", standing: "serving-secondary" },
    ],
  },
  signerNodeId: NODE_ID,
  signature: "",
  endorsements: [],
} as unknown as SignedMembershipDocument;

const TERRACE_ID = "00000000-0000-4000-8000-0000000000dd";
const NAMES: Record<string, string> = { [SPARE_ID]: "Spare", [TERRACE_ID]: "Terrace" };

const WAIT: StartPeerCheckOutcome = {
  result: "wait",
  successorNodeId: null,
  waitingOn: [SPARE_ID],
};
const PROCEED: StartPeerCheckOutcome = { result: "proceed", successorNodeId: null };

const migrations = migrationOptionsFor(manifestSets(), null);

const fiscal: WaitronModule = {
  name: "fiscal",
  version: "1.0.0",
  tier: "mandatory",
  handover: VERIFACTU_HANDOVER,
};

function harness(recheck: WaitingStartDeps["recheck"], extra: Partial<WaitingStartDeps> = {}) {
  let app: Hono | undefined;
  const closeListeners = vi.fn(() => Promise.resolve());
  const closeStore = vi.fn(() => Promise.resolve());
  const restart = vi.fn();
  const health = createHealthState(new Date());
  const waiting = startWaiting({
    health,
    now: () => new Date(),
    nodeId: NODE_ID,
    environment: "preproduction",
    spareIds: [SPARE_ID],
    readMembership: () => Promise.resolve(CHART),
    cors: corsForVenue((origin) => Promise.resolve(origin === "https://m2.test")),
    waitingOn: [SPARE_ID],
    addressesOf: (ids) => Promise.resolve(ids.map((id) => NAMES[id] ?? null)),
    routes: [],
    node: undefined as never,
    recheck,
    intervalMs: 5,
    listen: (bound) => {
      app = bound;
      return { close: closeListeners };
    },
    closeStore,
    restart,
    log: () => {},
    pageCheck: requireManagementChangeFromOwnPage(
      async () => false,
      () => {},
    ),
    ...extra,
  });
  return { waiting, app: () => app!, health, closeListeners, closeStore, restart };
}

/**
 * The suite's real node.db, except that each query begun with `select` waits until the test lets
 * it through, in the order they began. A superseded stepdown's first query is its read of the
 * stored restriction.
 */
function holdingReads(node: NodeDatabase) {
  const gates: (() => void)[] = [];
  let released = 0;
  const held = (value: object, gate: Promise<void>): object =>
    new Proxy(value, {
      get(target, key) {
        const member: unknown = Reflect.get(target, key, target);
        if (typeof member !== "function") return member;
        const call = member as (...args: unknown[]) => unknown;
        if (key === "then")
          return (...args: unknown[]) => gate.then(() => call.apply(target, args));
        return (...args: unknown[]) => {
          const out = call.apply(target, args);
          return typeof out === "object" && out !== null ? held(out, gate) : out;
        };
      },
    });
  const handle = new Proxy(node, {
    get(target, key) {
      const member: unknown = Reflect.get(target, key, target);
      if (typeof member !== "function") return member;
      const call = member as (...args: unknown[]) => unknown;
      if (key !== "select") return call.bind(target);
      return (...args: unknown[]) =>
        held(call.apply(target, args) as object, new Promise<void>((open) => gates.push(open)));
    },
  });
  return {
    node: handle,
    arrived: () => gates.length,
    releaseNext: () => gates[released++]!(),
  };
}

/** `POST /step` asks for a superseded stepdown naming SPARE_ID, answering a refusal's code. */
const stepRoute: WaitingStartDeps["routes"][number] = (app, hooks) =>
  app.post("/step", async (c) => {
    try {
      return c.json(
        await hooks.stepDown({
          kind: "superseded",
          successorNodeId: SPARE_ID,
          membershipTerm: 4,
          self: c,
        }),
      );
    } catch (error) {
      return c.json({ refused: (error as { code?: string }).code }, 409);
    }
  });

describe("the waiting start", () => {
  it.each(["deadline", "shutdown"] as const)("cancels a bucket recheck at %s", async (reason) => {
    const deadline = new AbortController();
    let entered: (signal: AbortSignal) => void = () => {};
    const asking = new Promise<AbortSignal>((resolve) => (entered = resolve));
    let finishRead: () => void = () => {};
    const h = harness(
      async (signal) => {
        entered(signal);
        await new Promise<void>((resolve) => (finishRead = resolve));
        return WAIT;
      },
      { bucketDeadline: deadline.signal },
    );
    try {
      const signal = await asking;
      const ended = vi.fn();
      void h.waiting.ended.then(ended);
      if (reason === "deadline") deadline.abort();
      else void h.waiting.server.close();
      expect(signal.aborted).toBe(true);
      await vi.waitFor(() => expect(h.closeListeners).toHaveBeenCalledOnce());
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(ended).not.toHaveBeenCalled();
      finishRead();
      await expect(h.waiting.ended).resolves.toEqual({
        kind: reason === "deadline" ? "timed-out" : "stopped",
      });
    } finally {
      finishRead();
      await h.waiting.server.close();
    }
  });

  it("waits, answering `acceptingSales: false` with its term", async () => {
    const recheck = vi.fn(() => Promise.resolve(WAIT));
    const h = harness(recheck);
    const node = await h.app().request("/api/node");
    expect(await node.json()).toEqual({
      nodeId: NODE_ID,
      term: 3,
      standing: "serving-primary",
      acceptingSales: false,
      waitingFor: "spare",
      environment: "preproduction",
    });
    const health = await h.app().request("/health");
    expect({ status: health.status, body: await health.json() }).toEqual({
      status: 200,
      body: { ok: true, tradingAvailable: false },
    });
    const page = await h.app().request("/", { headers: { "accept-language": "en-GB" } });
    const html = await page.text();
    expect(html).toContain("<h1>This box cannot reach the other box</h1>");
    expect(html).toContain(
      'This box is not taking sales. If the other box <span class="box-name">(<strong>Spare</strong>)</span> is off, this box can take over.',
    );
    await h.waiting.server.close();
    expect(await h.waiting.ended).toEqual({ kind: "stopped" });
    expect(h.closeStore).toHaveBeenCalledTimes(1);
    const asked = recheck.mock.calls.length;
    await new Promise((done) => setTimeout(done, 50));
    expect(recheck).toHaveBeenCalledTimes(asked);
  });

  it("serves the declaration while it waits", async () => {
    const h = harness(() => Promise.resolve(WAIT));
    const page = await h.app().request("/legal/declaration");
    expect(page.status).toBe(404);
    expect(await page.text()).toContain(DECLARATION_PAGE_WORDS.en.noneTitle);
    await h.waiting.server.close();
  });

  const rows = CHART.body.nodes.map((row) => ({ ...row, standing: "sell-only" as const }));
  const newer = { ...CHART, body: { ...CHART.body, nodes: rows } };
  it.each<[string, Partial<WaitingStartDeps>]>([
    ["no box keeps it waiting", { waitingOn: [] }],
    ["its own list says it was replaced", { readMembership: () => Promise.resolve(newer) }],
  ])("does not say that it waits for its spare when %s", async (_, deps) => {
    const h = harness(undefined, deps);
    const node = await h.app().request("/api/node");
    expect(await node.json()).not.toHaveProperty("waitingFor");
    await h.waiting.server.close();
  });

  it("answers a till on another of the venue's origins, and no stranger", async () => {
    const h = harness(() => Promise.resolve(WAIT), {
      routes: [(a) => a.post("/api/node/membership", (c) => c.json({ accepted: false }))],
    });
    const probe = await h.app().request("/api/node", { headers: { origin: "https://m2.test" } });
    expect(probe.headers.get("access-control-allow-origin")).toBe("https://m2.test");
    const preflight = await h.app().request("/api/node/membership", {
      method: "OPTIONS",
      headers: {
        origin: "https://m2.test",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type",
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("https://m2.test");
    const post = await h.app().request("/api/node/membership", {
      method: "POST",
      headers: { origin: "https://m2.test", "content-type": "application/json" },
      body: "{}",
    });
    expect(post.status).toBe(200);
    expect(post.headers.get("access-control-allow-origin")).toBe("https://m2.test");
    const stranger = await h
      .app()
      .request("/api/node", { headers: { origin: "https://evil.test" } });
    expect(stranger.headers.get("access-control-allow-origin")).toBeNull();
    await h.waiting.server.close();
  });

  it("a close during a re-ask closes the store only once the re-ask has settled", async () => {
    const log = vi.fn();
    let answer: (outcome: StartPeerCheckOutcome) => void = () => {};
    const recheck = vi.fn(() => new Promise<StartPeerCheckOutcome>((done) => (answer = done)));
    const h = harness(recheck, { log });
    await vi.waitFor(() => expect(recheck).toHaveBeenCalledTimes(1));
    const closed = h.waiting.server.close();
    await new Promise((done) => setTimeout(done, 20));
    expect(h.closeStore).not.toHaveBeenCalled();
    answer(WAIT);
    await closed;
    expect(h.closeStore).toHaveBeenCalledTimes(1);
    expect(recheck).toHaveBeenCalledTimes(1);
  });

  it("a re-ask that waits on other boxes names them on the page", async () => {
    const h = harness(() => Promise.resolve({ ...WAIT, waitingOn: [TERRACE_ID] }));
    await vi.waitFor(async () => {
      const page = await h.app().request("/", { headers: { "accept-language": "en-GB" } });
      expect(await page.text()).toContain("<strong>Terrace</strong>");
    });
    await h.waiting.server.close();
  });

  it("restarts when a peer answers: the start goes on, with its listeners and timer gone", async () => {
    const recheck = vi
      .fn<() => Promise<StartPeerCheckOutcome>>()
      .mockResolvedValueOnce(WAIT)
      .mockResolvedValue(PROCEED);
    const h = harness(recheck);
    expect(await h.waiting.ended).toEqual({ kind: "checked", outcome: PROCEED });
    expect(h.closeListeners).toHaveBeenCalledTimes(1);
    expect(h.closeStore).not.toHaveBeenCalled();
    expect(h.health.takesNoSales).toBe(false);
    await new Promise((done) => setTimeout(done, 50));
    expect(recheck).toHaveBeenCalledTimes(2);
  });

  it("a listener that fails to close fails the start instead of continuing it", async () => {
    const log = vi.fn();
    const failure = new Error("listener remains bound");
    const h = harness(() => Promise.resolve(PROCEED), {
      log,
      listen: () => ({ close: () => Promise.reject(failure) }),
    });
    await expect(h.waiting.ended).rejects.toBe(failure);
    expect(h.health.takesNoSales).toBe(true);
    expect(log).toHaveBeenCalledWith("error", "waiting_start.close_failed", {
      errorCode: "unknown",
    });
    await h.waiting.server.close();
    expect(h.closeStore).not.toHaveBeenCalled();
  });

  it("a listener that fails to close after a carry-on fails the start too", async () => {
    const failure = new Error("listener remains bound");
    const h = harness(() => Promise.resolve(WAIT), {
      intervalMs: 60_000,
      listen: () => ({ close: () => Promise.reject(failure) }),
    });
    const turn = await h.waiting.beginCarryOn();
    if (turn.kind !== "go") throw new Error(`expected the turn, got ${turn.kind}`);
    expect(await turn.claim()).toBe(true);
    turn.finish();
    await expect(h.waiting.ended).rejects.toBe(failure);
    expect(h.health.takesNoSales).toBe(true);
  });

  it("a listener that fails to close at a shutdown still closes the store", async () => {
    const log = vi.fn();
    const h = harness(() => Promise.resolve(WAIT), {
      log,
      intervalMs: 60_000,
      listen: () => ({ close: () => Promise.reject(new Error("listener remains bound")) }),
    });
    await h.waiting.server.close();
    expect(await h.waiting.ended).toEqual({ kind: "stopped" });
    expect(h.closeStore).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith("warn", "waiting_start.close_failed", {
      errorCode: "unknown",
    });
  });

  it("a re-ask that answers superseded ends the wait with that answer", async () => {
    const superseded: StartPeerCheckOutcome = { result: "superseded", successorNodeId: SPARE_ID };
    const h = harness(() => Promise.resolve(superseded));
    expect(await h.waiting.ended).toEqual({ kind: "checked", outcome: superseded });
  });

  it("a re-ask that fails is logged and asked again", async () => {
    const log = vi.fn();
    const recheck = vi
      .fn<() => Promise<StartPeerCheckOutcome>>()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue(PROCEED);
    const h = harness(recheck, { log });
    expect(await h.waiting.ended).toEqual({ kind: "checked", outcome: PROCEED });
    expect(log).toHaveBeenCalledWith("warn", "waiting_start.recheck_failed", expect.any(Object));
  });

  it("carrying on ends the wait the way a peer's answer does", async () => {
    const h = harness(() => Promise.resolve(WAIT), { intervalMs: 60_000 });
    const turn = await h.waiting.beginCarryOn();
    if (turn.kind !== "go") throw new Error(`expected the turn, got ${turn.kind}`);
    expect(await turn.claim()).toBe(true);
    expect(turn.finish()).toBe(true);
    expect(await h.waiting.ended).toEqual({ kind: "carried-on" });
    expect(h.closeListeners).toHaveBeenCalledTimes(1);
    expect(h.health.takesNoSales).toBe(false);
  });

  describe("a stepdown asked of the waiting start", () => {
    const suite = useVenueDb({ migrations });

    it("records the restriction, closes, and restarts; a later answer does not continue the start", async () => {
      let answer: (outcome: StartPeerCheckOutcome) => void = () => {};
      const pending = new Promise<StartPeerCheckOutcome>((done) => (answer = done));
      const h = harness(() => pending, {
        node: suite.node,
        intervalMs: 1,
        routes: [
          (app, hooks) =>
            app.post("/step", async (c) =>
              c.json(
                await hooks.stepDown({
                  kind: "superseded",
                  successorNodeId: SPARE_ID,
                  membershipTerm: 4,
                  self: c,
                }),
              ),
            ),
        ],
      });
      // The first re-ask is in flight when the stepdown arrives.
      await new Promise((done) => setTimeout(done, 10));
      const stepped = await h.app().request("/step", { method: "POST" });
      expect(await stepped.json()).toEqual({ restarting: true, replayed: false });
      expect(await readHandoverRestriction(suite.node, NODE_ID)).toMatchObject({
        kind: "superseded",
        successorNodeId: SPARE_ID,
        membershipTerm: 4,
      });
      answer(PROCEED);
      expect(await h.waiting.ended).toEqual({ kind: "stopped" });
      await vi.waitFor(() => expect(h.restart).toHaveBeenCalledTimes(1));
      expect(h.closeStore).toHaveBeenCalledTimes(1);
      expect(h.closeListeners).toHaveBeenCalledTimes(1);
    });

    it("once stepping down, answers another venue origin's API preflight and gives its refusal that origin", async () => {
      const h = harness(async () => WAIT, {
        node: suite.node,
        routes: [stepRoute],
      });
      const stepped = await h.app().request("/step", { method: "POST" });
      expect(await stepped.json()).toEqual({ restarting: true, replayed: false });
      const preflight = await h.app().request("/api/working-orders/bill-1/payments", {
        method: "OPTIONS",
        headers: {
          origin: "https://m2.test",
          "access-control-request-method": "POST",
          "access-control-request-headers": "content-type",
        },
      });
      const refused = await h.app().request("/api/working-orders/bill-1/payments", {
        method: "POST",
        headers: { origin: "https://m2.test", "content-type": "application/json" },
        body: "{}",
      });
      expect({
        preflight: [preflight.status, preflight.headers.get("access-control-allow-origin")],
        refused: [
          refused.status,
          await refused.json(),
          refused.headers.get("access-control-allow-origin"),
        ],
      }).toEqual({
        preflight: [204, "https://m2.test"],
        refused: [
          503,
          { error: { code: "handover.stepping_down", params: {} } },
          "https://m2.test",
        ],
      });
      await vi.waitFor(() => expect(h.restart).toHaveBeenCalledTimes(1));
    });

    it("a stepdown refused before it stops anything leaves the box waiting and asking again", async () => {
      await withNodeTransaction(suite.node, (tx) =>
        recordHandoverRestrictionTx(tx, {
          nodeId: NODE_ID,
          operationId: null,
          kind: "superseded",
          successorNodeId: SPARE_ID,
          membershipTerm: 4,
        }),
      );
      let answer: (outcome: StartPeerCheckOutcome) => void = () => {};
      let next: StartPeerCheckOutcome | null = null;
      const recheck = vi.fn(() =>
        next === null
          ? new Promise<StartPeerCheckOutcome>((done) => (answer = done))
          : Promise.resolve(next),
      );
      const h = harness(recheck, {
        node: suite.node,
        intervalMs: 1,
        routes: [
          (app, hooks) =>
            app.post("/step", async (c) => {
              // The re-ask in flight answers in the same turn as the stepdown begins, so it sees
              // the stepdown under way and does not ask again.
              answer(WAIT);
              const stepping = hooks.stepDown({
                kind: "superseded",
                successorNodeId: TERRACE_ID,
                membershipTerm: 5,
                self: c,
              });
              try {
                return c.json(await stepping);
              } catch (error) {
                return c.json({ refused: (error as { code?: string }).code }, 409);
              }
            }),
        ],
      });
      await vi.waitFor(() => expect(recheck).toHaveBeenCalledTimes(1));
      const stepped = await h.app().request("/step", { method: "POST" });
      expect(await stepped.json()).toEqual({ refused: "handover.restriction_conflict" });
      next = PROCEED;
      const ended = await Promise.race([
        h.waiting.ended,
        new Promise((done) => setTimeout(() => done("still waiting"), 500)),
      ]);
      expect(ended).toEqual({ kind: "checked", outcome: PROCEED });
      expect(recheck).toHaveBeenCalledTimes(2);
      expect(h.restart).not.toHaveBeenCalled();
      expect(h.closeStore).not.toHaveBeenCalled();
    });

    it("a stepdown in flight as a peer's answer ends the wait stops the start rather than continuing it", async () => {
      const order: string[] = [];
      let answer: (outcome: StartPeerCheckOutcome) => void = () => {};
      const pending = new Promise<StartPeerCheckOutcome>((done) => (answer = done));
      let release: () => void = () => {};
      const held = new Promise<void>((done) => (release = done));
      let stepAnswered: () => void = () => {};
      const stepDone = new Promise<void>((done) => (stepAnswered = done));
      // Slow enough that a restart not waiting for it would come first.
      const closeStore = vi.fn(async () => {
        await new Promise((done) => setTimeout(done, 30));
        order.push("closeStore");
      });
      const restart = vi.fn(() => {
        order.push("restart");
      });
      let app: Hono | undefined;
      const h = harness(() => pending, {
        node: suite.node,
        intervalMs: 1,
        closeStore,
        restart,
        // As a real listener does, closing waits for the requests in flight.
        listen: (bound) => {
          app = bound;
          return { close: () => stepDone };
        },
        routes: [
          (app, hooks) =>
            app.post("/step", async (c) => {
              await held;
              return c.json(
                await hooks.stepDown({
                  kind: "superseded",
                  successorNodeId: SPARE_ID,
                  membershipTerm: 4,
                  self: c,
                }),
              );
            }),
        ],
      });
      await new Promise((done) => setTimeout(done, 10));
      const stepping = Promise.resolve(app!.request("/step", { method: "POST" })).finally(() =>
        stepAnswered(),
      );
      answer(PROCEED);
      await new Promise((done) => setTimeout(done, 10));
      release();
      expect(await (await stepping).json()).toEqual({ restarting: true, replayed: false });
      expect(await h.waiting.ended).toEqual({ kind: "stopped" });
      expect(h.health.takesNoSales).toBe(true);
      await vi.waitFor(() => expect(restart).toHaveBeenCalledTimes(1));
      expect(closeStore).toHaveBeenCalledTimes(1);
      expect(order).toEqual(["closeStore", "restart"]);
    });

    it("a listener that fails to close as a peer's answer ends the wait, with a stepdown in flight, stops the start rather than failing it", async () => {
      const log = vi.fn();
      let answer: (outcome: StartPeerCheckOutcome) => void = () => {};
      const pending = new Promise<StartPeerCheckOutcome>((done) => (answer = done));
      let release: () => void = () => {};
      const held = new Promise<void>((done) => (release = done));
      let stepAnswered: () => void = () => {};
      const stepDone = new Promise<void>((done) => (stepAnswered = done));
      let app: Hono | undefined;
      const h = harness(() => pending, {
        node: suite.node,
        intervalMs: 1,
        log,
        listen: (bound) => {
          app = bound;
          return {
            close: async () => {
              await stepDone;
              throw new Error("listener remains bound");
            },
          };
        },
        routes: [
          (app, hooks) =>
            app.post("/step", async (c) => {
              await held;
              return c.json(
                await hooks.stepDown({
                  kind: "superseded",
                  successorNodeId: SPARE_ID,
                  membershipTerm: 4,
                  self: c,
                }),
              );
            }),
        ],
      });
      await new Promise((done) => setTimeout(done, 10));
      const stepping = Promise.resolve(app!.request("/step", { method: "POST" })).finally(() =>
        stepAnswered(),
      );
      answer(PROCEED);
      await new Promise((done) => setTimeout(done, 10));
      release();
      expect(await (await stepping).json()).toEqual({ restarting: true, replayed: false });
      expect(await h.waiting.ended).toEqual({ kind: "stopped" });
      expect(h.closeStore).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledWith("warn", "waiting_start.close_failed", {
        errorCode: "unknown",
      });
      expect(log).not.toHaveBeenCalledWith(
        "error",
        "waiting_start.close_failed",
        expect.anything(),
      );
      await vi.waitFor(() => expect(h.restart).toHaveBeenCalledTimes(1));
    });

    /** A restriction for another successor, so a stepdown naming SPARE_ID is refused. */
    const recordConflictingRestriction = () =>
      withNodeTransaction(suite.node, (tx) =>
        recordHandoverRestrictionTx(tx, {
          nodeId: NODE_ID,
          operationId: null,
          kind: "superseded",
          successorNodeId: TERRACE_ID,
          membershipTerm: 5,
        }),
      );

    /**
     * A peer's answer ends the wait and the listeners begin to close; a stepdown then starts, the
     * close settles, and only then is the stepdown refused, before it has closed the gate.
     */
    async function refusedAfterTheListenersClose(closeFailure: Error | null) {
      await recordConflictingRestriction();
      let answer: (outcome: StartPeerCheckOutcome) => void = () => {};
      const pending = new Promise<StartPeerCheckOutcome>((done) => (answer = done));
      const reads = holdingReads(suite.node);
      let closeNow: () => void = () => {};
      const closing = new Promise<void>((done) => (closeNow = done));
      let closeSettled = false;
      let app: Hono | undefined;
      const h = harness(() => pending, {
        node: reads.node,
        intervalMs: 1,
        listen: (bound) => {
          app = bound;
          return {
            close: async () => {
              try {
                await closing;
                if (closeFailure !== null) throw closeFailure;
              } finally {
                closeSettled = true;
              }
            },
          };
        },
        routes: [stepRoute],
      });
      // A failed start is asserted by the caller, after this rejection lands.
      h.waiting.ended.catch(() => {});
      await new Promise((done) => setTimeout(done, 10));
      answer(PROCEED);
      await new Promise((done) => setTimeout(done, 10));
      const stepping = Promise.resolve(app!.request("/step", { method: "POST" }));
      await vi.waitFor(() => expect(reads.arrived()).toBe(1));
      closeNow();
      await vi.waitFor(() => expect(closeSettled).toBe(true));
      await new Promise((done) => setTimeout(done, 10));
      reads.releaseNext();
      expect(await (await stepping).json()).toEqual({ refused: "handover.restriction_conflict" });
      return h;
    }

    it("a stepdown refused after the listeners failed to close, as a peer's answer ended the wait, fails the start", async () => {
      const failure = new Error("listener remains bound");
      const h = await refusedAfterTheListenersClose(failure);
      await expect(h.waiting.ended).rejects.toBe(failure);
      expect(h.closeStore).not.toHaveBeenCalled();
      expect(h.restart).not.toHaveBeenCalled();
    });

    it("a stepdown refused after the listeners closed, as a peer's answer ended the wait, lets the start go on", async () => {
      const h = await refusedAfterTheListenersClose(null);
      expect(await h.waiting.ended).toEqual({ kind: "checked", outcome: PROCEED });
      expect(h.closeStore).not.toHaveBeenCalled();
      expect(h.health.takesNoSales).toBe(false);
      expect(h.restart).not.toHaveBeenCalled();
    });

    it("a second stepdown that begins while the first is awaited, both refused, lets the start go on", async () => {
      await recordConflictingRestriction();
      let answer: (outcome: StartPeerCheckOutcome) => void = () => {};
      const pending = new Promise<StartPeerCheckOutcome>((done) => (answer = done));
      const reads = holdingReads(suite.node);
      let closeNow: () => void = () => {};
      const closing = new Promise<void>((done) => (closeNow = done));
      let app: Hono | undefined;
      const h = harness(() => pending, {
        node: reads.node,
        intervalMs: 1,
        listen: (bound) => {
          app = bound;
          return { close: () => closing };
        },
        routes: [stepRoute],
      });
      await new Promise((done) => setTimeout(done, 10));
      answer(PROCEED);
      await new Promise((done) => setTimeout(done, 10));
      const first = Promise.resolve(app!.request("/step", { method: "POST" }));
      await vi.waitFor(() => expect(reads.arrived()).toBe(1));
      closeNow();
      // The listeners have closed and the start is waiting on the first stepdown.
      await new Promise((done) => setTimeout(done, 10));
      const second = Promise.resolve(app!.request("/step", { method: "POST" }));
      await vi.waitFor(() => expect(reads.arrived()).toBe(2));
      reads.releaseNext();
      expect(await (await first).json()).toEqual({ refused: "handover.restriction_conflict" });
      await new Promise((done) => setTimeout(done, 10));
      reads.releaseNext();
      expect(await (await second).json()).toEqual({ refused: "handover.restriction_conflict" });
      expect(await h.waiting.ended).toEqual({ kind: "checked", outcome: PROCEED });
      expect(h.closeStore).not.toHaveBeenCalled();
      expect(h.health.takesNoSales).toBe(false);
      expect(h.restart).not.toHaveBeenCalled();
    });
  });

  describe("carrying on as the main box", () => {
    const suite = useVenueDb({ migrations });
    const sockets: TLSSocket[] = [];
    let adminId: string;
    let h: ReturnType<typeof harness>;

    beforeEach(async () => {
      await setupVenue(suite.db);
      const [admin] = await suite.db
        .select({ id: persons.id })
        .from(persons)
        .where(eq(persons.email, "owner@example.test"));
      adminId = admin!.id;
      h = harness(() => Promise.resolve(WAIT), {
        node: suite.node,
        intervalMs: 60_000,
        carryOn: {
          db: suite.db,
          credentialKeyRing: TOTP_KEY_RING,
          modules: [fiscal],
          // The page is asked at https://box.test, so the passkey answer comes from that origin.
          passkey: { rpId: "box.test", managementOrigin: "https://box.test", nodeId: NODE_ID },
        },
      });
    });
    afterEach(async () => {
      const server = h?.waiting.server;
      if (server !== undefined) await server.close();
      for (const socket of sockets.splice(0)) socket.destroy();
    });

    const tls = () => {
      const socket = new TLSSocket(new Socket());
      sockets.push(socket);
      return { incoming: { socket } };
    };
    const open = (secure = true, locale = "en-GB") =>
      h
        .app()
        .request(
          "https://box.test/",
          { headers: { "accept-language": locale } },
          secure ? tls() : {},
        );
    const page = async (secure = true, locale = "en-GB") => (await open(secure, locale)).text();
    const post = (fields: Record<string, string>, secure = true, locale = "en-GB") =>
      h.app().request(
        "https://box.test/carry-on",
        {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            "accept-language": locale,
          },
          body: new URLSearchParams(fields).toString(),
        },
        secure ? tls() : {},
      );
    const BOTH = { switchedOff: "yes", noOtherRecovery: "yes" };
    it("shows only this box’s last sale in venue time, even with a newer copied sale", async () => {
      const local = await seedVenueWithSeries(suite.db);
      const remote = { ...local, ...(await seedNodeAndSeries(suite.db)) };
      await h.waiting.server.close();
      h = harness(() => Promise.resolve(WAIT), {
        node: suite.node,
        nodeId: local.nodeId,
        intervalMs: 60_000,
        carryOn: { db: suite.db, credentialKeyRing: TOTP_KEY_RING, modules: [] },
      });
      const bill = {
        invoiceNumber: 1,
        total: "12.10",
        lines: [{ vatRate: "21.00", lineTotal: "10.00" }],
      };
      await seedSale(suite.db, remote, { ...bill, issuedAt: "2026-07-14T12:00:00.000Z" });
      expect(await page()).not.toContain("Last sale on this box");
      await seedSale(suite.db, local, { ...bill, issuedAt: "2026-07-14T11:42:00.000Z" });
      expect((await page()).split("<section>")[0]).toContain("Last sale on this box");
      expect(await page()).toMatch(/Last sale on this box: <strong>[^<]*13:42<[/]strong>/);
      await withTransaction(suite.db, async (tx) => {
        const { revision } = await readSettings(tx, BUSINESS_DAY_SETTINGS);
        await saveSettings(tx, BUSINESS_DAY_SETTINGS, {
          doc: { timeZone: "Atlantic/Canary" },
          expectedRevision: revision,
          personId: adminId,
        });
      });
      expect(await page()).toMatch(/Last sale on this box: <strong>[^<]*12:42<[/]strong>/);
    });

    /** A carry-on answer drawn as the waiting page is: the logo over `title`, any reload in the head. */
    const expectLogoPage = (html: string, title: string, reloadTo?: string) => {
      const [head = "", body = ""] = html.split("</head>");
      expect(head).toContain(`<title>${title} · Waitron</title>`);
      expect(body).toContain('<div class="logo">');
      expect(body).toContain(`<h1>${title}</h1>`);
      if (reloadTo === undefined) expect(html).not.toContain('http-equiv="refresh"');
      else expect(head).toContain(`<meta http-equiv="refresh" content="5; url=${reloadTo}">`);
    };
    const ADMIN = { email: "owner@example.test", password: "dashPass123" };
    const events = () => suite.node.select().from(nodeHandoverEvents);
    /** This box's held chart in its venue copy, where the known-handover sentence reads addresses. */
    const holdChart = (successorIsMain = false) =>
      writeNodeMembership(suite.db, {
        ...CHART,
        body: {
          ...CHART.body,
          nodes: [
            ...CHART.body.nodes.map((entry): MembershipNode =>
              successorIsMain
                ? {
                    ...entry,
                    standing: entry.nodeId === SPARE_ID ? "serving-primary" : "serving-secondary",
                  }
                : entry,
            ),
            { nodeId: TERRACE_ID, contactUrl: "https://terrace.example", standing: "sell-only" },
          ],
        },
      });
    const stillWaiting = async () =>
      expect(
        await Promise.race([
          h.waiting.ended,
          new Promise((done) => setTimeout(() => done("waiting"), 20)),
        ]),
      ).toBe("waiting");

    it("checks again after sign-in and permits takeover only once the other box falls silent", async () => {
      await h.waiting.server.close();
      let live = true;
      const reply = { urls: ["https://spare.example:9443"], main: "manual" as const };
      h = harness(async () => (live ? { ...WAIT, peerAnswered: true, reply } : WAIT), {
        node: suite.node,
        intervalMs: 60_000,
        carryOn: { db: suite.db, credentialKeyRing: TOTP_KEY_RING, modules: [] },
      });
      const refused = await post({ ...ADMIN, ...BOTH });
      expect(refused.status).toBe(409);
      const html = await refused.text();
      expect(html).not.toContain('action="/carry-on"');
      const message = "This box did not take over, because the other box is still live.";
      expect(html).toContain(message);
      const refreshed = await page();
      expect(refreshed).not.toContain(message);
      for (const shown of [html, refreshed]) {
        expect(shown).toContain("<h1>Another main box is still live</h1>");
        expect(shown).toContain('class="box-button" href="https://spare.example:9443"');
        expect(shown).toContain("/help/en/servers#remove-a-spare");
        expect(shown).toContain('action="/old-box-data"');
        expect(shown).not.toContain('action="/carry-on"');
      }
      expect(await events()).toEqual([]);
      await stillWaiting();
      live = false;
      expect((await post({ ...ADMIN, ...BOTH })).status).toBe(200);
      expect(await events()).toHaveLength(1);
    });

    it("offers only Download when the answer does not establish a main box", async () => {
      await h.waiting.server.close();
      const reply = { urls: ["https://spare.example:9443"] };
      h = harness(async () => ({ ...WAIT, peerAnswered: true, reply }), {
        node: suite.node,
        intervalMs: 60_000,
        carryOn: { db: suite.db, credentialKeyRing: TOTP_KEY_RING, modules: [] },
      });
      const refused = await post({ ...ADMIN, ...BOTH });
      expect(refused.status).toBe(409);
      for (const html of [await refused.text(), await page()]) {
        expect(html).toContain("<h1>The other box answered</h1>");
        expect(html).toContain(
          'This box is not taking sales. If the other box <span class="box-name">(<strong>spare.example:9443</strong>)</span> is off, this box can take over.',
        );
        expect(html).toContain('action="/old-box-data"');
        expect(html).not.toContain('action="/carry-on"');
        expect(html).not.toContain("Use this box instead");
      }
    });

    it("keeps the sign-in form available if the final check fails", async () => {
      await h.waiting.server.close();
      const check = vi
        .fn<() => Promise<StartPeerCheckOutcome>>()
        .mockRejectedValueOnce(new Error("cannot read membership"))
        .mockResolvedValue(WAIT);
      h = harness(check, {
        node: suite.node,
        intervalMs: 60_000,
        carryOn: { db: suite.db, credentialKeyRing: TOTP_KEY_RING, modules: [] },
      });
      const failed = await post({ ...ADMIN, ...BOTH });
      expect(failed.status).toBe(500);
      expect(await failed.text()).toContain('action="/carry-on"');
      expect(await events()).toEqual([]);
      expect((await post({ ...ADMIN, ...BOTH })).status).toBe(200);
    });

    it("a newer backup main refuses carry-on without restricting the waiting box, and releases its turn", async () => {
      await h.waiting.server.close();
      let newer = true;
      h = harness(() => Promise.resolve(WAIT), {
        node: suite.node,
        intervalMs: 60_000,
        carryOn: {
          db: suite.db,
          credentialKeyRing: TOTP_KEY_RING,
          modules: [],
          readNewerMain: async () =>
            newer
              ? { successorNodeId: SPARE_ID, membershipTerm: 4, contactUrl: "https://m2.test" }
              : null,
        },
      });
      const response = await post({ ...ADMIN, ...BOTH });
      expect(response.status).toBe(409);
      const body = await response.text();
      expect(body).toContain("https://m2.test");
      expect(body).toContain('class="box-button" href="https://m2.test"');
      expect(body).toContain("backup");
      expect(body).not.toContain("this box can take over");
      expect(await events()).toEqual([]);
      expect(await readHandoverRestriction(suite.node, NODE_ID)).toBeNull();
      await stillWaiting();
      newer = false;
      expect((await post({ ...ADMIN, ...BOTH })).status).toBe(200);
      expect(await events()).toHaveLength(1);
    });

    const REFUSED = { error: { code: "management.origin_refused", params: {} } };
    const cookie = `waitron_management_session=${randomUUID()}`;
    const postFrom = (headers: Record<string, string>, fields: Record<string, string>) =>
      h.app().request(
        "https://box.test/carry-on",
        {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            "accept-language": "en-GB",
            ...headers,
          },
          body: new URLSearchParams(fields).toString(),
        },
        tls(),
      );

    it("refuses a carry-on posted from another page while a management cookie rides along", async () => {
      const answer = await postFrom(
        { cookie, origin: "https://box.test:8443", "sec-fetch-site": "same-site" },
        { ...ADMIN, ...BOTH },
      );
      expect({ status: answer.status, body: await answer.json() }).toEqual({
        status: 403,
        body: REFUSED,
      });
      await stillWaiting();
      expect(await events()).toEqual([]);
    });

    it("takes a carry-on posted from its own page while a stale management cookie rides along", async () => {
      const own = { origin: "https://box.test", "sec-fetch-site": "same-origin" };
      const wrong = { ...ADMIN, password: "notThePassword", ...BOTH };
      const withCookie = await postFrom({ cookie, ...own }, wrong);
      const without = await postFrom(own, wrong);
      const withText = await withCookie.text();
      expect({ status: withCookie.status, text: withText }).toEqual({
        status: without.status,
        text: await without.text(),
      });
      expect(withText).not.toContain("management.origin_refused");
      await stillWaiting();
    });

    it("refuses the attack on every write route the waiting app registers", async () => {
      const id = randomUUID();
      const writes = [
        ...new Set(
          h
            .app()
            .routes.filter((route) => ["POST", "PUT", "PATCH", "DELETE"].includes(route.method))
            .map((route) => `${route.method} ${route.path}`),
        ),
      ];
      expect(writes).toEqual(expect.arrayContaining(["POST /carry-on", "POST /old-box-data"]));
      const uncovered: string[] = [];
      for (const write of writes) {
        const [method, path] = write.split(" ") as [string, string];
        const concrete = path
          .split("/")
          .map((segment) => (segment.startsWith(":") ? id : segment === "*" ? "x" : segment))
          .join("/");
        const answer = await h.app().request(
          `https://box.test${concrete}`,
          {
            method,
            headers: {
              cookie: `waitron_management_session=${randomUUID()}`,
              origin: "https://box.test:8443",
              "sec-fetch-site": "same-site",
            },
          },
          tls(),
        );
        const body = await answer.text();
        if (answer.status !== 403 || body !== JSON.stringify(REFUSED)) uncovered.push(write);
      }
      expect(uncovered).toEqual([]);
      await stillWaiting();
      expect(await events()).toEqual([]);
    });

    it("carry on with a correct sign-in and both statements restarts normally and records the decision", async () => {
      const answer = await post({ ...ADMIN, ...BOTH });
      expect(answer.status).toBe(200);
      expect(answer.headers.get("connection")).toBe("close");
      expectLogoPage(await answer.text(), "This box is taking over as the main box", "/");
      expect(await h.waiting.ended).toEqual({ kind: "carried-on" });
      expect(h.closeListeners).toHaveBeenCalledTimes(1);
      expect(h.closeStore).not.toHaveBeenCalled();
      expect(h.health.takesNoSales).toBe(false);
      expect(await events()).toMatchObject([
        {
          nodeId: NODE_ID,
          operationId: null,
          kind: "carried_on_without_peer",
          detail: { personId: adminId, peerNodeIds: [SPARE_ID], chartTerm: 3 },
          envelope: null,
        },
      ]);
    });

    it("carries the till destination through a refused sign-in and the successful carry-on", async () => {
      const waiting = await h.app().request(
        "https://box.test/app/tabs/counter?view=all",
        {
          headers: { "accept-language": "en-GB", accept: "text/html" },
        },
        tls(),
      );
      expect(await waiting.text()).toContain('name="returnTo" value="/app/tabs/counter?view=all"');
      const fields = { ...ADMIN, ...BOTH, returnTo: "/app/tabs/counter?view=all" };
      const refused = await post({ ...fields, password: "incorrectPass1" });
      expect(refused.status).toBe(401);
      expect(await refused.text()).toContain('name="returnTo" value="/app/tabs/counter?view=all"');
      const answer = await post(fields);
      expect(answer.status).toBe(200);
      expectLogoPage(
        await answer.text(),
        "This box is taking over as the main box",
        "/app/tabs/counter?view=all",
      );
      expect(await h.waiting.ended).toEqual({ kind: "carried-on" });
    });

    it("does not return the carry-on form to a submitted external address", async () => {
      const response = await post({
        ...ADMIN,
        password: "incorrectPass1",
        ...BOTH,
        returnTo: "//elsewhere.example/app/",
      });
      expect(response.status).toBe(401);
      const html = await response.text();
      expect(html).toContain('name="returnTo" value="/"');
      expect(html).not.toContain("elsewhere.example");
    });

    it("a person without `node.manage` is refused with the role sentence", async () => {
      await seedPersons(suite.db, {
        displayName: "Signed-in Manager",
        role: "manager",
        email: "manager@example.test",
        passwordHash: fixturePasswordHash("managerPass1"),
      });
      const answer = await post({
        email: "manager@example.test",
        password: "managerPass1",
        ...BOTH,
      });
      expect(answer.status).toBe(403);
      expect(await answer.text()).toContain(
        "Your role does not let you choose which box runs the venue. Nothing was changed.",
      );
      await stillWaiting();
      expect(await events()).toEqual([]);
    });

    it("a person holding only `invoice.inspect` is refused with the role sentence, not a failure", async () => {
      await personHolding(suite.db, ["invoice.inspect"], {
        email: "inspector@example.test",
        passwordHash: fixturePasswordHash("inspectorPass1"),
      });
      const answer = await post({
        email: "inspector@example.test",
        password: "inspectorPass1",
        ...BOTH,
      });
      expect(answer.status).toBe(403);
      expect(await answer.text()).toContain(
        "Your role does not let you choose which box runs the venue. Nothing was changed.",
      );
      await stillWaiting();
      expect(await events()).toEqual([]);
    });

    it("a wrong password answers `password.invalid`", async () => {
      const wrong = await post({ ...ADMIN, password: "notThePassword", ...BOTH });
      const unknown = await post({ ...ADMIN, email: "nobody@example.test", ...BOTH });
      expect([wrong.status, unknown.status]).toEqual([401, 401]);
      const [wrongPage, unknownPage] = [await wrong.text(), await unknown.text()];
      expect(wrongPage).toContain(
        "That email and password do not match an account on this box. Nothing was changed.",
      );
      expect(unknownPage.replace("nobody@example.test", "owner@example.test")).toBe(wrongPage);
      // A sign-in's refusal marks no field.
      expect(wrongPage).not.toContain(' aria-invalid="true"');
      await stillWaiting();
      expect(await events()).toEqual([]);
    });

    it("marks both cleared fields after a code without a password without scripts", async () => {
      const response = await post({ email: ADMIN.email, totp: "123456", ...BOTH });
      expect(response.status).toBe(400);
      const html = await response.text();
      expect(html).toMatch(/name="password"[^>]*autofocus aria-invalid="true">/);
      expect(html).toMatch(/name="totp"[^>]*aria-invalid="true">/);
    });

    it("an account with an authenticator is asked for its code, then carries on", async () => {
      const secret = await enrolAuthenticator(suite.db, adminId, TOTP_KEY_RING);
      const asked = await post({ ...ADMIN, ...BOTH });
      expect(asked.status).toBe(401);
      const askedPage = await asked.text();
      expect(askedPage).toContain('name="totp"');
      expect(askedPage).toMatch(/name="password"[^>]*autofocus>/);
      expect(askedPage).not.toMatch(/name="totp"[^>]*autofocus/);
      expect(askedPage).toContain('name="recoveryCode"');
      expect(askedPage).not.toMatch(
        /<input[^>]*aria-invalid|carry-on-totp-error|id="carry-on-message"/,
      );
      const wrong = await post({ ...ADMIN, totp: "wrong", ...BOTH });
      expect(wrong.status).toBe(401);
      const refused = await wrong.text();
      expect(refused).toMatch(/name="password"[^>]*autofocus>/);
      expect(refused).not.toMatch(/<input[^>]*aria-invalid/);
      const blank = await post({ ...ADMIN, totp: " ", ...BOTH });
      expect(blank.status).toBe(400);
      const missing = await blank.text();
      expect(missing).toMatch(/name="password"[^>]*autofocus aria-invalid="true">/);
      expect(missing).toMatch(/name="totp"[^>]*aria-invalid="true">/);
      expect(missing).toMatch(/name="recoveryCode"[^>]*aria-invalid="true">/);
      expect(missing).not.toContain("carry-on-totp-error");
      await stillWaiting();
      const totp = generateSync({ secret });
      await withTransaction(suite.db, (tx) =>
        loginManager(tx, {
          email: ADMIN.email,
          password: ADMIN.password,
          totp,
          totpKeyRing: TOTP_KEY_RING,
        }),
      );
      const answer = await post({ ...ADMIN, totp, ...BOTH });
      expect(answer.status).toBe(200);
      expect(await h.waiting.ended).toEqual({ kind: "carried-on" });
      expect(await events()).toHaveLength(1);
    });

    it("draws the second statement in the page's language", async () => {
      const statement = WAITING_PAGE_WORDS["es-ES"].carryOn.noOtherRecovery;
      const spanish = await (
        await h
          .app()
          .request("https://box.test/", { headers: { "accept-language": "es-ES" } }, tls())
      ).text();
      expect(spanish).toContain(statement);
      expect(await page()).not.toContain(statement);
    });

    it("names its Spanish heading and action «Tomar el relevo como servidor principal»", async () => {
      const spanish = await (
        await h
          .app()
          .request("https://box.test/", { headers: { "accept-language": "es-ES" } }, tls())
      ).text();
      expect(spanish).toContain("<h2>Tomar el relevo como servidor principal</h2>");
      expect(spanish).toContain(
        '<button type="submit">Tomar el relevo como servidor principal</button>',
      );
    });

    it("draws its administrator form with the box pages' form style", async () => {
      const blank = await page();
      expect(blank).toContain(BOX_FORM_STYLE);
      expect(blank.indexOf(BOX_FORM_STYLE)).toBeLessThan(blank.indexOf("</head>"));
      expect(blank).toContain(
        '<form method="post" action="/carry-on" id="carry-on" class="box-form">',
      );
      expect(blank).toContain(
        '<label for="carry-on-email">Email <span class="required">*</span></label>',
      );
      expect(blank).toContain(
        'Nobody else is restoring this venue or switching boxes right now <span class="required">*</span></label>',
      );
    });

    it.each(regionalLocales)("renders both HTTPS forms in the %s preview", async (locale) => {
      const shown = await page(true, locale);
      const { carryOn } = WAITING_PAGE_WORDS[locale];
      const download = RESTRICTED_DOWNLOAD_WORDS[locale];
      expect.soft(shown).toContain(`<html lang="${locale}">`);
      expect.soft(shown).toContain(`<h1>${escapeHtml(carryOn.spareTitle)}</h1>`);
      expect
        .soft(shown)
        .toContain(
          `<strong>Spare</strong>)</span>${escapeHtml(carryOn.spareBody.split("({a})")[1]!)}</p>`,
        );
      expect.soft(shown).toContain('action="/carry-on"');
      expect.soft(shown).toContain(`<button type="submit">${escapeHtml(carryOn.action)}</button>`);
      expect.soft(shown).toContain(`<label for="carry-on-email">${escapeHtml(carryOn.email)}`);
      expect.soft(shown).toContain('action="/old-box-data"');
      expect
        .soft(shown)
        .toContain(
          `<button class="secondary" type="submit">${escapeHtml(download.action)}</button>`,
        );
      expect.soft(shown).toContain(`<label for="old-box-data-email">${escapeHtml(download.email)}`);
    });

    it("draws its whole page in the box pages' typeface and colours", async () => {
      const head = (await page()).split("</head>")[0]!;
      const body = /\nbody \{\n([^}]*)\}/.exec(head)?.[1];
      expect(body).toBeDefined();
      for (const declaration of [
        "background: var(--wt-color-bg);",
        "color: var(--wt-color-text);",
        "font-family: var(--wt-font-family);",
        "font-size: var(--wt-font-size-md);",
        "line-height: 1.5;",
      ])
        expect(body!.split("\n")).toContain(declaration);
    });

    it("requires both statements before accepting Carry on", async () => {
      const blank = await page();
      expect(blank).toContain(
        '<input type="checkbox" id="carry-on-switched-off" name="switchedOff" value="yes" aria-required="true">',
      );
      expect(blank).toContain(
        'The spare box <span class="box-name">(<strong>Spare</strong>)</span> is switched off or unplugged from the network',
      );
      expect(blank).toContain("Nobody else is restoring this venue or switching boxes right now");
      const ticked = await (await post({ ...ADMIN, password: "wrong", ...BOTH })).text();
      expect(ticked).toContain(
        'name="password" autocomplete="current-password" aria-required="true">',
      );
      expect(ticked).not.toContain('value="wrong"');
      for (const missing of ["switchedOff", "noOtherRecovery"] as const) {
        const one: Record<string, string> = { ...BOTH };
        delete one[missing];
        const answer = await post({ ...ADMIN, ...one });
        expect(answer.status).toBe(400);
        const html = await answer.text();
        expect(html).toContain(
          `name="${missing}" value="yes" aria-required="true" autofocus aria-invalid="true">`,
        );
        expect(html).not.toContain("This statement has not been confirmed.");
        expect(html).not.toContain('id="carry-on-message"');
      }
      await stillWaiting();
      expect(await events()).toEqual([]);
    });

    it.each([true, false])("marks blanks (scripts: %s)", async (javaScriptEnabled) => {
      const browser = await chromium.launch({ headless: true });
      try {
        const tab = await browser.newPage({ javaScriptEnabled });
        const action = tab.getByRole("button", { name: "Take over as the main box" });
        await tab.route("https://box.test/", async (route) => {
          const answer = await open();
          // Without the real page's headers, its own script takes the wait as over and reloads it.
          await route.fulfill({
            status: answer.status,
            headers: Object.fromEntries(answer.headers),
            body: await answer.text(),
          });
        });
        let posts = 0;
        await tab.route("https://box.test/carry-on", async (route) => {
          posts++;
          const answer = await post(
            Object.fromEntries(new URLSearchParams(route.request().postData() ?? "")),
          );
          await route.fulfill({
            contentType: "text/html",
            status: answer.status,
            body: await answer.text(),
          });
        });
        await tab.goto("https://box.test/");
        expect(await action.isEnabled()).toBe(true);
        if (javaScriptEnabled) {
          await tab.locator("#carry-on-password").fill(ADMIN.password);
          await action.click();
          expect(await tab.locator("#carry-on-password").inputValue()).toBe(ADMIN.password);
          expect(await tab.locator("#carry-on-email:focus").count()).toBe(1);
          await tab.locator("#carry-on-password").fill("");
        } else {
          const [refused] = await Promise.all([
            tab.waitForResponse("https://box.test/carry-on", { timeout: 3000 }),
            action.click({ timeout: 3000 }),
          ]);
          expect(refused.status()).toBe(400);
        }
        expect(await tab.locator("#carry-on input[aria-invalid=true]").count()).toBe(4);
        expect(await tab.locator("#carry-on [id$=-error]").count()).toBe(0);
        if (!javaScriptEnabled) expect(await tab.locator("#carry-on-email:focus").count()).toBe(1);
        expect(posts).toBe(javaScriptEnabled ? 0 : 1);
        const tick = tab.locator("#carry-on-switched-off");
        expect(await tick.evaluate((n) => getComputedStyle(n.parentElement!).color)).toBe(
          "rgb(179, 38, 30)",
        );
        if (!javaScriptEnabled) {
          expect(await action.isEnabled()).toBe(true);
          await tab.locator("#carry-on-email").fill("ana@");
          const malformed = tab.locator("#carry-on:not([novalidate]) input:invalid");
          expect(await malformed.getAttribute("name")).toBe("email");
          return;
        }
        expect(await action.isEnabled()).toBe(false);
        await tab.locator("#carry-on-email").fill(ADMIN.email);
        await tab.locator("#carry-on-password").fill(ADMIN.password);
        await tab.locator("#carry-on-switched-off").check();
        expect(await action.isEnabled()).toBe(false);
        await tab.locator("#carry-on-no-other-recovery").check();
        expect(await action.isEnabled()).toBe(true);
        expect(await tab.locator("#carry-on input[aria-invalid=true]").count()).toBe(0);
        await tab.locator("#carry-on-email").fill("ana@");
        expect.soft(await action.isEnabled()).toBe(true);
        await tab.setContent(await (await post(ADMIN)).text());
        expect(await tab.locator("#carry-on-password:focus").count()).toBe(1);
        await tab.setContent(await (await post({ password: ADMIN.password, ...BOTH })).text());
        await tab.locator("#carry-on-email").fill(ADMIN.email);
        expect(await tab.locator("#carry-on-password[aria-invalid=true]").count()).toBe(1);
        expect(await action.isEnabled()).toBe(false);
        await tab.locator("#carry-on-password").fill(ADMIN.password);
        expect(await action.isEnabled()).toBe(true);
      } finally {
        await browser.close();
      }
    });

    it("the sign-in of a box stopped by a person marks its missing field and draws no line above the buttons", async () => {
      await h.waiting.server.close();
      h = harness(() => new Promise(() => {}), {
        node: suite.node,
        intervalMs: 60_000,
        carryOn: {
          db: suite.db,
          credentialKeyRing: TOTP_KEY_RING,
          modules: [],
          shutdown: async () => {},
        },
      });
      const answer = await post({ email: ADMIN.email, password: "", decision: "carry" });
      expect(answer.status).toBe(400);
      const html = await answer.text();
      expect(html).toMatch(/id="carry-on-password"[^>]* autofocus aria-invalid="true">/);
      expect(html).not.toContain("carry-on-password-error");
      expect(html).not.toContain('role="alert"');
    });

    const recordSuccessor = async (successorIsMain = false) => {
      await holdChart(successorIsMain);
      await withNodeTransaction(suite.node, (tx) =>
        recordHandoverRestrictionTx(tx, {
          nodeId: NODE_ID,
          operationId: null,
          kind: "superseded",
          successorNodeId: SPARE_ID,
          membershipTerm: 4,
        }),
      );
    };

    it("a box with a restriction refuses `handover.known_handover`", async () => {
      await recordSuccessor();
      const sentence =
        "This box has already handed over to <strong>spare.example</strong>. It cannot take over as the main box.";
      const shown = await page();
      expectLogoPage(shown, "This box has already handed over");
      expect(shown).toContain(sentence);
      expect(shown).not.toContain("This box cannot reach the spare box");
      expect(shown).not.toContain("<form");
      const answer = await post({ ...ADMIN, ...BOTH });
      expect(answer.status).toBe(409);
      const refused = await answer.text();
      expectLogoPage(refused, "This box has already handed over");
      expect(refused).toContain(sentence);
      expect(refused).not.toContain("This box cannot reach the spare box");
      expect(refused).not.toContain("<form");
      expect(refused).toContain('<a href="/">Back to this box&#39;s status</a>');
      await stillWaiting();
      expect(await events()).toEqual([]);
    });

    it.each(regionalLocales)("names the known successor in the %s preview", async (locale) => {
      await recordSuccessor(true);
      const shown = await page(true, locale);
      const answer = await post({ ...ADMIN, ...BOTH }, true, locale);
      expect(answer.status).toBe(409);
      const [before, after] = WAITING_PAGE_WORDS[locale].carryOn.knownHandover;
      const role = RESTRICTED_MAIN_BOX_WORDS[locale];
      for (const html of [shown, await answer.text()]) {
        expect(html).toContain(`<html lang="${locale}">`);
        expect(html).toContain(
          `${escapeHtml(before)}<strong>spare.example</strong> (${escapeHtml(role)})${escapeHtml(after)}`,
        );
        expect(html).not.toContain("<form");
      }
    });

    it("a box that is the source of an open handover refuses `handover.known_handover`", async () => {
      await holdChart();
      await withNodeTransaction(suite.node, (tx) =>
        beginHandoverOperationTx(tx, {
          nodeId: NODE_ID,
          operationId: "00000000-0000-4000-8000-0000000000ee",
          role: "source",
          scenario: "controlled",
          sourceNodeId: NODE_ID,
          destinationNodeId: TERRACE_ID,
          binding: {},
          fingerprint: "f",
          state: "source_stepped_down",
          waitingReason: null,
        }),
      );
      const answer = await post({ ...ADMIN, ...BOTH });
      expect(answer.status).toBe(409);
      expect(await answer.text()).toContain(
        "This box has already handed over to <strong>terrace.example</strong>. It cannot take over as the main box.",
      );
      await stillWaiting();
      expect(await events()).toEqual([]);
    });

    it("names the box it handed over to by its address and role, never its venue name", async () => {
      await suite.db.insert(nodes).values({ id: SPARE_ID, name: "Bar Pepe (standby)" });
      await h.waiting.server.close();
      h = harness(() => new Promise(() => {}), {
        node: suite.node,
        intervalMs: 60_000,
        addressesOf: (ids) => readBoxAddresses(suite.db, ids),
        carryOn: { db: suite.db, credentialKeyRing: TOTP_KEY_RING, modules: [] },
      });
      await holdChart();
      await withNodeTransaction(suite.node, (tx) =>
        recordHandoverRestrictionTx(tx, {
          nodeId: NODE_ID,
          operationId: null,
          kind: "superseded",
          successorNodeId: SPARE_ID,
          membershipTerm: 4,
        }),
      );
      const shown = async (language: string) =>
        (
          await h
            .app()
            .request("https://box.test/", { headers: { "accept-language": language } }, tls())
        ).text();
      const english = await shown("en-GB");
      expect(english).toContain("handed over to <strong>spare.example</strong>. It cannot");
      expect(english).not.toContain("Bar Pepe");
      const spanish = await shown("es-ES");
      expect(spanish).toContain("ha pasado el local a <strong>spare.example</strong>. No puede");
      expect(spanish).not.toContain("Bar Pepe");

      await withNodeTransaction(suite.node, (tx) =>
        appendHandoverEventTx(tx, {
          nodeId: NODE_ID,
          operationId: null,
          kind: "return_confirmed",
          detail: { destinationNodeId: SPARE_ID, inventory: "a".repeat(64) },
          envelope: "{}",
        }),
      );
      expect(await shown("en-GB")).toContain(
        "handed over to <strong>spare.example</strong> (main box). It cannot",
      );
      expect(await shown("es-ES")).toContain(
        "ha pasado el local a <strong>spare.example</strong> (servidor principal). No puede",
      );
    });

    it("names the boxes it waits for by their address, never their venue name", async () => {
      await suite.db.insert(nodes).values({ id: SPARE_ID, name: "Bar Pepe (standby)" });
      await h.waiting.server.close();
      h = harness(() => new Promise(() => {}), {
        node: suite.node,
        intervalMs: 60_000,
        addressesOf: (ids) => readBoxAddresses(suite.db, ids),
        carryOn: { db: suite.db, credentialKeyRing: TOTP_KEY_RING, modules: [] },
      });
      await holdChart();
      const english = await page();
      expect(english).toContain("<title>This box cannot reach the spare box · Waitron</title>");
      expect(english).toContain("<strong>spare.example</strong>");
      expect(english).not.toContain("Bar Pepe");
      const spanish = await (
        await h
          .app()
          .request("https://box.test/", { headers: { "accept-language": "es-ES" } }, tls())
      ).text();
      expect(spanish).toContain("<strong>spare.example</strong>");
      expect(spanish).not.toContain("Bar Pepe");
      const refused = await post({ ...ADMIN });
      const refusedPage = await refused.text();
      expect(refusedPage).toContain("<strong>spare.example</strong>");
      expect(refusedPage).toContain("may have taken over, so this box is not taking sales.");
      expect(refusedPage).not.toContain("Bar Pepe");
    });

    /**
     * Replaces the case's waiting start with one whose first re-ask is held open, and answered
     * with `outcome` at the moment a carry-on, already signed in, takes its turn.
     */
    const heldReAsk = async (outcome: StartPeerCheckOutcome) => {
      await h.waiting.server.close();
      let answer: (outcome: StartPeerCheckOutcome) => void = () => {};
      const recheck = vi
        .fn<() => Promise<StartPeerCheckOutcome>>()
        .mockReturnValueOnce(new Promise((done) => (answer = done)))
        .mockReturnValue(new Promise(() => {}));
      h = harness(recheck, {
        node: suite.node,
        intervalMs: 1,
        carryOn: { db: suite.db, credentialKeyRing: TOTP_KEY_RING, modules: [] },
        onCarryOn: (stage) => {
          if (stage === "turn") answer(outcome);
        },
      });
      await vi.waitFor(() => expect(recheck).toHaveBeenCalledTimes(1));
    };

    it.each([true, false])(
      "a replacement answering during sign-in stops takeover without saying the stop is final (saved stop %s)",
      async (saved) => {
        await h.waiting.server.close();
        if (saved) await recordSuccessor(true);
        h = harness(async () => ({ result: "superseded", successorNodeId: SPARE_ID }), {
          node: suite.node,
          intervalMs: 60_000,
          carryOn: {
            db: suite.db,
            credentialKeyRing: TOTP_KEY_RING,
            modules: [],
            emergency: (await readHandoverRestriction(suite.node, NODE_ID)) ?? undefined,
          },
        });
        const refused = await post({ ...ADMIN, ...BOTH });
        expect(refused.status).toBe(409);
        const html = await refused.text();
        expect(html).toContain("The other box answered");
        expect(html).toContain('class="form-message" role="alert">');
        expect(html).toContain("This box did not take over, because the other box is still live.");
        expect(html).toContain("Back to this box");
        expect(html).not.toContain("It cannot take over");
        expect(html).not.toContain("this box can take over");
        expect(await events()).toEqual([]);
      },
    );

    it("a peer's planned takeover answer already on its way wins over a carry-on: refused, nothing recorded", async () => {
      await holdChart();
      await heldReAsk({
        result: "superseded",
        successorNodeId: SPARE_ID,
        plannedOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      });
      const refused = await post({ ...ADMIN, ...BOTH });
      expect(refused.status).toBe(409);
      expect(await refused.text()).toContain(
        "This box has already handed over to <strong>spare.example</strong>. It cannot take over as the main box.",
      );
      expect(await h.waiting.ended).toEqual({
        kind: "checked",
        outcome: {
          result: "superseded",
          successorNodeId: SPARE_ID,
          plannedOperationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        },
      });
      expect(await events()).toEqual([]);
    });

    it("a peer's answer to go on already on its way wins over a carry-on: the start goes on, nothing recorded", async () => {
      await heldReAsk(PROCEED);
      const answered = await post({ ...ADMIN, ...BOTH });
      expect(answered.status).toBe(200);
      const html = await answered.text();
      expectLogoPage(html, "The other box answered", "/");
      expect(html).not.toContain("This box is taking over as the main box");
      expect(await h.waiting.ended).toEqual({ kind: "checked", outcome: PROCEED });
      expect(await events()).toEqual([]);
    });

    it("a second carry-on records nothing more", async () => {
      const first = await post({ ...ADMIN, ...BOTH });
      const second = await post({ ...ADMIN, ...BOTH });
      expect([first.status, second.status]).toEqual([200, 200]);
      for (const answered of [first, second])
        expect(await answered.text()).toContain("<h1>This box is taking over as the main box</h1>");
      expect(await h.waiting.ended).toEqual({ kind: "carried-on" });
      expect(await events()).toHaveLength(1);
    });

    it("a carry-on while the box steps down is refused and records nothing", async () => {
      await h.waiting.server.close();
      h = harness(() => new Promise(() => {}), {
        node: suite.node,
        intervalMs: 60_000,
        carryOn: { db: suite.db, credentialKeyRing: TOTP_KEY_RING, modules: [] },
        routes: [
          (app, hooks) =>
            app.post("/step", async (c) =>
              c.json(
                await hooks.stepDown({
                  kind: "superseded",
                  successorNodeId: null,
                  membershipTerm: 4,
                  self: c,
                }),
              ),
            ),
        ],
      });
      // The carry-on is admitted before the stepdown closes the gate, and is signing in when the
      // stepdown starts. A chart naming no main box records no restriction, so only the stepdown
      // in progress can refuse it.
      const posted = post({ ...ADMIN, ...BOTH });
      await new Promise((done) => setTimeout(done, 5));
      const stepped = await h.app().request("/step", { method: "POST" });
      const carried = await posted;
      expect(stepped.status).toBe(200);
      expect(carried.status).toBe(409);
      const restarting = await carried.text();
      expect(restarting).not.toContain("This box is taking over as the main box");
      expectLogoPage(restarting, "This box is restarting");
      expect(await h.waiting.ended).toEqual({ kind: "stopped" });
      expect(await events()).toEqual([]);
    });

    it("a stepdown that begins once the decision is being recorded wins, and the page says the decision was recorded", async () => {
      await h.waiting.server.close();
      let stepping = false;
      let claimed: () => void = () => {};
      const reachedClaim = new Promise<void>((done) => (claimed = done));
      let carryOnGoes: () => void = () => {};
      const stepdownBegun = new Promise<void>((done) => (carryOnGoes = done));
      h = harness(() => Promise.resolve(WAIT), {
        node: suite.node,
        intervalMs: 60_000,
        carryOn: { db: suite.db, credentialKeyRing: TOTP_KEY_RING, modules: [] },
        routes: [
          (app, hooks) =>
            app.post("/step", async (c) => {
              stepping = true;
              return c.json(
                await hooks.stepDown({
                  kind: "superseded",
                  successorNodeId: null,
                  membershipTerm: 4,
                  self: c,
                }),
              );
            }),
        ],
        // Holds the carry-on inside its transaction until the stepdown has begun. The stepdown is
        // sent from the case itself, outside that transaction, and its own write waits for it.
        onCarryOn: async (stage) => {
          if (stage !== "claimed") return;
          claimed();
          await stepdownBegun;
        },
      });
      const posted = post({ ...ADMIN, ...BOTH });
      await reachedClaim;
      const stepped = Promise.resolve(h.app().request("/step", { method: "POST" }));
      await vi.waitFor(() => expect(stepping).toBe(true));
      carryOnGoes();
      const carried = await posted;
      expect(carried.status).toBe(409);
      const recorded = await carried.text();
      expect(recorded).toContain(
        "Your decision was recorded, but another box has taken over, or this box is shutting down, so this one did not take over.</p>",
      );
      expectLogoPage(recorded, "This box is restarting");
      expect((await stepped).status).toBe(200);
      expect(await h.waiting.ended).toEqual({ kind: "stopped" });
      expect(await events()).toHaveLength(1);
    });

    it.each([
      ["a handover is recorded", 409, "This box has already handed over"],
      ["the decision cannot be recorded", 500, "Request unsuccessful, please try again."],
    ])("carries on nowhere when, after the sign-in, %s", async (_, status, shown) => {
      await h.waiting.server.close();
      h = harness(() => Promise.resolve(WAIT), {
        node: suite.node,
        intervalMs: 60_000,
        ...(status === 500 && { readMembership: () => Promise.reject(new Error("unreadable")) }),
        carryOn: {
          db: suite.db,
          credentialKeyRing: TOTP_KEY_RING,
          modules: [],
          // Read after the person signed in and before the decision is recorded.
          readNewerMain: async () => (status === 409 && (await recordSuccessor()), null),
        },
      });
      const answer = await post({ ...ADMIN, ...BOTH });
      expect(answer.status).toBe(status);
      expect(await answer.text()).toContain(shown);
      await stillWaiting();
      expect((await post({ ...ADMIN, ...BOTH })).status).toBe(status);
      expect(await events()).toEqual([]);
    });

    it("an administrator without the authenticator may give a recovery code instead", async () => {
      const codes = await enrolWithCodes(adminId);
      const asked = await (await post({ ...ADMIN, ...BOTH })).text();
      expect(asked).toContain('name="recoveryCode"');
      const answer = await post({ ...ADMIN, totp: "", recoveryCode: codes[0]!, ...BOTH });
      expect(answer.status).toBe(200);
      expect(await h.waiting.ended).toEqual({ kind: "carried-on" });
      expect(await events()).toHaveLength(1);
    });

    /** Enrols an authenticator for `personId` and returns its recovery codes. */
    const enrolWithCodes = (personId: string) =>
      withTransaction(suite.db, async (tx) => {
        const { token } = await startManagementSession(tx, { method: "password", personId });
        await setFreshManagementSignIn(tx, token);
        const { enrollmentId, secret } = await beginOwnTotpEnrollment(tx, {
          managementSessionId: token,
          keyRing: TOTP_KEY_RING,
        });
        const { codes } = await finishOwnTotpEnrollment(tx, {
          managementSessionId: token,
          enrollmentId,
          code: generateSync({ secret }),
          keyRing: TOTP_KEY_RING,
        });
        return codes;
      });

    it.each([
      ["eu-ES", "eu-ES"],
      ["fr-FR", "en-GB"],
    ] as const)("shows the carry-on refusal for %s in %s", async (requested, shown) => {
      const answer = await post({ ...ADMIN, ...BOTH }, false, requested);
      expect(answer.status).toBe(403);
      expect(await answer.text()).toContain(formLine(WAITING_PAGE_WORDS[shown].carryOn.insecure));
    });

    it("over plain HTTP the page offers no form, and a sign-in is refused", async () => {
      const shown = await page(false);
      expect(shown).not.toContain("<form");
      expect(shown).toContain("This box cannot take over as the main box over HTTP.");
      const answer = await post({ ...ADMIN, ...BOTH }, false);
      expect(answer.status).toBe(403);
      const refusal = await answer.text();
      const message = WAITING_PAGE_WORDS["en-GB"].carryOn.insecure;
      expect(refusal).toContain(formLine(message));
      expect(refusal.split(escapeHtml(message))).toHaveLength(2);
      const browser = await chromium.launch({ headless: true });
      try {
        const tab = await browser.newPage();
        await tab.setContent(refusal);
        const paragraph = (await tab.locator("main > p").first().boundingBox())!;
        const line = (await tab.getByRole("alert").boundingBox())!;
        const bottom = await tab
          .locator("main")
          .evaluate(
            (card) =>
              card.getBoundingClientRect().top +
              card.clientTop +
              card.clientHeight -
              parseFloat(getComputedStyle(card).paddingBottom),
          );
        expect(line.y - paragraph.y - paragraph.height).toBe(16);
        expect(line.y + line.height).toBe(bottom);
      } finally {
        await browser.close();
      }
      await stillWaiting();
      expect(await events()).toEqual([]);
    });

    describe("downloading this box's data", () => {
      const download = (fields: Record<string, string>, origin = "https://box.test") =>
        h.app().request(
          "https://box.test/old-box-data",
          {
            method: "POST",
            headers: {
              "content-type": "application/x-www-form-urlencoded",
              "accept-language": "en-GB",
              origin,
              "sec-fetch-site": origin === "https://box.test" ? "same-origin" : "cross-site",
            },
            body: new URLSearchParams(fields).toString(),
          },
          tls(),
        );
      const words = RESTRICTED_DOWNLOAD_WORDS["en-GB"];

      it("the page offers the download below the carry-on form over HTTPS, and the https:// line over HTTP", async () => {
        const shown = await page();
        expect(shown).toContain(
          `<details class="others"><summary>${escapeHtml(words.heading)}</summary>`,
        );
        expect(shown.indexOf("</details>")).toBeGreaterThan(
          shown.indexOf('id="old-box-data-password"'),
        );
        expect(shown).toContain(
          "If another box took over running the venue while this box was off or out of reach, this box may hold data that box does not have. To keep it, download it here before this box is wiped.",
        );
        expect(shown).toContain(
          '<form method="post" action="/old-box-data" class="box-form" novalidate>',
        );
        expect(shown).toContain('id="old-box-data-email"');
        expect(shown).toContain('id="old-box-data-password"');
        expect(shown).toContain(`<button class="secondary" type="submit">${words.action}</button>`);
        expect(shown.indexOf('action="/carry-on"')).toBeGreaterThan(-1);
        expect(shown.indexOf('action="/carry-on"')).toBeLessThan(
          shown.indexOf('action="/old-box-data"'),
        );
        const plain = await page(false);
        expect(plain).toContain(`<h2>${escapeHtml(words.heading)}</h2>`);
        expect(plain).toContain(escapeHtml(words.insecure));
        expect(plain).not.toContain('action="/old-box-data"');
      });

      it("offers the passkey sign-in below the password form over HTTPS, and no passkey form over HTTP or without a passkey setting", async () => {
        const answer = await h
          .app()
          .request("https://box.test/", { headers: { "accept-language": "en-GB" } }, tls());
        // The page's inline passkey script runs only while no policy blocks it.
        expect(answer.headers.get("content-security-policy")).toBeNull();
        const shown = await answer.text();
        expect(shown).toContain(
          '<form method="post" action="/old-box-data" class="box-form" id="old-box-data-passkey-form">',
        );
        expect(shown).toContain(
          `<button type="button" class="secondary" id="old-box-data-passkey" data-failed="${escapeHtml(words.passkeyCancelled)}" hidden>${escapeHtml(words.passkeyAction)}</button>`,
        );
        expect(shown.indexOf('id="old-box-data-password"')).toBeGreaterThan(-1);
        expect(shown.indexOf('id="old-box-data-password"')).toBeLessThan(
          shown.indexOf('id="old-box-data-passkey-form"'),
        );
        expect(await page(false)).not.toContain("old-box-data-passkey");

        await h.waiting.server.close();
        h = harness(() => new Promise(() => {}), {
          node: suite.node,
          intervalMs: 60_000,
          carryOn: { db: suite.db, credentialKeyRing: TOTP_KEY_RING, modules: [fiscal] },
        });
        const withoutPasskey = await page();
        expect(withoutPasskey).toContain('id="old-box-data-password"');
        expect(withoutPasskey).not.toContain("old-box-data-passkey");
        const options = await h.app().request(
          "https://box.test/old-box-data/passkey-options",
          {
            method: "POST",
            headers: { origin: "https://box.test", "sec-fetch-site": "same-origin" },
          },
          tls(),
        );
        expect(options.status).toBe(404);
      });

      describe("with a passkey", () => {
        async function passkeyForAdmin(): Promise<ReturnType<typeof signingPasskey>> {
          const passkey = signingPasskey("box.test");
          await withTransaction(suite.db, (tx) =>
            tx.insert(webauthnCredentials).values({
              personId: adminId,
              credentialId: passkey.credentialId,
              publicKey: passkey.publicKey,
              counter: 0,
            }),
          );
          return passkey;
        }
        async function challenge(): Promise<string> {
          const options = await h.app().request(
            "https://box.test/old-box-data/passkey-options",
            {
              method: "POST",
              headers: { origin: "https://box.test", "sec-fetch-site": "same-origin" },
            },
            tls(),
          );
          expect(options.status).toBe(200);
          const body = (await options.json()) as { challenge: string; rpId: string };
          expect(body.rpId).toBe("box.test");
          expect(body.challenge).toMatch(/^[\w-]{16,}$/);
          return body.challenge;
        }

        it("downloads this box's data for an administrator's passkey answer", async () => {
          const passkey = await passkeyForAdmin();
          const answer = passkey.assert(await challenge(), "https://box.test");
          const response = await download({ passkey: JSON.stringify(answer) });
          expect(response.status).toBe(200);
          expect(response.headers.get("content-type")).toBe(
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          );
          const sheets = unzipSync(new Uint8Array(await response.arrayBuffer()));
          expect(sheets["xl/worksheets/sheet1.xml"]).toBeDefined();
          await stillWaiting();
        });

        /** The passkey form's hidden fields as drawn; its script fills `passkey` and posts them with
         * `form.submit()` (values not unescaped: the destinations here hold nothing `escapeHtml`
         * changes). */
        const passkeyFormFields = (html: string): Record<string, string> => {
          const start = html.indexOf('id="old-box-data-passkey-form"');
          expect(start).toBeGreaterThan(-1);
          const form = html.slice(start, html.indexOf("</form>", start));
          return Object.fromEntries(
            [...form.matchAll(/<input type="hidden" name="(\w+)"(?: value="([^"]*)")?>/g)].map(
              ([, name, value]) => [name!, value ?? ""],
            ),
          );
        };

        it("a refused passkey answer draws the waiting page with the refusal above the passkey button, keeping the till destination", async () => {
          const till = "/app/tabs/counter?view=all";
          const opened = await (
            await h
              .app()
              .request(
                `https://box.test${till}`,
                { headers: { "accept-language": "en-GB", accept: "text/html" } },
                tls(),
              )
          ).text();
          const fields = passkeyFormFields(opened);
          expect(fields.returnTo).toBe(till);
          const answer = signingPasskey("box.test").assert(await challenge(), "https://box.test");
          const response = await download({ ...fields, passkey: JSON.stringify(answer) });
          expect(response.status).toBe(401);
          const html = await response.text();
          expect(html).toContain("<h1>This box cannot reach the spare box</h1>");
          expect(html).toContain('action="/carry-on"');
          expect(html).toContain(`const destination = ${JSON.stringify(till)};`);
          expect(passkeyFormFields(html).returnTo).toBe(till);
          const section = html
            .slice(html.indexOf("<section"))
            .replace(/<script>[\s\S]*?<\/script>/g, "");
          expect(section).toContain(
            `${formLine(words.passkeyRefused, "old-box-data-passkey-message")}\n<p><button type="button" class="secondary" id="old-box-data-passkey"`,
          );
          expect(section).not.toContain("old-box-data-message");
          await stillWaiting();
        });
      });

      it("draws the carry-on and download blocks in the waiting page's one section, over HTTPS and HTTP", async () => {
        for (const secure of [true, false]) {
          const shown = await page(secure);
          expect(shown.match(/<section[\s>]/g), `${secure}`).toHaveLength(1);
          expect(shown.indexOf("</section>"), `${secure}`).toBeGreaterThan(
            shown.indexOf(secure ? "</details>" : `<h2>${escapeHtml(words.heading)}</h2>`),
          );
        }
      });

      it("answers an administrator with a workbook listing every invoice record this box holds, uncompared", async () => {
        const venue = await seedVenueWithSeries(suite.db);
        const saleId = await seedSale(suite.db, venue, {
          invoiceNumber: 1,
          issuedAt: "2026-11-20T10:00:00.000Z",
          total: "12.10",
          lines: [{ vatRate: "21.00", lineTotal: "10.00" }],
        });
        await insertFiscalRecord(
          suite.db,
          await seedFiscalParents(suite.db, {
            ids: { nodeId: venue.nodeId, seriesId: venue.seriesId, saleId },
            reuseExistingParents: true,
            skipSale: true,
          }),
        );
        const answer = await download(ADMIN);
        expect(answer.status).toBe(200);
        expect(answer.headers.get("content-type")).toBe(
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        );
        const sheets = unzipSync(new Uint8Array(await answer.arrayBuffer()));
        // Not a planned handover, so the "since" tabs follow the invoices.
        expect(sheets["xl/worksheets/sheet2.xml"]).toBeDefined();
        const xml = strFromU8(sheets["xl/worksheets/sheet1.xml"]!);
        const [before, after] = OLD_BOX_DATA_WORDS.en.uncomparedIntro.split("{time}");
        expect(row(xml, 1)[0]).toContain(before!.trim());
        expect(row(xml, 1)[0]).toContain(after!.trim());
        expect(row(xml, 1)[0]).not.toContain("{time}");
        expect(row(xml, 3)[0]).toBe(saleId);
        await stillWaiting();
      });

      it("a refused download answers the waiting page, its carry-on form still drawn", async () => {
        const wrong = await download({ ...ADMIN, password: "notThePassword" });
        expect(wrong.status).toBe(401);
        const wrongPage = await wrong.text();
        expect(wrongPage).toContain("<h1>This box cannot reach the spare box</h1>");
        expect(wrongPage).toContain('action="/carry-on"');
        expect(wrongPage).toContain('<details class="others" open>');
        expect(
          wrongPage.split('<details class="others" open>')[1]!.split("</details>")[0],
        ).toContain(escapeHtml(words.signInRefused));
        expect(wrongPage).toContain('value="owner@example.test"');

        await seedPersons(suite.db, {
          displayName: "Signed-in Manager",
          role: "manager",
          email: "manager@example.test",
          passwordHash: fixturePasswordHash("managerPass1"),
        });
        const manager = await download({
          email: "manager@example.test",
          password: "managerPass1",
        });
        expect(manager.status).toBe(403);
        const managerPage = await manager.text();
        expect(managerPage).toContain("<h1>This box cannot reach the spare box</h1>");
        expect(managerPage).toContain(escapeHtml(words.notPermitted));

        const elsewhere = await download(ADMIN, "https://elsewhere.test");
        expect(elsewhere.status).toBe(403);
        const elsewherePage = await elsewhere.text();
        expect(elsewherePage).toContain("<h1>This box cannot reach the spare box</h1>");
        expect(elsewherePage).toContain(escapeHtml(words.otherPage));
        expect(elsewherePage).toContain('const destination = "/";');
        await stillWaiting();
        expect(await events()).toEqual([]);
      });

      it("counts wrong carry-on passwords against the download's attempts for the same email", async () => {
        for (let attempt = 0; attempt < 4; attempt += 1)
          expect((await post({ ...ADMIN, password: "notThePassword", ...BOTH })).status).toBe(401);
        const throttled = await download(ADMIN);
        expect(throttled.status).toBe(429);
        expect(await throttled.text()).toContain(escapeHtml(words.throttled(1)));
        await stillWaiting();
      });

      it("counts one email's attempts together however its accent is typed", async () => {
        const composed = "jos\u00e9@example.test";
        const decomposed = "jose\u0301@example.test";
        for (let attempt = 0; attempt < 4; attempt += 1)
          expect((await download({ email: composed, password: "notThePassword" })).status).toBe(
            401,
          );
        const throttled = await post({ email: decomposed, password: "notThePassword", ...BOTH });
        expect(throttled.status).toBe(429);
        await stillWaiting();
      });

      it("a refused download keeps the till destination the page was opened at", async () => {
        const till = "/app/tabs/counter?view=all";
        const kept = `name="returnTo" value="${escapeHtml(till)}"`;
        const opened = await (
          await h
            .app()
            .request(
              `https://box.test${till}`,
              { headers: { "accept-language": "en-GB", accept: "text/html" } },
              tls(),
            )
        ).text();
        const [openedCarryOn, openedDownload] = opened.split('action="/old-box-data"');
        expect(openedCarryOn).toContain(kept);
        expect(openedDownload).toContain(kept);

        const refused = await download({ ...ADMIN, password: "notThePassword", returnTo: till });
        expect(refused.status).toBe(401);
        const html = await refused.text();
        expect(html).toContain(escapeHtml(words.signInRefused));
        const [carryOnPart, downloadPart] = html.split('action="/old-box-data"');
        expect(carryOnPart).toContain(kept);
        expect(downloadPart).toContain(kept);
        expect(html).toContain(`const destination = ${JSON.stringify(till)};`);

        const empty = await download({ email: "", password: "", returnTo: till });
        expect(empty.status).toBe(400);
        const emptyPage = await empty.text();
        expect.soft(emptyPage).toMatch(/id="old-box-data-email"[^>]*autofocus/);
        expect.soft(emptyPage).toMatch(/id="old-box-data-password"[^>]*aria-invalid="true">/);
        const missing = await download({ email: ADMIN.email, returnTo: till });
        expect(missing.status).toBe(400);
        const missingPage = await missing.text();
        expect(missingPage).toContain(kept);
        expect(missingPage).toMatch(/id="old-box-data-password"[^>]*aria-invalid="true">/);
        expect(missingPage).not.toContain('id="old-box-data-message"');

        const outside = await download({
          ...ADMIN,
          password: "notThePassword",
          returnTo: "//elsewhere.example/app/",
        });
        expect(outside.status).toBe(401);
        const outsideHtml = await outside.text();
        expect(outsideHtml).not.toContain("elsewhere.example");
        expect(outsideHtml).toContain('const destination = "/";');
      });

      it("with this box's own records unreadable, the page and a refused download still offer the download", async () => {
        await h.waiting.server.close();
        const log = vi.fn();
        const unreadable = Object.assign(new Error("disk I/O error"), { code: "EIO" });
        h = harness(() => new Promise(() => {}), {
          node: {
            select: () => {
              throw unreadable;
            },
          } as never,
          intervalMs: 60_000,
          carryOn: { db: suite.db, credentialKeyRing: TOTP_KEY_RING, modules: [] },
          log,
        });
        const unavailable = `<p>${escapeHtml(WAITING_PAGE_WORDS["en-GB"].carryOn.unavailable)}</p>`;
        const shown = await page();
        expect(shown).toContain(unavailable);
        expect(shown).not.toContain("<details");
        expect(shown).toContain(`<button type="submit">${words.action}</button>`);
        expect(shown).not.toContain('action="/carry-on"');
        expect(shown).toContain('action="/old-box-data"');
        expect(log).toHaveBeenCalledWith("warn", "waiting_page.section_failed", {
          errorCode: "unknown",
          errno: "EIO",
        });

        const refused = await download({ ...ADMIN, password: "notThePassword" });
        expect(refused.status).toBe(401);
        const html = await refused.text();
        expect(html).toContain("<h1>This box cannot reach the spare box</h1>");
        expect(html).toContain(unavailable);
        expect(html).toContain(escapeHtml(words.signInRefused));
        expect(html).toContain('action="/old-box-data"');
        expect(html).toContain('value="owner@example.test"');
      });

      it("a refused download answers the waiting page when the box names cannot be read", async () => {
        await h.waiting.server.close();
        const log = vi.fn();
        h = harness(() => new Promise(() => {}), {
          node: suite.node,
          intervalMs: 60_000,
          addressesOf: () => {
            throw Object.assign(new Error("disk I/O error"), { code: "EIO" });
          },
          carryOn: { db: suite.db, credentialKeyRing: TOTP_KEY_RING, modules: [] },
          log,
        });
        const refused = await download({ ...ADMIN, password: "notThePassword" });
        expect(refused.status).toBe(401);
        expect(refused.headers.get("x-waitron-waiting")).toBe("1");
        const html = await refused.text();
        expect(html).toContain("<h1>This box cannot reach the other box</h1>");
        expect(html).toContain("If the other box is off, this box can take over.");
        expect(html).toContain("The other box is switched off or unplugged from the network");
        expect(html).toContain(escapeHtml(words.signInRefused));
        expect(log).toHaveBeenCalledWith("warn", "waiting_page.names_failed", {
          errorCode: "unknown",
        });
      });
    });

    it("a sign-in whose form cannot be read answers the failure sentence, logged, and still waits", async () => {
      await h.waiting.server.close();
      const log = vi.fn();
      h = harness(() => new Promise(() => {}), {
        node: suite.node,
        intervalMs: 60_000,
        carryOn: { db: suite.db, credentialKeyRing: TOTP_KEY_RING, modules: [] },
        log,
      });
      const answer = await h.app().request(
        "https://box.test/carry-on",
        {
          method: "POST",
          headers: { "content-type": "multipart/form-data", "accept-language": "en-GB" },
          body: "not a form",
        },
        tls(),
      );
      expect(answer.status).toBe(500);
      const shown = await answer.text();
      expect(shown).toContain(
        formLine("Request unsuccessful, please try again.", "carry-on-message"),
      );
      expect(log).toHaveBeenCalledWith("warn", "waiting_start.carry_on_failed", {
        errorCode: "unknown",
        errno: null,
      });
      await stillWaiting();
      expect(await events()).toEqual([]);
    });
  });

  describe("carrying on when this box's own records cannot be read", () => {
    const unreadable = Object.assign(new Error("disk I/O error"), { code: "EIO" });
    const failingNode = {
      select: () => {
        throw unreadable;
      },
    } as never;

    it("the page shows a line to reload in place of the form, and a sign-in answers the failure sentence with its reason logged", async () => {
      const log = vi.fn();
      const h = harness(() => new Promise(() => {}), {
        node: failingNode,
        intervalMs: 60_000,
        carryOn: {
          db: undefined as never,
          credentialKeyRing: TOTP_KEY_RING,
          modules: [],
          secure: () => true,
        },
        log,
      });
      const shown = await h.app().request("/", { headers: { "accept-language": "en-GB" } });
      expect(shown.status).toBe(200);
      const html = await shown.text();
      expect(html).toContain("<h1>This box cannot reach the spare box</h1>");
      expect(html).not.toContain('action="/carry-on"');
      expect(html).toContain("<p>The form to take over as the main box could not be shown.</p>");
      expect(log).toHaveBeenCalledWith("warn", "waiting_page.section_failed", {
        errorCode: "unknown",
        errno: "EIO",
      });
      const answer = await h.app().request("/carry-on", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "accept-language": "en-GB",
        },
        body: new URLSearchParams({ email: "owner@example.test", password: "x" }).toString(),
      });
      expect(answer.status).toBe(500);
      const refused = await answer.text();
      expect(refused).toContain(
        formLine("Request unsuccessful, please try again.", "carry-on-message"),
      );
      expect(refused).not.toContain("owner@example.test");
      expect(log).toHaveBeenCalledWith("warn", "waiting_start.carry_on_failed", {
        errorCode: "unknown",
        errno: "EIO",
      });
      await h.waiting.server.close();
    });
  });
});

describe("the managers' email while the main box waits for its spare", () => {
  const suite = useVenueDb({ migrations });
  const minutes = async (count: number) => {
    for (; count > 0; count--) await vi.advanceTimersByTimeAsync(60_000).then(() => sleep(100));
  };
  async function box(
    reply: Parameters<typeof smtpRig>[0],
    { first = WAIT, locales = ["en-GB"], chart = CHART, server = true } = {},
  ) {
    const now = new Date("2026-12-30T02:50:00Z");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"], now });
    await seedVenue(suite.db, { name: "Corner Bistro", timeZone: "Europe/Madrid" });
    for (const [i, locale] of locales.entries()) {
      const person = { displayName: locale, locale, email: `m@${i}.test` };
      await seedPersons(suite.db, { ...person, role: "admin" });
    }
    await writeNodeMembership(suite.db, chart);
    const rig = await smtpRig(reply);
    const smtp = { ...rig.config, url: rig.config.url.replace("//", "//box:hunter2@") };
    if (server) await saveSmtpForTest(suite.db, TOTP_KEY_RING, smtp);
    const [log, recheck] = [vi.fn(), vi.fn(async () => first)];
    const config = { devMode: false, onboardingIntent: undefined };
    const deps = { nodeId: NODE_ID, ring: TOTP_KEY_RING, config, now: () => new Date(), log };
    const h = harness(recheck, {
      ...first,
      node: suite.node,
      routes: [stepRoute],
      emailManagers: (...wait) => emailWhileWaitingForSpare({ ...deps, db: suite.db }, ...wait),
    });
    onTestFinished(() => h.waiting.server.close().then(rig.close).finally(vi.useRealTimers));
    return { ...h, rig, log, recheck };
  }
  const replaced = JSON.parse(JSON.stringify(CHART).replace("serving-primary", "sell-only"));
  it.each([
    ["mail sent", "accepted", {}, 1, ["box_email.sent"]],
    ["mail refused", "data-refused", {}, 4, ["box_email.send_failed"]],
    ["no address", "accepted", { locales: [] }, 0, ["box_email.no_recipients"]],
    ["no mail server", "accepted", { server: false }, 0, ["box_email.not_configured"]],
    ["a replaced box", "accepted", { chart: replaced }, 0, []],
    ["a disowned box", "accepted", { first: { ...WAIT, pauseSales: true as const } }, 0, []],
    ["sick", "accepted", { first: { ...WAIT, reply: { urls: [] } } }, 1, ["box_email.sent"]],
    ["a new main", "accepted", { first: { ...WAIT, reply: { urls: [], main: "manual" } } }, 0, []],
    ["no spare", "accepted", { first: { ...WAIT, waitingOn: [] } }, 0, []],
  ] as const)("writes no row and no secret: %s", async (_name, reply, options, tries, logged) => {
    const { rig, log } = await box(reply, options as object);
    suite.db.run(sql`insert into change_log (id, payload) values (1000, '{}')`);
    const tables = suite.db.all<{ name: string }>(sql`select name from pragma_table_list`);
    const rows = () => tables.map(({ name }) => suite.db.all(sql.raw(`select * from "${name}"`)));
    const before = rows();
    await minutes(9);
    expect(rig.connections).toBe(0);
    await minutes(4);
    expect([rig.messages.length, rows()]).toEqual([tries, before]);
    const lines = log.mock.calls.filter(([, event]) => event.startsWith("box_email"));
    expect(lines.map(([, event]) => event)).toEqual(logged);
    expect(JSON.stringify(lines)).not.toMatch(/hunter2|secret-smtp|m@/);
  });
  it.each<[string, (on: Awaited<ReturnType<typeof box>>) => unknown]>([
    ["answer", ({ recheck }) => recheck.mockResolvedValue(PROCEED)],
    ["takeover", async (on) => Object(await on.waiting.beginCarryOn()).finish()],
    ["stepdown", ({ app }) => app().request("/step", { method: "POST" })],
    ["shutdown", ({ waiting }) => waiting.server.close()],
  ])("a silent mail server delays no question, and the %s drops the try", async (_name, end) => {
    const on = await box("no-greeting");
    await minutes(10);
    const asked = on.recheck.mock.calls.length;
    await vi.waitFor(() => expect(on.recheck.mock.calls.length).toBeGreaterThan(asked));
    await Promise.all([end(on), on.waiting.ended]);
    await minutes(12);
    expect([on.rig.sockets.size, on.rig.connections]).toEqual([0, 1]);
  });
  it("writes in each manager's language, with Spanish for Basque", async () => {
    const locales = ["en-GB", "es-ES", "ca-ES-valencia", "gl-ES", "eu-ES"] as const;
    const { rig } = await box("accepted", { locales: [...locales] });
    await minutes(11);
    const words = /box\.example,.* 30\/12\/2026 03:50 .*spare\.example.*[“«](.+)[”»]/;
    const buttons = rig.messages.map((mail) => words.exec(textPart(mail))?.[1]);
    const page = locales.map((l) => WAITING_PAGE_WORDS[l === "eu-ES" ? "es-ES" : l].carryOn.action);
    expect(buttons.sort()).toEqual(page.sort());
  });
});
