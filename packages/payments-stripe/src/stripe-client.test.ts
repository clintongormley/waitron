import { describe, expect, it } from "vitest";
import { decimal } from "@waitron/shared";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import Stripe from "stripe";
import { stripeClient } from "./stripe-client.js";

/** Only the two PaymentIntent calls the abandoned-attempt resolver makes. */
function fakeStripe(calls: string[]): Stripe {
  return {
    paymentIntents: {
      retrieve: (id: string) => {
        calls.push(`retrieve ${id}`);
        return Promise.resolve({
          id,
          status: "succeeded",
          amount: 1210,
          amount_received: 1000,
          currency: "eur",
        });
      },
      cancel: (id: string) => {
        calls.push(`cancel ${id}`);
        return Promise.resolve({ id, status: "canceled" });
      },
    },
  } as unknown as Stripe;
}

describe("stripeClient's PaymentIntent binding", () => {
  it("retrievePaymentIntent maps Stripe's amount_received to amountReceived, in minor units", async () => {
    const calls: string[] = [];
    const client = stripeClient(fakeStripe(calls));
    expect(await client.retrievePaymentIntent("pi_1")).toEqual({
      id: "pi_1",
      status: "succeeded",
      amount: 1210,
      amountReceived: 1000,
    });
    expect(calls).toEqual(["retrieve pi_1"]);
  });

  it.each([undefined, {}, { tip: {} }, { tip: { amount: 90 } }] as (
    { tip?: { amount?: number } } | undefined
  )[])("returns only a reported Stripe tip amount: %j", async (amount_details) => {
    const client = stripeClient({
      paymentIntents: {
        retrieve: () =>
          Promise.resolve({
            id: "pi_tip",
            status: "succeeded",
            amount: 1210,
            amount_received: 1300,
            amount_details,
          }),
      },
    } as unknown as Stripe);
    expect(
      ((await client.retrievePaymentIntent("pi_tip")) as { tipAmount?: number }).tipAmount,
    ).toBe(amount_details?.tip?.amount);
  });

  it("cancelPaymentIntent cancels through the SDK and reports the resulting status", async () => {
    const calls: string[] = [];
    const client = stripeClient(fakeStripe(calls));
    expect(await client.cancelPaymentIntent("pi_2")).toEqual({ status: "canceled" });
    expect(calls).toEqual(["cancel pi_2"]);
  });
});

