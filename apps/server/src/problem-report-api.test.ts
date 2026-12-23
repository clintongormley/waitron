import { createProblemReportStore } from "./problem-report-store.js";
import { useSetupStateDir } from "./testing/setup-state-dir.js";
import { createServer } from "node:http";
import { getRequestListener } from "@hono/node-server";
import { randomUUID } from "node:crypto";
import { withTransaction } from "@waitron/db";
import { seedDevice, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, loginWithPin, startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { PERSON_HEADER } from "@waitron/shared";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { Hono } from "hono";
import { expect, it, onTestFinished, vi } from "vitest";
import { requireManagementChangeFromOwnPage } from "./own-page.js";
import { mountProblemReportApi } from "./problem-report-api.js";
import { SESSION_COOKIE } from "./till-session.js";
import { retainHttpListener } from "./testing/retained-http-listener.js";
import { deviceCookieForTest } from "./testing/enrol.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it("requires the till session's person and device proof before sending a report", async () => {
  const db = suite.db;
  await seedVenueSettings(db);
  const [staff] = await seedPersons(db, {
    displayName: "Cashier",
    pinHash: hashPin("1234"),
    role: "staff",
  });
  const { deviceId } = await seedDevice(db);
  const device = await deviceCookieForTest(db, deviceId);
  const session = await withTransaction(db, (tx) =>
    loginWithPin(tx, { deviceId, personId: staff!.id, pin: "1234" }),
  );
  const token = `${SESSION_COOKIE}=${session.token}`;
  const id = randomUUID();
  const app = new Hono();
  const send = vi.fn(async () => "sent" as const);
  const log = () => {};
  app.use(
    "*",
    requireManagementChangeFromOwnPage(async () => false, log),
  );
  mountProblemReportApi(
    app,
    {
      db,
      reports: {
        preview: async () => ({ available: true, id, attachment: '{"version":"1.2.3"}' }),
        send,
        descriptions: async () => [],
        decideDescription: async () => {},
      },
    },
    log,
  );
  const sendFrom = (person: string, cookie: string, origin?: string) =>
    app.request(`/api/problem-reports/${id}/send`, {
      method: "POST",
      headers: { cookie, [PERSON_HEADER]: person, ...(origin ? { origin } : {}) },
    });

  const foreign = await sendFrom(staff!.id, `${token}; ${device}`, "https://untrusted.test");
  expect(foreign.status).toBe(403);
  expect(await foreign.json()).toMatchObject({ error: { code: "till.origin_refused" } });
  const wrongPerson = await sendFrom(randomUUID(), `${token}; ${device}`);
  expect(wrongPerson.status).toBe(409);
  expect(await wrongPerson.json()).toMatchObject({
    error: { code: "session.person_not_signed_in" },
  });
  const missingDevice = await sendFrom(staff!.id, token);
  expect(missingDevice.status).toBe(401);
  expect(await missingDevice.json()).toMatchObject({ error: { code: "device.unauthorized" } });
  expect(send).not.toHaveBeenCalled();

  const preview = () =>
    app.request("/api/problem-reports/preview", {
      headers: { cookie: `${token}; ${device}`, [PERSON_HEADER]: staff!.id },
    });
  const attachment = { available: true, id, attachment: '{"version":"1.2.3"}' };
  expect(await (await preview()).json()).toEqual(attachment);
  const listener = await retainHttpListener(
    "127.0.0.1",
    createServer(getRequestListener(app.fetch)),
  );
  onTestFinished(() => listener.close());
  const url = `http://${listener.host}:${listener.port}/api/problem-reports/${id}/send`;
  const headers = { cookie: `${token}; ${device}`, [PERSON_HEADER]: staff!.id };
  const answer = await fetch(url, { method: "POST", headers });
  expect(await answer.json()).toEqual({ delivery: "sent" });
  expect(send).toHaveBeenCalledExactlyOnceWith("till", session.id, id);

  const sendText = () =>
    fetch(url, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ description: "Drawer jammed", admin: true }),
    });
  expect(await (await sendText()).json()).toEqual({ delivery: "sent", description: "waiting" });
  expect(send).toHaveBeenLastCalledWith("till", session.id, id, {
    text: "Drawer jammed",
    admin: false,
  });

  await setBuiltInRoleForTest(db, staff!.id, "admin");
  expect(await (await preview()).json()).toEqual({ ...attachment, admin: true });
  expect(await (await sendText()).json()).toEqual({ delivery: "sent", description: "queued" });
  expect(send).toHaveBeenLastCalledWith("till", session.id, id, {
    text: "Drawer jammed",
    admin: true,
  });
});

