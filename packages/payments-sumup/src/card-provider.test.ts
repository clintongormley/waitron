import { captureAlerts, heldAlerts } from "@waitron/payments/test/capture-alerts.js";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loadKeyRing, putCredential } from "@waitron/credentials";
import { PAYMENTS_MIGRATIONS, type IncidentSink } from "@waitron/payments";
import { sumupClientForVenue } from "./index.js";
import { decimal, isAppError } from "@waitron/shared";
import { seedTaxpayer } from "@waitron/db/testing/seed.js";
import { SUMUP_CARD_PROVIDER, deferredClient, optionsFromSealed } from "./card-provider.js";

const KEY_ENV = {
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
};

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, PAYMENTS_MIGRATIONS],
  timeoutMs: 60_000,
});
const ring = loadKeyRing(KEY_ENV);

interface Seen {
  method: string;
  path: string;
  body: string;
}

/** A `fetch` that routes on `"<METHOD> <pathname>"` (query ignored) and records every call. An
 * unrouted request throws, so a test that hits an endpoint it did not set up fails loudly. */
function routedFetch(routes: Record<string, () => Response>, seen: Seen[] = []): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    seen.push({
      method,
      path: url.pathname,
      body: typeof init?.body === "string" ? init.body : "",
    });
    const route = routes[`${method} ${url.pathname}`];
    if (route === undefined) throw new Error(`unrouted ${method} ${url.pathname}`);
    return route();
  }) as unknown as typeof fetch;
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const memberships = (items: { resource_id: string; resource: { name: string } }[]) => () =>
  json(200, { items });

/** Seeds the taxpayer row and a sealed `payments.sumup` credential. */
async function seedSumUp(value: { apiKey: string; merchantCode: string }): Promise<void> {
  await seedTaxpayer(suite.db);
  await withTransaction(suite.db, (tx) =>
    putCredential(tx, ring, { personId: null, purpose: "payments.sumup", value }),
  );
}

describe("SUMUP_CARD_PROVIDER seat metadata", () => {
  it("declares the provider id, purpose, form fields and reader-add mode", () => {
    expect(SUMUP_CARD_PROVIDER.providerId).toBe("sumup");
    expect(SUMUP_CARD_PROVIDER.credentialPurpose).toBe("payments.sumup");
    expect(SUMUP_CARD_PROVIDER.readerAdd).toEqual({
      kind: "pairing-poll",
      codeLabelKey: "payments.sumup.pairing_code",
    });
    // The form asks for the API key; merchantCode is derived by connect, so
    // it is never a form field.
    const names = SUMUP_CARD_PROVIDER.credentialFields.map((f) => f.name);
    expect(names).toContain("apiKey");
    expect(names).not.toContain("merchantCode");
    const apiKey = SUMUP_CARD_PROVIDER.credentialFields.find((f) => f.name === "apiKey");
    expect(apiKey?.secret).toBe(true);
    expect(names).toEqual(["apiKey"]);
  });
});

