import { requireManagementChangeFromOwnPage } from "./own-page.js";
import { EventEmitter } from "node:events";
import { LiveEvents, mountLiveApi } from "./live-api.js";
import { loadKeyRing } from "@waitron/credentials";
import {
  addProductToMenu,
  cancelMenuPublication,
  createMenu,
  createProduct,
  deleteMenu,
  menuVersions,
  previewMenu,
  publishMenu,
  queueMenuPublication,
  updateMenuItem,
  readCustomerMenuOnlineSettings,
  saveCustomerMenuOnlineSettings,
} from "@waitron/menu";
import { menus, settings, readVenueSettings } from "@waitron/db";
import { readArchiveSettings, writeArchiveSettings } from "./archive-settings.js";
import { createTurns } from "./backup-turns.js";
import { createCloudBootConnection, preparationGoLive } from "./cloud-boot-connection.js";
import { createPublicMenuView } from "./customer-menu-public-view.js";

import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { createStaffApp } from "./cloud-remote.js";
import { Hono } from "hono";
import { getRequestListener } from "@hono/node-server";
import { createServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { mintBoxAuthority } from "./testing/box-authority.js";
import { chromium } from "playwright";
import { mountCloudSignInCallback } from "./cloud-sign-in-callback.js";
import { retainHttpListener } from "./testing/retained-http-listener.js";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { seedVenueSettings, seedTaxpayer } from "@waitron/db/testing/seed.js";
import { eq, sql } from "drizzle-orm";
import { expect, it, onTestFinished, vi } from "vitest";
import { type Transaction, withTransaction, withFoldedPersonChanges } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  persons,
  dashboardSessions,
  startManagementSession,
  hashPin,
  hashSessionToken,
} from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { cloudArchiveAvailable } from "./cloud-archive-target.js";
import { createCloudConnection } from "./cloud-client.js";
import { mountCloudApi } from "./cloud-api.js";
import { outsideCookie, setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import type { ReplacementView } from "./cloud-replacement.js";
import { cloudFixture } from "../test/cloud-fixture.js";
import {
  whileCloudBusy,
  installationFixture,
  outsideInstallation,
} from "../test/cloud-installation-fixture.js";
import { restoredBox } from "../test/restored-cloud-box.js";
import { publishFreshKey } from "./testing/tunnel-program.js";
import { createHash, randomBytes, randomUUID } from "node:crypto";
const boxByNumber = "https://192.0.2.10:8443";
function managementApp() {
  const app = new Hono();
  app.use(
    "*",
    requireManagementChangeFromOwnPage(
      async (origin) => origin === "https://venue.test",
      () => {},
    ),
  );
  return app;
}
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60000,
});
async function person(role: "manager" | "staff", displayName: string = role) {
  return withTransaction(suite.db, async (tx) => {
    const [p] = await seedPersons(tx, { displayName, pinHash: hashPin("1234"), role });
    const session = await startManagementSession(tx, { method: "password", personId: p!.id });
    await setFreshManagementSignIn(tx, session.token);
    return { id: p!.id, session: session.token, cookie: `${MANAGEMENT_COOKIE}=${session.token}` };
  });
}
const setManagerRights = (rights: string[]) =>
  withTransaction(suite.db, async (tx) => {
    tx.run(
      sql`update roles set permissions = ${JSON.stringify(rights)} where built_in_key = 'manager'`,
    );
  });
it("shows only the public menu origin to a signed-in menu manager without touching their session", async () => {
  const f = await installationFixture(undefined, {
    remoteAccess: () => ({
      state: "ready",
      configuration: { publicHostname: "cafe.example.test", staffHostname: "staff.example.test" },
    }),
  });
  try {
    expect((await f.client.refresh()).installation?.state).toBe("active");
    const manager = await person("manager");
    const staff = await person("staff");
    const app = new Hono();
    const isPrimary = vi.fn(() => true);
    mountCloudApi(
      app,
      {
        db: suite.db,
        connection: f.client,
        managementOrigin: "https://venue.test",
        isPrimary,
      },
      () => {},
    );
    const read = (cookie = manager.cookie) =>
      app.request("/management-api/cloud/customer-menu", { headers: { cookie } });
    expect((await read("")).status).toBe(401);
    const refused = await read(staff.cookie);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({
      error: { code: "authorization.not_permitted", params: { permission: "menu.manage" } },
    });
    const oldActivity = new Date(Date.now() - 60000).toISOString();
    const session = eq(dashboardSessions.tokenHash, hashSessionToken(manager.session));
    await suite.db.update(dashboardSessions).set({ lastSeenAt: oldActivity }).where(session);
    const answer = await read();
    expect(answer.status).toBe(200);
    expect(answer.headers.get("Cache-Control")).toBe("no-store");
    expect(await answer.json()).toEqual({ status: "ready", origin: "https://cafe.example.test" });
    expect(
      await suite.db
        .select({ seen: dashboardSessions.lastSeenAt })
        .from(dashboardSessions)
        .where(session),
    ).toEqual([{ seen: oldActivity }]);
    isPrimary.mockReturnValueOnce(true).mockReturnValueOnce(false);
    expect(await (await read()).json()).toEqual({ status: "unavailable" });
    const collection = (purpose = "collection") =>
      app.request("/management-api/cloud/customer-menu?purpose=" + purpose, {
        headers: { cookie: manager.cookie },
      });
    await setManagerRights(["menu.manage"]);
    expect((await read()).status).toBe(200);
    expect((await collection()).status).toBe(403);
    await setManagerRights(["venue.configure"]);
    expect((await read()).status).toBe(403);
    expect((await collection("other")).status).toBe(403);
    expect(await (await collection()).json()).toEqual({
      status: "ready",
      origin: "https://cafe.example.test",
    });
    vi.spyOn(f.client, "customerMenuStatus").mockImplementationOnce(async () => {
      await setManagerRights(["menu.manage"]);
      return { status: "ready", origin: "https://cafe.example.test" };
    });
    expect((await collection()).status).toBe(403);
  } finally {
    await f.close();
  }
});

it.each(["replacement/check", "error-reports", "outside-dashboard", "remote-access", "start"])(
  "checks the page independently of the box address for %s",
  async (action) => {
    const manager = await person("manager");
    await setBuiltInRoleForTest(suite.db, manager.id, "admin");
    const app = managementApp();
    const setEnabled = vi.fn(async (enabled: boolean) => enabled);
    mountCloudApi(
      app,
      {
        db: suite.db,
        managementOrigin: "https://venue.test",
        isPrimary: () => true,
        errorReports: { enabled: async () => false, setEnabled },
      },
      () => {},
    );
    const send = (headers: Record<string, string>) =>
      app.request(boxByNumber + "/management-api/cloud/" + action, {
        method: "POST",
        headers: { cookie: manager.cookie, "content-type": "application/json", ...headers },
        body: action === "start" || action === "replacement/check" ? "{}" : '{"enabled":false}',
      });
    const refused = await send({ origin: "https://192.0.2.10:8444" });
    expect(refused.status).toBe(403);
    expect((await refused.json()).error.code).toBe("management.origin_refused");
    expect(setEnabled).not.toHaveBeenCalled();
    const pages: Record<string, string>[] = [
      { origin: boxByNumber },
      {},
      { "sec-fetch-site": "same-origin" },
    ];
    for (const headers of pages) {
      const answer = await send(headers);
      if (action === "error-reports") expect(await answer.json()).toEqual({ enabled: false });
      else expect(await answer.json()).toMatchObject({ error: { code: "cloud.not_configured" } });
    }
  },
);
it("changes error reporting offline and reports the local choice", async () => {
  const manager = await person("manager");
  const app = managementApp();
  let enabled = false;
  mountCloudApi(
    app,
    {
      db: suite.db,
      managementOrigin: "https://venue.test",
      isPrimary: () => true,
      errorReports: {
        enabled: async () => enabled,
        setEnabled: async (next, _initial, actor) => {
          expect(actor).toBe(manager.id);
          return (enabled = next);
        },
      },
    },
    () => {},
  );
  const response = await app.request("/management-api/cloud/error-reports", {
    method: "POST",
    headers: {
      cookie: manager.cookie,
      origin: "https://venue.test",
      "content-type": "application/json",
    },
    body: '{"enabled":true}',
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ enabled: true });
  const status = await app.request("/management-api/cloud/status", {
    headers: { cookie: manager.cookie },
  });
  expect(await status.json()).toMatchObject({ errorReportsEnabled: true });
});

it("adds the venue's own name to the status, and leaves a blank one out", async () => {
  const manager = await person("manager");
  await seedTaxpayer(suite.db);
  const app = new Hono();
  mountCloudApi(
    app,
    { db: suite.db, managementOrigin: "https://venue.test", isPrimary: () => true },
    () => {},
  );
  const readStatus = async () =>
    (
      await app.request("/management-api/cloud/status", { headers: { cookie: manager.cookie } })
    ).json();
  expect(await readStatus()).not.toHaveProperty("venueName");
  await seedVenueSettings(suite.db, { name: "Bar Sol" });
  expect(await readStatus()).toMatchObject({ venueName: "Bar Sol" });
});

it("adds an example error report to the status on a release build, and none otherwise", async () => {
  const manager = await person("manager");
  const app = new Hono();
  mountCloudApi(
    app,
    {
      db: suite.db,
      managementOrigin: "https://venue.test",
      isPrimary: () => true,
      errorReports: {
        enabled: async () => false,
        setEnabled: async (next) => next,
      },
    },
    () => {},
  );
  const readStatus = async () =>
    (await (
      await app.request("/management-api/cloud/status", { headers: { cookie: manager.cookie } })
    ).json()) as Record<string, unknown>;
  expect(await readStatus()).not.toHaveProperty("errorReportExample");
  try {
    vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version: "1.10.0" });
    const example = JSON.parse((await readStatus()).errorReportExample as string);
    expect(example).toMatchObject({ code: "route.dish_not_sent", version: "1.10.0" });
  } finally {
    vi.unstubAllGlobals();
  }
});

it("refuses a malformed error reporting change, and answers one on a box without reporting", async () => {
  const manager = await person("manager");
  const app = managementApp();
  mountCloudApi(
    app,
    { db: suite.db, managementOrigin: "https://venue.test", isPrimary: () => true },
    () => {},
  );
  const change = (body: string) =>
    app.request("/management-api/cloud/error-reports", {
      method: "POST",
      headers: {
        cookie: manager.cookie,
        origin: "https://venue.test",
        "content-type": "application/json",
      },
      body,
    });
  for (const body of ['{"enabled":"yes"}', '{"enabled":true,"extra":1}', "null"]) {
    const refused = await change(body);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: { code: "cloud.request_invalid", params: {} } });
  }
  const unconfigured = await change('{"enabled":true}');
  expect(unconfigured.status).toBe(409);
  expect(await unconfigured.json()).toEqual({
    error: { code: "cloud.not_configured", params: {} },
  });
  const foreign = await app.request("/management-api/cloud/error-reports", {
    method: "POST",
    headers: { cookie: manager.cookie, origin: "https://other.test" },
    body: '{"enabled":true}',
  });
  expect(foreign.status).toBe(403);
  expect(await foreign.json()).toEqual({
    error: { code: "management.origin_refused", params: {} },
  });
});

it("refuses a malformed Cloud sign-in, and answers a well-formed one on a box without a connection", async () => {
  const manager = await person("manager");
  const app = new Hono();
  mountCloudApi(
    app,
    { db: suite.db, managementOrigin: "https://venue.test", isPrimary: () => true },
    () => {},
  );
  const signIn = async (action: "start" | "return", body: string) => {
    const response = await app.request(`/management-api/cloud/sign-in/${action}`, {
      method: "POST",
      headers: {
        cookie: manager.cookie,
        origin: "https://venue.test",
        "content-type": "application/json",
      },
      body,
    });
    return [response.status, ((await response.json()) as { error: { code: string } }).error.code];
  };
  const tab = "0123abcd-0123-4abc-8abc-0123456789ab";
  for (const body of ["null", "[]", JSON.stringify({ tab: "not-a-tab" })])
    expect(await signIn("start", body)).toEqual([400, "cloud.request_invalid"]);
  expect(await signIn("start", JSON.stringify({ tab, extra: 1 }))).toEqual([
    400,
    "cloud.request_invalid",
  ]);
  expect(await signIn("start", JSON.stringify({ tab }))).toEqual([409, "cloud.not_configured"]);
  expect(await signIn("return", JSON.stringify({ tab }))).toEqual([409, "cloud.not_configured"]);
});

it("refuses error reporting changes without Manage backups, updates and certificates", async () => {
  const staff = await person("staff");
  const app = new Hono();
  const setEnabled = vi.fn(async () => true);
  mountCloudApi(
    app,
    {
      db: suite.db,
      managementOrigin: "https://venue.test",
      isPrimary: () => true,
      errorReports: { enabled: async () => false, setEnabled },
    },
    () => {},
  );
  const response = await app.request("/management-api/cloud/error-reports", {
    method: "POST",
    headers: {
      cookie: staff.cookie,
      origin: "https://venue.test",
      "content-type": "application/json",
    },
    body: '{"enabled":true}',
  });
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({
    error: { code: "authorization.not_permitted", params: { permission: "system.manage" } },
  });
  expect(setEnabled).not.toHaveBeenCalled();
});