it("restricts review and decisions to an administrator on the box's own page", async () => {
  const db = suite.db;
  const headers = async (role: "admin" | "manager") => {
    const [person] = await seedPersons(db, { displayName: role, role });
    const { token } = await withTransaction(db, (tx) =>
      startManagementSession(tx, { personId: person!.id, method: "password" }),
    );
    return { cookie: `${MANAGEMENT_COOKIE}=${token}` };
  };
  const admin = await headers("admin");
  const manager = await headers("manager");
  const reportId = randomUUID();
  const drafts = [{ reportId, description: "Drawer failed to open", time: 1767225600000 }];
  const decideDescription = vi.fn(async () => {});
  const app = new Hono();
  const log = () => {};
  app.use(
    "*",
    requireManagementChangeFromOwnPage(async () => false, log),
  );
  mountProblemReportApi(
    app,
    {
      db,
      reports: {
        preview: async () => ({ available: false }),
        send: async () => "sent",
        descriptions: async () => drafts,
        decideDescription,
      },
    },
    log,
  );
  const url = "/management-api/problem-reports/descriptions";
  const read = (headers: HeadersInit) => app.request(url, { headers });
  const approve = (headers: HeadersInit) =>
    app.request(`${url}/${reportId}/send`, { method: "POST", headers });
  expect((await read(manager)).status).toBe(403);
  expect((await approve(manager)).status).toBe(403);
  const foreign = { ...admin, origin: "https://untrusted.test" };
  expect((await read(foreign)).status).toBe(403);
  expect((await approve(foreign)).status).toBe(403);
  expect(await (await read(admin)).json()).toEqual(drafts);
  expect((await approve(admin)).status).toBe(204);
  expect(decideDescription).toHaveBeenCalledExactlyOnceWith(reportId, "send");
});

it("refuses malformed dashboard sends and decisions, and answers when reporting is not set up", async () => {
  const db = suite.db;
  const [person] = await seedPersons(db, { displayName: "Owner", role: "admin" });
  const { token } = await withTransaction(db, (tx) =>
    startManagementSession(tx, { personId: person!.id, method: "password" }),
  );
  const cookie = { cookie: `${MANAGEMENT_COOKIE}=${token}` };
  const send = vi.fn(async () => "sent" as const);
  const decideDescription = vi.fn(async () => {});
  const withReports = new Hono();
  const withoutReports = new Hono();
  mountProblemReportApi(
    withReports,
    {
      db,
      reports: {
        preview: async () => ({ available: false }),
        send,
        descriptions: async () => [],
        decideDescription,
      },
    },
    () => {},
  );
  mountProblemReportApi(withoutReports, { db }, () => {});
  const base = "/management-api/problem-reports";
  const id = randomUUID();
  const post = (app: Hono, path: string, body?: string) =>
    app.request(`${base}${path}`, { method: "POST", headers: cookie, body });
  const refusal = async (response: Response) => [
    response.status,
    ((await response.json()) as { error: { code: string } }).error.code,
  ];

  expect(await refusal(await post(withReports, "/not-an-id/send"))).toEqual([
    400,
    "cloud.request_invalid",
  ]);
  expect(await refusal(await post(withReports, "/descriptions/not-an-id/discard"))).toEqual([
    400,
    "cloud.request_invalid",
  ]);
  for (const body of [JSON.stringify({ description: 7 }), "null"]) {
    expect(await refusal(await post(withReports, `/${id}/send`, body))).toEqual([
      400,
      "cloud.request_invalid",
    ]);
  }
  const tooLarge = JSON.stringify({ description: "x".repeat(16_385) });
  expect(await refusal(await post(withReports, `/${id}/send`, tooLarge))).toEqual([
    400,
    "cloud.request_invalid",
  ]);
  expect(send).not.toHaveBeenCalled();
  expect(decideDescription).not.toHaveBeenCalled();

  expect(
    await (await withoutReports.request(`${base}/preview`, { headers: cookie })).json(),
  ).toEqual({ available: false });
  expect(await refusal(await post(withoutReports, `/${id}/send`))).toEqual([
    409,
    "cloud.not_configured",
  ]);
  expect(await refusal(await post(withoutReports, `/descriptions/${id}/send`))).toEqual([
    409,
    "cloud.not_configured",
  ]);
});

