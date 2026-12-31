import { describe, expect, it, vi } from "vitest";
import { ungroupedItemsBill } from "../../test/bill-pay-fixtures.js";
import { TillApi } from "./client.js";
import type { BillBalance } from "./payments-api.js";
import type {
  ItemPaymentAsk,
  ItemPaymentPreview,
  ItemPaymentRequest,
  ItemPaymentResult,
} from "./item-payment-types.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const balance: BillBalance = {
  workingOrderId: "wo-9",
  revision: 0,
  status: "settled",
  total: "17.50",
  received: "17.50",
  reserved: "0.00",
  outstanding: "0.00",
  overpaid: "0.00",
  tips: "0.00",
  payments: [],
};

describe("TillApi: Pay for items", () => {
  it("previewItemPayment POSTs the picks and payment to the items preview route under the caller's signal", async () => {
    const ask: ItemPaymentAsk = {
      picks: [{ lineId: "line-1", quantity: "1" }, { lineId: "line-2" }],
      method: "cash",
      tendered: "20",
    };
    const preview: ItemPaymentPreview = {
      total: "17.50",
      applied: "17.50",
      tip: "0.00",
      change: "2.50",
      bill: ungroupedItemsBill,
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(preview));
    const signal = new AbortController().signal;

    await expect(
      new TillApi("", fetchStub).previewItemPayment("wo-4", ask, { signal }),
    ).resolves.toEqual(preview);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo-4/item-payments/preview",
      expect.objectContaining({ method: "POST", body: JSON.stringify(ask), signal }),
    );
  });

  it("payForItems POSTs the request under the caller's signal and answers the new bill and its payment", async () => {
    const request: ItemPaymentRequest = {
      submissionId: "sub-1",
      picks: [{ lineId: "line-1" }],
      expectedEdits: [{ billId: "wo-4", editorVersion: 2, draftId: null, draftRevision: null }],
      expectedPartyRevision: 3,
      partyId: "v1",
      method: "card",
      applied: "17.50",
      tip: "0.00",
      externalRef: "OP-9",
      externalProvider: "other",
      shownInvoice: null,
    };
    const answer: ItemPaymentResult = {
      billId: "wo-9",
      payment: {
        outcome: "received",
        payment: {
          id: "pay-1",
          submissionId: "sub-1",
          kind: "share",
          shareOf: 1,
          method: "card",
          entry: "manual",
          applied: "17.50",
          tip: "0.00",
          tendered: null,
          change: null,
          state: "received",
          createdAt: "2026-11-24T20:00:00.000Z",
          receivedAt: "2026-11-24T20:00:00.000Z",
          refunds: [],
        },
        balance,
      },
      sourceBalance: { ...balance, workingOrderId: "wo-4" },
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));
    const signal = new AbortController().signal;

    await expect(
      new TillApi("", fetchStub).payForItems("wo-4", request, { signal }),
    ).resolves.toEqual(answer);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo-4/item-payments",
      expect.objectContaining({ method: "POST", body: JSON.stringify(request), signal }),
    );
  });

  it.each([true, false])(
    "uses the edited tip against the displayed debt with receipt requests allowed %s",
    async (allowed) => {
      const request = {
        submissionId: "sub-7",
        amount: "1.25",
        outstanding: "3.00",
        expectedEdit: null,
        shownInvoice: null,
        receiptLanguage: "ca",
      };
      const result = {
        outcome: "received",
        payment: { submissionId: request.submissionId, fromTip: true },
        balance,
      };
      const fetchStub = vi.fn().mockResolvedValue(jsonResponse(result));
      const signal = new AbortController().signal;
      const api = new TillApi("", fetchStub);
      api.setReceiptCapability(() => allowed);
      await expect(api.useTip("wo-4", request, { signal })).resolves.toEqual(result);
      expect(fetchStub).toHaveBeenCalledWith(
        "/api/working-orders/wo-4/use-tip",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify(allowed ? request : { ...request, noReceiptRequest: true }),
          signal,
        }),
      );
    },
  );

  it("keepOverpaidAsTip POSTs the submission id and the excess staff saw under the caller's signal and answers the balance", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(balance));
    const signal = new AbortController().signal;

    await expect(
      new TillApi("", fetchStub).keepOverpaidAsTip(
        "wo-4",
        "sub-7",
        { overpaid: "5.00" },
        { signal },
      ),
    ).resolves.toEqual(balance);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo-4/overpaid/keep-as-tip",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ submissionId: "sub-7", overpaid: "5.00" }),
        signal,
      }),
    );
  });
});