it.each(["start", "return"] as const)(
  "names the box's own address when Cloud sign-in %s is pressed at another of its addresses",
  async (action) => {
    const [manager, staff] = [await person("manager"), await person("staff")];
    const startSignIn = vi.fn();
    const returnSignIn = vi.fn();
    let primary = true;
    const app = new Hono();
    mountCloudApi(
      app,
      {
        db: suite.db,
        connection: { startSignIn, returnSignIn } as never,
        managementOrigin: "https://venue.test",
        isPrimary: () => primary,
      },
      () => {},
    );
    const box = "https://192.168.1.20:8443";
    const remote = createStaffApp(app, async () => box);
    const send = async (
      headers: { cookie?: string; origin?: string; "sec-fetch-site"?: string },
      to: Pick<Hono, "request"> = app,
    ) => {
      const response = await to.request(`${box}/management-api/cloud/sign-in/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({ tab: "b4956e37-9545-4a3c-aae3-02376eb53efa" }),
      });
      return [response.status, await response.json()];
    };
    const refused = [403, { error: { code: "authorization.not_permitted", params: {} } }];
    const { cookie } = manager;
    expect(await send({ cookie, origin: box })).toEqual([
      403,
      { error: { code: "cloud.wrong_address", params: { address: "https://venue.test" } } },
    ]);
    expect(await send({ cookie, origin: "https://other.test" })).toEqual(refused);
    expect(await send({ cookie, origin: box, "sec-fetch-site": "cross-site" })).toEqual(refused);
    expect(await send({ cookie })).toEqual(refused);
    expect(await send({ cookie, origin: box }, remote)).toEqual(refused);
    expect(await send({ origin: box })).toEqual(refused);
    expect(await send({ cookie: staff.cookie, origin: box })).toEqual(refused);
    primary = false;
    expect(await send({ cookie, origin: box })).toEqual(refused);
    expect(startSignIn).not.toHaveBeenCalled();
    expect(returnSignIn).not.toHaveBeenCalled();
  },
);

it.each([
  ["start", "https://other.test", true, 403, "authorization.not_permitted"],
  ["return", "https://other.test", true, 403, "authorization.not_permitted"],
  ["start", "https://venue.test", false, 400, "management_session.proof_required"],
  ["return", "https://venue.test", false, 400, "management_session.proof_required"],
  ["start", "https://venue.test", true, 409, "cloud.not_configured"],
] as const)(
  "checks the caller of Cloud sign-in %s from %s with fresh proof %s",
  async (action, origin, fresh, status, code) => {
    const manager = await person("manager");
    if (!fresh)
      await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, manager.session, false));
    const app = new Hono();
    mountCloudApi(
      app,
      { db: suite.db, managementOrigin: "https://venue.test", isPrimary: () => true },
      () => {},
    );
    const response = await app.request(`/management-api/cloud/sign-in/${action}`, {
      method: "POST",
      headers: { cookie: manager.cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({
        tab: "b4956e37-9545-4a3c-aae3-02376eb53efa",
        ...(action === "return"
          ? {
              requestId: "b4956e37-9545-4a3c-aae3-02376eb53efb",
              state: randomBytes(32).toString("base64url"),
              code: randomBytes(32).toString("base64url"),
            }
          : {}),
      }),
    });
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: { code, params: {} } });
  },
);

it.each([
  [204, false, undefined, undefined],
  [400, false, undefined, "retry"],
  [409, false, undefined, "transfer_pending:https://cloud.example.test/account"],
  [204, true, undefined, "signed-in"],
  [409, true, "expired", "expired"],
  [409, true, "access_denied", "cancelled"],
  [409, false, "expired", "retry"],
] as const)(
  "returns across sites without the code in the URL (status %s, setup %s, error %s)",
  async (status, setup, error, outcome) => {
    const app = new Hono();
    const posts: { cookie?: string; from?: string; body: unknown }[] = [];
    const gets: (string | undefined)[] = [];
    const tab = randomBytes(16).toString("hex");
    const code = randomBytes(32).toString("base64url");
    const state = randomBytes(32).toString("base64url");
    const answer: Record<string, string> = error ? { error } : { code };
    const query = new URLSearchParams({
      request_id: "b4956e37-9545-4a3c-aae3-02376eb53efb",
      state,
      ...answer,
    });
    const callback = "/cloud/pairing/callback";
    const handler = getRequestListener(app.fetch);
    const authority = setup ? await mintBoxAuthority() : undefined;
    const listener = await retainHttpListener(
      "127.0.0.1",
      authority
        ? createHttpsServer({ key: authority.keyPem, cert: authority.certPem }, handler)
        : createServer(handler),
    );
    const protocol = setup ? "https" : "http";
    const box = `${protocol}://127.0.0.1:${listener.port}`;
    const cloud = `${protocol}://localhost:${listener.port}`;
    const destination = setup ? "/" : "/cloud";
    const tabKey = setup ? "waitron-setup-cloud-tab" : "waitron-cloud-sign-in-tab";
    const cookie = setup ? "__Host-waitron-setup-cloud" : MANAGEMENT_COOKIE;
    app.get(destination, (c) => c.html('<a href="' + cloud + '/login">Sign in</a>'));
    app.get("/login", (c) => c.html('<a href="' + box + callback + "?" + query + '">Return</a>'));
    app.use(callback, (c, next) => {
      gets.push(c.req.header("cookie"));
      return next();
    });
    if (setup) mountCloudSignInCallback(app, () => true, true);
    else
      mountCloudApi(
        app,
        { db: suite.db, managementOrigin: box, signInCallback: true, isPrimary: () => true },
        () => {},
      );
    const browser = await chromium.launch().catch(async (error) => {
      await listener.close();
      throw error;
    });
    try {
      const page = await browser.newPage({ ignoreHTTPSErrors: setup });
      await page.context().addCookies([
        {
          name: cookie,
          value: "test-session",
          url: box,
          sameSite: "Strict",
          ...(setup && { secure: true }),
        },
      ]);
      // Intercept only the box-side receiver. The browser still sends the actual same-origin request.
      await page.route(
        setup ? "**/setup-api/cloud/sign-in/return" : "**/management-api/cloud/sign-in/return",
        async (route) => {
          const headers = await route.request().allHeaders();
          posts.push({
            cookie: headers.cookie,
            ...(headers.referer === undefined ? {} : { from: headers.referer }),
            body: route.request().postDataJSON(),
          });
          await route.fulfill(
            status === 204
              ? { status }
              : {
                  status,
                  json: outcome?.startsWith("transfer_pending:")
                    ? {
                        error: {
                          code: "cloud.binding_conflict",
                          params: {
                            reason: "transfer_pending",
                            accountUrl: "https://cloud.example.test/account",
                          },
                        },
                      }
                    : { error: { code: "management_session.proof_required", params: {} } },
                },
          );
        },
      );
      await page.goto(box + destination);
      await page.evaluate(([key, marker]) => sessionStorage.setItem(key!, marker!), [tabKey, tab]);
      await page.getByRole("link", { name: "Sign in" }).click();
      await page.waitForURL(cloud + "/login");
      const callbackResponse = page.waitForResponse((r) =>
        r.url().startsWith(box + callback + "?"),
      );
      await page.getByRole("link", { name: "Return" }).click();
      const response = await callbackResponse;
      expect(response.status()).toBe(200);
      expect(response.headers()["cache-control"]).toBe("no-store");
      expect(response.headers()["referrer-policy"]).toBe("no-referrer");
      await page.waitForURL(box + destination);
      expect(gets).toEqual([undefined]);
      expect(posts).toEqual([
        {
          cookie: `${cookie}=test-session`,
          body: { requestId: query.get("request_id"), state, ...answer, tab },
        },
      ]);
      const saved = await page.evaluate(() => ({ ...sessionStorage }));
      expect(saved).toEqual({
        [tabKey]: tab,
        ...(outcome && {
          [setup ? "waitron-setup-cloud-result" : "waitron-cloud-sign-in-result"]: outcome,
        }),
      });
      await page.goBack();
      expect(page.url()).toBe(cloud + "/login");
    } finally {
      await browser.close();
      await listener.close();
    }
  },
);

it("allows only the Cloud return script and the two styles drawn in its card", async () => {
  const app = new Hono();
  mountCloudSignInCallback(app, () => true);
  const response = await app.request("/cloud/pairing/callback", {
    headers: { "Accept-Language": "es-ES" },
  });
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain('<html lang="es">');
  expect(html).toMatch(/<main>\s*<header class="box-page-header">.*aria-label="Waitron"/);
  const policy = response.headers.get("content-security-policy")!.split("; ");
  for (const [tag, count] of [
    ["style", 2],
    ["script", 1],
  ] as const) {
    const blocks = [...html.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))];
    expect(blocks).toHaveLength(count);
    const hashes = blocks.map(
      ([, code]) => `'sha256-${createHash("sha256").update(code!).digest("base64")}'`,
    );
    expect(policy).toContain(`${tag}-src ${hashes.join(" ")}`);
  }
  expect(policy).toContain("default-src 'none'");
  expect(policy).toContain("connect-src 'self'");
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).toContain("base-uri 'none'");
});

