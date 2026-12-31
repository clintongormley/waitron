import "@waitron/dashboard-kit/src/testing/ignore-send-signal.js";
import { createFreshSignInGate } from "./fresh-sign-in.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FetchLike } from "@waitron/dashboard-kit";
import { DashboardApi } from "./client.js";
import type { PrintAgentRow } from "./printing-api.js";
import { type ClockSetView } from "./servers-api.js";
import { SUPPORTED_LOCALES, type DepartmentReceiptWrite } from "@waitron/shared";

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return { ok, status, json: async () => body, text: async () => JSON.stringify(body) } as Response;
}

/** Without `as: "blob"`, the request helper resolves an empty body to `undefined`, whatever the success status. */
function emptyResponse(): Response {
  return { ok: true, status: 204, json: async () => undefined, text: async () => "" } as Response;
}

describe("DashboardApi", () => {
  it("reads all menu structures through one authenticated GET", async () => {
    const rows = [{ menu: { id: "m", name: "Menu" }, structure: { nodes: [] } }];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rows));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getMenuStructures()).toEqual(rows);
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
      "/management-api/menus/structures",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
  });

  it("encodes the whole Users page query without trimming the final search word", async () => {
    const result = { rows: [], page: 1, pageSize: 50, total: 51, anyPeople: true };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(result));
    const api = new DashboardApi("", fetchImpl);
    expect(
      await api.listStaffPage({
        page: 1,
        search: "Ada & Bea ",
        roleIds: ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"],
        status: "all",
        sortKey: "role",
        sortDirection: "descending",
        locale: "es-ES",
      }),
    ).toEqual(result);
    const url = new URL(fetchImpl.mock.calls[0]![0], "https://venue.test");
    expect(url.pathname).toBe("/management-api/staff/page");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      page: "1",
      search: "Ada & Bea ",
      roleId: "22222222-2222-4222-8222-222222222222",
      status: "all",
      sortKey: "role",
      sortDirection: "descending",
      locale: "es-ES",
    });
    expect(url.searchParams.getAll("roleId")).toEqual([
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
    ]);
    expect(fetchImpl.mock.calls[0]![1].method).toBe("GET");
  });
  it("reads a folder routing preview through its dedicated read-only POST", async () => {
    const answer = { moves: [], stations: [{ id: "s", name: "Kitchen" }], periods: [] };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
    const onSuccess = vi.fn();
    const api = new DashboardApi("", fetchImpl, undefined, onSuccess);
    const change = {
      kind: "move" as const,
      selection: { productIds: [], categoryIds: ["f"] },
      to: null,
    };
    expect(await api.previewProductItemsRouting(change)).toEqual(answer);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/venue-service/routing/product-items-preview",
      expect.objectContaining({ method: "POST", body: JSON.stringify(change) }),
    );
  });
  it("moves a mixed folder selection through its dedicated route", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await api.moveProductItems({ productIds: ["p"], categoryIds: ["f"] }, null);
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/folders/move",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ productIds: ["p"], categoryIds: ["f"], to: null }),
      }),
    );
  });
  it("sends the selected folder contents choice on deletion", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    const shown = [
      { id: "f", folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
    ];
    await api.deleteProductItems({ productIds: [], categoryIds: ["f"] }, "move_up", shown);
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/folders/delete",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ productIds: [], categoryIds: ["f"], contents: "move_up", shown }),
      }),
    );
  });
  it("sends the counts the client read before deleting with a category deletion", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    const shown = [
      { id: "f", folders: 1, products: 3, activeProducts: 2, routes: 3, ownRoutes: 3 },
    ];
    await api.deleteProductItems({ productIds: [], categoryIds: ["f"] }, "delete", shown);
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/folders/delete",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ productIds: [], categoryIds: ["f"], contents: "delete", shown }),
      }),
    );
  });
  it("reads ordered folder summaries using encoded repeated query parameters", async () => {
    const summaries = [
      { id: "a&b", folders: 2, products: 3, activeProducts: 3, routes: 1, ownRoutes: 1 },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(summaries));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.summariseFolders(["a&b", "c d"])).toEqual(summaries);
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/folders/summary?id=a%26b&id=c%20d",
      expect.objectContaining({ method: "GET" }),
    );
  });
  it("reads the current routing model", async () => {
    const routing = {
      stationTimes: [],
      todayEnds: null,
      clockReadable: true,
      zones: [{ id: "terrace", name: "Terrace" }],
      categories: [{ id: "drinks", name: "Drinks", parentId: null }],
      products: [{ id: "cola", name: "Cola", categoryId: "drinks" }],
      cells: [
        {
          row: { kind: "category", categoryId: "drinks" },
          zoneId: null,
          target: { kind: "station", stationId: "bar" },
        },
      ],
      defaultStationId: null,
      stations: [{ id: "bar", name: "Bar", active: true }],
      canMakeDefault: false,
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(routing));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getFolderRouting()).toEqual(routing);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/venue-service/routing?periods=false", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });
  it("uses the discovery, adoption and separate reader-management routes", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    const input = { providerId: "acme", providerRef: "v-1", name: "Garden" };
    await api.availableReaders("acme");
    await api.adoptReader(input);
    await api.renameReader("r-1", "Garden");
    await api.deleteReader("r-1");
    expect(fetchImpl.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
      ["/management-api/payments/providers/acme/available-readers", "GET", undefined],
      ["/management-api/payments/readers/adopt", "POST", JSON.stringify(input)],
      ["/management-api/payments/readers/r-1", "PATCH", JSON.stringify({ name: "Garden" })],
      ["/management-api/payments/readers/r-1", "DELETE", undefined],
    ]);
  });

  it("downloads an encrypted configuration export as binary", async () => {
    const artifact = new Blob(["encrypted"], { type: "application/octet-stream" });
    const response = new Response(artifact, { status: 200 });
    const fetchImpl = vi.fn().mockResolvedValue(response);
    const api = new DashboardApi("https://box.test", fetchImpl);
    expect(await (await api.exportConfiguration("a strong passphrase")).text()).toBe("encrypted");
    expect(fetchImpl).toHaveBeenCalledWith("https://box.test/management-api/configuration-export", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ passphrase: "a strong passphrase" }),
    });
  });

  it("reads the server's answer to a configuration export made with the browser's own fetch", async () => {
    // exportConfiguration reads a body only from the Response fetch returned, so a read means the
    // server answered.
    const readers = [vi.spyOn(Response.prototype, "json"), vi.spyOn(Response.prototype, "blob")];
    try {
      await new DashboardApi("", fetch)
        .exportConfiguration("a strong passphrase")
        .catch(() => undefined);
      expect(readers.flatMap((reader) => reader.mock.calls)).not.toHaveLength(0);
    } finally {
      for (const reader of readers) reader.mockRestore();
    }
  });

  it("rejects a failed configuration export with the envelope's code and the HTTP status", async () => {
    const response = new Response(JSON.stringify({ error: { code: "backup.not_primary" } }), {
      status: 409,
      headers: { "content-type": "application/json" },
    });
    const api = new DashboardApi("", vi.fn().mockResolvedValue(response));
    await expect(api.exportConfiguration("a strong passphrase")).rejects.toMatchObject({
      code: "backup.not_primary",
      status: 409,
    });
  });

  it("tells the shell when a configuration export finds the session expired", async () => {
    const response = new Response(
      JSON.stringify({ error: { code: "management_session.expired" } }),
      { status: 401, headers: { "content-type": "application/json" } },
    );
    const onError = vi.fn();
    const onSuccess = vi.fn();
    const api = new DashboardApi("", vi.fn().mockResolvedValue(response), onError, onSuccess);
    await expect(api.exportConfiguration("a strong passphrase")).rejects.toEqual({
      code: "management_session.expired",
      status: 401,
    });
    expect(onError.mock.calls).toEqual([["management_session.expired"]]);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("counts a successful configuration export as session activity", async () => {
    const response = new Response(new Blob(["encrypted"]), { status: 200 });
    const onSuccess = vi.fn();
    const api = new DashboardApi("", vi.fn().mockResolvedValue(response), undefined, onSuccess);
    await api.exportConfiguration("a strong passphrase");
    expect(onSuccess.mock.calls).toEqual([["/management-api/configuration-export"]]);
  });

  it("keeps a refused configuration export's params", async () => {
    const response = new Response(
      JSON.stringify({
        error: { code: "management.request_invalid", params: { field: "passphrase" } },
      }),
      { status: 400, headers: { "content-type": "application/json" } },
    );
    const api = new DashboardApi("", vi.fn().mockResolvedValue(response));
    await expect(api.exportConfiguration("short")).rejects.toEqual({
      code: "management.request_invalid",
      params: { field: "passphrase" },
      status: 400,
    });
  });

  it("falls back to server.internal (with the status) when the export error body is not JSON", async () => {
    const response = new Response("Bad Gateway", {
      status: 502,
      headers: { "content-type": "text/plain" },
    });
    const api = new DashboardApi("", vi.fn().mockResolvedValue(response));
    await expect(api.exportConfiguration("a strong passphrase")).rejects.toMatchObject({
      code: "server.internal",
      status: 502,
    });
  });

  it("uses session-scoped profile endpoints without a person id", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await api.getProfile();
    const details = {
      displayName: "Alex",
      firstNames: "Alex",
      lastNames: "Rivera",
      telephone: null,
      email: "alex@example.com",
    };
    await api.saveProfile(details);
    await api.changePassword({ password: "replacement" });
    await api.changePin({ pin: "4321" });
    await api.removePasskey("credential-id", {});
    expect(fetchImpl.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
      ["/management-api/session/me/profile", "GET", undefined],
      ["/management-api/session/me/profile", "PUT", JSON.stringify(details)],
      ["/management-api/session/me/password", "PUT", JSON.stringify({ password: "replacement" })],
      ["/management-api/session/me/pin", "PUT", JSON.stringify({ pin: "4321" })],
      ["/management-api/session/me/passkeys/credential-id", "DELETE", JSON.stringify({})],
    ]);
  });

  it("starts public Google login and session-scoped Google linking", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ configured: true }))
      .mockResolvedValueOnce(
        jsonResponse({ authorizationUrl: "https://accounts.google.test/login" }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ authorizationUrl: "https://accounts.google.test/link" }),
      );
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getGoogleConfig()).resolves.toEqual({ configured: true });
    await expect(api.beginGoogleLogin()).resolves.toEqual({
      authorizationUrl: "https://accounts.google.test/login",
    });
    await expect(api.beginGoogleLink({})).resolves.toEqual({
      authorizationUrl: "https://accounts.google.test/link",
    });
    expect(fetchImpl.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
      ["/management-api/google/config", "GET"],
      ["/management-api/google/login", "POST"],
      ["/management-api/session/me/google", "POST"],
    ]);
  });
  it("posts login credentials with cookies included", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ personId: "p1" }));
    const api = new DashboardApi("", fetchImpl);
    const out = await api.login({ email: "owner@x.com", password: "correct horse" });
    expect(out).toEqual({ personId: "p1" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/session", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@x.com", password: "correct horse" }),
    });
  });

  it("throws the envelope code on a non-2xx", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "password.invalid" } }, false, 401));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.login({ email: "owner@x.com", password: "x" })).rejects.toMatchObject({
      code: "password.invalid",
    });
  });

  it("lists staff with credentials", async () => {
    const roster = [
      {
        personId: "p1",
        displayName: "Ada",
        roleIds: ["manager"],
        status: "active",
        hasPassword: true,
        hasTotp: false,
        email: "ada@x.com",
      },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(roster));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listStaff()).toEqual(roster);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/staff", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("getStaffRoster GETs the pre-login roster with credentials", async () => {
    const roster = [{ personId: "p1", displayName: "Ada" }];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(roster));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getStaffRoster()).toEqual(roster);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/staff-roster", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("login sends the email and password", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ personId: "p1" }));
    const api = new DashboardApi("", fetchImpl);
    await api.login({ email: "owner@x.com", password: "correct horse" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/session", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@x.com", password: "correct horse" }),
    });
  });

  it("logout DELETEs the session and resolves undefined on an empty 204 body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.logout()).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/session", {
      method: "DELETE",
      credentials: "include",
    });
  });

  it("createPerson POSTs the new person and returns its id", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ id: "p2", invitationSent: true }));
    const api = new DashboardApi("", fetchImpl);
    const out = await api.createPerson({
      displayName: "Bea",
      firstNames: "Beatrice",
      lastNames: "Jones",
      telephone: null,
      roleIds: ["staff"],
      email: "bea@x.com",
    });
    expect(out).toEqual({ id: "p2", invitationSent: true });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/staff", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        displayName: "Bea",
        firstNames: "Beatrice",
        lastNames: "Jones",
        telephone: null,
        roleIds: ["staff"],
        email: "bea@x.com",
      }),
    });
  });

  it("requests and completes password recovery", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(jsonResponse({ personId: "p1" }));
    const api = new DashboardApi("", fetchImpl);
    await api.requestPasswordReset("bea@x.com");
    await api.completePasswordResetByCode({
      email: "bea@x.com",
      code: "012345",
      password: "a replacement password",
    });
    expect(fetchImpl).toHaveBeenNthCalledWith(1, "/management-api/password-reset", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "bea@x.com" }),
    });
    expect(fetchImpl).toHaveBeenNthCalledWith(2, "/management-api/account-actions/complete", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "bea@x.com",
        code: "012345",
        password: "a replacement password",
        purpose: "password_reset",
      }),
    });
  });

  it("loads the email delivery status and reads a captured message", async () => {
    const inbox = { mode: "local_capture", count: 1, messages: [{ id: "mail-1" }] };
    const message = { id: "mail-1", subject: "Set up your account", text: "Open the link" };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(inbox))
      .mockResolvedValueOnce(jsonResponse(message));
    const api = new DashboardApi("", fetchImpl);

    await expect(api.getEmailInbox()).resolves.toEqual(inbox);
    await expect(api.getTestEmail("mail/1")).resolves.toEqual(message);
    expect(fetchImpl).toHaveBeenNthCalledWith(1, "/management-api/email", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
    expect(fetchImpl).toHaveBeenNthCalledWith(2, "/management-api/email/message/mail%2F1", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });
  it("savePerson PUTs the complete administrative edit", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    const details = {
      displayName: "Ada",
      firstNames: "Ada Augusta",
      lastNames: "Lovelace",
      telephone: "+44 20",
      email: "ada@example.com",
      locale: "es-ES",
    };
    await api.savePerson("p1", details);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/staff/p1", {
      method: "PUT",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(details),
    });
  });

  it("resetPin POSTs without exposing a replacement PIN to the administrator", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.resetPin("p1")).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/staff/p1/reset-pin", {
      method: "POST",
      credentials: "include",
    });
  });

  it("resetLogin removes credentials and returns invitation delivery status", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ invitationSent: true }));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.resetLogin("p1")).resolves.toEqual({ invitationSent: true });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/staff/p1/reset-login", {
      method: "POST",
      credentials: "include",
    });
  });

  it("passkeyRegisterOptions POSTs the register/options route with current credentials", async () => {
    const payload = {
      challengeHandle: "ch-1",
      options: { challenge: "abc", rp: { id: "localhost" } },
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(payload));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.passkeyRegisterOptions({})).toEqual(payload);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/passkey/register/options", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
  });

  it("passkeyRegisterVerify POSTs the handle + signed response to the register/verify route", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ credentialId: "cred-1" }));
    const api = new DashboardApi("", fetchImpl);
    const body = { challengeHandle: "ch-1", response: { id: "cred-1", rawId: "raw" } };
    expect(await api.passkeyRegisterVerify(body)).toEqual({ credentialId: "cred-1" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/passkey/register/verify", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  });

  it("passkeySignals GETs what the password manager is told about the signed-in person", async () => {
    const payload = {
      rpId: "waitron.local",
      userId: "dXNlcg",
      credentialIds: ["cred-1"],
      name: "ana@example.com",
      displayName: "Ana",
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(payload));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.passkeySignals()).toEqual(payload);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/passkey/signals", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("passkeyAuthOptions POSTs the auth/options route with credentials and no body", async () => {
    const payload = { challengeHandle: "ch-2", options: { challenge: "def" } };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(payload));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.passkeyAuthOptions()).toEqual(payload);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/passkey/auth/options", {
      method: "POST",
      credentials: "include",
    });
  });

  it("passkeyAuthVerify POSTs the handle + signed assertion to auth/verify and returns the person id", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ personId: "p1" }));
    const api = new DashboardApi("", fetchImpl);
    const body = { challengeHandle: "ch-2", response: { id: "cred-1", rawId: "raw" } };
    expect(await api.passkeyAuthVerify(body)).toEqual({ personId: "p1" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/passkey/auth/verify", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  });

  it("listMenus GETs the menus with credentials", async () => {
    const menus = [{ id: "c1", name: "Lunch", active: true }];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(menus));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listMenus()).toEqual(menus);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/menus", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("createMenu POSTs the name and returns the created menu", async () => {
    const created = { id: "c2", name: "Dinner", active: true };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(created, true, 201));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.createMenu("Dinner")).toEqual(created);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/menus", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Dinner" }),
    });
  });

  it("duplicateMenu POSTs the copy's name to the menu's duplicate route and returns the copy", async () => {
    const copy = { id: "c3", name: "Dinner (copy)", active: true };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(copy, true, 201));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.duplicateMenu("c2", "Dinner (copy)")).toEqual(copy);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/menus/c2/duplicate", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Dinner (copy)" }),
    });
  });

  it("setVenueDefaultMenu PUTs the venue's default menuId", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await api.setVenueDefaultMenu("c2");
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/venue-default-menu", {
      method: "PUT",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ menuId: "c2" }),
    });
  });

  it("listCategories GETs the categories with credentials", async () => {
    const categories = [{ id: "cat1", name: "Starters", parentId: null }];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(categories));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listCategories()).toEqual(categories);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/categories", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("createCategory POSTs the category and returns the created category", async () => {
    const input = { name: "Mains", parentId: "cat1" };
    const created = { id: "cat2", ...input };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(created, true, 201));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.createCategory(input)).toEqual(created);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/categories", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
  });

  it("reads and updates a category and lists the library products", async () => {
    const category = { id: "cat1", name: "Starters", parentId: null };
    const product = {
      id: "p1",
      menuId: "menu1",
      categoryId: "cat1",
      name: "Croquettes",
      customerName: { es: "Homemade croquettes" },
      pricingUnit: "each",
      unitPrice: "8.00",
      active: true,
      allergens: null,

      diet: { vegan: "unknown", vegetarian: "unknown", contains: [] },
      dietOverride: null,
      image: null,
    };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(category))
      .mockResolvedValueOnce(jsonResponse({ ...category, name: "Food" }))
      .mockResolvedValueOnce(jsonResponse([product]));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getCategory("cat1")).toEqual(category);
    expect(await api.updateCategory("cat1", { name: "Food" })).toEqual({
      ...category,
      name: "Food",
    });
    expect(await api.listLibraryProducts()).toEqual([product]);
    expect(fetchImpl.mock.calls.map(([path, init]) => [path, init.method, init.body])).toEqual([
      ["/management-api/categories/cat1", "GET", undefined],
      ["/management-api/categories/cat1", "PATCH", JSON.stringify({ name: "Food" })],
      ["/management-api/products", "GET", undefined],
    ]);
  });

  it("opts into unit counts and reads delete impact by unit ID", async () => {
    const unit = {
      id: "u1",
      staffName: "Crate",
      staffAbbreviation: "c",
      name: {},
      abbreviation: {},
      precision: 0,
      productCount: 0,
    };
    const impact = { target: { id: "u1", name: "Crate" }, refusals: [], ends: [], removes: [] };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([unit]))
      .mockResolvedValueOnce(jsonResponse(impact));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.listUnitsWithProductCounts()).resolves.toEqual([unit]);
    await expect(api.getUnitDeleteImpact("u1")).resolves.toEqual(impact);
    expect(fetchImpl.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
      ["/management-api/units?include=productCounts", "GET"],
      ["/management-api/units/u1/delete-impact", "GET"],
    ]);
  });

  it("uses the canonical unit collection and item routes", async () => {
    const unit = {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "u1",
      name: { en: "portion" },
      abbreviation: { en: "pt" },
      precision: 2,
    };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([unit]))
      .mockResolvedValueOnce(jsonResponse(unit, true, 201))
      .mockResolvedValueOnce(jsonResponse({ ...unit, precision: 1 }))
      .mockResolvedValueOnce(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.listUnits()).resolves.toEqual([unit]);
    await expect(
      api.createUnit({
        staffName: "Staff unit",
        staffAbbreviation: "su",
        name: { en: "portion" },
        abbreviation: { en: "pt" },
        precision: 2,
        measure: false,
      }),
    ).resolves.toEqual(unit);
    await expect(api.updateUnit("u1", { precision: 1 })).resolves.toEqual({
      ...unit,
      precision: 1,
    });
    await expect(api.deleteUnit("u1")).resolves.toBeUndefined();
    expect(fetchImpl.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
      ["/management-api/units", "GET", undefined],
      [
        "/management-api/units",
        "POST",
        JSON.stringify({
          staffName: "Staff unit",
          staffAbbreviation: "su",
          name: { en: "portion" },
          abbreviation: { en: "pt" },
          precision: 2,
          measure: false,
        }),
      ],
      ["/management-api/units/u1", "PATCH", JSON.stringify({ precision: 1 })],
      ["/management-api/units/u1", "DELETE", undefined],
    ]);
  });

  it("changes availability of just the named product or variant", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await api.setProductAvailability("v1", false);
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
      "/management-api/products/availability",
      expect.objectContaining({
        method: "PUT",
        credentials: "include",
        body: JSON.stringify({ productIds: ["v1"], available: false }),
      }),
    );
  });

  it("changes several products' availability in one request", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await api.setProductsAvailability(["p1", "p2"], true);
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
      "/management-api/products/availability",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ productIds: ["p1", "p2"], available: true }),
      }),
    );
  });

  it("schedules one product's takeaway VAT change, naming the rate seen, and answers its rates", async () => {
    const rates = {
      takeawayVatRate: "10.00",
      takeawayVatRateWas: "10.00",
      takeawayVatChanges: [{ from: "2026-04-01", rate: "4.00" }],
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rates));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.scheduleTakeawayVatRate("p1", "4.00", "2026-04-01", null)).resolves.toEqual(
      rates,
    );
    await expect(api.scheduleTakeawayVatRate("p1", "21.00", "2026-05-01", "4.00")).resolves.toEqual(
      rates,
    );
    expect(fetchImpl.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
      [
        "/management-api/products/takeaway-vat",
        "PUT",
        JSON.stringify({ productIds: ["p1"], rate: "4.00", from: "2026-04-01", seen: null }),
      ],
      [
        "/management-api/products/takeaway-vat",
        "PUT",
        JSON.stringify({ productIds: ["p1"], rate: "21.00", from: "2026-05-01", seen: "4.00" }),
      ],
    ]);
  });

  it("records one product's takeaway VAT correction and answers its rates and the recording's id", async () => {
    const answer = {
      takeawayVatRate: "21.00",
      takeawayVatRateWas: "21.00",
      takeawayVatChanges: [],
      recordingId: "rec-1",
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.correctTakeawayVatRate("p1", "21.00", "2026-09-15")).resolves.toEqual(answer);
    expect(fetchImpl.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
      [
        "/management-api/products/takeaway-vat",
        "PUT",
        JSON.stringify({ productIds: ["p1"], rate: "21.00", from: "2026-09-15", correction: true }),
      ],
    ]);
  });

  it("records several products' takeaway VAT correction in one request and answers the recording's id", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ recordingId: "rec-2" }));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.correctTakeawayVatRates(["p1", "p2"], "21.00", "2026-09-15")).resolves.toEqual(
      { recordingId: "rec-2" },
    );
    expect(fetchImpl.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
      [
        "/management-api/products/takeaway-vat",
        "PUT",
        JSON.stringify({
          productIds: ["p1", "p2"],
          rate: "21.00",
          from: "2026-09-15",
          correction: true,
        }),
      ],
    ]);
  });

  it("changes several products' takeaway VAT in one request naming no rate seen", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(emptyResponse())
      .mockResolvedValueOnce(
        jsonResponse({
          takeawayVatRate: "21.00",
          takeawayVatRateWas: "10.00",
          takeawayVatChanges: [],
        }),
      );
    const api = new DashboardApi("", fetchImpl);
    await expect(
      api.scheduleTakeawayVatRates(["p1", "p2"], "21.00", "2027-01-01"),
    ).resolves.toBeUndefined();
    await expect(
      api.scheduleTakeawayVatRates(["p1"], "21.00", "2027-01-01"),
    ).resolves.toBeUndefined();
    expect(fetchImpl.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
      [
        "/management-api/products/takeaway-vat",
        "PUT",
        JSON.stringify({ productIds: ["p1", "p2"], rate: "21.00", from: "2027-01-01" }),
      ],
      [
        "/management-api/products/takeaway-vat",
        "PUT",
        JSON.stringify({ productIds: ["p1"], rate: "21.00", from: "2027-01-01" }),
      ],
    ]);
  });

  it("removes a scheduled takeaway VAT change and answers the product's rates", async () => {
    const rates = {
      takeawayVatRate: "10.00",
      takeawayVatRateWas: "10.00",
      takeawayVatChanges: [{ from: "2026-06-01", rate: "21.00" }],
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rates));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.removeTakeawayVatChange("p1", "2026-04-01", "4.00")).resolves.toEqual(rates);
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
      "/management-api/products/p1/takeaway-vat-changes/2026-04-01?rate=4.00",
      expect.objectContaining({ method: "DELETE", credentials: "include" }),
    );
  });

  it("listProducts GETs all products with credentials", async () => {
    const products = [
      {
        id: "p1",
        menuId: "c1",
        categoryId: null,
        name: "Black coffee",
        customerName: { es: "House black coffee" },
        pricingUnit: "each",
        unitPrice: "1.50",
        active: true,
        allergens: null,
        image: null,
      },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(products));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listProducts()).toEqual(products);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/products", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("imageLibraryRequest preserves multipart bodies and credentials", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ image: "deadbeef.png" }, true, 201));
    const api = new DashboardApi("", fetchImpl);
    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "photo.png", {
      type: "image/png",
    });
    const form = new FormData();
    form.set("file", file);
    expect(await api.imageLibraryRequest("/management-api/images", "POST", form)).toEqual({
      image: "deadbeef.png",
    });
    const call = fetchImpl.mock.calls[0] as [string, RequestInit];
    const [url, init] = call;
    expect(url).toBe("/management-api/images");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("include");
    expect(init.body).toBeInstanceOf(FormData);
    const part = (init.body as FormData).get("file");
    expect(part).toBeInstanceOf(File);
    expect((part as File).name).toBe("photo.png");
    // No content-type is set: the browser derives `multipart/form-data` and appends the boundary
    // itself; a manual content-type would drop the boundary and corrupt the upload.
    const headers = (init.headers ?? {}) as Record<string, string>;
    expect(headers["content-type"]).toBeUndefined();
  });

  it("imageLibraryRequest preserves an image error envelope", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "media.unsupported_type" } }, false, 415));
    const api = new DashboardApi("", fetchImpl);
    const file = new File([new Uint8Array([1, 2, 3])], "notes.txt", { type: "text/plain" });
    const form = new FormData();
    form.set("file", file);
    await expect(
      api.imageLibraryRequest("/management-api/images", "POST", form),
    ).rejects.toMatchObject({ code: "media.unsupported_type" });
  });

  it("getDepartmentReceipt GETs the department receipt with credentials", async () => {
    const payload = {
      receipt: { headerSubtitle: { "es-ES": "C/ Mayor 1" }, footerMessage: { "es-ES": "Gracias" } },
      policy: { printTradingName: true },
      receiptLanguage: "es-ES",
      operationDescriptionRequired: true,
      languages: ["es-ES"],
      warningLanguages: [],
      venueAddress: [],
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(payload));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getDepartmentReceipt("bar")).toEqual(payload);
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/venue-service/departments/bar/receipt",
      {
        method: "GET",
        credentials: "include",
        signal: expect.any(AbortSignal),
      },
    );
  });

  it("putDepartmentReceipt PUTs the full department draft and resolves undefined on an empty 204", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    const receipt: DepartmentReceiptWrite = {
      receipt: {
        headerSubtitle: { "es-ES": "C/ Mayor 1" },
        footerMessage: { "es-ES": "Gracias por su visita" },
      },
      policy: { printTradingName: true },
    };
    await expect(api.putDepartmentReceipt("bar", receipt)).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/venue-service/departments/bar/receipt",
      {
        method: "PUT",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(receipt),
      },
    );
  });

  it("putDepartmentReceipt throws the envelope code on a non-2xx", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "receipt.invalid" } }, false, 400));
    const api = new DashboardApi("", fetchImpl);
    await expect(
      api.putDepartmentReceipt("bar", {
        receipt: { footerMessage: { "es-ES": "x" } },
        policy: { printTradingName: true },
      }),
    ).rejects.toMatchObject({
      code: "receipt.invalid",
    });
  });

  it("offers no venue-made status calls", () => {
    for (const name of ["listStatuses", "createStatus", "updateStatus", "deactivateStatus"])
      expect(name in DashboardApi.prototype).toBe(false);
  });

  it("falls back to server.internal when the error body carries no code", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({}, false, 500));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.listStaff()).rejects.toMatchObject({ code: "server.internal" });
  });

  it("prefixes every path with the configured baseUrl", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse([]));
    const api = new DashboardApi("https://dash.example", fetchImpl);
    await api.listStaff();
    expect(fetchImpl).toHaveBeenCalledWith("https://dash.example/management-api/staff", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("defaults baseUrl to '' and fetchImpl to the global fetch", () => {
    // Exercises the constructor's default parameter initializers with no network call.
    expect(() => new DashboardApi()).not.toThrow();
  });

  it("reads open and handled alerts and marks an incident handled", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ visible: true, alerts: [] }))
      .mockResolvedValueOnce(jsonResponse({ visible: true, alerts: [] }))
      .mockResolvedValueOnce(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listAlerts()).toEqual({ visible: true, alerts: [] });
    await api.listHandledAlerts();
    await api.markIncidentHandled("a b");
    expect(fetchImpl.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
      ["/management-api/alerts", "GET"],
      ["/management-api/alerts/handled", "GET"],
      ["/management-api/alerts/incidents/a%20b/handled", "POST"],
    ]);
  });
});

