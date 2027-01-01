import { X509Certificate } from "node:crypto";
import * as daily from "./daily-report-mail.js";
import * as alerts from "./box-alert-mail.js";
import * as hours from "./monthly-hours-reminder.js";
import * as deployment from "./deployment-holders.js";
import * as handover from "./handover-gate.js";
import { outsideCookie } from "./testing/fresh-management-sign-in.js";
import * as cloudApi from "./cloud-api.js";
import * as management from "./management-api.js";
import * as bookingMail from "./booking-mail.js";
import * as menuView from "./customer-menu-public-view.js";
import { guestOrderHost } from "../scripts/a1751/guest-order-host.js";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { seedModuleSettings } from "../test/module-settings.js";
import { loadKeyRing } from "@waitron/credentials";
import { saveCloudVenueId, stampDeployment, withTransaction } from "@waitron/db";
import { seedPerson, seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { sql } from "drizzle-orm";
import { dirname, join } from "node:path";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { request } from "node:https";
import { checkServerIdentity } from "node:tls";
import {
  addProductToMenu,
  createMenu,
  previewMenu,
  publishMenu,
  saveCustomerMenuOnlineSettings,
  writeContentLanguages,
} from "@waitron/menu";
import { replaceMenuWeek, saveMenuPeriod } from "@waitron/venue-service";
import * as cloudClient from "./cloud-client.js";
import type { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { copyMigrationsRoot } from "./testing/boot-harness.js";
import { tradingBootEnv } from "./testing/boot-trading-fixture.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { setupVenue } from "./testing/venue-fixtures.js";
import { mintSelfSignedServerCert } from "./self-signed-cert.js";
import * as jobs from "./cloud-worker.js";
import { freePorts } from "./testing/free-ports.js";
import type { StartedServer } from "./boot.js";
import { useTestProducer } from "./testing/test-producer.js";

useTestProducer();

const served = vi.hoisted(() => ({ staff: undefined as Hono["fetch"] | undefined }));
vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  const mocked = await ephemeralHttpMock();
  return {
    ...mocked,
    serve: (
      options: Parameters<typeof mocked.serve>[0],
      listen: Parameters<typeof mocked.serve>[1],
    ) => {
      if (options.createServer) served.staff = options.fetch as Hono["fetch"];
      return mocked.serve(options, listen);
    },
  };
});
const { startServer, httpPort } = ephemeralServerFixture();
const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it("starts on the first installed Cloud chain, follows a rename across restart, and denies withdrawn access", async () => {
  const reports = vi.spyOn(daily, "dailyReportMail");
  const notices = vi.spyOn(alerts, "boxAlertMail");
  const reminders = vi.spyOn(hours, "monthlyHoursReminderMail");
  const roles = vi.spyOn(deployment, "createDeploymentHolders");
  const gates = vi.spyOn(handover, "createHandoverGate");
  const cloud = vi.spyOn(cloudApi, "mountCloudApi");
  let hostname = "staff.first.example.test";
  const f = await installationFixture(undefined, {
    remoteAccess: () => ({ state: "ready", configuration: { staffHostname: hostname } }),
  });
  let running: StartedServer | undefined;
  let worker: Parameters<typeof jobs.cloudConnectionJob>[0] | undefined;
  const realJob = jobs.cloudConnectionJob;
  const job = vi.spyOn(jobs, "cloudConnectionJob").mockImplementation((options) => {
    worker = options;
    return { ...realJob(options), applies: () => false };
  });
  try {
    const venue = await setupVenue(suite.db);
    await seedModuleSettings(suite.db, { "fiscal-none": false, workforce: true });
    await withTransaction(suite.db, (tx) => saveCloudVenueId(tx, f.venueId));
    await f.client.refresh();
    const migrations = join(f.stateDir, "migrations");
    await copyMigrationsRoot(migrations);
    const database = suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file;
    const [staffPort] = await freePorts(1);
    const env = {
      WAITRON_ENV: "dev",
      WAITRON_NODE_ID: venue.cfg.nodeId,
      WAITRON_VENUE_DIR: dirname(database),
      WAITRON_STATE_DIR: f.stateDir,
      WAITRON_MIGRATIONS_DIR: migrations,
      WAITRON_CLOUD_ORIGIN: f.options.origin,
      WAITRON_HTTP_LANDING_PORT: "0",
      WAITRON_STAFF_PORT: String(staffPort),
      WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
      WAITRON_CREDENTIALS_KEY_VERSION: "1",
    };
    const install = async () => {
      const material = mintSelfSignedServerCert({
        now: new Date(),
        hostnames: [hostname],
        ipAddresses: [],
      });
      await mkdir(join(f.stateDir, "cloud"), { recursive: true });
      await writeFile(join(f.stateDir, "cloud/staff.key"), material.serverKeyPem, { mode: 0o600 });
      await writeFile(join(f.stateDir, "cloud/staff.crt"), material.serverCertPem);
      return new X509Certificate(material.serverCertPem).validToDate.getTime();
    };
    let cookie = await outsideCookie(suite.db, venue.managerId, hostname);
    const ask = (name = hostname) =>
      served.staff!(
        new Request(`https://${name}/management-api/session/me`, {
          headers: { cookie },
        }),
      );
    running = await startServer(env, env);
    expect(served.staff).toBeUndefined();
    const expiresAt = await install();
    expect(worker?.onStaffCertificate).toBeTypeOf("function");
    await worker!.onStaffCertificate!(new AbortController().signal);
    await vi.waitFor(async () => {
      const availability = await served.staff!(
        new Request(`https://${hostname}/public/availability`),
      );
      expect(availability.status).toBe(200);
      expect(await availability.json()).toEqual({ available: true });
    });
    expect((await ask()).status).toBe(404);
    const client = cloudClient.createCloudConnection({ ...f.options, nodeId: venue.cfg.nodeId });
    await client.setOutsideDashboard(true, async () => {});
    expect((await ask()).status).toBe(200);
    const mail = [reports, notices, reminders].map((owner) => owner.mock.calls.at(-1)![0]);
    const links = () => Promise.all(mail.map((options) => options.outsideHostname?.()));
    expect.soft(await links()).toEqual([hostname, hostname, hostname]);
    expect(await cloud.mock.calls.at(-1)![1].outsideHostname?.()).toBe(hostname);
    const role = roles.mock.results.at(-1)!.value.singletonRole;
    role.current = "secondary";
    expect.soft((await ask()).status).toBe(404);
    role.current = "primary";
    const clock = vi.spyOn(Date, "now").mockReturnValue(expiresAt);
    try {
      expect.soft(await links()).toEqual([undefined, undefined, undefined]);
    } finally {
      clock.mockRestore();
    }
    const resources = encodeURIComponent('[{"type":"printers"}]');
    const url = `https://${hostname}/management-api/events?resources=${resources}`;
    const events = await served.staff!(new Request(url, { headers: { cookie } }));
    const reader = events.body!.getReader();
    try {
      expect(new TextDecoder().decode((await reader.read()).value)).toContain("event: ready");
      cloud.mock.calls.at(-1)![1].closeOutsideStreams?.();
      let ended = false;
      void reader.closed.then(() => {
        ended = true;
      });
      await vi.waitFor(() => expect(ended).toBe(true));
    } finally {
      await reader.cancel();
    }
    gates.mock.results.at(-1)!.value.close({ allowed: () => true });
    expect.soft(await links()).toEqual([undefined, undefined, undefined]);
    await running.close();
    running = undefined;
    running = await startServer(env, env);
    expect((await ask()).status).toBe(200);
    const oldAvailability = () =>
      served.staff!(new Request("https://staff.first.example.test/public/availability"));
    hostname = "staff.next.example.test";
    await f.client.refresh();
    expect((await ask("staff.first.example.test")).status).toBe(404);
    expect((await oldAvailability()).status).toBe(200);
    expect(await cloud.mock.calls.at(-1)![1].outsideHostname?.()).toBeUndefined();
    await running.close();
    running = undefined;
    running = await startServer(env, env);
    expect((await ask("staff.first.example.test")).status).toBe(404);
    expect((await oldAvailability()).status).toBe(200);
    await install();
    await worker!.onStaffCertificate!(new AbortController().signal);
    expect((await ask()).status).toBe(401);
    cookie = await outsideCookie(suite.db, venue.managerId, hostname);
    expect((await ask()).status).toBe(200);
    expect((await ask("staff.first.example.test")).status).toBe(404);
    expect((await oldAvailability()).status).toBe(404);
    await f.client.setRemoteAccess(false, async () => {});
    expect((await ask()).status).toBe(404);
    expect(
      (await served.staff!(new Request(`https://${hostname}/public/availability`))).status,
    ).toBe(404);
    await f.client.setRemoteAccess(true, async () => {});
    expect((await ask()).status).toBe(404);
    await client.setOutsideDashboard(true, async () => {});
    cookie = await outsideCookie(suite.db, venue.managerId, hostname);
    expect((await ask()).status).toBe(200);
    await f.client.revoke(async () => {});
    expect((await ask()).status).toBe(404);
  } finally {
    await running?.close();
    for (const spy of [reports, notices, reminders, roles, gates, cloud]) spy.mockRestore();
    job.mockRestore();
    await f.close();
  }
}, 60000);