describe("SUMUP_CARD_PROVIDER.connect", () => {
  it("returns the merchant name and the complete sealed payload for a single-merchant key", async () => {
    const fetch = routedFetch({
      "GET /v0.1/memberships": memberships([
        { resource_id: "MY2NPHDW", resource: { name: "Test restaurant" } },
      ]),
    });
    const result = await SUMUP_CARD_PROVIDER.connect({ fetch }, { apiKey: "sup_sk_x" });
    expect(result).toEqual({
      merchantName: "Test restaurant",
      sealedPayload: {
        apiKey: "sup_sk_x",
        merchantCode: "MY2NPHDW",
      },
    });
  });

  it("ignores affiliate values supplied by the operator", async () => {
    const fetch = routedFetch({
      "GET /v0.1/memberships": memberships([
        { resource_id: "MY2NPHDW", resource: { name: "Test restaurant" } },
      ]),
    });
    const result = await SUMUP_CARD_PROVIDER.connect(
      { fetch },
      { apiKey: "sup_sk_x", affiliateAppId: "com.waitron.pos", affiliateKey: "aff-key" },
    );
    expect(result.sealedPayload).toEqual({
      apiKey: "sup_sk_x",
      merchantCode: "MY2NPHDW",
    });
  });

  it("throws provider_credential_rejected when the key is rejected (401)", async () => {
    const fetch = routedFetch({
      "GET /v0.1/memberships": () => json(401, { message: "unauthorized" }),
    });
    await expect(SUMUP_CARD_PROVIDER.connect({ fetch }, { apiKey: "bad" })).rejects.toMatchObject({
      code: "payment.provider_credential_rejected",
    });
  });

  it("throws provider_credential_rejected when the key acts as no merchant", async () => {
    const fetch = routedFetch({ "GET /v0.1/memberships": memberships([]) });
    await expect(
      SUMUP_CARD_PROVIDER.connect({ fetch }, { apiKey: "sup_sk_x" }),
    ).rejects.toMatchObject({ code: "payment.provider_credential_rejected" });
  });

  it("throws provider_credential_rejected when no apiKey was entered", async () => {
    await expect(SUMUP_CARD_PROVIDER.connect({}, {})).rejects.toMatchObject({
      code: "payment.provider_credential_rejected",
    });
  });

  it("throws provider_merchant_ambiguous with the pickable list when several merchants and none chosen", async () => {
    const fetch = routedFetch({
      "GET /v0.1/memberships": memberships([
        { resource_id: "M1", resource: { name: "One" } },
        { resource_id: "M2", resource: { name: "Two" } },
      ]),
    });
    const err = await SUMUP_CARD_PROVIDER.connect({ fetch }, { apiKey: "sup_sk_x" }).then(
      () => {
        throw new Error("expected connect to throw");
      },
      (e: unknown) => e,
    );
    expect(err).toMatchObject({
      code: "payment.provider_merchant_ambiguous",
      params: {
        merchants: [
          { code: "M1", merchantName: "One" },
          { code: "M2", merchantName: "Two" },
        ],
      },
    });
  });

  it("seals the chosen merchant when merchantCode names one of several", async () => {
    const fetch = routedFetch({
      "GET /v0.1/memberships": memberships([
        { resource_id: "M1", resource: { name: "One" } },
        { resource_id: "M2", resource: { name: "Two" } },
      ]),
    });
    const result = await SUMUP_CARD_PROVIDER.connect(
      { fetch },
      { apiKey: "sup_sk_x", merchantCode: "M2" },
    );
    expect(result.merchantName).toBe("Two");
    expect(result.sealedPayload.merchantCode).toBe("M2");
  });

  it("re-offers the picker when the chosen merchantCode is not one the key can act as", async () => {
    const fetch = routedFetch({
      "GET /v0.1/memberships": memberships([
        { resource_id: "M1", resource: { name: "One" } },
        { resource_id: "M2", resource: { name: "Two" } },
      ]),
    });
    await expect(
      SUMUP_CARD_PROVIDER.connect({ fetch }, { apiKey: "sup_sk_x", merchantCode: "M9" }),
    ).rejects.toMatchObject({ code: "payment.provider_merchant_ambiguous" });
  });
});

describe("SUMUP_CARD_PROVIDER.build", () => {
  it("builds a SumUpCloudProvider from the sealed credential", async () => {
    await seedSumUp({
      apiKey: "sup_sk_x",
      merchantCode: "MABC123",
    });
    const incidents: IncidentSink = () => Promise.resolve(true);
    const provider = SUMUP_CARD_PROVIDER.build({
      db: suite.db,
      ring,
      environment: "preproduction",
      incidents,
      captureAlerts,
    });
    expect(provider.provider).toBe("sumup");
  });
});