describe("DashboardApi — roster", () => {
  it("getRoster GETs the snapshot for the period", async () => {
    const snapshot = { version: null, shifts: [] };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(snapshot));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getRoster("2026-03-02")).toEqual(snapshot);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/roster?period=2026-03-02", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("createRosterVersion POSTs { period }", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ versionId: "v1" }, true, 201));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.createRosterVersion("2026-03-02")).toEqual({ versionId: "v1" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/roster", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ period: "2026-03-02" }),
    });
  });

  it("addShift POSTs the shift under the version and returns { shiftId }", async () => {
    const input = {
      personId: "p1",
      startsAt: "2026-03-02T09:00:00Z",
      startsOffsetMinutes: 0,
      endsAt: "2026-03-02T13:00:00Z",
      endsOffsetMinutes: 0,
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ shiftId: "s1" }, true, 201));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.addShift("v1", input)).toEqual({ shiftId: "s1" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/roster/v1/shifts", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
  });

  it("updateShift PATCHes and removeShift DELETEs (both 204 → void)", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await api.updateShift("s1", { endsAt: "2026-03-02T18:00:00Z" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/roster/shifts/s1", {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ endsAt: "2026-03-02T18:00:00Z" }),
    });
    await api.removeShift("s1");
    expect(fetchImpl).toHaveBeenLastCalledWith("/management-api/roster/shifts/s1", {
      method: "DELETE",
      credentials: "include",
    });
  });

  it("publishRoster POSTs and returns { breaches }", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        breaches: [{ kind: "split_not_allowed", personId: "p1", shiftId: "s1" }],
      }),
    );
    const api = new DashboardApi("", fetchImpl);
    const out = await api.publishRoster("v1");
    expect(out.breaches[0]!.kind).toBe("split_not_allowed");
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/roster/v1/publish", {
      method: "POST",
      credentials: "include",
    });
  });
});