it.each(["start", "complete", "revoke", "remote-access"] as const)(
  "requires confirmation before Cloud %s delegates or changes saved state",
  async (action) => {
    const f = await installationFixture();
    try {
      const manager = await person("manager");
      await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, manager.session, false));
      const connection = createCloudConnection(f.options);
      const effect = vi.spyOn(connection, action === "remote-access" ? "setRemoteAccess" : action);
      const before = await readFile(join(f.stateDir, "cloud/connection.json"), "utf8");
      const saved = JSON.parse(before) as { requestId: string };
      const app = new Hono();
      mountCloudApi(
        app,
        { db: suite.db, connection, managementOrigin: "https://venue.test", isPrimary: () => true },
        () => {},
      );
      const response = await app.request(`/management-api/cloud/${action}`, {
        method: "POST",
        headers: {
          cookie: manager.cookie,
          origin: "https://venue.test",
          "content-type": "application/json",
        },
        body: JSON.stringify(
          action === "remote-access"
            ? { enabled: true }
            : action === "complete"
              ? {
                  requestId: saved.requestId,
                  organisationId: f.organisationId,
                  legalBusinessId: f.legalBusinessId,
                }
              : {},
        ),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "management_session.proof_required", params: {} },
      });
      expect(effect).not.toHaveBeenCalled();
      expect(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8")).toBe(before);
    } finally {
      await f.close();
    }
  },
);
it.each(["prepare", "check", "reissue"] as const)(
  "requires confirmation before replacement %s",
  async (action) => {
    const manager = await person("manager");
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, manager.session, false));
    const effect = vi.fn(async () => ({ state: "awaiting_owner" }) as ReplacementView);
    const app = new Hono();
    mountCloudApi(
      app,
      {
        db: suite.db,
        managementOrigin: "https://venue.test",
        isPrimary: () => true,
        replacement: {
          status: async () => null,
          eligible: async () => true,
          approval: async () => null,
          hasProposal: async () => false,
          prepare: effect,
          check: effect,
          reissue: effect,
          recordStop: vi.fn(),
          exclusive: vi.fn(),
        },
      },
      () => {},
    );
    const response = await app.request(`/management-api/cloud/replacement/${action}`, {
      method: "POST",
      headers: {
        cookie: manager.cookie,
        origin: "https://venue.test",
        "content-type": "application/json",
      },
      body: "{}",
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "management_session.proof_required", params: {} },
    });
    expect(effect).not.toHaveBeenCalled();
  },
);
it("refuses a replacement step with a body, and reports one taken on a box without a connection", async () => {
  const manager = await person("manager");
  const prepare = vi.fn(async () => ({ state: "awaiting_owner" }) as ReplacementView);
  const app = new Hono();
  mountCloudApi(
    app,
    {
      db: suite.db,
      managementOrigin: "https://venue.test",
      isPrimary: () => true,
      replacement: {
        status: async () => null,
        eligible: async () => false,
        approval: async () => null,
        hasProposal: async () => false,
        prepare,
        check: prepare,
        reissue: prepare,
        recordStop: vi.fn(),
        exclusive: vi.fn(),
      },
    },
    () => {},
  );
  const step = (body: string) =>
    app.request("/management-api/cloud/replacement/prepare", {
      method: "POST",
      headers: {
        cookie: manager.cookie,
        origin: "https://venue.test",
        "content-type": "application/json",
      },
      body,
    });
  for (const body of ['{"force":true}', "[]"]) {
    const refused = await step(body);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: { code: "cloud.request_invalid", params: {} } });
  }
  expect(prepare).not.toHaveBeenCalled();
  const taken = await step("{}");
  expect(taken.status).toBe(200);
  expect(await taken.json()).toEqual({
    state: "not_connected",
    code: "",
    replacement: { state: "awaiting_owner" },
    replacementPending: true,
    replacementApproval: null,
    replacementError: null,
    replacementEligible: false,
    configured: false,
    isPrimary: true,
  });
  expect(prepare).toHaveBeenCalledOnce();
});
it.each(["complete", "revoke", "remote-access"] as const)(
  "rechecks confirmation inside Cloud %s before saving",
  async (action) => {
    const f = await installationFixture();
    try {
      const manager = await person("manager");
      const afterWait = async (authorize: () => Promise<void>) => {
        await withTransaction(suite.db, (tx) =>
          setFreshManagementSignIn(tx, manager.session, false),
        );
        await authorize();
      };
      const connection = {
        ...f.client,
        complete: (
          choice: Parameters<typeof f.client.complete>[0],
          authorize: () => Promise<void>,
        ) => f.client.complete(choice, () => afterWait(authorize)),
        revoke: (authorize: () => Promise<void>) => f.client.revoke(() => afterWait(authorize)),
        setRemoteAccess: (enabled: boolean, authorize: () => Promise<void>) =>
          f.client.setRemoteAccess(enabled, () => afterWait(authorize)),
      };
      const app = new Hono();
      mountCloudApi(
        app,
        { db: suite.db, connection, managementOrigin: "https://venue.test", isPrimary: () => true },
        () => {},
      );
      const before = await readFile(join(f.stateDir, "cloud/connection.json"), "utf8");
      const saved = JSON.parse(before) as { requestId: string };
      const response = await app.request(`/management-api/cloud/${action}`, {
        method: "POST",
        headers: {
          cookie: manager.cookie,
          origin: "https://venue.test",
          "content-type": "application/json",
        },
        body: JSON.stringify(
          action === "complete"
            ? {
                requestId: saved.requestId,
                organisationId: f.organisationId,
                legalBusinessId: f.legalBusinessId,
              }
            : action === "remote-access"
              ? { enabled: true }
              : {},
        ),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "management_session.proof_required", params: {} },
      });
      expect(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8")).toBe(before);
    } finally {
      await f.close();
    }
  },
);
it("rechecks confirmation inside Cloud start's Connect again before forgetting the Cloud venue", async () => {
  const f = await installationFixture();
  try {
    const manager = await person("manager");
    await f.client.revoke(async () => {});
    f.forgetPairings();
    const retire = vi.fn(async () => {});
    const connection = {
      ...f.client,
      start: (restart?: boolean, reconnect?: () => Promise<void>) =>
        f.client.start(
          restart,
          reconnect &&
            (async () => {
              await withTransaction(suite.db, (tx) =>
                setFreshManagementSignIn(tx, manager.session, false),
              );
              await reconnect();
            }),
        ),
    };
    const app = new Hono();
    mountCloudApi(
      app,
      {
        db: suite.db,
        connection,
        managementOrigin: "https://venue.test",
        isPrimary: () => true,
        replacement: {
          status: async () => null,
          eligible: async () => false,
          approval: async () => null,
          hasProposal: async () => false,
          prepare: vi.fn(),
          check: vi.fn(),
          reissue: vi.fn(),
          recordStop: vi.fn(),
          exclusive: (work) => work(retire),
        },
      },
      () => {},
    );
    const path = join(f.stateDir, "cloud/connection.json");
    const before = await readFile(path, "utf8");
    const response = await app.request("/management-api/cloud/start", {
      method: "POST",
      headers: {
        cookie: manager.cookie,
        origin: "https://venue.test",
        "content-type": "application/json",
      },
      body: JSON.stringify({ reconnect: true }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "management_session.proof_required", params: {} },
    });
    expect(await readFile(path, "utf8")).toBe(before);
    expect(await f.options.readVenueId()).toBe(f.venueId);
    expect(retire).not.toHaveBeenCalled();
  } finally {
    await f.close();
  }
});
it.each(["prepare", "check", "reissue"] as const)(
  "rechecks confirmation inside replacement %s",
  async (action) => {
    const manager = await person("manager");
    const change = async (authorize?: () => Promise<void>) => {
      await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, manager.session, false));
      await authorize?.();
      return { state: "awaiting_owner" } as ReplacementView;
    };
    const app = new Hono();
    mountCloudApi(
      app,
      {
        db: suite.db,
        managementOrigin: "https://venue.test",
        isPrimary: () => true,
        replacement: {
          status: async () => null,
          eligible: async () => true,
          approval: async () => null,
          hasProposal: async () => false,
          prepare: change,
          check: change,
          reissue: change,
          recordStop: async () => {},
          exclusive: vi.fn(),
        },
      },
      () => {},
    );
    const response = await app.request(`/management-api/cloud/replacement/${action}`, {
      method: "POST",
      headers: {
        cookie: manager.cookie,
        origin: "https://venue.test",
        "content-type": "application/json",
      },
      body: "{}",
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "management_session.proof_required", params: {} },
    });
  },
);
it("requires an administrator for both outside Dashboard changes and fresh proof to enable even without an app", async () => {
  const hostname = "staff.example.test";
  const f = await outsideInstallation(hostname);
  try {
    const connection = createCloudConnection({ ...f.options, nodeId: randomUUID() });
    await connection.refresh();
    await connection.setRemoteAccess(true, async () => {});
    const who = await person("manager");
    const app = managementApp();
    const managementOrigin = "https://venue.test";
    const bus = new LiveEvents();
    mountLiveApi(app, { db: suite.db, bus, resourceTypes: ["printers"] }, () => {});
    const outgoing = new EventEmitter();
    const close = vi.fn();
    let reachable = true;
    let installed = "old.example.test";
    let primary = true;
    mountCloudApi(
      app,
      {
        db: suite.db,
        managementOrigin,
        connection,
        isPrimary: () => primary,
        closeOutsideStreams: () => bus.closeOutside(),
        closeOutsideListener: close,
        outsideHostname: async () => installed,
        checkOutsideDashboard: async (name) => {
          expect(name).toBe(hostname);
          expect(await connection.outsideHostname()).toBe(hostname);
          if (!reachable) throw new AppError("cloud.tunnel_unavailable", {});
        },
      },
      () => {},
    );
    const url = "/management-api/cloud/outside-dashboard";
    const send = (enabled: unknown, origin = managementOrigin, cookie = who.cookie) =>
      (origin === "https://" + hostname ? createStaffApp(app, async () => origin) : app).request(
        (origin === "https://" + hostname ? origin : managementOrigin) + url,
        {
          method: "POST",
          headers: { cookie, origin, "content-type": "application/json" },
          body: JSON.stringify({ enabled }),
        },
        { outgoing },
      );
    for (const enabled of [true, false]) expect((await send(enabled)).status).toBe(403);
    await setBuiltInRoleForTest(suite.db, who.id, "admin");
    primary = false;
    expect((await send(true)).status).toBe(409);
    primary = true;
    expect((await send(false, "https://other.test")).status).toBe(403);
    expect((await send("false")).status).toBe(400);
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, who.session, false));
    expect((await (await send(true)).json()).error.code).toBe("management_session.proof_required");
    expect(await connection.outsideHostname()).toBeUndefined();
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, who.session));
    const stale = await outsideCookie(suite.db, who.id);
    expect(await (await send(true)).json()).toMatchObject({ outsideDashboardEnabled: true });
    const headers = {
      cookie: who.cookie,
      origin: managementOrigin,
      "content-type": "application/json",
    };
    for (const action of ["status", "refresh"]) {
      const request = action === "status" ? { headers } : { headers, method: "POST", body: "{}" };
      const view = async () =>
        (await app.request("/management-api/cloud/" + action, request)).json();
      installed = "old.example.test";
      expect(await view()).not.toHaveProperty("outsideDashboardHostname");
      installed = hostname;
      expect((await view()).outsideDashboardHostname).toBe(hostname);
    }
    const outside = "https://" + hostname;
    expect((await send(false, outside, stale)).status).toBe(401);
    const current = await outsideCookie(suite.db, who.id);
    const events =
      "/management-api/events?resources=" + encodeURIComponent('[{"type":"printers"}]');
    const staff = createStaffApp(app, async () => outside);
    const remote = (
      await staff.request(outside + events, { headers: { cookie: current } })
    ).body!.getReader();
    const local = (
      await app.request(events, { headers: { cookie: who.cookie } })
    ).body!.getReader();
    try {
      for (const reader of [remote, local])
        expect(new TextDecoder().decode((await reader.read()).value)).toContain("event: ready");
      const off = await whileCloudBusy(
        connection,
        async () => send(false, outside, current),
        async () => {
          await expect.poll(() => connection.outsideHostname()).toBeUndefined();
          await expect.poll(() => bus.subscriberCount).toBe(1);
        },
      );
      expect(await off.json()).toMatchObject({
        outsideDashboardEnabled: false,
        isRemote: true,
      });
      expect(await connection.outsideHostname()).toBeUndefined();
      await expect.poll(() => bus.subscriberCount).toBe(1);
      expect((await remote.read()).done).toBe(true);
      expect(close).not.toHaveBeenCalled();
      outgoing.emit("finish");
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      await remote.cancel();
      await local.cancel();
    }
    expect((await send(true)).status).toBe(200);
    expect((await send(false, outside, current)).status).toBe(401);
    expect((await send(false)).status).toBe(200);
    reachable = false;
    expect((await (await send(true)).json()).error.code).toBe("cloud.tunnel_unavailable");
    expect(await connection.outsideHostname()).toBeUndefined();
  } finally {
    await f.close();
  }
});

it("lets a manager toggle only remote access, with the same origin and primary checks as other Cloud writes", async () => {
  const f = await installationFixture();
  try {
    const manager = await person("manager"),
      staff = await person("staff"),
      app = managementApp();
    const connection = createCloudConnection(f.options);
    let primary = true;
    const closeStreams = vi.fn();
    const change = vi.spyOn(connection, "setRemoteAccess");
    mountCloudApi(
      app,
      {
        db: suite.db,
        closeOutsideStreams: closeStreams,
        connection,
        managementOrigin: "https://venue.test",
        isPrimary: () => primary,
      },
      () => {},
    );
    const send = (body: unknown, cookie = manager.cookie, origin = "https://venue.test") =>
      app.request("/management-api/cloud/remote-access", {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    for (const [cookie, origin, code] of [
      ["", "https://venue.test", "management_session.required"],
      [staff.cookie, "https://venue.test", "authorization.not_permitted"],
      [manager.cookie, "https://other.test", "management.origin_refused"],
    ]) {
      const reply = await send({ enabled: false }, cookie, origin);
      expect(reply.status).toBe(cookie === "" ? 401 : 403);
      expect((await reply.json()).error.code).toBe(code);
    }
    primary = false;
    expect((await (await send({ enabled: false })).json()).error.code).toBe("cloud.not_primary");
    primary = true;
    for (const body of [
      {},
      { enabled: "false" },
      { enabled: null },
      { enabled: true, extra: true },
    ]) {
      const reply = await send(body);
      expect(reply.status).toBe(400);
      expect((await reply.json()).error.code).toBe("cloud.request_invalid");
    }
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, manager.session, false));
    expect((await (await send({ enabled: false })).json()).remoteAccessEnabled).toBe(false);
    expect((await connection.status()).state).toBe("complete");
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, manager.session));
    expect((await (await send({ enabled: true })).json()).remoteAccessEnabled).toBe(true);
    expect(closeStreams).toHaveBeenCalledBefore(change);
  } finally {
    await f.close();
  }
});
for (const lost of ["primary", "session"] as const)
  it(`refuses a queued remote access change after losing ${lost}`, async () => {
    const f = await installationFixture();
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      const manager = await person("manager"),
        app = new Hono();
      const connection = createCloudConnection(f.options);
      let primary = true,
        enter!: () => void,
        queued!: () => void;
      const entered = new Promise<void>((resolve) => {
        enter = resolve;
      });
      const waiting = new Promise<void>((resolve) => {
        queued = resolve;
      });
      f.delay(async () => {
        enter();
        await hold;
      });
      const refreshing = connection.refresh();
      await entered;
      const original = connection.setRemoteAccess.bind(connection);
      vi.spyOn(connection, "setRemoteAccess").mockImplementation((...args) => {
        queued();
        return original(...args);
      });
      mountCloudApi(
        app,
        {
          db: suite.db,
          connection,
          managementOrigin: "https://venue.test",
          isPrimary: () => primary,
        },
        () => {},
      );
      const answer = app.request("/management-api/cloud/remote-access", {
        method: "POST",
        headers: {
          cookie: manager.cookie,
          origin: "https://venue.test",
          "content-type": "application/json",
        },
        body: JSON.stringify({ enabled: false }),
      });
      await waiting;
      if (lost === "primary") primary = false;
      else
        await suite.db
          .delete(dashboardSessions)
          .where(eq(dashboardSessions.tokenHash, hashSessionToken(manager.session)));
      release();
      await refreshing;
      const response = await answer;
      expect(response.status).toBe(lost === "primary" ? 409 : 401);
      expect((await response.json()).error.code).toBe(
        lost === "primary" ? "cloud.not_primary" : "management_session.required",
      );
      expect((await connection.status()).remoteAccessEnabled).toBe(true);
    } finally {
      release();
      await f.close();
    }
  });

