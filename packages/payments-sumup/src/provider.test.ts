import { seedPerson } from "@waitron/db/testing/seed.js";
import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { loadKeyRing } from "@waitron/credentials";
import { deferredClient } from "./card-provider.js";
import { captureAlerts } from "@waitron/payments/test/capture-alerts.js";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { CORE_MIGRATIONS, devices } from "@waitron/db";
import type { Database } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { AppError, decimal, diskFullIn } from "@waitron/shared";
import {
  ChargeNotSavedError,
  PAYMENTS_MIGRATIONS,
  payments,
  type RequestReaderStop,
} from "@waitron/payments";
import {
  billPaymentOfRow,
  ownsEveryPayment,
  readerOfRow,
  seedBillPayment,
  seedHeldReader,
} from "@waitron/payments/test/seed.js";
import { setup } from "./testing/setup.js";
import type { FakeSumUp } from "./testing/fake-sumup.js";
import { SumUpCloudProvider, cardFromTransaction, mapEntryMode } from "./provider.js";
import type { SumUpClient } from "./client.js";
import { sumupClient } from "./sumup-client.js";

describe("SumUp card details mapping", () => {
  it("maps SumUp entry modes to the four normalised values", () => {
    expect(mapEntryMode("contactless")).toBe("contactless");
    expect(mapEntryMode("chip")).toBe("chip");
    expect(mapEntryMode("magstripe")).toBe("swipe");
    expect(mapEntryMode("swipe")).toBe("swipe");
    expect(mapEntryMode("something_new")).toBe("unknown");
    expect(mapEntryMode(undefined)).toBe("unknown");
  });

  it("builds CardDetails from a transaction that carries the fields", () => {
    expect(
      cardFromTransaction({
        id: "t1",
        status: "SUCCESSFUL",
        amount: decimal("1.00"),
        card: { last4: "5838", type: "VISA_ELECTRON" },
        entryMode: "contactless",
        authCode: "328600",
      }),
    ).toEqual({
      scheme: "VISA ELECTRON",
      last4: "5838",
      entryMode: "contactless",
      authCode: "328600",
    });
  });

  it("returns undefined when the transaction carries no card object", () => {
    expect(
      cardFromTransaction({ id: "t2", status: "SUCCESSFUL", amount: decimal("1.00") }),
    ).toBeUndefined();
  });

  it("returns undefined for a malformed last4 (not exactly four digits) so it never reaches the store", () => {
    expect(
      cardFromTransaction({
        id: "t2b",
        status: "SUCCESSFUL",
        amount: decimal("1.00"),
        card: { last4: "58380", type: "VISA" },
      }),
    ).toBeUndefined();
  });

  it("still builds a block when auth_code is missing (null), never throwing", () => {
    expect(
      cardFromTransaction({
        id: "t3",
        status: "SUCCESSFUL",
        amount: decimal("1.00"),
        card: { last4: "6017", type: "VISA" },
        entryMode: "chip",
      }),
    ).toEqual({ scheme: "VISA", last4: "6017", entryMode: "chip", authCode: null });
  });
});

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, PAYMENTS_MIGRATIONS],
  timeoutMs: 60_000,
});