describe("SUMUP_CARD_PROVIDER.readers", () => {
  async function readerDeps(fetchImpl: typeof globalThis.fetch) {
    await seedSumUp({
      apiKey: "sup_sk_x",
      merchantCode: "MABC123",
    });
    return { db: suite.db, ring, fetch: fetchImpl };
  }

  it("lists only paired readers with their provider identity", async () => {
    const fetch = routedFetch({
      "GET /v0.1/merchants/MABC123/readers": () =>
        json(200, {
          items: [
            {
              id: "rdr_ready",
              name: "Counter",
              status: "paired",
              device: { identifier: "200101525543", model: "solo" },
              created_at: "2026-09-12T11:03:45.683Z",
            },
            { id: "rdr_minimal", name: "Terrace", status: "paired" },
            { id: "rdr_wait", name: "Waiting", status: "processing" },
            { id: "rdr_expired", name: "Expired", status: "expired" },
          ],
        }),
    });
    expect(await SUMUP_CARD_PROVIDER.readers.list(await readerDeps(fetch))).toEqual([
      {
        providerRef: "rdr_ready",
        name: "Counter",
        model: "solo",
        serial: "200101525543",
        registeredAt: "2026-09-12T11:03:45.683Z",
      },
      { providerRef: "rdr_minimal", name: "Terrace" },
    ]);
    expect(SUMUP_CARD_PROVIDER.readers.canUnpair).toBe(true);
  });

  it("keeps structured status and rounds battery without losing zero", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-12T11:04:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    let battery: number | null = 99.6;
    const fetch = routedFetch({
      "GET /v0.1/merchants/MABC123/readers/rdr_x/status": () =>
        json(200, {
          data: {
            status: "ONLINE",
            battery_level: battery,
            connection_type: "Wi-Fi",
            state: "IDLE",
            firmware_version: "3.3.42.2",
            last_activity: "2026-09-12T11:03:48.930Z",
          },
        }),
      "GET /v0.1/merchants/MABC123/readers/rdr_x": () =>
        json(200, {
          id: "rdr_x",
          status: "paired",
          device: { model: "solo", identifier: "200101525543" },
        }),
    });
    const deps = await readerDeps(fetch);
    const expected = {
      online: true,
      batteryPercent: 100,
      connection: "Wi-Fi",
      activity: "IDLE",
      firmwareVersion: "3.3.42.2",
      lastSeenAt: "2026-09-12T11:03:48.930Z",
      model: "solo",
      serial: "200101525543",
      pairingStatus: "paired",
    };
    expect(await SUMUP_CARD_PROVIDER.readers.status(deps, "rdr_x")).toEqual(expected);
    battery = 0;
    expect(await SUMUP_CARD_PROVIDER.readers.status(deps, "rdr_x")).toEqual({
      ...expected,
      batteryPercent: 0,
    });
    battery = null;
    expect(await SUMUP_CARD_PROVIDER.readers.status(deps, "rdr_x")).not.toHaveProperty(
      "batteryPercent",
    );
  });

  it("add pairs a reader and returns its ref and status, sending the code and name to the merchant", async () => {
    const seen: Seen[] = [];
    const fetch = routedFetch(
      {
        "POST /v0.1/merchants/MABC123/readers": () =>
          json(201, { id: "rdr_x", status: "processing" }),
      },
      seen,
    );
    const result = await SUMUP_CARD_PROVIDER.readers.add(await readerDeps(fetch), {
      name: "Counter",
      code: "ABC12345",
    });
    expect(result).toEqual({ providerRef: "rdr_x", status: "processing" });
    expect(seen[0]?.path).toBe("/v0.1/merchants/MABC123/readers");
    expect(seen[0]?.body).toContain("ABC12345");
    expect(seen[0]?.body).toContain("Counter");
  });

  it("add reports a reader that paired immediately as paired", async () => {
    const fetch = routedFetch({
      "POST /v0.1/merchants/MABC123/readers": () => json(201, { id: "rdr_y", status: "paired" }),
    });
    const result = await SUMUP_CARD_PROVIDER.readers.add(await readerDeps(fetch), {
      name: "Counter",
      code: "ABC12345",
    });
    expect(result).toEqual({ providerRef: "rdr_y", status: "paired" });
  });

  it("add rejects a call with no pairing code (a caller-contract violation)", async () => {
    const fetch = routedFetch({});
    await expect(
      SUMUP_CARD_PROVIDER.readers.add(await readerDeps(fetch), { name: "Counter" }),
    ).rejects.toThrow(/pairing code/);
  });

  it("add maps a 4xx pairing refusal to payment.pairing_refused (never a null-ref reader)", async () => {
    // A bad, expired or already-used pairing code is a SumUp 4xx. The seat must surface the
    // actionable `payment.pairing_refused`, carrying only the providerId, never the code or SumUp's
    // body.
    const seen: Seen[] = [];
    const fetch = routedFetch(
      {
        "POST /v0.1/merchants/MABC123/readers": () =>
          json(409, { title: "pairing code already used" }),
      },
      seen,
    );
    const error = await SUMUP_CARD_PROVIDER.readers
      .add(await readerDeps(fetch), { name: "Counter", code: "USED1234" })
      .catch((e: unknown) => e);
    expect(isAppError(error)).toBe(true);
    if (isAppError(error)) {
      expect(error.code).toBe("payment.pairing_refused");
      expect(error.params).toEqual({ providerId: "sumup" });
    }
  });

  it("add lets a 5xx (an UNKNOWN outcome) propagate as a fault, not as payment.pairing_refused", async () => {
    // A 5xx / transport failure means we do not know whether the reader paired — that is a genuine
    // fault (an opaque 500 to the caller), never the operator-actionable pairing refusal, which is
    // reserved for a DEFINITE 4xx. The seat must re-throw it unchanged.
    const fetch = routedFetch({
      "POST /v0.1/merchants/MABC123/readers": () => json(503, { title: "upstream down" }),
    });
    const error = await SUMUP_CARD_PROVIDER.readers
      .add(await readerDeps(fetch), { name: "Counter", code: "ABC12345" })
      .catch((e: unknown) => e);
    expect(isAppError(error)).toBe(false);
    expect(String(error)).toMatch(/HTTP 503/);
  });

  it("status maps an online reader and its connection and activity", async () => {
    const fetch = routedFetch({
      "GET /v0.1/merchants/MABC123/readers/rdr_x/status": () =>
        json(200, { data: { status: "ONLINE", connection_type: "WIFI", state: "IDLE" } }),
    });
    const result = await SUMUP_CARD_PROVIDER.readers.status(await readerDeps(fetch), "rdr_x");
    expect(result).toEqual({ online: true, connection: "WIFI", activity: "IDLE" });
  });

  it("status marks a failed status call unreachable", async () => {
    const fetch = routedFetch({
      "GET /v0.1/merchants/MABC123/readers/rdr_x/status": () => json(500, { message: "boom" }),
    });
    const result = await SUMUP_CARD_PROVIDER.readers.status(await readerDeps(fetch), "rdr_x");
    expect(result).toEqual({ online: false, unreachable: true });
  });

  it("status reports pairingStatus from getReader, settling processing → paired", async () => {
    let pairing = "processing";
    const fetch = routedFetch({
      "GET /v0.1/merchants/MABC123/readers/rdr_x/status": () =>
        json(200, { data: { status: "OFFLINE" } }),
      "GET /v0.1/merchants/MABC123/readers/rdr_x": () =>
        json(200, { id: "rdr_x", status: pairing }),
    });
    const deps = await readerDeps(fetch);

    const first = await SUMUP_CARD_PROVIDER.readers.status(deps, "rdr_x");
    expect(first).toEqual({ online: false, pairingStatus: "processing" });

    pairing = "paired";
    const second = await SUMUP_CARD_PROVIDER.readers.status(deps, "rdr_x");
    expect(second).toEqual({ online: false, pairingStatus: "paired" });
  });

  it("status tolerates a failing getReader, leaving pairingStatus undefined", async () => {
    const fetch = routedFetch({
      "GET /v0.1/merchants/MABC123/readers/rdr_x/status": () =>
        json(200, { data: { status: "ONLINE", connection_type: "WIFI", state: "IDLE" } }),
      "GET /v0.1/merchants/MABC123/readers/rdr_x": () => json(500, { message: "boom" }),
    });
    const result = await SUMUP_CARD_PROVIDER.readers.status(await readerDeps(fetch), "rdr_x");
    expect(result).toEqual({ online: true, connection: "WIFI", activity: "IDLE" });
    expect(result.pairingStatus).toBeUndefined();
  });

  it("status leaves pairingStatus undefined for a reader SumUp no longer knows (404), never reporting it as processing", async () => {
    const fetch = routedFetch({
      "GET /v0.1/merchants/MABC123/readers/rdr_x/status": () =>
        json(200, { data: { status: "ONLINE", connection_type: "WIFI", state: "IDLE" } }),
      "GET /v0.1/merchants/MABC123/readers/rdr_x": () => json(404, { message: "not found" }),
    });
    const result = await SUMUP_CARD_PROVIDER.readers.status(await readerDeps(fetch), "rdr_x");
    expect(result).toEqual({ online: true, connection: "WIFI", activity: "IDLE" });
  });

  it("remove unpairs the reader from the merchant account", async () => {
    const seen: Seen[] = [];
    const fetch = routedFetch(
      { "DELETE /v0.1/merchants/MABC123/readers/rdr_x": () => new Response(null, { status: 204 }) },
      seen,
    );
    await SUMUP_CARD_PROVIDER.readers.remove(await readerDeps(fetch), "rdr_x");
    expect(seen[0]).toMatchObject({
      method: "DELETE",
      path: "/v0.1/merchants/MABC123/readers/rdr_x",
    });
  });
  it("check asks the sealed merchant's reader and charges nothing on one that is not paired", async () => {
    const seen: Seen[] = [];
    const fetch = routedFetch(
      {
        "GET /v0.1/merchants/MABC123/readers/rdr_x": () =>
          json(200, { id: "rdr_x", status: "processing" }),
      },
      seen,
    );
    const result = await SUMUP_CARD_PROVIDER.readers.check?.(await readerDeps(fetch), {
      providerRef: "rdr_x",
      reference: "db82e48f-669a-4888-8bb9-d5d052a49ebb",
      admitMoney: async () => {},
    });
    expect(result).toEqual({
      charge: "refused",
      refund: "not_attempted",
      reference: "db82e48f-669a-4888-8bb9-d5d052a49ebb",
    });
    expect(seen.map((call) => `${call.method} ${call.path}`)).toEqual([
      "GET /v0.1/merchants/MABC123/readers/rdr_x",
    ]);
  });
});

