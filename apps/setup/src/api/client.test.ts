import { currentLocale, setLocale } from "../i18n/t.js";
import { describe, expect, it, vi } from "vitest";
import { SetupApi, fileRefusal } from "./client.js";
import type { ProvisionBody } from "./client.js";
import { REVIEWED_BUCKET, REVIEWED_CREDENTIALS as CREDENTIALS } from "../widgets/test-helpers.js";

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return { ok, status, json: async () => body, text: async () => JSON.stringify(body) } as Response;
}

function emptyResponse(): Response {
  return { ok: true, status: 200, json: async () => undefined, text: async () => "" } as Response;
}

function emptyErrorResponse(status: number): Response {
  return {
    ok: false,
    status,
    json: async (): Promise<unknown> => {
      throw new SyntaxError("Unexpected end of JSON input");
    },
    text: async () => "",
  } as Response;
}

function textResponse(body: string, status: number): Response {
  return {
    ok: false,
    status,
    json: async (): Promise<unknown> => {
      throw new SyntaxError("Unexpected token '4', \"404 Not Found\" is not valid JSON");
    },
    text: async () => body,
  } as Response;
}

const provisionBody: ProvisionBody = {
  mode: "live",
  venue: {
    country: "ES",
    taxId: "B12345678",
    legalName: "Deli SL",
    taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid",
    name: "Deli",
    fiscalTerritory: "ES-common",
    invoiceLocales: ["es-ES"],
    addressLine1: "Calle Mayor 1",
    addressLine2: null,
    postalCode: "28001",
    city: "Madrid",
    province: "Madrid",
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
    seriesCode: "A",
    fullSeriesCode: "FF",
    correctiveSeriesCode: "RA",
    fullCorrectiveSeriesCode: "FR",
    admin: {
      firstNames: "Ada",
      lastNames: "Lovelace",
      displayName: "Ada",
      email: "ada@example.com",
      pin: "1234",
      password: "correct horse",
    },
  },
  aeatCert: { pfxBase64: "AAAA", passphrase: "pw" },
};