describe("SumUpCloudProvider.collect", () => {
  it("captures: T1 attempting → checkout keyed by our payment_ref → poll → T2 captured with SumUp's transaction id", async () => {
    const { fake, provider, params, row } = await setup(suite);
    await seedPerson(suite.db, {
      id: "22222222-2222-4222-8222-222222222222",
      displayName: "Starter",
    });
    const result = await provider.collect({
      ...params,
      requestedBy: "22222222-2222-4222-8222-222222222222",
    });
    expect(result).toMatchObject({
      provider: "sumup",
      state: "captured",
      amount: decimal("12.50"),
    });
    expect(result.settledAt).toBeInstanceOf(Date);
    expect(fake.lastCreate).toMatchObject({
      readerId: "rdr_1",
      currency: "EUR",
      amount: decimal("12.50"),
      foreignTransactionId: result.paymentRef,
    });
    const r = await row(result.paymentRef);
    const [stored] = await suite.db
      .select()
      .from(payments)
      .where(eq(payments.paymentRef, result.paymentRef));
    expect(stored?.requestedBy).toBe("22222222-2222-4222-8222-222222222222");
    expect(r.state).toBe("captured");
    expect(r.externalRef).toMatch(/^txn_/); // the REFUNDABLE id, not the ctx_ poll key
  });

  it.each([
    { refusal: { errors: { type: "INVALID_AFFILIATE_KEY" } }, status: 400, retries: 1 },
    {
      refusal: { type: "https://developer.sumup.com/problem/invalid-affiliate-key" },
      status: 400,
      retries: 1,
    },
    { refusal: { errors: { type: "INVALID_AFFILIATE_KEY" } }, status: 403, retries: 0 },
    { refusal: { errors: { type: "OTHER" } }, status: 400, retries: 0 },
    { refusal: { errors: "INVALID_AFFILIATE_KEY" }, status: 400, retries: 0 },
    { refusal: { errors: { type: "INVALID_AFFILIATE_KEY" } }, status: 503, retries: 0 },
  ])(
    "affiliate refusal $status/$refusal retries only documented key rejection",
    async ({ refusal, status, retries }) => {
      const { params, row } = await setup(suite);
      const bodies: Record<string, unknown>[] = [];
      const raised: string[] = [];
      const started = Date.parse("2026-12-20T14:00:00Z");
      let clock = started;
      const client = sumupClient({
        apiKey: "k",
        merchantCode: "M",
        fetch: async (_url, init) => {
          if (init?.method === "GET")
            return Response.json({ id: "txn_fallback", status: "SUCCESSFUL", amount: 12.5 });
          clock += 30_000;
          bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return bodies.length === 1
            ? Response.json(refusal, { status })
            : Response.json(
                { data: { checkout_id: "co", client_transaction_id: "ctx_fallback" } },
                { status: 201 },
              );
        },
      });
      const provider = new SumUpCloudProvider({
        client,
        now: () => new Date(clock),
        db: suite.db,
        captureAlerts,
        incidents: async (_tx, incident) => {
          raised.push(incident.error.code);
          return true;
        },
        poll: { maxAttempts: 1, intervalMs: 0 },
      });
      const result = await provider.collect(params);
      expect(result.state).toBe(retries ? "captured" : status === 503 ? "attempting" : "failed");
      expect(bodies).toHaveLength(1 + retries);
      expect(bodies[0]!.affiliate).toMatchObject({
        app_id: "io.waitron.pos",
        key: expect.any(String),
        foreign_transaction_id: result.paymentRef,
      });
      if (retries) expect(bodies[1]).not.toHaveProperty("affiliate");
      const [saved] = await suite.db
        .select()
        .from(payments)
        .where(eq(payments.paymentRef, result.paymentRef));
      expect(saved).toMatchObject({
        readerDispatchedAt: new Date(started + retries * 30_000).toISOString(),
      });
      expect(raised).toEqual(retries ? ["payment.affiliate_rejected"] : []);
      expect((await row(result.paymentRef)).state).toBe(result.state);
    },
  );

  it("refuses missing credentials before writing an attempt", async () => {
    const { params } = await setup(suite);
    const provider = new SumUpCloudProvider({
      client: deferredClient({
        db: suite.db,
        ring: loadKeyRing({
          WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
          WAITRON_CREDENTIALS_KEY_VERSION: "1",
        }),
      }),
      db: suite.db,
      captureAlerts,
      incidents: async () => true,
    });
    await expect(provider.collect(params)).rejects.toMatchObject({ code: "credentials.missing" });
    expect(
      await suite.db
        .select()
        .from(payments)
        .where(eq(payments.workingOrderId, params.workingOrderId)),
    ).toEqual([]);
  });

  it.each([
    { refund: 12.5, state: "refunded" },
    { refund: 0.4, state: "partially_refunded" },
  ])("collect records a $state charge instead of a fresh capture", async ({ refund, state }) => {
    const { params, row } = await setup(suite);
    const requests: string[] = [];
    const client = sumupClient({
      apiKey: "k",
      merchantCode: "M",
      fetch: async (_url, init) => {
        requests.push(init?.method ?? "GET");
        return Response.json(
          init?.method === "POST"
            ? { data: { checkout_id: "co", client_transaction_id: "ctx" } }
            : {
                id: "txn",
                status: "SUCCESSFUL",
                amount: 12.5,
                events: [
                  {
                    type: "REFUND",
                    id: 1,
                    status: "REFUNDED",
                    amount: refund,
                    timestamp: new Date().toISOString(),
                  },
                ],
              },
        );
      },
    });
    const raised: unknown[] = [];
    const provider = new SumUpCloudProvider({
      client,
      db: suite.db,
      captureAlerts,
      incidents: async (_tx, i) => {
        raised.push(i.error.params);
        return true;
      },
    });
    const result = await provider.collect(params);
    expect(result.state).toBe(state);
    expect((await row(result.paymentRef)).state).toBe(state);
    expect(raised).toEqual([
      {
        paymentRef: result.paymentRef,
        status: state === "refunded" ? "refund_completed" : "partial_refund",
      },
    ]);
    expect(requests).toEqual(["POST", "GET"]);
  });

  it.each(["lost", "rejected"])(
    "does not retry a fallback whose response was %s",
    async (reply) => {
      const { params, row } = await setup(suite);
      let creates = 0;
      const client = sumupClient({
        apiKey: "k",
        merchantCode: "M",
        fetch: async () => {
          creates++;
          if (creates === 1)
            return Response.json({ errors: { type: "INVALID_AFFILIATE_KEY" } }, { status: 400 });
          if (reply === "lost") throw new Error("reply lost");
          return Response.json({ errors: { type: "INVALID_AFFILIATE_KEY" } }, { status: 400 });
        },
      });
      const provider = new SumUpCloudProvider({
        client,
        db: suite.db,
        captureAlerts,
        incidents: async () => true,
      });
      const result = await provider.collect(params);
      expect(creates).toBe(2);
      expect(result.state).toBe(reply === "lost" ? "attempting" : "failed");
      expect((await row(result.paymentRef)).externalRef).toBeNull();
    },
  );

  it("a declined card resolves failed with settledAt null", async () => {
    const { provider, params, row } = await setup(suite, (f) => f.declineNext());
    const result = await provider.collect(params);
    expect(result).toMatchObject({ state: "failed", settledAt: null });
    expect((await row(result.paymentRef)).state).toBe("failed");
  });

  it("keeps the attempt pending until a requested reader stop ends", async () => {
    const { fake, provider, params, row } = await setup(suite, (f) => f.declineNext());
    const readerStatus = vi.spyOn(fake, "readerStatus").mockResolvedValue({
      online: true,
      activity: "WAITING_FOR_CARD",
    });
    let finishStop!: () => void;
    const terminate = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finishStop = () => resolve(true);
        }),
    );
    vi.spyOn(fake, "terminateCheckout").mockImplementation(terminate);
    let requestStop: RequestReaderStop | undefined;
    let stopped: Promise<unknown> | undefined;

    const collected = provider.collect({
      ...params,
      onReaderCheckout: (stop) => {
        requestStop = stop;
        stopped = stop();
      },
    });
    try {
      await vi.waitFor(() => expect(terminate).toHaveBeenCalledExactlyOnceWith("rdr_1"));
      expect((await row(fake.lastCreate!.foreignTransactionId)).state).toBe("attempting");
    } finally {
      finishStop?.();
      await collected;
    }
    await expect(stopped).resolves.toBe("requested");
    await expect(collected).resolves.toMatchObject({ state: "failed" });
    await expect(requestStop?.()).resolves.toBe("unavailable");
    expect(terminate).toHaveBeenCalledTimes(1);
    expect(readerStatus).toHaveBeenCalledTimes(1);
  });

  it("sends no stop when the payment finishes during the reader status read", async () => {
    const { fake, provider, params } = await setup(suite);
    let answerStatus!: () => void;
    vi.spyOn(fake, "readerStatus").mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerStatus = () => resolve({ online: true, activity: "WAITING_FOR_CARD" });
        }),
    );
    const terminate = vi.spyOn(fake, "terminateCheckout");
    const find = fake.findTransaction.bind(fake);
    vi.spyOn(fake, "findTransaction").mockImplementationOnce(async (query) => {
      const result = await find(query);
      setTimeout(answerStatus, 0);
      return result;
    });
    let stopped: Promise<unknown> | undefined;

    const result = await provider.collect({
      ...params,
      onReaderCheckout: (stop) => {
        stopped = stop();
      },
    });

    expect(result.state).toBe("captured");
    await expect(stopped).resolves.toBe("unavailable");
    expect(terminate).not.toHaveBeenCalled();
  });

  it.each([
    ["WAITING_FOR_PIN", false, "unavailable", 0],
    ["WAITING_FOR_CARD", false, "refused", 1],
    ["WAITING_FOR_CARD", null, "unknown", 1],
  ] as const)(
    "answers %s with %s acknowledgement as %s",
    async (activity, reply, outcome, calls) => {
      const { fake, provider, params } = await setup(suite, (f) => f.declineNext());
      vi.spyOn(fake, "readerStatus").mockResolvedValue({ online: true, activity });
      const terminate = vi.spyOn(fake, "terminateCheckout");
      if (reply === null) terminate.mockRejectedValueOnce(new Error("timeout"));
      let stopped: Promise<unknown> | undefined;
      const result = await provider.collect({
        ...params,
        onReaderCheckout: (stop) => {
          stopped = stop();
        },
      });

      await expect(stopped).resolves.toBe(outcome);
      expect(terminate).toHaveBeenCalledTimes(calls);
      expect(result.state).toBe("failed");
    },
  );

  it("a cancelled checkout resolves failed", async () => {
    const { provider, params } = await setup(suite, (f) => f.cancelNext());
    expect((await provider.collect(params)).state).toBe("failed");
  });

  it("a definite 4xx refusal of the create resolves failed (the reader never woke)", async () => {
    const { provider, params, row } = await setup(suite, (f) => f.refuseNext());
    const result = await provider.collect(params);
    expect(result.state).toBe("failed");
    expect((await row(result.paymentRef)).state).toBe("failed");
  });

  it("a network error on the create leaves the row attempting (we do not know whether SumUp accepted it)", async () => {
    const { provider, params, row } = await setup(suite, (f) => f.throwOnCreateNext());
    const result = await provider.collect(params);
    expect(result).toMatchObject({ state: "attempting", settledAt: null });
    expect((await row(result.paymentRef)).state).toBe("attempting");
  });

  it("a poll timeout leaves the row attempting with the ctx poll key stamped, and never calls terminate", async () => {
    const { provider, params, row } = await setup(suite, (f) => f.stallNext());
    const result = await provider.collect(params);
    expect(result).toMatchObject({ state: "attempting", settledAt: null });
    const r = await row(result.paymentRef);
    expect(r.state).toBe("attempting");
    expect(r.externalRef).toMatch(/^ctx_/);
  });

  it("a transaction SumUp cannot find yet is still pending, not an error", async () => {
    const { provider, params } = await setup(suite, (f) => {
      f.stallNext();
      f.invisibleUntilSettled();
    });
    expect((await provider.collect(params)).state).toBe("attempting");
  });

  it("a network error mid-poll leaves the row attempting", async () => {
    const { provider, params } = await setup(suite, (f) => f.throwOnFindNext());
    expect((await provider.collect(params)).state).toBe("attempting");
  });

  it("REFUNDED during collect is not a basis for T2: the row stays attempting for the sweep", async () => {
    const { provider, params, row } = await setup(suite, (f) => f.resolveOnFirstFind("REFUNDED"));
    const result = await provider.collect(params);
    expect(result).toMatchObject({ state: "attempting", settledAt: null });
    expect((await row(result.paymentRef)).state).toBe("attempting");
  });

  it("a live answer leaves the provider's checkout start empty, though SumUp's answer carries one", async () => {
    const { fake, provider, params } = await setup(suite);
    fake.eventClock = () => new Date("2026-03-31T22:01:00Z");
    const result = await provider.collect(params);
    expect(result.state).toBe("captured");
    const [stored] = await suite.db
      .select({ checkoutStartedAt: payments.providerCheckoutStartedAt })
      .from(payments)
      .where(eq(payments.paymentRef, result.paymentRef));
    expect(stored).toEqual({ checkoutStartedAt: null });
  });

  it("a captured collect result carries the card block from the transaction", async () => {
    const { provider, params } = await setup(suite);
    const result = await provider.collect(params);
    expect(result.state).toBe("captured");
    expect(result.card).toEqual({
      scheme: "VISA",
      last4: "5838",
      entryMode: "contactless",
      authCode: "328600",
    });
  });

  it("captures without failing when the transaction has no card fields (card undefined, never throws)", async () => {
    const { provider, params } = await setup(suite, (f) => f.cardNext(null));
    const result = await provider.collect(params);
    expect(result.state).toBe("captured");
    expect(result.card).toBeUndefined();
  });

  it("a SUCCESSFUL transaction with a malformed last4 still captures — the card block is dropped, never the charge", async () => {
    // A 5-char last4 would trip `payments_card_last4_ck` and block the capture write. The adapter
    // must drop malformed card facts so the capture persists with card columns null (CLAUDE.md §5).
    const { provider, params, row } = await setup(suite, (f) =>
      f.cardNext({
        card: { last4: "58380", type: "VISA" },
        entryMode: "contactless",
        authCode: "328600",
      }),
    );
    const result = await provider.collect(params);
    expect(result.state).toBe("captured");
    expect(result.card).toBeUndefined();
    const r = await row(result.paymentRef);
    expect(r.state).toBe("captured");
    expect(r.cardLast4).toBeNull();
    expect(r.cardScheme).toBeNull();
  });
});