it("distinguishes a local tunnel refusal from a Cloud outage in the actual management route", async () => {
  const f = await installationFixture();
  try {
    const manager = await person("manager"),
      app = new Hono();
    await writeFile(join(f.stateDir, "public-key"), randomBytes(32).toString("base64"));
    f.patch({
      services: ["continuous_backup", "remote_access", "retained_snapshots"].map((service) => ({
        service,
        state: "ready",
        configuration: {},
        health: "unknown",
        failure: null,
        observedAt: null,
      })),
    });
    const connection = createCloudConnection({ ...f.options, tunnelDir: f.stateDir });
    mountCloudApi(
      app,
      { db: suite.db, connection, managementOrigin: "https://venue.test", isPrimary: () => true },
      () => {},
    );
    const reply = await app.request("/management-api/cloud/refresh", {
      method: "POST",
      headers: {
        cookie: manager.cookie,
        origin: "https://venue.test",
        "content-type": "application/json",
      },
      body: "{}",
    });
    expect(reply.status).toBe(422);
    expect(await reply.json()).toEqual({ error: { code: "cloud.tunnel_unavailable", params: {} } });
    expect((await connection.status()).installation?.state).toBe("active");
  } finally {
    await f.close();
  }
});
it.each([
  ["cloud.tunnel_unavailable", 422, "placement_conflict"],
  ["cloud.tunnel_conflict", 409, "placement_conflict"],
  ["cloud.tunnel_plan_required", 403, "remote_plan_required"],
  ["cloud.tunnel_refused", 403, "permission_denied"],
] as const)(
  "returns the real tunnel refusal %s without changing the installation's control status",
  async (code, status, cloudError) => {
    const f = await installationFixture(undefined, {
      tunnel: async (_values, _saved, _req, res) => {
        res.writeHead(status === 422 ? 409 : status);
        res.end(JSON.stringify({ error: cloudError }));
      },
    });
    try {
      const manager = await person("manager"),
        tunnelDir = join(f.stateDir, "tunnel");
      await mkdir(tunnelDir);
      await writeFile(
        join(tunnelDir, "public-key"),
        code === "cloud.tunnel_unavailable" ? "invalid" : Buffer.alloc(32).toString("base64"),
      );
      const connection = createCloudConnection({ ...f.options, tunnelDir });
      const app = new Hono();
      mountCloudApi(
        app,
        { db: suite.db, connection, managementOrigin: "https://venue.test", isPrimary: () => true },
        () => {},
      );
      const answer = await app.request("/management-api/cloud/refresh", {
        method: "POST",
        headers: {
          cookie: manager.cookie,
          origin: "https://venue.test",
          "content-type": "application/json",
        },
        body: "{}",
      });
      expect(answer.status).toBe(status);
      expect(await answer.json()).toEqual({ error: { code, params: {} } });
      expect((await connection.status()).installation?.state).toBe("active");
    } finally {
      await f.close();
    }
  },
);
async function refusedTunnelRoute() {
  const keys: string[] = [];
  let primary = true;
  const f = await installationFixture(undefined, {
    tunnel: async (values, _saved, _req, res) => {
      keys.push(JSON.parse(String(values[7])).peerPublicKey);
      res.writeHead(409);
      res.end(JSON.stringify({ error: "placement_conflict" }));
    },
  });
  const manager = await person("manager"),
    tunnelDir = join(f.stateDir, "tunnel"),
    first = Buffer.alloc(32, 1).toString("base64");
  await mkdir(tunnelDir);
  await writeFile(join(tunnelDir, "public-key"), first);
  const app = new Hono();
  mountCloudApi(
    app,
    {
      db: suite.db,
      connection: createCloudConnection({ ...f.options, tunnelDir }),
      managementOrigin: "https://venue.test",
      isPrimary: () => primary,
    },
    () => {},
  );
  const press = () =>
    app.request("/management-api/cloud/refresh", {
      method: "POST",
      headers: {
        cookie: manager.cookie,
        origin: "https://venue.test",
        "content-type": "application/json",
      },
      body: "{}",
    });
  const stepDown = async () => {
    primary = false;
  };
  return { ...f, manager, keys, first, tunnelDir, press, stepDown };
}
it("makes a fresh tunnel key when Refresh status is pressed after a saved refusal", async () => {
  const f = await refusedTunnelRoute();
  const { keys, first, tunnelDir, press } = f;
  try {
    const fresh = Buffer.alloc(32, 2).toString("base64");
    expect((await press()).status).toBe(409);
    expect(keys).toEqual([first]);
    const pressed = press();
    await vi.waitFor(() => stat(join(tunnelDir, "rotate-key")));
    await writeFile(join(tunnelDir, "public-key"), fresh);
    await rm(join(tunnelDir, "rotate-key"));
    expect((await pressed).status).toBe(409);
    expect(keys).toEqual([first, fresh]);
  } finally {
    await f.close();
  }
});
it("leaves a refused tunnel key alone when the person loses the manager role during the Cloud read", async () => {
  const f = await refusedTunnelRoute();
  try {
    expect((await f.press()).status).toBe(409);
    f.delay(() => setBuiltInRoleForTest(suite.db, f.manager.id, "staff"));
    const answer = await f.press();
    expect(answer.status).toBe(403);
    expect(await answer.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    await expect(stat(join(f.tunnelDir, "rotate-key"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(f.keys).toEqual([f.first]);
  } finally {
    await f.close();
  }
}, 15_000);
it("leaves a refused tunnel key alone when the box stops being primary during the Cloud read", async () => {
  const f = await refusedTunnelRoute();
  try {
    expect((await f.press()).status).toBe(409);
    f.delay(f.stepDown);
    const answer = await f.press();
    expect(answer.status).toBe(409);
    expect(await answer.json()).toEqual({ error: { code: "cloud.not_primary", params: {} } });
    await expect(stat(join(f.tunnelDir, "rotate-key"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(f.keys).toEqual([f.first]);
    const saved = JSON.parse(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8"));
    expect(saved.lifecycle.tunnelConflict).toBe(true);
  } finally {
    await f.close();
  }
}, 15_000);
/** A restored box's Request reconnection and Connect to Cloud, wired to the real objects. */
async function restoredRoutes() {
  const box = await restoredBox();
  const manager = await person("manager");
  let primary = true;
  const app = new Hono();
  mountCloudApi(
    app,
    {
      db: suite.db,
      connection: box.connection,
      replacement: box.replacement,
      managementOrigin: "https://venue.test",
      isPrimary: () => primary,
    },
    () => {},
  );
  const press = async (action: string, body: object = {}) => {
    const response = await app.request(`/management-api/cloud/${action}`, {
      method: "POST",
      headers: {
        cookie: manager.cookie,
        origin: "https://venue.test",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const { error } = (await response.json()) as { error?: { code: string } };
    return error?.code ?? response.status;
  };
  return {
    ...box,
    press,
    keyAsked: () => vi.waitFor(() => stat(join(box.directory, "rotate-key"))),
    setPrimary: (value: boolean) => void (primary = value),
    setRole: (role: "manager" | "staff") => setBuiltInRoleForTest(suite.db, manager.id, role),
  };
}
it.each([
  ["rights", "authorization.not_permitted"],
  ["primary role", "cloud.not_primary"],
])(
  "Connect to Cloud sends no pairing when the %s ended while the tunnel program made a key",
  async (lost, code) => {
    const f = await restoredRoutes();
    const have = (held: boolean) =>
      lost === "rights" ? f.setRole(held ? "manager" : "staff") : f.setPrimary(held);
    const requested = f.press("replacement/prepare");
    await publishFreshKey(f.directory);
    expect(await requested).toBe(200);

    const pressed = f.press("start");
    await f.keyAsked();
    await have(false);
    await publishFreshKey(f.directory);
    expect(await pressed).toBe(code);
    expect(f.pairingStarts()).toBe(0);

    await have(true);
    expect(await f.press("start")).toBe(200);
    expect(f.pairingStarts()).toBe(1);
  },
);
it.each([
  ["replacement/prepare", "start", {}],
  ["replacement/prepare", "start", { reconnect: true }],
  ["replacement/reissue", "start", {}],
  ["start", "replacement/prepare", {}],
])("while %s waits for a tunnel key, %s %j is refused as busy", async (first, second, body) => {
  const f = await restoredRoutes();
  if (first !== "replacement/prepare") {
    const requested = f.press("replacement/prepare");
    await publishFreshKey(f.directory);
    expect(await requested).toBe(200);
    if (first === "replacement/reissue") await writeFile(f.replacementFile, "unreadable");
  }
  const sent = () => f.replacements.length + f.pairingStarts();
  const before = sent();

  const pressed = f.press(first);
  await f.keyAsked();
  expect(await f.press(second, body)).toBe("cloud.busy");
  await publishFreshKey(f.directory);
  expect(await pressed).toBe(200);
  expect(sent()).toBe(before + 1);
});
it("requires a live manager, correct Origin and serving primary; status reads are passive", async () => {
  const f = await cloudFixture();
  try {
    const manager = await person("manager"),
      staff = await person("staff");
    let primary = true;
    const app = managementApp();
    mountCloudApi(
      app,
      {
        db: suite.db,
        connection: createCloudConnection(f.options),
        managementOrigin: "https://venue.test",
        isPrimary: () => primary,
      },
      () => {},
    );
    const send = (cookie: string, origin = "https://venue.test") =>
      app.request("/management-api/cloud/start", {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: "{}",
      });
    expect((await send("")).status).toBe(401);
    expect((await send(staff.cookie)).status).toBe(403);
    const oldActivity = new Date(Date.now() - 60000).toISOString();
    await suite.db
      .update(dashboardSessions)
      .set({ lastSeenAt: oldActivity })
      .where(eq(dashboardSessions.tokenHash, hashSessionToken(manager.session)));
    expect((await send(manager.cookie, "https://attacker.test")).status).toBe(403);
    expect(
      (
        await suite.db
          .select()
          .from(dashboardSessions)
          .where(eq(dashboardSessions.tokenHash, hashSessionToken(manager.session)))
      )[0]!.lastSeenAt,
    ).toBe(oldActivity);
    primary = false;
    expect((await send(manager.cookie)).status).toBe(409);
    primary = true;
    const before = (
      await suite.db
        .select()
        .from(dashboardSessions)
        .where(eq(dashboardSessions.tokenHash, hashSessionToken(manager.session)))
    )[0]!.lastSeenAt;
    expect(
      (await app.request("/management-api/cloud/status", { headers: { cookie: manager.cookie } }))
        .status,
    ).toBe(200);
    expect(
      (
        await suite.db
          .select()
          .from(dashboardSessions)
          .where(eq(dashboardSessions.tokenHash, hashSessionToken(manager.session)))
      )[0]!.lastSeenAt,
    ).toBe(before);
    expect(f.requests).toHaveLength(0);
    const connected = await send(manager.cookie);
    expect(connected.status).toBe(200);
    const body = await connected.json();
    expect(body.venueId).toBe(f.venueId);
    expect(body.privateKey).toBeUndefined();
    await suite.db
      .update(dashboardSessions)
      .set({ lastSeenAt: oldActivity })
      .where(eq(dashboardSessions.tokenHash, hashSessionToken(manager.session)));
    expect(
      (
        await app.request("/management-api/cloud/check", {
          method: "POST",
          headers: {
            cookie: manager.cookie,
            origin: "https://venue.test",
            "content-type": "application/json",
          },
          body: "{}",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await suite.db
          .select()
          .from(dashboardSessions)
          .where(eq(dashboardSessions.tokenHash, hashSessionToken(manager.session)))
      )[0]!.lastSeenAt,
    ).not.toBe(oldActivity);
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ status: "suspended" }))
      .where(eq(persons.id, manager.id));
    expect((await send(manager.cookie)).status).toBe(403);
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ status: "active" }))
      .where(eq(persons.id, manager.id));
    await suite.db
      .update(dashboardSessions)
      .set({ lastSeenAt: new Date(Date.now() - 3600000).toISOString() })
      .where(eq(dashboardSessions.tokenHash, hashSessionToken(manager.session)));
    expect((await send(manager.cookie)).status).toBe(401);
  } finally {
    await f.close();
  }
});
it.each(["prepare", "reissue"] as const)(
  "requires manager, origin and primary for replacement %s, and rechecks primary before responding",
  async (action) => {
    const manager = await person("manager"),
      staff = await person("staff");
    let primary = true;
    let release!: () => void;
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const replacement = {
      status: vi.fn(async () => null),
      eligible: vi.fn(async () => true),
      approval: vi.fn(async () => null),
      hasProposal: vi.fn(async () => false),
      prepare: vi.fn(),
      check: vi.fn(),
      reissue: vi.fn(),
      recordStop: vi.fn(),
      exclusive: vi.fn(),
    };
    replacement[action].mockImplementation(async (authorize?: () => Promise<void>) => {
      entered();
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      await authorize?.();
      return { state: "awaiting_owner" } as ReplacementView;
    });
    const app = managementApp();
    mountCloudApi(
      app,
      {
        db: suite.db,
        replacement,
        managementOrigin: "https://venue.test",
        isPrimary: () => primary,
      },
      () => {},
    );
    const send = (cookie: string, origin = "https://venue.test") =>
      app.request(`/management-api/cloud/replacement/${action}`, {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: "{}",
      });
    expect((await send("")).status).toBe(401);
    expect((await send(staff.cookie)).status).toBe(403);
    expect((await send(manager.cookie, "https://attacker.test")).status).toBe(403);
    expect(replacement[action]).toHaveBeenCalledTimes(0);
    primary = false;
    expect((await send(manager.cookie)).status).toBe(409);
    primary = true;
    const pending = send(manager.cookie);
    await waiting;
    primary = false;
    release();
    expect((await pending).status).toBe(409);
  },
);
it("keeps Cloud status visible with a diagnostic when saved replacement state is corrupt", async () => {
  const manager = await person("manager");
  const app = new Hono();
  mountCloudApi(
    app,
    {
      db: suite.db,
      managementOrigin: "https://venue.test",
      isPrimary: () => true,
      replacement: {
        status: async () => {
          throw new AppError("cloud.replacement_state_invalid", {});
        },
        eligible: async () => true,
        approval: async () => null,
        hasProposal: async () => false,
        prepare: vi.fn(),
        check: vi.fn(),
        reissue: vi.fn(),
        recordStop: vi.fn(),
        exclusive: vi.fn(),
      },
    },
    () => {},
  );
  const response = await app.request("/management-api/cloud/status", {
    headers: { cookie: manager.cookie },
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    state: "not_connected",
    replacementError: "cloud.replacement_state_invalid",
  });
});
it("losing permission or primary role during the Cloud status wait prevents a completion signature", async () => {
  const f = await cloudFixture();
  try {
    const manager = await person("manager");
    let primary = true;
    const connection = createCloudConnection(f.options);
    const app = new Hono();
    mountCloudApi(
      app,
      {
        db: suite.db,
        connection,
        managementOrigin: "https://venue.test",
        isPrimary: () => primary,
      },
      () => {},
    );
    await connection.start();
    f.approve();
    const approved = await connection.check();
    const send = () =>
      app.request("/management-api/cloud/complete", {
        method: "POST",
        headers: {
          cookie: manager.cookie,
          origin: "https://venue.test",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          requestId: approved.requestId,
          organisationId: f.organisationId,
          legalBusinessId: f.legalBusinessId,
        }),
      });
    f.onStatus(async () => {
      await setBuiltInRoleForTest(suite.db, manager.id, "staff");
    });
    expect((await send()).status).toBe(403);
    expect(f.requests.some((v) => v[2] === "complete")).toBe(false);
    await setBuiltInRoleForTest(suite.db, manager.id, "manager");
    f.onStatus(async () => {
      primary = false;
    });
    expect((await send()).status).toBe(409);
    expect(f.requests.some((v) => v[2] === "complete")).toBe(false);
    primary = true;
    f.onStatus(async () => {});
    expect((await send()).status).toBe(200);
    expect(f.requests.filter((v) => v[2] === "complete")).toHaveLength(1);
  } finally {
    await f.close();
  }
});
it("Cloud complete answers 400 when no request is saved, and 409 when another request is", async () => {
  const f = await cloudFixture();
  try {
    const manager = await person("manager");
    const connection = createCloudConnection(f.options);
    const app = new Hono();
    mountCloudApi(
      app,
      { db: suite.db, connection, managementOrigin: "https://venue.test", isPrimary: () => true },
      () => {},
    );
    const send = (requestId: string) =>
      app.request("/management-api/cloud/complete", {
        method: "POST",
        headers: {
          cookie: manager.cookie,
          origin: "https://venue.test",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          requestId,
          organisationId: f.organisationId,
          legalBusinessId: f.legalBusinessId,
        }),
      });
    const unsaved = await send(crypto.randomUUID());
    expect(unsaved.status).toBe(400);
    expect(await unsaved.json()).toEqual({
      error: { code: "cloud.request_not_found", params: {} },
    });
    await connection.start();
    f.approve();
    await connection.check();
    const other = await send(crypto.randomUUID());
    expect(other.status).toBe(409);
    expect(await other.json()).toEqual({ error: { code: "cloud.binding_conflict", params: {} } });
    expect(f.requests.some((v) => v[2] === "complete")).toBe(false);
  } finally {
    await f.close();
  }
});
it("Cloud complete answers 409 when another box is still registered for the venue", async () => {
  const f = await cloudFixture();
  try {
    const manager = await person("manager");
    const connection = createCloudConnection(f.options);
    const app = new Hono();
    mountCloudApi(
      app,
      { db: suite.db, connection, managementOrigin: "https://venue.test", isPrimary: () => true },
      () => {},
    );
    await connection.start();
    f.approve();
    const { requestId } = await connection.check();
    const send = globalThis.fetch;
    const cloud = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (url, init) =>
        String(url).endsWith("/complete")
          ? Response.json({ error: "registration_conflict" }, { status: 400 })
          : send(url, init),
      );
    try {
      const answer = await app.request("/management-api/cloud/complete", {
        method: "POST",
        headers: {
          cookie: manager.cookie,
          origin: "https://venue.test",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          requestId,
          organisationId: f.organisationId,
          legalBusinessId: f.legalBusinessId,
        }),
      });
      expect(answer.status).toBe(409);
      expect(await answer.json()).toEqual({
        error: { code: "cloud.registration_conflict", params: {} },
      });
    } finally {
      cloud.mockRestore();
    }
  } finally {
    await f.close();
  }
});
it("rejects malformed or extra browser inputs and reports an unconfigured server without creating state", async () => {
  const manager = await person("manager");
  const app = new Hono();
  mountCloudApi(
    app,
    { db: suite.db, managementOrigin: "https://venue.test", isPrimary: () => true },
    () => {},
  );
  const headers = {
    cookie: manager.cookie,
    origin: "https://venue.test",
    "content-type": "application/json",
  };
  expect(
    await (await app.request("/management-api/cloud/status", { headers })).json(),
  ).toMatchObject({ configured: false, state: "not_connected" });
  for (const body of [
    "null",
    "[1]",
    "broken",
    "x".repeat(4097),
    '{"venueId":"caller"}',
    '{"restart":null}',
    '{"restart":"true"}',
    '{"reconnect":null}',
    '{"reconnect":"true"}',
    '{"reconnect":true,"venueId":"caller"}',
    '{"reconnect":true,"refusedRequestId":"not-an-id"}',
    `{"reconnect":true,"refusedRequestId":["${randomUUID()}"]}`,
    `{"refusedRequestId":"${randomUUID()}"}`,
  ]) {
    const result = await app.request("/management-api/cloud/start", {
      method: "POST",
      headers,
      body,
    });
    expect(result.status).toBe(400);
    expect(await result.json()).toMatchObject({ error: { code: "cloud.request_invalid" } });
  }
  expect(
    (await app.request("/management-api/cloud/start", { method: "POST", headers, body: "{}" }))
      .status,
  ).toBe(409);
  expect(
    (await app.request("/management-api/cloud/complete", { method: "POST", headers, body: "{}" }))
      .status,
  ).toBe(400);
});

it("refresh and revoke require a live manager and a trusted page; revoke rechecks after a pending exchange", async () => {
  const { installationFixture } = await import("../test/cloud-installation-fixture.js");
  const f = await installationFixture();
  try {
    const manager = await person("manager"),
      staff = await person("staff");
    let primary = true;
    const app = managementApp();
    mountCloudApi(
      app,
      {
        db: suite.db,
        connection: f.client,
        managementOrigin: "https://venue.test",
        isPrimary: () => primary,
      },
      () => {},
    );
    const send = (action: string, cookie = manager.cookie, origin = "https://venue.test") =>
      app.request("/management-api/cloud/" + action, {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: "{}",
      });
    for (const action of ["refresh", "revoke"]) {
      expect((await send(action, "")).status).toBe(401);
      expect((await send(action, staff.cookie)).status).toBe(403);
      expect((await send(action, manager.cookie, "https://attacker.test")).status).toBe(403);
    }
    expect((await send("refresh")).status).toBe(200);
    primary = false;
    expect((await send("refresh")).status).toBe(409);
    primary = true;
    let release = () => {};
    let entered = () => {};
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    f.delay(async () => {
      entered();
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      await suite.db
        .update(persons)
        .set(withFoldedPersonChanges({ status: "suspended" }))
        .where(eq(persons.id, manager.id));
    });
    const refreshing = f.client.refresh();
    await started;
    const oldActivity = new Date(Date.now() - 60000).toISOString();
    await suite.db
      .update(dashboardSessions)
      .set({ lastSeenAt: oldActivity })
      .where(eq(dashboardSessions.tokenHash, hashSessionToken(manager.session)));
    const revoking = send("revoke");
    try {
      await vi.waitFor(async () => {
        const [row] = await suite.db
          .select()
          .from(dashboardSessions)
          .where(eq(dashboardSessions.tokenHash, hashSessionToken(manager.session)));
        expect(row!.lastSeenAt).not.toBe(oldActivity);
      });
    } finally {
      release();
    }
    await refreshing;
    expect((await revoking).status).toBe(403);
    expect(f.requests.some((v) => v[2] === "revoke")).toBe(false);
    f.delay(async () => {});
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ status: "active" }))
      .where(eq(persons.id, manager.id));
    primary = false;
    expect((await send("revoke")).status).toBe(200);
    expect((await f.client.status()).installation?.state).toBe("revoked");
  } finally {
    await f.close();
  }
});
it("Stop access records the stop with the replacement after the permission recheck, before Cloud hears it", async () => {
  const { installationFixture } = await import("../test/cloud-installation-fixture.js");
  const f = await installationFixture();
  try {
    const manager = await person("manager");
    const outside = await outsideCookie(suite.db, manager.id);
    const outsideSessions = () =>
      suite.db
        .select()
        .from(dashboardSessions)
        .where(eq(dashboardSessions.tokenHash, hashSessionToken(outside.split("=")[1]!)));
    const stops: number[] = [];
    const app = new Hono();
    mountCloudApi(
      app,
      {
        db: suite.db,
        connection: f.client,
        managementOrigin: "https://venue.test",
        isPrimary: () => true,
        replacement: {
          status: async () => null,
          eligible: async () => false,
          approval: async () => null,
          hasProposal: async () => false,
          prepare: vi.fn(),
          check: vi.fn(),
          reissue: vi.fn(),
          recordStop: async () => {
            stops.push(f.requests.filter((v) => v[2] === "revoke").length);
          },
          exclusive: vi.fn(),
        },
      },
      () => {},
    );
    const send = () =>
      app.request("/management-api/cloud/revoke", {
        method: "POST",
        headers: {
          cookie: manager.cookie,
          origin: "https://venue.test",
          "content-type": "application/json",
        },
        body: "{}",
      });
    let release = () => {};
    let entered = () => {};
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    f.delay(async () => {
      f.delay(async () => {});
      entered();
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      await suite.db
        .update(persons)
        .set(withFoldedPersonChanges({ status: "suspended" }))
        .where(eq(persons.id, manager.id));
    });
    const refreshing = f.client.refresh();
    await started;
    const oldActivity = new Date(Date.now() - 60000).toISOString();
    await suite.db
      .update(dashboardSessions)
      .set({ lastSeenAt: oldActivity })
      .where(eq(dashboardSessions.tokenHash, hashSessionToken(manager.session)));
    const revoking = send();
    try {
      await vi.waitFor(async () => {
        const [row] = await suite.db
          .select()
          .from(dashboardSessions)
          .where(eq(dashboardSessions.tokenHash, hashSessionToken(manager.session)));
        expect(row!.lastSeenAt).not.toBe(oldActivity);
      });
    } finally {
      release();
    }
    await refreshing;
    expect((await revoking).status).toBe(403);
    expect(stops).toEqual([]);
    expect(await outsideSessions()).toHaveLength(1);
    f.delay(async () => {});
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ status: "active" }))
      .where(eq(persons.id, manager.id));
    expect((await send()).status).toBe(200);
    expect(stops).toEqual([0]);
    expect(await outsideSessions()).toHaveLength(0);
    expect((await f.client.status()).installation?.state).toBe("revoked");
  } finally {
    await f.close();
  }
});