describe("DashboardApi — approvals", () => {
  it("listPendingSwaps GETs /management-api/swaps with credentials", async () => {
    const rows = [
      {
        id: "sw1",
        requestedByPersonId: "p1",
        fromShiftId: "s1",
        toPersonId: "p2",
        toShiftId: null,
        fromShift: {
          startsAt: "2026-03-02T09:00:00Z",
          startsOffsetMinutes: 60,
          endsAt: "2026-03-02T13:00:00Z",
          endsOffsetMinutes: 60,
        },
        toShift: null,
        status: "accepted",
        createdAt: "2026-03-02T00:00:00Z",
        paused: false,
      },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rows));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listPendingSwaps()).toEqual(rows);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/swaps", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("posts the reason with each scheduling decline", async () => {
    const fetchImpl = vi.fn().mockImplementation(() => Promise.resolve(emptyResponse()));
    const api = new DashboardApi("", fetchImpl);
    await api.decideSwap("sw1", "rejected", "No cover");
    await api.decideAbsence("ab1", "rejected", undefined, "Fully booked");
    expect(fetchImpl.mock.calls.map(([, options]) => JSON.parse(options.body))).toEqual([
      { decision: "rejected", reason: "No cover" },
      { decision: "rejected", reason: "Fully booked" },
    ]);
  });

  it("decideSwap POSTs the decision and resolves undefined on an empty 204", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.decideSwap("sw1", "approved")).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/swaps/sw1/decide", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "approved" }),
    });
  });

  it("listPendingAbsences GETs /management-api/absences with credentials", async () => {
    const rows = [
      {
        id: "ab1",
        personId: "p1",
        kind: "holiday",
        startsOn: "2026-03-02",
        endsOn: "2026-03-04",
        status: "requested",
        note: null,
        createdAt: "2026-03-02T00:00:00Z",
      },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rows));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listPendingAbsences()).toEqual(rows);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/absences", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("decideAbsence POSTs the decision to the absences decide route", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.decideAbsence("ab1", "rejected")).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/absences/ab1/decide", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "rejected" }),
    });
  });
});

describe("DashboardApi — whoami + my schedule (staff self-service)", () => {
  it("getMe GETs the whoami route and returns the session and venue identity", async () => {
    const body = {
      personId: "p1",
      roleIds: ["staff"],
      locale: "en-GB",
      venueLocale: "es-ES",
      sessionDefault: "es-ES",
      venueName: "Deli Test SL",
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(body));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getMe()).toEqual(body);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/session/me", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("getMe surfaces a null stored locale for a person with no preference", async () => {
    const body = {
      personId: "p1",
      roleIds: ["manager"],
      locale: null,
      venueLocale: "es-ES",
      sessionDefault: "es-ES",
      venueName: "Deli Test SL",
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(body));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getMe()).toEqual(body);
  });

  it("listMyShifts GETs my shifts over the [from, to) window", async () => {
    const rows = [
      {
        id: "sh1",
        startsAt: "2026-05-04T09:00:00Z",
        startsOffsetMinutes: 0,
        endsAt: "2026-05-04T17:00:00Z",
        endsOffsetMinutes: 0,
        description: "bar",
        rosterVersionId: "rota-week",
      },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rows));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listMyShifts("2026-05-04", "2026-05-11")).toEqual(rows);
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/me/schedule/shifts?from=2026-05-04&to=2026-05-11",
      { method: "GET", credentials: "include", signal: expect.any(AbortSignal) },
    );
  });

  it("listMySwaps GETs the swaps I'm party to", async () => {
    const rows = [
      {
        id: "sw1",
        requestedByPersonId: "p2",
        fromShiftId: "sh2",
        toPersonId: "p1",
        toShiftId: null,
        status: "requested",
        createdAt: "2026-05-05T00:00:00Z",
        otherPersonName: "Colleague",
        direction: "offered_to_me",
        paused: false,
        fromShift: null,
        toShift: null,
      },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rows));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listMySwaps()).toEqual(rows);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/me/schedule/swaps", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("requestSwap POSTs a give-away and returns { swapId } — never carries a personId", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ swapId: "sw9" }, true, 201));
    const api = new DashboardApi("", fetchImpl);
    const req = { fromShiftId: "sh1", toPersonId: "p2", toShiftId: null };
    expect(await api.requestSwap(req)).toEqual({ swapId: "sw9" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/me/schedule/swaps", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(req),
    });
  });

  it("acceptSwap POSTs the accept route and resolves undefined on an empty 204", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.acceptSwap("sw1")).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/me/schedule/swaps/sw1/accept", {
      method: "POST",
      credentials: "include",
    });
  });

  it("listMyAbsences GETs my absences (any status)", async () => {
    const rows = [
      {
        id: "ab1",
        personId: "p1",
        kind: "holiday",
        startsOn: "2026-06-01",
        endsOn: "2026-06-03",
        status: "requested",
        note: null,
        createdAt: "2026-06-01T00:00:00Z",
      },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rows));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listMyAbsences()).toEqual(rows);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/me/schedule/absences", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("requestAbsence POSTs the request and returns { absenceId } — never carries a personId", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ absenceId: "ab9" }, true, 201));
    const api = new DashboardApi("", fetchImpl);
    const req = {
      kind: "holiday" as const,
      startsOn: "2026-07-01",
      endsOn: "2026-07-05",
      note: "Away",
    };
    expect(await api.requestAbsence(req)).toEqual({ absenceId: "ab9" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/me/schedule/absences", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(req),
    });
  });

  it("requestSwap throws the envelope code on a non-2xx", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "swap.not_permitted" } }, false, 403));
    const api = new DashboardApi("", fetchImpl);
    await expect(
      api.requestSwap({ fromShiftId: "sh1", toPersonId: "p2", toShiftId: null }),
    ).rejects.toMatchObject({ code: "swap.not_permitted" });
  });
});