const deployments = ["production", "preproduction"] as const;
it.each(deployments)(
  "serves the %s guest menu over HTTPS",
  (environment) => expectGuestBoot(environment),
  60_000,
);
it("opens only the private staff socket in production with Dashboard access on and no guest socket", async () => {
  await expectGuestBoot("production", false);
}, 60_000);

it("serves live availability over HTTPS for the seeded ordering area", async () => {
  await expectGuestBoot("preproduction", true, true);
}, 60_000);

async function expectGuestBoot(
  environment: (typeof deployments)[number],
  guestConfigured = true,
  ordering = false,
) {
  const production = environment === "production";
  const hostname = "staff.waitron.local";
  let state: "ready" | "unconfigured" = "ready";
  let assignedName = hostname;
  const f = await installationFixture(undefined, {
    environment: production ? "production" : "test",
    remoteAccess: () => ({
      state,
      configuration: {
        staffHostname: assignedName,
        publicHostname: "menu.example.test",
        publicHostnames: ["menu.example.test", "v-1.example.test"],
      },
    }),
  });
  const control = await mkdtemp("/tmp/wt-menu-");
  const guest = join(control, "customer-menu.sock");
  const staff = join(control, "staff.sock");
  const cloud = vi.spyOn(cloudApi, "mountCloudApi");
  const dashboard = vi.spyOn(management, "mountManagementApi");
  const view = vi.spyOn(menuView, "createPublicMenuView");
  const bookingMails = vi.spyOn(bookingMail, "bookingMails");
  const origin = vi.spyOn(cloudClient, "loadCloudOrigin").mockReturnValue(f.options.origin);
  let worker: Parameters<typeof jobs.cloudConnectionJob>[0] | undefined;
  const realJob = jobs.cloudConnectionJob;
  const job = vi.spyOn(jobs, "cloudConnectionJob").mockImplementation((options) => {
    worker = options;
    return { ...realJob(options), applies: () => false };
  });
  let running: StartedServer | undefined;
  try {
    const venue = await setupVenue(suite.db);
    await seedModuleSettings(suite.db, { "fiscal-none": false, bookings: true });
    await stampDeployment(suite.db, environment);
    const visitor = { code: crypto.randomUUID(), label: "Garden" };
    const zone = await seedZone(suite.db, { name: "Garden" });
    await withTransaction(suite.db, async (tx) => {
      await saveCloudVenueId(tx, f.venueId);
      const person = await seedPerson(tx);
      await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en"] });
      const menu = await createMenu(tx, { name: "Lunch" });
      await addProductToMenu(tx, { menuId: menu.id, productId: venue.coffeeId });
      await publishMenu(tx, menu.id, (await previewMenu(tx, menu.id)).hash, person);
      if (ordering) {
        const { id } = await saveMenuPeriod(tx, zone.departmentId, {
          name: "Lunch",
          menuId: menu.id,
          staffMenuIds: [],
        });
        const now = new Date();
        await replaceMenuWeek(
          tx,
          zone.departmentId,
          Array.from({ length: 7 }, (_, weekday) => ({
            weekday,
            slots:
              weekday === (now.getUTCDay() + 3) % 7
                ? [{ periodId: id, startsAt: "11:00", endsAt: "15:00" }]
                : [],
          })),
          now,
          1,
        );
      }
      await saveCustomerMenuOnlineSettings(tx, menu.id, {
        enabled: true,
        address: "lunch",
        photos: "none",
        styleId: null,
      });
    });
    await f.client.setRemoteAccess(true, async () => {});
    await f.client.refresh();
    const migrations = join(f.stateDir, "migrations");
    await copyMigrationsRoot(migrations);
    const root = join(control, "web");
    await mkdir(join(root, "assets"), { recursive: true });
    await writeFile(
      join(root, "index.html"),
      '<html lang="en"><title>Menu</title><script type="application/json" id="customer-menu-data"></script></html>',
    );
    const chain = mintSelfSignedServerCert({
      now: new Date(),
      hostnames: [hostname],
      ipAddresses: [],
    });
    const install = async () => {
      await writeFile(join(f.stateDir, "cloud/staff.key"), chain.serverKeyPem, { mode: 0o600 });
      await writeFile(join(f.stateDir, "cloud/staff.crt"), chain.serverCertPem);
    };
    if (!production) await install();
    const env = {
      ...tradingBootEnv(suite.db, f.stateDir, venue.cfg.nodeId, migrations),
      WAITRON_ENV: environment,
      WAITRON_MANAGEMENT_RP_ID: "box.example.test",
      WAITRON_MANAGEMENT_ORIGIN: "https://box.example.test",
      ...(!guestConfigured && { WAITRON_DASHBOARD_APP_DIR: root }),
      WAITRON_CUSTOMER_MENU_APP_DIR: root,
      WAITRON_CUSTOMER_MENU_SOCKET: guestConfigured ? guest : "",
      WAITRON_STAFF_SOCKET: staff,
    };
    running = await startServer(
      env,
      env,
      ordering ? { ...guestOrderHost(zone.id, visitor, loadKeyRing(env)), guestBooking: true } : {},
    );
    expect(worker).toBeDefined();
    const onCertificate = worker?.onStaffCertificate;
    if (!guestConfigured) {
      expect(onCertificate).toBeTypeOf("function");
      await install();
      const client = cloudClient.createCloudConnection({ ...f.options, nodeId: venue.cfg.nodeId });
      await client.setOutsideDashboard(true, async () => {});
      const check = cloud.mock.calls.at(-1)![1].checkOutsideDashboard;
      expect(check).toBeTypeOf("function");
      let attempts = 0;
      const probe = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
        if (String(url) !== `https://${hostname}/`) throw new Error("Unexpected address");
        if (init?.redirect !== "error") throw new Error("Redirects must be refused");
        if (++attempts === 1) throw new Error("Tunnel starting");
        if (attempts === 5)
          await new Promise((_, reject) =>
            init?.signal?.addEventListener("abort", () => reject(new Error("Timed out"))),
          );
        const result =
          attempts === 4 ? await read("/", init.method, {}, undefined, staff) : { status: 503 };
        return new Response(null, { status: result.status ?? 500 });
      });
      try {
        await check!(hostname);
        expect(attempts).toBe(4);
        await expect(check!(hostname)).rejects.toMatchObject({ code: "cloud.tunnel_unavailable" });
      } finally {
        probe.mockRestore();
      }
      expect((await stat(staff)).isSocket()).toBe(true);
      await expect(stat(guest)).rejects.toMatchObject({ code: "ENOENT" });
      const close = cloud.mock.calls.at(-1)![1].closeOutsideListener!;
      await close();
      expect((await stat(staff)).isSocket()).toBe(true);
      await client.setOutsideDashboard(false, async () => {});
      await close();
      await expect(stat(staff)).rejects.toMatchObject({ code: "ENOENT" });
      return;
    }
    if (production) {
      await expect(stat(guest)).rejects.toMatchObject({ code: "ENOENT" });
      await expect(stat(staff)).rejects.toMatchObject({ code: "ENOENT" });
      await worker!.plannedHandover?.(new AbortController().signal);
      const steady = performance.now.bind(performance);
      const later = vi.spyOn(performance, "now").mockImplementation(() => steady() + 5 * 60_000);
      try {
        const bell = await fetch(`http://127.0.0.1:${httpPort()}/management-api/alerts`, {
          headers: { cookie: venue.managerCookie },
        });
        expect(await bell.json()).toMatchObject({
          alerts: expect.arrayContaining([
            expect.objectContaining({ code: "customer_menu.unreachable", screen: "cloud" }),
          ]),
        });
      } finally {
        later.mockRestore();
      }
      await install();
      expect(onCertificate).toBeTypeOf("function");
      await onCertificate!(new AbortController().signal);
    }
    expect((await stat(guest).catch(() => undefined))?.isSocket()).toBe(true);
    if (production) await expect(stat(staff)).rejects.toMatchObject({ code: "ENOENT" });
    else expect((await stat(staff)).isSocket()).toBe(true);
    function read(
      path = "/en/menu/lunch",
      method = "GET",
      headers: Record<string, string> = {},
      payload?: string,
      socketPath = guest,
    ) {
      return new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
        const req = request(
          {
            method,
            socketPath,
            path,
            servername: hostname,
            ca: chain.caCertPem,
            agent: false,
            checkServerIdentity: (_name, cert) => checkServerIdentity(hostname, cert),
            headers: { Host: hostname, ...headers },
          },
          async (res) => {
            let body = "";
            for await (const chunk of res) body += chunk;
            resolve({ status: res.statusCode, body });
          },
        );
        req
          .on("error", reject)
          .setTimeout(4000, () => req.destroy(new Error("Guest menu timed out")))
          .end(payload);
      });
    }
    expect(await read()).toMatchObject({
      status: 200,
      body: expect.stringContaining(
        'property="og:url" content="https://menu.example.test/en/menu/lunch"',
      ),
    });
    const published = await read();
    expect(published.body).toContain(`"cloudOrigin":"${f.options.origin}"`);
    expect(published.body).toContain("Coffee");
    expect(published.body).not.toContain('"ordering":');
    const links = bookingMails.mock.calls[0]![0].links;
    expect(await links?.origin()).toBe(ordering ? "https://menu.example.test" : undefined);
    expect(links !== undefined).toBe(ordering);
    const table = await read("/_order/t/" + visitor.code);
    expect(table.status).toBe(ordering ? 200 : 404);
    if (ordering) {
      expect(table.body).toContain('"label":"Garden"');
      const payment = {
        paymentsEnabled: expect.any(Boolean),
        invoiceEmailAvailable: expect.any(Function),
      };
      expect(view.mock.calls[0]?.[2]?.payment).toMatchObject(payment);
      expect(dashboard.mock.calls[0]?.[1]).toMatchObject(payment);
      expect(view.mock.calls[0]).toHaveLength(5);
      expect(view.mock.calls[0]?.[4]).toMatchObject({
        reader: expect.any(Function),
        saves: expect.anything(),
        ring: expect.anything(),
        core: expect.anything(),
        room: expect.anything(),
        log: expect.anything(),
        now: expect.any(Function),
        ready: expect.any(Function),
      });
      expect(view.mock.calls[0]?.[2]?.payment).toMatchObject({
        backend: expect.anything(),
        clock: expect.anything(),
        admission: expect.anything(),
      });
    }
    const availability = await read("/_order/api/live/" + zone.id);
    if (ordering) {
      expect(availability.status).toBe(200);
      expect(JSON.parse(availability.body).ordering.state).toBe("closed");
    } else expect(availability.status).toBe(404);
    const bookingAnswers = [];
    for (const [method, path, payload] of [
      ["POST", "bookings", "{}"],
      ["GET", "booking"],
      ["GET", "place/room"],
      ["POST", "booking/change", "{}"],
      ["POST", "booking/cancel", "{}"],
    ] as const) {
      const headers = {
        Origin: "https://menu.example.test",
        "Content-Type": "application/json",
      };
      const reply = await read("/_book/api/" + path, method, headers, payload);
      bookingAnswers.push([path, reply.status]);
    }
    expect(bookingAnswers).toEqual([
      ["bookings", ordering ? 400 : 404],
      ["booking", ordering ? 401 : 404],
      ["place/room", 404],
      ["booking/change", ordering ? 401 : 404],
      ["booking/cancel", ordering ? 401 : 404],
    ]);
    const check = "/_order/api/check";
    if (ordering) {
      const pass = /"pass":"([^"]+)"/.exec(table.body)?.[1];
      expect(pass).toBeUndefined();
      expect(table.body).toContain('"visit":true');
      const headers = {
        Origin: "https://menu.example.test",
        "Content-Type": "application/json",
      };
      const payload = JSON.stringify({
        menuVersionId: crypto.randomUUID(),
        expectedTotal: "0.01",
        dishes: [
          {
            kind: "dish",
            key: "a",
            quantity: 1,
            menuItemId: crypto.randomUUID(),
            variantId: null,
            options: [],
            extras: [],
          },
        ],
      });
      const post = (body: string, changes = {}) =>
        read(check, "POST", { ...headers, ...changes }, body);
      expect((await read(check, "POST")).status).toBe(403);
      expect((await post(payload, { Origin: "https://v-1.example.test" })).status).toBe(401);
      expect((await post(payload, { Origin: "null" })).status).toBe(403);
      expect((await post(payload, { Authorization: "Bearer " + visitor.code })).status).toBe(401);
      expect((await post(payload, { "Content-Type": "text/plain" })).status).toBe(400);
      expect((await post(payload.padEnd(65537))).status).toBe(413);
      expect((await post(payload.padEnd(65536))).status).toBe(401);
      const collection = { at: null, name: "Sam", email: "sam@example.org", language: "en" };
      const submissionId = crypto.randomUUID();
      const cancel = await read(
        "/_order/api/cancel",
        "POST",
        headers,
        JSON.stringify({ submissionId }),
      );
      expect(cancel.status).toBe(401);
      expect(JSON.parse(cancel.body).error.code).toBe("pass.invalid");
      const order = JSON.stringify({ ...JSON.parse(payload), submissionId, collection });
      for (const path of [check, "/_order/api/orders"]) {
        const reply = await read(path, "POST", { ...headers, Authorization: "" }, order);
        expect(reply.status).toBe(409);
        expect(JSON.parse(reply.body).error.code).toBe("ordering.not_open");
      }
      const pay = await read(
        "/_order/api/payments",
        "POST",
        headers,
        JSON.stringify({ submissionId, collection: { expectedTotal: "0.01" } }),
      );
      expect(pay.status).toBe(401);
      expect(JSON.parse(pay.body).error.code).toBe("pass.invalid");
      const payment = await read("/_order/api/payments/" + submissionId);
      expect(JSON.parse(payment.body).error.code).toBe("payment.unknown");
      const live = await read("/_order/api/live/collect");
      expect(JSON.parse(live.body).ordering.state).toBe("off");
    } else {
      expect((await read(check, "POST")).status).toBe(404);
      expect((await read("/_order/api/cancel", "POST")).status).toBe(404);
      expect((await read("/_order/api/orders", "POST")).status).toBe(404);
      expect((await read("/_order/api/payments", "POST")).status).toBe(404);
      expect((await read("/_order/api/live/collect")).status).toBe(404);
    }
    expect((await read("/management-api/session/me")).status).toBe(404);
    if (production) await expect(stat(staff)).rejects.toMatchObject({ code: "ENOENT" });

    assignedName = "changed.example.test";
    await f.client.refresh();
    expect((await read()).status).toBe(production ? 404 : 200);
    assignedName = hostname;
    state = "unconfigured";
    await f.client.refresh();
    expect((await read()).status).toBe(404);
    state = "ready";
    await f.client.refresh();
    await f.client.setRemoteAccess(false, async () => {});
    expect((await read()).status).toBe(404);
    await f.client.setRemoteAccess(true, async () => {});
    expect((await read()).status).toBe(200);
    f.offline();
    await expect(f.client.revoke(async () => {})).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    expect((await read()).status).toBe(404);
    f.online();
    await f.client.refresh();
    expect(f.isRevoked()).toBe(true);
    expect((await read()).status).toBe(404);
  } finally {
    await running?.close();
    job.mockRestore();
    cloud.mockRestore();
    dashboard.mockRestore();
    view.mockRestore();
    bookingMails.mockRestore();
    origin.mockRestore();
    await f.close();
    await rm(control, { recursive: true, force: true });
  }
}
