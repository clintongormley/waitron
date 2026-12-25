import { getRequestListener } from "@hono/node-server";
import { activityLog, dashboardSessions, outgoingMail } from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  openFreshManagementSession,
  openManagementSession,
} from "@waitron/identity/test/fixtures.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { mintMtlsMaterial } from "@waitron/server-kit/testing/mtls.js";
import { sql } from "drizzle-orm";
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
let ana: Person;
let berta: Person;

beforeEach(async () => {
  await seedVenue(suite.db);
  await mintMasterKey(suite.db, { bytes: HELD_MASTER_KEY });
  ana = await openFreshManagementSession(suite.db, "admin");
  berta = await openFreshManagementSession(suite.db, "admin");
});

/** The box behind its HTTPS listener; `remote` puts the address used from outside in front. */
async function box(options: { remote?: boolean } = {}) {
  const stateDir = await mkdtemp(join(tmpdir(), "waitron-bdl-api-"));
  onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
  const log = vi.fn();
  const role = { isPrimary: true };
  const download = await createBackupDownload({
    supervisor: {
      captureDownload: async ({ downloadPath }) => {
        await writeFile(downloadPath, "the backup");
        await truncate(downloadPath, BYTES);
        return "made";
      },
    },
    db: suite.db,
    nodeId: BACKUP_NODE_ID,
    stateDir,
    readBoxEnv: async () => backupKeyEnv(HELD_BACKUP_KEY),
    now: () => new Date(),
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
  mountBackupDownloadApi(
    app,
    {
      db: suite.db,
      nodeId: BACKUP_NODE_ID,
      download,
      isPrimary: () => role.isPrimary,
      now: () => new Date(),
    },
    log,
  );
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
      headers: { cookie: `waitron_management_session=${person.token}`, ...init.headers },
    });
  const make = () => download.job().pass({ now: new Date(), signal: new AbortController().signal });
  const ready = async (person = ana) => {
    const { id } = (await (await send(person, "POST")).json()) as { id: string };
    await make();
    return { id, file: `/${id}/file` };
  };
  return { app, download, handles, log, make, ready, role, send, stateDir };
}

const code = async (response: Response) =>
  ((await response.json()) as { error: { code: string } }).error.code;
const size = async (response: Response) => (await response.arrayBuffer()).byteLength;
const saves = () =>
  suite.db
    .select({
      kind: activityLog.kind,
      subjectId: activityLog.subjectId,
      personId: activityLog.personId,
      data: activityLog.data,
    })
    .from(activityLog)
    .where(sql`${activityLog.kind} = 'backup.downloaded'`);
const saveBy = ({ personId }: Person) => ({
  kind: "backup.downloaded",
  subjectId: BACKUP_NODE_ID,
  personId,
  data: { bytes: BYTES },
});
const signedInMinutesAgo = (minutes: number) =>
  suite.db.execute(
    sql`update dashboard_sessions set proved_at = ${new Date(Date.now() - minutes * 60_000).toISOString()}`,
  );

it.each([
  ["on the venue's network", false],
  ["through the address used from outside", true],
])("prepares, saves and deletes the file %s", async (_where, remote) => {
  const { send, make, stateDir, log, handles } = await box({ remote });
  const idle = await send(ana, "GET");
  expect(idle.headers.get("cache-control")).toBe("no-store");
  expect(await idle.json()).toEqual({ status: "idle" });

  const prepared = await send(ana, "POST");
  expect(prepared.status).toBe(202);
  const making = (await prepared.json()) as { id: string };
  expect(making).toEqual({ status: "making", id: expect.any(String), askedByYou: true });
  expect(await (await send(berta, "POST")).json()).toEqual({ ...making, askedByYou: false });
  await make();
  const view = (await (await send(berta, "GET")).json()) as { name: string };
  expect(view).toEqual({
    status: "ready",
    id: making.id,
    askedByYou: false,
    name: expect.stringMatching(/\.enc$/),
    bytes: BYTES,
    until: expect.any(String),
  });

  await signedInMinutesAgo(60);
  const saved = await send(ana, "GET", `/${making.id}/file`, { headers: { range: "bytes=0-3" } });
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

  const deleted = await send(ana, "DELETE", `/${making.id}`);
  expect(deleted.status).toBe(200);
  expect(await deleted.json()).toEqual({ status: "idle" });
  for (const [method, path] of [
    ["GET", `/${making.id}/file`],
    ["DELETE", `/${making.id}`],
  ] as const) {
    const gone = await send(ana, method, path);
    expect(gone.status).toBe(404);
    expect(await code(gone)).toBe("tax_office.download_missing");
  }
  for (const secret of [stateDir, view.name])
    expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
});

