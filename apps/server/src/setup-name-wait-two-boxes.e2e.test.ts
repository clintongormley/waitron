import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { PublicFirstSetupState } from "@waitron/provisioning";
import { startServer } from "./boot.js";
import {
  copyMigrationsRoot,
  freshVenue,
  httpsVia,
  provisionVenueBody,
} from "./testing/boot-harness.js";
import { createHourTestClock } from "./testing/hour-test-clock.js";
import {
  retainHttpListener,
  startWithRetainedListeners,
} from "./testing/retained-http-listener.js";

vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));
// The device pressing Provision is not the box: a loopback request's clock would not count.
vi.mock("./request-from-box.js", async (original) => ({
  ...(await original<typeof import("./request-from-box.js")>()),
  requestFromBox: () => false,
}));

const START = Date.parse("2026-12-24T10:00:00Z");
const module = "fiscal-verifactu";
/** Every fifth second of a minute, for two servers starting on it. */
const SECONDS = Array.from({ length: 12 }, (_, i) => i * 5);
let root: string;
let template: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "setup-name-wait-"));
  await mkdir(join(root, "page"));
  await writeFile(join(root, "page", "index.html"), "<title>setup</title>");
  await copyMigrationsRoot(join(root, "migrations"));
  const venue = await freshVenue();
  await venue.store.close();
  template = venue.directory;
}, 120_000);
afterAll(async () => {
  if (root !== undefined) await rm(root, { recursive: true, force: true });
  if (template !== undefined) await rm(template, { recursive: true, force: true });
});

