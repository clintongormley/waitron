import { dashboardSessions } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { openFreshManagementSession } from "@waitron/identity/test/fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import * as store from "@waitron/store";
import type { Hono } from "hono";
import { once } from "node:events";
import { Socket } from "node:net";
import { PassThrough } from "node:stream";
import { TLSSocket } from "node:tls";
import { expect, it, onTestFinished, vi } from "vitest";
import { RECOVERY_FILES, unpackStateFiles } from "./state-secrets.js";
import {
  ephemeralServerFixture,
  untilBoxAnswers,
  withTradingBootServer,
} from "./testing/ephemeral-server-fixture.js";
import { mintMasterKey } from "./testing/master-key.js";
import { holdRecoveryKey, HELD_MASTER_KEY, HELD_MASTER_KEY_TEXT } from "./testing/recovery-key.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { setupVenue } from "./testing/venue-fixtures.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { startServer, httpPort } = ephemeralServerFixture();
const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it("a started box prepares the backup file, announces it, deletes it once it takes a new master key, and stops making one to shut down", async () => {
  const { cfg } = await setupVenue(suite.db);
  await mintMasterKey(suite.db, { bytes: HELD_MASTER_KEY });
  const { token } = await openFreshManagementSession(suite.db, "admin");
  // Shut down this box asks for a sign-in by password.
  await suite.db.update(dashboardSessions).set({ proofMethod: "password" });
  const socket = new TLSSocket(new Socket());
  onTestFinished(() => void socket.destroy());
  let app!: Hono;
  let stateDir!: string;
  const send = (path: string, method = "GET", body?: unknown) =>
    app.request(
      `https://box.example${path}`,
      {
        method,
        headers: {
          cookie: `waitron_management_session=${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      },
      { incoming: { socket } },
    );
  const view = async () => (await send("/api/backup/download")).json() as Promise<unknown>;

  await withTradingBootServer(
    {
      db: suite.db,
      nodeId: cfg.nodeId,
      scratchPrefix: "boot-backup-download-",
      httpPort,
      start: async (env) => {
        stateDir = env.WAITRON_STATE_DIR!;
        const server = await startServer(env, env, {
          boxHost: synchronisedBoxHost(),
          observeApp: (observed) => void (app = observed),
        });
        const recovery = RECOVERY_FILES.map((file) => [file, "Synthetic recovery fixture"]);
        await unpackStateFiles(Object.fromEntries(recovery), stateDir);
        return server;
      },
    },
    async () => {
      await untilBoxAnswers(async () => expect(await view()).toMatchObject({ cause: "no_key" }));
      await send("/api/backup/rotate", "POST", { masterKey: HELD_MASTER_KEY_TEXT });
      await untilBoxAnswers(async () => expect(await view()).toEqual({ status: "idle" }));
      const resources = encodeURIComponent(JSON.stringify([{ type: "backup_download" }]));
      const listen = async () => {
        const events = await send(`/management-api/events?resources=${resources}`);
        expect(events.status).toBe(200);
        return events;
      };
      const events = await listen();
      expect((await send("/api/backup/download", "POST")).status).toBe(202);
      await untilBoxAnswers(async () => expect(await view()).toMatchObject({ status: "ready" }));
      const announced = '"type":"backup_download"';
      const hears = async (events: Response) => {
        let heard = "";
        for await (const part of events.body!) {
          heard += Buffer.from(part).toString();
          if (heard.includes(announced)) break;
        }
        expect(heard).toContain(announced);
      };
      await hears(events);

      const { id } = (await view()) as { id: string };
      const open = await listen();
      const saved = await app.request(
        `https://box.example/api/backup/download/${id}/file`,
        { headers: { cookie: `waitron_management_session=${token}` } },
        { incoming: { socket }, outgoing: new PassThrough() },
      );
      expect(saved.status).toBe(200);
      await hears(open);
      await saved.body!.cancel();
      expect(await view()).toMatchObject({ status: "ready", fileRequestedByYou: true });

      const makePack = async () => {
        const made = await send("/api/backup/recovery-pack", "POST", {
          locale: "en",
          newMasterKey: true,
        });
        expect(made.status).toBe(200);
        await made.arrayBuffer();
        return made.headers;
      };
      const takeKey = async (pack: Headers) => {
        const path = `/api/backup/recovery-pack/${pack.get("x-waitron-recovery-pack")}/received`;
        const masterKey = pack.get("x-waitron-master-key");
        expect((await send(path, "POST", { masterKey })).ok).toBe(true);
      };
      const pack = await makePack();
      expect(await view()).toMatchObject({ status: "ready" });
      await takeKey(pack);
      expect(await view()).toEqual({ status: "idle" });

      await holdRecoveryKey(stateDir);
      await send("/api/backup/download", "POST");
      await untilBoxAnswers(async () => expect(await view()).toMatchObject({ cause: "older_key" }));
      await takeKey(await makePack());
      await untilBoxAnswers(async () => expect(await view()).toEqual({ status: "idle" }));

      let copying!: () => void;
      const started = new Promise<void>((resolve) => (copying = resolve));
      vi.spyOn(store, "archiveInWorker").mockImplementationOnce(async (_from, _to, signal) => {
        copying();
        await once(signal!, "abort");
        throw signal!.reason;
      });
      await send("/api/backup/download", "POST");
      await started;
      expect((await send("/api/box/shutdown", "POST")).status).toBe(202);
      await untilBoxAnswers(async () =>
        expect(await view()).toMatchObject({ status: "refused", cause: "unknown" }),
      );
    },
  );
}, 60_000);