describe("SetupApi", () => {
  it.each([
    [200, { ok: true, startedAt: "2026-12-02T12:00:00Z" }, "ready"],
    [503, { ok: false, startedAt: "2026-12-02T12:00:00Z" }, "ready"],
    [200, { ok: true, tradingAvailable: false }, "needs-attention"],
    [404, { ok: true, startedAt: "2026-12-02T12:00:00Z" }, "waiting"],
    [200, { ok: true, ready: true }, "waiting"],
  ] as const)("reads box health at HTTP %i with %j as %s", async (status, body, want) => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json(body, { status }));
    const api = new SetupApi("", fetchImpl);
    const signal = new AbortController().signal;
    expect(await api.getBoxHealth(signal)).toBe(want);
    expect(fetchImpl).toHaveBeenCalledWith(
      "/health",
      expect.objectContaining({ method: "GET", cache: "no-store", signal }),
    );
  });

  it("keeps waiting when the health address answers with a page", async () => {
    const api = new SetupApi("", async () => new Response("<!doctype html><title>Setup</title>"));
    expect(await api.getBoxHealth()).toBe("waiting");
  });

  it("runs the explicit fiscal readiness test with the intended live body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: "accepted", testedAt: "2026-09-09T00:00:00Z" }), {
        status: 200,
      }),
    );
    const api = new SetupApi("", fetchImpl);
    const body = provisionBody;
    await expect(api.runFiscalTest(body)).resolves.toMatchObject({ status: "accepted" });
    expect(fetchImpl).toHaveBeenCalledWith("/setup-api/fiscal-test", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  });

  it.each([
    [
      { nodeId: "n1", term: 2, standing: "serving-secondary", acceptingSales: false },
      "serving-secondary",
    ],
    [{ acceptingSales: false }, null],
    [{ nodeId: "n1", term: null, standing: null, acceptingSales: false }, null],
  ])(
    "nodeStanding GETs this box's /api/node unstored and returns its standing: %j",
    async (body, standing) => {
      const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(body));
      const api = new SetupApi("", fetchImpl);
      const signal = new AbortController().signal;
      expect(await api.nodeStanding(signal)).toBe(standing);
      expect(fetchImpl).toHaveBeenCalledWith("/api/node", {
        method: "GET",
        credentials: "omit",
        cache: "no-store",
        signal,
      });
    },
  );

  it("nodeStanding rejects on a non-2xx answer", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ error: { code: "server.internal", params: {} } }, false, 503),
      );
    const api = new SetupApi("", fetchImpl);
    await expect(api.nodeStanding(new AbortController().signal)).rejects.toMatchObject({
      status: 503,
    });
  });

  it.each([
    [{ adoption: "pending", copy: "waiting" }, "waiting"],
    [{ adoption: "pending", copy: "restoring" }, "restoring"],
    [{ adoption: "pending", copy: "older" }, "older"],
    [{ adoption: "pending", copy: "ready", bytes: 4096, ms: 120 }, "ready"],
    [{ adoption: "ended", reason: "removed" }, "removed"],
    [{ adoption: "pending" }, null],
    [{ adoption: "pending", copy: "finished" }, null],
    [{ copy: "restoring" }, null],
    [null, null],
  ])(
    "joinCopyStage GETs this box's /api/box/status unstored and reads a joining box's copy stage: %j",
    async (body, stage) => {
      const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(body));
      const api = new SetupApi("", fetchImpl);
      const signal = new AbortController().signal;
      expect(await api.joinCopyStage(signal)).toBe(stage);
      expect(fetchImpl).toHaveBeenCalledWith("/api/box/status", {
        method: "GET",
        credentials: "omit",
        cache: "no-store",
        signal,
      });
    },
  );

  it("joinCopyStage rejects on a non-2xx answer", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ error: { code: "management_session.required", params: {} } }, false, 401),
      );
    const api = new SetupApi("", fetchImpl);
    await expect(api.joinCopyStage(new AbortController().signal)).rejects.toMatchObject({
      status: 401,
    });
  });

  it.each([
    [65_000, 65_000],
    [0, 0],
    [-4_000, null],
    [Number.MAX_VALUE, null],
    [1.5, null],
    ["65000", null],
    [null, null],
    [undefined, null],
  ])("mainServer reads a silentForMs of %j as %j", async (silentForMs, expected) => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ mainUrl: "https://main.example", silentForMs }));
    const api = new SetupApi("", fetchImpl);
    expect(await api.mainServer()).toEqual({
      mainUrl: "https://main.example",
      silentForMs: expected,
    });
  });

  it("getStatus GETs /setup-api/status with credentials and returns the parsed status", async () => {
    const status = { provisioned: false, environment: "preproduction", needs: ["venue"] };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(status));
    const api = new SetupApi("", fetchImpl);
    expect(await api.getStatus()).toEqual(status);
    expect(fetchImpl).toHaveBeenCalledWith("/setup-api/status", {
      method: "GET",
      credentials: "include",
    });
  });

  it("provision POSTs the body as JSON and returns the result", async () => {
    const result = { provisioned: true, restarting: true };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(result));
    const api = new SetupApi("", fetchImpl);
    expect(await api.provision(provisionBody)).toEqual(result);
    expect(fetchImpl).toHaveBeenCalledWith("/setup-api/provision", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(provisionBody),
    });
  });

  it("sends the visible setup language for a Preparation pack without setting the admin language", async () => {
    const result = { provisioned: true, restarting: true, recoveryPackPdf: btoa("%PDF") };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(result));
    const api = new SetupApi("", fetchImpl);
    const body = { ...provisionBody, mode: "prepare" as const };
    expect(await api.provision(body, undefined, "en-GB")).toEqual(result);
    expect(fetchImpl).toHaveBeenCalledWith("/setup-api/provision", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", "x-waitron-recovery-pack-locale": "en-GB" },
      body: JSON.stringify(body),
    });
  });

  it("provision asks for the admin's language in Accept-Language when it is given one", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ provisioned: true }));
    const api = new SetupApi("", fetchImpl);
    await api.provision(provisionBody, "es-ES");
    expect(fetchImpl).toHaveBeenCalledWith("/setup-api/provision", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", "accept-language": "es-ES" },
      body: JSON.stringify(provisionBody),
    });
  });

  it("surfaces BOTH the code and params.field on a 400 setup.request_invalid", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "setup.request_invalid", params: { field: "taxId" } } },
          false,
          400,
        ),
      );
    const api = new SetupApi("", fetchImpl);
    await expect(api.provision(provisionBody)).rejects.toMatchObject({
      code: "setup.request_invalid",
      params: { field: "taxId" },
    });
  });

  it("falls back to server.internal when the error envelope names no code", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({}, false, 500));
    const api = new SetupApi("", fetchImpl);
    await expect(api.provision(provisionBody)).rejects.toMatchObject({ code: "server.internal" });
  });

  it("keeps the status when a failed response carries no JSON body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(textResponse("404 Not Found", 404));
    const api = new SetupApi("", fetchImpl);
    await expect(api.getStatus()).rejects.toMatchObject({
      status: 404,
      code: "server.internal",
      unreadableReply: true,
    });
  });

  it.each([
    ["a literal null body", null],
    ["an array body", []],
    ["a number body", 42],
    ["a string body", "nope"],
    ["an envelope whose error is not an object", { error: "boom" }],
  ])("keeps the status and falls back to server.internal for %s", async (_label, body) => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(body, false, 404));
    const api = new SetupApi("", fetchImpl);
    await expect(api.getStatus()).rejects.toMatchObject({ code: "server.internal", status: 404 });
  });

  it("ignores a non-string code in the envelope", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ error: { code: 42, params: { field: "taxId" } } }, false, 400),
      );
    const api = new SetupApi("", fetchImpl);
    const rejection = await api.getStatus().catch((error: unknown) => error);
    expect(rejection).toMatchObject({ code: "server.internal", status: 400 });
  });

  it("keeps the status when a failed response has an empty body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyErrorResponse(503));
    const api = new SetupApi("", fetchImpl);
    await expect(api.getStatus()).rejects.toMatchObject({ code: "server.internal", status: 503 });
  });

  it("reads code, params and status from a valid error envelope", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "setup.request_invalid", params: { field: "taxId" } } },
          false,
          400,
        ),
      );
    const api = new SetupApi("", fetchImpl);
    await expect(api.getStatus()).rejects.toEqual({
      code: "setup.request_invalid",
      params: { field: "taxId" },
      status: 400,
    });
  });

  it("carries the status alongside the code when the envelope is JSON", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "setup.not_ready" } }, false, 409));
    const api = new SetupApi("", fetchImpl);
    await expect(api.provision(provisionBody)).rejects.toMatchObject({
      code: "setup.not_ready",
      status: 409,
    });
  });

  it("resolves undefined on an empty 2xx body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new SetupApi("", fetchImpl);
    // provision's declared return is ProvisionResult; the empty-body branch resolves undefined at
    // runtime regardless of T — the shared `#request` behaviour this asserts.
    await expect(api.provision(provisionBody)).resolves.toBeUndefined();
  });

  it("sends the join's handle on every join request that has one, and the same empty body to finish", async () => {
    const started = { code: "482913", timeLeftMs: 1, handle: "h1" };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(started))
      .mockResolvedValueOnce(jsonResponse({ state: "approved" }))
      .mockResolvedValueOnce(emptyResponse())
      .mockResolvedValueOnce(jsonResponse({ adopted: true, restarting: true }))
      .mockResolvedValueOnce(jsonResponse({ state: "none" }));
    const api = new SetupApi("", fetchImpl);
    const handle = { "x-waitron-join-handle": "h0" };
    expect(await api.startJoin("https://waitron.local", "h0")).toEqual(started);
    expect(await api.joinState("h1")).toEqual({ state: "approved" });
    await api.cancelJoin("h1");
    await api.finishJoin("h1");
    await api.joinState(undefined);
    expect(fetchImpl.mock.calls).toEqual([
      [
        "/setup-api/join/start",
        {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json", ...handle },
          body: JSON.stringify({ primaryUrl: "https://waitron.local" }),
        },
      ],
      [
        "/setup-api/join",
        { method: "GET", credentials: "include", headers: { "x-waitron-join-handle": "h1" } },
      ],
      [
        "/setup-api/join/cancel",
        {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json", "x-waitron-join-handle": "h1" },
          body: "{}",
        },
      ],
      [
        "/setup-api/adopt",
        {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json", "x-waitron-join-handle": "h1" },
          body: "{}",
        },
      ],
      ["/setup-api/join", { method: "GET", credentials: "include" }],
    ]);
  });

  it("posts the new box's Join to the main box's code with the join's handle", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    const api = new SetupApi("", fetchImpl);
    await api.confirmJoin("h1");
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith("/setup-api/join/confirm", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", "x-waitron-join-handle": "h1" },
      body: "{}",
    });
  });

  it("resetIncompleteAdopt POSTs with no body and returns the result", async () => {
    const result = { resetStaged: true, restarting: true };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(result, true, 202));
    const api = new SetupApi("", fetchImpl);
    expect(await api.resetIncompleteAdopt()).toEqual(result);
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith("/setup-api/reset-incomplete-adopt", {
      method: "POST",
      credentials: "include",
    });
  });

  it("rejects a refused reset with the envelope's code, params and status", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "password.throttled", params: { retryAfterSeconds: 30 } } },
          false,
          429,
        ),
      );
    const api = new SetupApi("", fetchImpl);
    await expect(api.resetIncompleteAdopt()).rejects.toEqual({
      code: "password.throttled",
      params: { retryAfterSeconds: 30 },
      status: 429,
    });
  });

  it("restoreFromBucket POSTs the bucket source as JSON and leaves out a venue not yet confirmed", async () => {
    const staged = { restoreStaged: true, restarting: true };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(staged, true, 202))
      .mockResolvedValueOnce(jsonResponse(staged, true, 202));
    const api = new SetupApi("", fetchImpl);
    expect(
      await api.restoreFromBucket({
        ...REVIEWED_BUCKET,
        oldBoxGone: false,
        venueConfirmed: null,
        ...CREDENTIALS,
      }),
    ).toEqual(staged);
    await api.restoreFromBucket({
      ...REVIEWED_BUCKET,
      oldBoxGone: true,
      venueConfirmed: "89890001K",
      ...CREDENTIALS,
    });
    const post = (body: unknown) => [
      "/setup-api/restore-bucket",
      {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    ];
    expect(fetchImpl.mock.calls).toEqual([
      post({ ...REVIEWED_BUCKET, oldBoxGone: false, ...CREDENTIALS }),
      post({
        ...REVIEWED_BUCKET,
        oldBoxGone: true,
        ...CREDENTIALS,
        venueConfirmed: "89890001K",
      }),
    ]);
  });

  it("rejects a refused bucket restore with the envelope's code, params and status", async () => {
    const venue = { legalName: "Waitron SL", taxId: "89890001K", venueName: "Local" };
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "restore.stream_venue_unconfirmed", params: venue } },
          false,
          409,
        ),
      );
    const api = new SetupApi("", fetchImpl);
    await expect(
      api.restoreFromBucket({
        ...REVIEWED_BUCKET,
        oldBoxGone: false,
        venueConfirmed: null,
        ...CREDENTIALS,
      }),
    ).rejects.toEqual({ code: "restore.stream_venue_unconfirmed", params: venue, status: 409 });
  });

  it("uses the local setup API for each Cloud recovery action and sends the selected point with its recovery details for restore", async () => {
    const view = {
      requestId: "be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
      code: "12345678",
      openCloudUrl:
        "https://cloud.example.test/recover#request=be9c200d-d6ae-4dad-8895-e5eb50fa8ea3",
      expiresAt: "2026-09-24T12:00:00.000Z",
      state: "awaiting_owner",
    };
    const staged = { restoreStaged: true, restarting: true };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(view))
      .mockResolvedValueOnce(jsonResponse(view))
      .mockResolvedValueOnce(jsonResponse(view))
      .mockResolvedValueOnce(jsonResponse(staged, true, 202));
    const api = new SetupApi("", fetchImpl);
    expect(await api.startCloudRecovery()).toEqual(view);
    expect(await api.cloudRecoveryStatus()).toEqual(view);
    expect(await api.startCloudRecoveryAgain()).toEqual(view);
    expect(
      await api.restoreFromCloud(
        "e8722eb0-3f02-4f35-920b-9b5f6bfb05e8",
        CREDENTIALS.nodeRecoverySecret,
        false,
        CREDENTIALS,
      ),
    ).toEqual(staged);
    expect(fetchImpl.mock.calls).toEqual([
      [
        "/setup-api/cloud-recovery/start",
        {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: "{}",
        },
      ],
      ["/setup-api/cloud-recovery/status", { method: "GET", credentials: "include" }],
      [
        "/setup-api/cloud-recovery/start-again",
        {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: "{}",
        },
      ],
      [
        "/setup-api/cloud-recovery/restore",
        {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            pointId: "e8722eb0-3f02-4f35-920b-9b5f6bfb05e8",
            masterKey: CREDENTIALS.nodeRecoverySecret,
            recoveryOperation: CREDENTIALS.recoveryOperation,
          }),
        },
      ],
    ]);
  });

  it("sends the old-server answer with a Cloud restore only when the owner gave it", async () => {
    const staged = { restoreStaged: true, restarting: true };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(staged, true, 202));
    const api = new SetupApi("", fetchImpl);
    const pointId = "e8722eb0-3f02-4f35-920b-9b5f6bfb05e8";
    expect(
      await api.restoreFromCloud(pointId, CREDENTIALS.nodeRecoverySecret, true, CREDENTIALS),
    ).toEqual(staged);
    await api.restoreFromCloud(pointId, CREDENTIALS.nodeRecoverySecret, false, CREDENTIALS);
    expect(fetchImpl.mock.calls.map(([, init]) => (init as RequestInit).body)).toEqual([
      JSON.stringify({
        pointId,
        masterKey: CREDENTIALS.nodeRecoverySecret,
        oldBoxGone: true,
        recoveryOperation: CREDENTIALS.recoveryOperation,
      }),
      JSON.stringify({
        pointId,
        masterKey: CREDENTIALS.nodeRecoverySecret,
        recoveryOperation: CREDENTIALS.recoveryOperation,
      }),
    ]);
  });

  it("rejects a refused restore with the envelope's code and the HTTP status", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "restore.copy_changed" } }, false, 409));
    const api = new SetupApi("", fetchImpl);
    await expect(
      api.restore(
        { drive: "sda1", path: "backups/waitron-backup-2026-11-28T10-00-00Z.enc" },
        "recovery-key",
        "reviewed-copy",
        false,
        CREDENTIALS,
      ),
    ).rejects.toEqual({ code: "restore.copy_changed", params: undefined, status: 409 });
  });

  it("rejects a refused configuration export with the envelope's code and the HTTP status", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ error: { code: "setup.configuration_import_failed" } }, false, 422),
      );
    const api = new SetupApi("", fetchImpl);
    await expect(
      api.stageConfiguration(new Blob([Uint8Array.from([4])]), "a strong passphrase"),
    ).rejects.toEqual({
      code: "setup.configuration_import_failed",
      params: undefined,
      status: 422,
    });
  });

  it("stages a preparation export as binary with its passphrase", async () => {
    const preview = {
      venue: {},
      modules: ["core"],
      stationsWithoutOutput: [],
      reconnectModules: ["core"],
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(preview));
    const api = new SetupApi("", fetchImpl);
    const artifact = new Blob([Uint8Array.from([4, 5])]);
    expect(await api.stageConfiguration(artifact, "a strong passphrase")).toEqual(preview);
    expect(fetchImpl).toHaveBeenCalledWith("/setup-api/configuration", {
      method: "POST",
      credentials: "include",
      headers: {
        "content-type": "application/octet-stream",
        "x-waitron-export-passphrase": "a strong passphrase",
      },
      body: artifact,
    });
  });

  it("tells the box the selected setup language when a Cloud sign-in starts", async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => jsonResponse({}));
    const previous = currentLocale();
    try {
      setLocale("gl-ES");
      await new SetupApi("", fetchImpl).startCloudSignIn("tab", {}, false);
      const [, init] = fetchImpl.mock.calls[0]!;
      expect(init.headers["accept-language"]).toBe("gl-ES");
      expect(JSON.parse(init.body)).toEqual({ tab: "tab", prepare: true, admin: {} });
    } finally {
      setLocale(previous);
    }
  });
});

