import { afterEach, describe, expect, it, vi } from "vitest";
import { checkReader } from "./prepare-reader-check.js";
import { sumupClient } from "./sumup-client.js";

const REFERENCE = "db82e48f-669a-4888-8bb9-d5d052a49ebb";
const charge = {
  id: "charge",
  status: "SUCCESSFUL",
  amount: 1,
  currency: "EUR",
  foreign_transaction_id: REFERENCE,
  events: [],
};
const refunded = {
  ...charge,
  events: [
    {
      id: 8,
      event_type: "REFUND",
      status: "REFUNDED",
      amount: 1,
      timestamp: "2026-12-12T12:00:00Z",
    },
  ],
};
const checkoutReply = () =>
  Response.json(
    { data: { checkout_id: "checkout", client_transaction_id: "client" } },
    { status: 201 },
  );
const balanceRefusal = () =>
  Response.json(
    { detail: "Not enough available balance to perform the operation at the moment" },
    { status: 409 },
  );

function setup({
  checkout = checkoutReply,
  lookup = () => Response.json(charge),
  refund = () => Response.json({}, { status: 201 }),
}: {
  checkout?: () => Response;
  lookup?: () => Response;
  refund?: () => Response;
} = {}) {
  const calls: string[] = [];
  const client = sumupClient({
    apiKey: "test-key",
    merchantCode: "MC",
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.pathname === "/v0.1/merchants/MC/readers/rdr_1")
        return Response.json({ id: "rdr_1", status: "paired" });
      if (init?.method === "POST" && url.pathname === "/v0.1/merchants/MC/readers/rdr_1/checkout") {
        calls.push("checkout");
        return checkout();
      }
      if (
        init?.method === "POST" &&
        url.pathname === "/v1.0/merchants/MC/payments/charge/refunds"
      ) {
        calls.push("refund");
        return refund();
      }
      if (
        url.pathname === "/v2.1/merchants/MC/transactions" &&
        url.searchParams.get("foreign_transaction_id") === REFERENCE
      ) {
        calls.push("lookup");
        return lookup();
      }
      throw new Error(`Unexpected SumUp request: ${init?.method} ${url.pathname}`);
    },
  });
  return {
    calls,
    run: (options: Partial<Parameters<typeof checkReader>[1]> = {}) =>
      checkReader(client, {
        providerRef: "rdr_1",
        reference: REFERENCE,
        admitMoney: async () => {},
        ...options,
      }),
  };
}

describe("SumUp Prepare reader check", () => {
  afterEach(() => vi.useRealTimers());

  it("does not ask the reader to charge if the box starts stopping during admission", async () => {
    const stopping = new AbortController();
    const { run, calls } = setup();
    const result = await run({
      stopping: stopping.signal,
      admitMoney: async () => stopping.abort(),
    });
    expect(calls).toEqual([]);
    expect(result).toMatchObject({ charge: "refused", refund: "not_attempted" });
  });

  it("uses the original reference after both write replies are lost", async () => {
    vi.useFakeTimers();
    let lookups = 0;
    let refundSent = false;
    const { run, calls } = setup({
      checkout: () => {
        throw new Error("Checkout reply lost");
      },
      lookup: () =>
        ++lookups === 1
          ? new Response(null, { status: 404 })
          : Response.json(refundSent && lookups > 3 ? refunded : charge),
      refund: () => {
        refundSent = true;
        throw new Error("Refund reply lost");
      },
    });
    const result = run();
    await vi.runAllTimersAsync();
    expect(await result).toEqual({ charge: "confirmed", refund: "confirmed", reference: "charge" });
    expect(calls).toEqual(["checkout", "lookup", "lookup", "refund", "lookup", "lookup"]);
  });

  it("ends an affiliate refusal without trying an unreferenced checkout", async () => {
    const { run, calls } = setup({
      checkout: () => Response.json({ errors: { type: "INVALID_AFFILIATE_KEY" } }, { status: 400 }),
    });
    expect(await run()).toEqual({
      charge: "refused",
      refund: "not_attempted",
      reference: REFERENCE,
    });
    expect(calls).toEqual(["checkout"]);
  });

  it.each([{ amount: 1.01 }, { currency: "GBP" }, { foreign_transaction_id: "another-charge" }])(
    "never refunds a transaction with mismatched facts %j",
    async (mismatch) => {
      vi.useFakeTimers();
      const { run, calls } = setup({ lookup: () => Response.json({ ...charge, ...mismatch }) });
      const result = run();
      await vi.runAllTimersAsync();
      expect(await result).toEqual({
        charge: "not_confirmed",
        refund: "not_attempted",
        reference: REFERENCE,
      });
      expect(calls.filter((call) => call !== "lookup")).toEqual(["checkout"]);
    },
  );

  it("retries a balance refusal after a minute and another clear lookup", async () => {
    vi.useFakeTimers();
    let sends = 0;
    const { run, calls } = setup({
      refund: () => (++sends === 1 ? balanceRefusal() : Response.json({}, { status: 201 })),
      lookup: () => Response.json(sends === 2 ? refunded : charge),
    });
    const result = run();
    await vi.advanceTimersByTimeAsync(59_999);
    expect(calls).toEqual(["checkout", "lookup", "refund"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toEqual({ charge: "confirmed", refund: "confirmed", reference: "charge" });
    expect(calls).toEqual(["checkout", "lookup", "refund", "lookup", "refund", "lookup"]);
  });

  it("does not resend after the balance refusal if the refund history is missing", async () => {
    vi.useFakeTimers();
    let sends = 0;
    const { run, calls } = setup({
      refund: () => {
        sends++;
        return balanceRefusal();
      },
      lookup: () => Response.json(sends ? { ...charge, events: undefined } : charge),
    });
    const result = run();
    await vi.runAllTimersAsync();
    expect(await result).toEqual({
      charge: "confirmed",
      refund: "not_confirmed",
      reference: "charge",
    });
    expect(calls.filter((call) => call === "refund")).toHaveLength(1);
  });

  it("keeps the charge reference when the refund cannot be confirmed", async () => {
    vi.useFakeTimers();
    const { run, calls } = setup({
      refund: () => Response.json({ detail: "Another conflict" }, { status: 409 }),
    });
    const result = run();
    await vi.runAllTimersAsync();
    expect(await result).toEqual({
      charge: "confirmed",
      refund: "not_confirmed",
      reference: "charge",
    });
    expect(calls.filter((call) => call === "refund")).toHaveLength(1);
  });

  it("keeps the confirmed charge when admission closes before the refund", async () => {
    vi.useFakeTimers();
    let allowed = true;
    const { run, calls } = setup({
      lookup: () => {
        allowed = false;
        return Response.json(charge);
      },
    });
    const result = run({
      admitMoney: async () => {
        if (!allowed) throw new Error("Money movement paused");
      },
    });
    await vi.runAllTimersAsync();
    expect(await result).toEqual({
      charge: "confirmed",
      refund: "not_confirmed",
      reference: "charge",
    });
    expect(calls).toEqual(["checkout", "lookup"]);
  });
});