describe("SUMUP_CARD_PROVIDER without an injected fetch", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds a reconciler that reads the sealed merchant's history through the real client", async () => {
    await seedSumUp({ apiKey: "sup_sk_x", merchantCode: "MABC123" });
    const seen: Seen[] = [];
    vi.stubGlobal(
      "fetch",
      routedFetch(
        { "GET /v2.1/merchants/MABC123/transactions/history": () => json(200, { items: [] }) },
        seen,
      ),
    );
    const reconciler = SUMUP_CARD_PROVIDER.createReconciler!({
      db: suite.db,
      ring,
      environment: "preproduction",
      incidents: captureAlerts.raise,
      captureAlerts,
      heldAlerts,
    });
    expect(
      await reconciler.reconcile({ from: new Date(0), to: new Date(1) }, new Date(2)),
    ).toMatchObject({
      checked: 0,
      remediated: 0,
      unlinkedCharges: 0,
    });
    expect(seen).toEqual([
      { method: "GET", path: "/v2.1/merchants/MABC123/transactions/history", body: "" },
    ]);
  });

  it("connect reaches SumUp through the global fetch", async () => {
    const seen: Seen[] = [];
    vi.stubGlobal(
      "fetch",
      routedFetch(
        {
          "GET /v0.1/memberships": memberships([
            { resource_id: "MY2NPHDW", resource: { name: "Test restaurant" } },
          ]),
        },
        seen,
      ),
    );
    const result = await SUMUP_CARD_PROVIDER.connect({}, { apiKey: "sup_sk_x" });
    expect(result.merchantName).toBe("Test restaurant");
    expect(seen).toEqual([{ method: "GET", path: "/v0.1/memberships", body: "" }]);
  });

  it("the readers seat reaches SumUp through the global fetch", async () => {
    await seedSumUp({
      apiKey: "sup_sk_x",
      merchantCode: "MABC123",
    });
    const seen: Seen[] = [];
    vi.stubGlobal(
      "fetch",
      routedFetch(
        {
          "GET /v0.1/merchants/MABC123/readers": () =>
            json(200, { items: [{ id: "rdr_1", name: "Counter", status: "paired" }] }),
        },
        seen,
      ),
    );
    expect(await SUMUP_CARD_PROVIDER.readers.list({ db: suite.db, ring })).toEqual([
      { providerRef: "rdr_1", name: "Counter" },
    ]);
    expect(seen).toEqual([{ method: "GET", path: "/v0.1/merchants/MABC123/readers", body: "" }]);
  });
});