it("Connect again rechecks the manager and primary role inside the lock and sets the replacement aside before forgetting the Cloud venue", async () => {
  const { installationFixture } = await import("../test/cloud-installation-fixture.js");
  const f = await installationFixture();
  try {
    const manager = await person("manager");
    let primary = true;
    const retired: (string | null)[] = [];
    const connection = createCloudConnection(f.options);
    const app = new Hono();
    mountCloudApi(
      app,
      {
        db: suite.db,
        connection,
        managementOrigin: "https://venue.test",
        isPrimary: () => primary,
        replacement: {
          status: async () => null,
          eligible: async () => false,
          approval: async () => null,
          hasProposal: async () => false,
          prepare: vi.fn(),
          check: vi.fn(),
          reissue: vi.fn(),
          recordStop: async () => {},
          exclusive: (work) =>
            work(async () => {
              retired.push(await f.options.readVenueId());
            }),
        },
      },
      () => {},
    );
    const send = (body: object) =>
      app.request("/management-api/cloud/start", {
        method: "POST",
        headers: {
          cookie: manager.cookie,
          origin: "https://venue.test",
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
    await connection.revoke(async () => {});
    f.forgetPairings();
    const path = join(f.stateDir, "cloud/connection.json");
    const before = await readFile(path, "utf8");
    for (const body of [{}, { restart: false }, { restart: true }, { reconnect: false }]) {
      const response = await send(body);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        state: "complete",
        installation: { state: "revoked" },
      });
    }
    expect(await readFile(path, "utf8")).toBe(before);
    expect(retired).toEqual([]);
    const start = connection.start.bind(connection);
    const lose = vi.spyOn(connection, "start");
    lose.mockImplementationOnce(async (restart, reconnect) => {
      await setBuiltInRoleForTest(suite.db, manager.id, "staff");
      return start(restart, reconnect);
    });
    expect((await send({ reconnect: true })).status).toBe(403);
    await setBuiltInRoleForTest(suite.db, manager.id, "manager");
    lose.mockImplementationOnce(async (restart, reconnect) => {
      primary = false;
      return start(restart, reconnect);
    });
    expect((await send({ reconnect: true })).status).toBe(409);
    primary = true;
    expect(await readFile(path, "utf8")).toBe(before);
    expect(retired).toEqual([]);
    expect(await f.options.readVenueId()).toBe(f.venueId);
    const response = await send({ reconnect: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ state: "awaiting_cloud" });
    expect(retired).toEqual([f.venueId]);
    expect(await f.options.readVenueId()).toBeNull();
  } finally {
    await f.close();
  }
});

it("gives up the Cloud venue number only when the press names the refused request on screen", async () => {
  const f = await installationFixture(undefined, { environment: "production" });
  try {
    const manager = await person("manager");
    const app = new Hono();
    const deps = { db: suite.db, connection: f.client, managementOrigin: "https://venue.test" };
    mountCloudApi(app, { ...deps, isPrimary: () => true }, () => {});
    const headers = { cookie: manager.cookie, origin: deps.managementOrigin };
    const press = async (body: object) => {
      const init = { method: "POST", headers, body: JSON.stringify(body) };
      return (await app.request("/management-api/cloud/start", init)).json();
    };
    await f.client.revoke(async () => {});
    f.forgetPairings();
    const { requestId } = await press({ reconnect: true });
    f.patchReply({ refusal: "venue_in_other_business" });
    await f.client.check();
    // A page left open on the ended connection sends the first of these.
    for (const body of [{ reconnect: true }, { reconnect: true, refusedRequestId: randomUUID() }]) {
      expect(await press(body)).toMatchObject({ requestId, refusal: "venue_in_other_business" });
      expect(await f.options.readVenueId()).toBe(f.venueId);
    }
    const next = await press({ reconnect: true, refusedRequestId: requestId });
    expect(next).toMatchObject({
      state: "awaiting_cloud",
      requestId: expect.not.stringContaining(requestId),
    });
    expect(await f.options.readVenueId()).toBeNull();
  } finally {
    await f.close();
  }
});

it("the plan read needs a live manager on the primary, is passive, and answers without ids", async () => {
  const { installationFixture } = await import("../test/cloud-installation-fixture.js");
  const f = await installationFixture(undefined, {
    billing: async (values, saved, _req, res) => {
      const r = (saved.view as { registration: Record<string, string> }).registration;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          version: 1,
          installationId: r.installationId,
          venueId: r.venueId,
          countryCode: "ES",
          calendarTimeZone: "Europe/Madrid",
          asOf: new Date().toISOString(),
          billing: { status: "unavailable", reason: "state_not_ready" },
          prices: { status: "unavailable", reason: "not_published" },
          accountUrl: `${String(values[1])}/account`,
        }),
      );
    },
  });
  try {
    const manager = await person("manager"),
      staff = await person("staff");
    let primary = true;
    const app = new Hono();
    mountCloudApi(
      app,
      {
        db: suite.db,
        connection: f.client,
        managementOrigin: "https://venue.test",
        isPrimary: () => primary,
      },
      () => {},
    );
    const read = (cookie = manager.cookie) =>
      app.request("/management-api/cloud/billing", { headers: { cookie } });
    expect((await read("")).status).toBe(401);
    const refused = await read(staff.cookie);
    expect([refused.status, (await refused.json()).error.code]).toEqual([
      403,
      "authorization.not_permitted",
    ]);
    primary = false;
    const notPrimary = await read();
    expect([notPrimary.status, (await notPrimary.json()).error.code]).toEqual([
      409,
      "cloud.not_primary",
    ]);
    primary = true;
    const oldActivity = new Date(Date.now() - 60000).toISOString();
    await suite.db
      .update(dashboardSessions)
      .set({ lastSeenAt: oldActivity })
      .where(eq(dashboardSessions.tokenHash, hashSessionToken(manager.session)));
    const answered = await read();
    expect(answered.status).toBe(200);
    expect(await answered.json()).toEqual({
      asOf: expect.any(String),
      calendarTimeZone: "Europe/Madrid",
      billing: { status: "unavailable", reason: "state_not_ready" },
      prices: { status: "unavailable", reason: "not_published" },
      accountUrl: `${f.options.origin}/account`,
    });
    expect(
      (
        await suite.db
          .select()
          .from(dashboardSessions)
          .where(eq(dashboardSessions.tokenHash, hashSessionToken(manager.session)))
      )[0]!.lastSeenAt,
    ).toBe(oldActivity);
    const status = await (
      await app.request("/management-api/cloud/status", { headers: { cookie: manager.cookie } })
    ).json();
    expect([status.accountUrl, status.signupUrl]).toEqual([
      `${f.options.origin}/account`,
      undefined,
    ]);
    const unconfigured = new Hono();
    mountCloudApi(
      unconfigured,
      { db: suite.db, managementOrigin: "https://venue.test", isPrimary: () => true },
      () => {},
    );
    const none = await unconfigured.request("/management-api/cloud/billing", {
      headers: { cookie: manager.cookie },
    });
    expect([none.status, (await none.json()).error.code]).toEqual([409, "cloud.not_configured"]);
  } finally {
    await f.close();
  }
});