describe("stripeClient's Terminal creation through the real SDK", () => {
  it("sends only card-present payments using the supported API allowlist", async () => {
    const requests: unknown[] = [];
    const server = createServer((req, res) => {
      let body = "";
      req.setEncoding("utf8");
      req.on("data", (chunk: string) => {
        body += chunk;
      });
      req.on("end", () => {
        requests.push({
          method: req.method,
          path: req.url,
          version: req.headers["stripe-version"],
          key: req.headers["idempotency-key"],
          body: Object.fromEntries(new URLSearchParams(body)),
        });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: "pi_terminal", object: "payment_intent" }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const client = stripeClient(
        new Stripe("sk_test_local", {
          host: "127.0.0.1",
          port,
          protocol: "http",
          maxNetworkRetries: 0,
        }),
      );
      expect(
        await client.createPaymentIntent({
          amount: decimal("12.10"),
          currency: "eur",
          idempotencyKey: "wo_terminal",
        }),
      ).toEqual({ id: "pi_terminal" });
      expect(requests).toEqual([
        {
          method: "POST",
          path: "/v1/payment_intents",
          version: "2026-11-18.endive",
          key: "wo_terminal",
          body: {
            amount: "1210",
            currency: "eur",
            "allowed_payment_method_types[0]": "card_present",
            capture_method: "automatic",
          },
        },
      ]);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});

describe("stripeClient's refund binding", () => {
  function refundsStripe(calls: unknown[], create: (args: unknown[]) => Promise<unknown>) {
    const pages: Record<string, { data: unknown[]; has_more: boolean }> = {
      first: {
        data: [{ id: "re_1", status: "succeeded", metadata: { bill_payment_refund_id: "a" } }],
        has_more: true,
      },
      re_1: {
        data: [{ id: "re_2", status: null, metadata: null }],
        has_more: false,
      },
    };
    const listeners = new Set<(event: { idempotency_key?: string }) => void>();
    return {
      on: (_name: string, handler: (event: { idempotency_key?: string }) => void) =>
        listeners.add(handler),
      off: (_name: string, handler: (event: { idempotency_key?: string }) => void) =>
        listeners.delete(handler),
      refunds: {
        create: (...args: unknown[]) => {
          calls.push(["create", ...args]);
          const { idempotencyKey } = args[1] as { idempotencyKey: string };
          for (const listener of listeners) listener({ idempotency_key: idempotencyKey });
          return create(args);
        },
        list: (params: { starting_after?: string }) => {
          calls.push(["list", params]);
          return Promise.resolve(pages[params.starting_after ?? "first"]);
        },
      },
    } as unknown as Stripe;
  }

  it("createRefund sends the exact amount in minor units, the metadata and the key, and returns Stripe's own status", async () => {
    const calls: unknown[] = [];
    const client = stripeClient(
      refundsStripe(calls, () =>
        Promise.resolve({ id: "re_9", status: "requires_action", metadata: { k: "v" } }),
      ),
    );

    const answer = await client.createRefund({
      paymentIntentId: "pi_1",
      amount: decimal("12.34"),
      idempotencyKey: "bpr_x",
      metadata: { bill_payment_refund_id: "x" },
    });

    expect(answer).toEqual({
      ok: true,
      refund: { id: "re_9", status: "requires_action", metadata: { k: "v" } },
    });
    expect(calls).toEqual([
      [
        "create",
        { payment_intent: "pi_1", amount: 1234, metadata: { bill_payment_refund_id: "x" } },
        { idempotencyKey: "bpr_x", maxNetworkRetries: 0 },
      ],
    ]);
  });

  it("createRefund answers Stripe's HTTP status for a refusal, and none for a failure with no status", async () => {
    const refused = stripeClient(
      refundsStripe([], () => Promise.reject(Object.assign(new Error("bad"), { statusCode: 400 }))),
    );
    const lost = stripeClient(refundsStripe([], () => Promise.reject(new Error("socket hang up"))));
    const params = {
      paymentIntentId: "pi_1",
      amount: decimal("1.00"),
      idempotencyKey: "k",
      metadata: {},
    };

    expect(await refused.createRefund(params)).toEqual({ ok: false, httpStatus: 400, attempts: 1 });
    expect(await lost.createRefund(params)).toEqual({ ok: false, httpStatus: null, attempts: 1 });
  });

  it("listRefunds reads every page of the payment intent's refunds", async () => {
    const calls: unknown[] = [];
    const client = stripeClient(refundsStripe(calls, () => Promise.reject(new Error("unused"))));

    expect(await client.listRefunds("pi_7")).toEqual([
      { id: "re_1", status: "succeeded", metadata: { bill_payment_refund_id: "a" } },
      { id: "re_2", status: "unknown", metadata: {} },
    ]);
    expect(calls).toEqual([
      ["list", { payment_intent: "pi_7", limit: 100 }],
      ["list", { payment_intent: "pi_7", limit: 100, starting_after: "re_1" }],
    ]);
  });
});

describe("stripeClient's refund through the Stripe SDK itself", () => {
  async function stripeAnswering(
    answer: (attempt: number, req: IncomingMessage, res: ServerResponse) => void,
  ) {
    const keys: (string | undefined)[] = [];
    const server = createServer((req, res) => {
      keys.push(req.headers["idempotency-key"] as string | undefined);
      req.resume();
      req.on("end", () => answer(keys.length, req, res));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const stripe = new Stripe("sk_test_local", { host: "127.0.0.1", port, protocol: "http" });
    return { client: stripeClient(stripe), keys, close: () => server.close() };
  }
  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const params = {
    paymentIntentId: "pi_1",
    amount: decimal("5.00"),
    idempotencyKey: "bpr_r1",
    metadata: { bill_payment_refund_id: "r1" },
  };

  it.each([401, 403, 409])("preserves HTTP %s without resending the refund", async (status) => {
    const stripe = await stripeAnswering((_n, _req, res) =>
      json(res, status, { error: { type: "invalid_request_error", message: "refused" } }),
    );
    try {
      expect(await stripe.client.createRefund(params)).toEqual({
        ok: false,
        httpStatus: status,
        attempts: 1,
      });
      expect(stripe.keys).toEqual(["bpr_r1"]);
    } finally {
      stripe.close();
    }
  });

  it("reports no HTTP status when the response body is severed", async () => {
    const stripe = await stripeAnswering((_n, _req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.write('{"id":"re_partial",', () => res.destroy());
    });
    try {
      expect(await stripe.client.createRefund(params)).toEqual({
        ok: false,
        httpStatus: null,
        attempts: 1,
      });
      expect(stripe.keys).toEqual(["bpr_r1"]);
    } finally {
      stripe.close();
    }
  });

  it("does not send a refund again after a server error", async () => {
    const stripe = await stripeAnswering((_n, _req, res) =>
      json(res, 503, { error: { type: "api_error", message: "down" } }),
    );
    try {
      expect(await stripe.client.createRefund(params)).toEqual({
        ok: false,
        httpStatus: 503,
        attempts: 1,
      });
      expect(stripe.keys).toEqual(["bpr_r1"]);
    } finally {
      stripe.close();
    }
  });

  it("still sends it again, under the same key, after a closed connection, and hands on that second answer", async () => {
    const stripe = await stripeAnswering((attempt, req, res) => {
      if (attempt === 1) {
        req.socket.destroy();
        return;
      }
      json(res, 429, { error: { type: "invalid_request_error", message: "rate limited" } });
    });
    try {
      expect(await stripe.client.createRefund(params)).toEqual({
        ok: false,
        httpStatus: 429,
        attempts: 2,
      });
      expect(stripe.keys).toEqual(["bpr_r1", "bpr_r1"]);
    } finally {
      stripe.close();
    }
  });
});

describe("Stripe reader refusal details through the real SDK", () => {
  it.each([
    {
      name: "current firmware",
      apiError: { type: "card_error", code: "card_declined", decline_code: "insufficient_funds" },
      lastError: null,
      reason: "insufficient_funds",
      reads: 0,
    },
    {
      name: "older firmware",
      apiError: null,
      lastError: { type: "card_error", code: "card_declined", decline_code: "stolen_card" },
      reason: "stolen_card",
      reads: 1,
    },
    {
      name: "expired card from an older reader",
      apiError: null,
      lastError: { type: "card_error", code: "expired_card", decline_code: null },
      reason: "expired_card",
      reads: 1,
    },
    {
      name: "missing extra details",
      apiError: null,
      lastError: null,
      reason: "card_declined",
      reads: 1,
    },
    {
      name: "unreachable extra details",
      apiError: null,
      lastError: "unreachable",
      reason: "card_declined",
      reads: 1,
    },
  ])(
    "$name keeps the available reason without parsing provider prose",
    async ({ apiError, lastError, reason, reads }) => {
      const paths: string[] = [];
      const server = createServer((req, res) => {
        paths.push(req.url!);
        res.setHeader("content-type", "application/json");
        if (req.url === "/v1/terminal/readers/tmr_reason") {
          res.end(
            JSON.stringify({
              id: "tmr_reason",
              object: "terminal.reader",
              action: {
                status: "failed",
                type: "process_payment_intent",
                failure_code: "card_declined",
                failure_message: "private provider prose must not become a reason code",
                api_error: apiError,
                process_payment_intent: { payment_intent: "pi_reason" },
              },
            }),
          );
        } else if (req.url === "/v1/payment_intents/pi_reason") {
          if (lastError === "unreachable") {
            res.statusCode = 503;
            res.end(
              JSON.stringify({ error: { type: "api_error", message: "temporarily unavailable" } }),
            );
          } else {
            res.end(
              JSON.stringify({
                id: "pi_reason",
                object: "payment_intent",
                status: "requires_payment_method",
                last_payment_error: lastError,
              }),
            );
          }
        } else {
          res.statusCode = 404;
          res.end("{}");
        }
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      try {
        const { port } = server.address() as AddressInfo;
        const client = stripeClient(
          new Stripe("sk_test_local", {
            host: "127.0.0.1",
            port,
            protocol: "http",
            maxNetworkRetries: 0,
          }),
        );
        expect(await client.readerOutcome("tmr_reason")).toEqual({
          status: "failed",
          failureCode: reason,
        });
        expect(paths).toEqual([
          "/v1/terminal/readers/tmr_reason",
          ...Array<string>(reads).fill("/v1/payment_intents/pi_reason"),
        ]);
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        );
      }
    },
  );
});

describe("stripeClient's terminal refund", () => {
  function refundStripe(calls: unknown[], status: string | null): Stripe {
    return {
      refunds: {
        create: (...args: unknown[]) => {
          calls.push(args);
          return Promise.resolve({ id: "re_t", status });
        },
      },
    } as unknown as Stripe;
  }

  it("sends the amount in minor units with the key, and omits the amount when none is given", async () => {
    const calls: unknown[] = [];
    const client = stripeClient(refundStripe(calls, "succeeded"));

    await client.refund({ paymentIntentId: "pi_1", amount: decimal("7.05"), idempotencyKey: "k1" });
    await client.refund({ paymentIntentId: "pi_2", idempotencyKey: "k2" });

    expect(calls).toEqual([
      [{ payment_intent: "pi_1", amount: 705 }, { idempotencyKey: "k1" }],
      [{ payment_intent: "pi_2" }, { idempotencyKey: "k2" }],
    ]);
  });

  it.each([
    ["succeeded", "succeeded"],
    ["pending", "pending"],
    ["requires_action", "failed"],
    ["canceled", "failed"],
    [null, "failed"],
  ])("reports Stripe's %s refund as %s", async (stripeStatus, status) => {
    const client = stripeClient(refundStripe([], stripeStatus));
    expect(await client.refund({ paymentIntentId: "pi_1", idempotencyKey: "k" })).toEqual({
      id: "re_t",
      status,
    });
  });
});

describe("stripeClient's reader outcome", () => {
  function readerStripe(reader: unknown, intent?: unknown): { stripe: Stripe; reads: string[] } {
    const reads: string[] = [];
    const stripe = {
      terminal: { readers: { retrieve: () => Promise.resolve(reader) } },
      paymentIntents: {
        retrieve: (id: string) => {
          reads.push(id);
          return Promise.resolve(intent);
        },
      },
    } as unknown as Stripe;
    return { stripe, reads };
  }

  it.each([
    ["a deleted reader", { id: "tmr", deleted: true }, { status: "in_progress" }],
    [
      "a reader with no action",
      { id: "tmr", action: null },
      { status: "in_progress", noAction: true },
    ],
    [
      "an action in progress",
      { id: "tmr", action: { status: "in_progress" } },
      { status: "in_progress" },
    ],
    ["a succeeded action", { id: "tmr", action: { status: "succeeded" } }, { status: "succeeded" }],
    [
      "a failed action with no reason",
      { id: "tmr", action: { status: "failed" } },
      { status: "failed", failureCode: undefined },
    ],
    [
      "a failed action whose API error has only a code",
      { id: "tmr", action: { status: "failed", api_error: { code: "expired_card" } } },
      { status: "failed", failureCode: "expired_card" },
    ],
  ])("reports %s", async (_name, reader, outcome) => {
    const { stripe, reads } = readerStripe(reader);
    expect(await stripeClient(stripe).readerOutcome("tmr")).toEqual(outcome);
    expect(reads).toEqual([]);
  });

  it("reads a decline reason from an already expanded payment intent without asking Stripe again", async () => {
    const { stripe, reads } = readerStripe({
      id: "tmr",
      action: {
        status: "failed",
        failure_code: "card_declined",
        process_payment_intent: {
          payment_intent: { id: "pi_x", last_payment_error: { code: "incorrect_pin" } },
        },
      },
    });
    expect(await stripeClient(stripe).readerOutcome("tmr")).toEqual({
      status: "failed",
      failureCode: "incorrect_pin",
    });
    expect(reads).toEqual([]);
  });

  it("does not look for a decline reason when the reader names no payment intent", async () => {
    const { stripe, reads } = readerStripe({
      id: "tmr",
      action: { status: "failed", failure_code: "card_declined" },
    });
    expect(await stripeClient(stripe).readerOutcome("tmr")).toEqual({
      status: "failed",
      failureCode: "card_declined",
    });
    expect(reads).toEqual([]);
  });
});