/**
 * Makes the save of a capture fail for a real full disk: a trigger makes that one update need far
 * more pages than the page limit leaves, while every smaller write still fits.
 */
function fullDiskOnCapture(db: Database): { lift: () => void } {
  db.run(sql.raw("create table if not exists full_disk_pad (body blob)"));
  db.run(
    sql.raw(
      "create trigger full_disk_on_capture before update on payments when old.state = 'attempting' and new.state = 'captured' begin insert into full_disk_pad values (zeroblob(16777216)); end",
    ),
  );
  const [{ page_count: pages }] = db.all<{ page_count: number }>(sql`pragma page_count`) as [
    { page_count: number },
  ];
  db.all(sql.raw(`pragma max_page_count = ${pages + 128}`));
  return {
    lift: () => {
      db.all(sql.raw("pragma max_page_count = 4294967294"));
      db.run(sql.raw("drop trigger full_disk_on_capture"));
    },
  };
}

describe("SumUpCloudProvider.collect when a full disk refuses the capture's save", () => {
  it("propagates the sweep's page-limit refusal, keeps the attempt and captures after the limit is lifted", async () => {
    const { fake, provider, params, row } = await setup(suite, (client) => client.stallNext());
    const started = await provider.collect(params);
    fake.setStatus((await row(started.paymentRef)).externalRef!, "SUCCESSFUL");
    const owners = await ownsEveryPayment(suite.db);
    const disk = fullDiskOnCapture(suite.db);
    try {
      await expect(provider.resolvePending(new Date(), owners)).rejects.toMatchObject({
        code: "storage.disk_full",
      });
    } finally {
      disk.lift();
    }
    expect((await row(started.paymentRef)).state).toBe("attempting");
    const recovered = await provider.resolvePending(new Date(), owners);
    expect(recovered).toEqual({ nextDueAt: null, forwarded: 1, declined: 0, incidentsRaised: 0 });
    expect((await row(started.paymentRef)).state).toBe("captured");
  });

  it("says the card was charged, still as a full disk, and leaves the row for resolvePending", async () => {
    const { fake, provider, params, row } = await setup(suite);
    const disk = fullDiskOnCapture(suite.db);
    let error: unknown;
    try {
      error = await provider.collect(params).catch((e: unknown) => e);
    } finally {
      disk.lift();
    }

    expect(error).toBeInstanceOf(ChargeNotSavedError);
    expect(diskFullIn(error)).toBe(true);
    const paymentRef = fake.lastCreate!.foreignTransactionId;
    expect((await fake.findTransaction({ foreignTransactionId: paymentRef }))?.status).toBe(
      "SUCCESSFUL",
    );
    const left = await row(paymentRef);
    expect(left.state).toBe("attempting");
    expect(left.externalRef).toMatch(/^ctx_/);

    await provider.resolvePending(new Date(), await ownsEveryPayment(suite.db));

    expect((await row(paymentRef)).state).toBe("captured");
  });
});