it("reads certificate availability from the real discovery path", async () => {
  const paths: string[] = [];
  const api = new SetupApi("", async (input) => {
    paths.push(String(input));
    return new Response(JSON.stringify({ caDownloadAvailable: true }));
  });
  expect(await api.getDiscovery()).toEqual({ caDownloadAvailable: true });
  expect(paths).toEqual(["/setup-api/discovery"]);
});

const CHOICE = {
  drive: "sda1",
  path: "backups/waitron-backup-2026-11-28T10-00-00Z.enc",
} as const;

function sentJson(fetchImpl: ReturnType<typeof vi.fn>, call = 0): unknown {
  const init = fetchImpl.mock.calls[call]![1] as RequestInit;
  expect(init.method).toBe("POST");
  expect(init.credentials).toBe("include");
  expect(init.headers).toEqual({ "content-type": "application/json" });
  expect(typeof init.body).toBe("string");
  return JSON.parse(init.body as string);
}

/**
 * Setup runs in the browser and `apps/server` depends on it, so the server's parser
 * (`receiveDriveArchive` in apps/server/src/drive-backup-files.ts) cannot be imported here. This
 * follows its documented rules: a JSON object holding `file`, exactly `{drive, path}`; every other
 * key a field the route names; each field a string, or an object read as its JSON text.
 */
