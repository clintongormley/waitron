import { randomUUID } from "node:crypto";
import { putCredential, type KeyRing } from "@waitron/credentials";
import { withTransaction, type Database } from "@waitron/db";
import { cardReaders } from "@waitron/payments";
import { vi } from "vitest";

const LOCAL = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * Answers every `fetch` to another machine in this process: SumUp's reader checkouts succeed, as do
 * refunds of a sale it charged, and a request it does not know gets an empty list. Requests not made
 * through `fetch` are not caught. Undone by `vi.unstubAllGlobals`.
 */
export function standInForSumUp() {
  /** Every request, as `METHOD url`. */
  const asked: string[] = [];
  const charged = new Map<
    string,
    { id: string; amount: number; reference: string; refunds: object[] }
  >();
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (LOCAL.has(url.hostname)) return real(input, init);
    const method = init?.method ?? "GET";
    asked.push(`${method} ${url.origin}${url.pathname}`);
    if (method === "POST" && url.pathname.endsWith("/checkout")) {
      const body = JSON.parse(String(init!.body)) as {
        total_amount: { value: number; minor_unit: number };
        affiliate?: { foreign_transaction_id?: string };
      };
      const client = randomUUID();
      charged.set(client, {
        id: randomUUID(),
        amount: body.total_amount.value / 10 ** body.total_amount.minor_unit,
        reference: body.affiliate?.foreign_transaction_id ?? "",
        refunds: [],
      });
      return Response.json(
        { data: { checkout_id: randomUUID(), client_transaction_id: client } },
        { status: 201 },
      );
    }
    if (method === "POST" && url.pathname.endsWith("/refunds")) {
      const { amount } = JSON.parse(String(init!.body)) as { amount: number };
      const sale = [...charged.values()].find(({ id }) => url.pathname.includes(id));
      sale?.refunds.push({
        id: randomUUID(),
        event_type: "REFUND",
        status: "REFUNDED",
        amount: amount / 100,
        timestamp: new Date().toISOString(),
      });
      return new Response(null, { status: sale ? 201 : 404 });
    }
    if (url.pathname.endsWith("/transactions")) {
      const [client] = url.searchParams.values();
      const found =
        charged.get(client!) ??
        [...charged.values()].find((sale) => sale.id === client || sale.reference === client);
      return found
        ? Response.json({
            id: found.id,
            amount: found.amount,
            currency: "EUR",
            status: "SUCCESSFUL",
            transaction_events: found.refunds,
          })
        : Response.json({}, { status: 404 });
    }
    return Response.json({ items: [], links: [] });
  });
  return {
    asked,
    checkouts: () => asked.filter((request) => /^POST .*\/checkouts?$/.test(request)),
    refunds: () => asked.filter((request) => request.endsWith("/refunds")),
  };
}

/** Connects a SumUp account that does not exist, and makes every reader in `db` one of its own. */
export function connectSumUp(db: Database, ring: KeyRing) {
  return withTransaction(db, async (tx) => {
    await putCredential(tx, ring, {
      personId: null,
      purpose: "payments.sumup",
      value: { apiKey: "not-a-key", merchantCode: "NOTREAL" },
    });
    await tx.update(cardReaders).set({ provider: "sumup" });
  });
}