/** One server in setup mode, whose own clock is `off` from the true time `at`. */
async function box(at: number, off = 0) {
  const directory = await mkdtemp(join(root, "box-"));
  const stateDir = join(directory, "state");
  await cp(template, join(directory, "venue"), { recursive: true });
  const clock = createHourTestClock(at + off);
  const boot = async () => {
    const retained = await retainHttpListener();
    const server = await startWithRetainedListeners([retained], () =>
      startServer(
        {
          WAITRON_VENUE_DIR: join(directory, "venue"),
          WAITRON_HTTP_PORT: String(retained.port),
          WAITRON_MIGRATIONS_DIR: join(root, "migrations"),
          WAITRON_STATE_DIR: stateDir,
          WAITRON_ENV: "preproduction",
          WAITRON_HTTP_LANDING_PORT: "0",
          WAITRON_SETUP_APP_DIR: join(root, "page"),
        },
        {},
        { testClock: clock },
      ),
    );
    return { server, base: `https://127.0.0.1:${retained.port}` };
  };
  let running = await boot();
  const tls = httpsVia(await readFile(join(stateDir, "tls", "ca.crt")));
  let owner: { state: PublicFirstSetupState; capability: string } | undefined;
  const get = async (path: string) => {
    const response = await fetch(`${running.base}${path}`, tls.via);
    await response.arrayBuffer();
    expect(response.status, path).toBe(200);
    return response;
  };
  const send = async (path: string, body?: unknown) => {
    const response = await fetch(`${running.base}/setup-api/first-setup/${path}`, {
      ...tls.via,
      headers: {
        "Content-Type": "application/json",
        ...(owner && {
          "X-Waitron-Setup-Owner": owner.capability,
          "X-Waitron-Setup-Attempt": owner.state.attemptId,
          "X-Waitron-Setup-Revision": String(owner.state.revision),
          "X-Waitron-Setup-Generation": String(owner.state.ownerGeneration),
        }),
      },
      ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
    });
    const value = (await response.json()) as {
      state?: PublicFirstSetupState;
      capability?: string;
      preparation?: { id: string; status: string; targetMs: number; remainingMs: number };
      modules: {
        module: string;
        request: { input: { allocation: { installationIdentity: string } } };
      }[];
    };
    expect(response.status, JSON.stringify(value)).toBe(200);
    if (value.state)
      owner = { state: value.state, capability: value.capability ?? owner!.capability };
    return value;
  };
  /** Provision, confirmed from a device showing the true time: a countdown, or nothing once chosen. */
  const ask = async () => {
    if (owner === undefined) await send("claim", { venue: provisionVenueBody("60000013M") });
    const challenge = await send("preparation", {
      module,
      proposal: { action: "clock-challenge" },
    });
    const compared = await send("preparation", {
      module,
      proposal: {
        action: "compare-clocks",
        browser: { challengeId: challenge.preparation!.id, instantMs: clock.wall() - off },
      },
    });
    const proposal = { comparisonId: compared.preparation!.id, confirmed: true };
    return (await send("candidates", { module, proposal })).preparation;
  };
  return {
    clock,
    get,
    ask,
    open: () => get("/setup-api/discovery"),
    /** Presses, and waits as long as each countdown says: the code, and the seconds waited. */
    async press(move: (ms: number) => void = clock.advance) {
      let waited = 0;
      for (let answer; (answer = await ask()) !== undefined;) {
        expect(answer.status).toBe("waiting");
        waited += answer.remainingMs / 1000;
        move(answer.remainingMs);
      }
      const chosen = (await send("request")).modules.find((entry) => entry.module === module)!;
      return { code: chosen.request.input.allocation.installationIdentity, waited };
    },
    async restart() {
      await running.server.close();
      running = await boot();
    },
    async close() {
      await tls.close();
      await running.server.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}
type Box = Awaited<ReturnType<typeof box>>;

/** One box started five seconds into a minute, where a full wait is 115 seconds. */
async function alone<T>(run: (b: Box) => Promise<T>): Promise<T> {
  const b = await box(START + 5_000);
  try {
    return await run(b);
  } finally {
    await b.close();
  }
}

it("asks no wait of a person who opened the page 200 seconds ago, however often the health check asks", async () => {
  await alone(async (b) => {
    await b.open();
    for (let i = 0; i < 20; i++) {
      b.clock.advance(10_000);
      await b.get("/setup-api/status");
    }
    await b.get("/setup-api/first-setup/status");
    expect((await b.press()).waited).toBe(0);
  });
}, 60_000);

it.each<[string, number, (b: Box) => Promise<unknown>]>([
  ["the page is opened again", 95, (b) => b.open()],
  ["only the page's own address is asked for again", 95, (b) => b.get("/")],
  ["the server restarts and the page is not opened again", 95, (b) => b.restart()],
])(
  "waits in full when %s after 200 seconds",
  async (_name, seconds, then) => {
    await alone(async (b) => {
      await b.open();
      b.clock.advance(200_000);
      await then(b);
      expect((await b.press()).waited).toBe(seconds);
    });
  },
  60_000,
);

it.each<[string, number, (b: Box) => Promise<unknown>]>([
  ["opening the page again moves its end a minute later", 60, (b) => b.open()],
  ["asking again without opening the page keeps its end", 0, async () => {}],
  ["a server restart starts it again", 60, (b) => b.restart()],
])(
  "a minute into a countdown, %s",
  async (_name, moved, then) => {
    await alone(async (b) => {
      await b.open();
      const first = (await b.ask())!;
      b.clock.advance(60_000);
      await then(b);
      expect(((await b.ask())!.targetMs - first.targetMs) / 1000).toBe(moved);
    });
  },
  60_000,
);

it.each(["/", "/setup-api/discovery"])(
  "answers GET %s with no-store",
  async (path) => {
    await alone(async (b) => {
      expect((await b.get(path)).headers.get("Cache-Control")).toBe("no-store");
    });
  },
  60_000,
);

/** Counts the starting seconds at which boxes A and B, one tax ID, end with the same code. */
async function matches(
  offs: readonly [number, number],
  run: (a: Box, b: Box, move: (ms: number) => void) => Promise<[string, string]>,
) {
  let same = 0;
  for (const second of SECONDS) {
    const a = await box(START + second * 1000, offs[0]);
    try {
      const b = await box(START + second * 1000, offs[1]);
      try {
        const [first, next] = await run(a, b, (ms) => {
          a.clock.advance(ms);
          b.clock.advance(ms);
        });
        if (first === next) same++;
      } finally {
        await b.close();
      }
    } finally {
      await a.close();
    }
  }
  return same;
}

it.each([
  ["right", 0, 0],
  ["30 seconds wrong each way", 30_000, -30_000],
])(
  "a page opened long ago and again after another box got its code takes another code, clocks %s",
  async (_name, offA, offB) => {
    expect(
      await matches([offA, offB], async (a, b, move) => {
        await b.open();
        move(600_000);
        await a.open();
        move(200_000);
        const first = await a.press(move);
        move(27_000);
        await b.open();
        move(3_000);
        return [first.code, (await b.press(move)).code];
      }),
    ).toBe(0);
  },
  120_000,
);

it("a countdown left behind, reloaded after another box got its code, then restarted, takes another code", async () => {
  expect(
    await matches([0, 0], async (a, b, move) => {
      await a.open();
      await b.open();
      await b.ask();
      move(155_000);
      const first = await a.press(move);
      await b.open();
      await b.restart();
      move(5_000);
      return [first.code, (await b.press(move)).code];
    }),
  ).toBe(0);
}, 120_000);

it.each([0, 20, 50])(
  "a countdown left behind and taken up after a reload takes another code than a box that pressed %i seconds after its end",
  async (afterEnd) => {
    expect(
      await matches([0, 0], async (a, b, move) => {
        await a.open();
        move(200_000);
        await b.open();
        move(20_000);
        move((await b.ask())!.remainingMs + afterEnd * 1000);
        const first = await a.press(move);
        move(5_000);
        await b.open();
        return [first.code, (await b.press(move)).code];
      }),
    ).toBe(0);
  },
  120_000,
);