it("a box not yet connected links to Cloud's sign-up page, not to an account", async () => {
  const f = await cloudFixture();
  try {
    const manager = await person("manager");
    const app = new Hono();
    mountCloudApi(
      app,
      {
        db: suite.db,
        connection: createCloudConnection(f.options),
        managementOrigin: "https://venue.test",
        isPrimary: () => true,
      },
      () => {},
    );
    const status = await (
      await app.request("/management-api/cloud/status", { headers: { cookie: manager.cookie } })
    ).json();
    expect([status.state, status.signupUrl, status.accountUrl]).toEqual([
      "not_connected",
      `${f.options.origin}/signup`,
      undefined,
    ]);
  } finally {
    await f.close();
  }
});

for (const change of ["the manager is suspended", "the box stops being the primary"] as const)
  it(`the plan read checks again after Cloud answers: refused when ${change} meanwhile`, async () => {
    const { installationFixture } = await import("../test/cloud-installation-fixture.js");
    let primary = true;
    let during: (() => Promise<void>) | undefined;
    const f = await installationFixture(undefined, {
      billing: async (values, saved, _req, res) => {
        await during?.();
        const r = (saved.view as { registration: Record<string, string> }).registration;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            version: 1,
            installationId: r.installationId,
            venueId: r.venueId,
            countryCode: "ES",
            calendarTimeZone: "Europe/Madrid",
            asOf: new Date().toISOString(),
            billing: { status: "unavailable", reason: "state_not_ready" },
            prices: { status: "unavailable", reason: "not_published" },
            accountUrl: `${String(values[1])}/account`,
          }),
        );
      },
    });
    const manager = await person("manager");
    try {
      const app = new Hono();
      mountCloudApi(
        app,
        {
          db: suite.db,
          connection: f.client,
          managementOrigin: "https://venue.test",
          isPrimary: () => primary,
        },
        () => {},
      );
      during =
        change === "the manager is suspended"
          ? async () => {
              await suite.db
                .update(persons)
                .set(withFoldedPersonChanges({ status: "suspended" }))
                .where(eq(persons.id, manager.id));
            }
          : async () => {
              primary = false;
            };
      const answer = await app.request("/management-api/cloud/billing", {
        headers: { cookie: manager.cookie },
      });
      expect([answer.status, (await answer.json()).error.code]).toEqual(
        change === "the manager is suspended"
          ? [403, "person.suspended"]
          : [409, "cloud.not_primary"],
      );
    } finally {
      await suite.db
        .update(persons)
        .set(withFoldedPersonChanges({ status: "active" }))
        .where(eq(persons.id, manager.id));
      await f.close();
    }
  });

it("uses the staff origin for remote Cloud controls and refuses another origin", async () => {
  const f = await cloudFixture();
  try {
    const manager = await person("manager");
    const local = managementApp();
    mountCloudApi(
      local,
      {
        db: suite.db,
        connection: createCloudConnection(f.options),
        managementOrigin: "https://venue.test",
        isPrimary: () => true,
      },
      () => {},
    );
    const cookie = await outsideCookie(suite.db, manager.id);
    const staff = createStaffApp(local, async () => "https://staff.example.test");
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie, true, "passkey"));
    const send = (path: string, origin?: string) =>
      staff.request("https://staff.example.test/management-api/cloud/" + path, {
        method: "POST",
        headers: { cookie, ...(origin ? { origin } : {}), "content-type": "application/json" },
        body: "{}",
      });
    expect((await send("start", "https://attacker.test")).status).toBe(403);
    expect((await send("start", "https://staff.example.test")).status).toBe(200);
    const replacement = await send("replacement/check", "https://staff.example.test");
    expect(replacement.status).toBe(409);
    expect(await replacement.json()).toMatchObject({ error: { code: "cloud.not_configured" } });
    await setBuiltInRoleForTest(suite.db, manager.id, "admin");
    for (const action of [
      "start",
      "replacement/check",
      "error-reports",
      "outside-dashboard",
      "remote-access",
    ]) {
      for (const origin of ["https://venue.test", undefined]) {
        const response = await send(action, origin);
        expect.soft(response.status, action).toBe(403);
        expect
          .soft(await response.json(), action)
          .toMatchObject({ error: { code: "authorization.not_permitted" } });
      }
    }
  } finally {
    await f.close();
  }
});

it("confirms Stop to the outside caller whose session it ends", async () => {
  const hostname = "staff.example.test";
  const f = await outsideInstallation(hostname);
  const connection = createCloudConnection({ ...f.options, nodeId: randomUUID() });
  const allow = async () => {};
  try {
    await connection.refresh();
    await connection.setRemoteAccess(true, allow);
    await connection.setOutsideDashboard(true, allow);
    const manager = await person("manager");
    const app = new Hono();
    const close = vi.fn();
    const closeStreams = vi.fn();
    const change = vi.spyOn(connection, "revoke");
    mountCloudApi(
      app,
      {
        db: suite.db,
        closeOutsideStreams: closeStreams,
        connection,
        managementOrigin: "https://venue.test",
        isPrimary: () => true,
        closeOutsideListener: close,
      },
      () => {},
    );
    const cookie = await outsideCookie(suite.db, manager.id);
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie, true, "passkey"));
    const origin = "https://" + hostname;
    const staff = createStaffApp(app, async () => origin);
    const outgoing = new EventEmitter();
    const response = await staff.request(
      origin + "/management-api/cloud/revoke",
      {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: "{}",
      },
      { outgoing },
    );
    expect(response.status).toBe(200);
    const confirmation = await response.json();
    expect(confirmation).not.toHaveProperty("registration");
    expect(confirmation).toMatchObject({
      configured: true,
      isPrimary: true,
      state: "complete",
      code: "",
      isRemote: true,
      installation: { state: "revoked", services: expect.any(Array) },
    });
    expect(close).not.toHaveBeenCalled();
    outgoing.emit("close");
    expect(close).toHaveBeenCalledTimes(1);
    expect(
      (await staff.request(origin + "/management-api/cloud/status", { headers: { cookie } }))
        .status,
    ).toBe(401);

    f.acceptAgain();
    await connection.start(false, allow);
    f.approve();
    const { requestId } = await connection.check();
    const { organisationId, legalBusinessId } = f;
    await connection.complete({ requestId: requestId!, organisationId, legalBusinessId }, allow);
    await connection.refresh();
    await connection.setRemoteAccess(true, allow);
    expect(await connection.outsideHostname()).toBeUndefined();
    await connection.setOutsideDashboard(true, allow);
    expect(await connection.outsideHostname()).toBe(hostname);
    const readStatus = (token: string) =>
      staff.request(origin + "/management-api/cloud/status", { headers: { cookie: token } });
    expect((await readStatus(await outsideCookie(suite.db, manager.id))).status).toBe(200);
    expect((await readStatus(cookie)).status).toBe(401);
    expect(closeStreams).toHaveBeenCalledBefore(change);
  } finally {
    await f.close();
  }
});

it("identifies the actual staff entrance in Cloud status and action replies", async () => {
  const f = await installationFixture();
  try {
    const manager = await person("manager"),
      local = new Hono();
    const close = vi.fn();
    mountCloudApi(
      local,
      {
        db: suite.db,
        closeOutsideListener: close,
        connection: createCloudConnection(f.options),
        managementOrigin: "https://venue.test",
        isPrimary: () => true,
      },
      () => {},
    );
    const cookie = await outsideCookie(suite.db, manager.id);
    const staff = createStaffApp(local, async () => "https://staff.example.test");
    const headers = {
      cookie,
      origin: "https://staff.example.test",
      "content-type": "application/json",
    };
    expect(
      (
        await (
          await local.request("/management-api/cloud/status", {
            headers: { ...headers, cookie: manager.cookie },
          })
        ).json()
      ).isRemote,
    ).toBe(false);
    expect(
      (
        await (
          await staff.request("https://staff.example.test/management-api/cloud/status", { headers })
        ).json()
      ).isRemote,
    ).toBe(true);
    const outgoing = new EventEmitter();
    for (const action of ["refresh", "remote-access"]) {
      const result = await staff.request(
        "https://staff.example.test/management-api/cloud/" + action,
        {
          method: "POST",
          headers,
          body: action === "refresh" ? "{}" : JSON.stringify({ enabled: false }),
        },
        { outgoing },
      );
      expect(result.status).toBe(200);
      expect((await result.json()).isRemote).toBe(true);
    }
    expect(close).not.toHaveBeenCalled();
    outgoing.emit("finish");
    expect(close).toHaveBeenCalledTimes(1);
    const oldSession = await staff.request(
      "https://staff.example.test/management-api/cloud/status",
      { headers },
    );
    expect(oldSession.status).toBe(401);
    expect(
      (await local.request("/management-api/cloud/status", { headers: { cookie: manager.cookie } }))
        .status,
    ).toBe(200);
  } finally {
    await f.close();
  }
});

it.each(["billing", "emergency"])(
  "answers null for %s when Cloud does not offer it",
  async (service) => {
    const f = await installationFixture();
    try {
      const manager = await person("manager");
      const app = new Hono();
      mountCloudApi(
        app,
        {
          db: suite.db,
          connection: { ...f.client, [service]: async () => null },
          managementOrigin: "https://venue.test",
          isPrimary: () => true,
        },
        () => {},
      );
      const answer = await app.request(`/management-api/cloud/${service}`, {
        headers: { cookie: manager.cookie },
      });
      expect([answer.status, await answer.json()]).toEqual([200, null]);
    } finally {
      await f.close();
    }
  },
);

it("returns only emergency display facts and rechecks permission and primary after Cloud waits", async () => {
  const f = await installationFixture();
  try {
    const manager = await person("manager");
    let primary = true;
    let beforeReturn = async () => {};
    const connection = {
      ...f.client,
      emergency: async () => {
        await beforeReturn();
        return {
          version: 1 as const,
          installationId: "hidden",
          venueId: "hidden",
          countryCode: "ES" as const,
          asOf: "2026-11-10T12:00:00.000Z",
          emergency: { status: "unavailable" as const, reason: "state_not_ready" as const },
          prices: { status: "unavailable" as const, reason: "not_published" as const },
          stale: false,
        };
      },
    };
    const app = new Hono();
    mountCloudApi(
      app,
      {
        db: suite.db,
        connection,
        managementOrigin: "https://venue.test",
        isPrimary: () => primary,
      },
      () => {},
    );
    const request = () =>
      app.request("/management-api/cloud/emergency", { headers: { cookie: manager.cookie } });
    const success = await request();
    expect(success.status).toBe(200);
    expect(success.headers.get("cache-control")).toBe("no-store");
    expect(await success.json()).toEqual({
      asOf: "2026-11-10T12:00:00.000Z",
      emergency: { status: "unavailable", reason: "state_not_ready" },
      prices: { status: "unavailable", reason: "not_published" },
      stale: false,
    });
    beforeReturn = async () => {
      primary = false;
    };
    expect(await (await request()).json()).toEqual({
      error: { code: "cloud.not_primary", params: {} },
    });
    primary = true;
    beforeReturn = () => setBuiltInRoleForTest(suite.db, manager.id, "staff");
    expect(await (await request()).json()).toEqual({
      error: { code: "authorization.not_permitted", params: { permission: "system.manage" } },
    });
    expect((await app.request("/management-api/cloud/emergency")).status).toBe(401);
  } finally {
    await f.close();
  }
});