describe("DashboardApi — purchase invoices", () => {
  const invoice = {
    id: "pi-1",
    supplierTaxId: "B12345678",
    supplierName: "Westfield Distribution Ltd",
    supplierInvoiceNumber: "F-2026/001",
    issuedOn: "2026-08-10",
    receivedOn: "2026-08-12",
    total: "121.00",
    regime: "general",
    deductibleProportion: "100.00",
    note: null,
    lines: [{ rate: "21.00", base: "100.00", tax: "21.00", kind: "ordinary" }],
  };

  it("listPurchaseInvoices GETs the collection with credentials", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse([invoice]));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listPurchaseInvoices()).toEqual([invoice]);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/purchase-invoices", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("createPurchaseInvoice POSTs the header + lines and returns the created invoice (201)", async () => {
    const input = {
      header: {
        supplierTaxId: "B12345678",
        supplierName: "Westfield Distribution Ltd",
        supplierInvoiceNumber: "F-2026/001",
        issuedOn: "2026-08-10",
        receivedOn: "2026-08-12",
        total: "121.00",
        regime: "general" as const,
        deductibleProportion: "100.00",
        note: null,
      },
      lines: [{ rate: "21.00", base: "100.00", tax: "21.00", kind: "ordinary" as const }],
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(invoice, true, 201));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.createPurchaseInvoice(input)).toEqual(invoice);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/purchase-invoices", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
  });

  it("updatePurchaseInvoice PATCHes the header + lines and resolves undefined on a 204", async () => {
    const patch = {
      header: { supplierName: "Corrected name", total: "242.00" },
      lines: [{ rate: "10.00", base: "100.00", tax: "10.00", kind: "capital" as const }],
    };
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.updatePurchaseInvoice("pi-1", patch)).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/purchase-invoices/pi-1", {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
  });

  it("deletePurchaseInvoice DELETEs the invoice and resolves undefined on a 204", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.deletePurchaseInvoice("pi-1")).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/purchase-invoices/pi-1", {
      method: "DELETE",
      credentials: "include",
    });
  });

  it("rejects with the envelope code on a duplicate (409)", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "purchase.duplicate" } }, false, 409));
    const api = new DashboardApi("", fetchImpl);
    await expect(
      api.createPurchaseInvoice({
        header: {
          supplierTaxId: "B1",
          supplierName: "X",
          supplierInvoiceNumber: "DUP",
          issuedOn: "2026-08-10",
          receivedOn: "2026-08-12",
          total: "0.00",
        },
        lines: [{ rate: "0.00", base: "0.00", tax: "0.00" }],
      }),
    ).rejects.toMatchObject({ code: "purchase.duplicate" });
  });
});

describe("DashboardApi — floor plan (zones + tables)", () => {
  it("listZones GETs /management-api/zones with credentials", async () => {
    const rows = [{ id: "z1", name: "Dining room", active: true }];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rows));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listZones()).toEqual(rows);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/zones", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("updateZone PATCHes the addressed zone's mutable slice (empty 204 body)", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.updateZone("z1", { name: "Lounge" })).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/zones/z1", {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Lounge" }),
    });
  });

  it("getFloorPlan GETs a set's layout of the zone", async () => {
    const plan = {
      zoneId: "z1",
      setId: "s1",
      setName: "Dinner",
      revision: 0,
      savedAt: null,
      tables: [],
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(plan));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getFloorPlan("s1", "z1")).toEqual(plan);
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/floor-plan-sets/s1/zones/z1/floor-plan",
      {
        method: "GET",
        credentials: "include",
        signal: expect.any(AbortSignal),
      },
    );
  });

  it("saveFloorPlan PUTs the draft to the set's layout of the zone and returns the new revision and ids", async () => {
    const body = {
      revision: 0,
      tables: [
        {
          key: "a",
          label: "1",
          shortName: "1",
          seats: 4,
          fixed: false,
          placement: null,
          partKeys: [],
        },
      ],
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ revision: 1, ids: { a: "t1" } }));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.saveFloorPlan("s1", "z1", body)).toEqual({ revision: 1, ids: { a: "t1" } });
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/floor-plan-sets/s1/zones/z1/floor-plan",
      {
        method: "PUT",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    );
  });

  it("listTables GETs /management-api/tables with credentials", async () => {
    const rows = [
      {
        id: "t1",
        label: "4",
        zoneId: "z1",
        planTableId: null,
        createdAt: "2026-08-17T00:00:00Z",
      },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rows));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listTables()).toEqual(rows);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/tables", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("listTables with includeDisabled GETs the disabled tables too", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse([]));
    const api = new DashboardApi("", fetchImpl);
    await api.listTables({ includeDisabled: true });
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
      "/management-api/tables?includeDisabled=true",
      {
        method: "GET",
        credentials: "include",
        signal: expect.any(AbortSignal),
      },
    );
  });
});

describe("DashboardApi — kitchen stations + routing", () => {
  it("listStations GETs /management-api/stations with credentials", async () => {
    const rows = [{ id: "s1", name: "Kitchen", displayOrder: 0, isDefault: true, active: true }];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rows));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listStations()).toEqual(rows);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/stations", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("createStation POSTs { name } and returns the id (201)", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ id: "s1" }, true, 201));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.createStation({ name: "Grill" })).toEqual({ id: "s1" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/stations", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Grill" }),
    });
  });

  it("createStation carries isDefault without manual order", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ id: "s2" }, true, 201));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.createStation({ name: "Bar", isDefault: true })).toEqual({
      id: "s2",
    });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/stations", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Bar", isDefault: true }),
    });
  });

  it("updateStation PATCHes the addressed station's mutable slice (empty 204 body)", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.updateStation("s1", { name: "Pass" })).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/stations/s1", {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Pass" }),
    });
  });

  it("deleteStation DELETEs the station and returns its complete impact", async () => {
    const impact = { target: { id: "s1", name: "Station" }, refusals: [], ends: [], removes: [] };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(impact));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.deleteStation("s1")).resolves.toEqual(impact);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/stations/s1", {
      method: "DELETE",
      credentials: "include",
    });
  });

  it("setDefaultStation POSTs the station's default route (empty 204 body)", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.setDefaultStation("s1")).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/stations/s1/default", {
      method: "POST",
      credentials: "include",
    });
  });

  it("createStation rejects with { code } on a non-2xx (name already taken)", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "station.name_taken" } }, false, 409));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.createStation({ name: "Kitchen" })).rejects.toMatchObject({
      code: "station.name_taken",
    });
  });

  it("setDefaultStation rejects with { code } on a non-2xx (station not found)", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "station.not_found" } }, false, 404));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.setDefaultStation("nope")).rejects.toMatchObject({
      code: "station.not_found",
    });
  });

  // ── Kitchen courses + fire control ─────────────────────────────────────────────────────────────

  it("listCourses GETs /management-api/courses with credentials", async () => {
    const rows = [{ id: "k1", name: "Starters", displayOrder: 0, active: true }];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rows));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listCourses()).toEqual(rows);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/courses", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("createCourse POSTs { name } and returns the id (201)", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ id: "k1" }, true, 201));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.createCourse({ name: "Desserts" })).toEqual({ id: "k1" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/courses", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Desserts" }),
    });
  });

  it("createCourse can carry an optional displayOrder", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ id: "k2" }, true, 201));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.createCourse({ name: "Mains", displayOrder: 1 })).toEqual({ id: "k2" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/courses", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Mains", displayOrder: 1 }),
    });
  });

  it("updateCourse PATCHes the addressed course's mutable slice (empty 204 body)", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(
      api.updateCourse("k1", { name: "Coffee", displayOrder: 2 }),
    ).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/courses/k1", {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Coffee", displayOrder: 2 }),
    });
  });

  it("deleteCourse returns its complete impact without a disable query", async () => {
    const impact = {
      target: { id: "k1", name: "Starters" },
      refusals: [],
      ends: [],
      removes: [{ key: "course_products", count: 2, targets: [] }],
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(impact));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.deleteCourse("k1")).resolves.toEqual(impact);
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith("/management-api/courses/k1", {
      method: "DELETE",
      credentials: "include",
    });
  });

  it("moveCourse PUTs { to } to the course's position and returns the renumbered list", async () => {
    const rows = [
      { id: "k2", name: "Mains", displayOrder: 0, active: true },
      { id: "k1", name: "Starters", displayOrder: 1, active: true },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rows));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.moveCourse("k1", 1)).toEqual(rows);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/courses/k1/position", {
      method: "PUT",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ to: 1 }),
    });
  });

  it("createCourse rejects with { code } on a non-2xx (name already taken)", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "course.name_taken" } }, false, 409));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.createCourse({ name: "Starters" })).rejects.toMatchObject({
      code: "course.name_taken",
    });
  });
});

