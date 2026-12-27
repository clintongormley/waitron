import { getRequestListener } from "@hono/node-server";
import { activityLog, dashboardSessions, outgoingMail, withTransaction } from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loginManager } from "@waitron/identity";
import {
  openFreshManagementSession,
  openManagementSession,
  seedManager,
  TOTP_KEY_RING,
} from "@waitron/identity/test/fixtures.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { mintMtlsMaterial } from "@waitron/server-kit/testing/mtls.js";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { mkdtemp, rm, truncate, writeFile, type FileHandle } from "node:fs/promises";
import { createServer } from "node:https";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { mountBackupDownloadApi } from "./backup-download-api.js";
import { createBackupDownload } from "./backup-download.js";
import { createStaffApp } from "./cloud-remote.js";
import { backupKeyEnv } from "./testing/backup-key.js";
import { BACKUP_NODE_ID } from "./testing/backup-node.js";
import { httpsVia } from "./testing/boot-harness.js";
import { mintMasterKey } from "./testing/master-key.js";
import { HELD_BACKUP_KEY, HELD_MASTER_KEY } from "./testing/recovery-key.js";
import { retainHttpListener } from "./testing/retained-http-listener.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const tls = mintMtlsMaterial();
const PATH = "/api/backup/download";
/** More than the connection's own buffers hold, so an unread save stays under way. */
const BYTES = 32 * 1024 * 1024;

type Person = { personId: string; token: string };
let ann: Person;
let bertha: Person;

beforeEach(async () => {
  await seedVenue(suite.db);
  await mintMasterKey(suite.db, { bytes: HELD_MASTER_KEY });
  ann = await openFreshManagementSession(suite.db, "admin");
  bertha = await openFreshManagementSession(suite.db, "admin");
});

/** The box behind its HTTPS listener; `remote` puts the address used from outside in front. */
async function box(options: { remote?: boolean } = {}) {
  const stateDir = await mkdtemp(join(tmpdir(), "waitron-bdl-api-"));
  onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
  const [log, changed] = [vi.fn(), vi.fn()];
  const role = { isPrimary: true };
  const venue = { db: suite.db, nodeId: BACKUP_NODE_ID, now: () => new Date() };
  const download = await createBackupDownload({
    supervisor: {
      captureDownload: async ({ downloadPath }) => {
        await writeFile(downloadPath, "the backup");
        await truncate(downloadPath, BYTES);
        return "made";
      },
      current: () => ({}),
    },
    ...venue,
    stateDir,
    readBoxEnv: async () => backupKeyEnv(HELD_BACKUP_KEY),
    changed: () => {},
    wake: () => {},
    log,
  });
  const handles: FileHandle[] = [];
  const open = download.open.bind(download);
  vi.spyOn(download, "open").mockImplementation(async (id) => {
    const opened = await open(id);
    if (opened !== null) handles.push(opened.handle);
    return opened;
  });
  const app = new Hono();
  const isPrimary = () => role.isPrimary;
  mountBackupDownloadApi(app, { ...venue, download, isPrimary, changed }, log);
  let base = "";
  const served = options.remote ? createStaffApp(app, async () => base) : app;
  const server = createServer(
    { key: tls.serverKeyPem, cert: tls.serverCertPem },
    getRequestListener(served.fetch),
  );
  const held = await retainHttpListener("127.0.0.1", server);
  base = `https://127.0.0.1:${held.port}`;
  const { via, close } = httpsVia(tls.caPem);
  onTestFinished(async () => {
    await close();
    server.closeAllConnections();
    await held.close();
  });
  const send = (person: Person, method: string, path = "", init: RequestInit = {}) =>
    fetch(`${base}${PATH}${path}`, {
      ...via,
      ...init,
      method,
      headers: { ...cookie(person), ...init.headers },
    });
  const socket = new TLSSocket(new Socket());
  onTestFinished(() => void socket.destroy());
  /** Put straight to the app, over HTTPS unless `env` says otherwise. */
  const direct = (path: string, init: RequestInit, env: object = { incoming: { socket } }) =>
    app.request(`https://box.test${PATH}${path}`, init, env);
  const make = () => download.job().pass({ now: new Date(), signal: new AbortController().signal });
  const ready = async () => {
    const { id } = (await (await send(ann, "POST")).json()) as { id: string };
    await make();
    return { id, file: `/${id}/file` };
  };
  /** Whether the ready file is shown to `person` as one they requested. */
  const requested = async (person: Person) =>
    ((await (await send(person, "GET")).json()) as { fileRequestedByYou: unknown })
      .fileRequestedByYou;
  const made = { download, handles, make, ready, requested };
  return { ...made, changed, direct, log, role, send, socket, stateDir };
}

