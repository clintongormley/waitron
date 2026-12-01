import { seedPerson } from "@waitron/db/testing/seed.js";
import { captureAlerts } from "@waitron/payments/test/capture-alerts.js";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { ServerResponse } from "node:http";
import { beforeEach, describe, expect, it } from "vitest";
import Stripe from "stripe";
import { sql } from "drizzle-orm";
import { CORE_MIGRATIONS } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { PAYMENTS_MIGRATIONS, getPaymentByRef } from "@waitron/payments";
import type { RequestReaderStop } from "@waitron/payments";
import { ownsEveryPayment, seedWorkingOrder } from "@waitron/payments/test/seed.js";
import { decimal, deviceOrigin, workingOrderId } from "@waitron/shared";
import { StripeTerminalProvider } from "./provider.js";
import { stripeClient } from "./stripe-client.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, PAYMENTS_MIGRATIONS] });
beforeEach(async () => {
  await seedPerson(suite.db, {
    id: "22222222-2222-4222-8222-222222222222",
    displayName: "Manager",
  });
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("stopping a Stripe reader through the installed HTTP client", () => {
  it.each([
    { name: "cleared action", stop: "requested", state: "failed" },
    { name: "captured intent", stop: "requested", state: "captured", intent: "succeeded" },
    { name: "processing intent", stop: "requested", state: "attempting", intent: "processing" },
    { name: "unreadable intent", stop: "requested", state: "attempting", intent: "unreadable" },
    {
      name: "incomplete capture answer",
      stop: "requested",
      state: "attempting",
      intent: "incomplete",
    },
    { name: "reader polling fails first", stop: "requested", state: "failed", race: true },
    { name: "different intent", stop: "unavailable", state: "failed", otherIntent: true },
    { name: "busy reader", stop: "refused", state: "failed", error: [400, "terminal_reader_busy"] },
    {
      name: "reader timeout",
      stop: "unknown",
      state: "failed",
      error: [400, "terminal_reader_timeout"],
    },
    { name: "HTTP timeout", stop: "unknown", state: "failed", error: [408, "timeout"] },
    { name: "server error", stop: "unknown", state: "failed", error: [500, "internal"] },
    { name: "lost answer", stop: "unknown", state: "failed", lost: true },
  ] as const)("keeps the original payment's outcome after $name", async (scenario) => {
    const sleeping = deferred();
    const wake = deferred();
    const cancelling = deferred();
    const failedRead = deferred();
    const allowStop = deferred();
    let stop: RequestReaderStop | undefined;
    const calls: string[] = [];
    let reads = 0;
    const readerPath = "/v1/terminal/readers/reader_http";
    const intentPath = "/v1/payment_intents/pi_http";
    const answer = (res: ServerResponse, body: unknown, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const server = createServer((req, res) => {
      const call = `${req.method} ${req.url}`;
      calls.push(call);
      req.resume();
      switch (call) {
        case "POST /v1/payment_intents":
          return answer(res, { id: "pi_http" });
        case `POST ${readerPath}/process_payment_intent`:
          return answer(res, { id: "reader_http", action: { status: "in_progress" } });
        case `GET ${readerPath}`: {
          reads++;
          const action = {
            type: "process_payment_intent",
            process_payment_intent: {
              payment_intent: reads === 2 && "otherIntent" in scenario ? "pi_other" : "pi_http",
            },
            ...(reads < 3
              ? { status: "in_progress" }
              : { status: "failed", failure_code: "lost_card" }),
          };
          return answer(res, { id: "reader_http", action });
        }
        case `POST ${readerPath}/cancel_action`: {
          cancelling.resolve();
          if ("lost" in scenario) return req.socket.destroy();
          if (scenario.error !== undefined) {
            const [status, code] = scenario.error;
            return answer(
              res,
              { error: { type: "invalid_request_error", code, message: code } },
              status,
            );
          }
          return void allowStop.promise.then(() =>
            answer(res, { id: "reader_http", action: null }),
          );
        }
        case `GET ${intentPath}`: {
          const status = "intent" in scenario ? scenario.intent : "requires_payment_method";
          if (status === "unreadable")
            return answer(res, { error: { type: "api_error", message: "unavailable" } }, 500);
          return answer(res, {
            id: "pi_http",
            status: status === "incomplete" ? "succeeded" : status,
            amount: 1210,
            amount_received:
              status === "incomplete" ? undefined : status === "succeeded" ? 1210 : 0,
            currency: "eur",
          });
        }
        default:
          return answer(res, { error: { type: "invalid_request_error", message: call } }, 404);
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const sdk = new Stripe("sk_test_local", { host: "127.0.0.1", port, protocol: "http" });
      const client = stripeClient(sdk);
      const read = client.readerOutcome;
      client.readerOutcome = async (...args) => {
        const outcome = await read(...args);
        if (outcome.status === "failed") failedRead.resolve();
        return outcome;
      };
      const provider = new StripeTerminalProvider({
        captureAlerts,
        db: suite.db,
        client,
        poll: {
          maxAttempts: 2,
          intervalMs: 0,
          sleep: () => {
            sleeping.resolve();
            return wake.promise;
          },
        },
      });
      const seeded = await seedWorkingOrder(suite.db);
      const collected = provider.collect({
        origin: deviceOrigin(seeded.deviceId),
        workingOrderId: workingOrderId(seeded.workingOrderId),
        nodeId: seeded.nodeId,
        amount: decimal("12.10"),
        readerRef: "reader_http",
        onReaderCheckout: (requestStop) => {
          stop = requestStop;
        },
      });
      let stops: Promise<unknown> | undefined;
      try {
        await Promise.race([sleeping.promise, collected]);
        expect(stop, "Stripe offers a stop while this collection is at the reader").toBeTypeOf(
          "function",
        );
        if (!("race" in scenario)) allowStop.resolve();
        stops = Promise.all([stop!(), stop!()]);
        if ("race" in scenario) {
          await cancelling.promise;
          wake.resolve();
          await failedRead.promise;
          allowStop.resolve();
        }
        expect(await stops).toEqual([scenario.stop, scenario.stop]);
      } finally {
        wake.resolve();
        allowStop.resolve();
        await stops;
        await collected;
      }
      const result = await collected;
      expect(result.state).toBe(scenario.state);
      expect(result.failureReason).toBe(scenario.stop === "requested" ? undefined : "lost_card");
      expect(await stop!()).toBe("unavailable");
      expect(reads).toBe(scenario.stop === "requested" && !("race" in scenario) ? 2 : 3);
      expect(calls.filter((call) => call === `GET ${intentPath}`)).toHaveLength(
        scenario.stop === "requested" ? 1 : 0,
      );
      const cancels = calls.filter((call) => call === `POST ${readerPath}/cancel_action`);
      if ("lost" in scenario) expect(cancels.length).toBeGreaterThan(0);
      else expect(cancels).toHaveLength(scenario.stop === "unavailable" ? 0 : 1);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});

describe("unknown Stripe payments through the installed HTTP client", () => {
  it.each(["succeeded", "canceled"] as const)(
    "uses the re-read's %s after HTTP refusals",
    async (status) => {
      const calls: string[] = [];
      let cancelled = false;
      const server = createServer((req, res) => {
        calls.push(`${req.method} ${req.url}`);
        req.resume();
        req.on("end", () => {
          let code = 200;
          let body: unknown;
          if (req.url === "/v1/payment_intents" && req.method === "POST") body = { id: "pi_http" };
          else if (req.url === "/v1/terminal/readers/reader_http/process_payment_intent")
            body = { id: "reader_http", action: { status: "in_progress" } };
          else if (req.url === "/v1/payment_intents/pi_http" && req.method === "GET")
            body = {
              id: "pi_http",
              status: cancelled ? status : "requires_payment_method",
              amount: 1210,
              amount_received: cancelled && status === "succeeded" ? 1210 : 0,
              currency: "eur",
            };
          else {
            if (req.url === "/v1/payment_intents/pi_http/cancel") cancelled = true;
            code = req.method === "GET" ? 401 : 400;
            body = { error: { type: "invalid_request_error", message: "refused" } };
          }
          res.writeHead(code, { "content-type": "application/json" });
          res.end(JSON.stringify(body));
        });
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      try {
        const { port } = server.address() as AddressInfo;
        const sdk = new Stripe("sk_test_local", { host: "127.0.0.1", port, protocol: "http" });
        const provider = new StripeTerminalProvider({
          captureAlerts,
          db: suite.db,
          client: stripeClient(sdk),
          poll: { maxAttempts: 1, intervalMs: 0 },
        });
        const seeded = await seedWorkingOrder(suite.db);
        const result = await provider.collect({
          origin: deviceOrigin(seeded.deviceId),
          workingOrderId: workingOrderId(seeded.workingOrderId),
          nodeId: seeded.nodeId,
          amount: decimal("12.10"),
          readerRef: "reader_http",
        });
        expect(result.state).toBe("attempting");
        expect(
          (await getPaymentByRef(suite.db, { provider: "stripe", paymentRef: result.paymentRef }))
            ?.externalRef,
        ).toBe("pi_http");
        const pass = await provider.resolvePending(
          new Date("2026-10-17T00:00:00Z"),
          await ownsEveryPayment(suite.db),
        );
        expect(pass).toEqual({
          nextDueAt: null,
          forwarded: status === "succeeded" ? 1 : 0,
          declined: status === "canceled" ? 1 : 0,
          incidentsRaised: 0,
        });
        expect(
          (await getPaymentByRef(suite.db, { provider: "stripe", paymentRef: result.paymentRef }))
            ?.state,
        ).toBe(status === "succeeded" ? "captured" : "failed");
        expect(
          (
            await suite.db.execute(
              sql`select resolved_by as person_id, resolution_provider_status as provider_status from payments where resolution_outcome is not null`,
            )
          ).rows,
        ).toEqual([{ person_id: null, provider_status: status }]);
        expect(calls).toEqual([
          "POST /v1/payment_intents",
          "POST /v1/terminal/readers/reader_http/process_payment_intent",
          "GET /v1/terminal/readers/reader_http",
          "POST /v1/terminal/readers/reader_http/cancel_action",
          "GET /v1/payment_intents/pi_http",
          "POST /v1/payment_intents/pi_http/cancel",
          "GET /v1/payment_intents/pi_http",
        ]);
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        );
      }
    },
  );
});