describe("DashboardApi — devices, pairing mode and join requests", () => {
  const rows = [
    {
      id: "d1",
      kind: "kds_station",
      stationId: "s1",
      label: "Kitchen screen",
      active: true,
      lastSeenAt: "2026-08-25T14:30:00.000Z",
      enrolledAt: "2026-08-20T09:00:00.000Z",
      deviceProfileId: "dp1",
    },
    {
      id: "d2",
      kind: "kds_station",
      stationId: null,
      label: "Pass",
      active: false,
      lastSeenAt: null,
      enrolledAt: "2026-08-19T09:00:00.000Z",
      deviceProfileId: null,
    },
  ];

  it("listDevices GETs /management-api/devices with credentials", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rows));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listDevices()).toEqual(rows);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/devices", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  // ── Pairing mode + join requests ───────────────────────────────────────────────────────────────

  it("pairingMode GETs the window's state and the address devices use", async () => {
    const state = {
      open: true,
      openUntil: "2026-09-08T10:15:00.000Z",
      deviceAddress: "https://waitron.local",
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(state));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.pairingMode()).toEqual(state);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/pairing-mode", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("takePairingHold POSTs with NO body and returns the hold's id and lapse", async () => {
    const hold = { holdId: "h1", openUntil: "2026-09-08T10:15:00.000Z" };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(hold));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.takePairingHold()).toEqual(hold);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/pairing-mode/holds", {
      method: "POST",
      credentials: "include",
    });
  });

  it("renewPairingHold POSTs the hold's renew route with NO body and returns the new lapse", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ openUntil: "2026-09-08T10:16:00.000Z" }));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.renewPairingHold("h1")).toEqual({ openUntil: "2026-09-08T10:16:00.000Z" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/pairing-mode/holds/h1/renew", {
      method: "POST",
      credentials: "include",
    });
  });

  it("renewPairingHold rejects with device.pairing_hold_lapsed when the server forgot the hold", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ error: { code: "device.pairing_hold_lapsed" } }, false, 404),
      );
    const api = new DashboardApi("", fetchImpl);
    await expect(api.renewPairingHold("h1")).rejects.toMatchObject({
      code: "device.pairing_hold_lapsed",
    });
  });

  it("releasePairingHold DELETEs the hold and resolves undefined on an empty 204", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.releasePairingHold("h1")).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/pairing-mode/holds/h1", {
      method: "DELETE",
      credentials: "include",
    });
  });

  it("joinRequests GETs the asked-for kind's queue, and the rows carry no number", async () => {
    const rows = [
      {
        id: "j1",
        kind: "device",
        label: "Pass screen",
        createdAt: "2026-09-08T10:00:00.000Z",
        pairingBy: { name: "Ana", mine: false },
      },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rows));
    const api = new DashboardApi("", fetchImpl);
    const got = await api.joinRequests("device");
    expect(got).toEqual(rows);
    // The row's OWN shape is the guarantee — not a search of rendered markup.
    expect(Object.keys(got[0]!)).toEqual(["id", "kind", "label", "createdAt", "pairingBy"]);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/join-requests?kind=device", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("joinRequests asks for the print_agent queue by kind", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse([]));
    const api = new DashboardApi("", fetchImpl);
    await api.joinRequests("print_agent");
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/join-requests?kind=print_agent", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("joinChallenge GETs the row's three shuffled numbers", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ choices: ["12", "47", "83"] }));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.joinChallenge("j1")).toEqual({ choices: ["12", "47", "83"] });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/join-requests/j1/challenge", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("denyJoinRequest POSTs the deny route and resolves undefined on an empty 204", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.denyJoinRequest("j1")).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/join-requests/j1/deny", {
      method: "POST",
      credentials: "include",
    });
  });

  it("denyJoinRequest sends the ask's createdAt when given one", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(
      api.denyJoinRequest("j1", { createdAt: "2026-09-08T10:02:00.000Z" }),
    ).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/join-requests/j1/deny", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ createdAt: "2026-09-08T10:02:00.000Z" }),
    });
  });

  it("checkDeviceJoinNumber POSTs the tapped number, the hold and the ask, and resolves undefined on a 204", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(
      api.checkDeviceJoinNumber("j1", {
        choice: "47",
        holdId: "h1",
        createdAt: "2026-09-08T10:02:00.000Z",
      }),
    ).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/device-join-requests/j1/check", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ choice: "47", holdId: "h1", createdAt: "2026-09-08T10:02:00.000Z" }),
    });
  });

  it("checkDeviceJoinNumber rejects with device.join_mismatch when the number was wrong", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "device.join_mismatch" } }, false, 400));
    const api = new DashboardApi("", fetchImpl);
    await expect(
      api.checkDeviceJoinNumber("j1", {
        choice: "12",
        holdId: "h1",
        createdAt: "2026-09-08T10:02:00.000Z",
      }),
    ).rejects.toMatchObject({ code: "device.join_mismatch" });
  });

  it("acceptDeviceJoinRequest POSTs the typed name and profile", async () => {
    const accepted = { deviceId: "j1", name: "Pass screen", formFactor: "kds" };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(accepted));
    const api = new DashboardApi("", fetchImpl);
    expect(
      await api.acceptDeviceJoinRequest("j1", {
        name: "Pass screen",
        profileId: "dp1",
      }),
    ).toEqual(accepted);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/device-join-requests/j1/accept", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Pass screen", profileId: "dp1" }),
      signal: expect.any(AbortSignal),
    });
  });

  it("acceptDeviceJoinRequest rejects with join_request.unclaimed when this login holds no claim", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "join_request.unclaimed" } }, false, 409));
    const api = new DashboardApi("", fetchImpl);
    await expect(
      api.acceptDeviceJoinRequest("j1", { name: "Pass", profileId: "dp1" }),
    ).rejects.toMatchObject({ code: "join_request.unclaimed" });
  });

  it("createDeviceProfile POSTs the profile body including its form factor + inactivity timeout (201)", async () => {
    const stored = {
      id: "p9",
      name: "Counter",

      capabilities: ["open-cash-drawer"],
      formFactor: "pos",
      inactivityTimeoutSeconds: 300,
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(stored, true, 201));
    const api = new DashboardApi("", fetchImpl);
    expect(
      await api.createDeviceProfile("Counter", ["open-cash-drawer"], "pos", 300, {
        receiptPrinterIds: ["pr2", "pr1"],
        paymentSlipPrinterIds: ["pr3"],
      }),
    ).toEqual(stored);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/device-profiles", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Counter",

        capabilities: ["open-cash-drawer"],
        formFactor: "pos",
        inactivityTimeoutSeconds: 300,
        receiptPrinterIds: ["pr2", "pr1"],
        paymentSlipPrinterIds: ["pr3"],
      }),
    });
  });

  it("updateDeviceProfile PUTs the profile body including its form factor + inactivity timeout (200)", async () => {
    const stored = {
      id: "p1",
      name: "Kitchen",

      capabilities: ["prepare-orders"],
      formFactor: "kds",
      inactivityTimeoutSeconds: null,
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(stored));
    const api = new DashboardApi("", fetchImpl);
    expect(
      await api.updateDeviceProfile("p1", "Kitchen", ["prepare-orders"], "kds", null, {
        receiptPrinterIds: [],
        paymentSlipPrinterIds: ["pr1"],
      }),
    ).toEqual(stored);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/device-profiles/p1", {
      method: "PUT",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Kitchen",

        capabilities: ["prepare-orders"],
        formFactor: "kds",
        inactivityTimeoutSeconds: null,
        receiptPrinterIds: [],
        paymentSlipPrinterIds: ["pr1"],
      }),
    });
  });

  it("sends a profile's scope, sign-in rule and starting screen beside its lists, only as given", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ id: "p1" }));
    const api = new DashboardApi("", fetchImpl);
    const printers = { receiptPrinterIds: [], paymentSlipPrinterIds: [] };
    await api.createDeviceProfile(
      "Terrace",

      ["take-orders"],
      "pos",
      null,
      printers,
      {
        departmentId: "d1",
        allowedZoneIds: ["z2"],
        startingZoneId: "z2",
        admittedStaffRoleIds: ["job-waiter"],
        startingScreen: "show-schedule",
      },
    );
    await api.updateDeviceProfile("p1", "Terrace", [], "pos", null, printers, {
      startingScreen: null,
    });
    const bodies = (fetchImpl.mock.calls as unknown as [string, RequestInit][]).map(([, init]) =>
      JSON.parse(init.body as string),
    );
    expect(bodies).toEqual([
      {
        name: "Terrace",

        capabilities: ["take-orders"],
        formFactor: "pos",
        inactivityTimeoutSeconds: null,
        receiptPrinterIds: [],
        paymentSlipPrinterIds: [],
        departmentId: "d1",
        allowedZoneIds: ["z2"],
        startingZoneId: "z2",
        admittedStaffRoleIds: ["job-waiter"],
        startingScreen: "show-schedule",
      },
      {
        name: "Terrace",

        capabilities: [],
        formFactor: "pos",
        inactivityTimeoutSeconds: null,
        receiptPrinterIds: [],
        paymentSlipPrinterIds: [],
        startingScreen: null,
      },
    ]);
  });

  it("reads the departments and zones a profile can serve, and nothing else of the venue's setup", async () => {
    const departments = [{ id: "d1", name: "Restaurant", active: true }];
    const zones = [
      { id: "z1", name: "Terrace", departmentId: "d1", active: false, serviceMode: "prepay" },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        departments: departments.map((department) => ({ ...department, tradingName: "R" })),
        zones: zones.map((zone) => ({ ...zone, departmentName: "R" })),
      }),
    );
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getProfileScopeChoices()).toEqual({ departments, zones });
    expect(fetchImpl.mock.calls[0]![0]).toBe("/management-api/venue-service/departments-and-zones");
  });

  it("updateDevice PATCHes the whole edit to the device's route (204)", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    const input = {
      name: "Bar 2",
      profileId: "dp3",
      stationId: "s1",
      receiptPrinterId: "pr1",
      paymentSlipPrinterId: null,
      madeHereStationIds: ["s2"],
    };
    await expect(api.updateDevice("d1", input)).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith("/management-api/devices/d1", {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
  });

  it("updateDevice rejects with the refusal's code and params", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "device.binding_invalid", params: { field: "receiptPrinterId" } } },
          false,
          400,
        ),
      );
    const api = new DashboardApi("", fetchImpl);
    await expect(
      api.updateDevice("d1", {
        name: "Bar",
        profileId: "dp1",
        receiptPrinterId: "pr9",
        paymentSlipPrinterId: null,
        madeHereStationIds: [],
      }),
    ).rejects.toMatchObject({
      code: "device.binding_invalid",
      params: { field: "receiptPrinterId" },
    });
  });

  // ── Per-user language preference ───────────────────────────────────────────────────────────────

  it("getLocales GETs the public locale menu and venue identity", async () => {
    const body = {
      locales: [
        { code: "es-ES", label: SUPPORTED_LOCALES[0].label },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: "es-ES",
      loginDefault: "es-ES",
      venueName: "Deli Test SL",
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(body));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getLocales()).toEqual(body);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/locales", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("getLocales reuses its read until forgetLocales, then reads again", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        locales: [],
        venueDefault: "es-ES",
        loginDefault: "es-ES",
        venueName: "Old SL",
      }),
    );
    const api = new DashboardApi("", fetchImpl);
    await api.getLocales();
    await api.getLocales();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    fetchImpl.mockImplementation(async () =>
      jsonResponse({
        locales: [],
        venueDefault: "es-ES",
        loginDefault: "es-ES",
        venueName: "New SL",
      }),
    );
    api.forgetLocales();
    expect((await api.getLocales()).venueName).toBe("New SL");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("putLocale PUTs the session locale route with a { locale } body and returns nothing", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    expect(await api.putLocale("en-GB")).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/session/me/locale", {
      method: "PUT",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ locale: "en-GB" }),
    });
  });

  it("putLocale rejects with the server code when the locale is unsupported", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "locale.unsupported" } }, false, 422));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.putLocale("xx-XX")).rejects.toMatchObject({ code: "locale.unsupported" });
  });
});

describe("DashboardApi — printing (agents + printers + jobs)", () => {
  const agents: PrintAgentRow[] = [
    {
      id: "a1",
      name: "Kitchen agent",
      host: "kitchen.local",
      setupUrl: null,
      active: true,
      nodeId: null,
      onThisBox: false,
      spare: null,
      bluetooth: "available",
      lastSeenAt: "2026-08-25T14:30:00.000Z",
      answering: true,
      enrolledAt: "2026-08-20T09:00:00.000Z",
    },
    {
      id: "a2",
      name: "Old agent",
      host: null,
      setupUrl: null,
      active: false,
      nodeId: null,
      onThisBox: false,
      spare: null,
      bluetooth: null,
      lastSeenAt: null,
      answering: false,
      enrolledAt: "2026-08-19T09:00:00.000Z",
    },
  ];
  const printers = [
    {
      id: "p1",
      name: "Kitchen",
      transport: "network_tcp",
      host: "10.0.0.9",
      port: 9100,
      localKey: null,
      pollId: null,
      active: true,
    },
  ];
  const jobs = [
    {
      id: "j1",
      printerId: "p1",
      status: "done",
      attempts: 1,
      lastError: null,
      createdAt: "2026-08-25T14:00:00.000Z",
      deliveredAt: "2026-08-25T14:00:05.000Z",
    },
  ];

  it("updateAgent PATCHes the display name with management credentials", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.updateAgent("a1", { name: "Kitchen" })).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/print-agents/a1", {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Kitchen" }),
    });
  });

  it("listAgents GETs /management-api/print-agents with credentials", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(agents));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listAgents()).toEqual(agents);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/print-agents", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("acceptPrintAgentJoinRequest POSTs the tapped number and resolves on an empty 204", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.acceptPrintAgentJoinRequest("j1", { choice: "47" })).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/print-agent-join-requests/j1/accept", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ choice: "47" }),
    });
  });

  it("acceptPrintAgentJoinRequest rejects with device.join_mismatch when the number was wrong", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "device.join_mismatch" } }, false, 400));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.acceptPrintAgentJoinRequest("j1", { choice: "12" })).rejects.toMatchObject({
      code: "device.join_mismatch",
    });
  });

  it("revokeAgent POSTs the agent's revoke route and resolves undefined on an empty 204", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.revokeAgent("a1")).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/print-agents/a1/revoke", {
      method: "POST",
      credentials: "include",
    });
  });

  it("listPrinters GETs /management-api/printers with credentials", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(printers));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listPrinters()).toEqual(printers);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/printers", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("listPrinterProfiles GETs /management-api/printer-profiles with credentials", async () => {
    const offers = [{ printerId: "p1", profileId: "dp1", profileName: "Counter" }];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(offers));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listPrinterProfiles()).toEqual(offers);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/printer-profiles", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("listPrinterStationNames GETs /management-api/printer-stations with credentials", async () => {
    const stations = [{ printerId: "p1", stationId: "s1", stationName: "Grill" }];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(stations));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listPrinterStationNames()).toEqual(stations);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/printer-stations", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("createPrinter POSTs the input and returns the created id (201)", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ id: "p9" }, true, 201));
    const api = new DashboardApi("", fetchImpl);
    const input = {
      name: "USB",
      transport: "usb" as const,
      localKey: "SN-1",
    };
    expect(await api.createPrinter(input)).toEqual({ id: "p9" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/printers", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
  });

  it("createPrinter rejects with { code } on a missing transport field (printer.invalid_config, 400)", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "printer.invalid_config" } }, false, 400));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.createPrinter({ name: "Bad", transport: "usb" })).rejects.toMatchObject({
      code: "printer.invalid_config",
    });
  });

  it("createPrinter rejects with { code } when a device is already registered (409)", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ error: { code: "printer.already_registered" } }, false, 409),
      );
    const api = new DashboardApi("", fetchImpl);
    await expect(
      api.createPrinter({ name: "Dup", transport: "usb", localKey: "SN-1" }),
    ).rejects.toMatchObject({ code: "printer.already_registered" });
  });

  it("requests an address check and preserves the server's timing", async () => {
    const target = { host: "192.168.20.247", port: 9100, requestedAt: 1000, expiresAt: 31000 };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(target));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.probePrinterAddress({ host: target.host, port: target.port })).toEqual(target);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/printer-discovery/probe", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ host: target.host, port: target.port }),
    });
  });

  it("startPrinterDiscovery POSTs the discovery-start route and returns the window end", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ discoveryUntil: 1234 }));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.startPrinterDiscovery()).toEqual({ discoveryUntil: 1234 });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/printer-discovery/start", {
      method: "POST",
      credentials: "include",
    });
  });

  it("renews the printer discovery window without reporting dashboard session activity", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ discoveryUntil: 5678 }));
    const activity = vi.fn();
    const api = new DashboardApi("", fetchImpl, undefined, activity);
    expect(await api.background.renewPrinterDiscovery()).toEqual({ discoveryUntil: 5678 });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/printer-discovery/renew", {
      method: "POST",
      credentials: "include",
    });
    expect(activity).not.toHaveBeenCalled();
  });

  it("listDiscoveredPrinters GETs the discovered-printers route and decodes the rows", async () => {
    const rows = [
      {
        agentId: "a1",
        agentName: "Kitchen agent",
        transport: "usb",
        localKey: "SN-1",
        make: "Epson",
        model: "TM-T20",
        name: "EPSON TM-T20",
        alreadyRegistered: false,
        printerId: null,
        lastSeenAt: "2023-11-14T22:13:20.000Z",
      },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rows));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listDiscoveredPrinters()).toEqual(rows);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/discovered-printers", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("asks a named print agent to pair with a Bluetooth address using the PIN", async () => {
    const pending = {
      id: "c1",
      kind: "pair",
      address: "00:11:22:33:44:55",
      state: "pending",
      expiresInMs: 120_000,
    } as const;
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ command: pending }, true, 202));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.pairBluetooth("a1", "00:11:22:33:44:55", "0000")).toEqual({
      command: pending,
    });
    expect(fetchImpl).toHaveBeenNthCalledWith(1, "/management-api/print-agents/a1/bluetooth/pair", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: "00:11:22:33:44:55", pin: "0000" }),
    });
  });

  it("updatePrinter PATCHes the printer's route and resolves undefined on an empty 204", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    const patch = {
      name: "Kitchen 2",
      host: "10.0.0.20",
    };
    await expect(api.updatePrinter("p1", patch)).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/printers/p1", {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
  });

  it("resendPrintJob POSTs the selected job with management credentials", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ jobId: "new-job" }));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.resendPrintJob("j1", "p2")).toEqual({ jobId: "new-job" });
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/print-jobs/j1/resend",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify({ printerId: "p2" }),
      }),
    );
  });

  it("getPrintJobPreview GETs the selected job preview", async () => {
    const preview = {
      text: "Receipt",
      qrData: [],
      blocks: [{ kind: "text", text: "Receipt" }],
      omittedGraphics: false,
      truncated: false,
      unsupported: false,
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(preview));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getPrintJobPreview("j1")).toEqual(preview);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/print-jobs/j1/preview", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("listRecentJobs GETs /management-api/print-jobs with credentials", async () => {
    const moveOffers = [
      {
        sourcePrinterId: "p1",
        printerName: "Kitchen",
        jobIds: ["j1"],
        targetPrinterIds: ["p2"],
        ownOnlyCount: 0,
      },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ jobs, moveOffers }));
    const api = new DashboardApi("", fetchImpl);
    const listed = await api.listRecentJobs();
    expect([...listed]).toEqual(jobs);
    expect(listed.moveOffers).toEqual(moveOffers);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/print-jobs?moveOffers=1", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("testPrint POSTs the printer's measurement-sheet route and returns its job", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ jobId: "j9" }, true, 202));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.testPrint("p1")).toEqual({ jobId: "j9" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/printers/p1/test-print", {
      method: "POST",
      credentials: "include",
    });
  });

  it("printTestPage POSTs the printer's test-page route and returns its job", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ jobId: "j11" }, true, 202));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.printTestPage("p1")).toEqual({ jobId: "j11" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/printers/p1/print-test-page", {
      method: "POST",
      credentials: "include",
    });
  });

  it("sampleReceipt POSTs the draft paper width and resolution", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ jobId: "j10" }, true, 202));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.sampleReceipt("p1", { paperWidth: "58mm", resolution: "203dpi" })).toEqual({
      jobId: "j10",
    });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/printers/p1/sample-receipt", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: '{"paperWidth":"58mm","resolution":"203dpi"}',
    });
  });

  it("testPrinterDrawer POSTs a separate drawer test and returns its job", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ jobId: "drawer-1" }, true, 202));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.testPrinterDrawer("p1")).toEqual({ jobId: "drawer-1" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/printers/p1/test-drawer", {
      method: "POST",
      credentials: "include",
    });
  });

  it("testPrinterDrawer propagates permission refusals", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "auth.forbidden" } }, false, 403));
    await expect(new DashboardApi("", fetchImpl).testPrinterDrawer("p1")).rejects.toMatchObject({
      code: "auth.forbidden",
    });
  });

  it("testPrint rejects with { code } on a non-2xx (printer not found)", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "printer.not_found" } }, false, 404));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.testPrint("nope")).rejects.toMatchObject({ code: "printer.not_found" });
  });

  // ── Station↔printer mapping ────────────────────────────────────────────────────────────────────
  // The mutation route is `/stations/:sid/printers/:pid`, so the method's (stationId, printerId)
  // arguments must land in that order.

  it("listPrinterStations GETs the printer's stations route and decodes the pairs", async () => {
    const rows = [{ stationId: "s1", printerId: "p1" }];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rows));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.listPrinterStations("p1")).toEqual(rows);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/printers/p1/stations", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("attachPrinterToStation POSTs /stations/:sid/printers/:pid and resolves undefined on an empty 204", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.attachPrinterToStation("s1", "p1")).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/stations/s1/printers/p1", {
      method: "POST",
      credentials: "include",
    });
  });

  it("attachPrinterToStation rejects with { code } when an end is not live (station.not_found, 404)", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "station.not_found" } }, false, 404));
    const api = new DashboardApi("", fetchImpl);
    await expect(api.attachPrinterToStation("nope", "p1")).rejects.toMatchObject({
      code: "station.not_found",
    });
  });

  it("putPrinterOnEveryStation POSTs /printers/:pid/stations and resolves undefined on an empty 204", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.putPrinterOnEveryStation("p1")).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/printers/p1/stations", {
      method: "POST",
      credentials: "include",
    });
  });

  it("detachPrinterFromStation DELETEs /stations/:sid/printers/:pid and resolves undefined on an empty 204", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.detachPrinterFromStation("s1", "p1")).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/stations/s1/printers/p1", {
      method: "DELETE",
      credentials: "include",
    });
  });
});