describe("optionsFromSealed", () => {
  it("reads only merchant credentials even when old affiliate fields are present", () => {
    expect(
      optionsFromSealed({
        apiKey: "k",
        merchantCode: "M",
        affiliateAppId: "com.waitron.pos",
        affiliateKey: "aff-key",
      }),
    ).toEqual({
      apiKey: "k",
      merchantCode: "M",
    });
  });

  it("rejects a sealed payload missing a field it needs", () => {
    // A forged payload driven straight
    // through the pure validator — the server's stripeSecretKeyFrom convention.
    expect(() =>
      optionsFromSealed({ apiKey: "k", affiliateAppId: "-", affiliateKey: "-" }),
    ).toThrow(/payment.provider_credential_rejected/);
  });
});

it("looks up the hosted checkout under the venue's sealed merchant account", async () => {
  await seedSumUp({ apiKey: "test", merchantCode: "MC" });
  const fetch = routedFetch({
    "GET /v0.1/checkouts": () =>
      json(200, [
        {
          merchant_code: "MC",
          amount: 27,
          currency: "EUR",
          id: "page",
          checkout_reference: "order",
          transactions: [],
          status: "EXPIRED",
        },
      ]),
  });
  const client = await sumupClientForVenue({ db: suite.db, ring, fetch });
  expect(
    await client.hosted.lookup({ paymentRef: "order", amount: decimal("27.00"), currency: "EUR" }),
  ).toEqual({ state: "expired", checkoutId: "page" });
});

