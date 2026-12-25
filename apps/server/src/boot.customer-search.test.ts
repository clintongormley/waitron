import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setImmediate as nextTurn } from "node:timers/promises";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { withTransaction } from "@waitron/db";
import { seedDevice } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, loginWithPin, startManagementSession } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { seedModuleSettings } from "../test/module-settings.js";
import type { CustomerSearchList } from "./customer-search-list.js";
import { copyMigrationsRoot, tradingBootEnv } from "./testing/boot-trading-fixture.js";
import { addGuest, moment } from "./testing/customer-search.js";
import { deviceCookieForTest } from "./testing/enrol.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { freePorts } from "./testing/free-ports.js";
import { setupVenue } from "./testing/venue-fixtures.js";
import { SESSION_COOKIE } from "./till-session.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const seen = vi.hoisted(() => ({
  lists: [] as CustomerSearchList[],
  opened: [] as DatabaseSync[],
  pause: (): Promise<unknown> => Promise.resolve(),
}));
vi.mock("./customer-search-list.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./customer-search-list.js")>();
  return {
    ...actual,
    createCustomerSearchList: (deps: Parameters<typeof actual.createCustomerSearchList>[0]) => {
      const list = actual.createCustomerSearchList({
        ...deps,
        open: () => {
          const memory = new DatabaseSync(":memory:");
          seen.opened.push(memory);
          return memory;
        },
        pause: () => seen.pause(),
      });
      seen.lists.push(list);
      return list;
    },
  };
});

const { beforeServerStarts, startServer, httpPort } = ephemeralServerFixture();
const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let scratch: string;

beforeEach(async () => {
  seen.lists.length = 0;
  seen.opened.length = 0;
  scratch = await mkdtemp(join(tmpdir(), "waitron-boot-customer-search-"));
});
afterEach(() => rm(scratch, { recursive: true, force: true }));

/** A server whose list is held in its build, the till's cookie on it, and the way to let it go on. */
async function startedWhileBuilding() {
  const reached = moment();
  const goOn = moment();
  seen.pause = async () => {
    reached.come();
    await goOn.reached;
    await nextTurn();
  };
  beforeServerStarts();
  const venue = await setupVenue(suite.db);
  const guest = await withTransaction(suite.db, (tx) => addGuest(tx, "Marta Ruiz"));
  const [person] = await seedPersons(suite.db, {
    displayName: "Anna",
    pinHash: hashPin("5555"),
    role: "staff",
  });
  const { deviceId } = await seedDevice(suite.db, { capabilities: ["take-orders"] });
  const { token } = await withTransaction(suite.db, (tx) =>
    loginWithPin(tx, { deviceId, personId: person!.id, pin: "5555" }),
  );
  const [admin] = await seedPersons(suite.db, { displayName: "Sophia", role: "admin" });
  const session = await withTransaction(suite.db, (tx) =>
    startManagementSession(tx, { method: "password", personId: admin!.id }),
  );
  const dashboard = `${MANAGEMENT_COOKIE}=${session.token}`;
  const cookie = `${SESSION_COOKIE}=${token}; ${await deviceCookieForTest(suite.db, deviceId)}`;
  const [port] = await freePorts(1);
  const migrationsRoot = join(scratch, "migrations");
  await copyMigrationsRoot(migrationsRoot);
  await seedModuleSettings(suite.db, { "fiscal-none": false });
  const env = {
    ...tradingBootEnv(suite.db, scratch, venue.cfg.nodeId, migrationsRoot),
    WAITRON_HTTP_PORT: String(port),
    WAITRON_MANAGEMENT_ORIGIN: "https://dashboard.example",
    WAITRON_CLOUD_ORIGIN: "https://cloud.example",
  };
  const server = await startServer(env, env);
  return { server, cookie, dashboard, guest, reached: reached.reached, goOn };
}

it("answers the till before the list is ready", async () => {
  const { server, cookie, guest, reached, goOn } = await startedWhileBuilding();
  try {
    expect(seen.lists).toHaveLength(1);
    await reached;
    const answer = await fetch(`http://127.0.0.1:${httpPort()}/api/transactions?q=marta`, {
      headers: { cookie },
    });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({ rows: [] });
    expect(seen.lists[0]!.state()).toBe("preparing");
    goOn.come();
    await vi.waitFor(() => expect(seen.lists[0]!.state()).toBe("ready"), { timeout: 10_000 });
    expect((await seen.lists[0]!.find("marta"))?.withoutAmount).toEqual([guest]);
    const found = await fetch(
      `http://127.0.0.1:${httpPort()}/api/transactions?q=marta&preset=unchosen`,
      { headers: { cookie } },
    );
    // Every date, as only an answer from the list gives.
    expect(await found.json()).toMatchObject({ dates: null });
  } finally {
    goOn.come();
    await server.close();
  }
});

it("Find a customer says the list is being prepared, and answers from it once it is ready", async () => {
  const { server, dashboard, guest, reached, goOn } = await startedWhileBuilding();
  const find = async () => {
    const answer = await fetch(`http://127.0.0.1:${httpPort()}/management-api/customers/find`, {
      method: "POST",
      headers: { cookie: dashboard, "content-type": "application/json" },
      body: JSON.stringify({ text: "marta" }),
    });
    expect(answer.status).toBe(200);
    return answer.json();
  };
  try {
    await reached;
    expect(await find()).toEqual({ state: "preparing" });
    goOn.come();
    await vi.waitFor(() => expect(seen.lists[0]!.state()).toBe("ready"), { timeout: 10_000 });
    expect(await find()).toMatchObject({ state: "ready", rows: [{ id: guest }] });
  } finally {
    goOn.come();
    await server.close();
  }
});

it("closing the box during the build ends it", async () => {
  const { server, reached, goOn } = await startedWhileBuilding();
  let closed: Promise<void> | undefined;
  try {
    expect(seen.lists).toHaveLength(1);
    await reached;
    expect(seen.opened.map(({ isOpen }) => isOpen)).toEqual([true]);
  } finally {
    closed = server.close();
    goOn.come();
    await closed;
  }
  expect(seen.opened.map(({ isOpen }) => isOpen)).toEqual([false]);
  expect(seen.lists[0]!.state()).toBe("preparing");
});