describe("SumUpCloudProvider.collect with Waitron's reader id", () => {
  it("collect writes the reader on its attempting row", async () => {
    const { t, provider, params, row } = await setup(suite, (f) => f.throwOnCreateNext());
    const readerId = await seedHeldReader(suite.db, t.deviceId);

    const result = await provider.collect({ ...params, readerId });

    expect((await row(result.paymentRef)).state).toBe("attempting");
    expect(await readerOfRow(suite.db, result.paymentRef)).toBe(readerId);
  });
});

describe("SumUpCloudProvider.collect for a bill payment", () => {
  it("names the bill payment on the row it commits before calling SumUp", async () => {
    const { t, provider, params, row } = await setup(suite, (f) => f.throwOnCreateNext());
    const billPaymentId = await seedBillPayment(suite.db, t);

    const result = await provider.collect({ ...params, billPaymentId });

    expect((await row(result.paymentRef)).state).toBe("attempting");
    expect(await billPaymentOfRow(suite.db, result.paymentRef)).toBe(billPaymentId);
  });

  it("keeps the bill payment on the row it captures", async () => {
    const { t, provider, params } = await setup(suite);
    const billPaymentId = await seedBillPayment(suite.db, t);

    const result = await provider.collect({ ...params, billPaymentId });

    expect(result.state).toBe("captured");
    expect(await billPaymentOfRow(suite.db, result.paymentRef)).toBe(billPaymentId);
  });
});