it("cancels only the file being prepared under that id", async () => {
  const { send } = await box();
  const { id } = (await (await send(ana, "POST")).json()) as { id: string };
  expect((await send(ana, "POST", "/another/cancel")).status).toBe(404);
  expect(await (await send(ana, "GET")).json()).toMatchObject({ status: "making", id });
  const cancelled = await send(berta, "POST", `/${id}/cancel`);
  expect(cancelled.status).toBe(200);
  expect(await cancelled.json()).toEqual({ status: "idle" });
  const again = await send(ana, "POST", `/${id}/cancel`);
  expect(again.status).toBe(404);
  expect(await code(again)).toBe("tax_office.download_missing");
});

it("does not keep a sign-in alive by reading the state", async () => {
  const { send } = await box();
  const seen = new Date(Date.now() - 60_000).toISOString();
  await suite.db.update(dashboardSessions).set({ lastSeenAt: seen });
  expect((await send(ana, "GET")).status).toBe(200);
  const rows = await suite.db.select({ at: dashboardSessions.lastSeenAt }).from(dashboardSessions);
  expect(rows).toEqual([{ at: seen }, { at: seen }]);
});

it("prepares only within 15 minutes of a sign-in, by password or by passkey", async () => {
  const { send, download } = await box();
  await signedInMinutesAgo(16);
  const refused = await send(ana, "POST");
  expect(refused.status).toBe(400);
  expect(await code(refused)).toBe("management_session.proof_required");
  expect(download.view()).toEqual({ status: "idle" });
  await signedInMinutesAgo(14);
  await suite.db.execute(sql`update dashboard_sessions set proof_method = 'passkey'`);
  expect((await send(ana, "POST")).status).toBe(202);
});

it("refuses every request from a manager, plain HTTP, another site's page and a spare box", async () => {
  const { app, ready, role, send, download } = await box();
  const { id, file } = await ready();
  const before = download.view();
  const manager = await openManagementSession(suite.db, "manager");
  const socket = new TLSSocket(new Socket());
  onTestFinished(() => void socket.destroy());
  const requests = [
    ["GET", ""],
    ["POST", ""],
    ["POST", `/${id}/cancel`],
    ["DELETE", `/${id}`],
    ["GET", file],
  ] as const;
  for (const [method, path] of requests) {
    const answers = async (response: Response | Promise<Response>, status: number, why: string) => {
      const answer = await response;
      expect([method, path, answer.status, await code(answer)]).toEqual([
        method,
        path,
        status,
        why,
      ]);
    };
    const direct = (headers: Record<string, string>, env?: object) =>
      app.request(
        `https://box.test${PATH}${path}`,
        { method, headers: { cookie: `waitron_management_session=${ana.token}`, ...headers } },
        env,
      );
    const secure = { incoming: { socket } };
    await answers(send(manager, method, path), 403, "authorization.not_permitted");
    await answers(direct({}), 403, "node.operation_page_required");
    await answers(
      direct({ origin: "https://other.test" }, secure),
      403,
      "node.operation_page_required",
    );
    await answers(
      direct({ "sec-fetch-site": "cross-site" }, secure),
      403,
      "node.operation_page_required",
    );
    role.isPrimary = false;
    await answers(send(ana, method, path), 409, "backup.not_primary");
    role.isPrimary = true;
  }
  expect(download.view()).toEqual(before);
  expect(await saves()).toEqual([]);
});

it("records each person's first save of each file, and not a request for the headers only", async () => {
  const { download, send, ready } = await box();
  const first = await ready();
  const head = await send(ana, "HEAD", first.file);
  expect(head.status).toBe(405);
  expect(head.headers.get("allow")).toBe("GET");
  expect(await saves()).toEqual([]);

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
  const both = await Promise.all([send(ana, "GET", first.file), send(ana, "GET", first.file)]);
  expect(await Promise.all(both.map(size))).toEqual([BYTES, BYTES]);
  expect(await size(await send(ana, "GET", first.file))).toBe(BYTES);
  expect(await saves()).toEqual([saveBy(ana)]);
  expect(await size(await send(berta, "GET", first.file))).toBe(BYTES);
  expect(await saves()).toEqual([saveBy(ana), saveBy(berta)]);

  await send(ana, "DELETE", `/${first.id}`);
  const second = await ready();
  expect(await size(await send(ana, "GET", second.file))).toBe(BYTES);
  expect(await saves()).toEqual([saveBy(ana), saveBy(berta), saveBy(ana)]);
});