const cookie = (person: Person) => ({ cookie: `waitron_management_session=${person.token}` });
const answer = async (sent: Response | Promise<Response>) => {
  const response = await sent;
  return [response.status, (await response.json()) as unknown];
};
const refusal = (status: number, code: string) => [
  status,
  { error: expect.objectContaining({ code }) as unknown },
];
const size = async (response: Response) => (await response.arrayBuffer()).byteLength;
/** The records of a downloaded backup are exactly one by each of `savers`, in that order. */
async function expectSavesBy(...savers: Person[]) {
  const kind = "backup.downloaded";
  const saves = await suite.db.select().from(activityLog).where(eq(activityLog.kind, kind));
  expect(saves.map(({ subjectId, personId, data }) => ({ subjectId, personId, data }))).toEqual(
    savers.map(({ personId }) => ({
      subjectId: BACKUP_NODE_ID,
      personId,
      data: { bytes: BYTES },
    })),
  );
}
const signedInMinutesAgo = (minutes: number) =>
  suite.db
    .update(dashboardSessions)
    .set({ provedAt: new Date(Date.now() - minutes * 60_000).toISOString() });

it.each([
  ["on the venue's network", false],
  ["through the address used from outside", true],
])("prepares, cancels, saves and deletes the file %s", async (_where, remote) => {
  const { send, make, stateDir, log, handles } = await box({ remote });
  if (remote) await suite.db.update(dashboardSessions).set({ outsideAddress: "127.0.0.1" });
  const idle = await send(ann, "GET");
  expect(idle.headers.get("cache-control")).toBe("no-store");
  expect(await idle.json()).toEqual({ status: "idle" });

  const unwanted = (await (await send(ann, "POST")).json()) as { id: string };
  expect((await send(ann, "POST", "/another/cancel")).status).toBe(404);
  const cancelled = await answer(send(bertha, "POST", `/${unwanted.id}/cancel`));
  expect(cancelled).toEqual([200, { status: "idle" }]);

  const prepared = await answer(send(ann, "POST"));
  const making = prepared[1] as { id: string };
  expect(prepared).toEqual([202, { status: "making", id: expect.any(String), askedByYou: true }]);
  expect(await (await send(bertha, "POST")).json()).toEqual({ ...making, askedByYou: false });
  await make();
  const view = (await (await send(bertha, "GET")).json()) as { name: string };
  expect(view).toEqual({
    status: "ready",
    id: making.id,
    askedByYou: false,
    name: expect.stringMatching(/\.enc$/),
    bytes: BYTES,
    until: expect.any(String),
    fileRequestedByYou: false,
  });

  await signedInMinutesAgo(60);
  const saved = await send(ann, "GET", `/${making.id}/file`);
  expect(saved.status).toBe(200);
  expect(Object.fromEntries(saved.headers)).toMatchObject({
    "content-type": "application/octet-stream",
    "content-disposition": `attachment; filename="${view.name}"`,
    "content-length": String(BYTES),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  const bytes = Buffer.from(await saved.arrayBuffer());
  expect(bytes.byteLength).toBe(BYTES);
  expect(bytes.subarray(0, 10).toString()).toBe("the backup");
  await vi.waitFor(() => expect(handles.map((handle) => handle.fd)).toEqual([-1]));

  const deleted = await answer(send(ann, "DELETE", `/${making.id}`));
  expect(deleted).toEqual([200, { status: "idle" }]);
  for (const [method, path] of [
    ["GET", `/${making.id}/file`],
    ["DELETE", `/${making.id}`],
    ["POST", `/${making.id}/cancel`],
  ] as const)
    expect(await answer(send(ann, method, path))).toEqual(refusal(404, "backup.download_missing"));
  for (const secret of [stateDir, view.name])
    expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
});

it("serves only the requested bytes of the same ready backup", async () => {
  const { send, ready, requested, handles } = await box();
  const { id, file } = await ready();
  const part = (range: string, tag = '"' + id + '"') =>
    send(ann, "GET", file, { headers: { range, "if-range": tag } });
  const past = await part(`bytes=${BYTES}-`);
  expect(past.status).toBe(416);
  expect(past.headers.get("content-range")).toBe(`bytes */${BYTES}`);
  expect.soft(handles.map((handle) => handle.fd)).toEqual([-1]);
  expect(await requested(ann)).toBe(false);
  const piece = await send(ann, "GET", file, { headers: { range: "bytes=4-9" } });
  expect(piece.status).toBe(206);
  expect(Object.fromEntries(piece.headers)).toMatchObject({
    "content-length": "6",
    "content-range": `bytes 4-9/${BYTES}`,
  });
  expect(await piece.text()).toBe("backup");
  const last = await part(`bytes=${BYTES - 1}-${BYTES}`);
  expect.soft(last.headers.get("content-length")).toBe("1");
  await last.body?.cancel();
  const multiple = await part("bytes=0-1,3-4");
  expect.soft(multiple.status).toBe(200);
  await multiple.body?.cancel();
  const manager = await openManagementSession(suite.db, "manager");
  expect((await send(manager, "GET", file, { headers: { range: "bytes=4-" } })).status).toBe(403);
  const replaced = await part("bytes=4-", '"other"');
  expect(replaced.status).toBe(200);
  expect(await size(replaced)).toBe(BYTES);
  await send(ann, "DELETE", `/${id}`);
  expect((await part("bytes=4-")).status).toBe(404);
});

it("prepares only within 15 minutes of a sign-in, by password or by passkey, which reading the state does not keep alive", async () => {
  const { send, download } = await box();
  const seen = new Date(Date.now() - 60_000).toISOString();
  await suite.db.update(dashboardSessions).set({ lastSeenAt: seen });
  expect((await send(ann, "GET")).status).toBe(200);
  const rows = await suite.db.select({ at: dashboardSessions.lastSeenAt }).from(dashboardSessions);
  expect(rows).toEqual([{ at: seen }, { at: seen }]);

  await signedInMinutesAgo(16);
  const refused = await answer(send(ann, "POST"));
  expect(refused).toEqual(refusal(400, "management_session.proof_required"));
  expect(download.view()).toEqual({ status: "idle" });
  await signedInMinutesAgo(14);
  await suite.db.execute(sql`update dashboard_sessions set proof_method = 'passkey'`);
  expect((await send(ann, "POST")).status).toBe(202);
});

it("prepares straight after a password login, but not for a session the person opened before", async () => {
  const { send, download } = await box();
  const email = "clara@example.test";
  await seedManager(suite.db, { email, role: "admin" });
  const login = () =>
    withTransaction(suite.db, (tx) =>
      loginManager(tx, { email, password: "correct horse", totpKeyRing: TOTP_KEY_RING }),
    );
  const before = await login();
  await signedInMinutesAgo(15);
  const now = await login();
  expect(await answer(send(before, "POST"))).toEqual(
    refusal(400, "management_session.proof_required"),
  );
  expect(download.view()).toEqual({ status: "idle" });
  expect((await send(now, "POST")).status).toBe(202);
});

it("refuses every request from a manager, plain HTTP, another site's page and a spare box", async () => {
  const { direct, ready, role, send, download } = await box();
  const { id, file } = await ready();
  const before = download.view();
  const manager = await openManagementSession(suite.db, "manager");
  for (const [method, path] of [
    ["GET", ""],
    ["POST", ""],
    ["POST", `/${id}/cancel`],
    ["DELETE", `/${id}`],
    ["GET", file],
  ] as const) {
    const refused = async (sent: Response | Promise<Response>, status: number, code: string) =>
      expect(await answer(sent), `${method} ${path}`).toEqual(refusal(status, code));
    const pageRequired = "node.operation_page_required";
    const otherSite = { ...cookie(ann), origin: "https://other.test" };
    await refused(send(manager, method, path), 403, "authorization.not_permitted");
    await refused(direct(path, { method, headers: cookie(ann) }, {}), 403, pageRequired);
    await refused(direct(path, { method, headers: otherSite }), 403, pageRequired);
    role.isPrimary = false;
    await refused(send(ann, method, path), 409, "backup.not_primary");
    role.isPrimary = true;
  }
  expect(download.view()).toEqual(before);
  await expectSavesBy();
});

it("records each person's first save of each file and emails every administrator, and not for the headers only", async () => {
  await seedPersons(suite.db, [
    { displayName: "Manager", role: "manager", email: "manager@example.test" },
    { displayName: "Suspended", role: "admin", email: "gone@example.test", status: "suspended" },
    { displayName: "No email", role: "admin", email: null },
  ]);
  const expectMailedSavesBy = async (...savers: Person[]) => {
    await expectSavesBy(...savers);
    const mails = (await suite.db.select().from(outgoingMail)).map(({ personId, params }) => {
      const { editorId } = JSON.parse(String(params.wording)) as { editorId: string };
      return `${editorId} to ${personId}`;
    });
    const wanted = savers.flatMap((by) =>
      [ann, bertha].map((to) => `${by.personId} to ${to.personId}`),
    );
    expect(mails.sort()).toEqual(wanted.sort());
  };
  const { download, send, ready } = await box();
  const first = await ready();
  const head = await send(ann, "HEAD", first.file);
  expect(head.status).toBe(405);
  expect(head.headers.get("allow")).toBe("GET");
  await expectMailedSavesBy();

  // Neither save goes on to its record until both have opened the file.
  const open = vi.mocked(download.open).getMockImplementation()!;
  let proceed!: () => void;
  const together = new Promise<void>((resolve) => (proceed = resolve));
  let opened = 0;
  vi.mocked(download.open).mockImplementation(async (id) => {
    const file = await open(id);
    if (++opened === 2) proceed();
    await together;
    return file;
  });
  const both = await Promise.all([send(ann, "GET", first.file), send(ann, "GET", first.file)]);
  expect(await Promise.all(both.map(size))).toEqual([BYTES, BYTES]);
  expect(await size(await send(ann, "GET", first.file))).toBe(BYTES);
  const tag = both[0]!.headers.get("etag");
  expect(tag).toBe(`"${first.id}"`);
  expect(both[0]!.headers.get("accept-ranges")).toBe("bytes");
  const resumed = await send(ann, "GET", first.file, {
    headers: { range: `bytes=${BYTES - 7}-`, "if-range": tag! },
  });
  expect(resumed.status).toBe(206);
  expect(resumed.headers.get("etag")).toBe(tag);
  expect(await size(resumed)).toBe(7);
  await expectMailedSavesBy(ann);
  expect(await size(await send(bertha, "GET", first.file))).toBe(BYTES);
  await expectMailedSavesBy(ann, bertha);

  await send(ann, "DELETE", `/${first.id}`);
  const second = await ready();
  expect(await size(await send(ann, "GET", second.file))).toBe(BYTES);
  await expectMailedSavesBy(ann, bertha, ann);
});

it("shows only the person who requested the ready file that they did, and tells open pages once", async () => {
  const { changed, direct, ready, requested, role, send, socket } = await box();
  const { id, file } = await ready();
  const manager = await openManagementSession(suite.db, "manager");
  expect((await send(ann, "HEAD", file)).status).toBe(405);
  expect((await send(manager, "GET", file)).status).toBe(403);
  role.isPrimary = false;
  expect((await send(ann, "GET", file)).status).toBe(409);
  role.isPrimary = true;
  const left = { incoming: { socket }, outgoing: { destroyed: true } };
  expect((await direct(file, { headers: cookie(ann) }, left)).status).toBe(499);
  expect([await requested(ann), await requested(bertha)]).toEqual([false, false]);
  expect(changed).not.toHaveBeenCalled();

  for (let saves = 0; saves < 2; saves++) {
    expect(await size(await send(ann, "GET", file))).toBe(BYTES);
    expect([await requested(ann), await requested(bertha)]).toEqual([true, false]);
    expect(changed).toHaveBeenCalledTimes(1);
  }

  await send(ann, "DELETE", `/${id}`);
  await ready();
  expect(await requested(ann)).toBe(false);
});

it.each([
  ["recorded", activityLog],
  ["emailed", outgoingMail],
])("sends nothing when the save cannot be %s", async (_what, table) => {
  const { send, ready, handles, requested, changed } = await box();
  const { file } = await ready();
  const shown: Promise<unknown>[] = [];
  changed.mockImplementation(() => shown.push(requested(ann)));
  await suite.db.execute(
    sql`create trigger refuse_save before insert on ${table} begin select raise(abort, 'refused'); end`,
  );
  try {
    const refused = await send(ann, "GET", file);
    expect(refused.status).toBe(500);
    expect(await size(refused)).toBeLessThan(1_000);
    await expectSavesBy();
    expect(handles.map((handle) => handle.fd)).toEqual([-1]);
    expect(shown).toHaveLength(2);
    expect(await shown[1]).toBe(false);
  } finally {
    await suite.db.execute(sql`drop trigger refuse_save`);
  }
  expect(await size(await send(ann, "GET", file))).toBe(BYTES);
  await expectSavesBy(ann);
});

it("closes the file when the browser goes away, before or during the save, and not when the file is deleted or the session ends", async () => {
  const { direct, socket, send, ready, handles } = await box();
  const { id, file } = await ready();
  const leaving = new AbortController();
  await send(ann, "GET", file, { signal: leaving.signal });
  expect(handles[0]!.fd).not.toBe(-1);
  leaving.abort();
  await vi.waitFor(() => expect(handles[0]!.fd).toBe(-1));

  const left = { incoming: { socket }, outgoing: { destroyed: true } };
  const gone = await direct(file, { headers: cookie(bertha) }, left);
  expect(gone.status).toBe(499);
  expect(handles.map((handle) => handle.fd)).toEqual([-1, -1]);
  await expectSavesBy(ann);

  const slow = await send(ann, "GET", file);
  expect((await send(bertha, "DELETE", `/${id}`)).status).toBe(200);
  await suite.db.execute(sql`delete from dashboard_sessions where person_id = ${ann.personId}`);
  expect(handles[2]!.fd).not.toBe(-1);
  expect(await size(slow)).toBe(BYTES);
  await vi.waitFor(() => expect(handles[2]!.fd).toBe(-1));
});