it.each([
  "direct",
  "lost reply",
  "draft only",
  "price edit",
  "reassigned",
  "address before",
  "reload failure",
  "refresh failure",
  "no storage",
])(
  "checks permission for the publications and records the confirming manager (%s)",
  async (scenario) => {
    const lost = scenario === "lost reply";
    const edited = scenario === "price edit" || scenario === "reassigned";
    const draft = scenario === "draft only";
    let storage = scenario !== "no storage";
    const f = await installationFixture(undefined, {
      environment: "production",
      unpaired: true,
      snapshots: () => (storage ? "provisioning" : "unconfigured"),
    });
    try {
      const manager = await person("manager");
      const nodeId = randomUUID();
      const ring = loadKeyRing({
        WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
        WAITRON_CREDENTIALS_KEY_VERSION: "1",
      });
      await seedVenueSettings(suite.db);
      await seedTaxpayer(suite.db);
      const { id, item, hash } = await withTransaction(suite.db, async (tx) => {
        const { id } = await createMenu(tx, { name: "Lunch" });
        const soup = await createProduct(tx, {
          name: "Soup",
          categoryId: null,
          unitId: null,
          unitPrice: "5.00",
        });
        const item = await addProductToMenu(tx, { menuId: id, productId: soup.id });
        return { id, item, hash: (await previewMenu(tx, id)).hash };
      });
      const source = {
        nodeId,
        origin: "https://cloud.example.test",
        venueId: f.venueId,
        installationId: randomUUID(),
        remoteAccess: false,
        cloudBackups: !lost && !draft,
        menus: [
          {
            id,
            address: lost ? null : "printed",
            published: !draft,
            online: !lost && !draft,
            hash,
          },
        ],
      };
      const address = (value: string, reassign = false) =>
        withTransaction(suite.db, async (tx) => {
          await tx.update(menus).set({ onlineAddress: value }).where(eq(menus.id, id));
          if (reassign) {
            const other = await createMenu(tx, { name: "Dinner" });
            await tx.update(menus).set({ onlineAddress: "printed" }).where(eq(menus.id, other.id));
          }
        });
      if (!lost) await address("printed");
      await seedVenueSettings(suite.db, { preparation: source });
      const client = createCloudConnection(f.options);
      const begun = await client.start();
      f.approve();
      await client.check();
      await f.options.forgetVenueId();
      const file = join(f.stateDir, "cloud/connection.json");
      const tunnelPublicKey = randomBytes(32).toString("base64");
      await writeFile(join(f.stateDir, "public-key"), tunnelPublicKey);
      await writeFile(
        file,
        JSON.stringify({
          ...JSON.parse(await readFile(file, "utf8")),
          goLive: { sourceInstallationId: source.installationId, nodeId, tunnelPublicKey },
        }),
      );
      const firstBackup: boolean[] = [];
      const reload = vi.fn(async () => {
        firstBackup.push(cloudArchiveAvailable(await connection.status()));
      });
      const live = preparationGoLive({ db: suite.db, ring, nodeId }, createTurns(), reload);
      const finish = vi.fn(live.finish);
      const connection = createCloudConnection({
        ...f.options,
        readVenueId: async () => (await readVenueSettings(suite.db)).doc.cloudVenueId,
        tunnelDir: f.stateDir,
        preparation: {
          nodeId,
          resume: live.resume,
          read: async (...args) => {
            const saved = await live.read(...args);
            return saved && { ...saved, origin: f.options.origin };
          },
          finish,
        },
      });
      const app = new Hono();
      mountCloudApi(
        app,
        { db: suite.db, connection, managementOrigin: "https://venue.test", isPrimary: () => true },
        () => {},
      );
      const confirm = () =>
        app.request("/management-api/cloud/complete", {
          method: "POST",
          headers: {
            cookie: manager.cookie,
            origin: "https://venue.test",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            requestId: begun.requestId,
            organisationId: f.organisationId,
            legalBusinessId: f.legalBusinessId,
          }),
        });
      await setManagerRights(["system.manage"]);
      if (draft) {
        expect((await confirm()).status).toBe(200);
        expect((await readVenueSettings(suite.db)).doc.cloudVenueId).toBe(f.venueId);
        expect(await suite.db.select().from(menuVersions)).toEqual([]);
        return;
      }
      const refused = await confirm();
      expect(refused.status).toBe(403);
      expect(await refused.json()).toMatchObject({
        error: { code: "authorization.not_permitted", params: { permission: "menu.manage" } },
      });
      expect(f.pairingRequests.map((r) => r[2])).not.toContain("complete");
      await setManagerRights(["system.manage", "menu.manage"]);
      const price = (grossPrice: string | null) =>
        withTransaction(suite.db, (tx) => updateMenuItem(tx, id, item.id, { grossPrice }));
      if (scenario === "address before") await address("changed", true);
      else await price("7.25");
      const changed = await confirm();
      if (scenario === "address before") {
        expect(changed.status).toBe(200);
        expect(await changed.json()).toMatchObject({ skippedMenus: ["Lunch"] });
        return;
      }
      expect(changed.status).toBe(409);
      expect(await changed.json()).toMatchObject({
        error: { code: "cloud.menu_changed", params: { menu: "Lunch" } },
      });
      expect(f.pairingRequests.map((r) => r[2])).not.toContain("complete");
      await price(null);
      f.conflict(true);
      expect((await confirm()).status).toBe(409);
      expect(await suite.db.select().from(menuVersions)).toEqual([]);
      expect(await readArchiveSettings(suite.db, ring)).toBeNull();
      f.conflict(false);
      const failReload = async (send: typeof confirm) => {
        reload.mockRejectedValueOnce(new Error("reload"));
        expect((await send()).status).toBe(200);
      };
      if (scenario === "reload failure") {
        await failReload(confirm);
        await connection.refresh();
      } else if (scenario === "refresh failure" || scenario === "no storage") {
        if (scenario === "refresh failure") f.offline();
        expect((await confirm()).status).toBe(200);
        expect(reload).not.toHaveBeenCalled();
        expect((await connection.status()).registration?.installationId).toBe(f.installationId);
        f.online();
        await connection.refresh();
        if (scenario === "no storage") {
          expect(reload).not.toHaveBeenCalled();
          expect(JSON.parse(await readFile(file, "utf8")).goLive).toBeDefined();
          expect(await connection.status()).not.toHaveProperty("replacesPreparation");
          storage = true;
          await connection.refresh();
          expect(JSON.parse(await readFile(file, "utf8")).goLive).toBeUndefined();
        }
      } else if (lost || edited) {
        f.loseCompletion();
        expect((await confirm()).status).toBe(503);
        expect(await suite.db.select().from(menuVersions)).toEqual([]);
        if (scenario === "price edit") await price("7.25");
        if (scenario === "reassigned") await address("changed", true);
        const pending = await readFile(file);
        const other = await person("manager", "Second manager");
        await setManagerRights(["system.manage"]);
        const check = () =>
          app.request("/management-api/cloud/check", {
            method: "POST",
            headers: {
              cookie: other.cookie,
              origin: "https://venue.test",
              "content-type": "application/json",
            },
            body: "{}",
          });
        if (scenario === "price edit") await failReload(check);
        const checked = await check();
        expect(checked.status).toBe(200);
        if (edited) {
          expect(await checked.json()).toMatchObject({
            state: "complete",
            skippedMenus: ["Lunch"],
          });
          expect(await suite.db.select().from(menuVersions)).toMatchObject(
            scenario === "reassigned" ? [{ createdBy: manager.id, contentHash: hash }] : [],
          );
          expect((await readVenueSettings(suite.db)).doc.cloudVenueId).toBe(f.venueId);
          expect(await readArchiveSettings(suite.db, ring)).toMatchObject({
            enabled: true,
            cloud: true,
          });
          expect(
            await suite.db
              .select({ by: settings.updatedBy })
              .from(settings)
              .where(eq(settings.module, "backup")),
          ).toEqual([{ by: manager.id }]);
          expect(reload).toHaveBeenCalledTimes(scenario === "price edit" ? 2 : 1);
          await writeFile(file, pending);
          expect(await (await check()).json()).toMatchObject({ skippedMenus: ["Lunch"] });
          return;
        }
        // A stop between committing the venue and saving the connection file leaves this pending attempt.
        await writeFile(file, pending);
        expect((await check()).status).toBe(200);
      } else expect((await confirm()).status).toBe(200);
      expect(firstBackup).toEqual(lost ? [] : [true]);
      expect(finish).toHaveBeenCalledExactlyOnceWith(f.venueId, manager.id);
      expect(await suite.db.select().from(menuVersions)).toMatchObject([
        { createdBy: manager.id, contentHash: hash },
      ]);
      expect(
        await withTransaction(suite.db, (tx) => readCustomerMenuOnlineSettings(tx, id)),
      ).toMatchObject({ enabled: !lost, address: lost ? null : "printed" });
      expect((await readVenueSettings(suite.db)).doc.cloudVenueId).toBe(f.venueId);
      expect((await readVenueSettings(suite.db)).doc.preparation).toBeUndefined();
      if (lost) expect(await readArchiveSettings(suite.db, ring)).toBeNull();
      else
        expect(await readArchiveSettings(suite.db, ring)).toMatchObject({
          enabled: true,
          cloud: true,
          schedule: { days: "daily" },
        });
      expect(reload).toHaveBeenCalledTimes(lost ? 0 : scenario === "reload failure" ? 2 : 1);
    } finally {
      await f.close();
    }
  },
);

it("the production boot connection refuses an import from a different Cloud before starting", async () => {
  const f = await cloudFixture(undefined, "production");
  try {
    await f.options.forgetVenueId();
    const nodeId = randomUUID();
    await seedVenueSettings(suite.db, {
      preparation: {
        origin: "https://other.example.test",
        nodeId,
        venueId: f.venueId,
        installationId: randomUUID(),
        cloudBackups: false,
        remoteAccess: false,
        menus: [],
      },
    });
    const peer = {
      db: suite.db,
      node: suite.node,
      nodeId,
      log: vi.fn(),
      ring: loadKeyRing({
        WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
        WAITRON_CREDENTIALS_KEY_VERSION: "1",
      }),
    };
    const client = createCloudBootConnection(
      {
        stateDir: f.stateDir,
        environment: "production",
        managementOrigin: "https://venue.test",
        tunnelControlDir: f.stateDir,
      },
      f.options.origin,
      f.options,
      undefined,
      undefined,
      peer,
      peer,
      () => true,
      { turns: createTurns(), reload: async () => {}, reconnectStream: async () => {} },
    )!;
    await expect(client.start()).rejects.toMatchObject({ code: "cloud.binding_conflict" });
    expect(f.requests).toEqual([]);
  } finally {
    await f.close();
  }
});

/** A box holding these imported menus, one Connect away from live sales. A menu was live and online
 * in preparation, at its lower-case name, unless its entry says otherwise. They arrive unpublished
 * here, as when the export left their editions behind. */