const folder = useSetupStateDir();
it("saves a till preview without Cloud and reserves local review and deletion for system managers", async () => {
  const db = suite.db;
  await seedVenueSettings(db);
  const [staff] = await seedPersons(db, {
    displayName: "Cashier",
    pinHash: hashPin("1234"),
    role: "staff",
  });
  const { deviceId } = await seedDevice(db, { label: "Till 2" });
  const proof = await deviceCookieForTest(db, deviceId);
  const session = await withTransaction(db, (tx) =>
    loginWithPin(tx, { deviceId, personId: staff!.id, pin: "1234" }),
  );
  const cookie = SESSION_COOKIE + "=" + session.token;
  const till = { cookie: cookie + "; " + proof, [PERSON_HEADER]: staff!.id };
  const app = new Hono();
  let writable = true;
  mountProblemReportApi(
    app,
    {
      db,
      saved: createProblemReportStore(
        folder,
        () => writable,
        () => new Date(12345),
      ),
    },
    () => {},
  );
  const reportId = randomUUID();
  const report = { reportId, description: "Printer jam", text: "# Problem report\r\n\n☕\n" };
  const save = (headers: HeadersInit, body: unknown = report) =>
    app.request("/api/problem-reports", { method: "POST", headers, body: JSON.stringify(body) });
  expect((await save({})).status).toBe(401);
  expect((await save({ ...till, [PERSON_HEADER]: randomUUID() })).status).toBe(409);
  expect((await save({ ...till, cookie })).status).toBe(401);
  for (const body of [
    null,
    { ...report, reportId: "../file" },
    { ...report, description: "bad\0" },
    { ...report, text: 7 },
  ])
    expect((await save(till, body)).status).toBe(400);
  expect((await save(till, { ...report, text: "☕".repeat(90000) })).status).toBe(413);
  writable = false;
  expect((await save(till)).status).toBe(409);
  writable = true;
  expect(await (await save(till, { ...report, deviceName: "Wrong till" })).json()).toEqual({
    reportId,
    time: 12345,
  });
  const login = async (role: "manager" | "supervisor") => {
    const [person] = await seedPersons(db, { displayName: role, role });
    const { token } = await withTransaction(db, (tx) =>
      startManagementSession(tx, { personId: person!.id, method: "password" }),
    );
    return { cookie: MANAGEMENT_COOKIE + "=" + token };
  };
  const manager = await login("manager");
  const supervisor = await login("supervisor");
  const base = "/management-api/problem-reports/saved";
  const request = (headers: HeadersInit, suffix = "") =>
    app.request(base + suffix, { headers, method: suffix.endsWith("/delete") ? "POST" : "GET" });
  const item = "/" + reportId;
  for (const suffix of ["", item, item + "/delete"]) {
    expect((await request(supervisor, suffix)).status).toBe(403);
    expect((await request({ ...manager, origin: "https://other.test" }, suffix)).status).toBe(403);
  }
  const list = await request(manager);
  expect(list.headers.get("cache-control")).toBe("no-store");
  expect(await list.json()).toEqual([
    { reportId, time: 12345, deviceName: "Till 2", description: "Printer jam" },
  ]);
  const read = await request(manager, item);
  expect(read.headers.get("cache-control")).toBe("no-store");
  expect(await read.json()).toEqual({ text: report.text });
  writable = false;
  expect((await request(manager, item + "/delete")).status).toBe(409);
  expect((await request(manager, item)).status).toBe(200);
  writable = true;
  expect((await request(manager, item + "/delete")).status).toBe(204);
  expect((await request(manager, item)).status).toBe(404);
  expect(await (await request(manager)).json()).toEqual([]);
  expect((await save(till, { ...report, reportId: randomUUID(), description: " \n" })).status).toBe(
    200,
  );
  expect(await (await request(manager)).json()).toMatchObject([{ description: "" }]);
});

const dashboardFolder = useSetupStateDir();
it("saves a Dashboard file per person across sessions without naming them in the list", async () => {
  const db = suite.db;
  await seedVenueSettings(db);
  const [first, second] = await seedPersons(db, [
    { displayName: "First", role: "supervisor" },
    { displayName: "Second", role: "supervisor" },
  ]);
  const login = async (personId: string) => {
    const { token } = await withTransaction(db, (tx) =>
      startManagementSession(tx, { personId, method: "password" }),
    );
    return { cookie: MANAGEMENT_COOKIE + "=" + token };
  };
  const saved = createProblemReportStore(
    dashboardFolder,
    () => true,
    () => new Date(12345),
  );
  const app = new Hono();
  app.use(
    "*",
    requireManagementChangeFromOwnPage(
      async () => false,
      () => {},
    ),
  );
  mountProblemReportApi(app, { db, saved }, () => {});
  const reportId = randomUUID();
  const report = {
    reportId,
    text: "# Dashboard\r\n☕",
    description: "Page froze",
    deviceName: "First",
  };
  const save = (headers: HeadersInit) =>
    app.request("/management-api/problem-reports", {
      method: "POST",
      headers,
      body: JSON.stringify(report),
    });
  const staff = await login(first!.id);
  expect((await save({})).status).toBe(401);
  expect((await save({ cookie: MANAGEMENT_COOKIE + "=" + randomUUID() })).status).toBe(401);
  expect((await save({ ...staff, origin: "https://other.test" })).status).toBe(403);
  expect(await saved.list()).toEqual([]);
  expect((await save(staff)).status).toBe(200);
  expect((await save(await login(first!.id))).status).toBe(200);
  expect((await save(await login(second!.id))).status).toBe(409);
  expect(await saved.list()).toEqual([
    { reportId, deviceName: "Dashboard", time: 12345, description: report.description },
  ]);
  expect(await saved.read(reportId)).toBe(report.text);
});
