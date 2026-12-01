// A join approved and collected whose new box stopped before its copy store answered, then was
// reset: the main box's chart still lists that box, and its start-up peer check counts a listed box
// only once it holds a `nodes` row for it (`boot-peer-check.ts`, `deps.joined`).
import { readFile, rename } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadBoxEnv } from "./box-env.js";
import { runEntry } from "./node-entry.js";
import { readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nodes, openVenueDatabase, readNodeMembership } from "@waitron/db";
import { readPairLink } from "@waitron/node-db";
import { withCapturedStdout } from "./testing/boot-harness.js";
import {
  BOOT_MS,
  boundedStart,
  firstRowIn,
  logLines,
  managementHeaders,
  readOutside,
} from "./testing/spare-join-scenario.js";
import type { ServerListing } from "./membership-removal.js";
import { JoinPairs } from "./testing/spare-join-pair.js";

const UNTIMED_MS = 60_000;
// S starts for setup, after its join stopped, after the reset was asked for and after it ran; M
// starts once and twice more.
const RESET_SPARE_TIMEOUT_MS = 7 * BOOT_MS + UNTIMED_MS;

describe("a reset spare and the main box's start", () => {
  const pairs = new JoinPairs();

  beforeAll(() => pairs.open("waitron-join-reset-"));

  afterAll(async () => {
    await pairs.close("reset spare teardown failed");
  });

  it(
    "can restart and reset after its joined certificate install is interrupted",
    async () => {
      const pair = await pairs.start("tls-cut", "preproduction", undefined);
      const tls = join(pair.dirsS.state, "tls");
      const oldKey = join(tls, "ca.key.before-join");
      await rename(join(tls, "ca.key"), oldKey);
      const stopped = await pair.stopJoin("tls/ca.key");
      await rename(oldKey, join(tls, "ca.key"));
      expect(stopped).toEqual({ status: 500, body: { error: { code: "server.internal" } } });
      expect(existsSync(join(tls, "install.json"))).toBe(true);
      const unexpectedRecovery = async () => {
        throw new Error("S started in recovery");
      };
      const starting = runEntry({
        args: [],
        stateDir: pair.dirsS.state,
        venueDir: pair.dirsS.venue,
        baseEnv: pair.envS,
        migrationsRoot: pair.envS.WAITRON_MIGRATIONS_DIR,
        spareBytes: 0,
        loadBoxEnv,
        readRecoveryState,
        writeRecoveryState,
        serveRecovery: unexpectedRecovery,
        serveStartClockWaiting: unexpectedRecovery,
        installShutdownHandlers: () => {},
        scheduleStayedUp: () => {},
        log: () => {},
        startServer: async () => {
          await pair.boxS.start();
          return pair.boxS.server!;
        },
      });
      await boundedStart(starting, "S's start after its certificate install stopped");
      expect(await readFile(join(tls, "ca.crt"), "utf8")).toBe(
        await readFile(join(pair.dirsM.state, "tls", "ca.crt"), "utf8"),
      );
      expect(existsSync(join(tls, "install.json"))).toBe(false);
      await pair.resetStoppedJoin(await pairs.viaNow(pair.dirsS));
      const fresh = await fetch(`${pair.urlS}/setup-api/status`, await pairs.viaNow(pair.dirsS));
      expect(await fresh.json()).toMatchObject({ provisioned: false, needs: ["venue"] });
    },
    RESET_SPARE_TIMEOUT_MS,
  );

  it(
    "a box whose join stopped before its copy store answered, then was reset, does not hold up the main box's start; with a nodes row for it the start waits",
    () =>
      withCapturedStdout(async (log) => {
        const pair = await pairs.start("reset", "preproduction", undefined);
        // The join's last write fails after M approved it and S collected the bundle, before
        // S's restart opens its copy store.
        const stopped = await pair.stopJoin();
        expect(stopped.status, JSON.stringify(stopped.body)).toBe(500);
        expect(stopped.body).toEqual({ error: { code: "server.internal" } });
        await boundedStart(pair.boxS.start(), "S's start after its join stopped");
        const viaS = await pairs.viaNow(pair.dirsS);
        const status = await fetch(`${pair.urlS}/setup-api/status`, viaS);
        const interrupted = (await status.json()) as {
          interruptedAdopt?: { contactUrl?: string };
        };
        expect(interrupted).toMatchObject({
          operation: { kind: "adopt", phase: "venue_committed" },
          interruptedAdopt: { contactUrl: expect.any(String) },
        });
        const contactUrl = interrupted.interruptedAdopt?.contactUrl;
        expect(contactUrl).not.toBe(pair.urlS);

        // M's chart lists S, and M holds no `nodes` row for it.
        const link = await readOutside(pair.dirsM.venue, (store) =>
          readPairLink(store.node, pair.m.nodeId),
        );
        expect(link).not.toBeNull();
        const nodeIdS = link!.peerNodeId;
        const servers = await fetch(`${pair.urlM}/management-api/servers`, {
          ...pair.viaM,
          headers: await managementHeaders(pair.urlM, pair.boxM.origin, pair.viaM),
        });
        expect(servers.status).toBe(200);
        const listing = (await servers.json()) as ServerListing;
        expect(listing.nodes.filter((row) => row.contactUrl === contactUrl)).toMatchObject([
          { nodeId: nodeIdS },
        ]);

        await pair.resetStoppedJoin(viaS);
        const fresh = await fetch(`${pair.urlS}/setup-api/status`, await pairs.viaNow(pair.dirsS));
        expect(fresh.status).toBe(200);
        expect(await fresh.json()).not.toHaveProperty("interruptedAdopt");
        const chart = await readOutside(pair.dirsM.venue, (store) =>
          readNodeMembership(store.venue),
        );
        expect(chart!.body.nodes.map((n) => n.nodeId)).toContain(nodeIdS);
        expect(firstRowIn(pair.dirsM.venue, "select id from nodes where id = ?", nodeIdS)).toBe(
          undefined,
        );

        const startChecksOf = (from: number) =>
          logLines(log.slice(from))
            .filter((line) => line.event === "handover.start_check")
            .map(({ result, peers }) => ({ result, peers }));
        const atRestart = log.length;
        await pair.boxM.restartNow();
        expect(startChecksOf(atRestart)).toEqual([{ result: "proceed", peers: [] }]);
        const node = await fetch(`${pair.urlM}/api/node`, pair.viaM);
        expect(await node.json()).toMatchObject({ acceptingSales: true });

        // Control: the same start with a `nodes` row for S counts S, which answers as a reset box
        // does, and waits.
        await pair.boxM.stopForRestart();
        const store = await openVenueDatabase(pair.dirsM.venue);
        try {
          await store.venue
            .insert(nodes)
            .values({ id: nodeIdS, name: "Spare", publicKey: link!.peerPublicKey });
        } finally {
          await store.close();
        }
        const atControl = log.length;
        await boundedStart(pair.boxM.start(), "M's start with a nodes row for S");
        const control = startChecksOf(atControl);
        expect(control).toMatchObject([
          { result: "wait", peers: [{ nodeId: nodeIdS, answer: "S", counted: true }] },
        ]);
      }),
    RESET_SPARE_TIMEOUT_MS,
  );
});
