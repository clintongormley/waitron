import { seedModuleSettings } from "../test/module-settings.js";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stampDeployment } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { emptyDrainResult } from "@waitron/fiscal";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { MdnsQuerySocket } from "./box-lookup.js";
import { boxHostnameFor } from "./box-name.js";
import { ensureBoxSecrets } from "./box-secrets.js";
import { VENUE_NAME_GIVE_WAY_AFTER_MS } from "./mdns.js";
import { copyMigrationsRoot, tradingBootEnv } from "./testing/boot-trading-fixture.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { fakeMdnsSocket } from "./testing/fake-mdns-socket.js";
import { freePorts } from "./testing/free-ports.js";
import { setupVenue } from "./testing/venue-fixtures.js";
import { useTestProducer } from "./testing/test-producer.js";

useTestProducer();

vi.mock("@hono/node-server", async () =>
  (await import("./testing/ephemeral-listener.js")).ephemeralHttpMock(),
);
// `undici`'s `fetch` rejects, so no background dial reaches a real host.
vi.mock("undici", async (importOriginal) => ({
  ...(await importOriginal<typeof import("undici")>()),
  fetch: vi.fn(() => Promise.reject(new Error("undici fetch disabled in this suite"))),
}));
// The real drain would file the production venue's records.
vi.mock("@waitron/module", async (original) => {
  const actual = await original<typeof import("@waitron/module")>();
  return {
    ...actual,
    fiscalSlot: (...args: Parameters<typeof actual.fiscalSlot>) => ({
      ...actual.fiscalSlot(...args),
      drain: async () => emptyDrainResult(),
    }),
  };
});

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const { startServer, startConfiguredServer, beforeServerStarts, httpPort } =
  ephemeralServerFixture();
const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
  vi.restoreAllMocks();
});

const OTHER_BOX = "192.0.2.50";

/** A query socket on which, as `heard` says, another box answers the venue's name, nobody does, or the ask fails. */
function networkWith(heard: "other-box" | "nobody" | "error") {
  const network = { heard, asks: 0 };
  const makeSocket = (): MdnsQuerySocket => {
    const handlers: {
      response?: (r: { answers: { name: string; type: string; data: unknown }[] }) => void;
      error?: (err: Error) => void;
    } = {};
    return {
      on: ((event: "response" | "error", handler: never) => {
        handlers[event] = handler;
      }) as MdnsQuerySocket["on"],
      query: () => {
        network.asks += 1;
        queueMicrotask(() => {
          if (network.heard === "error")
            handlers.error?.(new Error("bind EADDRINUSE 0.0.0.0:5353"));
          else if (network.heard === "other-box")
            handlers.response?.({
              answers: [{ name: "waitron.local", type: "A", data: OTHER_BOX }],
            });
        });
      },
      destroy: (cb) => cb?.(),
    };
  };
  return { network, makeSocket };
}

async function startTrading(
  environment: "preproduction" | "production",
  makeSocket: () => MdnsQuerySocket,
  env: Record<string, string> = {},
  opts: { landing?: boolean } = {},
) {
  beforeServerStarts();
  const venue = await setupVenue(suite.db);
  if (environment === "production") await stampDeployment(suite.db, "production");
  const scratch = await mkdtemp(join(tmpdir(), "waitron-boot-venue-name-"));
  cleanups.push(() => rm(scratch, { recursive: true, force: true }));
  const migrationsRoot = join(scratch, "migrations");
  await copyMigrationsRoot(migrationsRoot);
  await seedModuleSettings(suite.db, { "fiscal-none": false });
  // The landing listener needs configured ports, and starts only beside a minted leaf.
  const [port, landingPort] = await freePorts(opts.landing === true ? 2 : 1);
  if (opts.landing === true)
    await ensureBoxSecrets({
      stateDir: scratch,
      hostnames: ["waitron.local"],
      now: () => new Date(),
      listIpv4: () => [],
    });
  const mdns = fakeMdnsSocket();
  const random = vi.fn(() => 0);
  const clock = { ms: 0 };
  const server = await (opts.landing === true ? startConfiguredServer : startServer)(
    {
      ...tradingBootEnv(suite.db, scratch, venue.cfg.nodeId, migrationsRoot),
      WAITRON_HTTP_PORT: String(port!),
      ...(opts.landing === true ? { WAITRON_HTTP_LANDING_PORT: String(landingPort!) } : {}),
      WAITRON_HTTP_HOST: "0.0.0.0",
      WAITRON_ENV: environment,
      ...env,
      ...(environment === "production"
        ? {
            WAITRON_MANAGEMENT_RP_ID: "dashboard.example.com",
            WAITRON_MANAGEMENT_ORIGIN: "https://dashboard.example.com",
          }
        : {}),
    },
    {},
    {
      mdnsSocket: () => mdns.socket,
      mdnsQuerySocket: makeSocket,
      venueNameAskRandom: random,
      venueNameClock: () => clock.ms,
      requestFromBox: () => false,
    },
  );
  cleanups.push(() => server.close());
  const ownName = boxHostnameFor(venue.cfg.nodeId);
  const answered = () => {
    mdns.clear();
    for (const name of [ownName, "waitron.local"]) mdns.query(name);
    return mdns.answered();
  };
  const venueNameLog = async () =>
    (await readFile(join(scratch, "logs", "waitron.log"), "utf8").catch(() => ""))
      .split("\n")
      .filter((line) => line.includes('"event":"venue_name.'))
      .map((line) => {
        const { level, event } = JSON.parse(line) as { level: string; event: string };
        return { level, event };
      });
  return {
    port: port!,
    landingPort,
    random,
    clock,
    answered,
    ownName,
    venueNameLog,
    close: () => server.close(),
  };
}

