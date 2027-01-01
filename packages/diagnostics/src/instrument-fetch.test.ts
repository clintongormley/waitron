import { describe, expect, it, vi } from "vitest";
import { createDiagnosticsLog } from "./log.js";
import { createInstrumentedFetch, maskPath } from "./instrument-fetch.js";

describe("maskPath", () => {
  it.each([
    [
      "/management-api/absences/private/change?lastDay=2026-08-08",
      "/management-api/absences/:id/change",
    ],
    [
      "/management-api/attendance/totals/private?month=2026-01",
      "/management-api/attendance/totals/:id",
    ],
    [
      "/management-api/attendance/totals/private/keep",
      "/management-api/attendance/totals/:id/keep",
    ],
    [
      "/management-api/attendance/totals/private/payroll",
      "/management-api/attendance/totals/:id/payroll",
    ],
    [
      "/management-api/attendance/totals/private/payroll/secret",
      "/management-api/attendance/totals/:id/payroll/:id",
    ],
    ["/management-api/me/attendance/totals?month=2026-01", "/management-api/me/attendance/totals"],
    ["/management-api/contracts", "/management-api/contracts"],
    ["/management-api/contracts/private", "/management-api/contracts/:id"],
    ["/management-api/contracts/private/limits", "/management-api/contracts/:id/limits"],
    ["/management-api/rule-profiles", "/management-api/rule-profiles"],
    ["/management-api/rule-profiles/venue-rules", "/management-api/rule-profiles/venue-rules"],
    ["/management-api/rule-profiles/private", "/management-api/rule-profiles/:id"],
    ["/setup-api/x", "/:id/:id"],
    ["/api/node/handover/private-operation", "/api/node/handover/:id"],
    [
      "/api/node/handover/private-operation/preparation?key=secret",
      "/api/node/handover/:id/preparation",
    ],
    ["/api/node/handover/private-operation/activate", "/api/node/handover/:id/activate"],
    ["/api/persons/john.smith", "/api/:id/:id"],
    [
      "/management-api/products/jane%40example.test/editor?token=secret#note",
      "/management-api/products/:id/editor",
    ],
    ["/management-api/products/menus/editor", "/management-api/products/:id/editor"],
    [
      "/management-api/products/2f1c8e2a-0000-4000-8000-000000000000/takeaway-vat-changes/2026-04-01?rate=4.00",
      "/management-api/products/:id/takeaway-vat-changes/:id",
    ],
    ["/api/problem-reports", "/api/problem-reports"],
    ["/management-api/problem-reports", "/management-api/problem-reports"],
    [
      "/management-api/problem-reports/saved/private/delete",
      "/management-api/problem-reports/saved/:id/delete",
    ],
    [
      "/management-api/problem-reports/descriptions/private/send",
      "/management-api/problem-reports/descriptions/:id/send",
    ],
    ["/management-api/section-members/remove", "/management-api/:id/:id"],
    ["/management-api/sections/delete", "/management-api/:id/:id"],
    ["/api/unknown/guest-name", "/api/:id/:id"],
    ["/api/sales", "/api/:id"],
    ["/private/guest-name", "/:id/:id"],
    ["http://[", ":unparseable"],
    [":unparseable", ":unparseable"],
  ])("keeps only a complete known template for %s", (path, expected) => {
    expect(maskPath(path)).toBe(expected);
  });
  it.each([
    "/setup-api/discovery",
    "/setup-api/cloud/sign-in/address-lookup",
    "/setup-api/cloud-recovery/preview",
    "/setup-api/first-setup/resolution/recover",
    "/setup-api/join/confirm",
    "/setup-api/recovery/stage/discard",
    "/setup-api/restore-bucket/preview",
    "/restore-clock/compare",
    "/recovery-api/status",
    "/health",
    "/api/box/status",
    "/api/node/main",
    "/api/node/handover/emergency/preview",
    "/api/node/handover/emergency/passkey-challenge",
  ])("names the fixed Setup request %s without its query", (path) => {
    expect(maskPath(path + "?key=secret#note")).toBe(path);
  });
  it("masks uuid and numeric segments", () => {
    expect(maskPath("/api/sales/123")).toBe("/api/sales/:id");
    expect(maskPath("/management-api/persons/2f1c8e2a-0000-4000-8000-000000000000")).toBe(
      "/management-api/:id/:id",
    );
    expect(maskPath("/management-api/layout")).toBe("/management-api/:id");
  });
  it.each([
    "/management-api/session/me",
    "/management-api/locales",
    "/management-api/alerts",
    "/management-api/approvals/count",
    "/management-api/disk-stop",
    "/management-api/fiscal-certificate/check",
    "/management-api/fiscal-certificate/read",
    "/management-api/venue-details/tax-details",
    "/management-api/venue-languages",
    "/management-api/session/me/profile",
    "/management-api/products/availability",
    "/management-api/products/takeaway-vat",
    "/legal/about",
  ])("names the fixed dashboard request %s without its query", (path) => {
    expect(maskPath(path + "?email=private@example.test#note")).toBe(path);
  });
});