async function importedVenue(
  imported: Record<string, { address?: null; published?: boolean; online?: boolean }>,
) {
  const f = await installationFixture(undefined, { environment: "production", unpaired: true });
  onTestFinished(() => f.close());
  const manager = await person("manager");
  const nodeId = randomUUID();
  await seedVenueSettings(suite.db);
  await seedTaxpayer(suite.db);
  const act = <T>(work: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, work);
  const saved = [];
  const ids: Record<string, { id: string; itemId: string }> = {};
  for (const [name, { address, published = true, online = true }] of Object.entries(imported)) {
    const menu = await act(async (tx) => {
      const { id } = await createMenu(tx, { name });
      const product = await createProduct(tx, {
        name: `${name} soup`,
        categoryId: null,
        unitId: null,
        unitPrice: "5.00",
      });
      const item = await addProductToMenu(tx, { menuId: id, productId: product.id });
      const printed = address === null ? null : name.toLowerCase();
      await tx.update(menus).set({ onlineAddress: printed }).where(eq(menus.id, id));
      ids[name] = { id, itemId: item.id };
      return { id, address: printed, published, online, hash: (await previewMenu(tx, id)).hash };
    });
    saved.push(menu);
  }
  const source = {
    nodeId,
    origin: "https://cloud.example.test",
    venueId: f.venueId,
    installationId: randomUUID(),
    remoteAccess: false,
    cloudBackups: false,
    menus: saved,
  };
  await seedVenueSettings(suite.db, { preparation: source });
  const client = createCloudConnection(f.options);
  const { requestId } = await client.start();
  f.approve();
  await client.check();
  await f.options.forgetVenueId();
  const file = join(f.stateDir, "cloud/connection.json");
  const tunnelPublicKey = randomBytes(32).toString("base64");
  await writeFile(join(f.stateDir, "public-key"), tunnelPublicKey);
  const pairing = JSON.parse(await readFile(file, "utf8"));
  const goLive = { sourceInstallationId: source.installationId, nodeId, tunnelPublicKey };
  await writeFile(file, JSON.stringify({ ...pairing, goLive }));
  const ring = loadKeyRing({
    WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
  });
  const live = preparationGoLive({ db: suite.db, ring, nodeId }, createTurns(), async () => {});
  const connection = createCloudConnection({
    ...f.options,
    readVenueId: async () => (await readVenueSettings(suite.db)).doc.cloudVenueId,
    tunnelDir: f.stateDir,
    preparation: {
      ...live,
      read: async (checkMenus) => {
        const read = await live.read(checkMenus);
        return read && { ...read, origin: f.options.origin };
      },
    },
  });
  const app = new Hono();
  mountCloudApi(
    app,
    { db: suite.db, connection, managementOrigin: "https://venue.test", isPrimary: () => true },
    () => {},
  );
  const post = async (action: string, body: object) => {
    const reply = await app.request(`/management-api/cloud/${action}`, {
      method: "POST",
      headers: {
        cookie: manager.cookie,
        origin: "https://venue.test",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    return { status: reply.status, body: await reply.json() };
  };
  const { organisationId, legalBusinessId } = f;
  return {
    f,
    manager,
    act,
    id: (name: string) => ids[name]!.id,
    connect: () => post("complete", { requestId, organisationId, legalBusinessId }),
    check: () => post("check", {}),
    ending: async () => {
      const reply = await app.request("/management-api/cloud/status", {
        headers: { cookie: manager.cookie },
      });
      expect(reply.status).toBe(200);
      return (await reply.json()).endingMenus;
    },
    readdress: (name: string, onlineAddress: string | null) =>
      act((tx) => tx.update(menus).set({ onlineAddress }).where(eq(menus.id, ids[name]!.id))),
    switchOn: (name: string, address: string) =>
      act(async (tx) =>
        saveCustomerMenuOnlineSettings(tx, ids[name]!.id, {
          ...(await readCustomerMenuOnlineSettings(tx, ids[name]!.id)),
          enabled: true,
          address,
        }),
      ),
    price: (name: string, grossPrice: string | null) =>
      act((tx) => updateMenuItem(tx, ids[name]!.id, ids[name]!.itemId, { grossPrice })),
    publish: (name: string) =>
      act(async (tx) => {
        const { hash } = await previewMenu(tx, ids[name]!.id);
        return publishMenu(tx, ids[name]!.id, hash, manager.id);
      }),
    schedule: (name: string) =>
      act(async (tx) => {
        const { hash } = await previewMenu(tx, ids[name]!.id);
        const tomorrow = new Date(Date.now() + 86_400_000);
        return queueMenuPublication(tx, ids[name]!.id, hash, tomorrow, manager.id);
      }),
    moveAddress: (from: string, to: string) =>
      act(async (tx) => {
        const move = (id: string, onlineAddress: string | null) =>
          tx.update(menus).set({ onlineAddress }).where(eq(menus.id, id));
        await move(ids[from]!.id, null);
        await move(ids[to]!.id, from.toLowerCase());
      }),
    published: async () => (await suite.db.select().from(menuVersions)).map(({ menuId }) => menuId),
    /** The prices guests read, by the address they open. */
    guests: async () => {
      const view = createPublicMenuView(suite.db, "en");
      try {
        return Object.fromEntries(
          [...(await view.read()).menus].map(([address, [first]]) => [
            address,
            [...new Set(JSON.stringify(first![1].menu).match(/\d+\.\d\d/g))].join(),
          ]),
        );
      } finally {
        view.close();
      }
    },
  };
}

it("connects with a changed menu once it is published here, and guests get that version", async () => {
  const venue = await importedVenue({ Lunch: {} });
  await venue.price("Lunch", "7.25");
  expect(await venue.connect()).toEqual({
    status: 409,
    body: {
      error: { code: "cloud.menu_changed", params: { menuId: venue.id("Lunch"), menu: "Lunch" } },
    },
  });
  expect(venue.f.pairingRequests.map((r) => r[2])).not.toContain("complete");
  expect(await venue.published()).toEqual([]);
  await venue.publish("Lunch");
  const connected = await venue.connect();
  expect(connected.status).toBe(200);
  expect(connected.body.skippedMenus).toBeUndefined();
  expect(await venue.guests()).toEqual({ lunch: "7.25" });
});

it("opens a menu that arrived published at its old address, and publishes nothing", async () => {
  const venue = await importedVenue({ Lunch: {} });
  await venue.publish("Lunch");
  expect(await venue.guests()).toEqual({});
  const connected = await venue.connect();
  expect(connected.status).toBe(200);
  expect(connected.body.skippedMenus).toBeUndefined();
  expect(await venue.guests()).toEqual({ lunch: "5.00" });
  expect(await venue.published()).toEqual([venue.id("Lunch")]);
});

it.each([
  ["differs", "9.99"],
  ["matches the import", null],
])("keeps the published version when a later draft %s", async (_, draft) => {
  const venue = await importedVenue({ Lunch: {} });
  await venue.price("Lunch", "7.25");
  await venue.publish("Lunch");
  await venue.price("Lunch", draft);
  const connected = await venue.connect();
  expect(connected.status).toBe(200);
  expect(connected.body.skippedMenus).toBeUndefined();
  expect(await venue.guests()).toEqual({ lunch: "7.25" });
  expect(await venue.published()).toEqual([venue.id("Lunch")]);
});

it("never publishes a menu that was only a draft in preparation, even at a printed address", async () => {
  const venue = await importedVenue({
    Lunch: {},
    Dinner: { address: null, published: false, online: false },
    Supper: { published: false, online: false },
  });
  await venue.moveAddress("Lunch", "Dinner");
  await venue.price("Supper", "7.25");
  const connected = await venue.connect();
  expect(connected.status).toBe(200);
  expect(connected.body.skippedMenus).toEqual(["Lunch"]);
  expect(await venue.published()).toEqual([venue.id("Lunch")]);
  expect(await venue.guests()).toEqual({});
  expect(
    await suite.db
      .select({ online: menus.onlineEnabled })
      .from(menus)
      .where(eq(menus.onlineEnabled, true)),
  ).toEqual([]);
});

it("publishes and names a menu whose printed address moved to another menu", async () => {
  const venue = await importedVenue({
    Lunch: {},
    Dinner: { address: null, published: false, online: false },
  });
  await venue.moveAddress("Lunch", "Dinner");
  await venue.publish("Dinner");
  const connected = await venue.connect();
  expect(connected.status).toBe(200);
  expect(connected.body.skippedMenus).toEqual(["Lunch"]);
  expect(await venue.published()).toEqual([venue.id("Dinner"), venue.id("Lunch")]);
  expect(await venue.guests()).toEqual({});
});

it("ignores a deleted menu that had no printed address", async () => {
  const venue = await importedVenue({ Lunch: {}, Dinner: { address: null, online: false } });
  await venue.act((tx) => deleteMenu(tx, venue.id("Dinner"), venue.manager.id));
  const connected = await venue.connect();
  expect(connected.status).toBe(200);
  expect(connected.body.skippedMenus).toBeUndefined();
  expect(await venue.guests()).toEqual({ lunch: "5.00" });
});

it("connects and names a deleted online menu, with the other menu at its address", async () => {
  const venue = await importedVenue({ Lunch: {}, Dinner: {} });
  await venue.act((tx) => deleteMenu(tx, venue.id("Dinner"), venue.manager.id));
  const connected = await venue.connect();
  expect(connected.status).toBe(200);
  expect(connected.body.skippedMenus).toEqual(["Dinner"]);
  expect(await venue.guests()).toEqual({ lunch: "5.00" });
});

it("keeps a menu open at an address changed and switched on here, names it, and the printed address opens nothing", async () => {
  const venue = await importedVenue({ Lunch: {} });
  await venue.publish("Lunch");
  await venue.act(async (tx) =>
    saveCustomerMenuOnlineSettings(tx, venue.id("Lunch"), {
      ...(await readCustomerMenuOnlineSettings(tx, venue.id("Lunch"))),
      enabled: true,
      address: "midday",
    }),
  );
  const connected = await venue.connect();
  expect(connected.status).toBe(200);
  expect(connected.body.skippedMenus).toEqual(["Lunch"]);
  expect(await venue.guests()).toEqual({ midday: "5.00" });
});

it("refuses a scheduled menu before Cloud is asked, and connects once it is cancelled", async () => {
  const venue = await importedVenue({ Lunch: {} });
  const { versionId } = await venue.schedule("Lunch");
  expect(await venue.connect()).toMatchObject({
    status: 409,
    body: { error: { code: "cloud.menu_changed", params: { menu: "Lunch" } } },
  });
  expect(venue.f.pairingRequests.map((r) => r[2])).not.toContain("complete");
  await venue.act((tx) =>
    cancelMenuPublication(tx, venue.id("Lunch"), versionId, venue.manager.id),
  );
  expect((await venue.connect()).status).toBe(200);
  expect(await venue.guests()).toEqual({ lunch: "5.00" });
});

it("opens a menu edited and published after a lost reply", async () => {
  const venue = await importedVenue({ Lunch: {} });
  venue.f.loseCompletion();
  expect((await venue.connect()).status).toBe(503);
  await venue.price("Lunch", "7.25");
  await venue.publish("Lunch");
  const checked = await venue.check();
  expect(checked).toMatchObject({ status: 200, body: { state: "complete" } });
  expect(checked.body.skippedMenus).toBeUndefined();
  expect(await venue.guests()).toEqual({ lunch: "7.25" });
});

it("names a menu only scheduled after a lost reply, and leaves its schedule alone", async () => {
  const venue = await importedVenue({ Lunch: {} });
  venue.f.loseCompletion();
  expect((await venue.connect()).status).toBe(503);
  await venue.schedule("Lunch");
  expect(await venue.check()).toMatchObject({
    status: 200,
    body: { state: "complete", skippedMenus: ["Lunch"] },
  });
  expect(await venue.published()).toEqual([venue.id("Lunch")]);
  expect(await venue.guests()).toEqual({});
});

it("names a menu whose address changed, and its printed address opens nothing", async () => {
  const venue = await importedVenue({ Lunch: {} });
  await venue.readdress("Lunch", "midday");
  expect(await venue.ending()).toEqual([{ menu: "Lunch", address: "lunch" }]);
  expect((await venue.connect()).status).toBe(200);
  expect(await venue.guests()).toEqual({});
});

it("names it when Connect also stops for an unpublished menu", async () => {
  const venue = await importedVenue({ Lunch: {} });
  await venue.readdress("Lunch", "midday");
  await venue.price("Lunch", "7.25");
  expect((await venue.connect()).status).toBe(409);
  expect(await venue.ending()).toEqual([{ menu: "Lunch", address: "lunch" }]);
});

it("names a deleted menu, and a menu whose address was cleared", async () => {
  const venue = await importedVenue({ Lunch: {}, Dinner: {}, Supper: {} });
  await venue.act((tx) => deleteMenu(tx, venue.id("Dinner"), venue.manager.id));
  await venue.readdress("Supper", null);
  expect(await venue.ending()).toEqual([
    { menu: "Dinner", address: "dinner" },
    { menu: "Supper", address: "supper" },
  ]);
  expect((await venue.connect()).status).toBe(200);
  expect(await venue.guests()).toEqual({ lunch: "5.00" });
});

it("names both menus when their addresses are swapped and not switched on", async () => {
  const venue = await importedVenue({ Lunch: {}, Dinner: {} });
  await venue.moveAddress("Lunch", "Dinner");
  await venue.readdress("Lunch", "dinner");
  expect(await venue.ending()).toEqual([
    { menu: "Lunch", address: "lunch" },
    { menu: "Dinner", address: "dinner" },
  ]);
  expect((await venue.connect()).status).toBe(200);
  expect(await venue.guests()).toEqual({});
});

it("names nothing when the old address will still open a menu", async () => {
  const venue = await importedVenue({
    Lunch: {},
    Dinner: {},
    Supper: {},
    Drinks: { online: false },
  });
  await venue.price("Dinner", "9.00");
  await venue.publish("Lunch");
  await venue.publish("Dinner");
  await venue.readdress("Lunch", null);
  await venue.switchOn("Dinner", "lunch");
  await venue.switchOn("Lunch", "dinner");
  await venue.readdress("Drinks", "bar");
  expect(await venue.ending()).toEqual([]);
  expect((await venue.connect()).status).toBe(200);
  expect(await venue.guests()).toEqual({ lunch: "9.00", dinner: "5.00", supper: "5.00" });
  expect(await venue.ending()).toBeUndefined();
});

it("switching Cloud backups on keeps the restore time of the settings held", async () => {
  const [nodeId, venueId, installationId] = [randomUUID(), randomUUID(), randomUUID()];
  const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
  const saved = { cloudBackups: true, remoteAccess: false, menus: [] };
  await seedVenueSettings(suite.db, {
    preparation: { nodeId, venueId, installationId, origin: "https://cloud.test", ...saved },
  });
  const held = {
    enabled: true,
    destinations: [{ kind: "local-fs" as const, id: "primary", dir: "/var/backups" }],
    schedule: { kind: "interval" as const, ms: 86_400_000 },
    retention: { count: 7, days: 30 },
    destinationTimeoutMs: 60_000,
    restoredAt: "2026-12-25T10:00:00.000Z",
  };
  await withTransaction(suite.db, (tx) => writeArchiveSettings(tx, ring, held, null));
  const live = preparationGoLive({ db: suite.db, ring, nodeId }, createTurns(), async () => {});
  await live.finish(venueId, (await person("manager")).id);
  expect(await readArchiveSettings(suite.db, ring)).toMatchObject({ ...held, cloud: true });
});