/** Runs the watch's next ask now instead of after its 30-second wait, and waits for it to end. */
async function askNow(
  setTimeoutSpy: { mock: { calls: unknown[][]; results: { value: unknown }[] } },
  random: { mock: { calls: unknown[] } },
) {
  const next = setTimeoutSpy.mock.calls.map(([, ms]) => ms).lastIndexOf(30_000);
  expect(next).toBeGreaterThanOrEqual(0);
  clearTimeout(setTimeoutSpy.mock.results[next]!.value as ReturnType<typeof setTimeout>);
  const draws = random.mock.calls.length;
  (setTimeoutSpy.mock.calls[next]![0] as () => void)();
  await vi.waitFor(() => expect(random.mock.calls.length).toBe(draws + 1), { timeout: 10_000 });
}

describe("a trading box and another box answering the venue's name", () => {
  it("a pre-production box gives way once another box has answered through the whole window, and answers again once none does", async () => {
    const { network, makeSocket } = networkWith("other-box");
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const { random, clock, answered, ownName, venueNameLog } = await startTrading(
      "preproduction",
      makeSocket,
    );
    await vi.waitFor(() => expect(random).toHaveBeenCalledTimes(1), { timeout: 10_000 });
    expect(answered()).toEqual([ownName, "waitron.local"]);

    clock.ms = VENUE_NAME_GIVE_WAY_AFTER_MS - 1;
    await askNow(setTimeoutSpy, random);
    expect(network.asks).toBe(2);
    expect(answered()).toEqual([ownName, "waitron.local"]);
    expect(await venueNameLog()).toEqual([]);

    clock.ms = VENUE_NAME_GIVE_WAY_AFTER_MS;
    await askNow(setTimeoutSpy, random);
    expect(network.asks).toBe(3);
    expect(answered()).toEqual([ownName]);
    await vi.waitFor(async () =>
      expect(await venueNameLog()).toEqual([{ level: "info", event: "venue_name.given_way" }]),
    );

    network.heard = "nobody";
    await askNow(setTimeoutSpy, random);
    expect(network.asks).toBe(4);
    expect(answered()).toEqual([ownName, "waitron.local"]);
    await vi.waitFor(async () =>
      expect(await venueNameLog()).toEqual([
        { level: "info", event: "venue_name.given_way" },
        { level: "info", event: "venue_name.taken_back" },
      ]),
    );
  }, 60_000);

  it("a pre-production box that hears another box once and then nobody keeps answering, and starts the window again", async () => {
    const { network, makeSocket } = networkWith("other-box");
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const { random, clock, answered, ownName, venueNameLog } = await startTrading(
      "preproduction",
      makeSocket,
    );
    await vi.waitFor(() => expect(random).toHaveBeenCalledTimes(1), { timeout: 10_000 });
    network.heard = "nobody";
    clock.ms = 10 * VENUE_NAME_GIVE_WAY_AFTER_MS;
    await askNow(setTimeoutSpy, random);
    network.heard = "other-box";
    clock.ms += 1;
    await askNow(setTimeoutSpy, random);
    clock.ms += VENUE_NAME_GIVE_WAY_AFTER_MS - 1;
    await askNow(setTimeoutSpy, random);
    expect(network.asks).toBe(4);
    expect(answered()).toEqual([ownName, "waitron.local"]);
    expect(await venueNameLog()).toEqual([]);
  }, 60_000);

  it("a pre-production box that gave way sends a person on its certificate pages to its own address", async () => {
    const { makeSocket } = networkWith("other-box");
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const { port, random, clock, answered, ownName } = await startTrading(
      "preproduction",
      makeSocket,
      {
        WAITRON_BOX_ADDRESSES: "192.168.77.10",
      },
    );
    await vi.waitFor(() => expect(random).toHaveBeenCalledTimes(1), { timeout: 10_000 });
    clock.ms = VENUE_NAME_GIVE_WAY_AFTER_MS;
    await askNow(setTimeoutSpy, random);
    expect(answered()).toEqual([ownName]);
    const page = async (path: string) =>
      (await fetch(`http://127.0.0.1:${httpPort()}${path}`)).text();
    const trust = await page("/setup/trust");
    expect(
      trust.match(/<p class="continue"><a class="box-button fallback" href="([^"]*)"/)?.[1],
    ).toBe(`http://192.168.77.10:${port}`);
    // The lead for a person adding a spare is for a box in setup mode only.
    expect(trust).not.toContain("Adding a spare");
    const connection = await page("/setup/connection");
    expect(
      connection.match(/id="connection-continue" class="box-button fallback" href="([^"]*)"/)?.[1],
    ).toBe(`http://192.168.77.10:${port}`);
  }, 60_000);

  it("a pre-production box that gave way sends a person on its plain-web landing pages to its own address", async () => {
    const { makeSocket } = networkWith("other-box");
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const { port, landingPort, random, clock, answered, ownName } = await startTrading(
      "preproduction",
      makeSocket,
      { WAITRON_BOX_ADDRESSES: "192.168.77.10" },
      { landing: true },
    );
    await vi.waitFor(() => expect(random).toHaveBeenCalledTimes(1), { timeout: 10_000 });
    clock.ms = VENUE_NAME_GIVE_WAY_AFTER_MS;
    await askNow(setTimeoutSpy, random);
    expect(answered()).toEqual([ownName]);
    const page = async (path: string) =>
      vi.waitFor(async () => (await fetch(`http://127.0.0.1:${landingPort!}${path}`)).text(), {
        timeout: 10_000,
      });
    const trust = await page("/setup/trust");
    expect(
      trust.match(/<p class="continue"><a class="box-button fallback" href="([^"]*)"/)?.[1],
    ).toBe(`https://192.168.77.10:${port}`);
    expect(trust).not.toContain("Adding a spare");
    const connection = await page("/setup/connection");
    expect(
      connection.match(/id="connection-continue" class="box-button fallback" href="([^"]*)"/)?.[1],
    ).toBe(`https://192.168.77.10:${port}`);
  }, 60_000);

  it("a pre-production box's ask timer stops when the server closes", async () => {
    const { makeSocket } = networkWith("nobody");
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    const { random, close, venueNameLog } = await startTrading("preproduction", makeSocket);
    await vi.waitFor(() => expect(random).toHaveBeenCalledTimes(1), { timeout: 10_000 });
    // The watch draws its delay as it sets the next ask's timer, the first set after the draw.
    const drawnAt = random.mock.invocationCallOrder[0]!;
    const scheduled = setTimeoutSpy.mock.invocationCallOrder.findIndex((order) => order > drawnAt);
    expect(setTimeoutSpy.mock.calls[scheduled]![1]).toBe(30_000);
    const timer = setTimeoutSpy.mock.results[scheduled]!.value as ReturnType<typeof setTimeout>;
    expect(clearTimeoutSpy).not.toHaveBeenCalledWith(timer);
    await close();
    expect(clearTimeoutSpy).toHaveBeenCalledWith(timer);
    // A box that answered all along has no change to report.
    expect(await venueNameLog()).toEqual([]);
  }, 60_000);

  it("a pre-production box whose ask failed keeps answering the venue's name", async () => {
    const { network, makeSocket } = networkWith("error");
    const { random, answered, ownName, venueNameLog } = await startTrading(
      "preproduction",
      makeSocket,
    );
    await vi.waitFor(() => expect(random).toHaveBeenCalledTimes(1), { timeout: 10_000 });
    expect(network.asks).toBe(1);
    expect(answered()).toEqual([ownName, "waitron.local"]);
    expect(await venueNameLog()).toEqual([]);
  }, 60_000);

  it("a production box never asks, and answers the venue's name beside another box (control)", async () => {
    const { network, makeSocket } = networkWith("other-box");
    const { answered, ownName } = await startTrading("production", makeSocket);
    // Longer than an ask's two-second limit, so a pre-production box would have finished one.
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    expect(network.asks).toBe(0);
    expect(answered()).toEqual([ownName, "waitron.local"]);
  }, 60_000);
});