function driveFields(body: unknown, routeFields: readonly string[]): Map<string, string> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new Error("body");
  const record = body as Record<string, unknown>;
  expect(Object.keys(record.file as object).sort()).toEqual(["drive", "path"]);
  const fields = new Map<string, string>();
  for (const [name, value] of Object.entries(record)) {
    if (name === "file") continue;
    if (!routeFields.includes(name)) throw new Error(`unnamed field ${name}`);
    if (typeof value === "string") fields.set(name, value);
    else if (typeof value === "object" && value !== null) fields.set(name, JSON.stringify(value));
    else throw new Error(`field ${name} is neither a string nor an object`);
  }
  return fields;
}

const RESTORE_FIELDS = [
  "masterKey",
  "selectedSourceId",
  "oldBoxGone",
  "recoveryOperation",
  "nodeRecoverySecret",
  "recoveryContext",
];

describe("SetupApi names a backup file on a drive the box reads", () => {
  const list = {
    drives: [{ drive: "sda1", fileSystem: "vfat" as const, readable: true }],
    files: [{ ...CHOICE, size: 2_500_000_000, takenAt: "2026-11-28T10:00:00.000Z" }],
  };

  it("lists the box's drives for setup's restore with an empty JSON body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(list));
    const api = new SetupApi("", fetchImpl);
    expect(await api.listRestoreDrives()).toEqual(list);
    expect(fetchImpl.mock.calls[0]![0]).toBe("/setup-api/recovery/drives");
    expect(sentJson(fetchImpl)).toEqual({});
  });

  it("asks the box to check a staged copy's old box", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ status: "clear" }));
    const api = new SetupApi("", fetchImpl);
    expect(await api.checkRecoverySource({ kind: "staged", stagedId: "staged-copy" })).toEqual({
      status: "clear",
    });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(fetchImpl.mock.calls[0]![0]).toBe("/setup-api/recovery/source-check");
    expect(sentJson(fetchImpl)).toEqual({ source: { kind: "staged", stagedId: "staged-copy" } });
  });

  it("lists the spare's drives for the emergency switch with the sign-in", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(list));
    const api = new SetupApi("", fetchImpl);
    const signIn = { email: "ada@example.com", password: "correct horse" };
    expect(await api.listEmergencyDrives(signIn)).toEqual(list);
    await api.listEmergencyDrives(undefined);
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      "/api/node/handover/emergency/drives",
      "/api/node/handover/emergency/drives",
    ]);
    expect(sentJson(fetchImpl, 0)).toEqual({ signIn });
    expect(sentJson(fetchImpl, 1)).toEqual({});
  });

  it("rejects a refused list with the envelope's code and the HTTP status", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "box_host.busy" } }, false, 409));
    const api = new SetupApi("", fetchImpl);
    await expect(api.listRestoreDrives()).rejects.toEqual({
      code: "box_host.busy",
      params: undefined,
      status: 409,
    });
  });

  it("restores from a drive file as JSON the server's drive parser reads, old server gone as 1", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ restoreStaged: true, restarting: true }, true, 202));
    const api = new SetupApi("", fetchImpl);
    const recoveryContext = { selectedSourceId: "s", oldBoxGone: true, soleRecovery: true };
    expect(
      await api.restore(CHOICE, "k", "reviewed-copy", true, { ...CREDENTIALS, recoveryContext }),
    ).toEqual({
      restoreStaged: true,
      restarting: true,
    });
    await api.restore(CHOICE, "k", "reviewed-copy", false, CREDENTIALS);
    expect(fetchImpl.mock.calls[0]![0]).toBe("/setup-api/restore");
    const first = sentJson(fetchImpl, 0);
    expect(first).toEqual({
      file: CHOICE,
      masterKey: "k",
      selectedSourceId: "reviewed-copy",
      oldBoxGone: "1",
      recoveryOperation: CREDENTIALS.recoveryOperation,
      nodeRecoverySecret: CREDENTIALS.nodeRecoverySecret,
      recoveryContext,
    });
    const fields = driveFields(first, RESTORE_FIELDS);
    expect(fields.get("selectedSourceId")).toBe("reviewed-copy");
    expect(fields.get("oldBoxGone")).toBe("1");
    expect(JSON.parse(fields.get("recoveryOperation")!)).toEqual(CREDENTIALS.recoveryOperation);
    expect(JSON.parse(fields.get("recoveryContext")!)).toEqual(recoveryContext);
    expect(driveFields(sentJson(fetchImpl, 1), RESTORE_FIELDS).get("oldBoxGone")).toBe("0");
  });

  it("stages a drive file for recovery with its request as an object field", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ stagedId: "staged-1" }));
    const api = new SetupApi("", fetchImpl);
    expect(await api.stageRecovery(CHOICE, "k", "event-1")).toEqual({
      stagedId: "staged-1",
    });
    expect(fetchImpl.mock.calls[0]![0]).toBe("/setup-api/recovery/stage");
    const body = sentJson(fetchImpl);
    const request = {
      eventId: "event-1",
      source: { kind: "archive", masterKey: "k" },
    };
    expect(body).toEqual({ file: CHOICE, request });
    expect(JSON.parse(driveFields(body, ["request"]).get("request")!)).toEqual(request);
  });

  it("reviews a drive file with its key in the body, never in a header or the URL", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ sourceId: "s" }));
    const api = new SetupApi("", fetchImpl);
    expect(await api.previewRestore(CHOICE, "k")).toEqual({ sourceId: "s" });
    expect(fetchImpl.mock.calls[0]![0]).toBe("/setup-api/restore/preview");
    const body = sentJson(fetchImpl);
    expect(body).toEqual({ file: CHOICE, masterKey: "k" });
    expect([...driveFields(body, ["masterKey"])]).toEqual([["masterKey", "k"]]);
  });

  it("selects a drive file for the emergency switch with the sign-in and any master key", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ restarting: true }));
    const api = new SetupApi("", fetchImpl);
    const signIn = { email: "ada@example.com", password: "correct horse" };
    await api.selectEmergencyBackup(CHOICE, signIn, "k");
    await api.selectEmergencyBackup(CHOICE, undefined);
    expect(fetchImpl.mock.calls[0]![0]).toBe("/api/node/handover/emergency/backup");
    expect(sentJson(fetchImpl, 0)).toEqual({ signIn, masterKey: "k", file: CHOICE });
    expect(sentJson(fetchImpl, 1)).toEqual({ file: CHOICE });
  });

  it("rejects a refused switch backup with the envelope's code and field", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "handover.request_invalid", params: { field: "file" } } },
          false,
          400,
        ),
      );
    const api = new SetupApi("", fetchImpl);
    await expect(api.selectEmergencyBackup(CHOICE, undefined)).rejects.toEqual({
      code: "handover.request_invalid",
      params: { field: "file" },
      status: 400,
    });
  });

  it.each(["timeout", "disconnect"])(
    "explains a connection lost (%s) while the box reads the drive file, on every restore route",
    async (failure) => {
      const api = new SetupApi("", async () => {
        if (failure === "disconnect") throw new TypeError("Failed to fetch");
        return new Response("Request Timeout", { status: 408 });
      });
      for (const run of [
        () => api.previewRestore(CHOICE, "k"),
        () => api.stageRecovery(CHOICE, "k", "event"),
        () => api.restore(CHOICE, "k", "reviewed-copy", false, CREDENTIALS),
        () => api.selectEmergencyBackup(CHOICE, undefined),
      ]) {
        await expect(run()).rejects.toMatchObject({ code: "restore.connection_interrupted" });
      }
    },
  );
});

