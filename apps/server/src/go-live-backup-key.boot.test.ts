// Who can open a live restaurant's backups, on the real server. The tax agency is
// `testing/go-live-agency.ts`.
import { cpSync } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { loadKeyRing } from "@waitron/credentials";
import { persons, withTransaction, type Database } from "@waitron/db";
import { startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { writeArchiveSettings } from "./archive-settings.js";
import { openingKeyFor } from "./backup-file-key.js";
import { ownArchiveStamp } from "./backup-keys.js";
import { startServer } from "./boot.js";
import { boxHostRequests, type BoxHostRequests } from "./box-host-client.js";
import { currentDiskKeyId } from "./disk-root.js";
import { ALL_MODULES } from "./modules.js";
import { validateArtifactFile } from "./restore.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import * as box from "./testing/go-live-box.js";
import { diskHost } from "./testing/go-live.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";

vi.mock("@waitron/composition", async (original) =>
  (await import("./testing/go-live-agency.js")).withAgency(await original()),
);
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));

const PACK = "/api/backup/recovery-pack";
const at = (path: string) => join(box.root, path);
const during = <T>(read: (db: Database) => Promise<T>) =>
  box.openBox().then(({ venue, close }) => read(venue).finally(close));
const keyId = () => during(currentDiskKeyId);
const signIn = (db: Database) =>
  withTransaction(db, async (tx) => {
    const [person] = await tx.select().from(persons);
    const asked = { personId: person!.id, method: "password" } as const;
    const { token } = await startManagementSession(tx, asked);
    await setFreshManagementSignIn(tx, token);
    return `${MANAGEMENT_COOKIE}=${token}`;
  });

it(
  "live's backups open with practice's pack until live has its own",
  { timeout: 180_000 },
  async () => {
    cpSync(at("practice"), box.stateDir, { recursive: true });
    await mkdir(at("copies"));
    const host = diskHost(box.slot);
    const diskMasterSlot: BoxHostRequests["diskMasterSlot"] = async (slot) => {
      await host.writeDiskMasterSlot(slot);
      return { available: true };
    };
    let cookie = "";
    /** Runs `use` on the box's own server, on an encrypted disk. */
    const served = async <T>(use: () => Promise<T>): Promise<T> => {
      cookie = await during(signIn);
      const env = { ...(await box.boxEnv()), WAITRON_INSTALLATION_ORIGIN: "usb" };
      const requests = { ...boxHostRequests({ socketPath: "/nonexistent/sock" }), diskMasterSlot };
      const deps = { boxHost: synchronisedBoxHost(), boxHostRequests: requests };
      const server = await startServer(env, box.env, deps);
      return use().finally(() => server.close());
    };
    const post = (path: string, body: object) => {
      const headers = { cookie, "Content-Type": "application/json" };
      const asked = { method: "POST", headers, body: JSON.stringify(body) };
      return box.fetched(path, asked, async (got) => ({ got, body: await got.text() }));
    };
    const used = async (masterKey: string) =>
      (await post(`${PACK}/used`, { masterKey })).got.status;
    /** Makes a new recovery pack as the Dashboard does, and gives the key it prints. */
    const newPack = async (more = {}) => {
      const { got } = await post(PACK, { locale: "en", newMasterKey: true, ...more });
      expect(got.status).toBe(200);
      const masterKey = got.headers.get("x-waitron-master-key")!;
      const received = `${PACK}/${got.headers.get("x-waitron-recovery-pack")}/received`;
      expect((await post(received, { masterKey })).got.status).toBe(204);
      return masterKey;
    };
    const pending = async () => {
      const rows = await box.read("/management-api/still-to-do", { headers: { cookie } });
      return (rows as string[]).includes("pack");
    };
    const backups = async (nodeId: string) =>
      (await readdir(at("copies"))).filter((name) => ownArchiveStamp(name, nodeId) !== null);
    const nextBackup = (nodeId: string, seen: string[] = []) =>
      vi.waitFor(async () => {
        const found = (await backups(nodeId)).find((name) => !seen.includes(name));
        expect(found).toBeDefined();
        return at(`copies/${found}`);
      }, 60_000);
    const opens = async (artifactPath: string, masterKey: string) => {
      const recoveryKey = await openingKeyFor({ artifactPath }, masterKey);
      const copy = await validateArtifactFile({
        ...{ artifactPath, masterKey, recoveryKey, stateDir: at("look"), stagingDir: at("look") },
        ...{ migrationsRoot: at("migrations"), modules: ALL_MODULES, environment: "copy" as const },
      });
      await copy.discard();
      return copy.manifest.environment;
    };
    const refused = { code: "promotion.break_glass_invalid" };

    const ring = loadKeyRing(await box.boxEnv());
    const settings = {
      ...{ enabled: true, cloud: false, destinationTimeoutMs: 60_000 },
      destinations: [{ kind: "local-fs" as const, id: "local", dir: at("copies") }],
      schedule: {
        kind: "wall-clock" as const,
        days: "daily" as const,
        at: { hour: 3, minute: 30 },
      },
      retention: { count: 7, days: 30 },
    };
    await during((db) =>
      withTransaction(db, (tx) => writeArchiveSettings(tx, ring, settings, null)),
    );
    const oldKey = await served(() => newPack());
    const oldKeyId = await keyId();
    const { live, slots } = await box.goLive([...host.slots]);
    const { nodeId } = live!;
    host.slots.splice(0, host.slots.length, ...slots);
    expect(slots).toEqual([box.nodeId, nodeId].map((id) => `${id}/${oldKeyId}`));
    await box.entry({
      startServer: async (merged, base, stop) => {
        const server = await startServer(merged, base, { boxHost: synchronisedBoxHost(), ...stop });
        await server.close();
        return server;
      },
    });

    const [early, newKey, later] = await served(async () => {
      const first = await nextBackup(nodeId);
      expect(await opens(first, oldKey)).toBe("production");
      // A Preparation page left open says so when its own pack is downloaded.
      expect(await used(oldKey)).toBe(204);
      expect(await pending()).toBe(true);
      const made = await newPack({ pendingOnly: true });
      expect(await pending()).toBe(true);
      expect(await used(made)).toBe(204);
      expect(await pending()).toBe(false);
      const seen = await backups(nodeId);
      expect((await post("/api/backup/run-now", {})).got.status).toBe(202);
      return [first, made, await nextBackup(nodeId, seen)];
    });
    expect(await opens(later, newKey)).toBe("production");
    await expect(opens(later, oldKey)).rejects.toMatchObject(refused);
    expect(await opens(early, oldKey)).toBe("production");
    await expect(opens(early, newKey)).rejects.toMatchObject(refused);
    expect(host.slots).toEqual([`${nodeId}/${await keyId()}`]);
    expect(await readdir(join(box.stateDir, "disk-root"))).toEqual([await keyId()]);
  },
);