describe("DashboardApi — reporting (sales & takings)", () => {
  it("getSalesOverview GETs the overview route and returns the parsed shape", async () => {
    const overview = {
      businessDay: "2026-08-29",
      takings: { tenderTotal: "1234.50", tipTotal: "42.00", grossTotal: "1234.50" },
      departmentTakings: [],
      closureSummary: {
        billsClosed: { count: 37, total: "1234.50" },
        deferredPayments: "0.00",
        received: "1234.50",
      },
      counts: { sales: 37, corrections: 1, voids: 2 },
      openTables: { open: 3, total: 12 },
      topSellers: [{ name: "Coffee", quantity: "18.000", total: "36.00", variants: [] }],
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(overview));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getSalesOverview()).toEqual(overview);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/reports/overview", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("getDailyClose GETs the daily-close route with the businessDay query and returns the parsed shape", async () => {
    const close = {
      businessDay: "2026-08-28",
      vat: {
        byRate: [{ rate: "21.00", base: "100.00", tax: "21.00" }],
        baseTotal: "100.00",
        taxTotal: "21.00",
        grossTotal: "121.00",
      },
      cash: {
        byOrigin: [
          {
            source: "device",
            deviceId: "device-1",
            deviceName: "Bar 1",
            byMethod: [
              { method: "cash", amount: "80.00", tip: "5.00" },
              { method: "card", amount: "41.00", tip: "0.00" },
            ],
            cashTakings: "80.00",
          },
        ],
        tenderTotal: "121.00",
        tipTotal: "5.00",
      },
      departmentTakings: [],
      closureSummary: {
        billsClosed: { count: 8, total: "121.00" },
        deferredPayments: "0.00",
        received: "121.00",
      },
      counts: { sales: 12, corrections: 0, voids: 1 },
      topSellers: [
        {
          name: "Snack",
          quantity: "9.000",
          total: "45.00",
          variants: [{ name: "Large snack", quantity: "9.000", total: "45.00" }],
        },
      ],
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(close));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getDailyClose("2026-08-28")).toEqual(close);
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/reports/daily-close?businessDay=2026-08-28",
      { method: "GET", credentials: "include", signal: expect.any(AbortSignal) },
    );
  });

  it("getSalesPeriod GETs the period route with from/to and returns the parsed shape", async () => {
    const period = {
      from: "2026-08-01",
      to: "2026-08-28",
      vat: {
        byRate: [{ rate: "10.00", base: "500.00", tax: "50.00" }],
        baseTotal: "500.00",
        taxTotal: "50.00",
        grossTotal: "550.00",
      },
      topSellers: [{ name: "Menu", quantity: "120.000", total: "1440.00", variants: [] }],
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(period));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getSalesPeriod("2026-08-01", "2026-08-28")).toEqual(period);
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/reports/period?from=2026-08-01&to=2026-08-28",
      { method: "GET", credentials: "include", signal: expect.any(AbortSignal) },
    );
  });

  it("getCategorySales GETs the categories route with the range, mode and extras flag", async () => {
    const report = {
      mode: "current",
      tree: [
        {
          kind: "category",
          id: "c1",
          name: "Drinks of the day",
          depth: 0,
          gross: "12.10",
          net: "10.00",
          direct: { gross: "12.10", net: "10.00", lines: 2 },
          children: [],
        },
      ],
      gross: "12.10",
      net: "10.00",
      grossComplete: false,
      linesWithoutGross: 3,
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(report));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getCategorySales("2026-08-01", "2026-08-28", "current", true)).toEqual(report);
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/reports/categories?from=2026-08-01&to=2026-08-28&mode=current&extrasIntoDish=true",
      { method: "GET", credentials: "include", signal: expect.any(AbortSignal) },
    );
    await api.getCategorySales("2026-08-02", "2026-08-02", "at_time_of_sale", false);
    expect(fetchImpl).toHaveBeenLastCalledWith(
      "/management-api/reports/categories?from=2026-08-02&to=2026-08-02&mode=at_time_of_sale&extrasIntoDish=false",
      { method: "GET", credentials: "include", signal: expect.any(AbortSignal) },
    );
  });

  it("getReportPrinters GETs the report printers route", async () => {
    const printers = [{ id: "p1", name: "Bar" }];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(printers));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getReportPrinters()).toEqual(printers);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/reports/printers", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("printCategorySales POSTs the range, mode, extras flag and printer, and returns the job id", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ jobId: "job-1" }, true, 202));
    const api = new DashboardApi("", fetchImpl);
    const input = {
      from: "2026-08-01",
      to: "2026-08-28",
      mode: "at_time_of_sale" as const,
      extrasIntoDish: false,
      printerId: "p1",
    };
    expect(await api.printCategorySales(input)).toEqual({ jobId: "job-1" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/reports/categories/print", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
  });

  it("getOverdueOrders GETs the overdue-orders route and returns the parsed shape", async () => {
    const body = {
      orders: [
        {
          orderId: "order-1",
          orderNumber: 101,
          tableLabel: "T4",
          stationName: "Grill",
          ageMinutes: 22,
          band: "forgotten",
        },
        {
          orderId: "order-2",
          orderNumber: 102,
          tableLabel: null,
          stationName: "Bar",
          ageMinutes: 11,
          band: "overdue",
        },
      ],
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(body));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getOverdueOrders()).toEqual(body);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/reports/overdue-orders", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });
});

describe("DashboardApi — recent logs and log verbosity", () => {
  it("getRecentLogs GETs the recent endpoint with the chosen limit and level", async () => {
    const lines = [{ at: "2026-08-31T10:00:00Z", level: "info", event: "boot" }];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ lines }));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getRecentLogs(50, "all")).toEqual({ lines });
    expect(fetchImpl).toHaveBeenCalledWith(
      "/management-api/diagnostics/recent?limit=50&level=all",
      {
        method: "GET",
        credentials: "include",
        signal: expect.any(AbortSignal),
      },
    );
  });

  it("getRecentLogs defaults the limit to 200", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ lines: [] }));
    const api = new DashboardApi("", fetchImpl);
    await api.getRecentLogs();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/diagnostics/recent?limit=200", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("getVerbosity GETs the verbosity endpoint", async () => {
    const verbosity = { level: "info", revertsAt: null };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(verbosity));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getVerbosity()).toEqual(verbosity);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/diagnostics/verbosity", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("setVerbosity POSTs the level + ttl", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await expect(api.setVerbosity("debug", 5)).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/diagnostics/verbosity", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ level: "debug", ttlMinutes: 5 }),
    });
  });
});

it("renews a pairing hold without reporting dashboard session activity", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ openUntil: "2026-09-12T12:15:00Z" }));
  const activity = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, activity);
  expect(await api.background.renewPairingHold("h1")).toEqual({
    openUntil: "2026-09-12T12:15:00Z",
  });
  expect(fetchImpl).toHaveBeenCalledWith("/management-api/pairing-mode/holds/h1/renew", {
    method: "POST",
    credentials: "include",
  });
  expect(activity).not.toHaveBeenCalled();
});