describe("SetupApi calls the fetch it was given as a free function", () => {
  // The browser's own fetch throws "Illegal invocation" when called as a method of another object;
  // this stub refuses the same way, where a vi.fn accepts any receiver.
  function receiverStrictFetch(this: unknown): Promise<Response> {
    if (this !== undefined && this !== globalThis) {
      return Promise.reject(new TypeError("Illegal invocation"));
    }
    return Promise.resolve(new Response(JSON.stringify({ ok: true })));
  }

  const artifact = (): Blob => new Blob([Uint8Array.from([1])]);
  const calls: [string, (api: SetupApi) => Promise<unknown>][] = [
    ["getStatus", (api) => api.getStatus()],
    ["restore", (api) => api.restore(CHOICE, "recovery-key", "reviewed-copy", false, CREDENTIALS)],
    [
      "restoreFromBucket",
      (api) =>
        api.restoreFromBucket({
          ...REVIEWED_BUCKET,
          oldBoxGone: false,
          venueConfirmed: null,
          ...CREDENTIALS,
        }),
    ],
    ["stageConfiguration", (api) => api.stageConfiguration(artifact(), "a strong passphrase")],
  ];

  it.each(calls)("%s calls it as a plain function", async (_name, call) => {
    await expect(call(new SetupApi("", receiverStrictFetch))).resolves.toEqual({ ok: true });
  });

  it.each(calls)("%s reads a response through the browser's real fetch", async (_name, call) => {
    // SetupApi reads a body only from the Response fetch returned, so a read means the server
    // answered.
    const readers = [vi.spyOn(Response.prototype, "text"), vi.spyOn(Response.prototype, "json")];
    try {
      await call(new SetupApi("", fetch)).catch(() => undefined);
      expect(readers.flatMap((reader) => reader.mock.calls)).not.toHaveLength(0);
    } finally {
      for (const reader of readers) reader.mockRestore();
    }
  });
});