describe("SumUpCloudProvider.collect under the device profile the request was checked against", () => {
  it("refuses device.profile_changed before calling SumUp when the device has moved to another profile", async () => {
    const { t, fake, provider, params } = await setup(suite);
    const [{ profileId }] = await suite.db
      .select({ profileId: devices.deviceProfileId })
      .from(devices)
      .where(eq(devices.id, t.deviceId));
    const [other] = await seedDeviceProfiles(suite.db, {
      name: "Moved to",
      formFactor: "pos",
      capabilities: [],
    });
    await suite.db
      .update(devices)
      .set({ deviceProfileId: other!.id })
      .where(eq(devices.id, t.deviceId));

    const err = await provider
      .collect({ ...params, deviceProfileId: profileId })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe("device.profile_changed");
    expect(fake.lastCreate).toBeUndefined();
    const rows = await suite.db.execute<{ n: number }>(
      sql`select count(*) as n from payments where working_order_id = ${t.workingOrderId}`,
    );
    expect(rows.rows[0]!.n).toBe(0);
  });
});

describe("SumUpCloudProvider default poll", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits one second between polls when no poll is injected", async () => {
    const { fake, params, row } = await setup(suite, (f) => f.stallNext());
    const provider = new SumUpCloudProvider({
      captureAlerts,
      client: fake,
      db: suite.db,
      incidents: () => Promise.resolve(true),
    });
    const find = vi.spyOn(fake, "findTransaction");
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    let done = false;
    const collecting = provider.collect(params).then((result) => {
      done = true;
      return result;
    });
    // Wait (on the real setImmediate) until the first poll has come back PENDING and its sleep is armed.
    while (vi.getTimerCount() === 0 && !done) await new Promise<void>((r) => setImmediate(r));
    expect(find).toHaveBeenCalledTimes(1);
    const query = find.mock.calls[0]![0] as { clientTransactionId: string };
    fake.settle(query.clientTransactionId);

    await vi.advanceTimersByTimeAsync(999);
    expect(find).toHaveBeenCalledTimes(1);
    expect(done).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(find).toHaveBeenCalledTimes(2);
    const result = await collecting;
    expect(result.state).toBe("captured");
    expect((await row(result.paymentRef)).state).toBe("captured");
  });
});