describe("deferredClient", () => {
  it("prepares credentials without an HTTP request and refuses when they are missing", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const client = deferredClient({ db: suite.db, ring, fetch });
    await expect(client.prepareCollect!()).rejects.toMatchObject({ code: "credentials.missing" });
    await seedSumUp({ apiKey: "sup_sk_x", merchantCode: "MABC123" });
    await expect(client.prepareCollect!()).resolves.toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reads the sealed credential on first use, then reuses the resolved client", async () => {
    await seedSumUp({
      apiKey: "sup_sk_x",
      merchantCode: "MABC123",
    });
    const fetch = routedFetch({
      "GET /v0.1/memberships": memberships([
        { resource_id: "MABC123", resource: { name: "Test restaurant" } },
      ]),
      "GET /v0.1/merchants/MABC123/readers": () => json(200, { items: [] }),
    });
    const client = deferredClient({ db: suite.db, ring, fetch });
    expect(await client.memberships()).toEqual([
      { merchantCode: "MABC123", name: "Test restaurant" },
    ]);
    // A second call reuses the cached client (a different method to show the wrapper dispatches).
    expect(await client.listReaders()).toEqual([]);
  });

  it("does not cache a failed read, so a later call retries once the credential exists", async () => {
    const fetch = routedFetch({
      "GET /v0.1/memberships": memberships([{ resource_id: "M", resource: { name: "x" } }]),
    });
    const client = deferredClient({ db: suite.db, ring, fetch });
    await expect(client.memberships()).rejects.toMatchObject({ code: "credentials.missing" });
    await withTransaction(suite.db, (tx) =>
      putCredential(tx, ring, {
        personId: null,
        purpose: "payments.sumup",
        value: { apiKey: "k", merchantCode: "M" },
      }),
    );
    expect(await client.memberships()).toEqual([{ merchantCode: "M", name: "x" }]);
  });
});