describe("requests' time limits", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** A fetch that answers `body` after `ms`, and rejects as a real fetch does if it is aborted first. */
  function answersAfter(ms: number, body: unknown): FetchLike {
    return vi.fn<FetchLike>(
      (_url, init) =>
        new Promise<Response>((resolve, reject) => {
          const timer = setTimeout(() => resolve(jsonResponse(body)), ms);
          init.signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new DOMException("The operation was aborted.", "AbortError"));
          });
        }),
    );
  }

  /** Settles `promise` into an inspectable record without letting a rejection go unhandled. */
  function track<T>(promise: Promise<T>): { settled?: { value?: T; error?: unknown } } {
    const record: { settled?: { value?: T; error?: unknown } } = {};
    promise.then(
      (value) => (record.settled = { value }),
      (error: unknown) => (record.settled = { error }),
    );
    return record;
  }

  it.each([
    ["a reader's status", (api: DashboardApi): Promise<unknown> => api.readerStatus("r-1")],
    [
      "the provider's available readers",
      (api: DashboardApi): Promise<unknown> => api.availableReaders("acme"),
    ],
  ])("accepts %s at 45 seconds and gives up at 50 seconds", async (_what, read) => {
    const fetchImpl = answersAfter(45_000, { ok: 1 });
    const out = track(read(new DashboardApi("", fetchImpl)));
    const late = track(read(new DashboardApi("", answersAfter(60_000, { ok: 1 }))));

    await vi.advanceTimersByTimeAsync(30_000);
    expect(out.settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(out.settled).toEqual({ value: { ok: 1 } });
    expect(late.settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(late.settled).toEqual({ error: { code: "connection.timed_out" } });
  });

  type Send = (api: DashboardApi) => Promise<unknown>;
  const none = {} as never;
  it.each<[seconds: number, what: string, send: Send]>([
    [600, "the old box's data", (api) => api.downloadOldBoxData("n")],
    [600, "the accountant's export", (api) => api.downloadAccountantExport({ from: "", to: "" })],
    [600, "the configuration export", (api) => api.exportConfiguration("p")],
    [120, "backup apply", (api) => api.applyBackup(none)],
    [120, "backup disable", (api) => api.disableBackup()],
    [120, "backup key change", (api) => api.rotateBackupKey(none)],
    [120, "live copy save", (api) => api.saveStreamSettings(none)],
    [120, "live copy test", (api) => api.testStreamBucket(none)],
    [120, "live copy removal", (api) => api.turnOffStream()],
    [120, "live copy restart", (api) => api.restartStream()],
    [120, "recovery pack received", (api) => api.markRecoveryPackReceived(1, "k")],
    [7_200, "backup check", (api) => api.checkBackup("k", new AbortController().signal)],
    [120, "Cloud refresh", (api) => api.refreshCloudConnection()],
    [120, "Cloud start", (api) => api.startCloudConnection()],
    [120, "Cloud reconnection", (api) => api.reconnectCloudConnection()],
    [120, "Cloud check", (api) => api.checkCloudConnection()],
    [120, "Cloud completion", (api) => api.completeCloudConnection(none)],
    [120, "Cloud revocation", (api) => api.revokeCloudConnection()],
    [120, "replacement preparation", (api) => api.prepareCloudReplacement()],
    [120, "replacement reissue", (api) => api.reissueCloudReplacement()],
    [120, "replacement check", (api) => api.checkCloudReplacement()],
    [120, "remote access", (api) => api.setCloudRemoteAccess(false, true)],
    [120, "outside dashboard", (api) => api.setOutsideDashboard(false, true)],
    [120, "Cloud sign-in start", (api) => api.startCloudSignIn("t")],
    [120, "owner recovery read", (api) => api.readCloudOwnerRecovery()],
    [120, "owner recovery decision", (api) => api.decideCloudOwnerRecovery("approve", none)],
    [120, "handover start", (api) => api.startHandover(none)],
    [120, "server removal", (api) => api.removeServer("n")],
    [120, "server clearing", (api) => api.clearServer("n")],
    [120, "shutdown cancellation", (api) => api.cancelBoxShutdown()],
    [120, "free space", (api) => api.freeBoxSpace()],
    [120, "email settings test", (api) => api.testEmailSettings(none)],
    [120, "email settings removal", (api) => api.removeEmailSettings()],
    [120, "failed email retry", (api) => api.retryEmailFailure("m", "a@b.test")],
    [120, "paid email resumption", (api) => api.resumePaidMail("p")],
    [50, "reader deletion", (api) => api.deleteReader("r")],
    [50, "reader adoption", (api) => api.adoptReader(none)],
    [50, "partial refund release", (api) => api.releasePartialRefund("p")],
    [50, "partial refund retention", (api) => api.retainPartialRefund("p", none)],
    [50, "bill payment check", (api) => api.resolveStuckBillPayment("p")],
    [50, "order refund", (api) => api.refundOrderOverpayment("o", "p", none)],
    [50, "order overpayment kept as tip", (api) => api.keepOrderOverpayment("o", "s", "1.00")],
  ])("gives up after %i seconds on %s", async (seconds, _what, send) => {
    const out = track(send(new DashboardApi("", answersAfter(seconds * 2_000, {}))));

    await vi.advanceTimersByTimeAsync((seconds - 1) * 1_000);
    expect(out.settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(out.settled).toEqual({ error: { code: "connection.timed_out" } });
  });

  it("still gives up on another read at 30 seconds", async () => {
    const out = track(new DashboardApi("", answersAfter(240_000, [])).listReaders());

    await vi.advanceTimersByTimeAsync(30_000);
    expect(out.settled).toEqual({ error: { code: "connection.timed_out" } });
  });

  it("allows the alerts response to arrive after the default read limit", async () => {
    const response = { visible: true, alerts: [] };
    const out = track(new DashboardApi("", answersAfter(50_000, response)).listAlerts());

    await vi.advanceTimersByTimeAsync(40_000);
    expect(out.settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(out.settled).toEqual({ value: response });
  });

  it("still bounds an alerts read that never answers", async () => {
    const out = track(new DashboardApi("", answersAfter(240_000, [])).listAlerts());

    await vi.advanceTimersByTimeAsync(54_000);
    expect(out.settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(out.settled).toEqual({ error: { code: "connection.timed_out" } });
  });

  it("gives up on a device accept that never answers at 30 seconds", async () => {
    const out = track(
      new DashboardApi("", answersAfter(240_000, {})).acceptDeviceJoinRequest("j1", {
        name: "Pass",
        profileId: "dp1",
      }),
    );

    await vi.advanceTimersByTimeAsync(29_999);
    expect(out.settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(out.settled).toEqual({ error: { code: "connection.timed_out" } });
  });
});

describe("inline translation transport", () => {
  it("reads projected languages, encoded cursor and repeated target references", async () => {
    const page = {
      configuration: "current-config",
      config: { defaultLanguage: "es", languages: ["es", "en"] },
      required: ["es"],
      rows: [],
      next: null,
      total: 0,
    };
    const paths: string[] = [];
    const api = new DashboardApi("", async (path) => {
      paths.push(path);
      return new Response(JSON.stringify(page));
    });
    expect(
      await api.getContentTranslationTargets({
        languages: ["en"],
        missing: { mode: "language", language: "en" },
        after: '{"kind":"unit","id":"a&b"}',
      }),
    ).toEqual(page);
    expect(
      await api.getContentTranslationTargets({
        languages: ["en"],
        targets: [
          { kind: "unit", id: "a&b" },
          { kind: "product", id: "c d" },
        ],
      }),
    ).toEqual(page);
    await api.getContentTranslationTargets({ languages: ["x/y"], missing: { mode: "all" } });
    expect(paths).toEqual([
      "/management-api/content-translations?language=en&missing=language&missingLanguage=en&after=%7B%22kind%22%3A%22unit%22%2C%22id%22%3A%22a%26b%22%7D",
      "/management-api/content-translations?language=en&target=unit%3Aa%26b&target=product%3Ac+d",
      "/management-api/content-translations?language=x%2Fy&missing=all",
    ]);
  });
  it("sends the complete batch once, receives canonical names and keeps background writes active", async () => {
    const input = {
      edits: [
        {
          kind: "unit" as const,
          id: "unit",
          expected: "token",
          text: " English ",
          language: "en",
          field: "name" as const,
        },
      ],
    };
    let request: RequestInit | undefined;
    const answer = {
      saved: [{ kind: "unit", id: "unit", language: "en", field: "name", text: "English" }],
    };
    const api = new DashboardApi("", async (_path, init) => {
      request = init;
      return new Response(JSON.stringify(answer));
    });
    expect(await api.background.saveContentTranslations(input)).toEqual(answer);
    expect(request?.method).toBe("PUT");
    expect(JSON.parse(request?.body as string)).toEqual(input);
    expect(new Headers(request?.headers).has("x-waitron-live")).toBe(false);
  });
  it("keeps domain cause, target, field and language in a refused batch", async () => {
    const params = {
      causeCode: "product.invalid",
      causeParams: { field: "customerName" },
      kind: "product",
      id: "p",
      field: "name",
      language: "es",
    };
    const api = new DashboardApi(
      "",
      async () =>
        new Response(JSON.stringify({ error: { code: "content.translation_refused", params } }), {
          status: 400,
        }),
    );
    await expect(api.saveContentTranslations({ edits: [] })).rejects.toMatchObject({
      code: "content.translation_refused",
      params,
    });
  });
});

describe("department receipt client contracts", () => {
  it("reads authored department fields with independent policy and no global defaults", async () => {
    const payload = {
      receipt: { headerSubtitle: { "es-ES": "Sala" } },
      policy: { printTradingName: true },
      operationDescriptionRequired: true,
      receiptLanguage: "es-ES",
      languages: ["es-ES"],
      warningLanguages: [],
      venueAddress: ["Street"],
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(payload));
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getDepartmentReceipt("dept")).toEqual(payload);
    expect(fetchImpl.mock.calls[0]).toEqual([
      "/management-api/venue-service/departments/dept/receipt",
      { method: "GET", credentials: "include", signal: expect.any(AbortSignal) },
    ]);
  });
  it("sends translations only to the selected department", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    await api.putDepartmentReceipt("dept", {
      receipt: { footerMessage: { "ca-ES": "Gràcies" } },
      policy: { printTradingName: true },
    });
    expect(fetchImpl.mock.calls[0]).toEqual([
      "/management-api/venue-service/departments/dept/receipt",
      {
        method: "PUT",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          receipt: { footerMessage: { "ca-ES": "Gràcies" } },
          policy: { printTradingName: true },
        }),
      },
    ]);
  });
  it("reads and writes the department address and receipt policies together", async () => {
    const model = {
      receipt: { printAddress: false },
      policy: { printTradingName: true },
      receiptLanguage: "es-ES",
      operationDescriptionRequired: true,
      languages: ["es-ES"],
      warningLanguages: [],
      venueAddress: [],
    };
    const input = { receipt: { printAddress: false }, policy: model.policy };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(model))
      .mockResolvedValueOnce(emptyResponse());
    const api = new DashboardApi("", fetchImpl);
    expect(await api.getDepartmentReceipt("bar")).toEqual(model);
    await api.putDepartmentReceipt("bar", input);
    expect(fetchImpl.mock.calls[0]![0]).toBe(
      "/management-api/venue-service/departments/bar/receipt",
    );
    expect(fetchImpl.mock.calls[1]).toEqual([
      "/management-api/venue-service/departments/bar/receipt",
      {
        method: "PUT",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      },
    ]);
  });
});

it.each(["Zone", "Department"] as const)(
  "hierarchy %s uses encoded impact GET and active DELETE with complete 200 responses",
  async (kind) => {
    const impact = {
      target: { id: "a/b", name: "Garden" },
      refusals: [
        {
          code: "zone.profile_in_use",
          params: { zoneId: "a/b", profileId: "p1" },
          targets: [{ id: "p1", name: "Terrace till" }],
        },
      ],
      ends: [],
      removes: [{ key: "tables", count: 1, targets: [{ id: "t1", name: "Table 1" }] }],
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(impact));
    const active = vi.fn();
    const api = new DashboardApi("", fetchImpl, undefined, active);
    const path =
      kind === "Zone"
        ? "/management-api/zones/a%2Fb"
        : "/management-api/venue-service/departments/a%2Fb";
    expect(await api[`get${kind}DeleteImpact`]("a/b")).toEqual(impact);
    expect(fetchImpl.mock.calls[0]).toEqual([
      `${path}/delete-impact`,
      { method: "GET", credentials: "include", signal: expect.any(AbortSignal) },
    ]);
    expect(await api.background[`get${kind}DeleteImpact`]("a/b")).toEqual(impact);
    expect(new Headers(fetchImpl.mock.calls[1]![1].headers).get("x-waitron-live")).toBe("1");
    expect(active).toHaveBeenCalledOnce();
    expect(await api[`delete${kind}`]("a/b")).toEqual(impact);
    expect(fetchImpl.mock.calls[2]).toEqual([path, { method: "DELETE", credentials: "include" }]);
    expect(active).toHaveBeenCalledTimes(2);
    expect(await api.background[`delete${kind}`]("a/b")).toEqual(impact);
    expect(fetchImpl.mock.calls[3]).toEqual([path, { method: "DELETE", credentials: "include" }]);
  },
);

it("does not offer reversible zone removal", () => {
  expect(new DashboardApi()).not.toHaveProperty("deactivateZone");
});

it("the venue theme read is a passive GET of /api/theme, even from the active client", async () => {
  const reply = { hash: "h", css: "", logo: null };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(reply));
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  expect(await api.getVenueTheme()).toEqual(reply);
  const [path, init] = fetchImpl.mock.calls[0]!;
  expect(new URL(path, "http://localhost").pathname).toBe("/api/theme");
  expect(init.method).toBe("GET");
  expect(new Headers(init.headers).get("x-waitron-live")).toBe("1");
  expect(active).not.toHaveBeenCalled();
});

it("encodes retained translation cell tuples and keeps their background read passive", async () => {
  const cells = [
    { kind: "unit" as const, id: "u:a&b", language: "es", field: "abbreviation" as const },
    { kind: "product" as const, id: "dish / two", language: "en", field: "name" as const },
  ];
  const reply = {
    config: { defaultLanguage: "es", languages: ["es", "en"] },
    required: ["es"],
    configuration: "configuration",
    cells: [],
  };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(reply));
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  expect(await api.background.getContentTranslationCells(cells)).toEqual(reply);
  const [path, init] = fetchImpl.mock.calls[0]!;
  const url = new URL(path, "http://localhost");
  expect(url.pathname).toBe("/management-api/content-translations/cells");
  expect([...url.searchParams]).toEqual([
    ["cell", '["unit","u:a&b","es","abbreviation"]'],
    ["cell", '["product","dish / two","en","name"]'],
  ]);
  expect(init.method).toBe("GET");
  expect(new Headers(init.headers).get("x-waitron-live")).toBe("1");
  expect(active).not.toHaveBeenCalled();
});

it("reads the box's health and frees its disk through the box routes", async () => {
  const freed = { freedBytes: 600_000, deleted: 2, failed: 0, backupRunning: false, freeBytes: 9 };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(freed));
  const api = new DashboardApi("", fetchImpl);
  await api.getBoxHealth();
  expect(await api.freeBoxSpace()).toEqual(freed);
  const calls = fetchImpl.mock.calls as [string, RequestInit][];
  expect(calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
    ["/api/box/health", "GET", undefined],
    ["/api/box/free-space", "POST", "{}"],
  ]);
});

