import { setAsideStateFolders } from "@waitron/provisioning";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { Agent } from "undici";
import { ensureBoxSecrets } from "./box-secrets.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hourFirstFiscalFixture } from "../test/hour-first-fiscal.js";
import { createFakeTimersHourClock } from "./testing/hour-test-clock.js";
import {
  childProcess,
  entryWorkspaces,
  expectRestartExit,
  ready,
} from "../test/first-fiscal-hour-entry.js";
import { useBuiltServer } from "./testing/built-server.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
vi.mock("@waitron/fiscal-verifactu/src/hour-clock-time-service.js", () => ({
  observeTimeServiceHourClock: async () => ({
    source: "internet",
    result: "usable",
    instantMs: Date.now(),
    uncertaintyMs: 500,
    wallStartedMs: Date.now(),
    wallFinishedMs: Date.now(),
    monotonicStartedMs: performance.now(),
    monotonicFinishedMs: performance.now(),
  }),
}));
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));

const fixture = entryWorkspaces();
const built = useBuiltServer(["src/bin.ts", "src/node-entry.ts"]);

it.each(["src/bin.ts", "src/node-entry.ts"])(
  "%s refuses the retired routes, sets waiting restore and reset requests aside and starts fresh in the same folders",
  async (script) => {
    const f = await fixture();
    vi.useFakeTimers({ toFake: ["Date", "performance"] });
    vi.setSystemTime("2026-10-16T11:40:00Z");
    try {
      await hourFirstFiscalFixture({
        clock: createFakeTimersHourClock(),
        database: () => suite.db,
        workspace: f,
      });
    } finally {
      vi.useRealTimers();
    }
    await ensureBoxSecrets({
      stateDir: f.stateDir,
      hostnames: ["localhost", "waitron.local"],
      now: () => new Date(),
      listIpv4: () => ["127.0.0.1"],
    });
    const ca = await readFile(join(f.stateDir, "tls", "ca.crt"));
    let agent = new Agent({ connect: { ca } });
    let agentClosed = false;
    const closeAgent = async () => {
      if (agentClosed) return;
      agentClosed = true;
      await agent.close();
    };
    let child = await childProcess(built(script), f.env);
    let origin = `https://127.0.0.1:${child.port}`;
    try {
      const reply = await ready(child, origin, agent);
      expect(reply).toEqual({ claimed: true, resolution: true, mayHaveSales: false });
      const get = (path: string) => fetch(`${origin}${path}`, { dispatcher: agent } as RequestInit);
      const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
        fetch(`${origin}${path}`, {
          dispatcher: agent,
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: origin, ...headers },
          body: JSON.stringify(body),
        } as RequestInit);
      await mkdir(join(f.stateDir, "flows/restore"), { recursive: true });
      await writeFile(
        join(f.stateDir, "flows/restore/record.json"),
        "retired restore must not run",
      );
      await writeFile(join(f.stateDir, "reset-request.json"), "retired reset must not run");
      const fresh = await (await get("/setup-api/first-setup/resolution")).json();
      const ids = {
        inspectionId: fresh.inspectionId,
        revision: fresh.revision,
        ownerGeneration: fresh.ownerGeneration,
      };
      for (const action of ["start-again", "start-again/summary"]) {
        expect((await post("/setup-api/first-setup/resolution/" + action, ids)).status).toBe(404);
      }
      expect(await readFile(join(f.stateDir, "flows/restore/record.json"), "utf8")).toBe(
        "retired restore must not run",
      );
      expect(await readFile(join(f.stateDir, "reset-request.json"), "utf8")).toBe(
        "retired reset must not run",
      );
      const selected = await post("/setup-api/first-setup/resolution/recover", {
        ...ids,
        mayHaveSales: false,
        confirmed: true,
      });
      expect(selected.status, await selected.clone().text()).toBe(200);
      expect(await selected.json()).toEqual({ restarting: true });
      await closeAgent();
      await expectRestartExit(child);
      child = await childProcess(built(script), f.env);
      origin = `https://127.0.0.1:${child.port}`;
      agent = new Agent({ connect: { ca } });
      agentClosed = false;
      expect(await ready(child, origin, agent)).toEqual({ claimed: false });
      const [saved] = await setAsideStateFolders(f.stateDir);
      expect(await readFile(join(saved!, "flows/restore/record.json"), "utf8")).toBe(
        "retired restore must not run",
      );
      expect(await readFile(join(saved!, "reset-request.json"), "utf8")).toBe(
        "retired reset must not run",
      );
      expect((await stat(join(f.venueDir, "venue.db"))).size).toBeGreaterThan(0);
      expect(await readFile(join(f.stateDir, "tls", "ca.crt"))).toEqual(ca);
      await expect(stat(join(f.stateDir, "flows/setup/record.json"))).rejects.toMatchObject({
        code: "ENOENT",
      });
    } finally {
      await child.stop();
      await closeAgent();
    }
  },
  300_000,
);
