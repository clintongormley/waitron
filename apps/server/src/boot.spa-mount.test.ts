import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Hono } from "hono";
import type { Logger } from "./logger.js";
import { mountBuiltApps } from "./spa-api.js";

const noopLog: Logger = () => {};

describe("SPA mounting alongside API routes (boot order)", () => {
  let tillDir: string | undefined;
  let dashDir: string | undefined;

  beforeAll(() => {
    tillDir = mkdtempSync(join(tmpdir(), "waitron-till-"));
    dashDir = mkdtempSync(join(tmpdir(), "waitron-dash-"));
    writeFileSync(join(tillDir, "index.html"), "<html>till</html>");
    writeFileSync(join(dashDir, "index.html"), "<html>dashboard</html>");
    mkdirSync(join(dashDir, "assets"));
    writeFileSync(join(dashDir, "assets", "d-1.js"), "// dashboard asset");
  });

  afterAll(() => {
    if (tillDir !== undefined) rmSync(tillDir, { recursive: true, force: true });
    if (dashDir !== undefined) rmSync(dashDir, { recursive: true, force: true });
  });

  const build = () => {
    const app = new Hono();
    app.get("/health", (c) => c.json({ ok: true }));
    app.get("/api/till", (c) => c.json({ api: "till" }));
    app.get("/management-api/staff-roster", (c) => c.json({ api: "management" }));
    mountBuiltApps(app, { dashboardAppDir: dashDir!, tillAppDir: tillDir! }, noopLog);
    return app;
  };

  it("routes /api and /management-api to the APIs, not the SPA catch-all", async () => {
    const app = build();
    expect(await (await app.request("/api/till")).json()).toEqual({ api: "till" });
    expect(await (await app.request("/management-api/staff-roster")).json()).toEqual({
      api: "management",
    });
    expect((await app.request("/health")).status).toBe(200);
  });

  it.each([
    ["/staff", "dashboard"],
    ["/devices", "dashboard"],
    ["/floor/view/plano/zone/z1", "dashboard"],
    ["/canvas-editor/canvas/c1/tab/counter", "dashboard"],
    ["/app/tabs/counter/menu/lunch", "till"],
    ["/app/tabs/floor/zone/~", "till"],
  ])("serves the app when loading a saved navigation path %s", async (path, marker) => {
    const res = await build().request(path, { headers: { Accept: "text/html" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(await res.text()).toBe(`<html>${marker}</html>`);
  });

  it.each([
    "/api/typo",
    "/management-api/typo",
    "/assets/missing.js",
    "/sw-probe.js",
    "/favicon.ico",
    "/app/tabs-other/counter",
    "/pos",
    "/pos/",
    "/pos/tabs/counter",
    "/till/",
    "/till/tabs/counter",
  ])("keeps missing APIs and files as 404s: %s", async (path) => {
    const res = await build().request(path, { headers: { Accept: "text/html" } });
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type") ?? "").not.toContain("text/html");
  });

  it("does not return an app page to a non-HTML request", async () => {
    expect((await build().request("/app/tabs/counter")).status).toBe(404);
  });

  it("serves the dashboard at / and the till at /app/", async () => {
    const app = build();
    expect(await (await app.request("/")).text()).toContain("dashboard");
    expect(await (await app.request("/app/")).text()).toBe("<html>till</html>");
    expect(await (await app.request("/assets/d-1.js")).text()).toContain("dashboard asset");
  });

  it("serves the till at /app, without the trailing slash", async () => {
    const res = await build().request("/app");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("<html>till</html>");
  });
});
