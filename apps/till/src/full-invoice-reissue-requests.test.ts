import { describe, expect, it, vi } from "vitest";
import { TillApi } from "./api/client.js";

// What the till sends to make a receipt a full invoice. A change to an expected path or body here
// changes what the server is asked to file, so the pull request making it goes to the owner to land.

const answer = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

describe("make a receipt a full invoice", () => {
  it("previews with POST /api/transactions/:saleId/full-invoice/preview and an empty body", async () => {
    const preview = { number: "T-7", total: "12.50", lines: [], operationDay: "2026-11-30" };
    const fetcher = vi.fn().mockResolvedValue(answer(preview));
    const api = new TillApi("", fetcher);
    expect(await api.previewFullInvoice("sale/1")).toEqual(preview);
    expect(fetcher).toHaveBeenCalledWith("/api/transactions/sale%2F1/full-invoice/preview", {
      method: "POST",
      credentials: "include",
      signal: expect.any(AbortSignal),
      headers: { "content-type": "application/json" },
      body: "{}",
    });
  });

  it("writes with POST /api/transactions/:saleId/full-invoice, the recipient and the delivery", async () => {
    const made = {
      invoiceSaleId: "invoice-1",
      invoiceNumber: "F-1",
      creditSaleId: "credit-1",
      creditNumber: "T-8",
      delivery: null,
    };
    const fetcher = vi.fn().mockResolvedValue(answer(made));
    const api = new TillApi("", fetcher);
    const result = await api.makeFullInvoice("sale/1", {
      recipient: {
        taxId: "B12345678",
        legalName: "Example Company SL",
        address: "1 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
      delivery: { medium: "a4", pagePrinterId: "printer-1" },
    });
    expect(result).toEqual(made);
    expect(fetcher).toHaveBeenCalledWith("/api/transactions/sale%2F1/full-invoice", {
      method: "POST",
      credentials: "include",
      signal: expect.any(AbortSignal),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        recipient: {
          taxId: "B12345678",
          legalName: "Example Company SL",
          address: "1 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
        delivery: { medium: "a4", pagePrinterId: "printer-1" },
      }),
    });
  });

  it("hands the write's signal to the request, leaving the body as it is", async () => {
    const fetcher = vi.fn().mockResolvedValue(answer({}));
    const api = new TillApi("", fetcher);
    const signal = new AbortController().signal;
    await api.makeFullInvoice(
      "sale-1",
      {
        recipient: {
          taxId: "B12345678",
          legalName: "Example Company SL",
          address: "",
          countryCode: "ES",
        },
        delivery: { medium: "receipt" },
        reopened: true,
      },
      { signal },
    );
    expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toMatchObject({ reopened: true });
    expect(fetcher.mock.calls[0]![1]).toMatchObject({ method: "POST", signal });
  });
});