it("sends nothing when the save cannot be recorded, and records the next one", async () => {
  const { send, ready, handles } = await box();
  const { file } = await ready();
  await suite.db.execute(
    sql`create trigger refuse_save before insert on activity_log begin select raise(abort, 'refused'); end`,
  );
  try {
    const refused = await send(ana, "GET", file);
    expect(refused.status).toBe(500);
    expect(await size(refused)).toBeLessThan(1_000);
    expect(handles.map((handle) => handle.fd)).toEqual([-1]);
  } finally {
    await suite.db.execute(sql`drop trigger refuse_save`);
  }
  expect(await size(await send(ana, "GET", file))).toBe(BYTES);
  expect(await saves()).toEqual([saveBy(ana)]);
});

it("queues an email to every administrator with each recorded save, and to nobody else", async () => {
  await seedPersons(suite.db, [
    { displayName: "Manager", role: "manager", email: "manager@example.test" },
    { displayName: "Suspended", role: "admin", email: "gone@example.test", status: "suspended" },
    { displayName: "No email", role: "admin", email: null },
  ]);
  const queued = async () =>
    (await suite.db.select().from(outgoingMail)).map(
      ({ personId, params }) =>
        `${(JSON.parse(String(params.wording)) as { editorId: string }).editorId} to ${personId}`,
    );
  const mailsFor = (...savers: Person[]) =>
    savers.flatMap((by) => [ana, berta].map((to) => `${by.personId} to ${to.personId}`)).sort();
  const { send, ready } = await box();
  const { file } = await ready();
  await send(ana, "HEAD", file);
  expect(await queued()).toEqual([]);
  for (const [person, savers] of [
    [ana, [ana]],
    [ana, [ana]],
    [berta, [ana, berta]],
  ] as const) {
    expect(await size(await send(person, "GET", file))).toBe(BYTES);
    expect((await queued()).sort()).toEqual(mailsFor(...savers));
  }
});

it("neither records nor sends the file when its email cannot be queued", async () => {
  const { send, ready } = await box();
  const { file } = await ready();
  await suite.db.execute(
    sql`create trigger refuse_mail before insert on outgoing_mail begin select raise(abort, 'refused'); end`,
  );
  try {
    const refused = await send(ana, "GET", file);
    expect(refused.status).toBe(500);
    expect(await size(refused)).toBeLessThan(1_000);
    expect(await saves()).toEqual([]);
  } finally {
    await suite.db.execute(sql`drop trigger refuse_mail`);
  }
});

it("finishes two saves at once, one of them after the file is deleted and its session has ended", async () => {
  const { send, ready, handles } = await box();
  const { id, file } = await ready();
  const slow = await send(ana, "GET", file);
  const other = await send(berta, "GET", file);
  expect(handles.every((handle) => handle.fd !== -1)).toBe(true);
  expect(await size(other)).toBe(BYTES);
  expect(await (await send(berta, "GET")).json()).toMatchObject({ status: "ready", id });
  expect((await send(berta, "DELETE", `/${id}`)).status).toBe(200);
  await suite.db.execute(sql`delete from dashboard_sessions where person_id = ${ana.personId}`);
  expect(await size(slow)).toBe(BYTES);
  await vi.waitFor(() => expect(handles.map((handle) => handle.fd)).toEqual([-1, -1]));
});

it("closes the file when the browser goes away, before or during the save", async () => {
  const { app, send, ready, handles } = await box();
  const { file } = await ready();
  const leaving = new AbortController();
  await send(ana, "GET", file, { signal: leaving.signal });
  expect(handles[0]!.fd).not.toBe(-1);
  leaving.abort();
  await vi.waitFor(() => expect(handles[0]!.fd).toBe(-1));

  const socket = new TLSSocket(new Socket());
  onTestFinished(() => void socket.destroy());
  const gone = await app.request(
    `https://box.test${PATH}${file}`,
    { headers: { cookie: `waitron_management_session=${ana.token}` } },
    { incoming: { socket }, outgoing: { destroyed: true } },
  );
  expect(gone.status).toBe(499);
  expect(handles.map((handle) => handle.fd)).toEqual([-1, -1]);
});
