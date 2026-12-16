import { describe, expect, it, vi } from "vitest";
import { TillApi } from "./client.js";
import type {
  CloseWithoutPayingRequest,
  CloseWithoutPayingResult,
  CloseWithoutPayingView,
} from "./close-without-paying-types.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const view: CloseWithoutPayingView = {
  ending: "unpaid",
  receipt: {
    number: "S/412",
    issuedAt: "2026-12-09T20:06:00.000Z",
    printedAt: "2026-12-09T20:46:00.000Z",
  },
  served: {
    total: "24.50",
    dishes: [
      { lineId: "l-1", name: "Entrecot", quantity: "1", amount: "22.00", chargeKept: false },
    ],
  },
  sent: { total: "18.00", dishes: [], cancelSlip: true },
  held: { total: "0.00", dishes: [], cancelSlip: false },
  payments: [{ method: "card", amount: "20.00" }],
  paid: "20.00",
  tips: "0.00",
  unpaid: "4.50",
  correctedReceiptPrints: true,
  needs: ["sale.void"],
  refusal: null,
  shown: "shown-1",
};

describe("the Close without paying client", () => {
  it("reads the bill's view from GET /api/bills/:id/close-without-paying", async () => {
    const fetcher = vi.fn().mockImplementation(async () => json(view));
    const signal = new AbortController().signal;

    await expect(
      new TillApi("", fetcher).readCloseWithoutPaying("bill-1", { signal }),
    ).resolves.toEqual(view);
    expect(fetcher.mock.calls[0]![0]).toBe("/api/bills/bill-1/close-without-paying");
    expect(fetcher.mock.calls[0]![1]).toMatchObject({ method: "GET", signal });
  });

  it("POSTs the ending, what was shown and the party's revision, answering state and departures", async () => {
    const answer: CloseWithoutPayingResult = {
      state: "open",
      departures: [
        {
          id: "d-1",
          workingOrderId: "bill-1",
          saleId: "s-1",
          invoiceNumber: "S/412",
          amount: "4.50",
        },
      ],
    };
    const fetcher = vi.fn().mockImplementation(async () => json(answer));
    const request: CloseWithoutPayingRequest = {
      submissionId: "sub-1",
      ending: "unpaid",
      shown: "shown-1",
      expectedPartyRevision: 7,
      expectedEdits: [],
      override: { personId: "manager-1", pin: "1234" },
    };

    await expect(new TillApi("", fetcher).closeWithoutPaying("bill-1", request)).resolves.toEqual(
      answer,
    );
    expect(fetcher.mock.calls[0]![0]).toBe("/api/bills/bill-1/close-without-paying");
    expect(fetcher.mock.calls[0]![1]).toMatchObject({ method: "POST" });
    expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toEqual(request);
  });

  it("sends the bill's own revision for a bill with no table", async () => {
    const fetcher = vi
      .fn()
      .mockImplementation(async () => json({ state: "closed", departures: [] }));
    await new TillApi("", fetcher).closeWithoutPaying("counter-41", {
      submissionId: "sub-2",
      ending: "cancel",
      shown: "shown-2",
      expectedRevision: 3,
      expectedEdits: [],
    });
    expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toEqual({
      submissionId: "sub-2",
      ending: "cancel",
      shown: "shown-2",
      expectedRevision: 3,
      expectedEdits: [],
    });
  });

  it("surfaces a refusal as { code }", async () => {
    const fetcher = vi
      .fn()
      .mockImplementation(async () => json({ error: { code: "bill.changed", params: {} } }, 409));
    await expect(
      new TillApi("", fetcher).closeWithoutPaying("bill-1", {
        submissionId: "sub-3",
        ending: "unpaid",
        shown: "old",
        expectedPartyRevision: 1,
        expectedEdits: [],
      }),
    ).rejects.toMatchObject({ code: "bill.changed", status: 409 });
  });

  it("asks for approvers holding both rights the close of a bill with a receipt needs", async () => {
    const fetcher = vi.fn().mockImplementation(async () => json([]));
    await new TillApi("", fetcher).listApprovers(view.needs.concat("sale.rectify"));
    expect(fetcher.mock.calls[0]![0]).toBe(
      "/api/adjustment-approvers?permission=sale.void&permission=sale.rectify",
    );
  });
});