describe("createInstrumentedFetch", () => {
  it("sets x-request-id and logs start/end without a body", async () => {
    const log = createDiagnosticsLog();
    let seenHeader: string | null = null;
    const base = vi.fn(async (_url: string, init?: RequestInit) => {
      seenHeader = new Headers(init?.headers).get("x-request-id");
      return new Response(JSON.stringify({ ok: 1 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    const f = createInstrumentedFetch(base as unknown as typeof fetch, log, {
      makeId: () => "rid-1",
    });
    await f("http://box/api/working-orders/private-order-id/payments", {
      method: "POST",
      body: JSON.stringify({ card: "4242424242424242" }),
    });
    expect(seenHeader).toBe("rid-1");
    const events = log.snapshot();
    expect(events.map((e) => e.fields.phase)).toEqual(["start", "end"]);
    const end = events.at(-1)!;
    expect(end.fields).toMatchObject({
      method: "POST",
      path: "/api/working-orders/:id/payments",
      status: 200,
      requestId: "rid-1",
    });
    expect(JSON.stringify(events)).not.toContain("4242424242424242"); // body never recorded
  });

  it("captures the domain code on a failure via res.clone()", async () => {
    const log = createDiagnosticsLog();
    const base = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { code: "sale.void_forbidden" } }), { status: 403 }),
    );
    const f = createInstrumentedFetch(base as unknown as typeof fetch, log, {
      makeId: () => "rid-2",
    });
    const res = await f("http://box/api/sales/void", { method: "POST" });
    expect(await res.json()).toEqual({ error: { code: "sale.void_forbidden" } }); // body still readable by #request
    expect(log.snapshot().at(-1)!.fields.code).toBe("sale.void_forbidden");
  });

  it("defaults makeId to crypto.randomUUID, the method to GET, and accepts a URL input", async () => {
    const log = createDiagnosticsLog();
    let seenHeader: string | null = null;
    const base = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenHeader = new Headers(init?.headers).get("x-request-id");
      return new Response("{}", { status: 200 });
    });
    const f = createInstrumentedFetch(base as unknown as typeof fetch, log);
    await f(new URL("http://box/api/items/7"));
    expect(seenHeader).toMatch(/^[0-9a-f-]{36}$/i); // a crypto.randomUUID
    const end = log.snapshot().at(-1)!;
    expect(end.fields).toMatchObject({ method: "GET", path: "/api/:id/:id", status: 200 });
    expect(end.fields.requestId).toBe(seenHeader);
  });

  it("resolves a relative url against baseUrl", async () => {
    const log = createDiagnosticsLog();
    const base = vi.fn(async () => new Response("{}", { status: 200 }));
    const f = createInstrumentedFetch(base as unknown as typeof fetch, log, {
      baseUrl: "http://box",
      makeId: () => "rid-3",
    });
    await f("/api/users/5");
    expect(log.snapshot().at(-1)!.fields.path).toBe("/api/:id/:id");
  });

  it("does not record an unparseable URL", async () => {
    const log = createDiagnosticsLog();
    const base = vi.fn(async () => new Response("{}", { status: 200 }));
    const f = createInstrumentedFetch(base as unknown as typeof fetch, log, {
      makeId: () => "rid-4",
    });
    const raw = "http://[";
    await f(raw);
    const end = log.snapshot().at(-1)!;
    expect(end.fields.requestId).toBe("rid-4");
    expect(end.fields.path).toBe(":unparseable");
  });

  it("stringifies an input that is neither a string nor a URL", async () => {
    const log = createDiagnosticsLog();
    const base = vi.fn(async () => new Response("{}", { status: 200 }));
    const f = createInstrumentedFetch(base as unknown as typeof fetch, log, {
      makeId: () => "rid-req",
    });
    // An object that is neither a string nor a URL falls to String(input), which invokes its
    // toString(); the resulting url parses and its masked pathname is logged.
    const urlish = {
      toString: () => "http://box/api/persons/2f1c8e2a-0000-4000-8000-000000000000",
    };
    await f(urlish as unknown as URL);
    expect(log.snapshot().at(-1)!.fields.path).toBe("/api/:id/:id");
  });

  it("preserves a pre-existing content-type header while adding x-request-id", async () => {
    const log = createDiagnosticsLog();
    let seen: Headers | undefined;
    const base = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seen = new Headers(init?.headers);
      return new Response("{}", { status: 200 });
    });
    const f = createInstrumentedFetch(base as unknown as typeof fetch, log, {
      makeId: () => "rid-7",
    });
    await f("http://box/api/sales/9", {
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    expect(seen!.get("content-type")).toBe("application/json");
    expect(seen!.get("x-request-id")).toBe("rid-7");
  });

  it("strips the query string from the logged path", async () => {
    const log = createDiagnosticsLog();
    const base = vi.fn(async () => new Response("{}", { status: 200 }));
    const f = createInstrumentedFetch(base as unknown as typeof fetch, log, {
      makeId: () => "rid-8",
    });
    await f("http://box/api/sales/9?token=secret&card=4242");
    const events = log.snapshot();
    expect(events.at(-1)!.fields.path).toBe("/api/sales/:id");
    const dump = JSON.stringify(events);
    expect(dump).not.toContain("token");
    expect(dump).not.toContain("secret");
    expect(dump).not.toContain("4242");
  });

  it("captures no code when the error body is not JSON", async () => {
    const log = createDiagnosticsLog();
    const base = vi.fn(async () => new Response("boom", { status: 500 }));
    const f = createInstrumentedFetch(base as unknown as typeof fetch, log, {
      makeId: () => "rid-5",
    });
    await f("http://box/api/sales/1");
    const end = log.snapshot().at(-1)!;
    expect(end.level).toBe("warn");
    expect(end.fields).toMatchObject({ status: 500, path: "/api/sales/:id" });
    expect(end.fields.code).toBeUndefined();
  });

  it("logs an error and rethrows on a network failure", async () => {
    const log = createDiagnosticsLog();
    const base = vi.fn(async () => {
      throw new Error("down");
    });
    const f = createInstrumentedFetch(base as unknown as typeof fetch, log, {
      makeId: () => "rid-6",
    });
    await expect(f("http://box/api/ping")).rejects.toThrow("down");
    const end = log.snapshot().at(-1)!;
    expect(end.level).toBe("error");
    expect(end.fields).toMatchObject({ phase: "end", requestId: "rid-6", error: "network" });
  });

  it("honours a Request input: logs its method + masked url and preserves its headers", async () => {
    const log = createDiagnosticsLog();
    let seenHeaders: Headers | undefined;
    const base = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      seenHeaders = new Headers(init?.headers);
      return new Response(null, { status: 204 });
    });
    const f = createInstrumentedFetch(base as unknown as typeof fetch, log, {
      makeId: () => "rid-req",
    });
    const req = new Request("http://box/api/persons/2f1c8e2a-0000-4000-8000-000000000000", {
      method: "DELETE",
      headers: { "x-existing": "kept" },
    });
    await f(req);
    expect(seenHeaders?.get("x-request-id")).toBe("rid-req");
    expect(seenHeaders?.get("x-existing")).toBe("kept");
    const end = log.snapshot().at(-1)!;
    expect(end.fields).toMatchObject({
      method: "DELETE",
      path: "/api/:id/:id",
      requestId: "rid-req",
    });
  });
});