describe("SumUpCloudProvider.sendRefund and lookupRefund", () => {
  /** A captured SumUp transaction the refunds address. */
  async function refundable(tune?: Parameters<typeof setup>[1]) {
    const s = await setup(suite, tune);
    const collected = await s.provider.collect(s.params);
    const transactionId = (await s.row(collected.paymentRef))!.externalRef!;
    return { ...s, transactionId };
  }
  const request = (processorRef: string, amount = "4.00") => ({
    processorRef,
    amount: decimal(amount),
    idempotencyKey: "bpr_unused",
    refundId: "r-1",
  });
  const query = (
    processorRef: string,
    over: Partial<{
      amount: string;
      sentAt: Date;
      excludeRefs: string[];
      refsBeforeSend: string[];
    }> = {},
  ) => ({
    processorRef,
    refundId: "r-1",
    amount: decimal(over.amount ?? "4.00"),
    sentAt: over.sentAt ?? new Date("2026-09-27T10:00:00.000Z"),
    excludeRefs: over.excludeRefs ?? [],
    ...(over.refsBeforeSend === undefined ? {} : { refsBeforeSend: over.refsBeforeSend }),
  });
  const REFUNDED_AT =
    (fake: FakeSumUp, transactionId: string) =>
    (iso: string, id: string, amount = "4.00") =>
      fake.addRefundEvent(transactionId, {
        id,
        status: "REFUNDED",
        amount: decimal(amount),
        timestamp: iso,
      });

  it("answers SumUp's 201, which names no refund, as accepted, asking for the exact amount", async () => {
    const { fake, provider, transactionId } = await refundable();

    expect(await provider.sendRefund(request(transactionId, "4.10"))).toEqual({ kind: "accepted" });
    expect(fake.sendRefundCalls).toEqual([{ transactionId, amount: decimal("4.10") }]);
  });

  it.each([400, 403, 404, 409, 422])(
    "answers %i as a refusal SumUp documents as no refund made",
    async (httpStatus) => {
      const { fake, provider, transactionId } = await refundable();
      fake.scriptNextSendRefund({ httpStatus });
      expect(await provider.sendRefund(request(transactionId))).toEqual({
        kind: "refused",
        httpStatus,
        documented: true,
      });
    },
  );

  it.each([
    {
      label: "temporary balance refusal",
      detail: "Not enough available balance to perform the operation at the moment",
      answer: {
        kind: "refused",
        httpStatus: 409,
        documented: true,
        reason: "provider_balance_unavailable",
      },
    },
    {
      label: "another conflict",
      detail: "Refund already exists",
      answer: { kind: "refused", httpStatus: 409, documented: true },
    },
  ])("carries $label through the real HTTP client", async ({ detail, answer }) => {
    const server = createServer((_req, res) =>
      res
        .writeHead(409, { "content-type": "application/problem+json" })
        .end(JSON.stringify({ title: "Conflict", status: 409, detail })),
    );
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const provider = new SumUpCloudProvider({
        client: sumupClient({
          apiKey: "k",
          merchantCode: "MC",
          baseUrl: `http://127.0.0.1:${port}`,
        }),
        db: suite.db,
        captureAlerts,
        incidents: () => Promise.resolve(true),
      });
      expect(await provider.sendRefund(request("txn_1"))).toEqual(answer);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it.each([401, 429])(
    "answers %i, which SumUp does not document for a refund, as a refusal that settles nothing",
    async (httpStatus) => {
      const { fake, provider, transactionId } = await refundable();
      fake.scriptNextSendRefund({ httpStatus });
      expect(await provider.sendRefund(request(transactionId))).toEqual({
        kind: "refused",
        httpStatus,
        documented: false,
      });
    },
  );

  it.each([500, 503])("answers %i as uncertain", async (httpStatus) => {
    const { fake, provider, transactionId } = await refundable();
    fake.scriptNextSendRefund({ httpStatus });
    expect(await provider.sendRefund(request(transactionId))).toEqual({
      kind: "uncertain",
      reason: "server_error",
      httpStatus,
    });
  });

  it("answers no answer as uncertain, a timed-out one as a timeout", async () => {
    const { provider, transactionId } = await refundable();
    const timedOut = new SumUpCloudProvider({
      captureAlerts,
      client: {
        ...({} as SumUpClient),
        sendRefund: () => Promise.reject(new DOMException("aborted", "AbortError")),
      },
      db: suite.db,
      incidents: () => Promise.resolve(true),
    });
    const lost = new SumUpCloudProvider({
      captureAlerts,
      client: {
        ...({} as SumUpClient),
        sendRefund: () => Promise.reject(new TypeError("fetch failed")),
      },
      db: suite.db,
      incidents: () => Promise.resolve(true),
    });

    expect(await timedOut.sendRefund(request(transactionId))).toEqual({
      kind: "uncertain",
      reason: "timeout",
    });
    expect(await lost.sendRefund(request(transactionId))).toEqual({
      kind: "uncertain",
      reason: "network",
    });
    expect(provider.refundResendWindowMs).toBeNull();
  });

  it.each([
    {
      status: 404,
      contentType: "text/html",
      body: "<html>nope</html>",
      answer: { kind: "refused", httpStatus: 404, documented: true },
    },
    { status: 201, contentType: "text/plain", body: "ok", answer: { kind: "accepted" } },
  ])(
    "answers SumUp's $status with a body that is not JSON by its status, through the real client",
    async ({ status, contentType, body, answer }) => {
      const server = createServer((_req, res) =>
        res.writeHead(status, { "content-type": contentType }).end(body),
      );
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      try {
        const { port } = server.address() as AddressInfo;
        const provider = new SumUpCloudProvider({
          captureAlerts,
          client: sumupClient({
            apiKey: "k",
            merchantCode: "MC",
            baseUrl: `http://127.0.0.1:${port}`,
          }),
          db: suite.db,
          incidents: () => Promise.resolve(true),
        });
        expect(await provider.sendRefund(request("txn_1"))).toEqual(answer);
      } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
  );

  it.each([
    ["REFUNDED", "completed"],
    ["SUCCESSFUL", "completed"],
    ["FAILED", "failed"],
    ["PENDING", "pending"],
    ["A_STATUS_SUMUP_ADDS", "pending"],
  ] as const)("maps a matching REFUND event %s to %s", async (status, outcome) => {
    const { fake, provider, transactionId } = await refundable();
    fake.addRefundEvent(transactionId, {
      id: "501",
      status,
      amount: decimal("4.00"),
      timestamp: "2026-09-27T10:00:03.000Z",
    });

    expect(await provider.lookupRefund(query(transactionId))).toEqual({
      kind: "match",
      providerRefundRef: "501",
      at: new Date("2026-09-27T10:00:03.000Z"),
      outcome,
      providerStatus: status,
    });
  });

  it("still matches the refund it can read in a list with an entry it cannot", async () => {
    const { fake, provider, transactionId } = await refundable();
    REFUNDED_AT(fake, transactionId)("2026-09-27T10:00:03.000Z", "501");
    const t = await fake.findTransaction({ id: transactionId });
    vi.spyOn(fake, "findTransaction").mockResolvedValueOnce({ ...t!, refundEvidenceInvalid: true });
    expect(await provider.lookupRefund(query(transactionId))).toMatchObject({ kind: "match" });
  });

  it("matches an event stamped up to the clock allowance before the send that the reading before the send did not hold, of the same amount and not already recorded", async () => {
    const { fake, provider, transactionId } = await refundable();
    const at = REFUNDED_AT(fake, transactionId);
    at("2026-09-27T09:59:00.000Z", "made-before-the-send");
    at("2026-09-27T09:57:59.000Z", "too-early");
    at("2026-09-27T10:00:01.000Z", "other-amount", "4.01");
    at("2026-09-27T10:00:02.000Z", "ours-before");
    at("2026-09-27T09:58:30.000Z", "box-clock-ahead");

    const found = await provider.lookupRefund(
      query(transactionId, {
        excludeRefs: ["ours-before"],
        refsBeforeSend: ["made-before-the-send"],
      }),
    );

    expect(found).toEqual({
      kind: "match",
      providerRefundRef: "box-clock-ahead",
      at: new Date("2026-09-27T09:58:30.000Z"),
      outcome: "completed",
      providerStatus: "REFUNDED",
    });
  });

  it("never takes a refund the reading before the send held for the one sent, whenever SumUp stamped it", async () => {
    const { fake, provider, transactionId } = await refundable();
    const at = REFUNDED_AT(fake, transactionId);
    at("2026-09-27T09:59:00.000Z", "made-a-minute-before");
    at("2026-09-27T10:00:05.000Z", "stamped-after");

    expect(
      await provider.lookupRefund(
        query(transactionId, { refsBeforeSend: ["made-a-minute-before", "stamped-after"] }),
      ),
    ).toEqual({ kind: "none" });
  });

  it("answers an event stamped before the send as ambiguous when no reading was taken before it, and one stamped after as the match", async () => {
    const { fake, provider, transactionId } = await refundable();
    REFUNDED_AT(fake, transactionId)("2026-09-27T09:59:00.000Z", "external-old");
    const before = await provider.lookupRefund(query(transactionId));
    const { fake: laterFake, provider: laterProvider, transactionId: later } = await refundable();
    REFUNDED_AT(laterFake, later)("2026-09-27T10:00:00.500Z", "after");

    expect(before).toEqual({ kind: "ambiguous", candidates: 1 });
    expect(await laterProvider.lookupRefund(query(later))).toMatchObject({
      kind: "match",
      providerRefundRef: "after",
    });
  });

  it.each(["identical", "equivalent"])(
    "matches a single refund repeated in both real HTTP event arrays (%s)",
    async (variant) => {
      const event = {
        id: 501,
        status: "REFUNDED",
        amount: 4,
        timestamp: "2026-09-27T10:00:03.000Z",
      };
      const client = sumupClient({
        apiKey: "k",
        merchantCode: "M",
        fetch: async () =>
          Response.json({
            id: "txn",
            status: "SUCCESSFUL",
            amount: 4,
            events: [
              {
                ...event,
                type: "REFUND",
                ...(variant === "equivalent"
                  ? { status: "SUCCESSFUL", timestamp: "2026-09-27T10:00:03+00:00" }
                  : {}),
              },
            ],
            transaction_events: [{ ...event, event_type: "REFUND" }],
          }),
      });
      const provider = new SumUpCloudProvider({
        client,
        db: suite.db,
        captureAlerts,
        incidents: async () => true,
      });
      expect(await provider.lookupRefund(query("txn"))).toEqual({
        kind: "match",
        providerRefundRef: "501",
        at: new Date("2026-09-27T10:00:03.000Z"),
        outcome: "completed",
        providerStatus: "REFUNDED",
      });
      expect(await provider.existingRefundRefs("txn")).toEqual(["501"]);
    },
  );

  it("reads completed refunds without changing the stored capture or refund history", async () => {
    const { fake, provider, transactionId, row, params } = await refundable();
    const captured = await row(fake.lastCreate!.foreignTransactionId);
    const event = {
      id: "refund-first",
      status: "REFUNDED",
      amount: decimal("4.00"),
      timestamp: "2026-09-27T10:00:00Z",
    };
    fake.addRefundEvent(transactionId, event);
    fake.addRefundEvent(transactionId, event);
    expect(await provider.lookupCompletedRefunds(transactionId)).toEqual({
      kind: "known",
      processorRef: transactionId,
      captured: params.amount,
      refunds: [{ providerRefundRef: "refund-first", amount: decimal("4.00") }],
    });
    expect(await row(fake.lastCreate!.foreignTransactionId)).toEqual(captured);
    fake.addRefundEvent(transactionId, { ...event, id: "refund-rest", amount: decimal("8.50") });
    expect(await provider.lookupCompletedRefunds(transactionId)).toEqual({
      kind: "known",
      processorRef: transactionId,
      captured: decimal("12.50"),
      refunds: [
        { providerRefundRef: "refund-first", amount: decimal("4.00") },
        { providerRefundRef: "refund-rest", amount: decimal("8.50") },
      ],
    });
  });

  it.each(["PENDING", "conflict", "excess", "invalid", "missing", "unreachable"])(
    "keeps completed-refund evidence unknown for %s",
    async (problem) => {
      const { fake, provider, transactionId } = await refundable();
      const event = {
        id: "refund-first",
        status: "REFUNDED",
        amount: decimal("4.00"),
        timestamp: "2026-09-27T10:00:00Z",
      };
      fake.addRefundEvent(transactionId, event);
      if (problem === "unreachable") fake.throwOnFindNext();
      else if (problem === "missing")
        return expect(await provider.lookupCompletedRefunds("missing")).toEqual({
          kind: "unknown",
        });
      else if (problem === "invalid") {
        const read = fake.findTransaction.bind(fake);
        vi.spyOn(fake, "findTransaction").mockImplementation(async (query) => ({
          ...(await read(query))!,
          refundEvidenceInvalid: true,
        }));
      } else
        fake.addRefundEvent(transactionId, {
          ...event,
          id: problem === "conflict" ? event.id : "refund-other",
          status: problem === "PENDING" ? "PENDING" : "REFUNDED",
          amount: decimal(problem === "excess" ? "12.50" : "5.00"),
        });
      expect(await provider.lookupCompletedRefunds(transactionId)).toEqual({ kind: "unknown" });
    },
  );

  it("reads the ids of every refund event of the transaction, of any status and amount", async () => {
    const { fake, provider, transactionId } = await refundable();
    REFUNDED_AT(fake, transactionId)("2026-09-27T09:00:00.000Z", "701", "1.00");
    fake.addRefundEvent(transactionId, {
      id: "702",
      status: "FAILED",
      amount: decimal("4.00"),
      timestamp: "2026-09-27T09:30:00.000Z",
    });

    expect(await provider.existingRefundRefs(transactionId)).toEqual(["701", "702"]);
  });

  it("cannot say which refunds exist when SumUp's answer lists no events, one it cannot read or a refunded payment without its refund, does not know the payment, or SumUp cannot be read", async () => {
    const { fake, provider, transactionId } = await refundable();
    const unlisted = provider.existingRefundRefs(transactionId);
    await expect(unlisted).rejects.toThrow();
    await expect(provider.existingRefundRefs("no-such-transaction")).rejects.toThrow();
    const unreachable = { kind: "unreachable" };
    expect(await provider.lookupRefund(query(transactionId))).toEqual(unreachable);
    expect(await provider.lookupRefund(query("no-such-transaction"))).toEqual(unreachable);
    const found = (await fake.findTransaction({ id: transactionId }))!;
    for (const patch of [{ refundEvidenceInvalid: true }, { status: "REFUNDED" }] as const) {
      const answer = { ...found, refundEvents: [], ...patch };
      vi.spyOn(fake, "findTransaction").mockResolvedValueOnce(answer).mockResolvedValueOnce(answer);
      await expect(provider.existingRefundRefs(transactionId)).rejects.toThrow();
      expect(await provider.lookupRefund(query(transactionId))).toEqual(unreachable);
    }
    fake.throwOnFindNext();
    await expect(provider.existingRefundRefs(transactionId)).rejects.toThrow("sumup unreachable");
  });

  it("answers two candidate events as ambiguous, none as none, and SumUp unreachable as unreachable", async () => {
    const { fake, provider, transactionId } = await refundable();
    expect(await provider.lookupRefund(query(transactionId))).toEqual({ kind: "unreachable" });
    const payment = (await fake.findTransaction({ id: transactionId }))!;
    vi.spyOn(fake, "findTransaction").mockResolvedValueOnce({ ...payment, refundEvents: [] });
    const none = await provider.lookupRefund(query(transactionId));
    for (const id of ["a", "b"]) {
      fake.addRefundEvent(transactionId, {
        id,
        status: "REFUNDED",
        amount: decimal("4.00"),
        timestamp: "2026-09-27T10:00:05.000Z",
      });
    }
    const two = await provider.lookupRefund(query(transactionId));
    fake.throwOnFindNext();
    const unreachable = await provider.lookupRefund(query(transactionId));

    expect(none).toEqual({ kind: "none" });
    expect(two).toMatchObject({
      kind: "ambiguous",
      candidates: 2,
      matches: [{ providerRefundRef: "a" }, { providerRefundRef: "b" }],
    });
    expect(unreachable).toEqual({ kind: "unreachable" });
  });

  it("finds its own send, in euros converted at the client, through a 201 and a lookup", async () => {
    const { fake, provider, transactionId } = await refundable();
    fake.eventClock = () => new Date("2026-09-27T10:00:01.500Z");
    await provider.sendRefund(request(transactionId, "0.40"));

    expect(await provider.lookupRefund(query(transactionId, { amount: "0.40" }))).toMatchObject({
      kind: "match",
      outcome: "completed",
    });
  });
});