it("marks an alert handled with no body", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
  const api = new DashboardApi("", fetchImpl);
  await api.markIncidentHandled("a b");
  const calls = fetchImpl.mock.calls as [string, RequestInit][];
  expect(calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
    ["/management-api/alerts/incidents/a%20b/handled", "POST", undefined],
  ]);
});

it("asks the box for a clock challenge", async () => {
  const challenge = { challengeId: "ch-1", boxAt: "2026-10-22T18:10:00.000Z" };
  const fetchImpl = vi.fn().mockResolvedValueOnce(jsonResponse(challenge));
  const api = new DashboardApi("", fetchImpl);
  expect(await api.clockChallenge()).toEqual(challenge);
  const calls = fetchImpl.mock.calls as [string, RequestInit][];
  expect(calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
    ["/api/box/clock-challenge", "POST", "{}"],
  ]);
});

it("asks the box to set its clock to this device's time and answers the step", async () => {
  const set = {
    confirmationId: "c-2",
    stepMs: 86_400_000,
    confirmedAt: "2026-10-23T18:10:02.000Z",
  } satisfies ClockSetView;
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(set));
  const api = new DashboardApi("", fetchImpl);
  expect(await api.clockSet({ challengeId: "ch-1", deviceAt: 1_761_156_601_000 })).toEqual(set);
  const calls = fetchImpl.mock.calls as [string, RequestInit][];
  expect(calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
    ["/api/box/clock-set", "POST", '{"challengeId":"ch-1","deviceAt":1761156601000}'],
  ]);
});

it("sends each shutdown action to the box with its own method and decision", async () => {
  const staff = [{ displayName: "Pat", state: "working" }];
  const checking = { phase: "checking" };
  const ready = { phase: "ready" };
  const idle = { phase: "idle" };
  const fetchImpl = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse(staff))
    .mockResolvedValueOnce(jsonResponse(checking))
    .mockResolvedValueOnce(jsonResponse(checking))
    .mockResolvedValueOnce(jsonResponse(ready))
    .mockResolvedValueOnce(jsonResponse(idle));
  const api = new DashboardApi("", fetchImpl);

  expect(await api.getBoxShutdownStaff()).toEqual(staff);
  expect(await api.startBoxShutdown()).toEqual(checking);
  expect(await api.resolveBoxShutdown("retry")).toEqual(checking);
  expect(await api.confirmBoxShutdownDownload("waitron-final.backup.enc")).toEqual(ready);
  expect(await api.cancelBoxShutdown()).toEqual(idle);
  const calls = fetchImpl.mock.calls as [string, RequestInit][];
  expect(calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
    ["/api/box/shutdown", "GET", undefined],
    ["/api/box/shutdown", "POST", "{}"],
    ["/api/box/shutdown", "PATCH", '{"decision":"retry"}'],
    ["/api/box/shutdown", "PATCH", '{"decision":"backup-saved","name":"waitron-final.backup.enc"}'],
    ["/api/box/shutdown", "DELETE", "{}"],
  ]);
});

it("asks the box to restart its server", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({}, true, 202));
  const api = new DashboardApi("", fetchImpl);
  await api.restartBox();
  await api.endSafeMode(["bookings"]);
  const calls = fetchImpl.mock.calls as [string, RequestInit][];
  expect(calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
    ["/api/box/restart", "POST", "{}"],
    ["/api/box/end-safe-mode", "POST", '{"turnOn":["bookings"]}'],
  ]);
});

it("asks the box to prepare its system update, and to restart into it, naming no day", async () => {
  const fetchImpl = vi.fn().mockImplementation(async () => jsonResponse({}));
  const api = new DashboardApi("", fetchImpl);
  await api.prepareBoxSystem();
  await api.restartBoxSystem();
  const calls = fetchImpl.mock.calls as [string, RequestInit][];
  expect(calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
    ["/api/box/system/prepare", "POST", undefined],
    ["/api/box/system/restart", "POST", undefined],
  ]);
});

it("rejects a refused restart with its code", async () => {
  const fetchImpl = vi
    .fn()
    .mockResolvedValue(
      jsonResponse(
        { error: { code: "authorization.not_permitted", params: { permission: "person.admin" } } },
        false,
        403,
      ),
    );
  const api = new DashboardApi("", fetchImpl);
  await expect(api.restartBox()).rejects.toMatchObject({ code: "authorization.not_permitted" });
});

it("rejects a refused clock set with its code and reason", async () => {
  const fetchImpl = vi
    .fn()
    .mockResolvedValue(
      jsonResponse(
        { error: { code: "clock.set_refused", params: { reason: "synchronised" } } },
        false,
        409,
      ),
    );
  const api = new DashboardApi("", fetchImpl);
  await expect(api.clockSet({ challengeId: "ch-1", deviceAt: 1 })).rejects.toMatchObject({
    code: "clock.set_refused",
    params: { reason: "synchronised" },
  });
});

it("never sends a free-space press as a passive read, even from the background client", async () => {
  const freed = { freedBytes: 0, deleted: 0, failed: 0, backupRunning: false, freeBytes: 9 };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(freed));
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  await api.background.freeBoxSpace();
  const [, init] = fetchImpl.mock.calls[0]! as [string, RequestInit];
  expect(new Headers(init.headers).has("x-waitron-live")).toBe(false);
  await api.freeBoxSpace();
  expect(active).toHaveBeenCalledWith("/api/box/free-space");
});

it("saves both reader fields through the authenticated reader PATCH", async () => {
  const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
  const api = new DashboardApi("", fetchImpl);
  await api.saveReader("reader-1", { name: "Counter", printsOwnSlipAutomatically: true });
  expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
    "/management-api/payments/readers/reader-1",
    expect.objectContaining({
      method: "PATCH",
      credentials: "include",
      body: JSON.stringify({ name: "Counter", printsOwnSlipAutomatically: true }),
    }),
  );
});

it("a DashboardApi action uses the shared gate but its background read never prompts", async () => {
  let proved = false;
  const prompt = vi.fn(async () => {
    proved = true;
    return true;
  });
  const freshSignIn = createFreshSignInGate({ sessionGeneration: () => 0, prompt });
  const fetchImpl = vi.fn(async () =>
    proved
      ? new Response(JSON.stringify({ key: "secret" }))
      : new Response(JSON.stringify({ error: { code: "management_session.proof_required" } }), {
          status: 400,
        }),
  );
  const api = new DashboardApi("", fetchImpl, undefined, undefined, false, {
    sessionGeneration: () => 0,
    freshSignIn,
  });
  await expect(api.background.getBackupSettingsEvidence()).rejects.toMatchObject({
    code: "management_session.proof_required",
  });
  expect(prompt).not.toHaveBeenCalled();
  expect(await api.getBackupSettingsEvidence()).toEqual({ key: "secret" });
  expect(prompt).toHaveBeenCalledTimes(1);
});

it("automatic interval GET is passive and returns its rows and venue zone", async () => {
  const reply = { intervals: [], timeZone: "Europe/Madrid" };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(reply));
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  expect(await api.listHandoverIntervals()).toEqual(reply);
  const [path, init] = fetchImpl.mock.calls[0]!;
  expect(new URL(path, "http://localhost").pathname).toBe(
    "/management-api/reports/handover-intervals",
  );
  expect(init.method).toBe("GET");
  expect(new Headers(init.headers).get("x-waitron-live")).toBe("1");
  expect(active).not.toHaveBeenCalled();
});

it("reads the warning through a passive existence GET", async () => {
  const fetchImpl = vi
    .fn()
    .mockResolvedValue(jsonResponse({ hasEmergencyHandover: true, hasReturnedInvoices: true }));
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  expect(await api.getHandoverWarning()).toEqual({
    hasEmergencyHandover: true,
    hasReturnedInvoices: true,
  });
  const [path, init] = fetchImpl.mock.calls[0]!;
  expect(new URL(path, "http://localhost").pathname).toBe(
    "/management-api/reports/handover-warning",
  );
  expect(init.method).toBe("GET");
  expect(new Headers(init.headers).get("x-waitron-live")).toBe("1");
  expect(active).not.toHaveBeenCalled();
});

it("reads returned invoice pages without extending an unattended session", async () => {
  const reply = { rows: [], total: 0, page: 0, pageSize: 50, timeZone: "Europe/Madrid" };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(reply));
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  expect(
    await api.listReturnedInvoices({
      search: "A/42 ",
      page: 2,
      sortKey: "receivedAt",
      sortDirection: "ascending",
    }),
  ).toEqual(reply);
  const [path, init] = fetchImpl.mock.calls[0]!;
  expect(new URL(path, "http://localhost").pathname).toBe(
    "/management-api/reports/returned-invoices",
  );
  expect(Object.fromEntries(new URL(path, "http://localhost").searchParams)).toEqual({
    search: "A/42 ",
    page: "2",
    sortKey: "receivedAt",
    sortDirection: "ascending",
  });
  expect(init.method).toBe("GET");
  expect(new Headers(init.headers).get("x-waitron-live")).toBe("1");
  expect(active).not.toHaveBeenCalled();
});

it("reads the bills from before a switch or restore without extending an unattended session", async () => {
  const reply = { rows: [], timeZone: "Europe/Madrid" };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(reply));
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  expect(await api.listCopiedBills()).toEqual(reply);
  const [path, init] = fetchImpl.mock.calls[0]!;
  expect(path).toBe("/management-api/reports/copied-bills");
  expect(init.method).toBe("GET");
  expect(new Headers(init.headers).get("x-waitron-live")).toBe("1");
  expect(active).not.toHaveBeenCalled();
});

it("sends access-role lifecycle writes with their expected snapshots", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse({ id: "new" }))
    .mockResolvedValueOnce(jsonResponse({}))
    .mockResolvedValueOnce(jsonResponse({}))
    .mockResolvedValueOnce(jsonResponse({ removedFrom: 2 }));
  const api = new DashboardApi("", fetch);
  expect(
    await api.createAccessRole({ name: "Books", permissions: ["report.view"], copiedFrom: "a/b" }),
  ).toEqual({ id: "new" });
  await api.renameAccessRole("a/b", "Books", "Accountant");
  await api.setAccessRolePermissions("a/b", ["report.view"], []);
  expect(await api.deleteAccessRole("a/b")).toEqual({ removedFrom: 2 });
  expect(fetch.mock.calls.map(([url, options]) => [url, options.method, options.body])).toEqual([
    [
      "/management-api/access-roles",
      "POST",
      JSON.stringify({ name: "Books", permissions: ["report.view"], copiedFrom: "a/b" }),
    ],
    [
      "/management-api/access-roles/a%2Fb/name",
      "PUT",
      JSON.stringify({ name: "Books", expectedName: "Accountant" }),
    ],
    [
      "/management-api/access-roles/a%2Fb/permissions",
      "PUT",
      JSON.stringify({ permissions: ["report.view"], expectedPermissions: [] }),
    ],
    ["/management-api/access-roles/a%2Fb", "DELETE", undefined],
  ]);
});

it.each([
  { lagMs: -1 },
  { lagMs: NaN },
  { appliedTXID: "oops" },
  { state: ["following"] },
  { clockAt: "bad" },
])("keeps malformed spare facts unknown without losing box health: %j", async (patch) => {
  const spare = {
    peerNodeId: "spare",
    generation: "gen-1-main-20261114T120000Z",
    state: "following",
    appliedTXID: "0000000000000001",
    uploadedTXID: "0000000000000001",
    lagMs: 0,
    lastAppliedAt: "2026-11-14T12:00:00.000Z",
    clockAt: "2026-11-14T12:00:00.000Z",
    ...patch,
  };
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ sales: { lastAt: null }, spare }));
  const active = vi.fn();
  const api = new DashboardApi("", fetchImpl, undefined, active);
  expect(await api.background.getBoxHealth()).toMatchObject({
    sales: { lastAt: null },
    spare: { state: "unknown", lagMs: null },
  });
  expect(active).not.toHaveBeenCalled();
});

it("validates Servers follow progress and reads refreshes passively", async () => {
  const spare = {
    peerNodeId: "spare",
    generation: "gen-1-main-20261114T120000Z",
    state: "following",
    appliedTXID: "0000000000000001",
    uploadedTXID: "0000000000000002",
    lagMs: 3100,
    lastAppliedAt: "2026-11-14T12:00:00.000Z",
    clockAt: null,
  };
  const fetchImpl = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse({ term: 1, nodes: [], spare }))
    .mockResolvedValueOnce(jsonResponse({ term: 1, nodes: [], spare: { ...spare, lagMs: -1 } }));
  const api = new DashboardApi("", fetchImpl);
  expect((await api.background.listServers()).spare).toEqual(spare);
  expect((await api.background.listServers()).spare).toMatchObject({
    state: "unknown",
    lagMs: null,
  });
  expect(new Headers(fetchImpl.mock.calls[0]![1].headers).get("x-waitron-live")).toBe("1");
});