describe("setup email test", () => {
  const email = {
    server: "smtp.example.com",
    port: 587,
    encryption: "starttls" as const,
    user: "venue",
    password: "test secret",
    from: "invoices@example.com",
  };
  it.each([
    { accepted: true },
    { accepted: false, code: "email.test_host_not_found" },
    { accepted: false, code: "email.test_connection_refused" },
    { accepted: false, code: "email.test_starttls_refused" },
    { accepted: false, code: "email.test_tls_refused" },
    { accepted: false, code: "email.test_certificate_untrusted" },
    { accepted: false, code: "email.test_login_refused" },
    { accepted: false, code: "email.test_login_required" },
    { accepted: false, code: "email.test_timeout" },
    { accepted: false, code: "email.test_refused" },
  ])("returns %j without replacing the server outcome", async (result) => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(result));
    const api = new SetupApi("https://box.test", fetchImpl);
    await expect(api.runEmailTest(email, "admin@example.com")).resolves.toEqual(result);
    expect(fetchImpl).toHaveBeenCalledWith("https://box.test/setup-api/email-test", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", "accept-language": currentLocale() },
      body: JSON.stringify({
        mode: "live",
        email,
        venue: { admin: { email: "admin@example.com" } },
      }),
    });
  });
  it("sends Prepare mode and the current administrator to the setup email test", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ accepted: true }));
    const api = new SetupApi("https://box.test", fetchImpl);
    await expect(api.runEmailTest(email, "prepare-admin@example.com", "prepare")).resolves.toEqual({
      accepted: true,
    });
    expect(fetchImpl).toHaveBeenCalledWith("https://box.test/setup-api/email-test", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", "accept-language": currentLocale() },
      body: JSON.stringify({
        mode: "prepare",
        email,
        venue: { admin: { email: "prepare-admin@example.com" } },
      }),
    });
  });
  it("sends the selected setup language on both email tests", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ accepted: true }));
    const api = new SetupApi("", fetchImpl);
    const previous = currentLocale();
    try {
      setLocale("es");
      await api.runEmailTest(email, "admin@example.com");
      await api.runFirstSetupEmailTest(
        { attemptId: "a", revision: 1, ownerGeneration: 1, capability: "c" },
        email,
      );
      expect(fetchImpl.mock.calls.map(([, init]) => init.headers["accept-language"])).toEqual([
        "es",
        "es",
      ]);
    } finally {
      setLocale(previous);
    }
  });
  it("preserves a named invalid field for the email screen", async () => {
    const api = new SetupApi(
      "",
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { error: { code: "email.settings_invalid", params: { field: "from" } } },
            false,
            400,
          ),
        ),
    );
    await expect(api.runEmailTest(email, "admin@example.com")).rejects.toMatchObject({
      code: "email.settings_invalid",
      params: { field: "from" },
    });
  });
});

describe("fileRefusal", () => {
  it("tells an unreadable drive file from a refused file, and from anything else", () => {
    expect(fileRefusal({ code: "restore.drive_file_unreadable", params: {} })).toBe("unreadable");
    expect(fileRefusal({ code: "restore.drive_file_unreadable", params: { field: "file" } })).toBe(
      "unreadable",
    );
    expect(fileRefusal({ code: "setup.request_invalid", params: { field: "file" } })).toBe("file");
    expect(fileRefusal({ code: "setup.request_invalid", params: { field: "masterKey" } })).toBe(
      undefined,
    );
    expect(fileRefusal({ code: "restore.connection_interrupted" })).toBeUndefined();
    expect(fileRefusal(undefined)).toBeUndefined();
    expect(fileRefusal(null)).toBeUndefined();
  });
});

it("lists Cloud copies and sends the selected copy with its venue", async () => {
  const point = {
    id: "copy-1",
    venueId: "venue-2",
    capturedAt: "2026-12-01T10:00:00Z",
    modules: {},
  };
  const fetchImpl = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse({ points: [point] }))
    .mockResolvedValueOnce(jsonResponse({ point }));
  const api = new SetupApi("", fetchImpl);
  expect((await api.cloudRecoveryPoints()).points).toEqual([point]);
  expect((await api.selectCloudRecoveryPoint(point.id, point.venueId)).point).toEqual(point);
  expect(fetchImpl.mock.calls[0]).toEqual([
    "/setup-api/cloud-recovery/points",
    { method: "GET", credentials: "include" },
  ]);
  expect(fetchImpl.mock.calls[1]![0]).toBe("/setup-api/cloud-recovery/select");
  expect(sentJson(fetchImpl, 1)).toEqual({ pointId: "copy-1", venueId: "venue-2" });
});

it("reports an unavailable box instead of treating its reply as handover status", async () => {
  const api = new SetupApi("", async () =>
    Response.json({ error: { code: "server.internal" } }, { status: 503 }),
  );
  for (const read of [() => api.mainServer(), () => api.handoverStatus("switch")])
    await expect(read()).rejects.toMatchObject({ code: "server.internal", status: 503 });
});
