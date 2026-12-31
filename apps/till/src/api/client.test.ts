import { stalledBox, stalledRead } from "../../test/stalled-read.js";
import { limited } from "../state/draft-request.js";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { PERSON_HEADER, type Dining } from "@waitron/shared";
import clientSource from "./client.ts?raw";
import {
  SESSION_PERSON_REFUSAL,
  TillApi,
  isNetworkFailure,
  type KitchenNotice,
  wholeBillSendUnanswered,
} from "./client.js";
import type { MyAbsence, MyShift, MySwap } from "./attendance-api.js";
import type { FloorZone, TableState } from "./floor-api.js";
import type { EndMealRequest, EndedMeal } from "./meal-end-types.js";
import type { LateSend } from "./drafts-api.js";
import type {
  AllocationPreview,
  BillBalance,
  BillPaymentAsk,
  BillPaymentRequest,
  BillPaymentResult,
  BillPaymentView,
  BillRefundRequest,
  BillRefundResult,
} from "./payments-api.js";
import type { CurrentOrders, DeviceStationScreen, TabLine } from "./kitchen-api.js";
import type { DeviceIdentity } from "./device-session-api.js";
import { menuOfferToTillProduct, type TillMenuOffer, type ZoneOffers } from "./menu-api.js";
import type { BillEditExpected } from "./order-types.js";
import type { CloseDeferredRequest, CloseDeferredResult } from "./deferred-close-types.js";

/** A stub `fetch` reply: JSON body at the given status, content-type set like the server's. */
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function wholeBillReplies(
  status: "open" | "placed" | "settled",
  outstanding: string,
  payment: object = { outcome: "received", invoice: { invoiceNumber: "A/7" } },
  firstPaymentAnswer?: () => Response,
) {
  const balance = { status, total: outstanding, outstanding, payments: [] };
  const fetchStub = vi
    .fn()
    .mockImplementation(async (_: string, init: RequestInit) =>
      init.method === "GET" ? jsonResponse(balance) : jsonResponse({ balance, ...payment }),
    );
  if (firstPaymentAnswer !== undefined)
    fetchStub
      .mockResolvedValueOnce(jsonResponse(balance))
      .mockImplementationOnce(firstPaymentAnswer);
  return fetchStub;
}

function postedBodies(fetchStub: ReturnType<typeof vi.fn>) {
  return fetchStub.mock.calls.flatMap(([, init]) =>
    init.method === "POST" ? [JSON.parse(init.body)] : [],
  );
}

describe("TillApi", () => {
  it("posts address lookup with the signed-in person and device cookies", async () => {
    const fetchStub = vi.fn(async () => jsonResponse({ available: true }));
    const api = new TillApi("", fetchStub);
    api.namePersonFrom(() => ({ personId: "cashier" }), vi.fn());

    const signal = new AbortController().signal;
    expect(await api.addressLookup({ kind: "available" }, signal)).toEqual({ available: true });
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith(
      "/api/address-lookup",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify({ kind: "available" }),
        signal,
        headers: { "content-type": "application/json", [PERSON_HEADER]: "cashier" },
      }),
    );
  });

  describe("checking the box's time", () => {
    it("asks for a challenge, saying when an administrator asks", async () => {
      const fetchStub = vi
        .fn()
        .mockImplementation(() =>
          Promise.resolve(jsonResponse({ challengeId: "c1", boxAt: "2001-01-02T03:04:00.000Z" })),
        );
      const api = new TillApi("", fetchStub);
      expect(await api.boxClockChallenge()).toEqual({
        challengeId: "c1",
        boxAt: "2001-01-02T03:04:00.000Z",
      });
      const override = { personId: "p-admin", pin: "1234" };
      await api.boxClockChallenge(override);
      expect(fetchStub.mock.calls.map(([path, init]) => [path, init.method, init.body])).toEqual([
        ["/api/box-clock/challenge", "POST", JSON.stringify({})],
        ["/api/box-clock/challenge", "POST", JSON.stringify({ override })],
      ]);
    });

    it("sends the till's own time with the challenge, and an administrator's PIN when given", async () => {
      const answer = { confirmationId: "k1", stepMs: 5, confirmedAt: "2026-10-31T17:00:00.000Z" };
      const fetchStub = vi.fn().mockImplementation(() => Promise.resolve(jsonResponse(answer)));
      const api = new TillApi("", fetchStub);
      expect(await api.boxClockConfirm({ challengeId: "c1", deviceAt: 42 })).toEqual(answer);
      const override = { personId: "p-admin", pin: "1234" };
      await api.boxClockConfirm({ challengeId: "c2", deviceAt: 43, override });
      expect(fetchStub.mock.calls.map(([path, init]) => [path, init.method, init.body])).toEqual([
        ["/api/box-clock/confirm", "POST", JSON.stringify({ challengeId: "c1", deviceAt: 42 })],
        [
          "/api/box-clock/confirm",
          "POST",
          JSON.stringify({ challengeId: "c2", deviceAt: 43, override }),
        ],
      ]);
    });

    it("throws a refusal with its reason", async () => {
      const fetchStub = vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ error: { code: "clock.set_refused", params: { reason: "stale" } } }, 409),
        );
      await expect(
        new TillApi("", fetchStub).boxClockConfirm({ challengeId: "c1", deviceAt: 1 }),
      ).rejects.toEqual({ code: "clock.set_refused", reason: "stale", status: 409 });
    });
  });

  it("carries the captured editing observation when abandoning a table bill", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    const expectedEdit = { billId: "wo-4", editorVersion: 8, draftId: null, draftRevision: null };
    await new TillApi("", fetchStub).abandonWorkingOrder("wo-4", expectedEdit);
    expect(fetchStub).toHaveBeenCalledWith("/api/working-orders/wo-4", {
      signal: expect.any(AbortSignal),
      method: "DELETE",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedEdit }),
    });
  });

  it.each(["open", "presented"] as const)(
    "carries the bill edit observation when paying a %s table bill in full",
    async (state) => {
      const fetchStub = wholeBillReplies(state === "open" ? "open" : "placed", "120.00");
      const api = new TillApi("", fetchStub);
      const expectedEdit = {
        billId: "wo-4",
        editorVersion: 8,
        draftId: null,
        draftRevision: null,
      };
      const tender = { method: "cash" as const, amount: "120.00" };
      if (state === "open")
        await api.recordSale(
          [],
          tender,
          "wo-4",
          undefined,
          undefined,
          undefined,
          undefined,
          expectedEdit,
          "eat_in",
          null,
        );
      else await api.collectOrder("wo-4", tender, undefined, expectedEdit, null);

      const [path, request] = fetchStub.mock.calls[1] ?? fetchStub.mock.calls[0]!;
      expect(path).toBe("/api/working-orders/wo-4/payments");
      expect(JSON.parse(request.body as string)).toEqual({
        shownInvoice: null,
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "120.00",
        applied: "120.00",
        tip: "0.00",
        submissionId: expect.any(String),
        expectedEdit,
        ...(state === "open" ? { dining: "eat_in" } : {}),
      });
    },
  );
  it("allows a background profile setup read to be aborted with its owning scope read", async () => {
    const controller = new AbortController();
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ capabilities: ["take-orders"] }));
    const api = new TillApi("", fetchStub);
    expect(await api.getTill({ signal: controller.signal })).toEqual({
      capabilities: ["take-orders"],
    });
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith("/api/till", {
      method: "GET",
      credentials: "include",
      signal: controller.signal,
    });
  });
  it("posts the displayed file to the box separately from Cloud delivery", async () => {
    const signal = new AbortController().signal;
    const file = { reportId: "report", text: "# Problem report", description: "" };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ reportId: "report", time: 12 }));
    await new TillApi("", fetchStub).saveProblemReport(file, signal);
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith("/api/problem-reports", {
      method: "POST",
      credentials: "include",
      signal,
      body: JSON.stringify(file),
      headers: { "content-type": "application/json" },
    });
  });

  it("returns the problem report preview and passes through its cancellation signal", async () => {
    const signal = new AbortController().signal;
    const preview = {
      available: true,
      id: "preview",
      attachment: '{"version":"1.2.3"}',
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(preview));

    await expect(new TillApi("", fetchStub).previewProblemReport(signal)).resolves.toEqual(preview);
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith("/api/problem-reports/preview", {
      method: "GET",
      credentials: "include",
      signal,
    });
  });

  it.each([
    [undefined, undefined],
    ["Printer jammed", '{"description":"Printer jammed"}'],
  ])("sends the chosen report and optional description (%s)", async (description, body) => {
    const signal = new AbortController().signal;
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ delivery: "queued" }));

    await expect(
      new TillApi("", fetchStub).sendProblemReport("draft/report 1", signal, description),
    ).resolves.toEqual({ delivery: "queued" });
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith(
      "/api/problem-reports/draft%2Freport%201/send",
      {
        method: "POST",
        credentials: "include",
        signal,
        ...(body === undefined ? {} : { body, headers: { "content-type": "application/json" } }),
      },
    );
  });
  it("reads a filed F1 ticket with GET and returns its recorded recipient and amounts", async () => {
    const ticket = {
      invoiceType: "F1",
      invoiceNumber: "FF/7",
      locale: "es-ES",
      issuedAt: "2026-10-05T13:00:00.000Z",
      issuer: { venueName: "Deli SL", nif: "B12345674", domicile: "Main Street 1, Madrid" },
      recipient: {
        legalName: "Customer Ltd",
        taxId: "B87654321",
        countryCode: "ES",
        address: "Main Street 2, Madrid",
      },
      orderLabel: null,
      orderNumber: 7,
      total: "12.10",
      vatBreakdown: [{ rate: "21.00", base: "10.00", tax: "2.10" }],
      lines: [],
      tender: { method: "cash", change: "7.90" },
      qr: "https://example.test/verify/7",
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(ticket));
    expect(await new TillApi("", fetchStub).getFiledTicket("order-7")).toEqual(ticket);
    expect(fetchStub).toHaveBeenCalledWith("/api/sales/order-7", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("requests the paper layout when opening a paid waiting order", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({}));
    await new TillApi("", fetchStub).getFiledTicket("order-7", { receiptPreview: true });
    expect(fetchStub).toHaveBeenCalledWith("/api/sales/order-7?receiptPreview=1", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it.each([
    [404, "working_order.not_found"],
    [401, "session.required"],
  ])("preserves a filed-ticket read refusal (%s)", async (status, code) => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code, params: {} } }, status));
    await expect(new TillApi("", fetchStub).getFiledTicket("order-7")).rejects.toMatchObject({
      code,
      status,
    });
  });

  it("confirms customer handover through an authenticated POST and returns the recorded staff stamp", async () => {
    const status = {
      status: "done",
      jobId: "job-1",
      canRetry: false,
      handover: { personId: "staff-1", confirmedAt: "2026-10-05T13:00:00.000Z" },
    };
    const fetchStub = vi.fn().mockImplementation(() => Promise.resolve(jsonResponse(status)));
    const api = new TillApi("", fetchStub);
    expect(await api.confirmReceiptHandover("order-1")).toEqual(status);
    expect(fetchStub).toHaveBeenCalledWith("/api/sales/order-1/receipt/handover", {
      signal: expect.any(AbortSignal),
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(await api.getReceiptPrintStatus("order-1")).toEqual(status);
  });

  it.each([
    [409, "receipt.not_printed"],
    [401, "session.expired"],
  ])("preserves a handover refusal (%s)", async (status, code) => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code, params: {} } }, status));
    await expect(
      new TillApi("", fetchStub).confirmReceiptHandover("order-1"),
    ).rejects.toMatchObject({ code, status });
  });

  it.each([
    [undefined, "/api/parties/v1/lines/l-1/cancellation"],
    [
      ["l-1", "l-2", "l-3"],
      "/api/parties/v1/lines/l-1/cancellation?lineIds=l-1&lineIds=l-2&lineIds=l-3",
    ],
  ])("A803 portion grouping: reads a cancellation for lineIds %j", async (lineIds, url) => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ revision: 1 }));
    await new TillApi("", fetchStub).getCancellation(
      "v1",
      "l-1",
      lineIds === undefined ? {} : { lineIds },
    );
    expect(fetchStub).toHaveBeenCalledWith(url, expect.objectContaining({ method: "GET" }));
  });

  it("sends an invoice choice under the working order revision", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ revision: 4 }));
    const api = new TillApi("", fetchStub);
    const choice = {
      expectedEdit: null,
      revision: 3,
      invoiceType: "F1" as const,
      recipient: {
        taxId: "B12345674",
        legalName: "Customer Ltd",
        address: "Main Street 2, 28013 Madrid, Madrid, Spain",
        countryCode: "ES",
      },
    };

    const signal = new AbortController().signal;
    expect(await api.setOrderInvoiceChoice("order-1", choice, { signal })).toEqual({
      revision: 4,
    });
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/order-1/invoice-choice",
      expect.objectContaining({
        method: "PUT",
        signal,
        body: JSON.stringify(choice),
      }),
    );
  });

  it.each([["es-ES"], [null]])(
    "saves the order's receipt language %j under its revision",
    async (language) => {
      const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ revision: 4 }));
      const api = new TillApi("", fetchStub);

      expect(
        await api.setOrderReceiptLanguage("order-1", { revision: 3, language, expectedEdit: null }),
      ).toEqual({
        revision: 4,
      });
      expect(fetchStub).toHaveBeenCalledWith(
        "/api/working-orders/order-1/receipt-language",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({ revision: 3, language, expectedEdit: null }),
        }),
      );
    },
  );

  it("reports made-here items to the device that sent the request", async () => {
    const item = {
      lineId: "line-1",
      name: "Lager",
      quantity: "2",
      unitName: null,
      soldInEach: true,
      optionSnapshots: [],
      extras: [],
      note: null,
    };
    let answer!: (response: Response) => void;
    const response = new Promise<Response>((resolve) => (answer = resolve));
    const fetchStub = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ madeHere: [item] }))
      .mockReturnValueOnce(response)
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    const api = new TillApi("", fetchStub);
    const received = vi.fn();
    let deviceId: string | undefined;
    api.onMadeHere(received, () => deviceId);
    await api.getTill();
    deviceId = "first-till";
    const pending = api.getTill();
    deviceId = "second-till";
    answer(jsonResponse({ madeHere: [item] }));
    await pending;
    await api.getTill();
    expect(received).toHaveBeenCalledExactlyOnceWith([item], "first-till");
  });

  it("retries a fresh cash basket as the same single save-and-pay request", async () => {
    const ticket = {
      receiptTrim: { headerSubtitle: "Terrace", email: "terrace@example.com" },
      venueAddress: ["Current Street"],
      receiptSettings: { printAddress: false },
      orderLabel: null,
      orderNumber: 1,
      invoiceNumber: "A/1",
      issuedAt: "2026-08-05T10:00:00.000Z",
      total: "3.00",
      vatBreakdown: [],
      tender: { method: "cash", change: "2.00" },
      qr: "x",
    };
    const fetchStub = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(jsonResponse({ outcome: "received", invoice: ticket }));
    const api = new TillApi("", fetchStub);

    const pay = () =>
      api.recordSale(
        [{ menuItemId: "mi-p", quantity: "2" }],
        { method: "cash", amount: "5.00" },
        "wo1",
        undefined,
        undefined,
        undefined,
        undefined,
        null,
        "eat_in",
        null,
      );

    await expect(pay()).rejects.toThrow(TypeError);
    const result = await pay();
    expect(fetchStub.mock.calls.map(([path]) => path)).toEqual([
      "/api/working-orders/wo1/payments",
      "/api/working-orders/wo1/payments",
    ]);
    expect(fetchStub.mock.calls[0]![1]).toMatchObject({
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
    });
    const [first, retry] = postedBodies(fetchStub);
    expect(first).toEqual({
      shownInvoice: null,
      kind: "share",
      shareOf: 1,
      submissionId: expect.any(String),
      method: "cash",
      tendered: "5.00",
      expectedEdit: null,
      dining: "eat_in",
      basket: { lines: [{ menuItemId: "mi-p", quantity: "2" }] },
    });
    expect(retry).toEqual(first);
    expect(result.tender).toEqual({ method: "cash", change: "2.00" });
    expect(result.invoiceNumber).toBe("A/1");
  });

  it("sends a walk-up full-invoice request with its recipient in the first cash request", async () => {
    const fetchStub = wholeBillReplies("open", "5.00");
    const api = new TillApi("", fetchStub);
    const recipient = {
      taxId: "B12345674",
      legalName: "Customer Ltd",
      address: "Main Street 2, 28013 Madrid",
      countryCode: "ES",
    };

    await api.recordSale(
      [{ menuItemId: "mi-cafe", quantity: "2" }],
      { method: "cash", amount: "5.00" },
      "wo1",
      undefined,
      { invoiceType: "F1", recipient },
      undefined,
      undefined,
      null,
      "eat_in",
      null,
    );

    expect(fetchStub.mock.calls.map(([url]) => url)).toEqual(["/api/working-orders/wo1/payments"]);
    expect(postedBodies(fetchStub)[0].basket).toEqual({
      invoiceType: "F1",
      recipient,
      lines: [{ menuItemId: "mi-cafe", quantity: "2" }],
    });
  });

  it.each([undefined, "declined"] as const)(
    "reports the actual reader submission before both POSTs when retrying an unanswered payment with outcome %s",
    async (simulationOutcome) => {
      const onSubmission = vi.fn();
      const beforePosts: unknown[] = [];
      const fetchStub = vi.fn<typeof fetch>(() => {
        beforePosts.push(onSubmission.mock.lastCall);
        onSubmission.mockClear();
        return Promise.reject(new TypeError("Failed to fetch"));
      });
      const api = new TillApi("", fetchStub);
      const pay = () =>
        api.pay(
          {
            id: "wo1",
            lines: [{ menuItemId: "mi-p", quantity: "2" }],
            expectedEdit: null,
            dining: "eat_in",
            shownInvoice: null,
            simulationOutcome,
          },
          { onSubmission },
        );
      await expect(pay()).rejects.toThrow("Failed to fetch");
      expect(api.pendingSimulationOutcome("wo1")).toBe(simulationOutcome);
      await expect(pay()).rejects.toThrow("Failed to fetch");
      const first = JSON.parse(fetchStub.mock.calls[0]![1]!.body as string) as {
        submissionId: string;
        simulationOutcome?: string;
      };
      expect(first.submissionId).toEqual(expect.any(String));
      expect(first.simulationOutcome).toBe(simulationOutcome);
      expect(beforePosts).toEqual([[first.submissionId], [first.submissionId, true]]);
      expect(fetchStub).toHaveBeenLastCalledWith(
        `/api/working-orders/wo1/payments/${first.submissionId}/check`,
        expect.objectContaining({ method: "POST" }),
      );
    },
  );

  it("sends a walk-up reader payment with its tip and returns the captured ticket", async () => {
    const ticket = {
      orderLabel: null,
      orderNumber: 1,
      invoiceNumber: "A/1",
      issuedAt: "2026-08-06T10:00:00.000Z",
      total: "3.00",
      vatBreakdown: [],
      lines: [{ descriptions: { "es-ES": "Coffee" }, quantity: "2", gross: "3.00" }],
      tender: { method: "cash", change: "0.00" },
      qr: "x",
    };
    const payment = {
      id: "last-card-payment",
      submissionId: "submission",
      kind: "share" as const,
      shareOf: 1,
      method: "card" as const,
      entry: "reader" as const,
      applied: "1.50",
      tip: "0.50",
      tendered: null,
      change: null,
      state: "received" as const,
      createdAt: ticket.issuedAt,
      receivedAt: ticket.issuedAt,
      refunds: [],
    };
    const fetchStub = wholeBillReplies("open", "3.00", {
      outcome: "received",
      invoice: ticket,
      payment,
    });
    const api = new TillApi("", fetchStub);

    const out = await api.pay({
      dining: "eat_in",
      expectedEdit: null,
      id: "wo1",
      lines: [{ menuItemId: "mi-cafe", quantity: "2" }],
      tip: "0.50",
      shownInvoice: null,
    });

    expect(fetchStub.mock.calls.map(([url]) => url)).toEqual(["/api/working-orders/wo1/payments"]);
    expect(postedBodies(fetchStub)).toEqual([
      {
        shownInvoice: null,
        dining: "eat_in",
        expectedEdit: null,
        kind: "share",
        shareOf: 1,
        method: "card",
        entry: "reader",
        addedTip: "0.50",
        submissionId: expect.any(String),
        basket: { lines: [{ menuItemId: "mi-cafe", quantity: "2" }] },
      },
    ]);
    expect(out).toEqual({
      outcome: "captured",
      ticket: { ...ticket, slipPaymentId: payment.id, payment },
    });
  });

  it("sends a walk-up full-invoice request with its recipient in the first card request", async () => {
    const fetchStub = wholeBillReplies("open", "5.00");
    const recipient = {
      taxId: "B12345674",
      legalName: "Customer Ltd",
      address: "Main Street 2, 28013 Madrid",
      countryCode: "ES",
    };

    await new TillApi("", fetchStub).pay({
      dining: "eat_in",
      expectedEdit: null,
      id: "wo-card",
      lines: [{ menuItemId: "mi-cafe", quantity: "2" }],
      invoiceType: "F1",
      recipient,
      shownInvoice: null,
    });

    expect(fetchStub.mock.calls.map(([url]) => url)).toEqual([
      "/api/working-orders/wo-card/payments",
    ]);
    expect(postedBodies(fetchStub)[0].basket).toEqual({
      invoiceType: "F1",
      recipient,
      lines: [{ menuItemId: "mi-cafe", quantity: "2" }],
    });
  });

  it("direct card wire preserves an added tip", async () => {
    const fetchStub = wholeBillReplies("placed", "1.50");
    const api = new TillApi("", fetchStub);
    const tender = {
      method: "card" as const,
      amount: "1.50",
      externalRef: "OP-TIP",
      addedTip: "0.30",
    };
    await api.recordSale(
      [],
      tender,
      "wo-tip",
      undefined,
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
    );
    await api.collectOrder("wo-tip", tender, undefined, null, null);
    const bodies = postedBodies(fetchStub);
    expect(bodies).toEqual([
      {
        shownInvoice: null,
        kind: "share",
        shareOf: 1,
        method: "card",
        entry: "manual",
        externalRef: "OP-TIP",
        addedTip: "0.30",
        submissionId: expect.any(String),
        expectedEdit: null,
        dining: "eat_in",
        basket: { lines: [] },
      },
      {
        shownInvoice: null,
        kind: "share",
        shareOf: 1,
        method: "card",
        entry: "manual",
        externalRef: "OP-TIP",
        addedTip: "0.30",
        applied: "1.50",
        tip: "0.30",
        submissionId: expect.any(String),
        expectedEdit: null,
      },
    ]);
  });

  it("sends the chosen receipt language with a sale, a card payment and a collect", async () => {
    const fetchStub = wholeBillReplies("placed", "5.00");
    const api = new TillApi("", fetchStub);
    const tender = { method: "cash", amount: "5.00" } as const;
    const lines = [{ menuItemId: "mi-cafe", quantity: "1" }];

    await api.recordSale(
      lines,
      tender,
      "wo1",
      undefined,
      undefined,
      "es-ES",
      undefined,
      null,
      "eat_in",
      null,
    );
    await api.pay({
      dining: "eat_in",
      expectedEdit: null,
      id: "wo2",
      lines,
      receiptLanguage: "es-ES",
      shownInvoice: null,
    });
    await api.collectOrder("wo3", tender, "es-ES", null, null);

    const bodies = postedBodies(fetchStub);
    expect(bodies.map((body) => body.receiptLanguage)).toEqual(["es-ES", "es-ES", "es-ES"]);
  });

  it("pay returns a non-captured outcome verbatim, with no ticket (declined — a card terminal has no exceptional/error shape, CLAUDE.md §5)", async () => {
    const fetchStub = wholeBillReplies("open", "3.00", {
      outcome: "declined",
      failureReason: "declined_by_reader",
    });
    const api = new TillApi("", fetchStub);
    const lines = [{ menuItemId: "mi-cafe", quantity: "1" }];

    const out = await api.pay({
      dining: "eat_in",
      expectedEdit: null,
      id: "wo1",
      lines,
      shownInvoice: null,
    });

    expect(out).toEqual({ outcome: "declined", failureReason: "declined_by_reader" });
  });

  it("throws { code } from a 4xx error body (login with a bad PIN)", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ error: { code: "pin.invalid" } }), { status: 401 }),
      );

    await expect(new TillApi("", fetchStub).login("p", "0000")).rejects.toMatchObject({
      code: "pin.invalid",
    });
  });

  it("surfaces the error body's params alongside the code (pin.throttled retryAfterSeconds)", async () => {
    // The lock screen's countdown reads `retryAfterSeconds` off the thrown object.
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ error: { code: "pin.throttled", params: { retryAfterSeconds: 5 } } }),
          { status: 429 },
        ),
      );

    await expect(new TillApi("", fetchStub).login("p", "0000")).rejects.toMatchObject({
      code: "pin.throttled",
      retryAfterSeconds: 5,
    });
  });

  it("keeps the validated code and status even when the body's params carry their own", async () => {
    // A server (buggy or hostile) that puts `code`/`status` keys inside `params` must NOT override
    // either — the lock screen branches on `code`.
    const fetchStub = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "pin.throttled",
            params: { code: null, status: 999, retryAfterSeconds: 5 },
          },
        }),
        { status: 429 },
      ),
    );

    await expect(new TillApi("", fetchStub).login("p", "0000")).rejects.toMatchObject({
      code: "pin.throttled",
      status: 429,
      retryAfterSeconds: 5,
    });
  });

  it("falls back to server.internal when the error body carries no code", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({}, 500));

    await expect(new TillApi("", fetchStub).getTill()).rejects.toMatchObject({
      code: "server.internal",
    });
  });

  it("falls back to server.internal (not a parse error) when the error body is not JSON", async () => {
    // Left unguarded, the SyntaxError `res.json()` throws would reach the caller as a fake network
    // failure.
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        new Response("Bad Gateway", { status: 502, headers: { "content-type": "text/plain" } }),
      );

    await expect(new TillApi("", fetchStub).getTill()).rejects.toMatchObject({
      code: "server.internal",
      status: 502,
    });
  });

  it("falls back to server.internal when the error body is the literal JSON null", async () => {
    // `null` parses cleanly, so a bare try/catch never runs and reading `.error` off it would throw a
    // TypeError.
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(null, 500));

    await expect(new TillApi("", fetchStub).getTill()).rejects.toMatchObject({
      code: "server.internal",
      status: 500,
    });
  });

  it("login POSTs the credentials and returns the person id + their permissions", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ personId: "u1", permissions: ["venue.configure"] }));
    const api = new TillApi("", fetchStub);

    const r = await api.login("u1", "1234");

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/session",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ personId: "u1", pin: "1234" }),
      }),
    );
    expect(r.personId).toBe("u1");
    expect(r.permissions).toEqual(["venue.configure"]);
  });

  it("getTill GETs the boot info with no request body or content-type", async () => {
    const info = {
      locale: "es-ES",
      venueName: "Deli",
      nif: "B12345678",
      orderFlow: "prepay",
      cardProvider: "none",
      tipsEnabled: false,
      tipRates: ["5", "10", "15"],
      formFactor: "pos",
      capabilities: [],
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(info));
    const api = new TillApi("", fetchStub);

    const r = await api.getTill();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/till",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    // A read carries neither a body nor a content-type header.
    const init = fetchStub.mock.calls[0][1] as RequestInit;
    expect(init.body).toBeUndefined();
    expect(init.headers).toBeUndefined();
    expect(r).toEqual(info);
    expect(r.formFactor).toBe("pos");
    expect(r).not.toHaveProperty("canvas");
    expect(r).not.toHaveProperty("receipt");
    expect(r).not.toHaveProperty("venueAddress");
  });

  it("listStaff asks for every colleague, whatever the device's profile admits, when told to", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse([]));

    await new TillApi("", fetchStub).listStaff({ everyone: true });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/staff?everyone=true",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
  });

  it("listStaff GETs the pre-login roster", async () => {
    const roster = [{ personId: "u1", displayName: "Ana" }];
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(roster));

    const r = await new TillApi("", fetchStub).listStaff();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/staff",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual(roster);
  });

  it("openDrawer POSTs an empty body to /api/drawer/open when no override is given", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    await new TillApi("", fetchStub).openDrawer();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/drawer/open",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
  });

  it("openDrawer POSTs { override } carrying the supervisor's personId + PIN when one is given", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    await new TillApi("", fetchStub).openDrawer({ personId: "sup-1", pin: "4321" });

    // The PIN travels ONLY in this authenticated request body — never in the URL or a query string.
    const [url, init] = fetchStub.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/drawer/open");
    expect(url).not.toContain("4321");
    expect(init.body).toBe(JSON.stringify({ override: { personId: "sup-1", pin: "4321" } }));
  });

  it.each([{ drawers: null }, { drawers: [] }, { drawers: [{ id: "bar", name: "Bar" }] }])(
    "keeps automatic and explicit refund drawer choices distinct for %j",
    async ({ drawers }) => {
      const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ drawers }));
      const signal = new AbortController().signal;
      expect(await new TillApi("", fetchStub).refundDrawers({ signal })).toEqual(drawers);
      expect(fetchStub).toHaveBeenCalledWith(
        "/api/refund-drawers",
        expect.objectContaining({ method: "GET", credentials: "include", signal }),
      );
    },
  );

  it("listDrawerAuthorizers GETs the eligible supervisors from /api/drawer/authorizers", async () => {
    const roster = [{ personId: "sup-1", displayName: "Responsable" }];
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(roster));

    const r = await new TillApi("", fetchStub).listDrawerAuthorizers();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/drawer/authorizers",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual(roster);
  });

  it("listRefundAuthorizers GETs who may approve a bill refund from /api/refund-authorizers", async () => {
    const roster = [{ personId: "sup-1", displayName: "Responsable" }];
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(roster));

    const r = await new TillApi("", fetchStub).listRefundAuthorizers();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/refund-authorizers",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual(roster);
  });

  it("listDefaultZoneOffers carries each offer's allergens and menu identity", async () => {
    const offerFields = {
      grossPrice: null,
      pricingUnit: "each" as const,
      available: true,
      image: null,
      color: null,
      description: null,
      placements: [[]],
      kitchenName: null,
      ordering: "public" as const,
      unit: {
        id: "unit-each",
        staffName: "Each",
        staffAbbreviation: "ea",
        name: { en: "Each" },
        abbreviation: { en: "ea" },
        precision: 0,
        hardwareUnit: null,
      },
      diet: null,
      dietOverride: null,
      dietaryDeclarations: [],
      courseId: null,
      offeredModifiers: [],
      variants: [],
    };
    const payload: ZoneOffers = {
      service: {
        open: true,
        zoneOpen: true,
        periodName: null,
        periodOccurrenceKey: null,
        keepOpen: null,
        closedZoneName: null,
      },
      context: {
        dining: null,
        departmentName: "Restaurant",
        zoneId: "counter",
        departmentId: "deli",
        serviceMode: "prepay" as const,
      },
      defaultMenuId: "cat-food",
      menus: [
        { id: "cat-food", name: "Food", isDefault: true },
        { id: "cat-drinks", name: "Drinks", isDefault: false },
      ].map((menu) => ({
        ...menu,
        versionId: `version-${menu.id}`,
        orderable: true,
        endedPeriodName: null,
        audience: "customer" as const,
        structure: { members: [] },
        home: {
          shortcuts: [],
          order: "home_first",
        },
      })),
      offers: [
        {
          ...offerFields,
          id: "offer-p",
          productId: "p",
          name: "Coffee",
          customerName: { en: "Customer coffee" },
          unitPrice: "1.50",
          category: null,
          allergens: {
            milk: {},
            nuts: { kinds: ["almonds" as const] },
          },
          menuId: "cat-drinks",
          menuName: "Drinks",
        },
        {
          ...offerFields,
          id: "offer-q",
          productId: "q",
          name: "Mineral water",
          customerName: { en: "Customer mineral water" },
          unitPrice: "1.20",
          category: "Drinks",
          allergens: null,
          menuId: "cat-drinks",
          menuName: "Drinks",
        },
      ],
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(payload));

    const r = await new TillApi("", fetchStub).listDefaultZoneOffers();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/default-service-zone/offers",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual(payload);
    expect(r.menus).toEqual(payload.menus);
    expect(r.offers[0]!.allergens).toEqual({
      milk: {},
      nuts: { kinds: ["almonds" as const] },
    });
    expect(r.offers[1]!.allergens).toBeNull();
  });

  it("listZoneOffers GETs menu-item identities for the selected service zone, cancellably", async () => {
    const payload = {
      context: {
        departmentName: "Restaurant",
        zoneId: "zone-upstairs",
        departmentId: "restaurant",
        serviceMode: "table_tab",
      },
      defaultMenuId: "drinks",
      menus: [{ id: "drinks", name: "Drinks", isDefault: true }],
      offers: [
        {
          id: "upstairs-negroni",
          menuId: "drinks",
          productId: "negroni",
          grossPrice: "11.00",
          active: true,
          menuName: "Drinks",
          placements: [[]],
          descriptions: { en: "Negroni" },
          pricingUnit: "each" as const,
          category: "Cocktails",
        },
      ],
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(payload));
    const read = new AbortController();

    await expect(
      new TillApi("", fetchStub).listZoneOffers("zone-upstairs", { signal: read.signal }),
    ).resolves.toEqual(payload);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/service-zones/zone-upstairs/offers",
      expect.objectContaining({ method: "GET", credentials: "include", signal: read.signal }),
    );
  });

  it("menuState GETs the zone's live versions and what they hold that cannot be sold, cancellably", async () => {
    const payload = {
      menus: [{ menuId: "lunch", versionId: "version-2" }],
      unavailable: {
        products: ["burger", "bacon"],
        optionLabels: ["label-rare"],
      },
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(payload));
    const read = new AbortController();

    await expect(
      new TillApi("", fetchStub).menuState("zone upstairs", { signal: read.signal }),
    ).resolves.toEqual(payload);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/menu-state?zoneId=zone%20upstairs",
      expect.objectContaining({ method: "GET", credentials: "include", signal: read.signal }),
    );
  });

  it("listDefaultZoneOffers resolves the configured counter zone", async () => {
    const payload = {
      context: {
        departmentName: "Restaurant",
        zoneId: "counter",
        departmentId: "deli",
        serviceMode: "prepay" as const,
      },
      defaultMenuId: "takeaway",
      menus: [{ id: "takeaway", name: "Takeaway", isDefault: true }],
      offers: [],
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(payload));

    await expect(new TillApi("", fetchStub).listDefaultZoneOffers()).resolves.toEqual(payload);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/default-service-zone/offers",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
  });

  it("uses the accepted service zone for a subsequent order", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          context: {
            departmentName: "Restaurant",
            zoneId: "counter",
            departmentId: "deli",
            serviceMode: "prepay",
          },
          defaultMenuId: "takeaway",
          menus: [],
          offers: [],
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ id: "wo-1", orderNumber: 4 }));
    const api = new TillApi("", fetchStub);
    await api.listDefaultZoneOffers();
    api.setServiceZone("counter");

    await api.parkOrder({
      dining: "eat_in",
      id: "wo-1",
      lines: [{ menuItemId: "ham", quantity: "1" }],
    });

    expect(JSON.parse(fetchStub.mock.calls[1]![1]!.body as string)).toEqual({
      dining: "eat_in",
      id: "wo-1",
      lines: [{ menuItemId: "ham", quantity: "1" }],
      zoneId: "counter",
    });
  });

  it("getInvoiceDeliveryOptions names the service zone a bill not saved yet would be saved in", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ printers: [], emailAvailable: false }));
    const api = new TillApi("", fetchStub);
    api.setServiceZone("counter 1");

    await api.getInvoiceDeliveryOptions("wo 1");

    expect(fetchStub.mock.calls[0]![0]).toBe(
      "/api/invoice-delivery-options?orderId=wo%201&zoneId=counter%201",
    );
  });

  it("requests the booking documents separately from the meal at Refund", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ bookingCorrections: {} }));
    await new TillApi("", fetchStub).getInvoiceDeliveryOptions("wo 1", { bookingRefund: true });
    expect(fetchStub.mock.calls[0]![0]).toBe(
      "/api/invoice-delivery-options?orderId=wo%201&refund=booking",
    );
  });

  it("logout DELETEs the session", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));

    await new TillApi("", fetchStub).logout();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/session",
      expect.objectContaining({ method: "DELETE", credentials: "include" }),
    );
  });

  it("prefixes every path with the configured baseUrl", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ locale: "es-ES", venueName: "D", nif: "N", orderFlow: "prepay" }),
      );

    await new TillApi("https://till.example", fetchStub).getTill();

    expect(fetchStub).toHaveBeenCalledWith(
      "https://till.example/api/till",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("defaults baseUrl to '' and fetchImpl to the global fetch", () => {
    // Exercises the constructor's default parameter initializers with no network call.
    expect(() => new TillApi()).not.toThrow();
  });

  it("parkOrder POSTs the client-minted id, lines and label, returning the persisted number", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ id: "wo1", orderNumber: 7 }));
    const api = new TillApi("", fetchStub);

    const r = await api.parkOrder({
      dining: "eat_in",
      id: "wo1",
      lines: [{ menuItemId: "mi-cafe", quantity: "2" }],
      label: "Table 4",
    });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          dining: "eat_in",
          id: "wo1",
          lines: [{ menuItemId: "mi-cafe", quantity: "2" }],
          label: "Table 4",
        }),
      }),
    );
    expect(r).toEqual({ id: "wo1", orderNumber: 7 });
  });

  it("listWorkingOrders GETs the cross-till held list and returns the summaries", async () => {
    const summaries = [
      {
        id: "wo1",
        orderNumber: 7,
        label: "Table 4",
        counts: { ordered: 2, unsent: 0, held: 0, waiting: 0, ready: 0 },
        total: "3.00",
        openedAt: "2026-08-06T10:00:00.000Z",
      },
    ];
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(summaries));

    const r = await new TillApi("", fetchStub).listWorkingOrders();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual(summaries);
  });

  it("retrieveWorkingOrder GETs the addressed order and returns its label + rebuild lines", async () => {
    // The server sends `quantity` as a three-place decimal string ("2.000"); the client passes it
    // through as sent.
    const order = {
      zoneId: null,
      kitchenNote: { scope: { workingOrderId: "wo1" }, note: null, revision: 0, ownerRevision: 0 },
      id: "wo1",
      orderNumber: 7,
      label: "Table 4",
      discounts: [],
      lines: [{ productId: "cafe", quantity: "2.000" }],
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(order));

    const r = await new TillApi("", fetchStub).retrieveWorkingOrder("wo1");

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo1",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual(order);
  });

  it("setWorkingOrderLabel sends the label, revision and editing observation", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ revision: 4 }));
    const api = new TillApi("", fetchStub);
    await expect(
      api.setWorkingOrderLabel("wo1", { expectedEdit: null, label: "Ana", revision: 3 }),
    ).resolves.toEqual({
      revision: 4,
    });
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith("/api/working-orders/wo1/label", {
      signal: expect.any(AbortSignal),
      method: "PUT",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedEdit: null, label: "Ana", revision: 3 }),
    });
  });

  it("updateWorkingOrder PUTs the whole new basket to the addressed order and resolves the revision the server answers", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ revision: 4 }), { status: 200 }));
    const api = new TillApi("", fetchStub);

    await expect(
      api.updateWorkingOrder("wo1", {
        dining: "eat_in",
        expectedEdit: null,
        lines: [{ menuItemId: "mi-cafe", quantity: "3" }],
        label: "Table 5",
        revision: 4,
      }),
    ).resolves.toEqual({ revision: 4 });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo1",
      expect.objectContaining({
        method: "PUT",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          dining: "eat_in",
          expectedEdit: null,
          lines: [{ menuItemId: "mi-cafe", quantity: "3" }],
          label: "Table 5",
          revision: 4,
        }),
      }),
    );
  });

  it("abandonWorkingOrder DELETEs the addressed counter order with no table editor", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    const api = new TillApi("", fetchStub);

    await expect(api.abandonWorkingOrder("wo1", null)).resolves.toBeUndefined();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo1",
      expect.objectContaining({ method: "DELETE", credentials: "include" }),
    );
    const init = fetchStub.mock.calls[0][1] as RequestInit;
    expect(init.body).toBe(JSON.stringify({ expectedEdit: null }));
    expect(init.headers).toEqual({ "content-type": "application/json" });
  });

  it("surfaces the server's { code } when a working-order request 4xxs (retrieve of a closed order)", async () => {
    const fetchStub = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "working_order.not_found" } }), {
        status: 404,
      }),
    );

    await expect(new TillApi("", fetchStub).retrieveWorkingOrder("gone")).rejects.toMatchObject({
      code: "working_order.not_found",
    });
  });

  it("placeOrder POSTs an explicit counter observation, returning the result", async () => {
    const result = { id: "wo1", status: "placed" };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(result));

    const r = await new TillApi("", fetchStub).placeOrder("wo1", null);

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo1/place",
      expect.objectContaining({ method: "POST", credentials: "include" }),
    );
    const init = fetchStub.mock.calls[0]![1] as RequestInit;
    expect(init.body).toBe(JSON.stringify({ expectedEdit: null }));
    expect(init.headers).toEqual({ "content-type": "application/json" });
    expect(r).toEqual(result);
  });

  it("placeOrder surfaces { code } for a non-open order", async () => {
    const fetchStub = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "working_order.not_open" } }), {
        status: 409,
      }),
    );

    await expect(new TillApi("", fetchStub).placeOrder("wo1", null)).rejects.toMatchObject({
      code: "working_order.not_open",
    });
  });

  it("collects a placed bill through its payments and returns the ticket", async () => {
    const ticket = {
      invoiceNumber: "A/1",
      issuedAt: "2026-08-06T10:00:00.000Z",
      total: "1.50",
      vatBreakdown: [],
      tender: { method: "cash", change: "0.00" },
      qr: "x",
    };
    const path = "/api/working-orders/wo1/payments";
    const fetchStub = wholeBillReplies("placed", "1.50", {
      outcome: "received",
      invoice: ticket,
      payment: {
        id: "cash-payment",
        submissionId: "submission",
        kind: "share",
        shareOf: 1,
        method: "cash",
        entry: null,
        applied: "1.50",
        tip: "0.00",
        tendered: "2.00",
        change: "0.50",
        state: "received",
        createdAt: "2026-08-06T10:00:00.000Z",
        receivedAt: "2026-08-06T10:00:00.000Z",
        refunds: [],
      },
    });

    const api = new TillApi("", fetchStub);
    const r = await api.collectOrder(
      "wo1",
      {
        method: "cash",
        amount: "2.00",
      },
      "es-ES",
      null,
      null,
    );

    expect(fetchStub.mock.calls.map(([url, { method }]) => [method, url])).toEqual([
      ["GET", path],
      ["POST", path],
    ]);
    expect(JSON.parse(fetchStub.mock.calls[1]![1].body as string)).toEqual({
      shownInvoice: null,
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "2.00",
      expectedEdit: null,
      receiptLanguage: "es-ES",
      applied: "1.50",
      tip: "0.00",
      submissionId: expect.any(String),
    });
    expect(r).toEqual({
      ...ticket,
      slipPaymentId: "cash-payment",
      payment: expect.objectContaining({
        id: "cash-payment",
        applied: "1.50",
        change: "0.50",
        tendered: "2.00",
      }),
    });
    fetchStub.mockResolvedValueOnce(jsonResponse({ slip: "reader" }));
    expect(await api.printPaymentSlip("wo1", r.slipPaymentId!)).toEqual({ slip: "reader" });
    expect(fetchStub.mock.calls.at(-1)![0]).toBe("/api/working-orders/wo1/payment-slip");
    expect(postedBodies(fetchStub).at(-1)).toEqual({ paymentId: "cash-payment" });
  });

  it.each(["lost", "unreadable"])(
    "resends the original whole-bill request when the reply is %s",
    async (reply) => {
      const ticket = { invoiceNumber: "A/1", tender: { method: "card" } };
      const fetchStub = wholeBillReplies(
        "placed",
        "1.50",
        { outcome: "received", invoice: ticket },
        () => {
          if (reply === "lost") throw new TypeError("Failed to fetch");
          return new Response("{");
        },
      );
      const api = new TillApi("", fetchStub);
      const person = { personId: "signed-in" };
      api.namePersonFrom(() => person, vi.fn());
      const tender = { method: "card", amount: "1.50", externalRef: "operator-17" } as const;

      await expect(api.collectOrder("wo1", tender, "es-ES", null, null)).rejects.toThrow(TypeError);
      await expect(api.collectOrder("wo1", tender, "es-ES", null, null)).resolves.toEqual(ticket);
      expect(fetchStub.mock.calls.map(([url, { method }]) => [method, url])).toEqual([
        ["GET", "/api/working-orders/wo1/payments"],
        ["POST", "/api/working-orders/wo1/payments"],
        ["POST", "/api/working-orders/wo1/payments"],
      ]);
      const body = fetchStub.mock.calls[1]![1].body as string;
      expect(JSON.parse(body)).toMatchObject({ entry: "manual", externalRef: "operator-17" });
      expect(fetchStub.mock.calls[2]![1].body).toBe(body);
    },
  );

  it.each([
    ["cash", { method: "cash", amount: "5.00" }, { method: "cash", tendered: "5.00" }],
    [
      "Other card machine",
      { method: "card", amount: "3.00", externalProvider: "other" },
      { method: "card", entry: "manual", externalProvider: "other" },
    ],
  ] as const)(
    "sends a walk-up %s sale with its basket and leaves slip printing to a later request",
    async (_, tender, wire) => {
      const ticket = { invoiceNumber: "A/1", tender: { method: "cash", change: "0.00" } };
      const lines = [{ menuItemId: "mi-p", quantity: "1" }];
      const fetchStub = vi
        .fn()
        .mockResolvedValue(jsonResponse({ outcome: "received", invoice: ticket }));
      const result = await new TillApi("", fetchStub).recordSale(
        lines,
        tender,
        "wo1",
        undefined,
        undefined,
        undefined,
        undefined,
        null,
        "eat_in",
        null,
      );
      expect(fetchStub.mock.calls.map(([url]) => url)).toEqual([
        "/api/working-orders/wo1/payments",
      ]);
      expect(postedBodies(fetchStub)).toEqual([
        {
          shownInvoice: null,
          kind: "share",
          shareOf: 1,
          submissionId: expect.any(String),
          expectedEdit: null,
          dining: "eat_in",
          ...wire,
          basket: { lines },
        },
      ]);
      expect(result).toEqual(ticket);
    },
  );

  it("puts the service choice inside both fresh Counter payment baskets", async () => {
    const fetchStub = wholeBillReplies("open", "5.00");
    const api = new TillApi("", fetchStub);
    const lines = [{ menuItemId: "toast", quantity: "1" }];
    const closedOrder = { zoneId: "bar", occurrenceKey: "breakfast" };
    await api.recordSale(
      lines,
      { method: "cash", amount: "5.00" },
      "wo1",
      "bar",
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
      undefined,
      undefined,
      undefined,
      undefined,
      closedOrder,
    );
    await api.pay({
      id: "wo2",
      lines,
      zoneId: "bar",
      expectedEdit: null,
      shownInvoice: null,
      closedOrder,
    });
    expect(postedBodies(fetchStub).map((body) => body.basket)).toEqual([
      { lines, zoneId: "bar", closedOrder },
      { lines, zoneId: "bar", closedOrder },
    ]);
  });

  it("keeps the Counter submission when confirming a closure and retrying a lost reply", async () => {
    const ticket = { invoiceNumber: "A/1", tender: { method: "cash" } };
    const fetchStub = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: "service_zone.closed", params: {} } }, 409),
      )
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(jsonResponse({ outcome: "received", invoice: ticket }));
    const api = new TillApi("", fetchStub);
    const pay = (zone?: string) =>
      api.recordSale(
        [{ menuItemId: "mi-p", quantity: "1" }],
        { method: "cash", amount: "5.00" },
        "wo1",
        undefined,
        undefined,
        undefined,
        undefined,
        null,
        "eat_in",
        null,
        zone === undefined ? undefined : { menuIds: ["breakfast"] },
        undefined,
        zone,
      );

    await expect(pay()).rejects.toMatchObject({ code: "service_zone.closed" });
    await expect(pay("terrace")).rejects.toThrow(TypeError);
    await expect(pay()).resolves.toEqual(ticket);

    const [first, confirmed, replay] = postedBodies(fetchStub);
    expect(confirmed).toEqual({
      ...first,
      basket: {
        lines: [{ menuItemId: "mi-p", quantity: "1" }],
        closedZoneId: "terrace",
        lateSend: { menuIds: ["breakfast"] },
      },
    });
    expect(replay).toEqual(confirmed);
  });

  it("sends a new payment, not the unanswered one, when only the agreed stations differ", async () => {
    const fetchStub = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(
        jsonResponse({ outcome: "received", invoice: { invoiceNumber: "A/1" } }),
      );
    const api = new TillApi("", fetchStub);
    const pay = (stationIds: string[]) =>
      api.recordSale(
        [{ menuItemId: "mi-p", quantity: "1" }],
        { method: "cash", amount: "5.00" },
        "wo1",
        undefined,
        undefined,
        undefined,
        undefined,
        null,
        "eat_in",
        null,
        { menuIds: ["lunch"], stationIds },
      );

    await expect(pay(["kitchen"])).rejects.toThrow(TypeError);
    await pay(["kitchen", "bar"]);

    const [unanswered, retried] = postedBodies(fetchStub);
    expect(retried.basket.lateSend).toEqual({ menuIds: ["lunch"], stationIds: ["kitchen", "bar"] });
    expect(retried.submissionId).not.toBe(unanswered.submissionId);
  });

  it("sends the source when collecting with Other card machine", async () => {
    const fetchStub = wholeBillReplies("placed", "1.50");
    await new TillApi("", fetchStub).collectOrder(
      "wo1",
      { method: "card", amount: "1.50", externalProvider: "other" },
      undefined,
      null,
      null,
    );
    expect(postedBodies(fetchStub)[0]).toMatchObject({
      entry: "manual",
      externalProvider: "other",
    });
  });

  it("resends the same whole-bill cash payment after no answer", async () => {
    const fetchStub = wholeBillReplies("placed", "1.50", undefined, () => {
      throw new TypeError("Failed to fetch");
    });
    const api = new TillApi("", fetchStub);
    const cash = { method: "cash", amount: "2.00" } as const;
    await expect(api.collectOrder("wo1", cash, undefined, null, null)).rejects.toThrow(TypeError);
    await api.collectOrder("wo1", cash, undefined, null, null);
    const [first, resent] = postedBodies(fetchStub);
    expect(resent).toEqual(first);
  });

  it.each([
    ["menu.reset_required", false],
    ["server.internal", true],
  ])("after a whole-bill payment refused %s at 500, resends it: %s", async (code, resent) => {
    const fetchStub = wholeBillReplies("placed", "1.50", undefined, () =>
      jsonResponse({ error: { code, params: {} } }, 500),
    );
    const api = new TillApi("", fetchStub);
    const cash = { method: "cash", amount: "2.00" } as const;
    await expect(api.collectOrder("wo1", cash, undefined, null, null)).rejects.toMatchObject({
      code,
      status: 500,
    });
    await api.collectOrder("wo1", cash, undefined, null, null);
    expect(fetchStub.mock.calls.map(([, init]) => init.method)).toEqual(
      resent ? ["GET", "POST", "POST"] : ["GET", "POST", "GET", "POST"],
    );
    const [first, next] = postedBodies(fetchStub);
    expect(next.submissionId === first.submissionId).toBe(resent);
  });

  it.each([
    ["sabadell", false],
    ["bbva", true],
  ])(
    "after a whole-bill payment on bbva got a 500, one on %s reuses it: %s",
    async (machine, same) => {
      const fetchStub = wholeBillReplies("placed", "1.50", undefined, () =>
        jsonResponse({ error: { code: "server.internal", params: {} } }, 500),
      );
      const api = new TillApi("", fetchStub);
      const on = (otherCardMachineId: string) =>
        ({ method: "card", amount: "1.50", otherCardMachineId }) as const;
      await expect(
        api.collectOrder("wo1", on("bbva"), undefined, null, null),
      ).rejects.toMatchObject({
        status: 500,
      });
      await api.collectOrder("wo1", on(machine), undefined, null, null);
      const [first, next] = postedBodies(fetchStub);
      expect(next.otherCardMachineId).toBe(machine);
      expect(next.submissionId === first.submissionId).toBe(same);
    },
  );

  it("looks up a paid bill's ticket after a reload without sending another payment", async () => {
    const ticket = { invoiceNumber: "A/1", tender: { method: "cash", change: "0.50" } };
    const fetchStub = vi
      .fn()
      .mockImplementation(async (url: string) =>
        url === "/api/working-orders/wo1/payments"
          ? jsonResponse({ status: "settled", payments: [] })
          : jsonResponse(ticket),
      );

    await expect(
      new TillApi("", fetchStub).collectOrder(
        "wo1",
        { method: "cash", amount: "2.00" },
        undefined,
        null,
        null,
      ),
    ).resolves.toEqual(ticket);
    expect(fetchStub.mock.calls.map(([url, { method }]) => [method, url])).toEqual([
      ["GET", "/api/working-orders/wo1/payments"],
      ["GET", "/api/sales/wo1"],
    ]);
  });

  it.each([
    { method: "cash", amount: "2.00", owed: "1.50" },
    { method: "card", amount: "1.50", owed: "1.50" },
  ] as const)(
    "refuses a $method payment carrying what was owed once the bill is settled, sending nothing",
    async (tender) => {
      const fetchStub = vi
        .fn()
        .mockImplementation(async () => jsonResponse({ status: "settled", payments: [] }));
      await expect(
        new TillApi("", fetchStub).collectOrder("wo1", tender, undefined, null, null),
      ).rejects.toEqual({ code: "bill.allocation_changed", workingOrderId: "wo1" });
      expect(fetchStub.mock.calls.map(([url, { method }]) => [method, url])).toEqual([
        ["GET", "/api/working-orders/wo1/payments"],
      ]);
    },
  );

  it("refuses a payment carrying what was owed when the bill owes another amount, sending nothing", async () => {
    const fetchStub = wholeBillReplies("placed", "1.00");
    const api = new TillApi("", fetchStub);
    await expect(
      api.collectOrder(
        "wo1",
        { method: "card", amount: "1.50", owed: "1.50" },
        undefined,
        null,
        null,
      ),
    ).rejects.toEqual({ code: "bill.allocation_changed", workingOrderId: "wo1" });
    expect(postedBodies(fetchStub)).toEqual([]);
  });

  it("keeps what was owed out of the payment it sends", async () => {
    const fetchStub = wholeBillReplies("placed", "1.50");
    const api = new TillApi("", fetchStub);
    await api.collectOrder(
      "wo1",
      { method: "card", amount: "1.50", owed: "1.50" },
      undefined,
      null,
      null,
    );
    await api.collectOrder(
      "wo1",
      { method: "cash", amount: "2.00", owed: "1.50" },
      undefined,
      null,
      null,
    );
    for (const body of postedBodies(fetchStub)) {
      expect(body).not.toHaveProperty("owed");
      expect(body.applied).toBe("1.50");
    }
  });

  it("looks up the ticket of a bill an earlier unanswered send of its own may have settled", async () => {
    const ticket = { invoiceNumber: "A/1", tender: { method: "cash", change: "0.50" } };
    const fetchStub = wholeBillReplies("placed", "1.50", undefined, () => {
      throw new TypeError("Failed to fetch");
    });
    const api = new TillApi("", fetchStub);
    await expect(
      api.collectOrder(
        "wo1",
        { method: "cash", amount: "2.00", owed: "1.50" },
        undefined,
        null,
        null,
      ),
    ).rejects.toThrow(TypeError);
    fetchStub.mockImplementation(async (url: string) =>
      url === "/api/working-orders/wo1/payments"
        ? jsonResponse({ status: "settled", payments: [] })
        : jsonResponse(ticket),
    );
    await expect(
      api.collectOrder(
        "wo1",
        { method: "cash", amount: "5.00", owed: "1.50" },
        undefined,
        null,
        null,
      ),
    ).resolves.toEqual(ticket);
    expect(postedBodies(fetchStub)).toHaveLength(1);
  });

  const owedCash = (amount: string) => ({ method: "cash", amount, owed: "1.50" }) as const;
  const changedBill = { code: "bill.allocation_changed", workingOrderId: "wo1" };
  const refusedPayment = (code: string) => () =>
    jsonResponse({ error: { code, params: { workingOrderId: "wo1" } } }, 409);
  const settledBill = (ticket: object) => async (url: string) =>
    url === "/api/working-orders/wo1/payments"
      ? jsonResponse({ status: "settled", payments: [] })
      : jsonResponse(ticket);

  describe.each(["working_order.not_open", "bill.nothing_outstanding"])(
    "a payment carrying what was owed that the box refuses %s",
    (code) => {
      it("is refused as a changed bill, and the next one is a new submission", async () => {
        const fetchStub = wholeBillReplies("placed", "1.50", undefined, refusedPayment(code));
        const api = new TillApi("", fetchStub);
        const send = () => api.collectOrder("wo1", owedCash("2.00"), undefined, null, null);
        await expect(send()).rejects.toEqual(changedBill);
        await send();
        const [first, next] = postedBodies(fetchStub);
        expect(next.submissionId).not.toBe(first.submissionId);
      });

      it("is refused as a changed bill when it is an unanswered one sent again", async () => {
        const fetchStub = wholeBillReplies("placed", "1.50", undefined, () => {
          throw new TypeError("Failed to fetch");
        });
        const api = new TillApi("", fetchStub);
        const send = () => api.collectOrder("wo1", owedCash("2.00"), undefined, null, null);
        await expect(send()).rejects.toThrow(TypeError);
        fetchStub.mockImplementationOnce(async () => refusedPayment(code)());
        await expect(send()).rejects.toEqual(changedBill);
        const [first, resent] = postedBodies(fetchStub);
        expect(resent).toEqual(first);
        expect(fetchStub).toHaveBeenCalledTimes(3);
      });

      it("is refused as a changed bill when it is a reader card", async () => {
        const fetchStub = wholeBillReplies("placed", "1.50", undefined, refusedPayment(code));
        await expect(
          new TillApi("", fetchStub).pay(
            { id: "wo1", lines: [], expectedEdit: null, shownInvoice: null },
            { owed: "1.50" },
          ),
        ).rejects.toEqual(changedBill);
      });
    },
  );

  it("a payment carrying nothing owed keeps the box's refusal of a bill no longer open", async () => {
    const fetchStub = wholeBillReplies(
      "placed",
      "1.50",
      undefined,
      refusedPayment("working_order.not_open"),
    );
    await expect(
      new TillApi("", fetchStub).collectOrder(
        "wo1",
        { method: "cash", amount: "2.00" },
        undefined,
        null,
        null,
      ),
    ).rejects.toMatchObject({ code: "working_order.not_open", status: 409 });
  });

  /** €2 sent with no answer, then €5, which the box refuses because the bill is no longer open. */
  async function otherSendRefused() {
    const fetchStub = wholeBillReplies("placed", "1.50", undefined, () => {
      throw new TypeError("Failed to fetch");
    });
    const api = new TillApi("", fetchStub);
    const send = (amount: string) =>
      api.collectOrder("wo1", owedCash(amount), undefined, null, null);
    await expect(send("2.00")).rejects.toThrow(TypeError);
    const placed = { status: "placed", total: "1.50", outstanding: "1.50", payments: [] };
    fetchStub
      .mockImplementationOnce(async () => jsonResponse(placed))
      .mockImplementationOnce(async () => refusedPayment("working_order.not_open")());
    return { fetchStub, again: () => send("5.00") };
  }

  it("looks up the ticket of a bill the box refuses as settled, which another unanswered send of its own may have settled", async () => {
    const ticket = { invoiceNumber: "A/1", tender: { method: "cash", change: "0.50" } };
    const { fetchStub, again } = await otherSendRefused();
    fetchStub.mockImplementation(settledBill(ticket));

    await expect(again()).resolves.toEqual(ticket);
    expect(postedBodies(fetchStub)).toHaveLength(2);
  });

  it("still looks up that ticket on the next press when reading the bill again got no answer", async () => {
    const ticket = { invoiceNumber: "A/1", tender: { method: "cash", change: "0.50" } };
    const { fetchStub, again } = await otherSendRefused();
    fetchStub.mockImplementation(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(again()).rejects.toThrow(TypeError);

    fetchStub.mockImplementation(settledBill(ticket));
    await expect(again()).resolves.toEqual(ticket);
    expect(postedBodies(fetchStub)).toHaveLength(2);
  });

  it.each([
    ["pressed again", 1],
    ["pressed again, once more with no answer before that", 2],
  ])(
    "looks up the ticket of a settled bill when the payment refused, %s, had replaced another unanswered one that may have settled it",
    async (_how, lost) => {
      const noAnswer = () => {
        throw new TypeError("Failed to fetch");
      };
      const fetchStub = wholeBillReplies("placed", "1.50", undefined, noAnswer);
      const api = new TillApi("", fetchStub);
      const send = (amount: string) =>
        api.collectOrder("wo1", owedCash(amount), undefined, null, null);
      await expect(send("2.00")).rejects.toThrow(TypeError);
      const placed = { status: "placed", total: "1.50", outstanding: "1.50", payments: [] };
      fetchStub.mockImplementationOnce(async () => jsonResponse(placed));
      for (let sends = 0; sends < lost; sends++) {
        fetchStub.mockImplementationOnce(noAnswer);
        await expect(send("5.00")).rejects.toThrow(TypeError);
      }
      const ticket = { invoiceNumber: "A/1", tender: { method: "cash", change: "0.50" } };
      fetchStub
        .mockImplementationOnce(async () => refusedPayment("working_order.not_open")())
        .mockImplementation(settledBill(ticket));

      await expect(send("5.00")).resolves.toEqual(ticket);
      const [first, ...replacing] = postedBodies(fetchStub);
      expect(replacing).toHaveLength(lost + 1);
      for (const resent of replacing) expect(resent).toEqual(replacing[0]);
      expect(replacing[0].submissionId).not.toBe(first.submissionId);
    },
  );

  it("refuses as a changed bill one that another unanswered send of its own did not settle", async () => {
    const { fetchStub, again } = await otherSendRefused();
    fetchStub.mockImplementation(async () => jsonResponse({ status: "abandoned", payments: [] }));

    await expect(again()).rejects.toEqual(changedBill);
  });

  it("sends a new payment once the unanswered one is dropped, and not when another is named", async () => {
    const fetchStub = wholeBillReplies("placed", "1.50", undefined, () => {
      throw new TypeError("Failed to fetch");
    });
    fetchStub.mockImplementation(async (_: string, init: RequestInit) =>
      jsonResponse(
        init.method === "GET"
          ? { status: "placed", total: "1.50", outstanding: "1.50", payments: [] }
          : { outcome: "pending", payment: { state: "pending" } },
      ),
    );
    const api = new TillApi("", fetchStub);
    const card = { method: "card", amount: "1.50" } as const;
    const send = () => api.collectOrder("wo1", card, undefined, null, null).catch(() => undefined);
    const ids = () => postedBodies(fetchStub).map(({ submissionId }) => submissionId as string);
    await send();

    api.dropWholeBill("wo1", "another");
    await send();
    expect(ids()[1]).toBe(ids()[0]);

    api.dropWholeBill("wo1", ids()[0]!);
    await send();
    expect(ids()).toHaveLength(3);
    expect(ids()[2]).not.toBe(ids()[0]);
  });

  it.each(["tender", "sign-in"])(
    "reads again before paying after the %s changes",
    async (change) => {
      const fetchStub = wholeBillReplies("placed", "1.50", undefined, () => {
        throw new TypeError("Failed to fetch");
      });
      const api = new TillApi("", fetchStub);
      let person = { personId: "first" };
      api.namePersonFrom(() => person, vi.fn());
      const cash = { method: "cash", amount: "2.00" } as const;
      await expect(api.collectOrder("wo1", cash, undefined, null, null)).rejects.toThrow(TypeError);

      if (change === "sign-in") {
        person = { personId: "second" };
        await api.collectOrder("wo1", cash, undefined, null, null);
      } else
        await api.pay({
          id: "wo1",
          lines: [],
          expectedEdit: null,
          dining: "eat_in",
          shownInvoice: null,
        });
      const requests = fetchStub.mock.calls.map(([, init]) => init);
      expect(requests.map(({ method }) => method)).toEqual(["GET", "POST", "GET", "POST"]);
      const [first, next] = postedBodies(fetchStub);
      expect(next.submissionId).not.toBe(first.submissionId);
      expect(next.method).toBe(change === "sign-in" ? "cash" : "card");
    },
  );

  it("does not post a payment using a new sign-in after reading the bill under the old one", async () => {
    let person = { personId: "first" };
    const fetchStub = vi.fn().mockImplementation(async (_: string, init: RequestInit) => {
      person = { personId: "second" };
      return init.method === "GET"
        ? jsonResponse({ status: "placed", total: "1.50", outstanding: "1.50", payments: [] })
        : jsonResponse({ outcome: "received", invoice: { invoiceNumber: "A/7" } });
    });
    const api = new TillApi("", fetchStub);
    api.namePersonFrom(() => person, vi.fn());

    await expect(
      api.collectOrder("wo1", { method: "cash", amount: "2.00" }, undefined, null, null),
    ).rejects.toMatchObject({ code: SESSION_PERSON_REFUSAL });
    expect(fetchStub.mock.calls.map(([, init]) => init.method)).toEqual(["GET"]);
  });

  it("takes a placed bill's reader payment and shows the balance after a short capture", async () => {
    const balance = {
      status: "placed",
      total: "10.00",
      outstanding: "3.00",
      payments: [],
      captureWarning: { requestedAmount: "10.00", reportedAmount: "7.00" },
    };
    const path = "/api/working-orders/wo1/payments";
    const fetchStub = wholeBillReplies("placed", "10.00", {
      outcome: "received",
      balance,
    });
    const api = new TillApi("", fetchStub);

    const out = await api.pay({
      id: "wo1",
      lines: [],
      expectedEdit: null,
      dining: "takeaway",
      readerId: "r2",
      shownInvoice: null,
    });

    expect(fetchStub.mock.calls.map(([url, { method }]) => [method, url])).toEqual([
      ["GET", path],
      ["POST", path],
    ]);
    expect(JSON.parse(fetchStub.mock.calls[1]![1].body as string)).toEqual({
      shownInvoice: null,
      kind: "share",
      shareOf: 1,
      method: "card",
      entry: "reader",
      readerId: "r2",
      expectedEdit: null,
      dining: "takeaway",
      applied: "10.00",
      tip: "0.00",
      submissionId: expect.any(String),
    });
    expect(out).toEqual({
      outcome: "partial",
      balance,
      captureWarning: balance.captureWarning,
    });
  });

  it.each([
    ["owes another amount", { status: "placed", outstanding: "4.00" }],
    ["is no longer placed", { status: "open", outstanding: "10.00" }],
  ])("sends no new reader payment carrying what Pay showed when the bill %s", async (_, read) => {
    const balance = { total: "10.00", payments: [], ...read };
    const fetchStub = vi.fn<typeof fetch>(async () => jsonResponse(balance));
    const api = new TillApi("", fetchStub);
    const req: Parameters<TillApi["pay"]>[0] = {
      id: "wo1",
      lines: [],
      expectedEdit: null,
      readerId: "r2",
      shownInvoice: null,
    };

    await expect(api.pay(req, { owed: "10.00" })).rejects.toEqual({
      code: "bill.allocation_changed",
      workingOrderId: "wo1",
    });
    expect(fetchStub.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual(["GET"]);
  });

  it.each([
    [new TypeError("Failed to fetch"), true],
    [{ code: "server.internal", status: 500 }, true],
    [{ status: 502 }, true],
    [{ code: "menu.reset_required", status: 500 }, false],
    [{ code: "bill.allocation_changed", status: 409 }, false],
    [null, false],
  ])("wholeBillSendUnanswered(%j) is %s", (error, unanswered) => {
    expect(wholeBillSendUnanswered(error)).toBe(unanswered);
  });

  it("checks a lost direct Counter charge even after changing reader and tip", async () => {
    const fetchStub = wholeBillReplies("placed", "10.00", undefined, () => {
      throw new TypeError("Failed to fetch");
    });
    const api = new TillApi("", fetchStub);
    const req = { id: "wo1", lines: [], expectedEdit: null, shownInvoice: null };
    const options = { directCounter: true as const, owed: "10.00" };
    await expect(api.pay(req, options)).rejects.toThrow(TypeError);
    const { submissionId } = postedBodies(fetchStub)[0];
    const check = vi.spyOn(api, "checkBillReaderPayment").mockResolvedValue(undefined);
    await expect(api.pay({ ...req, tip: "1.00", readerId: "other" }, options)).resolves.toEqual({
      outcome: "timeout",
      pending: true,
    });
    expect(check).toHaveBeenCalledExactlyOnceWith("wo1", submissionId);
    expect(postedBodies(fetchStub)).toHaveLength(1);
  });

  it("starts a fresh payment after a lookup confirms the reader failed", async () => {
    const fetchStub = wholeBillReplies("placed", "10.00", undefined, () => {
      throw new TypeError("Failed to fetch");
    });
    const api = new TillApi("", fetchStub);
    const pay = () => api.pay({ id: "wo1", lines: [], expectedEdit: null, shownInvoice: null });
    await expect(pay()).rejects.toThrow(TypeError);
    const { submissionId } = postedBodies(fetchStub)[0];
    fetchStub
      .mockResolvedValueOnce(jsonResponse({ outcome: "failed", billId: "wo1" }))
      .mockResolvedValueOnce(
        jsonResponse({ status: "placed", payments: [{ submissionId, state: "failed" }] }),
      );
    expect(await pay()).toMatchObject({ outcome: "declined" });
    await pay();
    expect(fetchStub.mock.calls.map(([, request]) => request.method)).toEqual([
      "GET",
      "POST",
      "POST",
      "GET",
      "GET",
      "POST",
    ]);
    expect(fetchStub.mock.calls[5]![0]).toBe("/api/working-orders/wo1/payments");
    expect(JSON.parse(fetchStub.mock.calls[5]![1].body).submissionId).not.toBe(submissionId);
  });

  it("checks a lost reader request until the box finds it, then reads the settled ticket", async () => {
    const ticket = { invoiceNumber: "A/7" };
    const fetchStub = wholeBillReplies("placed", "10.00", undefined, () => {
      throw new TypeError("Failed to fetch");
    });
    const api = new TillApi("", fetchStub);
    const pay = () => api.pay({ id: "wo1", lines: [], expectedEdit: null, shownInvoice: null });
    await expect(pay()).rejects.toThrow(TypeError);
    const { submissionId } = postedBodies(fetchStub)[0];
    const payment = { id: "card", submissionId, state: "received" };
    fetchStub
      .mockResolvedValueOnce(jsonResponse({ outcome: "unknown" }))
      .mockResolvedValueOnce(jsonResponse({ outcome: "received", billId: "wo1" }))
      .mockResolvedValueOnce(
        jsonResponse({ workingOrderId: "wo1", status: "settled", payments: [payment] }),
      )
      .mockResolvedValueOnce(jsonResponse(ticket));
    expect(await pay()).toEqual({ outcome: "timeout", pending: true });
    expect(await pay()).toEqual({
      outcome: "captured",
      ticket: { ...ticket, payment, slipPaymentId: "card" },
    });
    const check = [`/api/working-orders/wo1/payments/${submissionId}/check`, "POST", undefined];
    expect(
      fetchStub.mock.calls.slice(2).map(([url, init]) => [url, init.method, init.body]),
    ).toEqual([
      check,
      check,
      ["/api/working-orders/wo1/payments", "GET", undefined],
      ["/api/sales/wo1", "GET", undefined],
    ]);
  });

  it("refuses to show a card as this bill's receipt when other payments had settled it", async () => {
    const balance = { status: "settled", total: "10.00", outstanding: "0.00", payments: [] };
    const fetchStub = wholeBillReplies("placed", "10.00", { outcome: "settled", balance });
    const paid = new TillApi("", fetchStub).pay({
      ...{ id: "wo1", lines: [], expectedEdit: null, dining: "eat_in", shownInvoice: null },
    });
    await expect(paid).rejects.toEqual({ code: "bill.payments_received", workingOrderId: "wo1" });
  });

  it("checks the first reader submission even when the bill now owes another amount", async () => {
    let balance = { status: "placed", total: "10.00", outstanding: "10.00", payments: [] };
    const fetchStub = vi.fn<typeof fetch>(async (_, init) =>
      jsonResponse(init?.method === "GET" ? balance : { outcome: "timeout", balance }),
    );
    const api = new TillApi("", fetchStub);
    const ana = { personId: "ana" };
    api.namePersonFrom(() => ana, vi.fn());
    const req: Parameters<TillApi["pay"]>[0] = {
      id: "wo1",
      lines: [],
      expectedEdit: null,
      dining: "eat_in",
      readerId: "r2",
      shownInvoice: null,
    };
    const submissions: string[] = [];
    const onSubmission = (id: string) => submissions.push(id);

    expect(await api.pay(req, { owed: "10.00", onSubmission })).toEqual({ outcome: "timeout" });
    const [first] = postedBodies(fetchStub);
    balance = { ...balance, outstanding: "4.00" };
    fetchStub.mockResolvedValueOnce(jsonResponse({ outcome: "unknown", billId: "wo1" }));
    expect(await api.pay(req, { owed: "10.00", onSubmission })).toEqual({
      outcome: "timeout",
      pending: true,
    });
    expect(fetchStub.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      ["/api/working-orders/wo1/payments", "GET"],
      ["/api/working-orders/wo1/payments", "POST"],
      [`/api/working-orders/wo1/payments/${first.submissionId}/check`, "POST"],
      ["/api/working-orders/wo1/payments", "GET"],
    ]);
    expect(submissions).toEqual([first.submissionId, first.submissionId]);
  });

  it.each([
    [undefined, "eat_in", true],
    ["eat_in", undefined, true],
    ["eat_in", "takeaway", false],
  ] as const)(
    "a placed bill's reader payment for dining %s left unanswered, pressed again for dining %s, checks the first submission: %s",
    async (sent, pressed, same) => {
      const fetchStub = wholeBillReplies("placed", "10.00", undefined, () => {
        throw new TypeError("Failed to fetch");
      });
      const api = new TillApi("", fetchStub);
      const pay = (dining: Dining | undefined) =>
        api.pay(
          {
            id: "wo1",
            lines: [],
            expectedEdit: null,
            readerId: "r2",
            shownInvoice: null,
            ...(dining === undefined ? {} : { dining }),
          },
          { owed: "10.00" },
        );

      await expect(pay(sent)).rejects.toThrow(TypeError);
      const [first] = postedBodies(fetchStub);
      if (same) fetchStub.mockResolvedValueOnce(jsonResponse({ outcome: "unknown" }));
      await pay(pressed);
      expect(fetchStub.mock.calls.map(([, init]) => init.method)).toEqual(
        same ? ["GET", "POST", "POST"] : ["GET", "POST", "GET", "POST"],
      );
      if (same)
        expect(fetchStub.mock.calls[2]![0]).toBe(
          `/api/working-orders/wo1/payments/${first.submissionId}/check`,
        );
      else expect(postedBodies(fetchStub)[1].submissionId).not.toBe(first.submissionId);
    },
  );

  it("a placed bill's check from a window naming no dining keeps the original dining", async () => {
    const fetchStub = wholeBillReplies("placed", "10.00");
    const lost = () => Promise.reject(new TypeError("Failed to fetch"));
    const balance = { status: "placed", total: "10.00", outstanding: "10.00", payments: [] };
    fetchStub
      .mockResolvedValueOnce(jsonResponse(balance))
      .mockImplementationOnce(lost)
      .mockImplementationOnce(lost);
    const api = new TillApi("", fetchStub);
    const pay = (dining?: Dining) =>
      api.pay(
        { id: "wo1", lines: [], expectedEdit: null, shownInvoice: null, dining },
        { owed: "10.00" },
      );

    await expect(pay("eat_in")).rejects.toThrow(TypeError);
    await expect(pay()).rejects.toThrow(TypeError);
    await pay("takeaway");

    const first = JSON.parse(fetchStub.mock.calls[1]![1].body as string) as {
      submissionId: string;
    };
    expect(fetchStub.mock.calls[2]![0]).toBe(
      `/api/working-orders/wo1/payments/${first.submissionId}/check`,
    );
    const next = JSON.parse(fetchStub.mock.calls[4]![1].body as string) as {
      submissionId: string;
      dining: string;
    };
    expect(next.dining).toBe("takeaway");
    expect(next.submissionId).not.toBe(first.submissionId);
  });

  it.each([
    ["eat_in", undefined],
    [undefined, "eat_in"],
  ] as const)(
    "a Counter sale left unanswered for dining %s is not resent for dining %s",
    async (sent, pressed) => {
      const fetchStub = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(
          jsonResponse({ outcome: "received", balance: {}, invoice: { invoiceNumber: "A/1" } }),
        );
      const api = new TillApi("", fetchStub);
      const pay = (dining: Dining | undefined) =>
        api.pay({
          id: "wo1",
          lines: [{ menuItemId: "mi-p", quantity: "1" }],
          expectedEdit: null,
          shownInvoice: null,
          dining,
        });

      await expect(pay(sent)).rejects.toThrow(TypeError);
      await pay(pressed);

      const [first, next] = postedBodies(fetchStub);
      expect(next.dining).toBe(pressed);
      expect(next.submissionId).not.toBe(first.submissionId);
    },
  );

  it("answers a Counter sale's card checked again after no answer, under its first submission, as still pending when the box says so", async () => {
    const balance = { status: "open", total: "4.00", outstanding: "4.00", payments: [] };
    const answers = [{ outcome: "timeout", balance }, { outcome: "unknown" }];
    const fetchStub = vi.fn<typeof fetch>(async () => jsonResponse(answers.shift()));
    const api = new TillApi("", fetchStub);
    const req: Parameters<TillApi["pay"]>[0] = {
      id: "wo1",
      lines: [{ menuItemId: "mi-cafe", quantity: "2" }],
      expectedEdit: null,
      dining: "eat_in",
      readerId: "r2",
      shownInvoice: null,
    };

    expect(await api.pay(req)).toEqual({ outcome: "timeout" });
    expect(await api.pay(req)).toEqual({ outcome: "timeout", pending: true });

    expect(fetchStub.mock.calls[1]![0]).toMatch(/payments\/[^/]+\/check$/);
    expect(fetchStub).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{ outcome: "pending" }, { outcome: "timeout", pending: true }],
    [{ outcome: "timeout" }, { outcome: "timeout" }],
    [{ outcome: "failed" }, { outcome: "declined" }],
    [{ outcome: "network_unavailable" }, { outcome: "network_unavailable" }],
    [
      { outcome: "declined", failureReason: "lost_card" },
      { outcome: "declined", failureReason: "lost_card" },
    ],
  ])("presents reader result %j on a placed bill", async (reply, outcome) => {
    const fetchStub = wholeBillReplies("placed", "10.00", reply);
    await expect(
      new TillApi("", fetchStub).pay({
        id: "wo1",
        lines: [],
        expectedEdit: null,
        dining: "eat_in",
        shownInvoice: null,
      }),
    ).resolves.toEqual(outcome);
  });

  it.each([
    ["failed", "declined"],
    ["declined", "declined"],
    ["network_unavailable", "network_unavailable"],
  ])(
    "says of a card the box answers as %s that the bill owes another amount than Pay sent, only when it does",
    async (reply, outcome) => {
      const pay = (outstanding: string) =>
        new TillApi(
          "",
          wholeBillReplies("placed", "10.00", {
            outcome: reply,
            balance: { status: "placed", total: "10.00", outstanding, payments: [] },
          }),
        ).pay(
          { id: "wo1", lines: [], expectedEdit: null, dining: "eat_in", shownInvoice: null },
          { owed: "10.00" },
        );
      expect(await pay("10.00")).toEqual({ outcome });
      expect(await pay("4.00")).toEqual({ outcome, owedChanged: true });
    },
  );

  it("closes a zero-value bill through the zero payment", async () => {
    const invoice = { invoiceNumber: "A/8", total: "0.00" };
    const fetchStub = wholeBillReplies("placed", "0.00", { outcome: "settled", invoice });
    await expect(
      new TillApi("", fetchStub).collectOrder(
        "wo1",
        { method: "cash", amount: "0.00" },
        undefined,
        null,
        null,
      ),
    ).resolves.toEqual(invoice);
    expect(postedBodies(fetchStub)).toEqual([
      expect.objectContaining({
        kind: "contribution",
        amount: "0.00",
        applied: "0.00",
        tip: "0.00",
      }),
    ]);
  });

  it.each([
    [
      "Collect in cash",
      (api: TillApi) =>
        api.collectOrder("wo1", { method: "cash", amount: "10.00" }, undefined, null, null),
    ],
    [
      "Collect on a typed card",
      (api: TillApi) =>
        api.collectOrder("wo1", { method: "card", amount: "10.00" }, undefined, null, null),
    ],
    [
      "the reader",
      (api: TillApi) =>
        api.pay({ id: "wo1", lines: [], expectedEdit: null, dining: "eat_in", shownInvoice: null }),
    ],
  ])("names the order's revision when %s pays 0.00, and not otherwise", async (_, pay) => {
    const invoice = { invoiceNumber: "A/8", total: "0.00" };
    const posted = async (total: string) => {
      const balance = { status: "placed", revision: 7, total, outstanding: total, payments: [] };
      const fetchStub = vi.fn<typeof fetch>(async (_url, init) =>
        jsonResponse(init!.method === "GET" ? balance : { outcome: "settled", balance, invoice }),
      );
      await pay(new TillApi("", fetchStub));
      return postedBodies(fetchStub);
    };

    expect(await posted("0.00")).toEqual([
      expect.objectContaining({ kind: "contribution", amount: "0.00", revision: 7 }),
    ]);
    expect(await posted("10.00")).toEqual([
      expect.not.objectContaining({ revision: expect.anything() }),
    ]);
  });

  it("closes a Counter order at the revision its screen showed", async () => {
    const balance = {
      status: "open",
      revision: 8,
      total: "0.00",
      outstanding: "0.00",
      payments: [],
    };
    const fetchStub = vi.fn<typeof fetch>(async (_url, init) =>
      jsonResponse(init!.method === "GET" ? balance : { outcome: "settled", balance, invoice: {} }),
    );
    const tender = {
      method: "cash",
      expectedEdit: null,
      dining: "eat_in",
      shownInvoice: null,
    } as const;
    const api = new TillApi("", fetchStub);
    await api.closeZeroBill("wo1", { ...tender, revision: 7 });
    await api.closeZeroBill("wo1", tender);
    const [seen, unnamed] = postedBodies(fetchStub);
    expect(seen).toMatchObject({ amount: "0.00", revision: 7 });
    expect(unnamed).not.toHaveProperty("revision");
  });

  it.each([
    [{ sent: true }, "placed", "open", "working_order.not_placed"],
    [{ sent: false }, "open", "placed", "working_order.not_open"],
    [{}, "open", "placed", "working_order.not_open"],
  ] as const)("closes an order %j only while it is %s", async (told, closable, other, refusal) => {
    let status: string = closable;
    const fetchStub = vi.fn<typeof fetch>(async (_url, init) => {
      const balance = { status, revision: 8, total: "0.00", outstanding: "0.00", payments: [] };
      return jsonResponse(
        init!.method === "GET" ? balance : { outcome: "settled", balance, invoice: {} },
      );
    });
    const bill = {
      method: "cash",
      expectedEdit: null,
      dining: "eat_in",
      shownInvoice: null,
      revision: 8,
      ...told,
    } as const;
    await new TillApi("", fetchStub).closeZeroBill("wo1", bill);
    status = other;
    await expect(new TillApi("", fetchStub).closeZeroBill("wo1", bill)).rejects.toMatchObject({
      code: refusal,
    });
    const bodies = postedBodies(fetchStub);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toHaveProperty("sent");
  });

  const asShown = {
    method: "cash",
    expectedEdit: null,
    dining: "eat_in",
    shownInvoice: null,
    receipt: { medium: "print" },
  } as const;
  const lost = () => {
    throw new TypeError("lost");
  };

  it("refuses a missing receipt for a free dish even when only a tip is held", async () => {
    const balance = { status: "settled", total: "0.00", tips: "1.00" };
    const api = new TillApi("", wholeBillReplies("open", "0.00", { outcome: "settled", balance }));
    await expect(api.closeZeroBill("wo1", asShown)).rejects.toEqual({
      code: "bill.payments_received",
      workingOrderId: "wo1",
    });
  });

  it("asks the box again for an already closed empty bill without looking up a receipt", async () => {
    const fetchStub = wholeBillReplies("settled", "0.00", { outcome: "settled" });
    const api = new TillApi("", fetchStub);
    await expect(
      api.closeZeroBill("wo1", {
        method: "cash",
        expectedEdit: null,
        shownInvoice: null,
        emptyAfterPayment: true,
      }),
    ).resolves.toBeUndefined();
    expect(postedBodies(fetchStub)).toMatchObject([{ amount: "0.00" }]);
  });

  it.each(["open", "settled"] as const)(
    "sends the correction's chosen way, answers what became of it, and repeats a close that got no answer (%s)",
    async (status) => {
      const correction = { saleId: "sale-2", fullInvoice: false, way: "listed" };
      const settled = { outcome: "settled", invoice: { invoiceNumber: "A/7" }, correction };
      const fetchStub = wholeBillReplies(status, "0.00", settled, lost);
      const api = new TillApi("", fetchStub);
      await expect(api.closeZeroBill("wo1", asShown)).rejects.toThrow("lost");
      expect(await api.closeZeroBill("wo1", asShown)).toEqual({ invoiceNumber: "A/7", correction });
      const [first, again] = postedBodies(fetchStub);
      expect(first).toMatchObject({ receipt: { medium: "print" } });
      expect(again).toEqual(first);
      expect(fetchStub.mock.calls.filter(([, init]) => init.method === "GET")).toHaveLength(1);
    },
  );

  it.each([
    { receipt: { medium: "email", recipient: "ana@example.com" } },
    { revision: 8 },
  ] as const)(
    "does not repeat a printed close that got no answer when staff then ask for %j",
    async (asked) => {
      const fetchStub = wholeBillReplies("open", "0.00", { outcome: "settled", invoice: {} }, lost);
      const api = new TillApi("", fetchStub);
      await expect(api.closeZeroBill("wo1", asShown)).rejects.toThrow("lost");
      await api.closeZeroBill("wo1", { ...asShown, ...asked });
      expect(postedBodies(fetchStub)[1]).toMatchObject(asked);
    },
  );

  it("sends only an explicit zero close when Pay's saved bill now owes money", async () => {
    const error = { code: "management.request_invalid", params: { field: "amount" } };
    const fetchStub = wholeBillReplies("open", "4.00", {}, () => jsonResponse({ error }, 400));
    const tender = {
      method: "cash",
      expectedEdit: { editorVersion: 2, draftId: null, draftRevision: null, billId: "wo1" },
      dining: "takeaway",
      shownInvoice: null,
      receiptLanguage: "es",
    } as const;
    await expect(new TillApi("", fetchStub).closeZeroBill("wo1", tender)).rejects.toMatchObject({
      field: "amount",
    });
    expect(postedBodies(fetchStub)).toEqual([
      {
        kind: "contribution",
        amount: "0.00",
        applied: "0.00",
        tip: "0.00",
        ...tender,
        tendered: "0.00",
        submissionId: expect.any(String),
      },
    ]);
  });

  it("listStations GETs the venue's active kitchen stations", async () => {
    const stations = [
      { id: "st-1", name: "Kitchen", displayOrder: 0, isDefault: true, active: true, open: true },
      { id: "st-2", name: "Bar", displayOrder: 1, isDefault: false, active: true, open: false },
    ];
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(stations));

    const r = await new TillApi("", fetchStub).listStations();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/stations",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual(stations);
  });

  it("posts a dish station move and returns the moved lines", async () => {
    const body = {
      submissionId: "sub-1",
      lineIds: ["line-1"],
      stationId: "station-2",
      expectedEdit: null,
    };
    const result = {
      revision: 4,
      stationId: "station-2",
      moved: [{ workingOrderLineId: "line-1", fromStationId: "station-1" }],
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(result));
    const answer = await new TillApi("", fetchStub).moveDishStation("order-1", body);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/order-1/lines/move-station",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify(body),
      }),
    );
    expect(answer).toEqual(result);
  });

  it("deviceStations GETs the venue's active stations through the kitchen display's route", async () => {
    const stations = [
      { id: "st-1", name: "Kitchen", displayOrder: 0, isDefault: true, active: true, open: true },
    ];
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(stations));
    const signal = new AbortController().signal;

    const r = await new TillApi("", fetchStub).deviceStations({ signal });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/device/stations",
      expect.objectContaining({ method: "GET", credentials: "include", signal }),
    );
    expect(r).toEqual(stations);
  });

  it("deviceMoveDishStation posts the move through the kitchen display's route", async () => {
    const body = { submissionId: "sub-1", lineIds: ["line-1"], stationId: "station-2" };
    const result = {
      revision: 4,
      stationId: "station-2",
      moved: [{ workingOrderLineId: "line-1", fromStationId: "station-1" }],
      personNotSignedIn: true,
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(result));
    const signal = new AbortController().signal;
    const onRefused = vi.fn();
    const api = new TillApi("", fetchStub);
    api.namePersonFrom(() => ({ personId: "cook-1" }), onRefused);

    const answer = await api.deviceMoveDishStation("order-1", body, { signal });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/device/working-orders/order-1/lines/move-station",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify(body),
        signal,
      }),
    );
    expect(answer).toEqual(result);
    expect(onRefused).not.toHaveBeenCalled();
  });

  it("deviceMoveDishStation rejects with the route's refusal code", async () => {
    const fetchStub = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: "device.forbidden_station", params: { stationId: "station-1" } },
        }),
        { status: 403 },
      ),
    );

    await expect(
      new TillApi("", fetchStub).deviceMoveDishStation("order-1", {
        submissionId: "sub-1",
        lineIds: ["line-1"],
        stationId: "station-2",
      }),
    ).rejects.toMatchObject({
      code: "device.forbidden_station",
      stationId: "station-1",
      status: 403,
    });
  });

  it("getStationQueue GETs one station's queue grouped by order", async () => {
    const groups = [
      {
        orderId: "wo-1",
        orderNumber: 7,
        label: "Table 4",
        queuedAt: "2026-08-17T10:00:00.000Z",
        items: [
          {
            id: "ti-1",
            workingOrderLineId: "wol-1",
            state: "queued",
            descriptions: { "es-ES": "Paella" },
            quantity: "2.000",
          },
          {
            id: "ti-2",
            workingOrderLineId: "wol-2",
            state: "preparing",
            descriptions: { "es-ES": "Agua" },
            quantity: "1.000",
          },
        ],
      },
    ];
    const notices: KitchenNotice[] = [
      {
        id: "kn-1",
        stationId: "st-1",
        workingOrderId: "wo-1",
        orderLabel: "Table 4",
        kind: "void",
        lineName: "Paella kitchen",
        unitName: null,
        soldInEach: false,
        quantity: "1",
        note: "no prawns",
        wasStarted: true,
        movedTo: null,
        reroutedTo: null,
        direction: null,
        cancelledExtra: null,
        createdAt: "2026-08-17T10:05:00.000Z",
      },
    ];
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ items: groups, notices }));

    const r = await new TillApi("", fetchStub).getStationQueue("st-1");

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/stations/st-1/queue",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual({ items: groups, notices });
  });

  it("retrieveWorkingOrder and getTabLines hand a caller's abort signal to fetch", async () => {
    const fetchStub = vi.fn<typeof fetch>(async () => jsonResponse({}));
    const api = new TillApi("", fetchStub);
    const signal = new AbortController().signal;

    await api.retrieveWorkingOrder("wo-1", { signal });
    await api.getTabLines("wo-1", { signal });

    expect(fetchStub.mock.calls.map(([url, init]) => [url, init?.signal])).toEqual([
      ["/api/working-orders/wo-1", signal],
      ["/api/working-orders/wo-1/lines", signal],
    ]);
  });

  it("reads a booking removal for the named booking and time without a target table", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(null));
    await new TillApi("", fetchStub).getMoveBooking("t4", "20:30", undefined, "b 1");
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/tables/t4/move-booking?time=20%3A30&takeOff=true&bookingId=b+1",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("reads the draft preview for the selected bill and forwards cancellation", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ lines: [] }));
    const caller = new AbortController();
    await new TillApi("", fetchStub).getDraftPreview("p1", "b2", { signal: caller.signal });
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/p1/bills/b2/draft-preview",
      expect.objectContaining({ method: "GET" }),
    );
    caller.abort();
    expect(fetchStub.mock.calls[0]![1].signal.aborted).toBe(true);
  });

  it("posts a save-only Counter round with its submission and revision", async () => {
    const saved = { id: "wo", status: "placed", revision: 3 };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(saved));
    const request = {
      saveOnly: true,
      submissionId: "save",
      revision: 2,
      expectedEdit: null,
      lines: [],
    };
    expect(await new TillApi("", fetchStub).sendCounterRound("wo", request)).toEqual(saved);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo/rounds",
      expect.objectContaining({ method: "POST", body: JSON.stringify(request) }),
    );
  });

  it("keeps an empty control selection distinct from omitted stations and repeats watched IDs", async () => {
    const fetchStub = vi.fn().mockResolvedValueOnce(jsonResponse({ stations: [] }));
    await new TillApi("", fetchStub).getDeviceStationScreen({
      control: [],
      watch: ["hot", "cold"],
    });
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/device/station-screen?control=&watch=hot&watch=cold",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("reads only the selected watch stations and returns the kitchen counts by station", async () => {
    const board = {
      board: { held: [], toFire: [], inProgress: [], ready: [], overview: [] },
      stations: [],
      zones: null,
    };
    const counts = { hot: 2, cold: 0 };
    const fetchStub = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(board))
      .mockResolvedValueOnce(jsonResponse(counts));
    const api = new TillApi("", fetchStub);
    const caller = new AbortController();
    const { signal } = caller;
    expect(await api.getDeviceStationWatchBoard(["hot", "cold"], { signal })).toEqual(board);
    expect(await api.getKitchenEntryCounts({ signal })).toEqual(counts);
    caller.abort();
    expect(
      fetchStub.mock.calls.map(([url, init]) => [url, init.method, init.signal.aborted]),
    ).toEqual([
      ["/api/device/station-watch-board?stationId=hot&stationId=cold", "GET", true],
      ["/api/kitchen/entry-counts", "GET", true],
    ]);
  });

  it("getStationQueue and getDeviceStationScreen hand a caller's abort signal to fetch", async () => {
    const fetchStub = vi.fn<typeof fetch>(async () => jsonResponse({ items: [], notices: [] }));
    const api = new TillApi("", fetchStub);
    const signal = new AbortController().signal;

    await api.getStationQueue("st-1", { signal });
    await api.getDeviceStationScreen({ signal });

    expect(fetchStub.mock.calls.map(([, init]) => init?.signal)).toEqual([signal, signal]);
  });

  it("listWorkingOrders, listStations and listCounterWaiting hand a caller's abort signal to fetch", async () => {
    const fetchStub = vi.fn<typeof fetch>(async () => jsonResponse([]));
    const api = new TillApi("", fetchStub);
    const signal = new AbortController().signal;

    await api.listWorkingOrders({ signal });
    await api.listStations({ signal });
    await api.listCounterWaiting({ signal });

    expect(fetchStub.mock.calls.map(([url, init]) => [url, init?.signal])).toEqual([
      ["/api/working-orders", signal],
      ["/api/stations", signal],
      ["/api/orders/counter-waiting", signal],
    ]);
  });

  it("the who-can-approve and station-today reads hand a caller's abort signal to fetch", async () => {
    const fetchStub = vi.fn<typeof fetch>(async () => jsonResponse([]));
    const api = new TillApi("", fetchStub);
    const signal = new AbortController().signal;

    await api.listRefundAuthorizers({ signal });
    await api.listApprovers("sale.refund", { signal });
    await api.listDrawerAuthorizers({ signal });
    await api.serviceDayAuthorizers({ signal });
    await api.deviceStationToday("st 1", { signal });
    await api.stationToday("st 1", { signal });

    expect(fetchStub.mock.calls.map(([url, init]) => [url, init?.signal])).toEqual([
      ["/api/refund-authorizers", signal],
      ["/api/adjustment-approvers?permission=sale.refund", signal],
      ["/api/drawer/authorizers", signal],
      ["/api/service-day/authorizers", signal],
      ["/api/device/stations/st%201/today", signal],
      ["/api/stations/st%201/today", signal],
    ]);
  });

  it.each([false, true])(
    "ends an unanswered GET at 25 seconds (caller signal: %s)",
    async (withCaller) => {
      vi.useFakeTimers();
      try {
        const caller = new AbortController();
        const api = new TillApi("", (_, init) => stalledRead(init?.signal));
        const failed = vi.fn();
        const read = api
          .getStationQueue("st-1", withCaller ? { signal: caller.signal } : {})
          .catch(failed);
        await vi.advanceTimersByTimeAsync(24_999);
        expect(failed).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(failed).toHaveBeenCalledWith(expect.objectContaining({ name: "AbortError" }));
        expect(caller.signal.aborted).toBe(false);
        await read;
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each([
    ["check", (api: TillApi) => api.checkBillReaderPayment("b", "s")],
    ["stop", (api: TillApi) => api.cancelBillReaderPayment("b", "s")],
    [
      "transaction",
      (api: TillApi) =>
        api.refundTransaction("s", {
          submissionId: "a",
          tenderId: "t",
          appliedAmount: "5.00",
          tipAmount: "0.00",
          reason: "Returned",
          manualConfirmed: false,
        }),
    ],
    [
      "give back",
      (api: TillApi) =>
        api.giveBack("s", {
          request: { purpose: "goodwill", amount: "5.00", extra: "0.00", way: "cash" },
          reasonId: "r",
          note: null,
          expected: [],
          refundsSeen: [],
          submissionIds: { refund: "a", extra: "b", correction: "c", leg: "d" },
        }),
    ],
    ["refund", (api: TillApi) => api.retryTenderRefund("r")],
    ["guest", (api: TillApi) => api.answerGuestJob("t", { kind: "accept", submissionId: "s" })],
    [
      "guest decline",
      (api: TillApi) => api.answerGuestJob("t", { kind: "decline", submissionId: "s" }),
    ],
    [
      "Counter",
      (api: TillApi) =>
        api.pay(
          {
            id: "wo1",
            lines: [{ menuItemId: "toast", quantity: "1" }],
            expectedEdit: null,
            shownInvoice: null,
          },
          { directCounter: true, owed: "10.00" },
        ),
    ],
  ] as const)("gives %s the full 150 seconds", async (_, send) => {
    vi.useFakeTimers();
    try {
      const failed = vi.fn();
      const request = send(stalledBox().api).catch(failed);
      await vi.advanceTimersByTimeAsync(149_999);
      expect(failed).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(failed).toHaveBeenCalledWith(expect.any(TypeError));
      await request;
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([3_000, 150_000])("ends a send once at its caller's %i ms limit", async (ms) => {
    vi.useFakeTimers();
    const limit = limited(ms);
    try {
      const send = vi.fn<typeof fetch>((_, init) => stalledRead(init?.signal));
      const failed = vi.fn();
      const request = new TillApi("", send)
        .reportBattery({ level: 50, charging: true }, limit)
        .catch(failed);
      await vi.advanceTimersByTimeAsync(ms - 1);
      expect(failed).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(failed).toHaveBeenCalledWith(expect.any(TypeError));
      await request;
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      limit.done();
      vi.useRealTimers();
    }
  });

  it.each(["native", "outer"])("reports a %s deadline as a lost reply", async (kind) => {
    const outer = kind === "outer" ? limited(10) : undefined;
    const source = outer?.signal ?? AbortSignal.timeout(10);
    const inner = limited(1000, source);
    try {
      await expect(
        stalledBox().api.reportBattery({ level: 50, charging: true }, inner),
      ).rejects.toBeInstanceOf(TypeError);
      expect(inner.signal.reason).toBe(source.reason);
    } finally {
      inner.done();
      outer?.done();
    }
  });

  it("preserves the caller's reason for cancelling a send", async () => {
    const stop = new AbortController();
    const request = stalledBox().api.reportBattery({ level: 50, charging: true }, stop);
    stop.abort(new Error("left"));
    await expect(request).rejects.toBe(stop.signal.reason);
  });

  it.each([
    ["GET", 409],
    ["PUT", 409],
    ["PUT", 200],
  ] as const)(
    "reports a lost connection when the %s %i body never finishes",
    async (method, httpStatus) => {
      vi.useFakeTimers();
      try {
        const api = new TillApi(
          "",
          async (_, init) =>
            new Response(
              new ReadableStream({
                start(controller) {
                  controller.enqueue(new TextEncoder().encode("{"));
                  init?.signal?.addEventListener("abort", () =>
                    controller.error(init.signal?.reason),
                  );
                },
              }),
              { status: httpStatus },
            ),
        );
        const read = (
          method === "GET"
            ? api.getStationQueue("st-1")
            : api.reportBattery({ level: 50, charging: true })
        ).catch((error: unknown) => error);
        await vi.advanceTimersByTimeAsync(25_000);
        if (method === "GET") expect(await read).toMatchObject({ name: "AbortError" });
        else expect(await read).toBeInstanceOf(TypeError);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("clears the read timer after success or failure", async () => {
    vi.useFakeTimers();
    try {
      const before = vi.getTimerCount();
      const fetcher = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json([]))
        .mockRejectedValueOnce(new TypeError("offline"));
      const api = new TillApi("", fetcher);
      await api.getStationQueue("st-1");
      expect(vi.getTimerCount()).toBe(before);
      await expect(api.getStationQueue("st-1")).rejects.toThrow("offline");
      expect(vi.getTimerCount()).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("bounds a later read when the caller has cleared its own timer", async () => {
    vi.useFakeTimers();
    try {
      const limit = limited(150_000);
      limit.done();
      const api = new TillApi("", (_, init) => stalledRead(init?.signal));
      const failed = vi.fn();
      const read = api.getStationQueue("st-1", limit).catch(failed);
      await vi.advanceTimersByTimeAsync(25_000);
      expect(failed).toHaveBeenCalledWith(expect.objectContaining({ name: "AbortError" }));
      await read;
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps an explicit long deadline until it expires", async () => {
    vi.useFakeTimers();
    const limit = limited(150_000);
    try {
      const api = new TillApi("", (_, init) => stalledRead(init?.signal));
      const failed = vi.fn();
      const read = api.getStationQueue("st-1", limit).catch(failed);
      await vi.advanceTimersByTimeAsync(149_999);
      expect(failed).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(failed).toHaveBeenCalledWith(limit.signal.reason);
      await read;
    } finally {
      limit.done();
      vi.useRealTimers();
    }
  });

  it("an aborted read rejects with fetch's own abort error, which reads as no answer", async () => {
    const fetchStub: typeof fetch = (_, init) => stalledRead(init?.signal);
    const controller = new AbortController();
    const read = new TillApi("", fetchStub).getStationQueue("st-1", {
      signal: controller.signal,
    });
    controller.abort();
    const error = await read.catch((caught: unknown) => caught);
    // The client passes the abort through untouched rather than mapping it to a `{ code }`.
    expect(error).toBe(controller.signal.reason);
    expect((error as DOMException).name).toBe("AbortError");
    expect(isNetworkFailure(error)).toBe(true);
  });

  it("acknowledgeKitchenNotice POSTs to the notice's acknowledge route, and a display to its device twin", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    const api = new TillApi("", fetchStub);

    await expect(api.acknowledgeKitchenNotice("kn-1")).resolves.toBeUndefined();
    await expect(api.deviceAcknowledgeKitchenNotice("kn-2")).resolves.toBeUndefined();

    expect(
      fetchStub.mock.calls.map(([path, init]) => [path, (init as RequestInit).method]),
    ).toEqual([
      ["/api/kitchen-notices/kn-1/acknowledge", "POST"],
      ["/api/device/kitchen-notices/kn-2/acknowledge", "POST"],
    ]);
  });

  it.each([false, true])(
    "returns the confirmed card move and sends it back for Undo (device %s)",
    async (device) => {
      const move = {
        itemId: "ti-1",
        stationId: "st-1",
        from: "queued",
        state: "preparing",
        moveCount: 7,
        previousReadyAt: null,
        preparingAt: "2026-12-20T12:00:00Z",
        readyAt: null,
      } as const;
      const fetchStub = vi
        .fn()
        .mockResolvedValueOnce(Response.json(move))
        .mockResolvedValueOnce(new Response(null, { status: device ? 204 : 200 }));
      const api = new TillApi("", fetchStub);
      const confirmed = await api.moveStationCardItem(device, "ti-1", "st-1", "preparing");
      expect(confirmed).toEqual(move);
      await api.undoStationCardItem(device, confirmed);
      const station = device ? {} : { stationId: "st-1" };
      expect(
        fetchStub.mock.calls.map(([url, init]) => [url, init.method, JSON.parse(init.body)]),
      ).toEqual([
        [
          device ? "/api/device/ticket-items/ti-1/advance" : "/api/ticket-items/ti-1/advance",
          "POST",
          { ...station, to: "preparing", card: true },
        ],
        [
          device ? "/api/device/ticket-items/ti-1/advance" : "/api/ticket-items/ti-1/advance",
          "POST",
          { ...station, to: "queued", undo: move },
        ],
      ]);
    },
  );

  it("advanceTicketItem POSTs { to, stationId } to the ticket item's advance route (empty 200 body)", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));

    await expect(
      new TillApi("", fetchStub).advanceTicketItem("ti-1", "st-1", "preparing"),
    ).resolves.toBeUndefined();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/ticket-items/ti-1/advance",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ to: "preparing", stationId: "st-1" }),
      }),
    );
  });

  it("advanceTicketItem surfaces { code } for an illegal transition", async () => {
    const fetchStub = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "ticket.invalid_transition" } }), {
        status: 409,
      }),
    );

    await expect(
      new TillApi("", fetchStub).advanceTicketItem("ti-1", "st-1", "ready"),
    ).rejects.toMatchObject({ code: "ticket.invalid_transition" });
  });

  it("markCollected POSTs an empty object to the order's /collect route — the counter handover (empty 200 body)", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));

    await expect(new TillApi("", fetchStub).markCollected("wo1")).resolves.toBeUndefined();
    expect(fetchStub.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal);

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/orders/wo1/collect",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
  });

  it("loads the manager PIN roster with cancellation and saves the PIN for the chosen person", async () => {
    const staff = [{ personId: "p1", displayName: "Sam", firstNames: null, hasPin: false }];
    const fetchStub = vi
      .fn()
      .mockResolvedValueOnce(Response.json(staff))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const api = new TillApi("", fetchStub);
    const caller = new AbortController();
    expect(await api.listManagerPinStaff(caller.signal)).toEqual(staff);
    caller.abort();
    expect(fetchStub.mock.calls[0]![1].signal.aborted).toBe(true);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/session/manager-pin",
      expect.objectContaining({ method: "GET" }),
    );

    await api.putManagerPin("p1", "1357");
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/session/manager-pin",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ personId: "p1", pin: "1357" }),
      }),
    );
  });

  it("markCollected with a submission id POSTs it, and hands a caller's abort signal to fetch", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    const caller = new AbortController();
    const { signal } = caller;

    await new TillApi("", fetchStub).markCollected("wo1", "sub-1", { signal });
    caller.abort();
    expect(fetchStub.mock.calls[0]![1].signal?.reason).toBe(signal.reason);

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/orders/wo1/collect",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ submissionId: "sub-1" }),
        signal,
      }),
    );
  });

  it("sends the confirmed unsent dishes with the handover submission", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null));
    await new TillApi("", fetchStub).markCollected("wo1", "sub-1", {
      confirmedUnsent: ["line-3", "line-7"],
    });
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/orders/wo1/collect",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ submissionId: "sub-1", confirmedUnsent: ["line-3", "line-7"] }),
      }),
    );
  });

  it("starts the chosen collection now with the caller's cancellation signal", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null));
    const caller = new AbortController();
    const { signal } = caller;
    await new TillApi("", fetchStub).startCollectionNow("wo2", { signal });
    caller.abort();
    expect(fetchStub.mock.calls[0]![1].signal?.reason).toBe(signal.reason);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/orders/wo2/start-now",
      expect.objectContaining({ method: "POST", body: "{}", signal }),
    );
  });

  it("cancels a refunded collection with the caller's cancellation signal", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null));
    const signal = new AbortController().signal;
    await new TillApi("", fetchStub).cancelRefundedCollection("wo2", { signal });
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/orders/wo2/cancel-refunded",
      expect.objectContaining({ method: "POST", body: "{}", signal }),
    );
  });

  it("listCounterWaiting GETs the counter's waiting orders and returns them", async () => {
    const rows = [
      {
        items: [],
        id: "wo1",
        orderNumber: 3,
        label: null,
        status: "settled",
        openedAt: "2026-10-01T10:00:00.000Z",
        settledAt: "2026-10-01T10:01:00.000Z",
        collectedAt: null,
        total: "18.00",
        canHandOver: true,
        movableDishes: [],
      },
    ];
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(rows));

    const r = await new TillApi("", fetchStub).listCounterWaiting();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/orders/counter-waiting",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual(rows);
  });

  it("retrievePlacedOrder GETs the addressed sent order with a caller's abort signal", async () => {
    const order = {
      zoneId: null,
      kitchenNote: { scope: { workingOrderId: "wo1" }, note: null, revision: 0, ownerRevision: 2 },
      id: "wo1",
      orderNumber: 7,
      label: null,
      revision: 2,
      discounts: [],
      lines: [],
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(order));
    const signal = new AbortController().signal;

    const r = await new TillApi("", fetchStub).retrievePlacedOrder("wo1", { signal });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo1/placed",
      expect.objectContaining({ method: "GET", signal }),
    );
    expect(r).toEqual(order);
  });

  it("markCollected surfaces { code } when the order is not collectable", async () => {
    const fetchStub = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "working_order.not_settled" } }), {
        status: 409,
      }),
    );

    await expect(new TillApi("", fetchStub).markCollected("wo1")).rejects.toMatchObject({
      code: "working_order.not_settled",
    });
  });

  it("reprintOrder POSTs an empty object to the order's /reprint route (empty 200 body)", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));

    await expect(new TillApi("", fetchStub).reprintOrder("wo1")).resolves.toBeUndefined();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/orders/wo1/reprint",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
  });

  it("reprintOrder surfaces { code } when the order id is unknown/malformed", async () => {
    const fetchStub = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "working_order.not_found" } }), {
        status: 404,
      }),
    );

    await expect(new TillApi("", fetchStub).reprintOrder("wo1")).rejects.toMatchObject({
      code: "working_order.not_found",
    });
  });

  it.each([
    { status: "not_queued" },
    { status: "queued", jobId: "original-1", canRetry: false },
    { status: "failed", jobId: "original-2", canRetry: true },
    { status: "failed", jobId: "original-4", canRetry: true, printerWithdrawn: true },
    { status: "done", jobId: "original-3", canRetry: false },
  ])("reads the original receipt status without requesting a print: $status", async (status) => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(status));
    expect(await new TillApi("", fetchStub).getReceiptPrintStatus("wo1")).toEqual(status);
    expect(fetchStub).toHaveBeenCalledOnce();
    expect(fetchStub).toHaveBeenCalledWith("/api/sales/wo1/receipt", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("retries an original through its sale and returns the new job id", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ jobId: "retry-1" }));
    expect(await new TillApi("", fetchStub).retryReceipt("wo1")).toEqual({ jobId: "retry-1" });
    expect(fetchStub).toHaveBeenCalledWith("/api/sales/wo1/receipt/retry", {
      signal: expect.any(AbortSignal),
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
  });

  it("surfaces a failed-original retry refusal so the view can refresh its status", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "print_job.not_resendable", params: { id: "original-1" } } },
          409,
        ),
      );
    await expect(new TillApi("", fetchStub).retryReceipt("wo1")).rejects.toEqual({
      code: "print_job.not_resendable",
      status: 409,
      id: "original-1",
    });
  });

  it("reads a sale's invoice delivery status without asking for anything to be sent", async () => {
    const status = {
      current: null,
      originalCompleted: false,
      originalPrinterId: null,
      actions: { retryOriginal: null, print: null, receiptInstead: null },
      history: [],
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(status));
    expect(await new TillApi("", fetchStub).getInvoiceDeliveries("wo1")).toEqual(status);
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith("/api/sales/wo1/deliveries", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("reads receipt email status separately from full-invoice printer choices", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(null));
    expect(await new TillApi("", fetchStub).getReceiptEmailDeliveries("wo1")).toBeNull();
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith("/api/sales/wo1/deliveries?medium=email", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("asks for a print on the printer it is given, under the request key it is given", async () => {
    const attempt = { id: "d1", medium: "a4", status: "queued" };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(attempt));
    expect(
      await new TillApi("", fetchStub).requestPrintDelivery("wo1", "pp-office", "key-1"),
    ).toEqual(attempt);
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith("/api/sales/wo1/deliveries", {
      signal: expect.any(AbortSignal),
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ medium: "print", printerId: "pp-office", requestKey: "key-1" }),
    });
  });

  it("asks for a waiting A4 to go to the receipt printer instead, under the request key it is given", async () => {
    const attempt = { id: "d2", medium: "receipt", status: "queued" };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(attempt));
    expect(await new TillApi("", fetchStub).switchA4ToReceipt("wo1", "d1", "key-2")).toEqual(
      attempt,
    );
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith("/api/sales/wo1/deliveries/d1/to-receipt", {
      signal: expect.any(AbortSignal),
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestKey: "key-2" }),
    });
  });

  it("asks for an email to the address it is given, under the request key it is given", async () => {
    const attempt = { id: "d3", medium: "email", status: "queued" };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(attempt));
    expect(
      await new TillApi("", fetchStub).requestEmailDelivery("wo1", "ana@example.com", "key-3"),
    ).toEqual(attempt);
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith("/api/sales/wo1/deliveries", {
      signal: expect.any(AbortSignal),
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ medium: "email", recipient: "ana@example.com", requestKey: "key-3" }),
    });
  });

  it("asks for an ended email to be sent again, under the request key it is given", async () => {
    const attempt = { id: "d4", medium: "email", status: "queued" };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(attempt));
    expect(await new TillApi("", fetchStub).retryEmailDelivery("wo1", "d3", "key-4")).toEqual(
      attempt,
    );
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith("/api/sales/wo1/deliveries/d3/retry", {
      signal: expect.any(AbortSignal),
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestKey: "key-4" }),
    });
  });

  it("passes on a refused address with the field it names", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "management.request_invalid", params: { field: "recipient" } } },
          400,
        ),
      );
    await expect(
      new TillApi("", fetchStub).requestEmailDelivery("wo1", "ana@", "key-3"),
    ).rejects.toEqual({ code: "management.request_invalid", status: 400, field: "recipient" });
  });

  it("passes on a refused print request with its code", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ error: { code: "invoice_delivery.active", params: {} } }, 409),
      );
    await expect(
      new TillApi("", fetchStub).requestPrintDelivery("wo1", "pp-office", "key-1"),
    ).rejects.toEqual({
      code: "invoice_delivery.active",
      status: 409,
    });
  });

  it("printReceipt asks for the original only if it is still owed when told to", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    const api = new TillApi("", fetchStub);

    await expect(api.printReceipt("wo1", { ifOwed: true })).resolves.toBeUndefined();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/sales/wo1/receipt",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ ifOwed: true }) }),
    );
  });

  it("printReceipt and getInvoiceDeliveries end with the caller's signal, which is not sent", async () => {
    const caller = new AbortController();
    const { signal } = caller;
    const fetchStub = vi.fn(async () => jsonResponse(null));
    const api = new TillApi("", fetchStub);
    const { signal: timed, done } = limited(1_000);

    await api.printReceipt("wo1", { ifOwed: true, signal });
    await api.getInvoiceDeliveries("wo1", { signal: timed });
    done();

    const [[, print], [, read]] = fetchStub.mock.calls as unknown as [string, RequestInit][];
    expect(print).toMatchObject({ body: JSON.stringify({ ifOwed: true }) });
    caller.abort();
    expect(print!.signal?.reason).toBe(signal.reason);
    expect(read!.signal).toBe(timed);
  });

  it.each([
    ["printReceipt", "/api/sales/wo1/receipt", (api: TillApi) => api.printReceipt("wo1")],
  ] as const)("%s POSTs an empty object to %s", async (_method, path, call) => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    const api = new TillApi("", fetchStub);

    await expect(call(api)).resolves.toBeUndefined();

    expect(fetchStub).toHaveBeenCalledWith(
      path,
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
  });

  const closedOrder = { zoneId: "z", occurrenceKey: "a" };
  it.each([
    [
      "getInvoiceDeliveryOptions",
      (api: TillApi) => api.getInvoiceDeliveryOptions("wo 1"),
      "/api/invoice-delivery-options?orderId=wo%201",
      "GET",
      undefined,
    ],
    [
      "askDraftDeadEnds",
      (api: TillApi) => api.askDraftDeadEnds("v1", "d1", ["l1"]),
      "/api/dead-ends/draft",
      "POST",
      { partyId: "v1", draftId: "d1", lineIds: ["l1"] },
    ],
    [
      "askSaleDeadEnds for an edit",
      (api: TillApi) => api.askSaleDeadEnds([], "wo1", closedOrder),
      "/api/dead-ends/sale",
      "POST",
      { step: "edit", lines: [], workingOrderId: "wo1", closedOrder },
    ],
    [
      "askSaleDeadEnds for a payment",
      (api: TillApi) => api.askSaleDeadEnds({ step: "pay", lines: [] }),
      "/api/dead-ends/sale",
      "POST",
      { step: "pay", lines: [] },
    ],
    [
      "askOrderDeadEnds to another zone",
      (api: TillApi) => api.askOrderDeadEnds("wo1", "z2"),
      "/api/dead-ends/order",
      "POST",
      { workingOrderId: "wo1", toZoneId: "z2" },
    ],
    [
      "askOrderDeadEnds in place",
      (api: TillApi) => api.askOrderDeadEnds("wo1"),
      "/api/dead-ends/order",
      "POST",
      { workingOrderId: "wo1" },
    ],
  ] as const)(
    "%s sends the route, method and body the server reads",
    async (_name, call, path, method, body) => {
      const fetchStub = vi.fn().mockResolvedValue(jsonResponse({}));

      await call(new TillApi("", fetchStub));

      expect(fetchStub).toHaveBeenCalledOnce();
      const [url, init] = fetchStub.mock.calls[0]! as [string, RequestInit];
      expect([url, init.method]).toEqual([path, method]);
      expect(init.credentials).toBe("include");
      expect(init.body === undefined ? undefined : JSON.parse(init.body as string)).toEqual(body);
    },
  );

  it.each([
    [undefined, {}],
    ["gl-ES", { language: "gl-ES" }],
  ] as const)(
    "reprint with language %s POSTs %j to the sale's /reprint route",
    async (language, body) => {
      const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));

      await expect(new TillApi("", fetchStub).reprint("wo1", language)).resolves.toBeUndefined();

      expect(fetchStub).toHaveBeenCalledWith(
        "/api/sales/wo1/reprint",
        expect.objectContaining({ method: "POST", body: JSON.stringify(body) }),
      );
    },
  );

  it("A773 client does not offer course Fire", () => {
    const fetchStub = vi.fn();
    const api = new TillApi("", fetchStub);
    expect("fireCourse" in api).toBe(false);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("A773 bill Ready surfaces an unknown bill refusal", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "working_order.not_found" } }, 404));
    await expect(new TillApi("", fetchStub).bumpBillReady("wo1")).rejects.toMatchObject({
      code: "working_order.not_found",
      status: 404,
    });
  });

  it("A773 pass reads both boards with the caller's signal", async () => {
    const board = { held: [], toFire: [], inProgress: [], ready: [], overview: [] };
    const answer = { board, stations: [], zones: null };
    const fetchStub = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(answer))
      .mockResolvedValueOnce(jsonResponse(answer));
    const api = new TillApi("", fetchStub);
    const signal = new AbortController().signal;
    expect(await api.getDevicePassBoard({ signal })).toEqual(answer);
    expect(await api.getDevicePassMonitorBoard({ signal })).toEqual(answer);
    expect(fetchStub.mock.calls.map(([url, init]) => [url, init.method, init.signal])).toEqual([
      ["/api/device/pass-board", "GET", signal],
      ["/api/device/pass-monitor-board", "GET", signal],
    ]);
  });

  it("A773 pass Fire posts the ask as its body and returns the released ids", async () => {
    const ask = {
      submissionId: "sub-1",
      target: { kind: "group" as const, partyId: "p-1", groupId: "g-1" },
      ticketItemIds: ["ti-1", "ti-2"],
      expectedContext: "ctx-1",
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ releasedTicketItemIds: ["ti-1"] }));
    expect(await new TillApi("", fetchStub).releaseDevicePass(ask)).toEqual({
      releasedTicketItemIds: ["ti-1"],
    });
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/device/pass-screen/release",
      expect.objectContaining({ method: "POST", credentials: "include" }),
    );
    expect(JSON.parse(fetchStub.mock.calls[0]![1].body as string)).toEqual(ask);
  });

  it("bumpBillReady POSTs an empty object to the bill /ready route (empty 200 body)", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));

    await expect(new TillApi("", fetchStub).bumpBillReady("wo1")).resolves.toBeUndefined();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/orders/wo1/ready",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
  });

  it("A773 client does not offer course Away", () => {
    const fetchStub = vi.fn();
    expect("markCourseAway" in new TillApi("", fetchStub)).toBe(false);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("A773 retained device Ready surfaces an unknown bill refusal", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "working_order.not_found" } }, 404));
    await expect(new TillApi("", fetchStub).bumpDeviceBillReady("wo1")).rejects.toMatchObject({
      code: "working_order.not_found",
      status: 404,
    });
  });

  it("reopenBill sends the revision seen, and an approver only when one is given", async () => {
    const fetchStub = vi.fn().mockImplementation(async () => jsonResponse({ status: "open" }));
    const caller = new AbortController();
    const { signal } = caller;
    const api = new TillApi("", fetchStub);
    const approver = { personId: "m1", pin: "2468" };

    await api.reopenBill("wo1", { expectedRevision: 5 }, { signal });
    await api.reopenBill("wo1", { expectedRevision: 5, approver }, { signal });

    expect(
      fetchStub.mock.calls.map(([url, init]) => [url, init.method, JSON.parse(init.body)]),
    ).toEqual([
      ["/api/working-orders/wo1/reopen", "POST", { expectedRevision: 5 }],
      ["/api/working-orders/wo1/reopen", "POST", { expectedRevision: 5, approver }],
    ]);
    caller.abort();
    expect(fetchStub.mock.calls[0]![1].signal?.reason).toBe(signal.reason);
  });

  it("closeReopenedBill sends how, the revision and, for an email, the address and its key", async () => {
    const fetchStub = vi.fn().mockImplementation(async () => jsonResponse({ status: "placed" }));
    const caller = new AbortController();
    const { signal } = caller;
    const api = new TillApi("", fetchStub);
    const email = { how: "email", recipient: "ana@example.com", requestKey: "k1" } as const;

    await api.closeReopenedBill("wo1", { how: "print", expectedRevision: 5 }, { signal });
    await api.closeReopenedBill("wo1", { ...email, expectedRevision: 6 });
    await api.closeReopenedBill("wo1", { how: "unchanged", expectedRevision: 7 });

    expect(
      fetchStub.mock.calls.map(([url, init]) => [url, init.method, JSON.parse(init.body)]),
    ).toEqual(
      [
        { how: "print", expectedRevision: 5 },
        { ...email, expectedRevision: 6 },
        { how: "unchanged", expectedRevision: 7 },
      ].map((body) => ["/api/working-orders/wo1/close-reopened", "POST", body]),
    );
    caller.abort();
    expect(fetchStub.mock.calls[0]![1].signal?.reason).toBe(signal.reason);
  });

  it("putBack puts back one entry of what was taken off a reopened bill", async () => {
    const answer = { revision: 8, party: { id: "v1", revision: 21 } };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));
    const { signal } = new AbortController();
    const command = { submissionId: "s-1", expectedRevision: 7, expectedEdit: null };

    await expect(
      new TillApi("", fetchStub).putBack("wo-1", "record-1", command, { signal }),
    ).resolves.toEqual(answer);

    const [path, init] = fetchStub.mock.calls[0]!;
    expect([path, init.method, JSON.parse(init.body), init.signal]).toEqual([
      "/api/working-orders/wo-1/take-offs/record-1/put-back",
      "POST",
      command,
      signal,
    ]);
  });

  it("getBillReopening asks the box where a reopened bill stands", async () => {
    const answer = { reopened: false, revision: 7, mayReopen: true };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));
    const { signal } = new AbortController();

    await expect(new TillApi("", fetchStub).getBillReopening("wo1", { signal })).resolves.toEqual(
      answer,
    );
    const [url, init] = fetchStub.mock.calls[0]!;
    expect([url, init.method, init.signal]).toEqual([
      "/api/working-orders/wo1/reopening",
      "GET",
      signal,
    ]);
  });

  it("splitAfterPrint sends no override", async () => {
    const fetchStub = vi
      .fn()
      .mockImplementation(async () => jsonResponse({ billId: "wo2", correctiveNumber: "R/3" }));
    const caller = new AbortController();
    const { signal } = caller;
    const api = new TillApi("", fetchStub);

    await expect(api.splitAfterPrint("wo1", { signal })).resolves.toEqual({
      billId: "wo2",
      correctiveNumber: "R/3",
    });

    expect(fetchStub.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
      ["/api/working-orders/wo1/split-after-print", "POST", "{}"],
    ]);
    caller.abort();
    expect(fetchStub.mock.calls[0]![1].signal?.reason).toBe(signal.reason);
  });

  it("splitAfterPrint asked to stop the unserved dishes sends that flag alone", async () => {
    const fetchStub = vi
      .fn()
      .mockImplementation(async () => jsonResponse({ billId: "wo2", correctiveNumber: "R/3" }));
    const caller = new AbortController();
    const { signal } = caller;

    await new TillApi("", fetchStub).splitAfterPrint("wo1", { signal, stopUnserved: true });

    expect(fetchStub.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
      ["/api/working-orders/wo1/split-after-print", "POST", JSON.stringify({ stopUnserved: true })],
    ]);
    caller.abort();
    expect(fetchStub.mock.calls[0]![1].signal?.reason).toBe(signal.reason);
  });

  it("splitAfterPrint naming a table sends it as Move bill sends its own", async () => {
    const fetchStub = vi
      .fn()
      .mockImplementation(async () => jsonResponse({ billId: "wo2", correctiveNumber: "R/3" }));
    const edit = { billId: "wo7", editorVersion: 2, draftId: null, draftRevision: null };

    await new TillApi("", fetchStub).splitAfterPrint("wo1", {
      stopUnserved: true,
      to: { tableId: "t2" },
      revisions: {
        otherPartyId: "p7",
        expectedOtherPartyRevision: 4,
        expectedEdits: [edit],
        closedZoneId: "z9",
      },
    });

    expect(JSON.parse(fetchStub.mock.calls[0]![1].body)).toEqual({
      stopUnserved: true,
      to: { tableId: "t2" },
      otherPartyId: "p7",
      expectedOtherPartyRevision: 4,
      expectedEdits: [edit],
      closedZoneId: "z9",
    });
  });

  it("splitAfterPrint naming the counter sends it as Move bill sends its own", async () => {
    const fetchStub = vi
      .fn()
      .mockImplementation(async () => jsonResponse({ billId: "wo2", correctiveNumber: "R/3" }));

    await new TillApi("", fetchStub).splitAfterPrint("wo1", {
      to: { counter: { zoneId: "zc" } },
      revisions: { expectedEdits: [], closedZoneId: "zc" },
    });

    expect(JSON.parse(fetchStub.mock.calls[0]![1].body)).toEqual({
      to: { counter: { zoneId: "zc" } },
      expectedEdits: [],
      closedZoneId: "zc",
    });
  });

  it("listMyShifts GETs the schedule shifts window and returns the rows", async () => {
    // Typed `MyShift[]` so the mock is a compile-time proof the client shape carries every field the
    // server sends (offsets, description, rosterVersionId).
    const shifts: MyShift[] = [
      {
        id: "s1",
        startsAt: "2026-05-04T09:00:00Z",
        startsOffsetMinutes: 0,
        endsAt: "2026-05-04T17:00:00Z",
        endsOffsetMinutes: 0,
        description: "bar",
        rosterVersionId: "rota-week",
      },
    ];
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(shifts));

    const r = await new TillApi("", fetchStub).listMyShifts("2026-05-04", "2026-05-11");

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/schedule/shifts?from=2026-05-04&to=2026-05-11",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual(shifts);
  });

  it("listMySwaps GETs the schedule swaps and returns the rows (with direction + status)", async () => {
    const swaps: MySwap[] = [
      {
        id: "sw1",
        requestedByPersonId: "other",
        fromShiftId: "s1",
        toPersonId: "me",
        toShiftId: null,
        status: "requested",
        createdAt: "2026-05-04T10:00:00Z",
        otherPersonName: "Colleague",
        direction: "offered_to_me",
        paused: false,
        fromShift: null,
        toShift: null,
      },
    ];
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(swaps));

    const r = await new TillApi("", fetchStub).listMySwaps();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/schedule/swaps",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual(swaps);
  });

  it("requestSwap POSTs the offer and returns { swapId }", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ swapId: "sw1" }, 201));
    const api = new TillApi("", fetchStub);

    const r = await api.requestSwap({ fromShiftId: "s1", toPersonId: "col", toShiftId: null });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/schedule/swaps",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fromShiftId: "s1", toPersonId: "col", toShiftId: null }),
      }),
    );
    expect(r).toEqual({ swapId: "sw1" });
  });

  it("requestSwap surfaces { code } for a shift the requester does not own", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ error: { code: "swap.not_permitted" } }), { status: 403 }),
      );

    await expect(
      new TillApi("", fetchStub).requestSwap({
        fromShiftId: "s1",
        toPersonId: "col",
        toShiftId: null,
      }),
    ).rejects.toMatchObject({ code: "swap.not_permitted" });
  });

  it("acceptSwap POSTs to the addressed swap's /accept route (empty 204 body)", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));

    await expect(new TillApi("", fetchStub).acceptSwap("sw1")).resolves.toBeUndefined();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/schedule/swaps/sw1/accept",
      expect.objectContaining({ method: "POST", credentials: "include" }),
    );
    // A no-body POST carries neither a request body nor a content-type header.
    const init = fetchStub.mock.calls[0]![1] as RequestInit;
    expect(init.body).toBeUndefined();
    expect(init.headers).toBeUndefined();
  });

  it("listMyAbsences GETs the schedule absences and returns the rows", async () => {
    const absences: MyAbsence[] = [
      {
        id: "a1",
        personId: "me",
        kind: "holiday",
        startsOn: "2026-06-01",
        endsOn: "2026-06-03",
        status: "requested",
        note: null,
        createdAt: "2026-05-04T10:00:00Z",
      },
    ];
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(absences));

    const r = await new TillApi("", fetchStub).listMyAbsences();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/schedule/absences",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual(absences);
  });

  it("requestAbsence POSTs the request and returns { absenceId }", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ absenceId: "a1" }, 201));
    const api = new TillApi("", fetchStub);

    const r = await api.requestAbsence({
      kind: "holiday",
      startsOn: "2026-07-01",
      endsOn: "2026-07-05",
      note: "Holidays",
    });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/schedule/absences",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: "holiday",
          startsOn: "2026-07-01",
          endsOn: "2026-07-05",
          note: "Holidays",
        }),
      }),
    );
    expect(r).toEqual({ absenceId: "a1" });
  });

  it("requestAbsence surfaces { code } on an overlapping range", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ error: { code: "absence.overlaps" } }), { status: 409 }),
      );

    await expect(
      new TillApi("", fetchStub).requestAbsence({
        kind: "leave",
        startsOn: "2026-08-12",
        endsOn: "2026-08-18",
        note: null,
      }),
    ).rejects.toMatchObject({ code: "absence.overlaps" });
  });

  // --- Live floor: zones, occupancy read-model, served markers, tab open/round ---

  it("listZones GETs the venue's active floor-plan zones and returns them", async () => {
    const zones: FloorZone[] = [
      {
        id: "z1",
        name: "Terrace",
        active: true,
        closesAt: null,
        closed: false,
        hasPlan: false,
        layoutSetName: null,
        layoutDue: null,
        serviceMode: "table_tab",
      },
      {
        id: "z2",
        name: "Interior",
        active: true,
        closesAt: null,
        closed: false,
        hasPlan: false,
        layoutSetName: null,
        layoutDue: null,
        serviceMode: "table_tab",
      },
    ];
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(zones));

    const r = await new TillApi("", fetchStub).listZones();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/zones",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual(zones);
  });

  it("offers no venue-made status calls", () => {
    expect("listStatuses" in TillApi.prototype).toBe(false);
    expect("setTableStatus" in TillApi.prototype).toBe(false);
  });

  it("keeps dispatch out of the floor read contract", () => {
    expectTypeOf<TableState>().not.toHaveProperty("enRoute");
  });

  it("getTablesState GETs the occupancy read-model, decoding zoneId + pendingToServe + readyToServe + timingBand and the tab fields", async () => {
    const rows: TableState[] = [
      {
        id: "t1",
        label: "Table 1",
        shortName: "Table 1",
        zoneId: "z1",
        state: "open-tab",
        condition: "free",
        hasOpenTab: true,
        tabLineCount: 3,
        tabTotal: "12.50",
        pendingDeliveries: 0,
        pendingToServe: 2,
        readyToServe: 3,
        timingBand: "forgotten",
        nextReservation: { time: "20:30" },
        today: {
          placement: { x: 2, y: 3, width: 8, height: 8, shape: "round", rotation: 15 },
          seats: 4,
          fixed: false,
          takenOff: false,
          joinId: null,
          joinSeats: null,
          zoneRevision: 0,
        },
        signals: [],
        party: null,
      },
      {
        id: "t2",
        label: "Table 2",
        shortName: "Table 2",
        zoneId: null,
        state: "free",
        condition: "needs_clearing",
        hasOpenTab: false,
        pendingDeliveries: 0,
        pendingToServe: 0,
        readyToServe: 0,
        timingBand: "fresh",
        nextReservation: null,
        today: null,
        signals: [],
        party: null,
      },
    ];
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(rows));

    const r = await new TillApi("", fetchStub).getTablesState();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/tables/state",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual(rows);
    expect(r[0]).toMatchObject({
      zoneId: "z1",
      pendingToServe: 2,
      readyToServe: 3,
      today: {
        placement: { x: 2, y: 3, width: 8, height: 8, shape: "round", rotation: 15 },
        seats: 4,
        fixed: false,
        takenOff: false,
        joinId: null,
        joinSeats: null,
      },
    });
    expect(r[1]).toMatchObject({ today: null });
  });

  it("getTabLines GETs the open tab's lines, decoding the locked price + served state per line", async () => {
    // Typed `TabLine[]` so `tsc` checks the client mirror declares every field. The first line was
    // sold as a variant, so it names its parent product; the second is a CHILD extras row with no
    // ticket item (`state: null`), naming its parent dish by `parentLineNo` and its list by `listId`.
    const lines: TabLine[] = [
      {
        customerName: "Customer name",
        changesAfterSending: "held-or-waiting",
        stationId: null,
        movable: false,
        id: "line-1",
        lineNo: 1,
        productId: "cafe-large",
        parentProductId: "cafe",
        menuItemId: "mi-cafe",
        note: "no sugar",
        listId: null,
        quantity: "1.000",
        unitPriceGross: "1.50",
        servedAt: "2026-08-06T10:00:00.000Z",
        courseId: null,
        sentAt: "2026-08-06T09:59:00.000Z",
        firedAt: "2026-08-06T09:59:00.000Z",
        state: "queued",
        groupId: "g1",
      },
      {
        customerName: "Customer name",
        changesAfterSending: null,
        stationId: null,
        movable: false,
        id: "line-2",
        lineNo: 2,
        productId: "agua",
        parentProductId: null,
        menuItemId: null,
        note: null,
        parentLineNo: 1,
        listId: "list-extras",
        quantity: "2.000",
        unitPriceGross: "2.00",
        servedAt: null,
        courseId: "course-1",
        sentAt: "2026-08-06T09:59:00.000Z",
        firedAt: null,
        state: null,
        groupId: null,
      },
    ];
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ lines, revision: 3, receiptTradingName: "Casa Pepe" }));

    const tab = await new TillApi("", fetchStub).getTabLines("ord-1");

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/ord-1/lines",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(tab).toEqual({ lines, revision: 3, receiptTradingName: "Casa Pepe" });
    const r = tab.lines;
    // The served-state signal survives the round-trip decoded per line.
    expect(r[0]!.servedAt).not.toBeNull();
    expect(r[1]!.servedAt).toBeNull();
    expect(r[0]!.state).toBe("queued");
    expect(r[1]!.state).toBeNull();
    // The child marker survives too: null on the dish, the parent's line number on the child.
    expect(r[0]!.parentLineNo ?? null).toBeNull();
    expect(r[1]!.parentLineNo).toBe(1);
  });

  it("getTabLines surfaces { code } when the box refuses the read", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ error: { code: "tab.not_open" } }), { status: 409 }),
      );

    await expect(new TillApi("", fetchStub).getTabLines("ord-1")).rejects.toMatchObject({
      code: "tab.not_open",
    });
  });

  // --- Coursing editing: per-line re-course and send/recall of held lines ---

  it("setLineCourse PATCHes { courseId } to the line's /course route (empty 200 body)", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));

    await expect(
      new TillApi("", fetchStub).setLineCourse("wo-1", 2, "c-9", null),
    ).resolves.toBeUndefined();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo-1/lines/2/course",
      expect.objectContaining({
        method: "PATCH",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ courseId: "c-9", expectedEdit: null }),
      }),
    );
  });

  it("setLineCourse PATCHes { courseId: null } to CLEAR a line's course", async () => {
    // `null` is a first-class value the route accepts (`courseId: string | null`) — clearing the
    // course, not an absent field — so it must ride the body as an explicit null.
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));

    await new TillApi("", fetchStub).setLineCourse("wo-1", 2, null, null);

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo-1/lines/2/course",
      expect.objectContaining({
        method: "PATCH",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ courseId: null, expectedEdit: null }),
      }),
    );
  });

  it("setLineCourse surfaces { code } for an unknown/retired course or an already-fired line", async () => {
    const fetchStub = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "course.not_found" } }), {
        status: 400,
      }),
    );

    await expect(
      new TillApi("", fetchStub).setLineCourse("wo-1", 2, "gone", null),
    ).rejects.toMatchObject({ code: "course.not_found", status: 400 });
  });

  it("sendLines POSTs { lineNos } to the tab's /lines/send route (empty 200 body)", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));

    await expect(
      new TillApi("", fetchStub).sendLines("wo-1", [2, 3], null),
    ).resolves.toBeUndefined();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo-1/lines/send",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lineNos: [2, 3], expectedEdit: null }),
      }),
    );
  });

  it("sendLines surfaces { code } when the tab is not open", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ error: { code: "tab.not_open" } }), { status: 409 }),
      );

    await expect(new TillApi("", fetchStub).sendLines("wo-1", [2, 3], null)).rejects.toMatchObject({
      code: "tab.not_open",
    });
  });

  describe("adjustments", () => {
    const ask = {
      expectedEdit: null,
      expectedRevision: 7,
      lineId: "line-1",
      reasonId: "reason-1",
      action: "discount_percent" as const,
      percentBp: 1000,
      note: null,
    };

    it("listAdjustmentReasons GETs the reasons", async () => {
      const reasons = [
        {
          id: "reason-1",
          name: "Complaint",
          kind: "comp",
          actions: ["comp"],
          noteRequired: false,
          maxPercentBp: null,
          maxAmount: "30.00",
        },
      ];
      const fetchStub = vi.fn().mockResolvedValue(jsonResponse(reasons));

      await expect(new TillApi("", fetchStub).listAdjustmentReasons()).resolves.toEqual(reasons);
      expect(fetchStub).toHaveBeenCalledWith(
        "/api/adjustment-reasons",
        expect.objectContaining({ method: "GET", credentials: "include" }),
      );
    });

    it("listApprovers GETs the people holding the requested permission", async () => {
      const roster = [{ personId: "m-1", displayName: "Marta" }];
      const fetchStub = vi.fn().mockResolvedValue(jsonResponse(roster));

      await expect(new TillApi("", fetchStub).listApprovers("adjustment.approve")).resolves.toEqual(
        roster,
      );
      expect(fetchStub).toHaveBeenCalledWith(
        "/api/adjustment-approvers?permission=adjustment.approve",
        expect.objectContaining({ method: "GET", credentials: "include" }),
      );
    });

    it("ends a silent adjustment preview after 25 seconds", async () => {
      vi.useFakeTimers();
      try {
        const box = stalledBox();
        const failed = vi.fn();
        const preview = box.api.previewAdjustment("wo-1", ask).catch(failed);
        await vi.advanceTimersByTimeAsync(24_999);
        expect(failed).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(box.aborted()).toBe(true);
        expect(failed).toHaveBeenCalledWith(expect.any(TypeError));
        await preview;
      } finally {
        vi.useRealTimers();
      }
    });

    it("previewAdjustment POSTs the ask to the bill's preview route", async () => {
      const preview = { reduction: "3.00", nominalValue: "30.00", needsApproval: null, lines: [] };
      const fetchStub = vi.fn().mockResolvedValue(jsonResponse(preview));

      await expect(new TillApi("", fetchStub).previewAdjustment("wo-1", ask)).resolves.toEqual(
        preview,
      );
      expect(fetchStub).toHaveBeenCalledWith(
        "/api/working-orders/wo-1/adjustments/preview",
        expect.objectContaining({ method: "POST", body: JSON.stringify(ask) }),
      );
    });

    it("applyAdjustment POSTs the command under the caller's signal, and surfaces a refusal's params", async () => {
      const command = {
        ...ask,
        submissionId: "sub-1",
        approver: { personId: "m-1", pin: "7777" },
      };
      const answer = { adjustmentIds: ["a-1"], revision: 8, party: { id: "v1", revision: 5 } };
      const fetchStub = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(answer))
        .mockResolvedValueOnce(
          jsonResponse(
            {
              error: { code: "adjustment.approval_required", params: { approval: "reason" } },
            },
            403,
          ),
        );
      const api = new TillApi("", fetchStub);
      const signal = new AbortController().signal;

      await expect(api.applyAdjustment("wo-1", command, { signal })).resolves.toEqual(answer);
      expect(fetchStub).toHaveBeenCalledWith(
        "/api/working-orders/wo-1/adjustments",
        expect.objectContaining({ method: "POST", body: JSON.stringify(command), signal }),
      );
      await expect(api.applyAdjustment("wo-1", command)).rejects.toEqual({
        code: "adjustment.approval_required",
        approval: "reason",
        status: 403,
      });
    });
  });

  it("updateOrderLine PUTs the changed fields of one line with the revision it was read at, and resolves the one the server answers", async () => {
    const fetchStub = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ revision: 8, party: { id: "v1", revision: 5 } }), {
        status: 200,
      }),
    );

    await expect(
      new TillApi("", fetchStub).updateOrderLine(
        "ord-1",
        3,
        { portionLineNos: [], quantity: "2", note: null, extras: [] },
        7,
        null,
      ),
    ).resolves.toEqual({ revision: 8, party: { id: "v1", revision: 5 } });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/ord-1/lines/3",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({
          portionLineNos: [],
          quantity: "2",
          note: null,
          extras: [],
          revision: 7,
          expectedEdit: null,
        }),
      }),
    );
  });

  it("updateOrderLine carries a late-send confirmation when one is given", async () => {
    const fetchStub = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ revision: 8, party: { id: "v1", revision: 5 } }), {
        status: 200,
      }),
    );
    const lateSend = {
      menuIds: ["breakfast"],
      override: { personId: "p-marta", pin: "1234" },
    };

    await new TillApi("", fetchStub).updateOrderLine(
      "ord-1",
      3,
      { portionLineNos: [], extras: [] },
      7,
      null,
      lateSend,
    );

    expect(JSON.parse((fetchStub.mock.calls[0]![1] as RequestInit).body as string)).toEqual({
      portionLineNos: [],
      extras: [],
      revision: 7,
      expectedEdit: null,
      lateSend,
    });
  });

  // --- Table actions on a party (/api/parties/:id/<verb>) and bill actions (/api/bills/:id/<verb>) ---

  it("moveGuests POSTs the target table and both parties read to the party's /move route", async () => {
    const answer = { partyId: "v7", billIds: ["wo-7", "wo-1"] };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));

    await expect(
      new TillApi("", fetchStub).moveGuests("v1", "tbl-7", {
        expectedPartyRevision: 3,
        otherPartyId: "v7",
        expectedOtherPartyRevision: 9,
        expectedEdits: [
          { billId: "wo-1", editorVersion: 2, draftId: null, draftRevision: null },
          { billId: "wo-7", editorVersion: 6, draftId: null, draftRevision: null },
        ],
      }),
    ).resolves.toEqual(answer);

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/move",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          toTableId: "tbl-7",
          expectedPartyRevision: 3,
          otherPartyId: "v7",
          expectedOtherPartyRevision: 9,
          expectedEdits: [
            { billId: "wo-1", editorVersion: 2, draftId: null, draftRevision: null },
            { billId: "wo-7", editorVersion: 6, draftId: null, draftRevision: null },
          ],
        }),
      }),
    );
  });

  it("moveBill POSTs where the bill goes and the parties read to the bill's /move route, and answers the move", async () => {
    const answer = { partyId: "v7", billId: "wo-check" };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));

    await expect(
      new TillApi("", fetchStub).moveBill(
        "wo-check",
        { tableId: "tbl-7" },
        {
          expectedPartyRevision: 3,
          partyId: "v1",
          otherPartyId: "v7",
          expectedOtherPartyRevision: 9,
          expectedEdits: [
            { billId: "wo-check", editorVersion: 4, draftId: null, draftRevision: null },
          ],
        },
      ),
    ).resolves.toEqual(answer);

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/bills/wo-check/move",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          to: { tableId: "tbl-7" },
          expectedPartyRevision: 3,
          partyId: "v1",
          otherPartyId: "v7",
          expectedOtherPartyRevision: 9,
          expectedEdits: [
            { billId: "wo-check", editorVersion: 4, draftId: null, draftRevision: null },
          ],
        }),
      }),
    );
  });

  it("moveBill sends a counter order read with no party, to a table read free, as partyId and otherPartyId null", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ partyId: "v-new", billId: "wo-12" }));

    await new TillApi("", fetchStub).moveBill(
      "wo-12",
      { tableId: "tbl-9" },
      {
        partyId: null,
        otherPartyId: null,
        expectedEdits: [{ billId: "wo-12", editorVersion: 8, draftId: null, draftRevision: null }],
      },
    );

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/bills/wo-12/move",
      expect.objectContaining({
        body: JSON.stringify({
          to: { tableId: "tbl-9" },
          partyId: null,
          otherPartyId: null,
          expectedEdits: [
            { billId: "wo-12", editorVersion: 8, draftId: null, draftRevision: null },
          ],
        }),
      }),
    );
  });

  it("moveBill sends a move to the counter with the counter's zone, or null", async () => {
    const fetchStub = vi.fn(async () => jsonResponse({ partyId: null, billId: "wo-4" }));
    const api = new TillApi("", fetchStub);

    await api.moveBill(
      "wo-4",
      { counter: { zoneId: "z-bar" } },
      {
        expectedPartyRevision: 3,
        partyId: "v1",
        expectedEdits: [{ billId: "wo-4", editorVersion: 6, draftId: null, draftRevision: null }],
      },
    );
    await api.moveBill(
      "wo-4",
      { counter: { zoneId: null } },
      {
        expectedPartyRevision: 3,
        partyId: "v1",
        expectedEdits: [{ billId: "wo-4", editorVersion: 6, draftId: null, draftRevision: null }],
      },
    );

    const bodies = fetchStub.mock.calls.map((call) =>
      JSON.parse((call as unknown as [string, RequestInit])[1].body as string),
    );
    expect(bodies[0]).toEqual({
      to: { counter: { zoneId: "z-bar" } },
      expectedPartyRevision: 3,
      partyId: "v1",
      expectedEdits: [{ billId: "wo-4", editorVersion: 6, draftId: null, draftRevision: null }],
    });
    expect(bodies[1].to).toEqual({
      counter: { zoneId: null },
    });
  });

  it("moveBill rejects with the server's code and params", async () => {
    const fetchStub = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: "group.held_leaves_party", params: { tabId: "wo-4", lineNo: 2 } },
        }),
        { status: 409, headers: { "content-type": "application/json" } },
      ),
    );

    await expect(
      new TillApi("", fetchStub).moveBill(
        "wo-4",
        { counter: { zoneId: null } },
        {
          expectedPartyRevision: 3,
          partyId: "v1",
          expectedEdits: [{ billId: "wo-4", editorVersion: 6, draftId: null, draftRevision: null }],
        },
      ),
    ).rejects.toEqual({
      code: "group.held_leaves_party",
      tabId: "wo-4",
      lineNo: 2,
      status: 409,
    });
  });

  it("joinTables POSTs the table and a table read free as otherPartyId null to the party's /join route", async () => {
    const answer = { partyId: "v1", billIds: ["wo-4"] };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));

    await expect(
      new TillApi("", fetchStub).joinTables("v1", "tbl-9", {
        expectedPartyRevision: 3,
        otherPartyId: null,
        expectedEdits: [{ billId: "wo-4", editorVersion: 2, draftId: null, draftRevision: null }],
      }),
    ).resolves.toEqual(answer);

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/join",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tableId: "tbl-9",
          expectedPartyRevision: 3,
          otherPartyId: null,
          expectedEdits: [{ billId: "wo-4", editorVersion: 2, draftId: null, draftRevision: null }],
        }),
      }),
    );
  });

  it("joinTables sends a merge only when it is given", async () => {
    const answer = { partyId: "v1", billIds: ["wo-4"] };
    const fetchStub = vi.fn(async () => jsonResponse(answer));
    const api = new TillApi("", fetchStub);
    const revisions = {
      expectedPartyRevision: 3,
      otherPartyId: null,
      expectedEdits: [{ billId: "wo-4", editorVersion: 2, draftId: null, draftRevision: null }],
    };

    await expect(
      api.joinTables("v1", "tbl-9", revisions, {
        moving: "tbl-9",
        target: "tbl-1",
        side: "left",
        seats: 6,
        zoneRevision: 4,
      }),
    ).resolves.toEqual(answer);
    await api.joinTables("v1", "tbl-9", revisions, {
      moving: "tbl-1",
      target: "tbl-9",
      side: "top",
      seats: 4,
      zoneRevision: 5,
    });
    await api.joinTables("v1", "tbl-9", revisions);

    const bodies = fetchStub.mock.calls.map(
      (call) => JSON.parse(String((call as unknown as [string, RequestInit])[1].body)) as unknown,
    );
    expect(bodies).toEqual([
      {
        tableId: "tbl-9",
        expectedPartyRevision: 3,
        otherPartyId: null,
        expectedEdits: [{ billId: "wo-4", editorVersion: 2, draftId: null, draftRevision: null }],
        merge: { moving: "tbl-9", target: "tbl-1", side: "left", seats: 6 },
        zoneRevision: 4,
      },
      {
        tableId: "tbl-9",
        expectedPartyRevision: 3,
        otherPartyId: null,
        expectedEdits: [{ billId: "wo-4", editorVersion: 2, draftId: null, draftRevision: null }],
        merge: { moving: "tbl-1", target: "tbl-9", side: "top", seats: 4 },
        zoneRevision: 5,
      },
      {
        tableId: "tbl-9",
        expectedPartyRevision: 3,
        otherPartyId: null,
        expectedEdits: [{ billId: "wo-4", editorVersion: 2, draftId: null, draftRevision: null }],
      },
    ]);
  });

  it("sends Mark moved to its route with the room's revision, and returns the answer", async () => {
    const answer = { zoneId: "z1", revision: 8 };
    const fetchStub = vi.fn(async () => jsonResponse(answer));
    const api = new TillApi("", fetchStub);

    await expect(api.markMovedToday("t1", 7)).resolves.toEqual(answer);

    const [path, init] = fetchStub.mock.calls[0] as unknown as [string, RequestInit];
    expect([path, init.method, JSON.parse(String(init.body))]).toEqual([
      "/api/tables/t1/today/mark-moved",
      "POST",
      { zoneRevision: 7 },
    ]);
  });

  it("sends Leave it here to its route with the room's revision, and returns the answer", async () => {
    const answer = { zoneId: "z1", revision: 8 };
    const fetchStub = vi.fn(async () => jsonResponse(answer));
    const api = new TillApi("", fetchStub);

    await expect(api.leaveHereToday("t1", 7)).resolves.toEqual(answer);

    const [path, init] = fetchStub.mock.calls[0] as unknown as [string, RequestInit];
    expect([path, init.method, JSON.parse(String(init.body))]).toEqual([
      "/api/tables/t1/today/leave-here",
      "POST",
      { zoneRevision: 7 },
    ]);
  });

  it("sends each of today's changes to its route, with the room's revision, and returns the answer", async () => {
    const answer = { zoneId: "z1", revision: 8 };
    const fetchStub = vi.fn(async () => jsonResponse(answer));
    const api = new TillApi("", fetchStub);

    await expect(api.moveToday("t1", { x: 4, y: 12 }, 7)).resolves.toEqual(answer);
    await expect(api.rotateToday("t1", 7)).resolves.toEqual(answer);
    await expect(api.takeOffToday("t1", 7)).resolves.toEqual(answer);
    await expect(api.putBackToday("t1", 7)).resolves.toEqual(answer);
    await expect(api.placeSpareToday("t2", { x: 0, y: 30 }, 7)).resolves.toEqual(answer);
    await expect(api.setSeatsToday("t1", 6, 7)).resolves.toEqual(answer);
    await expect(api.backToSavedToday("t1", 7)).resolves.toEqual(answer);
    await expect(
      api.mergeToday("t1", { targetId: "t2", side: "right", seats: 8 }, 7),
    ).resolves.toEqual(answer);
    await expect(
      api.mergeToday("t1", { targetId: "t2", side: "bottom", seats: 3 }, 7),
    ).resolves.toEqual(answer);
    await expect(api.resetZoneToday("z1", 7)).resolves.toEqual(answer);
    await expect(api.resetZoneToday("z1", null)).resolves.toEqual(answer);

    const sent = fetchStub.mock.calls.map((call) => {
      const [path, init] = call as unknown as [string, RequestInit];
      return [path, init.method, JSON.parse(String(init.body)) as unknown];
    });
    expect(sent).toEqual([
      ["/api/tables/t1/today/move", "POST", { x: 4, y: 12, zoneRevision: 7 }],
      ["/api/tables/t1/today/rotate", "POST", { zoneRevision: 7 }],
      ["/api/tables/t1/today/take-off", "POST", { zoneRevision: 7 }],
      ["/api/tables/t1/today/put-back", "POST", { zoneRevision: 7 }],
      ["/api/tables/t2/today/place", "POST", { x: 0, y: 30, zoneRevision: 7 }],
      ["/api/tables/t1/today/seats", "POST", { seats: 6, zoneRevision: 7 }],
      ["/api/tables/t1/today/back", "POST", { zoneRevision: 7 }],
      [
        "/api/tables/t1/today/merge",
        "POST",
        { targetId: "t2", side: "right", seats: 8, zoneRevision: 7 },
      ],
      [
        "/api/tables/t1/today/merge",
        "POST",
        { targetId: "t2", side: "bottom", seats: 3, zoneRevision: 7 },
      ],
      ["/api/zones/z1/today/reset", "POST", { zoneRevision: 7 }],
      ["/api/zones/z1/today/reset", "POST", { zoneRevision: null }],
    ]);
  });

  it("keeps the original table or explicit lack of one when seating a chosen booking", async () => {
    const sent: unknown[] = [];
    const api = new TillApi("", async (path, init) => {
      sent.push([path, init?.method, init?.body && JSON.parse(String(init.body))]);
      return jsonResponse({ choices: [] });
    });
    await api.getSeatBooking("t4", [], "choices");
    await api.seatBooking("t4", "b1", { fromTableIds: [] });
    await api.seatBooking("t4", "b2", { fromTableIds: ["t5"], closedZoneId: "z2" });
    expect(sent).toEqual([
      ["/api/tables/t4/seat-booking?choices=1", "GET", undefined],
      ["/api/tables/t4/seat", "POST", { bookingId: "b1", fromTableIds: [] }],
      [
        "/api/tables/t4/seat",
        "POST",
        { bookingId: "b2", fromTableIds: ["t5"], closedZoneId: "z2" },
      ],
    ]);
  });

  it("sends a delivery move, a booking's seating, a warning's snooze and an empty bill's close to their routes", async () => {
    const booking = {
      booking: { id: "b1", time: "20:30", name: "Ana", partySize: 4, note: null, tableLabel: "4" },
      warnings: [],
    };
    const seated = { partyId: "p1", tabId: "wo-1", revision: 1, orderNumber: 12 };
    const fetchStub = vi.fn(async (path: RequestInfo | URL, init?: RequestInit) =>
      jsonResponse(
        init?.method === "GET"
          ? booking
          : String(path).endsWith("/seat")
            ? seated
            : String(path).endsWith("/close")
              ? { state: "bill_closed" }
              : null,
      ),
    );
    const api = new TillApi("", fetchStub);

    await api.moveDelivery("t4", "order-15", "t5");
    await expect(api.getSeatBooking("t4")).resolves.toEqual(booking);
    await api.getSeatBooking("t4", ["t5", "t6"]);
    await api.getSeatBooking("t4", ["t5"], "warningsOnly");
    await expect(api.seatBooking("t4", "b1")).resolves.toEqual(seated);
    await expect(api.seatBooking("t4", "b1", { closedZoneId: "z2" })).resolves.toEqual(seated);
    await api.snoozeTableWarning("t 4", "quiet_table", "p1", "2026-12-08T20:00:00.000Z");
    await expect(
      api.closeBill("wo-2", { partyId: "p1", expectedPartyRevision: 3, expectedEdits: [] }),
    ).resolves.toEqual({ state: "bill_closed" });

    const sent = fetchStub.mock.calls.map(([path, init]) => [
      path,
      init?.method,
      init?.body === undefined ? undefined : (JSON.parse(String(init.body)) as unknown),
    ]);
    expect(sent).toEqual([
      ["/api/tables/t4/move-delivery", "POST", { orderId: "order-15", targetId: "t5" }],
      ["/api/tables/t4/seat-booking", "GET", undefined],
      ["/api/tables/t4/seat-booking?withTableIds=t5&withTableIds=t6", "GET", undefined],
      ["/api/tables/t4/seat-booking?withTableIds=t5&warningsOnly=1", "GET", undefined],
      ["/api/tables/t4/seat", "POST", { bookingId: "b1" }],
      ["/api/tables/t4/seat", "POST", { bookingId: "b1", closedZoneId: "z2" }],
      [
        "/api/tables/t%204/warnings/quiet_table/snooze",
        "POST",
        { partyId: "p1", dueAt: "2026-12-08T20:00:00.000Z" },
      ],
      [
        "/api/bills/wo-2/close",
        "POST",
        { partyId: "p1", expectedPartyRevision: 3, expectedEdits: [] },
      ],
    ]);
  });

  it("sends a quiet table's Checked to its route with the party and the shown deadline", async () => {
    const fetchStub = vi.fn<typeof fetch>(async () => jsonResponse(null));

    await new TillApi("", fetchStub).checkQuietTable("t 4", "p1", "2026-12-08T20:00:00.000Z");

    expect(
      fetchStub.mock.calls.map(([path, init]) => [
        path,
        init?.method,
        JSON.parse(String(init?.body)),
      ]),
    ).toEqual([
      [
        "/api/tables/t%204/warnings/quiet_table/checked",
        "POST",
        { partyId: "p1", dueAt: "2026-12-08T20:00:00.000Z" },
      ],
    ]);
  });

  it("reads a booking's move with or without a target and sends a move with its override", async () => {
    const fetchStub = vi.fn(async (_path: RequestInfo | URL, init?: RequestInit) =>
      jsonResponse(init?.method === "GET" ? [] : null),
    );
    const api = new TillApi("", fetchStub);

    await api.getMoveBooking("t4", "20:30");
    await api.getMoveBooking("t4", "20:30", "t 5");
    await api.moveBooking("t4", "b1", "20:30", "t5");
    await api.moveBooking("t4", "b1", "20:30", "t5", { personId: "m1", pin: "1234" });

    const sent = fetchStub.mock.calls.map(([path, init]) => [
      path,
      init?.method,
      init?.body === undefined ? undefined : (JSON.parse(String(init.body)) as unknown),
    ]);
    expect(sent).toEqual([
      ["/api/tables/t4/move-booking?time=20%3A30", "GET", undefined],
      ["/api/tables/t4/move-booking?time=20%3A30&targetId=t+5", "GET", undefined],
      ["/api/tables/t4/move-booking", "POST", { bookingId: "b1", time: "20:30", targetId: "t5" }],
      [
        "/api/tables/t4/move-booking",
        "POST",
        {
          bookingId: "b1",
          time: "20:30",
          targetId: "t5",
          override: { personId: "m1", pin: "1234" },
        },
      ],
    ]);
  });

  it("reads warnings for the selected layout action", async () => {
    const fetchStub = vi.fn(async () => jsonResponse([]));
    const api = new TillApi("", fetchStub);
    await expect(api.getLayoutWarnings("z1", "reset")).resolves.toEqual([]);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/zones/z1/today/layout-warnings?action=reset",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("sends Update layout's offered set and revision with the room's revision", async () => {
    const answer = { zoneId: "z1", revision: 8 };
    const fetchStub = vi.fn(async () => jsonResponse(answer));
    const api = new TillApi("", fetchStub);

    await expect(
      api.updateLayoutToday("z1", { setId: "set-dinner", revision: 3 }, 7),
    ).resolves.toEqual(answer);

    const [path, init] = fetchStub.mock.calls[0] as unknown as [string, RequestInit];
    expect([path, init.method, JSON.parse(String(init.body))]).toEqual([
      "/api/zones/z1/today/update-layout",
      "POST",
      { setId: "set-dinner", layoutRevision: 3, zoneRevision: 7 },
    ]);
  });

  it("sends today's name, or null to clear it, with the room's revision", async () => {
    const answer = { zoneId: "z1", revision: 8 };
    const fetchStub = vi.fn(async () => jsonResponse(answer));
    const api = new TillApi("", fetchStub);

    await expect(api.nameToday("t1", "Smith birthday", 7)).resolves.toEqual(answer);
    await expect(api.nameToday("t1", null, 7)).resolves.toEqual(answer);

    const sent = fetchStub.mock.calls.map((call) => {
      const [path, init] = call as unknown as [string, RequestInit];
      return [path, init.method, JSON.parse(String(init.body)) as unknown];
    });
    expect(sent).toEqual([
      ["/api/tables/t1/today/name", "POST", { name: "Smith birthday", zoneRevision: 7 }],
      ["/api/tables/t1/today/name", "POST", { name: null, zoneRevision: 7 }],
    ]);
  });

  it("sends a split-off with its parts, and seats only when given", async () => {
    const answer = { zoneId: "z1", revision: 8 };
    const fetchStub = vi.fn(async () => jsonResponse(answer));
    const api = new TillApi("", fetchStub);

    await expect(
      api.splitOffToday("long", { partIds: ["c4", "c5"], expectedParties: [] }, 7),
    ).resolves.toEqual(answer);
    await expect(
      api.splitOffToday(
        "long",
        { partIds: ["c5"], seats: 8, expectedParties: [{ id: "party", revision: 3 }] },
        7,
      ),
    ).resolves.toEqual(answer);

    const sent = fetchStub.mock.calls.map((call) => {
      const [path, init] = call as unknown as [string, RequestInit];
      return [path, init.method, JSON.parse(String(init.body)) as unknown];
    });
    expect(sent).toEqual([
      [
        "/api/tables/long/today/split-off",
        "POST",
        { partIds: ["c4", "c5"], expectedParties: [], zoneRevision: 7 },
      ],
      [
        "/api/tables/long/today/split-off",
        "POST",
        {
          partIds: ["c5"],
          seats: 8,
          expectedParties: [{ id: "party", revision: 3 }],
          zoneRevision: 7,
        },
      ],
    ]);
  });

  it("joinTables sends a merge's room revision beside the merge, and returns the rooms' revisions", async () => {
    const answer = {
      partyId: "v1",
      billIds: ["wo-4"],
      zoneRevisions: { z1: 5 },
    };
    const fetchStub = vi.fn(async () => jsonResponse(answer));
    const api = new TillApi("", fetchStub);

    await expect(
      api.joinTables(
        "v1",
        "tbl-9",
        {
          expectedPartyRevision: 3,
          otherPartyId: null,
          expectedEdits: [{ billId: "wo-4", editorVersion: 2, draftId: null, draftRevision: null }],
        },
        { moving: "tbl-9", target: "tbl-1", side: "left", seats: 6, zoneRevision: 4 },
      ),
    ).resolves.toEqual(answer);

    const [, init] = fetchStub.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      tableId: "tbl-9",
      expectedPartyRevision: 3,
      otherPartyId: null,
      expectedEdits: [{ billId: "wo-4", editorVersion: 2, draftId: null, draftRevision: null }],
      merge: { moving: "tbl-9", target: "tbl-1", side: "left", seats: 6 },
      zoneRevision: 4,
    });
  });

  it("splitTable POSTs the table, the selection, and the revision to the party's /split-table route", async () => {
    const answer = { partyId: "v-new", billIds: ["wo-check", "wo-new"] };
    const fetchStub = vi.fn(async () => jsonResponse(answer));
    const api = new TillApi("", fetchStub);
    const selection = {
      wholeBillIds: ["wo-check"],
      loose: [{ billId: "wo-1", lineIds: ["line-1"] }],
    };

    await expect(
      api.splitTable("v1", "tbl-5", selection, 3, [
        { billId: "wo-1", editorVersion: 1, draftId: null, draftRevision: null },
        { billId: "wo-check", editorVersion: 2, draftId: null, draftRevision: null },
      ]),
    ).resolves.toEqual(answer);
    await api.splitTable("v1", "tbl-5", { wholeBillIds: [], loose: [] }, 4, []);

    expect(fetchStub).toHaveBeenNthCalledWith(
      1,
      "/api/parties/v1/split-table",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          tableId: "tbl-5",
          selection,
          expectedPartyRevision: 3,
          expectedEdits: [
            { billId: "wo-1", editorVersion: 1, draftId: null, draftRevision: null },
            { billId: "wo-check", editorVersion: 2, draftId: null, draftRevision: null },
          ],
        }),
      }),
    );
    expect(fetchStub).toHaveBeenNthCalledWith(
      2,
      "/api/parties/v1/split-table",
      expect.objectContaining({
        body: JSON.stringify({
          tableId: "tbl-5",
          selection: { wholeBillIds: [], loose: [] },
          expectedPartyRevision: 4,
          expectedEdits: [],
        }),
      }),
    );
  });

  it("splitTable sends each side's guest count as the body's guestCounts when given one", async () => {
    const fetchStub = vi.fn(async () => jsonResponse({ partyId: "v-new", billIds: ["wo-13"] }));
    const api = new TillApi("", fetchStub);

    await api.splitTable("v1", "tbl-4", { wholeBillIds: [], loose: [] }, 3, [], {
      staying: 3,
      leaving: null,
    });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/split-table",
      expect.objectContaining({
        body: JSON.stringify({
          tableId: "tbl-4",
          selection: { wholeBillIds: [], loose: [] },
          expectedPartyRevision: 3,
          expectedEdits: [],
          guestCounts: { staying: 3, leaving: null },
        }),
      }),
    );
  });

  it("setPartyName PUTs the name, or null to clear it, and the revision to the party's /name route", async () => {
    const fetchStub = vi.fn(async () => jsonResponse({ revision: 4, name: "Ana" }));
    const api = new TillApi("", fetchStub);

    await expect(api.setPartyName("v1", "Ana", 3)).resolves.toEqual({ revision: 4, name: "Ana" });
    await api.setPartyName("v1", null, 4);

    expect(fetchStub).toHaveBeenNthCalledWith(
      1,
      "/api/parties/v1/name",
      expect.objectContaining({
        method: "PUT",
        credentials: "include",
        body: JSON.stringify({ name: "Ana", expectedPartyRevision: 3 }),
      }),
    );
    expect(fetchStub).toHaveBeenNthCalledWith(
      2,
      "/api/parties/v1/name",
      expect.objectContaining({ body: JSON.stringify({ name: null, expectedPartyRevision: 4 }) }),
    );
  });

  it("setPartyName surfaces a refusal naming the field as { code, field }", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "management.request_invalid", params: { field: "name" } } },
          400,
        ),
      );

    await expect(
      new TillApi("", fetchStub).setPartyName("v1", "x".repeat(41), 3),
    ).rejects.toMatchObject({ code: "management.request_invalid", field: "name" });
  });

  it("setPartyGuestCount PUTs the count, or null to clear it, and the revision to the party's /guests route", async () => {
    const fetchStub = vi.fn(async () => jsonResponse({ revision: 4, guestCount: 5 }));
    const api = new TillApi("", fetchStub);

    await expect(api.setPartyGuestCount("v1", 5, 3)).resolves.toEqual({
      revision: 4,
      guestCount: 5,
    });
    await api.setPartyGuestCount("v1", null, 4);

    expect(fetchStub).toHaveBeenNthCalledWith(
      1,
      "/api/parties/v1/guests",
      expect.objectContaining({
        method: "PUT",
        credentials: "include",
        body: JSON.stringify({ guestCount: 5, expectedPartyRevision: 3 }),
      }),
    );
    expect(fetchStub).toHaveBeenNthCalledWith(
      2,
      "/api/parties/v1/guests",
      expect.objectContaining({
        body: JSON.stringify({ guestCount: null, expectedPartyRevision: 4 }),
      }),
    );
  });

  it("setPartyGuestCount surfaces a refusal naming the field as { code, field }", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "management.request_invalid", params: { field: "guestCount" } } },
          400,
        ),
      );

    await expect(
      new TillApi("", fetchStub).setPartyGuestCount("v1", 1000, 3),
    ).rejects.toMatchObject({
      code: "management.request_invalid",
      field: "guestCount",
    });
  });

  it("mergeBills sends the invoice choice in the body only when given", async () => {
    const fetchStub = vi.fn(async () => new Response(null, { status: 204 }));
    const api = new TillApi("", fetchStub);
    const revisions = { expectedEdits: [] };
    const choice = {
      keep: "from" as const,
      into: null,
      from: {
        taxId: "B12345678",
        identifierType: "passport" as const,
        identifierCountryCode: "FR",
      },
    };

    await api.mergeBills("wo-into", "wo-from", revisions, choice);
    await api.mergeBills("wo-into", "wo-from", revisions);

    const bodies = fetchStub.mock.calls.map((call) =>
      JSON.parse((call as unknown as [string, RequestInit])[1].body as string),
    );
    expect(bodies[0]).toEqual({ fromBillId: "wo-from", expectedEdits: [], invoiceChoice: choice });
    expect(bodies[1]).toEqual({ fromBillId: "wo-from", expectedEdits: [] });
    expect(Object.hasOwn(bodies[1], "invoiceChoice")).toBe(false);
  });

  it("mergeBills POSTs { fromBillId } to the /merge route of the bill merged into, and answers nothing", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));

    await expect(
      new TillApi("", fetchStub).mergeBills("wo-into", "wo-from", {
        expectedEdits: [
          { billId: "wo-from", editorVersion: 0, draftId: null, draftRevision: null },
          { billId: "wo-into", editorVersion: 0, draftId: null, draftRevision: null },
        ],
      }),
    ).resolves.toBeUndefined();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/bills/wo-into/merge",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fromBillId: "wo-from",
          expectedEdits: [
            { billId: "wo-from", editorVersion: 0, draftId: null, draftRevision: null },
            { billId: "wo-into", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        }),
      }),
    );
  });

  it.each([
    ["a new bill", null],
    ["an existing bill", "wo-dst"],
  ] as const)(
    "A803 move dishes client: moving to %s POSTs { lineIds, toBillId, revisions } to the /move-dishes route of the bill the dishes leave, answering the server's bill id",
    async (_name, toBillId) => {
      const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ billId: "wo-answer" }));
      const expectedEdits = [
        { billId: "wo-dst", editorVersion: 2, draftId: null, draftRevision: null },
        { billId: "wo-src", editorVersion: 0, draftId: null, draftRevision: null },
      ];

      await expect(
        new TillApi("", fetchStub).moveDishes("wo-src", ["line-1", "line-2"], toBillId, {
          expectedPartyRevision: 4,
          partyId: "v1",
          expectedEdits,
        }),
      ).resolves.toEqual({ billId: "wo-answer" });

      expect(fetchStub).toHaveBeenCalledWith(
        "/api/bills/wo-src/move-dishes",
        expect.objectContaining({
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            lineIds: ["line-1", "line-2"],
            toBillId,
            expectedPartyRevision: 4,
            partyId: "v1",
            expectedEdits,
          }),
        }),
      );
    },
  );

  it("mergeBills and moveDishes send originalDiscounts only when given, beside an invoice choice or none", async () => {
    const fetchStub = vi.fn(async () => jsonResponse({ billId: "wo-into" }));
    const api = new TillApi("", fetchStub);
    const revisions = { expectedEdits: [] };
    const choice = { keep: "from" as const, into: null, from: { taxId: "B12345678" } };

    await api.mergeBills("wo-into", "wo-from", revisions, undefined, "keep");
    await api.mergeBills("wo-into", "wo-from", revisions, choice, "discard");
    await api.moveDishes("wo-from", ["line-1"], "wo-into", revisions, undefined, "discard");
    await api.moveDishes("wo-from", ["line-1"], "wo-into", revisions, choice, "keep");
    await api.moveDishes("wo-from", ["line-1"], "wo-into", revisions, choice);

    const bodies = fetchStub.mock.calls.map((call) =>
      JSON.parse((call as unknown as [string, RequestInit])[1].body as string),
    );
    const moved = { lineIds: ["line-1"], toBillId: "wo-into", expectedEdits: [] };
    expect(bodies).toEqual([
      { fromBillId: "wo-from", expectedEdits: [], originalDiscounts: "keep" },
      {
        fromBillId: "wo-from",
        expectedEdits: [],
        invoiceChoice: choice,
        originalDiscounts: "discard",
      },
      { ...moved, originalDiscounts: "discard" },
      { ...moved, invoiceChoice: choice, originalDiscounts: "keep" },
      { ...moved, invoiceChoice: choice },
    ]);
    expect(Object.hasOwn(bodies[4], "originalDiscounts")).toBe(false);
  });

  it("moveDishes sends invoiceChoice only when given", async () => {
    const fetchStub = vi.fn(async () => jsonResponse({ billId: "wo-into" }));
    const api = new TillApi("", fetchStub);
    const revisions = { expectedEdits: [] };
    const choice = { keep: "from" as const, into: null, from: { taxId: "B12345678" } };

    await api.moveDishes("wo-from", ["line-1"], null, revisions, choice);
    await api.moveDishes("wo-from", ["line-1"], null, revisions);

    const bodies = fetchStub.mock.calls.map((call) =>
      JSON.parse((call as unknown as [string, RequestInit])[1].body as string),
    );
    expect(bodies[0]).toEqual({
      lineIds: ["line-1"],
      toBillId: null,
      expectedEdits: [],
      invoiceChoice: choice,
    });
    expect(bodies[1]).toEqual({ lineIds: ["line-1"], toBillId: null, expectedEdits: [] });
    expect(Object.hasOwn(bodies[1], "invoiceChoice")).toBe(false);
  });

  it("A803 bill names: setBillName PUTs the name, the party, its revision and the bill's editor expectation to the bill's /name route", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ revision: 4, billNumber: 2, billName: "Clint" }));
    const result = await new TillApi("", fetchStub).setBillName("wo-7", "Clint", {
      expectedPartyRevision: 3,
      partyId: "v1",
      expectedEdit: { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
    });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/bills/wo-7/name",
      expect.objectContaining({
        method: "PUT",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Clint",
          expectedPartyRevision: 3,
          partyId: "v1",
          expectedEdit: { billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null },
        }),
      }),
    );
    expect(result).toEqual({ revision: 4, billNumber: 2, billName: "Clint" });
  });

  it("mergeBills surfaces a refusal as { code }", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "bill.presented", params: { workingOrderId: "wo-from" } } },
          409,
        ),
      );

    await expect(
      new TillApi("", fetchStub).mergeBills("wo-into", "wo-from", {
        expectedEdits: [
          { billId: "wo-from", editorVersion: 0, draftId: null, draftRevision: null },
          { billId: "wo-into", editorVersion: 0, draftId: null, draftRevision: null },
        ],
      }),
    ).rejects.toMatchObject({ code: "bill.presented", workingOrderId: "wo-from" });
  });

  // --- Device mode: the httpOnly device cookie rides `credentials: "include"`, so these never send a
  // token themselves. ---

  it("join POSTs only { name } to /api/device/join and returns the id + the number", async () => {
    // ONLY the name goes up, and nothing about the venue comes back: the profile and the binding are
    // chosen in the dashboard's accept dialog, so the join call reads no menu.
    const result = { joinId: "jr-1", verificationNumber: "47" };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(result));

    const r = await new TillApi("", fetchStub).join("Front counter");

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/device/join",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Front counter" }),
      }),
    );
    expect(r).toEqual(result);
  });

  it("join surfaces { code } when the venue's pairing window is shut", async () => {
    const fetchStub = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "device.pairing_closed" } }), {
        status: 403,
      }),
    );

    await expect(new TillApi("", fetchStub).join("Front counter")).rejects.toMatchObject({
      code: "device.pairing_closed",
    });
  });

  it("reads the pairing window with a bodyless GET and the caller's signal", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ open: true }));
    const { signal } = new AbortController();
    const api = new TillApi("", fetchStub);
    expect(typeof api.pairingWindow).toBe("function");
    await expect(api.pairingWindow({ signal })).resolves.toEqual({ open: true });
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith(
      "/api/device/join/window",
      expect.objectContaining({ method: "GET", signal }),
    );
    expect(fetchStub.mock.calls[0]![1].body).toBeUndefined();
  });

  it("withdraws the named pairing request with the device cookie and caller's signal", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ status: "ended" }));
    const { signal } = new AbortController();
    await expect(new TillApi("", fetchStub).withdrawJoin("jr-1", { signal })).resolves.toEqual({
      status: "ended",
    });
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith(
      "/api/device/join/withdraw",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: '{"joinId":"jr-1"}',
        signal,
      }),
    );
  });

  it("joinStatus GETs /api/device/join/status with no body and returns the status", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ status: "approved" }));

    const r = await new TillApi("", fetchStub).joinStatus();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/device/join/status",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual({ status: "approved" });
  });

  it("getDeviceStationScreen GETs /api/device/station-screen and returns each station in order", async () => {
    // Typed so `tsc` checks the client mirror declares every field the server sends.
    const screen: DeviceStationScreen = {
      stations: [
        {
          id: "st-1",
          name: "Kitchen",
          available: true,
          today: { open: true, isDefault: true, byHand: null, sendsTo: null, why: "default" },
          queue: [
            {
              dining: "eat_in",
              kitchenNote: null,
              orderId: "wo-1",
              orderNumber: 7,
              label: "Table 4",
              queuedAt: "2026-08-17T10:00:00.000Z",
              status: "settled",
              thresholds: {
                warmAfterMinutes: 5,
                overdueAfterMinutes: 10,
                forgottenAfterMinutes: 15,
              },
              bumpMode: "line",
              items: [
                {
                  allergy: null,
                  id: "ti-1",
                  workingOrderLineId: "wol-1",
                  state: "queued",
                  name: "Paella",
                  quantity: "2.000",
                  course: null,
                  firedAt: "2026-08-17T10:00:00.000Z",
                  phase: "waiting",
                  requestedAt: "2026-08-17T10:00:00.000Z",
                  readyAt: null,
                  passControlled: false,
                  queuedAt: "2026-08-17T10:00:00.000Z",
                },
              ],
            },
          ],
          notices: [],
          printersDown: [
            { printerId: "pr-1", printerName: "Kitchen", since: "2026-08-17T10:00:00.000Z" },
          ],
        },
        { id: "st-2", name: "Deli", available: false, switchedOff: false },
      ],
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(screen));

    const r = await new TillApi("", fetchStub).getDeviceStationScreen();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/device/station-screen",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual(screen);
  });

  it("getDeviceStationScreen surfaces { code: 'device.unauthorized' } when the cookie is missing/rejected", async () => {
    const fetchStub = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "device.unauthorized" } }), {
        status: 401,
      }),
    );

    await expect(new TillApi("", fetchStub).getDeviceStationScreen()).rejects.toMatchObject({
      code: "device.unauthorized",
    });
  });

  it("getDeviceIdentity GETs /api/device/me and returns the device's non-secret identity", async () => {
    // Typed so `tsc` checks the client mirror declares every field the server sends.
    const identity: DeviceIdentity = {
      deviceId: "dev-1",
      formFactor: "kds",
      name: "Pase",
      profileId: "pr-pass",
      approvedProfiles: [{ id: "pr-pass", name: "Pase" }],
      kitchenScreens: [
        {
          kind: "pass",
          available: true,
          stations: [
            { id: "st-1", name: "Plancha", available: true },
            { id: "st-2", name: "Deli", available: false },
          ],
          zones: [{ id: "z-1", name: "Terrace", available: true }],
          showNonPassStations: true,
        },
        {
          kind: "station",
          available: false,
          stations: [],
          zones: null,
          showNonPassStations: true,
        },
      ],
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(identity));

    const r = await new TillApi("", fetchStub).getDeviceIdentity();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/device/me",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    expect(r).toEqual(identity);
  });

  it("getDeviceIdentity hands a caller's abort signal to fetch", async () => {
    const fetchStub = vi.fn<typeof fetch>(async () =>
      jsonResponse({ deviceId: "dev-1", formFactor: "pos", name: "Till", kitchenScreens: [] }),
    );
    const signal = new AbortController().signal;

    await new TillApi("", fetchStub).getDeviceIdentity({ signal });
    await new TillApi("", fetchStub).getDeviceIdentity({ signal, passive: true });

    expect(fetchStub.mock.calls.map(([url, init]) => [url, init?.signal])).toEqual([
      ["/api/device/me", signal],
      ["/api/device/me?passive=1", signal],
    ]);
  });

  it("getDeviceIdentity surfaces { code: 'device.unauthorized' } when the cookie is missing/rejected", async () => {
    const fetchStub = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "device.unauthorized" } }), {
        status: 401,
      }),
    );

    await expect(new TillApi("", fetchStub).getDeviceIdentity()).rejects.toMatchObject({
      code: "device.unauthorized",
    });
  });

  it("getDeviceEquipment GETs /api/device/equipment with the signal it is given", async () => {
    const equipment = { roles: [] };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(equipment));
    const signal = new AbortController().signal;

    const r = await new TillApi("", fetchStub).getDeviceEquipment({ signal });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/device/equipment",
      expect.objectContaining({ method: "GET", credentials: "include", signal }),
    );
    expect(r).toEqual(equipment);
  });

  it("getDeviceEquipment sends the device's clock at the call in x-waitron-device-clock, with no body", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ roles: [] }));
    const now = vi.spyOn(Date, "now").mockReturnValue(1_792_000_123_456);
    try {
      await new TillApi("", fetchStub).getDeviceEquipment();
    } finally {
      now.mockRestore();
    }

    const init = fetchStub.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe("GET");
    expect(init.headers).toEqual({ "x-waitron-device-clock": "1792000123456" });
    expect(init.body).toBeUndefined();
  });

  it("setDeviceEquipment PUTs the role, selection, way and takeover to /api/device/equipment and returns the equipment", async () => {
    const equipment = { roles: [] };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(equipment));
    const change = {
      role: "card_terminal",
      selection: { id: "R1" },
      via: "list",
      takeOver: true,
    } as const;

    const r = await new TillApi("", fetchStub).setDeviceEquipment(change);

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/device/equipment",
      expect.objectContaining({
        method: "PUT",
        credentials: "include",
        body: JSON.stringify(change),
      }),
    );
    expect(r).toEqual(equipment);
  });

  it("switchDeviceProfile POSTs the profile to /api/device/active-profile and returns what was stored", async () => {
    const stored = { activeProfileId: "pr-bar" };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(stored));

    const r = await new TillApi("", fetchStub).switchDeviceProfile("pr-bar");

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/device/active-profile",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify({ profileId: "pr-bar" }),
      }),
    );
    expect(r).toEqual(stored);
  });

  it("deviceAdvance POSTs { to } to the device ticket-item advance route (empty 204 body)", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));

    await expect(
      new TillApi("", fetchStub).deviceAdvance("ti-1", "preparing"),
    ).resolves.toBeUndefined();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/device/ticket-items/ti-1/advance",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ to: "preparing" }),
      }),
    );
  });

  it("deviceAdvance surfaces { code: 'device.forbidden_station' } for a foreign item", async () => {
    const fetchStub = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "device.forbidden_station" } }), {
        status: 403,
      }),
    );

    await expect(
      new TillApi("", fetchStub).deviceAdvance("ti-foreign", "ready"),
    ).rejects.toMatchObject({ code: "device.forbidden_station" });
  });

  // --- Per-user language preference ---

  it("getLocales GETs the public /api/locales list with the browser match", async () => {
    const body = {
      locales: [
        { code: "es-ES", label: "Spanish" },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: "es-ES",
      loginDefault: "en-GB",
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(body));

    const r = await new TillApi("", fetchStub).getLocales();

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/locales",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
    // A public read carries neither a request body nor a content-type header.
    const init = fetchStub.mock.calls[0]![1] as RequestInit;
    expect(init.body).toBeUndefined();
    expect(init.headers).toBeUndefined();
    expect(r).toEqual(body);
  });

  it("login response carries the operator's per-user locale (or null when unset)", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ personId: "u1", permissions: [], locale: "en-GB" }));
    const r = await new TillApi("", fetchStub).login("u1", "1234");
    expect(r.locale).toBe("en-GB");
  });

  it("putLocale PUTs the chosen code to /api/session/locale and resolves void on the 204", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const api = new TillApi("", fetchStub);

    const out = await api.putLocale("en-GB");

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/session/locale",
      expect.objectContaining({
        method: "PUT",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ locale: "en-GB" }),
      }),
    );
    expect(out).toBeUndefined();
  });

  it("reportBattery PUTs the level and charging state to /api/device/battery and resolves void on the 204", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const api = new TillApi("", fetchStub);

    const out = await api.reportBattery({ level: 82, charging: false });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/device/battery",
      expect.objectContaining({
        method: "PUT",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ level: 82, charging: false }),
      }),
    );
    expect(out).toBeUndefined();
  });

  it("reportBattery hands a caller's abort signal to fetch", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const signal = new AbortController().signal;

    await new TillApi("", fetchStub).reportBattery({ level: 82, charging: false }, { signal });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/device/battery",
      expect.objectContaining({ method: "PUT", signal }),
    );
  });
});

describe("TillApi: a seated party", () => {
  const post = (body: unknown) =>
    expect.objectContaining({
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("seatTable POSTs the guest count to the table's /seat route and returns the party and its tab", async () => {
    const answer = { partyId: "v1", tabId: "wo-1", revision: 0, orderNumber: 12 };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));

    await expect(new TillApi("", fetchStub).seatTable("tbl-1", 3)).resolves.toEqual(answer);

    expect(fetchStub).toHaveBeenCalledWith("/api/tables/tbl-1/seat", post({ guestCount: 3 }));
  });

  it("seatTable sends an explicit null when no guest count was given", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ partyId: "v1", tabId: "wo-1" }));

    await new TillApi("", fetchStub).seatTable("tbl-1", null);

    expect(fetchStub).toHaveBeenCalledWith("/api/tables/tbl-1/seat", post({ guestCount: null }));
  });

  it("seatAtTables sends the other tables with the guest count", async () => {
    const answer = { partyId: "v1", tabId: "wo-1", revision: 2, orderNumber: 12 };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));

    await expect(new TillApi("", fetchStub).seatAtTables("t1", 2, ["t2"])).resolves.toEqual(answer);

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/tables/t1/seat",
      post({ guestCount: 2, withTableIds: ["t2"] }),
    );
  });

  it("seatTable sends the name together with the guest count, note and confirmation", async () => {
    const answer = { partyId: "v1", tabId: "wo-1", revision: 0, orderNumber: 12, name: "Ana" };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));
    const api = new TillApi("", fetchStub);
    const options = { name: "Ana", kitchenNote: "Train", closedZoneId: "z1" };

    await expect(api.seatTable("t1", 3, options)).resolves.toEqual(answer);

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/tables/t1/seat",
      post({ guestCount: 3, ...options }),
    );
  });

  it("finishTable sends the complete closing edit observations", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ state: "closed" }));
    const expectedEdits = [
      { billId: "wo-1", editorVersion: 3, draftId: null, draftRevision: null },
      { billId: "wo-2", editorVersion: 8, draftId: null, draftRevision: null },
    ];
    await new TillApi("", fetchStub).finishTable("v1", 4, expectedEdits);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/finish",
      post({ expectedPartyRevision: 4, expectedEdits }),
    );
  });

  it("finishTable POSTs the revision it read to the party's /finish route", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ state: "closed" }));

    await expect(new TillApi("", fetchStub).finishTable("v1", 4, [])).resolves.toEqual({
      state: "closed",
    });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/finish",
      post({ expectedPartyRevision: 4, expectedEdits: [] }),
    );
  });

  it("finishTable surfaces the unpaid-bill refusal as { code }", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "party.bill_outstanding" } }, 409));

    await expect(new TillApi("", fetchStub).finishTable("v1", 4, [])).rejects.toMatchObject({
      code: "party.bill_outstanding",
      status: 409,
    });
  });

  it("finishTable sends each confirmed paid dish and the refund authorizer in one closing command", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ state: "closed" }));
    const expectedEdits = [
      { billId: "wo-1", editorVersion: 3, draftId: null, draftRevision: null },
    ];
    const resolution = {
      submissionId: "finish-1",
      cancellations: [
        {
          lineId: "line-1",
          quantity: "2",
          expectedBillRevision: 8,
          expectedContext: {
            billStatus: "settled" as const,
            stage: "not_started" as const,
            components: [
              {
                allergy: null,
                id: "ticket-1",
                lineId: "line-1",
                state: "queued" as const,
                firedAt: "2026-10-19T12:00:00.000Z",
                requestedAt: null,
                stationId: "station-1",
                quantity: "3",
                kitchenQuantity: "3",
                servedQuantity: "1",
                cancelledQuantity: "0",
              },
            ],
          },
          preparationStarted: false,
          removeCharge: true,
          reasonId: "not-served",
          note: "Guests left",
        },
      ],
      approver: { personId: "supervisor-1", pin: "1234" },
    };
    await expect(
      new TillApi("", fetchStub).finishTable("v1", 4, expectedEdits, resolution),
    ).resolves.toEqual({ state: "closed" });
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/finish",
      post({
        expectedPartyRevision: 4,
        expectedEdits,
        ...resolution,
      }),
    );
  });

  it("finishTable cancels a closing request with its caller's abort signal", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ state: "closed" }));
    const signal = new AbortController().signal;
    await new TillApi("", fetchStub).finishTable("v1", 4, [], undefined, { signal });
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/finish",
      expect.objectContaining({
        method: "POST",
        signal,
      }),
    );
  });

  it("endMeal POSTs the bill, revision, edits, submission and printAnyway to the party's /end-meal route", async () => {
    const request: EndMealRequest = {
      billId: "wo-1",
      expectedPartyRevision: 4,
      expectedEdits: [],
      submissionId: "11111111-1111-4111-8111-111111111111",
      printAnyway: true,
      shownInvoice: null,
    };
    const answer: EndedMeal = {
      revision: 5,
      workingOrderId: "wo-1",
      saleId: "s-1",
      invoiceNumber: "F-0007",
      total: "30.00",
      owed: "30.00",
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));
    const signal = new AbortController().signal;

    await expect(new TillApi("", fetchStub).endMeal("v1", request, { signal })).resolves.toEqual(
      answer,
    );
    expect(fetchStub).toHaveBeenCalledWith("/api/parties/v1/end-meal", post(request));
    expect(fetchStub.mock.calls[0]![1]).toMatchObject({ signal });
  });

  it("endMeal surfaces a refusal as { code } with its params spread beside it", async () => {
    const fetchStub = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: "meal_end.unserved_dishes",
            params: { workingOrderId: "wo-1", dishes: [] },
          },
        },
        409,
      ),
    );

    await expect(
      new TillApi("", fetchStub).endMeal("v1", {
        billId: "wo-1",
        expectedPartyRevision: 4,
        expectedEdits: [],
        submissionId: "11111111-1111-4111-8111-111111111111",
        shownInvoice: null,
      }),
    ).rejects.toMatchObject({
      code: "meal_end.unserved_dishes",
      status: 409,
      workingOrderId: "wo-1",
      dishes: [],
    });
  });

  it("lookUpInvoices encodes the query and returns filed invoice facts with the read signal", async () => {
    const body = {
      invoices: [
        {
          workingOrderId: "bill-1",
          invoiceNumber: "FF/12",
          issuedAt: "2026-10-05T12:00:00Z",
          customerName: "Customer Ltd",
          total: "3.00",
        },
      ],
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(body));
    const controller = new AbortController();
    const result = await new TillApi("", fetchStub).lookUpInvoices("FF/12 & O'Brien", {
      signal: controller.signal,
    });
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/invoices/lookup?q=FF%2F12%20%26%20O'Brien",
      expect.objectContaining({ method: "GET", credentials: "include", signal: controller.signal }),
    );
    expect(result).toEqual(body);
  });

  it("lookUpInvoices preserves a refused search", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "management.request_invalid", params: { field: "q" } } },
          400,
        ),
      );
    await expect(new TillApi("", fetchStub).lookUpInvoices(" ")).rejects.toMatchObject({
      code: "management.request_invalid",
      status: 400,
      field: "q",
    });
  });

  it("markTableCleared POSTs to the table's /cleared route with no body (empty 204 body)", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));

    await expect(new TillApi("", fetchStub).markTableCleared("t4")).resolves.toBeUndefined();

    expect(fetchStub).toHaveBeenCalledWith("/api/tables/t4/cleared", {
      signal: expect.any(AbortSignal),
      method: "POST",
      credentials: "include",
    });
  });

  it("markTableCleared surfaces a missing table as { code }", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "table.not_found" } }, 404));

    await expect(new TillApi("", fetchStub).markTableCleared("t4")).rejects.toMatchObject({
      code: "table.not_found",
      status: 404,
    });
  });

  it("getPartyBills GETs the party's bills", async () => {
    const bills = [
      {
        workingOrderId: "wo-1",
        partyId: "v1",
        label: null,
        billNumber: 1,
        billName: null,
        status: "settled",
        total: "14.00",
        outstanding: "0.00",
        hasPayments: false,
        receiptAvailable: true,
      },
    ];
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(bills));

    await expect(new TillApi("", fetchStub).getPartyBills("v1")).resolves.toEqual(bills);

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/bills",
      expect.objectContaining({ method: "GET" }),
    );
  });

  const groups = [
    {
      allergy: null,
      courseIds: [],
      id: "g1",
      position: 1,
      displayNumber: 1,
      numberPartyId: "v1",
      state: "fired",
      firedAt: "2026-09-27T10:00:00.000Z",
      remindAt: null,
      lineIds: ["l1"],
      summary: "2 × Beer",
    },
    {
      allergy: null,
      courseIds: [],
      id: "g2",
      position: 2,
      displayNumber: 2,
      numberPartyId: "v1",
      state: "held",
      firedAt: null,
      remindAt: null,
      lineIds: ["l2", "l3"],
      summary: "1 × Cake, 1 × Flan",
    },
  ];

  it("listGroups GETs the party's order groups, the revision they were read at and the kitchen tickets that have not printed", async () => {
    const printProblems = [
      {
        workingOrderId: "wo-4",
        stationId: "st-1",
        stationName: "Kitchen",
        since: "2026-09-27T12:00:00.000Z",
      },
    ];
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ revision: 6, groups, printProblems }));

    await expect(new TillApi("", fetchStub).listGroups("v1")).resolves.toEqual({
      revision: 6,
      groups,
      printProblems,
    });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/groups",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
  });

  it("requires the observed bill editing state on direct group submissions", () => {
    type Submission = Parameters<TillApi["submitGroups"]>[1];
    expectTypeOf<Submission>().toHaveProperty("expectedEdit").toEqualTypeOf<BillEditExpected>();
    expectTypeOf<Omit<Submission, "expectedEdit">>().not.toMatchTypeOf<Submission>();
  });

  it("submitGroups POSTs the submission, the revision read and each group's lines and release, and returns the tab they landed on", async () => {
    const answer = { tabId: "wo-2", revision: 7, groups };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));
    const body = {
      submissionId: "sub-1",
      expectedPartyRevision: 6,
      expectedEdit: { billId: "wo-2", editorVersion: 2, draftId: null, draftRevision: null },
      groups: [
        { lines: [{ menuItemId: "mi-cana", quantity: "2" }], release: "fire" as const },
        {
          lines: [
            { menuItemId: "mi-cake", quantity: "1" },
            { menuItemId: "mi-flan", quantity: "1", courseId: "c-postres" },
          ],
          release: "hold" as const,
        },
      ],
    };

    await expect(new TillApi("", fetchStub).submitGroups("v1", body)).resolves.toEqual(answer);

    expect(fetchStub).toHaveBeenCalledWith("/api/parties/v1/groups", post(body));
  });

  it("submitGroups sends joinGroupId when adding to a held group", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ tabId: "wo-1", revision: 8, groups }));
    const body = {
      submissionId: "sub-2",
      expectedPartyRevision: 7,
      expectedEdit: { billId: "wo-1", editorVersion: 3, draftId: null, draftRevision: null },
      groups: [{ lines: [{ menuItemId: "mi-cake", quantity: "1" }], release: "hold" as const }],
      joinGroupId: "g2",
    };

    await new TillApi("", fetchStub).submitGroups("v1", body);

    expect(fetchStub).toHaveBeenCalledWith("/api/parties/v1/groups", post(body));
  });

  it("submitGroups surfaces a stale revision as { code }", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "party.out_of_date" } }, 409));

    await expect(
      new TillApi("", fetchStub).submitGroups("v1", {
        submissionId: "sub-3",
        expectedPartyRevision: 1,
        expectedEdit: { billId: "wo-1", editorVersion: 4, draftId: null, draftRevision: null },
        groups: [{ lines: [{ menuItemId: "mi-cake", quantity: "1" }], release: "fire" }],
      }),
    ).rejects.toMatchObject({ code: "party.out_of_date", status: 409 });
  });

  it.each([
    ["markServed", "served"],
    ["unmarkServed", "unserved"],
  ] as const)(
    "%s POSTs the submission, revision and items to the party's /%s route and returns its revision",
    async (method, path) => {
      const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ revision: 5 }));
      const items = [{ lineId: "line-2", quantity: "2" }];

      await expect(
        new TillApi("", fetchStub)[method]("v1", items, {
          submissionId: "sub-1",
          expectedPartyRevision: 4,
        }),
      ).resolves.toEqual({ revision: 5 });

      expect(fetchStub).toHaveBeenCalledWith(
        `/api/parties/v1/${path}`,
        post({ submissionId: "sub-1", expectedPartyRevision: 4, items }),
      );
    },
  );

  it("markGroupServed POSTs the submission and revision to the group's /served route", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ revision: 7 }));

    await expect(
      new TillApi("", fetchStub).markGroupServed("v1", "g2", {
        submissionId: "sub-2",
        expectedPartyRevision: 6,
      }),
    ).resolves.toEqual({ revision: 7 });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/groups/g2/served",
      post({ submissionId: "sub-2", expectedPartyRevision: 6 }),
    );
  });

  it("snoozeGroup POSTs the submission, revision and minutes to the group's /snooze route", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ revision: 8 }));

    await expect(
      new TillApi("", fetchStub).snoozeGroup("v1", "g3", 5, {
        submissionId: "sub-6",
        expectedPartyRevision: 7,
      }),
    ).resolves.toEqual({ revision: 8 });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/groups/g3/snooze",
      post({ submissionId: "sub-6", expectedPartyRevision: 7, minutes: 5 }),
    );
  });

  it("unsnoozeGroup POSTs the submission and revision to the group's /unsnooze route", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ revision: 9 }));

    await expect(
      new TillApi("", fetchStub).unsnoozeGroup("v1", "g3", {
        submissionId: "sub-7",
        expectedPartyRevision: 8,
      }),
    ).resolves.toEqual({ revision: 9 });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/groups/g3/unsnooze",
      post({ submissionId: "sub-7", expectedPartyRevision: 8 }),
    );
  });

  it("requestBill POSTs the submission, revision and whether the bill is asked for to the party's /bill-request route", async () => {
    const answer = { revision: 4, billRequestedAt: "2026-09-30T20:00:00.000Z" };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));

    await expect(
      new TillApi("", fetchStub).requestBill("v1", {
        submissionId: "sub-8",
        expectedPartyRevision: 3,
        requested: true,
      }),
    ).resolves.toEqual(answer);

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/bill-request",
      post({ submissionId: "sub-8", expectedPartyRevision: 3, requested: true }),
    );
  });

  it("requestBill passes the caller's abort signal", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ revision: 4, billRequestedAt: null }));
    const signal = new AbortController().signal;
    const command = { submissionId: "sub-9", expectedPartyRevision: 4, requested: false };

    await new TillApi("", fetchStub).requestBill("v1", command, { signal });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/bill-request",
      expect.objectContaining({ method: "POST", body: JSON.stringify(command), signal }),
    );
  });

  it("readCurrentOrders GETs the party's Current orders", async () => {
    const answer = {
      courseLateness: [
        {
          workingOrderId: "wo-1",
          groupId: "g1",
          courseId: null,
          band: "forgotten",
          waitingSince: "2026-09-28T19:50:00.000Z",
        },
      ] satisfies CurrentOrders["courseLateness"],
      hasGroups: true,
      nextDisplayNumber: 2,
      retainedCourses: [],
      revision: 6,
      reminder: { groupId: "g2", dueAt: "2026-09-28T20:15:00.000Z" },
      groups: [
        {
          allergy: null,
          id: "g1",
          position: 1,
          displayNumber: 1,
          numberPartyId: "v1",
          state: "fired",
          firedAt: "2026-09-28T19:50:00.000Z",
          remindAt: null,
          sentAt: "2026-09-28T19:50:00.000Z",
          sentBy: "Luis",
          rows: [
            {
              lineId: "l1",
              workingOrderId: "wo-1",
              lineNo: 1,
              name: "Croquettes",
              quantity: "4.000",
              unitPrecision: 0,
              servedQuantity: "2.000",
              servedAt: null,
              released: true,
              kitchen: { state: "queued", firedAt: "2026-09-28T19:50:00.000Z" },
              note: null,
              extras: [],
            },
          ],
        },
      ],
      ungrouped: [],
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));

    await expect(new TillApi("", fetchStub).readCurrentOrders("v1")).resolves.toEqual(answer);

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/current-orders",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
  });

  it("markServed surfaces more than is left to serve as { code }", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "tab.serve_quantity_invalid" } }, 400));

    await expect(
      new TillApi("", fetchStub).markServed("v1", [{ lineId: "line-2", quantity: "9" }], {
        submissionId: "sub-3",
        expectedPartyRevision: 4,
      }),
    ).rejects.toMatchObject({ code: "tab.serve_quantity_invalid", status: 400 });
  });

  it("fireGroup POSTs the submission and revision to the group's /fire route and returns the party's revision", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ revision: 9 }));

    await expect(
      new TillApi("", fetchStub).fireGroup("v1", "g2", {
        submissionId: "sub-4",
        expectedPartyRevision: 8,
      }),
    ).resolves.toEqual({ revision: 9 });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/groups/g2/fire",
      post({ submissionId: "sub-4", expectedPartyRevision: 8 }),
    );
  });

  it("fireHeldLine sends one whole dish with its revision and preserves service refusals", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ revision: 9 }))
      .mockResolvedValueOnce(jsonResponse({ error: { code: "group.not_held" } }, 409));
    const api = new TillApi("", fetchStub);
    const command = { submissionId: "sub-line", expectedPartyRevision: 8 };
    await expect(api.fireHeldLine("v1", "line-2", command)).resolves.toEqual({ revision: 9 });
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/groups/fire-line",
      post({ ...command, lineId: "line-2" }),
    );
    await expect(api.fireHeldLine("v1", "line-2", command)).rejects.toMatchObject({
      code: "group.not_held",
      status: 409,
    });
  });

  it("sends the grouped Fire now selection to both preview and write", async () => {
    const fetchStub = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ revision: 8 }))
      .mockResolvedValueOnce(jsonResponse({ revision: 9 }));
    const api = new TillApi("", fetchStub);
    const lineId = "line-2";
    const lineIds = ["line-2", "line-3", "line-4"];
    const command = { submissionId: "sub-row", expectedPartyRevision: 8 };
    await api.previewPartyAllergy("v1", { kind: "held-line", lineId, lineIds });
    await api.fireHeldLine("v1", lineId, { ...command, lineIds });
    expect(fetchStub).toHaveBeenNthCalledWith(
      1,
      "/api/parties/v1/allergy/send-preview",
      post({ kind: "held-line", lineId, lineIds }),
    );
    const [url, request] = fetchStub.mock.calls[1]!;
    expect(url).toBe("/api/parties/v1/groups/fire-line");
    expect(request?.method).toBe("POST");
    expect(JSON.parse(String(request?.body))).toEqual({ ...command, lineId, lineIds });
  });

  it("fireGroup surfaces an already-fired group as { code }", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "group.not_held" } }, 409));

    await expect(
      new TillApi("", fetchStub).fireGroup("v1", "g1", {
        submissionId: "sub-5",
        expectedPartyRevision: 8,
      }),
    ).rejects.toMatchObject({ code: "group.not_held", status: 409 });
  });

  it.each([
    ["bumpGroupReady", "ready"],
    ["markGroupAway", "away"],
  ] as const)(
    "keeps retired %s absent or sends the group's /%s request with its revision",
    async (method, step) => {
      const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ revision: 11 }));
      if (step === "away") {
        expect(method in new TillApi("", fetchStub)).toBe(false);
        expect(fetchStub).not.toHaveBeenCalled();
        return;
      }

      await expect(
        new TillApi("", fetchStub)[method]("v1", "g2", {
          submissionId: "sub-9",
          expectedPartyRevision: 10,
        }),
      ).resolves.toEqual({ revision: 11 });

      expect(fetchStub).toHaveBeenCalledWith(
        `/api/parties/v1/groups/g2/${step}`,
        post({ submissionId: "sub-9", expectedPartyRevision: 10 }),
      );
    },
  );

  it.each([
    ["fireDeviceCourse", "fire"],
    ["bumpDeviceBillReady", "ready"],
    ["markDeviceCourseAway", "away"],
  ] as const)(
    "keeps retired %s absent or sends the kitchen display's bill /%s request",
    async (method, step) => {
      const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
      if (step !== "ready") {
        expect(method in new TillApi("", fetchStub)).toBe(false);
        expect(fetchStub).not.toHaveBeenCalled();
        return;
      }

      await expect(new TillApi("", fetchStub)[method]("wo1")).resolves.toBeUndefined();

      expect(fetchStub).toHaveBeenCalledWith(`/api/device/orders/wo1/${step}`, post({}));
    },
  );

  it.each([
    ["fireDeviceGroup", "fire"],
    ["bumpDeviceGroupReady", "ready"],
    ["markDeviceGroupAway", "away"],
  ] as const)(
    "keeps retired %s absent or sends the kitchen display's group /%s request with its revision",
    async (method, step) => {
      const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ revision: 11 }));
      if (step !== "ready") {
        expect(method in new TillApi("", fetchStub)).toBe(false);
        expect(fetchStub).not.toHaveBeenCalled();
        return;
      }

      await expect(
        new TillApi("", fetchStub)[method]("v1", "g2", {
          submissionId: "sub-9",
          expectedPartyRevision: 10,
        }),
      ).resolves.toEqual({ revision: 11 });

      expect(fetchStub).toHaveBeenCalledWith(
        `/api/device/parties/v1/groups/g2/${step}`,
        post({ submissionId: "sub-9", expectedPartyRevision: 10 }),
      );
    },
  );

  it("A773 retained group Ready surfaces a stale revision as { code }", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "party.out_of_date" } }, 409));

    await expect(
      new TillApi("", fetchStub).bumpGroupReady("v1", "g2", {
        submissionId: "sub-10",
        expectedPartyRevision: 3,
      }),
    ).rejects.toMatchObject({ code: "party.out_of_date", status: 409 });
  });

  it("reorderGroups PUTs the held groups in their new order and returns the party's revision", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ revision: 10 }));

    await expect(
      new TillApi("", fetchStub).reorderGroups("v1", ["g3", "g2"], {
        submissionId: "sub-6",
        expectedPartyRevision: 9,
      }),
    ).resolves.toEqual({ revision: 10 });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/groups/order",
      expect.objectContaining({
        method: "PUT",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          submissionId: "sub-6",
          expectedPartyRevision: 9,
          heldGroupIds: ["g3", "g2"],
        }),
      }),
    );
  });

  it("splitHeldLineIntoUnits sends one revision-checked command for the whole stored line", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ revision: 11 }));
    const api = new TillApi("", fetchStub);
    await expect(
      api.splitHeldLineIntoUnits("v1", "l2", {
        submissionId: "split-1",
        expectedPartyRevision: 10,
        expectedEdit: { billId: "wo-4", editorVersion: 3, draftId: null, draftRevision: null },
      }),
    ).resolves.toEqual({ revision: 11 });
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith(
      "/api/parties/v1/groups/split-line",
      post({
        submissionId: "split-1",
        expectedPartyRevision: 10,
        expectedEdit: { billId: "wo-4", editorVersion: 3, draftId: null, draftRevision: null },
        lineId: "l2",
      }),
    );
  });

  it("moveLinesToGroup POSTs the moves and the target group, or a new one, and returns the party's revision", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ revision: 11 }))
      .mockResolvedValueOnce(jsonResponse({ revision: 12 }));
    const api = new TillApi("", fetchStub);
    const moves = [{ lineId: "l2", quantity: "1" }];

    await expect(
      api.moveLinesToGroup(
        "v1",
        moves,
        { groupId: "g3" },
        {
          submissionId: "sub-7",
          expectedPartyRevision: 10,
          expectedEdits: [{ billId: "wo-4", editorVersion: 3, draftId: null, draftRevision: null }],
        },
      ),
    ).resolves.toEqual({ revision: 11 });
    await expect(
      api.moveLinesToGroup("v1", moves, "new", {
        submissionId: "sub-8",
        expectedPartyRevision: 11,
        expectedEdits: [{ billId: "wo-4", editorVersion: 3, draftId: null, draftRevision: null }],
      }),
    ).resolves.toEqual({ revision: 12 });

    expect(fetchStub).toHaveBeenNthCalledWith(
      1,
      "/api/parties/v1/groups/move",
      post({
        submissionId: "sub-7",
        expectedPartyRevision: 10,
        expectedEdits: [{ billId: "wo-4", editorVersion: 3, draftId: null, draftRevision: null }],
        moves,
        target: { groupId: "g3" },
      }),
    );
    expect(fetchStub).toHaveBeenNthCalledWith(
      2,
      "/api/parties/v1/groups/move",
      post({
        submissionId: "sub-8",
        expectedPartyRevision: 11,
        expectedEdits: [{ billId: "wo-4", editorVersion: 3, draftId: null, draftRevision: null }],
        moves,
        target: "new",
      }),
    );
  });

  it.each([
    [
      "moveGuests",
      (api: TillApi) =>
        api.moveGuests("v1", "tbl-9", {
          expectedPartyRevision: 3,
          expectedEdits: [{ billId: "wo-1", editorVersion: 2, draftId: null, draftRevision: null }],
        }),
      "/api/parties/v1/move",
      {
        toTableId: "tbl-9",
        expectedPartyRevision: 3,
        expectedEdits: [{ billId: "wo-1", editorVersion: 2, draftId: null, draftRevision: null }],
      },
    ],
    [
      "joinTables",
      (api: TillApi) =>
        api.joinTables("v1", "tbl-9", {
          expectedPartyRevision: 3,
          expectedEdits: [{ billId: "wo-1", editorVersion: 2, draftId: null, draftRevision: null }],
        }),
      "/api/parties/v1/join",
      {
        tableId: "tbl-9",
        expectedPartyRevision: 3,
        expectedEdits: [{ billId: "wo-1", editorVersion: 2, draftId: null, draftRevision: null }],
      },
    ],
    [
      "mergeBills",
      (api: TillApi) =>
        api.mergeBills("wo-into", "wo-from", {
          expectedPartyRevision: 3,
          partyId: "v1",
          expectedEdits: [
            { billId: "wo-from", editorVersion: 0, draftId: null, draftRevision: null },
            { billId: "wo-into", editorVersion: 0, draftId: null, draftRevision: null },
          ],
        }),
      "/api/bills/wo-into/merge",
      {
        fromBillId: "wo-from",
        expectedPartyRevision: 3,
        partyId: "v1",
        expectedEdits: [
          { billId: "wo-from", editorVersion: 0, draftId: null, draftRevision: null },
          { billId: "wo-into", editorVersion: 0, draftId: null, draftRevision: null },
        ],
      },
    ],
    [
      "moveDishes",
      (api: TillApi) =>
        api.moveDishes("wo-7", ["line-1"], null, {
          expectedPartyRevision: 3,
          partyId: "v1",
          expectedEdits: [{ billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null }],
        }),
      "/api/bills/wo-7/move-dishes",
      {
        lineIds: ["line-1"],
        toBillId: null,
        expectedPartyRevision: 3,
        partyId: "v1",
        expectedEdits: [{ billId: "wo-7", editorVersion: 0, draftId: null, draftRevision: null }],
      },
    ],
  ] as const)("%s sends the party revisions it was given", async (_name, call, path, body) => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ billId: "c1" }));

    await call(new TillApi("", fetchStub));

    expect(fetchStub).toHaveBeenCalledWith(path, post(body));
  });
});

describe("TillApi: a party's drafts", () => {
  const send = (method: string, body: unknown) =>
    expect.objectContaining({
      method,
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  const beer = {
    slot: 0,
    joinGroupId: null,
    afterGroupId: null,
    menuItemId: "mi-beer",
    variantId: null,
    menuVersionId: "mv-7",
    options: [],
    extras: [],
    note: null,
    quantity: "1",
    courseId: null,
    noMerge: false,
  };
  const draft = {
    id: "d1",
    partyId: "v1",
    billId: "wo-4",
    ownerId: "p-alex",
    ownerName: "Alex",
    revision: 1,
    lines: [{ ...beer, id: "dl-1", quantity: "1.000", unavailable: false }],
  };

  const emptyEdit = { billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null };
  const observed = { billId: "wo-4", editorVersion: 1, draftId: "d1", draftRevision: 1 };
  const edit = { ...observed, editorId: "p-alex", editorName: "Alex" };
  const takeover = { revision: 1, expectedEdit: observed, submissionId: "takeover-1" };

  it("getSplitSources reads the party's route and hands a caller's abort signal to fetch", async () => {
    const answer = { partyRevision: 3, bills: [] };
    const fetchStub = vi.fn().mockResolvedValueOnce(jsonResponse(answer));
    const signal = new AbortController().signal;

    await expect(new TillApi("", fetchStub).getSplitSources("v1", { signal })).resolves.toEqual(
      answer,
    );

    expect(fetchStub).toHaveBeenCalledExactlyOnceWith("/api/parties/v1/split-sources", {
      method: "GET",
      credentials: "include",
      signal,
    });
  });

  it("listDrafts and saveDraft hand a caller's abort signal to fetch", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ drafts: [], billEdits: [] }))
      .mockResolvedValueOnce(jsonResponse({ draft, edit }));
    const api = new TillApi("", fetchStub);
    const signal = new AbortController().signal;

    await api.listDrafts("v1", { signal });
    await api.saveDraft(
      "v1",
      {
        billId: "wo-4",
        draftId: null,
        revision: 0,
        expectedEdit: emptyEdit,
        lines: [beer],
      },
      { signal },
    );

    expect(fetchStub.mock.calls.map(([, init]) => init?.signal)).toEqual([signal, signal]);
  });

  it("listDrafts GETs every open draft on the party and answers the list", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ drafts: [draft], billEdits: [edit] }));

    await expect(new TillApi("", fetchStub).listDrafts("v1")).resolves.toEqual({
      drafts: [draft],
      billEdits: [edit],
    });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/drafts",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
  });

  it("saveDraft PUTs a new draft as draftId null at revision 0, and answers the saved draft", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ draft, edit }));

    await expect(
      new TillApi("", fetchStub).saveDraft("v1", {
        billId: "wo-4",
        draftId: null,
        revision: 0,
        expectedEdit: emptyEdit,
        lines: [beer],
      }),
    ).resolves.toEqual({ draft, edit });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/drafts",
      send("PUT", {
        billId: "wo-4",
        draftId: null,
        revision: 0,
        expectedEdit: emptyEdit,
        lines: [beer],
      }),
    );
  });

  it("saveDraft PUTs an existing draft's id and the revision it was read at", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ draft: { ...draft, revision: 2 }, edit: { ...edit, draftRevision: 2 } }),
      );

    await new TillApi("", fetchStub).saveDraft("v1", {
      billId: "wo-4",
      draftId: "d1",
      revision: 1,
      expectedEdit: observed,
      lines: [],
    });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/drafts",
      send("PUT", {
        billId: "wo-4",
        draftId: "d1",
        revision: 1,
        expectedEdit: observed,
        lines: [],
      }),
    );
  });

  it("saveDraft surfaces a takeover with the new owner's id and name", async () => {
    const fetchStub = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: "draft.taken_over",
            params: { draftId: "d1", ownerId: "p-sam", ownerName: "Sam" },
          },
        },
        409,
      ),
    );

    await expect(
      new TillApi("", fetchStub).saveDraft("v1", {
        billId: "wo-4",
        draftId: "d1",
        revision: 1,
        expectedEdit: observed,
        lines: [beer],
      }),
    ).rejects.toEqual({
      code: "draft.taken_over",
      status: 409,
      draftId: "d1",
      ownerId: "p-sam",
      ownerName: "Sam",
    });
  });

  it("saveDraft surfaces a stale revision with the draft's current one", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "draft.out_of_date", params: { draftId: "d1", revision: 3 } } },
          409,
        ),
      );

    await expect(
      new TillApi("", fetchStub).saveDraft("v1", {
        billId: "wo-4",
        draftId: null,
        revision: 0,
        expectedEdit: emptyEdit,
        lines: [beer],
      }),
    ).rejects.toEqual({ code: "draft.out_of_date", status: 409, draftId: "d1", revision: 3 });
  });

  it("takeOverDraft POSTs the revision it read to the draft's /take-over route and answers the draft now held", async () => {
    const taken = { ...draft, ownerId: "p-sam", ownerName: "Sam", revision: 2 };
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ draft: taken, edit: { ...edit, draftRevision: 2 } }));

    await expect(new TillApi("", fetchStub).takeOverDraft("v1", "d1", takeover)).resolves.toEqual({
      draft: taken,
      edit: { ...edit, draftRevision: 2 },
    });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/drafts/d1/take-over",
      send("POST", takeover),
    );
  });

  it("takeOverDraft hands a caller's abort signal to fetch", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ draft, edit }));
    const caller = new AbortController();
    const { signal } = caller;

    await new TillApi("", fetchStub).takeOverDraft("v1", "d1", takeover, { signal });

    caller.abort();
    expect(fetchStub.mock.calls[0]![1]?.signal?.reason).toBe(signal.reason);
  });

  it("submitDraft POSTs the submission, both revisions and each group's line ids, and answers the groups and what is left", async () => {
    const answer = {
      tabId: "wo-1",
      revision: 5,
      groups: [
        {
          allergy: null,
          courseIds: [],
          id: "g1",
          position: 1,
          state: "fired",
          firedAt: "2026-09-28T10:00:00.000Z",
          remindAt: null,
          lineIds: ["l1"],
          summary: "1 × Beer",
        },
      ],
      draft: null,
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));
    const body = {
      submissionId: "sub-1",
      dining: "eat_in" as const,
      expectedPartyRevision: 4,
      draftRevision: 2,
      expectedEdit: { ...observed, draftRevision: 2 },
      groups: [
        { lineIds: ["dl-1"], release: "fire" as const },
        { lineIds: ["dl-2", "dl-3"], release: "hold" as const },
      ],
    };

    await expect(new TillApi("", fetchStub).submitDraft("v1", "d1", body)).resolves.toEqual(answer);

    expect(fetchStub).toHaveBeenCalledWith("/api/parties/v1/drafts/d1/submit", send("POST", body));
  });

  it("submitDraft sends joinGroupId when adding to a held group, and the caller's abort signal", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ tabId: "wo-1", revision: 6, groups: [], draft }));
    const body = {
      submissionId: "sub-2",
      dining: "eat_in" as const,
      expectedPartyRevision: 5,
      draftRevision: 3,
      expectedEdit: { ...observed, draftRevision: 3 },
      groups: [{ lineIds: ["dl-1"], release: "hold" as const }],
      joinGroupId: "g2",
    };
    const signal = new AbortController().signal;

    await new TillApi("", fetchStub).submitDraft("v1", "d1", body, { signal });

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/drafts/d1/submit",
      expect.objectContaining({ method: "POST", body: JSON.stringify(body), signal }),
    );
  });

  it("submitDraft sends the bill the lines go on when the person chose one", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ tabId: "wo-2", revision: 6, groups: [], draft: null }));
    const body = {
      submissionId: "sub-3",
      dining: "eat_in" as const,
      expectedPartyRevision: 5,
      draftRevision: 3,
      expectedEdit: { ...observed, draftRevision: 3 },
      groups: [{ lineIds: ["dl-1"], release: "fire" as const }],
      billId: "wo-2",
    };

    await new TillApi("", fetchStub).submitDraft("v1", "d1", body);

    expect(fetchStub).toHaveBeenCalledWith(
      "/api/parties/v1/drafts/d1/submit",
      expect.objectContaining({ method: "POST", body: JSON.stringify(body) }),
    );
  });

  it("submitDraft surfaces a stale party as { code }", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "party.out_of_date" } }, 409));

    await expect(
      new TillApi("", fetchStub).submitDraft("v1", "d1", {
        dining: "eat_in",
        submissionId: "sub-3",
        expectedPartyRevision: 1,
        draftRevision: 2,
        expectedEdit: { ...observed, draftRevision: 2 },
        groups: [{ lineIds: ["dl-1"], release: "fire" }],
      }),
    ).rejects.toMatchObject({ code: "party.out_of_date", status: 409 });
  });
});

describe("isNetworkFailure", () => {
  it("is true for a fetch TypeError or an AbortError, false for a server {code}", () => {
    expect(isNetworkFailure(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkFailure(new DOMException("aborted", "AbortError"))).toBe(true);
    expect(isNetworkFailure({ code: "sale.empty_basket" })).toBe(false);
    expect(isNetworkFailure(new Error("x"))).toBe(false);
  });
});

type LiveModifier = TillMenuOffer["offeredModifiers"][number];

describe("menuOfferToTillProduct", () => {
  it("carries the offer's ordered lists through, in the order they arrive", () => {
    // The order IS the product's own attachment order. Three different texts per name, so a reader of
    // the wrong one fails.
    const extras: LiveModifier = {
      kind: "extras",
      id: "list-extras",
      name: "Extras",
      customerName: { es: "Extras carta" },
      kitchenName: "Extras KDS",
      minPicks: 0,
      maxPicks: 2,
      items: [
        {
          presentation: {
            name: "Bacon",
            customerName: { es: "Bacon carta" },
            kitchenName: "Bacon KDS",
            variantName: null,
            variantCustomerName: null,
            variantKitchenName: null,
          },
          portion: "1",
          unit: {
            staffName: "Staff unit",
            staffAbbreviation: "su",
            name: { en: "Each", es: "Unidad", ca: "Unitat", eu: "Unitatea", gl: "Unidade" },
            hardwareUnit: null,
            id: "00000000-0000-0000-0000-000000000001",
            abbreviation: { en: "ea", es: "ud", ca: "u", eu: "u", gl: "u" },
            precision: 0,
          },
          productId: "p-bacon",
          name: "Bacon",
          customerName: { es: "Bacon carta" },
          kitchenName: "Bacon KDS",
          price: "1.50",
          maxQuantity: 1,
          preselected: false,
          addAllergens: null,
          suitableFor: [],
          image: null,
          available: true,
        },
      ],
    };
    const options: LiveModifier = {
      kind: "options",
      id: "list-cooked",
      name: "Punto",
      customerName: { es: "Punto carta" },
      kitchenName: "Punto KDS",
      defaultLabelId: null,
      publishedDefaultLabelId: null,
      labels: [],
    };
    const offer = {
      id: "offer-burger",
      menuId: "menu-1",
      productId: "burger",
      grossPrice: "8.00",
      unitPrice: "8.00",
      available: true,
      image: null,
      description: null,
      menuName: "Carta",
      placements: [[]],
      name: "Burger",
      customerName: { es: "Burger carta" },
      kitchenName: "Burger KDS",
      unit: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "unit-each",
        name: { es: "unidad" },
        abbreviation: { es: "ud" },
        precision: 0,
        hardwareUnit: null,
      },
      category: "Platos",
      allergens: null,
      diet: null,
      dietOverride: null,
      dietaryDeclarations: [],
      courseId: null,
      offeredModifiers: [extras, options],
      variants: [],
    };

    expect(menuOfferToTillProduct(offer).offeredModifiers).toEqual([extras, options]);
    expect(
      menuOfferToTillProduct({ ...offer, description: { en: "Slow roasted", es: "Asado lento" } })
        .description,
    ).toEqual({ en: "Slow roasted", es: "Asado lento" });
    expect(menuOfferToTillProduct(offer).description).toBeNull();
  });

  it("prices the product at the offer's RESOLVED price, never the stored menu price", () => {
    // A blank menu price is the product's own, which only the server resolves; a set one that the
    // server resolved differently is still the server's answer.
    const offer = {
      id: "offer-burger",
      menuId: "menu-1",
      productId: "burger",
      grossPrice: null,
      unitPrice: "7.25",
      available: true,
      image: null,
      description: null,
      menuName: "Carta",
      placements: [[]],
      name: "Burger",
      customerName: null,
      kitchenName: null,
      unit: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "unit-each",
        name: { es: "unidad" },
        abbreviation: { es: "ud" },
        precision: 0,
        hardwareUnit: null,
      },
      category: null,
      allergens: null,
      diet: null,
      dietOverride: null,
      dietaryDeclarations: [],
      courseId: null,
      offeredModifiers: [],
      variants: [],
    };
    expect(menuOfferToTillProduct(offer).unitPrice).toBe("7.25");
    expect(menuOfferToTillProduct({ ...offer, grossPrice: "8.00" }).unitPrice).toBe("7.25");
  });

  it("gives each variant its own full price only, with no difference against its parent's", () => {
    const base = {
      id: "offer-wine",
      menuId: "menu-1",
      productId: "wine",
      grossPrice: null,
      unitPrice: "4.00",
      available: true,
      image: null,
      description: null,
      menuName: "Carta",
      placements: [[]],
      name: "Wine by the glass",
      customerName: null,
      kitchenName: null,
      unit: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "unit-each",
        name: { es: "unidad" },
        abbreviation: { es: "ud" },
        precision: 0,
        hardwareUnit: null,
      },
      category: null,
      allergens: null,
      diet: null,
      dietOverride: null,
      dietaryDeclarations: [],
      courseId: null,
      offeredModifiers: [],
    };
    const variant = (id: string, unitPrice: string) => ({
      id,
      name: id,
      customerName: null,
      kitchenName: null,
      image: null,
      unitPrice,
      menuPrice: null,
      available: true,
      unit: base.unit,
      pricingUnit: "each" as const,
      category: null,
      allergens: null,
      diet: null,
      dietOverride: null,
      dietaryDeclarations: [],
      courseId: null,
    });
    const product = menuOfferToTillProduct({
      ...base,
      variants: [variant("dearer", "5.50"), variant("cheaper", "3.50"), variant("same", "4.00")],
    });
    expect(product.variants!.map((v) => [v.id, v.unitPrice])).toEqual([
      ["dearer", "5.50"],
      ["cheaper", "3.50"],
      ["same", "4.00"],
    ]);
    for (const v of product.variants!) expect(v).not.toHaveProperty("unitPriceDifference");
  });

  it("carries each variant's own effective selling values, never its parent's", () => {
    // Every value the variant sells under differs from the parent's, so a mapping that read the
    // parent's for any of them fails here.
    const parentUnit = {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "unit-each",
      name: { es: "unidad" },
      abbreviation: { es: "ud" },
      precision: 0,
      hardwareUnit: null,
    };
    const litre = {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      id: "unit-litre",
      name: { es: "litro" },
      abbreviation: { es: "l" },
      precision: 3,
      hardwareUnit: null,
    };
    const product = menuOfferToTillProduct({
      id: "offer-wine",
      menuId: "menu-1",
      productId: "wine",
      grossPrice: null,
      unitPrice: "4.00",
      available: true,
      image: null,
      description: null,
      menuName: "Carta",
      placements: [[]],
      name: "Wine",
      customerName: null,
      kitchenName: null,
      unit: parentUnit,
      category: "Wines",
      allergens: null,
      diet: null,
      dietOverride: null,
      dietaryDeclarations: [],
      courseId: null,
      offeredModifiers: [],
      variants: [
        {
          id: "wine-carafe",
          name: "Jug",
          customerName: { es: "House jug" },
          kitchenName: "Jug KDS",
          image: "carafe.webp",
          unitPrice: "9.00",
          menuPrice: "9.00",
          available: true,
          unit: litre,
          pricingUnit: "weight",
          category: "Jugs",
          allergens: { sulphites: {} },
          diet: { vegan: "yes", vegetarian: "yes", contains: [] },
          dietOverride: { vegan: "yes" },
          dietaryDeclarations: ["vegan"],
          courseId: "course-drinks",
        },
      ],
    });
    expect(product.variants).toEqual([
      {
        id: "wine-carafe",
        name: "Jug",
        customerName: { es: "House jug" },
        kitchenName: "Jug KDS",
        image: "carafe.webp",
        unitPrice: "9.00",
        available: true,
        unit: litre,
        pricingUnit: "weight",
        category: "Jugs",
        allergens: { sulphites: {} },
        diet: { vegan: "yes", vegetarian: "yes", contains: [] },
        dietOverride: { vegan: "yes" },
        dietaryDeclarations: ["vegan"],
        courseId: "course-drinks",
      },
    ]);
    expect(product).toMatchObject({
      unit: parentUnit,
      category: "Wines",
      allergens: null,
      courseId: null,
    });
  });
  it("carries whether the offer can be sold now, and the menu version it came from", () => {
    const offer: TillMenuOffer = {
      id: "offer-burger",
      menuId: "menu-1",
      productId: "burger",
      grossPrice: null,
      unitPrice: "8.00",
      available: false,
      image: null,
      description: null,
      menuName: "Carta",
      placements: [[]],
      name: "Burger",
      customerName: null,
      kitchenName: null,
      unit: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "unit-each",
        name: { es: "unidad" },
        abbreviation: { es: "ud" },
        precision: 0,
        hardwareUnit: null,
      },
      category: null,
      allergens: null,
      diet: null,
      dietOverride: null,
      dietaryDeclarations: [],
      courseId: null,
      offeredModifiers: [],
      variants: [],
    };
    expect(menuOfferToTillProduct(offer, "version-2")).toMatchObject({
      available: false,
      menuVersionId: "version-2",
    });
    expect(menuOfferToTillProduct({ ...offer, available: true })).toMatchObject({
      available: true,
    });
    expect(menuOfferToTillProduct(offer)).not.toHaveProperty("menuVersionId");
  });

  // The menu browser hides a product by this value, so each of the three must arrive as sent.
  it("carries who may order the offer on its own, and nothing when the offer carries none", () => {
    const offer: TillMenuOffer = {
      id: "offer-bacon",
      menuId: "menu-1",
      productId: "bacon",
      grossPrice: null,
      unitPrice: "1.50",
      available: true,
      image: null,
      description: null,
      menuName: "Carta",
      placements: [[]],
      name: "Bacon",
      customerName: { es: "Beicon crujiente" },
      kitchenName: "BCN",
      unit: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "unit-each",
        name: { es: "unidad" },
        abbreviation: { es: "ud" },
        precision: 0,
        hardwareUnit: null,
      },
      category: null,
      allergens: null,
      diet: null,
      dietOverride: null,
      dietaryDeclarations: [],
      courseId: null,
      offeredModifiers: [],
      variants: [],
    };
    for (const ordering of ["public", "staff_only", "not_sold_separately"] as const)
      expect(menuOfferToTillProduct({ ...offer, ordering }).ordering).toBe(ordering);
    expect(menuOfferToTillProduct(offer)).not.toHaveProperty("ordering");
  });

  it("carries the offer's colour, null included, and nothing when the offer carries none", () => {
    const offer: TillMenuOffer = {
      id: "offer-beer",
      menuId: "menu-1",
      productId: "beer",
      grossPrice: null,
      unitPrice: "3.00",
      available: true,
      image: null,
      description: null,
      menuName: "Carta",
      placements: [[]],
      name: "Beer",
      customerName: null,
      kitchenName: null,
      unit: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "unit-each",
        name: { es: "unidad" },
        abbreviation: { es: "ud" },
        precision: 0,
        hardwareUnit: null,
      },
      category: null,
      allergens: null,
      diet: null,
      dietOverride: null,
      dietaryDeclarations: [],
      courseId: null,
      offeredModifiers: [],
      variants: [],
    };
    expect(menuOfferToTillProduct({ ...offer, color: "blue" })).toHaveProperty("color", "blue");
    expect(menuOfferToTillProduct({ ...offer, color: null })).toHaveProperty("color", null);
    expect(menuOfferToTillProduct(offer)).not.toHaveProperty("color");
  });

  it("carries the offer's photo, null included", () => {
    const offer: TillMenuOffer = {
      id: "offer-cafe",
      menuId: "menu-1",
      productId: "cafe",
      grossPrice: null,
      unitPrice: "1.50",
      available: true,
      image: "cafe.webp",
      description: null,
      menuName: "Carta",
      placements: [[]],
      name: "Coffee",
      customerName: null,
      kitchenName: null,
      unit: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "unit-each",
        name: { es: "unidad" },
        abbreviation: { es: "ud" },
        precision: 0,
        hardwareUnit: null,
      },
      category: null,
      allergens: null,
      diet: null,
      dietOverride: null,
      dietaryDeclarations: [],
      courseId: null,
      offeredModifiers: [],
      variants: [],
    };
    expect(menuOfferToTillProduct(offer)).toHaveProperty("image", "cafe.webp");
    expect(menuOfferToTillProduct({ ...offer, image: null })).toHaveProperty("image", null);
  });

  it("offers the picker only the extras items and option labels that can be sold now", () => {
    const item = (productId: string, available: boolean) => ({
      presentation: {
        name: productId,
        customerName: null,
        kitchenName: null,
        variantName: null,
        variantCustomerName: null,
        variantKitchenName: null,
      },
      portion: "1",
      unit: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        name: { en: "Each", es: "Unidad", ca: "Unitat", eu: "Unitatea", gl: "Unidade" },
        hardwareUnit: null,
        id: "00000000-0000-0000-0000-000000000001",
        abbreviation: { en: "ea", es: "ud", ca: "u", eu: "u", gl: "u" },
        precision: 0,
      },
      productId,
      name: productId,
      customerName: null,
      kitchenName: null,
      price: "1.00",
      maxQuantity: 1,
      preselected: false,
      addAllergens: null,
      suitableFor: [],
      image: null,
      available,
    });
    const label = (id: string, available: boolean) => ({
      id,
      name: id,
      customerName: null,
      kitchenName: null,
      available,
    });
    const product = menuOfferToTillProduct({
      id: "offer-burger",
      menuId: "menu-1",
      productId: "burger",
      grossPrice: null,
      unitPrice: "8.00",
      available: true,
      image: null,
      description: null,
      menuName: "Carta",
      placements: [[]],
      name: "Burger",
      customerName: null,
      kitchenName: null,
      unit: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "unit-each",
        name: { es: "unidad" },
        abbreviation: { es: "ud" },
        precision: 0,
        hardwareUnit: null,
      },
      category: null,
      allergens: null,
      diet: null,
      dietOverride: null,
      dietaryDeclarations: [],
      courseId: null,
      offeredModifiers: [
        {
          kind: "extras",
          id: "list-extras",
          name: "Extras",
          customerName: null,
          kitchenName: null,
          minPicks: 0,
          maxPicks: null,
          items: [item("bacon", false), item("cheese", true)],
        },
        {
          kind: "options",
          id: "list-cooked",
          name: "Punto",
          customerName: null,
          kitchenName: null,
          defaultLabelId: "label-medium",
          publishedDefaultLabelId: "label-medium",
          labels: [label("label-rare", false), label("label-medium", true)],
        },
      ],
      variants: [],
    });
    const [extras, options] = product.offeredModifiers!;
    expect(extras!.kind === "extras" && extras!.items.map((i) => i.productId)).toEqual(["cheese"]);
    expect(options!.kind === "options" && options!.labels.map((l) => l.id)).toEqual([
      "label-medium",
    ]);
    const [informationExtras, informationOptions] = product.modifierAvailability!;
    expect(
      informationExtras!.kind === "extras" &&
        informationExtras!.items.map((i) => [i.productId, i.available]),
    ).toEqual([
      ["bacon", false],
      ["cheese", true],
    ]);
    expect(
      informationOptions!.kind === "options" &&
        informationOptions!.labels.map((l) => [l.id, l.available]),
    ).toEqual([
      ["label-rare", false],
      ["label-medium", true],
    ]);
  });
});

describe("TillApi: a bill's payments", () => {
  const post = (body: unknown) =>
    expect.objectContaining({
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  // A €30.00 bill with one €10.00 cash payment from a €20.00 note, as `GET …/payments` answers it.
  const cashPayment: BillPaymentView = {
    id: "pay-1",
    submissionId: "sub-1",
    kind: "contribution",
    shareOf: null,
    method: "cash",
    entry: null,
    applied: "10.00",
    tip: "0.00",
    tendered: "20.00",
    change: "10.00",
    state: "received",
    createdAt: "2026-09-30T20:00:00.000Z",
    receivedAt: "2026-09-30T20:00:00.000Z",
    refunds: [],
  };
  const balance: BillBalance = {
    workingOrderId: "wo-1",
    revision: 0,
    status: "open",
    total: "30.00",
    received: "10.00",
    reserved: "0.00",
    outstanding: "20.00",
    tips: "0.00",
    payments: [cashPayment],
  };

  it("getBillBalance GETs the bill's payments and answers its balance", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(balance));
    const signal = new AbortController().signal;

    await expect(new TillApi("", fetchStub).getBillBalance("wo-1", { signal })).resolves.toEqual(
      balance,
    );
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo-1/payments",
      expect.objectContaining({ method: "GET", credentials: "include", signal }),
    );
  });

  it("previewBillPayment POSTs the ask to the preview route under the caller's signal and answers the allocation", async () => {
    const ask: BillPaymentAsk = {
      expectedEdit: null,
      kind: "share",
      shareOf: 2,
      method: "card",
    };
    const preview: AllocationPreview = {
      kind: "allocated",
      applied: "15.00",
      tip: "10.00",
      change: null,
      charged: "25.00",
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(preview));
    const signal = new AbortController().signal;

    await expect(
      new TillApi("", fetchStub).previewBillPayment("wo-1", ask, { signal }),
    ).resolves.toEqual(preview);
    expect(fetchStub).toHaveBeenCalledWith("/api/working-orders/wo-1/payments/preview", post(ask));
    expect(fetchStub.mock.calls[0]![1]).toMatchObject({ signal });
  });

  it("changeGuestSplit POSTs only the count under the caller's signal and answers the bill", async () => {
    const answer = {
      ...balance,
      split: { left: 4, paid: 1, shares: ["7.50"], tips: ["0.00"], tip: null },
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));
    const signal = new AbortController().signal;

    await expect(
      new TillApi("", fetchStub).changeGuestSplit(
        "wo-1",
        "11111111-1111-4111-8111-111111111111",
        { people: 4, paid: 1 },
        { signal },
      ),
    ).resolves.toEqual(answer);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo-1/guest-split",
      post({ submissionId: "11111111-1111-4111-8111-111111111111", people: 4, paid: 1 }),
    );
    expect(fetchStub.mock.calls[0]![1]).toMatchObject({ signal });
  });

  it("tells the box when this till cannot ask for a receipt, including the last part payment", async () => {
    const fetchStub = vi
      .fn()
      .mockImplementation(() => jsonResponse({ outcome: "settled", invoice: {} }));
    const api = new TillApi("", fetchStub);
    api.setReceiptCapability(() => false);
    await api.recordSale(
      [{ menuItemId: "mi-p", quantity: "2" }],
      { method: "cash", amount: "5.00" },
      "wo1",
      undefined,
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
    );
    await api.takeBillPayment("wo2", {
      kind: "contribution",
      amount: "2.00",
      method: "cash",
      tendered: "2.00",
      applied: "2.00",
      tip: "0.00",
      expectedEdit: null,
      shownInvoice: null,
      submissionId: "sub-1",
    });
    await api.payForItems("wo3", {
      picks: [{ lineId: "l1" }],
      method: "cash",
      tendered: "2.00",
      applied: "2.00",
      tip: "0.00",
      expectedEdits: [],
      shownInvoice: null,
      submissionId: "sub-2",
    });
    expect(postedBodies(fetchStub)).toMatchObject([
      { noReceiptRequest: true },
      { noReceiptRequest: true },
      { noReceiptRequest: true },
    ]);
  });

  it("takeBillPayment POSTs the request under the caller's signal and answers the outcome, balance and invoice", async () => {
    const request: BillPaymentRequest = {
      expectedEdit: null,
      kind: "share",
      shareOf: 2,
      method: "card",
      entry: "manual",
      externalRef: "OP-9",
      submissionId: "sub-2",
      applied: "10.00",
      tip: "0.00",
      shownInvoice: null,
    };
    const answer: BillPaymentResult = {
      outcome: "received",
      payment: { ...cashPayment, id: "pay-2", method: "card", tendered: null, change: null },
      balance: { ...balance, received: "20.00", outstanding: "10.00" },
      invoice: {
        receiptTrim: {},
        venueAddress: [],
        receiptSettings: { printAddress: false },
        orderLabel: "Table 4",
        orderNumber: 7,
        invoiceNumber: "A/9",
        issuedAt: "2026-09-30T20:01:00.000Z",
        total: "30.00",
        vatBreakdown: [],
        lines: [],
        tender: { method: "cash", change: "10.00" },
        payments: [
          {
            method: "cash",
            amount: "10.00",
            tip: "0.00",
            tendered: "20.00",
            change: "10.00",
            refunds: [],
          },
          { method: "card", amount: "10.00", tip: "0.00", reference: "OP-9", refunds: [] },
        ],
        qr: "x",
      },
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));
    const signal = new AbortController().signal;

    await expect(
      new TillApi("", fetchStub).takeBillPayment("wo-1", request, { signal }),
    ).resolves.toEqual(answer);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo-1/payments",
      expect.objectContaining({ method: "POST", body: JSON.stringify(request), signal }),
    );
  });

  it("takeBillPayment surfaces a stale allocation's fresh preview on the refusal", async () => {
    const fresh = {
      kind: "allocated",
      applied: "25.00",
      tip: "0.00",
      change: "5.00",
      charged: null,
    };
    const fetchStub = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: "bill.allocation_changed",
            params: { workingOrderId: "wo-1", preview: fresh },
          },
        },
        409,
      ),
    );

    await expect(
      new TillApi("", fetchStub).takeBillPayment("wo-1", {
        expectedEdit: null,
        kind: "contribution",
        amount: "30.00",
        method: "cash",
        tendered: "30.00",
        submissionId: "sub-3",
        applied: "30.00",
        tip: "0.00",
        shownInvoice: null,
      }),
    ).rejects.toEqual({
      code: "bill.allocation_changed",
      workingOrderId: "wo-1",
      preview: fresh,
      status: 409,
    });
  });

  it("sends a count with the approver but no note and returns the bill", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(balance));
    const override = { personId: "m-1", pin: "7777" };
    await expect(
      new TillApi("", fetchStub).countBillRefund("wo-1", "ref-1", override),
    ).resolves.toEqual(balance);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo-1/refunds/ref-1/count",
      post({ override }),
    );
  });

  it("checks a refund by id and returns the updated bill", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(balance));
    await expect(new TillApi("", fetchStub).checkBillRefund("wo-1", "ref-1")).resolves.toEqual(
      balance,
    );
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo-1/refunds/ref-1/check",
      post({}),
    );
  });

  it("refundBillPayment POSTs the refund to the payment's refunds route and answers the refund and balance", async () => {
    const refund: BillRefundRequest = {
      submissionId: "sub-4",
      appliedAmount: "10.00",
      tipAmount: "0.00",
      reason: "Wrong table",
      override: { personId: "m-1", pin: "7777" },
    };
    const answer: BillRefundResult = {
      replayed: false,
      refund: {
        id: "ref-1",
        paymentId: "pay-1",
        submissionId: "sub-4",
        appliedAmount: "10.00",
        tipAmount: "0.00",
        reason: "Wrong table",
        state: "completed",
        createdAt: "2026-09-30T20:05:00.000Z",
        completedAt: "2026-09-30T20:05:00.000Z",
      },
      balance: { ...balance, received: "0.00", outstanding: "30.00" },
    };
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(answer));

    await expect(
      new TillApi("", fetchStub).refundBillPayment("wo-1", "pay-1", refund),
    ).resolves.toEqual(answer);
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/working-orders/wo-1/payments/pay-1/refunds",
      post(refund),
    );
  });
});

const deviceZoneSelection = {
  profileId: "11111111-1111-4111-8111-111111111111",
  snapshot: "a".repeat(64),
  zones: [
    { id: "22222222-2222-4222-8222-222222222222", name: "Bar", serviceMode: "prepay" as const },
  ],
  selectedZoneIds: ["22222222-2222-4222-8222-222222222222"],
  startingZoneId: "22222222-2222-4222-8222-222222222222",
  startingZoneFrom: "device",
  adjusted: false,
  saved: true,
};
it.each(["GET", "PUT"] as const)(
  "device zones %s preserves method, body, signal and the response",
  async (method) => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse(deviceZoneSelection));
    const api = new TillApi("", fetchStub);
    const signal = new AbortController().signal;
    const input = {
      profileId: deviceZoneSelection.profileId,
      snapshot: deviceZoneSelection.snapshot,
      selectedZoneIds: deviceZoneSelection.selectedZoneIds,
      startingZoneId: deviceZoneSelection.startingZoneId,
    };
    const result =
      method === "GET"
        ? await api.getDeviceZones({ signal })
        : await api.setDeviceZones(input, { signal });
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/device/zones",
      expect.objectContaining({ method, credentials: "include", signal }),
    );
    const init = fetchStub.mock.calls[0]![1] as RequestInit;
    expect(init.body).toBe(method === "PUT" ? JSON.stringify(input) : undefined);
    expect(result).toEqual(deviceZoneSelection);
  },
);
it.each([
  [400, "device_zones.invalid"],
  [409, "device_zones.changed"],
  [401, "session.required"],
] as const)("propagates device zone refusal %s %s", async (status, code) => {
  const fetchStub = vi
    .fn()
    .mockImplementation(() =>
      Promise.resolve(jsonResponse({ error: { code, params: {} } }, status)),
    );
  const api = new TillApi("", fetchStub);
  await expect(api.getDeviceZones()).rejects.toMatchObject({ code });
  await expect(api.setDeviceZones({ ...deviceZoneSelection })).rejects.toMatchObject({ code });
});

describe("a late-send confirmation on a request", () => {
  const menuId = "6f1c2a4e-0b7d-4c8e-9a3f-2d5e7b9c1a04";
  const confirmations: [string, LateSend | undefined][] = [
    ["no confirmation", undefined],
    ["a confirmation", { menuIds: [menuId] }],
    [
      "a manager's confirmation",
      {
        menuIds: [menuId],
        override: { personId: "0b9e4d2c-7a31-4f6e-8c15-3d2a9f7e6b10", pin: "4321" },
      },
    ],
  ];
  const lines = [{ menuItemId: "toast", quantity: "1" }];
  const sends: [string, (api: TillApi, lateSend: LateSend | undefined) => Promise<unknown>][] = [
    [
      "recordSale",
      (api, lateSend) =>
        api.recordSale(
          lines,
          { method: "cash", amount: "3.00" },
          "wo-1",
          undefined,
          undefined,
          undefined,
          undefined,
          null,
          "eat_in",
          null,
          lateSend,
        ),
    ],
    [
      "pay",
      (api, lateSend) =>
        api.pay({
          dining: "eat_in",
          expectedEdit: null,
          id: "wo-1",
          lines,
          lateSend,
          shownInvoice: null,
        }),
    ],
    [
      "parkOrder",
      (api, lateSend) => api.parkOrder({ dining: "eat_in", id: "wo-1", lines, lateSend }),
    ],
    ["placeOrder", (api, lateSend) => api.placeOrder("wo-1", null, lateSend)],
    [
      "updateWorkingOrder",
      (api, lateSend) =>
        api.updateWorkingOrder("wo-1", {
          dining: "eat_in",
          lines,
          revision: 2,
          expectedEdit: null,
          lateSend,
        }),
    ],
    [
      "submitDraft",
      (api, lateSend) =>
        api.submitDraft("v1", "d1", {
          dining: "eat_in",
          submissionId: "sub-1",
          expectedPartyRevision: 4,
          draftRevision: 2,
          expectedEdit: { billId: "b1", editorVersion: 1, draftId: "d1", draftRevision: 2 },
          groups: [{ lineIds: ["dl-1"], release: "fire" }],
          lateSend,
        }),
    ],
  ];

  describe.each(sends)("%s", (_name, send) => {
    it.each(confirmations)("carries %s exactly as given", async (_label, lateSend) => {
      const fetchStub = wholeBillReplies("open", "3.00");
      await send(new TillApi("", fetchStub), lateSend);
      const request = JSON.parse(fetchStub.mock.calls[0]![1].body);
      const body = request.basket ?? request;
      if (lateSend === undefined) expect(Object.keys(body)).not.toContain("lateSend");
      else expect(body.lateSend).toEqual(lateSend);
    });
  });
});

describe("a custom item's approval", () => {
  const lines = [
    { custom: { name: "Cake", unitPriceGross: "12.50", takeawayRateBp: null }, quantity: "1" },
  ];
  const approval = { override: { personId: "m-1", pin: "1234" } };
  const record = (api: TillApi, customItemApproval?: typeof approval) =>
    api.recordSale(
      lines,
      { method: "cash", amount: "20.00" },
      "wo-1",
      undefined,
      undefined,
      undefined,
      undefined,
      null,
      "eat_in",
      null,
      undefined,
      undefined,
      undefined,
      customItemApproval,
    );
  const sends: [string, (api: TillApi, a?: typeof approval) => Promise<unknown>][] = [
    ["recordSale", record],
    [
      "pay",
      (api, customItemApproval) =>
        api.pay({
          dining: "eat_in",
          expectedEdit: null,
          id: "wo-1",
          lines,
          shownInvoice: null,
          customItemApproval,
        }),
    ],
    [
      "parkOrder",
      (api, customItemApproval) =>
        api.parkOrder({ dining: "eat_in", id: "wo-1", lines, customItemApproval }),
    ],
    [
      "updateWorkingOrder",
      (api, customItemApproval) =>
        api.updateWorkingOrder("wo-1", {
          dining: "eat_in",
          lines,
          revision: 2,
          expectedEdit: null,
          ...(customItemApproval === undefined ? {} : { customItemApproval }),
        }),
    ],
  ];

  it("approveCustomItem POSTs the approver and PIN to the approval route", async () => {
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    await new TillApi("", fetchStub).approveCustomItem("m-1", "1234");
    expect(fetchStub).toHaveBeenCalledWith(
      "/api/custom-item-approval",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ personId: "m-1", pin: "1234" }),
      }),
    );
  });

  it("approveCustomItem passes through its cancellation signal", async () => {
    const signal = new AbortController().signal;
    const fetchStub = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    await new TillApi("", fetchStub).approveCustomItem("m-1", "1234", { signal });
    expect(fetchStub.mock.calls[0]![1]).toMatchObject({ signal });
  });

  it("listApprovers asks for the holders of order.custom_item", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse([]));
    await new TillApi("", fetchStub).listApprovers("order.custom_item");
    expect(fetchStub.mock.calls[0]![0]).toBe(
      "/api/adjustment-approvers?permission=order.custom_item",
    );
  });

  describe.each(sends)("%s", (_name, send) => {
    it("carries it beside the lines, and no key without one", async () => {
      const withIt = wholeBillReplies("open", "12.50");
      await send(new TillApi("", withIt), approval);
      const request = JSON.parse(withIt.mock.calls[0]![1].body);
      expect((request.basket ?? request).customItemApproval).toEqual(approval);
      const without = wholeBillReplies("open", "12.50");
      await send(new TillApi("", without));
      const bare = JSON.parse(without.mock.calls[0]![1].body);
      expect(Object.keys(bare.basket ?? bare)).not.toContain("customItemApproval");
    });
  });

  it("a payment resent after no answer is the same payment, whatever approval it now carries", async () => {
    const fetchStub = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new TypeError("Failed to fetch");
      })
      .mockImplementation(async () =>
        jsonResponse({
          balance: { status: "settled", total: "12.50", outstanding: "0.00", payments: [] },
          outcome: "received",
          invoice: { invoiceNumber: "A/7" },
        }),
      );
    const api = new TillApi("", fetchStub);
    await expect(record(api, approval)).rejects.toThrow(TypeError);
    await record(api, { override: { personId: "m-2", pin: "9999" } });
    const [first, resent] = postedBodies(fetchStub);
    expect(resent).toEqual(first);
    expect(resent.basket.customItemApproval).toEqual(approval);
  });
});

describe("A803 action results", () => {
  const edits = [{ billId: "wo-1", editorVersion: 2, draftId: null, draftRevision: null }];
  const bodyOf = (fetchStub: ReturnType<typeof vi.fn>, call = 0): unknown =>
    JSON.parse(String((fetchStub.mock.calls[call] as unknown as [string, RequestInit])[1].body));

  it("moveGuests sends no bills key, and answers the party's bill ids", async () => {
    const answer = { partyId: "v7", billIds: ["wo-7", "wo-1"] };
    const fetchStub = vi.fn(async () => jsonResponse(answer));

    await expect(
      new TillApi("", fetchStub).moveGuests("v1", "tbl-7", {
        expectedPartyRevision: 3,
        otherPartyId: "v7",
        expectedOtherPartyRevision: 9,
        expectedEdits: edits,
      }),
    ).resolves.toEqual(answer);
    expect((fetchStub.mock.calls[0] as unknown as [string])[0]).toBe("/api/parties/v1/move");
    expect(bodyOf(fetchStub)).toEqual({
      toTableId: "tbl-7",
      expectedPartyRevision: 3,
      otherPartyId: "v7",
      expectedOtherPartyRevision: 9,
      expectedEdits: edits,
    });
  });

  it("joinTables sends no bills key with or without a merge, and answers the bill ids and the rooms' revisions", async () => {
    const answer = { partyId: "v1", billIds: ["wo-1", "wo-7"], zoneRevisions: { z1: 5 } };
    const fetchStub = vi.fn(async () => jsonResponse(answer));
    const api = new TillApi("", fetchStub);
    const revisions = { expectedPartyRevision: 3, otherPartyId: null, expectedEdits: edits };

    await expect(api.joinTables("v1", "tbl-9", revisions)).resolves.toEqual(answer);
    await api.joinTables("v1", "tbl-9", revisions, {
      moving: "tbl-9",
      target: "tbl-1",
      side: "left",
      seats: 6,
      zoneRevision: 4,
    });

    expect(bodyOf(fetchStub, 0)).toEqual({ tableId: "tbl-9", ...revisions });
    expect(bodyOf(fetchStub, 1)).toEqual({
      tableId: "tbl-9",
      ...revisions,
      merge: { moving: "tbl-9", target: "tbl-1", side: "left", seats: 6 },
      zoneRevision: 4,
    });
  });

  it("moveBill and its allergy preview send no bills key, and the move answers the party and the bill", async () => {
    const answer = { partyId: "v7", billId: "wo-check" };
    const fetchStub = vi.fn(async (url: RequestInfo | URL) =>
      jsonResponse(String(url).endsWith("/allergy-preview") ? { kind: "none" } : answer),
    );
    const api = new TillApi("", fetchStub);
    const revisions = {
      expectedPartyRevision: 3,
      partyId: "v1",
      otherPartyId: "v7",
      expectedOtherPartyRevision: 9,
      expectedEdits: edits,
    };

    await expect(api.moveBill("wo-check", { tableId: "tbl-7" }, revisions)).resolves.toEqual(
      answer,
    );
    await api.previewBillMoveAllergy("wo-check", { tableId: "tbl-7" }, revisions);

    expect(bodyOf(fetchStub, 0)).toEqual({ to: { tableId: "tbl-7" }, ...revisions });
    expect(bodyOf(fetchStub, 1)).toEqual({ to: { tableId: "tbl-7" }, ...revisions });
  });

  it("splitTable answers the leaving party and its bills", async () => {
    const answer = { partyId: "v-new", billIds: ["wo-12"] };
    const fetchStub = vi.fn(async () => jsonResponse(answer));

    await expect(
      new TillApi("", fetchStub).splitTable("v1", "tbl-5", { wholeBillIds: [], loose: [] }, 3, []),
    ).resolves.toEqual(answer);
  });

  it("createPartyBill POSTs the party's revision to the party's /bills route and answers the new bill and revision", async () => {
    const answer = { billId: "wo-new", revision: 5 };
    const fetchStub = vi.fn(async () => jsonResponse(answer));

    await expect(new TillApi("", fetchStub).createPartyBill("v1", 4)).resolves.toEqual(answer);
    expect(fetchStub).toHaveBeenCalledExactlyOnceWith(
      "/api/parties/v1/bills",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedPartyRevision: 4 }),
      }),
    );
  });

  it("createPartyBill surfaces a stale revision as party.out_of_date", async () => {
    const fetchStub = vi.fn(async () =>
      jsonResponse({ error: { code: "party.out_of_date" } }, 409),
    );

    await expect(new TillApi("", fetchStub).createPartyBill("v1", 4)).rejects.toMatchObject({
      code: "party.out_of_date",
      status: 409,
    });
  });
});

describe("TillApi: the tab's person on every request", () => {
  const personOf = (init: RequestInit | undefined) => new Headers(init?.headers).get(PERSON_HEADER);
  const ok = () => jsonResponse({});

  async function sendEach(api: TillApi) {
    await api.getTill();
    await api.openDrawer();
    await api.getTill({ signal: new AbortController().signal });
    await api.getDeviceEquipment();
  }

  it("names the source's person on a GET, a POST, a read with a signal, a method's own headers", async () => {
    const fetchStub = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(ok()));
    const api = new TillApi("", fetchStub);
    api.namePersonFrom(
      () => ({ personId: "p1" }),
      () => {},
    );

    await sendEach(api);

    expect(fetchStub.mock.calls.map(([, init]) => personOf(init))).toEqual([
      "p1",
      "p1",
      "p1",
      "p1",
    ]);
    const [, post] = fetchStub.mock.calls[1]!;
    expect(new Headers(post?.headers).get("content-type")).toBe("application/json");
    expect(fetchStub.mock.calls[2]![1]?.signal).toBeInstanceOf(AbortSignal);
    const [, own] = fetchStub.mock.calls[3]!;
    expect(new Headers(own?.headers).get("x-waitron-device-clock")).toMatch(/^\d+$/);
  });

  it("sends no person on the sign-in", async () => {
    const fetchStub = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ personId: "p1" }));
    const api = new TillApi("", fetchStub);
    api.namePersonFrom(
      () => ({ personId: "p1" }),
      () => {},
    );

    await api.login("p1", "1234");

    expect(personOf(fetchStub.mock.calls[0]![1])).toBeNull();
  });

  it.each([
    [
      "the source gives nobody",
      (api: TillApi) =>
        api.namePersonFrom(
          () => null,
          () => {},
        ),
    ],
    ["no source is set", () => {}],
  ])("sends no person when %s", async (_, setUp) => {
    const fetchStub = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(ok()));
    const api = new TillApi("", fetchStub);
    setUp(api);

    await sendEach(api);

    expect(fetchStub.mock.calls.map(([, init]) => personOf(init))).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  it.each([409, 400])(
    "hands the refusal listener the person a refused request named, before the caller sees it (%s)",
    async (status) => {
      const fetchStub = vi
        .fn<typeof fetch>()
        .mockImplementation(() =>
          Promise.resolve(
            jsonResponse(
              { error: { code: SESSION_PERSON_REFUSAL, params: { personId: "p1" } } },
              status,
            ),
          ),
        );
      const api = new TillApi("", fetchStub);
      const sent = { personId: "p1" };
      const seen: unknown[] = [];
      api.namePersonFrom(
        () => sent,
        (person) => seen.push(person),
      );

      const outcome = api.getTill().then(
        () => "resolved",
        (error: unknown) => {
          seen.push("rejected");
          return error;
        },
      );

      expect(await outcome).toEqual({ code: SESSION_PERSON_REFUSAL, personId: "p1", status });
      expect(seen).toEqual([sent, "rejected"]);
      expect(seen[0]).toBe(sent);
    },
  );

  it.each([["a request", (api: TillApi) => api.getTill()]])(
    "reads a refused answer's body once while someone is named (%s)",
    async (_, send) => {
      const fetchStub = vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          jsonResponse(
            { error: { code: SESSION_PERSON_REFUSAL, params: { personId: "p1" } } },
            409,
          ),
        );
      const api = new TillApi("", fetchStub);
      const onRefused = vi.fn();
      api.namePersonFrom(() => ({ personId: "p1" }), onRefused);
      const reads = vi.spyOn(Response.prototype, "json");
      const clones = vi.spyOn(Response.prototype, "clone");

      try {
        await expect(send(api)).rejects.toMatchObject({
          code: SESSION_PERSON_REFUSAL,
          status: 409,
        });
        expect(onRefused).toHaveBeenCalledOnce();
        expect(reads).toHaveBeenCalledOnce();
        expect(clones).not.toHaveBeenCalled();
      } finally {
        reads.mockRestore();
        clones.mockRestore();
      }
    },
  );

  it("does not call the listener for another refusal", async () => {
    const fetchStub = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ error: { code: "session.required" } }, 409));
    const api = new TillApi("", fetchStub);
    const onRefused = vi.fn();
    api.namePersonFrom(() => ({ personId: "p1" }), onRefused);

    await expect(api.getTill()).rejects.toMatchObject({ code: "session.required" });

    expect(onRefused).not.toHaveBeenCalled();
  });

  it("names the person on the sign-out, and on the sign-in names nobody", async () => {
    const fetchStub = vi
      .fn<typeof fetch>()
      .mockImplementation(() => Promise.resolve(jsonResponse({ ok: true })));
    const api = new TillApi("https://box.test", fetchStub);
    api.namePersonFrom(
      () => ({ personId: "p1" }),
      () => {},
    );

    await api.logout();
    await api.login("p1", "1234");

    expect(fetchStub.mock.calls.map(([url, init]) => [url, init?.method, personOf(init)])).toEqual([
      ["https://box.test/api/session", "DELETE", "p1"],
      ["https://box.test/api/session", "POST", null],
    ]);
  });

  it("still rejects with the server's refusal when the refusal listener throws", async () => {
    const fetchStub = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse({ error: { code: SESSION_PERSON_REFUSAL, params: { personId: "p1" } } }, 409),
      );
    const api = new TillApi("", fetchStub);
    const onRefused = vi.fn(() => {
      throw new Error("listener broke");
    });
    api.namePersonFrom(() => ({ personId: "p1" }), onRefused);

    await expect(api.getTill()).rejects.toEqual({
      code: SESSION_PERSON_REFUSAL,
      personId: "p1",
      status: 409,
    });
    expect(onRefused).toHaveBeenCalledOnce();
  });

  // Reads client.ts as TEXT: it finds the name `#fetchImpl`, not a fetch reached some other way.
  it("keeps person-bearing fetches inside #fetchFor, with the device-only live stream excepted (a text check)", () => {
    const start = clientSource.indexOf("\n  #fetchFor(");
    const end = clientSource.indexOf("\n  }\n", start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(clientSource.slice(start, end)).toContain("this.#fetchImpl");
    const deviceStart = clientSource.indexOf("\n  readLiveEvents(");
    const deviceEnd = clientSource.indexOf("\n  }\n", deviceStart);
    expect(deviceStart).toBeGreaterThan(end);
    expect(deviceEnd).toBeGreaterThan(deviceStart);
    const elsewhere = (
      clientSource.slice(0, start) +
      clientSource.slice(end, deviceStart) +
      clientSource.slice(deviceEnd)
    )
      .split("\n")
      .filter((line) => line.includes("#fetchImpl"))
      .map((line) => line.trim());
    expect(elsewhere).toEqual(["readonly #fetchImpl: FetchLike;", "this.#fetchImpl = fetchImpl;"]);
  });

  it("opts into Dashboard sign-out only when asked and sends no body", async () => {
    const fetchStub = vi
      .fn<typeof fetch>()
      .mockImplementation(() => Promise.resolve(jsonResponse({ ok: true })));
    const api = new TillApi("", fetchStub);
    api.namePersonFrom(() => ({ personId: "p2" }), vi.fn());

    await api.logout();
    await api.logout({ personId: "p1" });
    await api.logout(undefined, { signOutDashboard: true });

    expect(fetchStub.mock.calls.map(([url, init]) => [url, personOf(init), init?.body])).toEqual([
      ["/api/session", "p2", undefined],
      ["/api/session", "p1", undefined],
      ["/api/session?signOutDashboard=1", "p2", undefined],
    ]);
  });

  it("logout given a person names that person, whoever the source names, and tells no listener of a refusal", async () => {
    const fetchStub = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ error: { code: SESSION_PERSON_REFUSAL } }, 409));
    const refused = vi.fn();
    const api = new TillApi("", fetchStub);
    api.namePersonFrom(() => null, refused);

    await expect(api.logout({ personId: "p1" })).rejects.toMatchObject({ status: 409 });

    const [path, init] = fetchStub.mock.calls[0]!;
    expect([path, init?.method, personOf(init)]).toEqual(["/api/session", "DELETE", "p1"]);
    expect(refused).not.toHaveBeenCalled();
  });

  it("resume asks the box for the person it names, whoever the source names", async () => {
    const answer = { personId: "p2", displayName: "Luis", permissions: ["x"], locale: null };
    const fetchStub = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(answer));
    const refused = vi.fn();
    const api = new TillApi("", fetchStub);
    api.namePersonFrom(() => ({ personId: "p1" }), refused);

    await expect(api.resume("p2")).resolves.toEqual(answer);

    const [path, init] = fetchStub.mock.calls[0]!;
    expect(path).toBe("/api/session");
    expect(init?.method).toBe("GET");
    expect(init?.body).toBeUndefined();
    expect(personOf(init)).toBe("p2");
  });

  it("a refused resume is the caller's to handle, not the tab's person listener's", async () => {
    const fetchStub = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ error: { code: SESSION_PERSON_REFUSAL } }, 409));
    const refused = vi.fn();
    const api = new TillApi("", fetchStub);
    api.namePersonFrom(() => ({ personId: "p2" }), refused);

    await expect(api.resume("p2")).rejects.toMatchObject({
      code: SESSION_PERSON_REFUSAL,
      status: 409,
    });
    expect(refused).not.toHaveBeenCalled();
  });
});

describe("TillApi: closing a bill as a deferred payment", () => {
  const request: CloseDeferredRequest = {
    submissionId: "sub-1",
    expectedRevision: 3,
    expectedEdit: null,
    expectedTotal: "18.00",
    invoiceType: "F2",
    recipient: null,
    receiptLanguage: "es",
    delivery: { medium: "receipt" },
    partyFinish: null,
  };
  const result: CloseDeferredResult = {
    submissionId: "sub-1",
    workingOrderId: "wo-1",
    saleId: "s-1",
    invoiceNumber: "F-0007",
    classification: "deferred_payment",
    closedAt: "2026-11-10T12:00:00.000Z",
    businessDay: "2026-11-10",
    total: "18.00",
    currency: "EUR",
    party: { state: "not_applicable", blockers: [] },
  };

  it("closeDeferred POSTs the request to the bill's /close-deferred route, naming the person", async () => {
    const fetchStub = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(result));
    const api = new TillApi("", fetchStub);
    api.namePersonFrom(
      () => ({ personId: "p1" }),
      () => {},
    );

    await expect(api.closeDeferred("wo-1", request)).resolves.toEqual(result);

    const [url, init] = fetchStub.mock.calls[0]!;
    expect(url).toBe("/api/working-orders/wo-1/close-deferred");
    expect(init).toMatchObject({ method: "POST", credentials: "include" });
    expect(JSON.parse(init!.body as string)).toEqual(request);
    expect(new Headers(init!.headers).get(PERSON_HEADER)).toBe("p1");
  });

  it("getDeferredClosure GETs the bill's closure with the abort signal, and null for a bill not closed", async () => {
    const fetchStub = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ closure: result }))
      .mockResolvedValueOnce(jsonResponse({ closure: null }));
    const api = new TillApi("", fetchStub);
    const signal = new AbortController().signal;

    await expect(api.getDeferredClosure("wo-1", { signal })).resolves.toEqual({ closure: result });
    await expect(api.getDeferredClosure("wo-2")).resolves.toEqual({ closure: null });

    expect(fetchStub.mock.calls.map(([url]) => url)).toEqual([
      "/api/working-orders/wo-1/deferred-closure",
      "/api/working-orders/wo-2/deferred-closure",
    ]);
    expect(fetchStub.mock.calls[0]![1]).toMatchObject({ method: "GET", signal });
    expect(fetchStub.mock.calls[0]![1]!.body).toBeUndefined();
  });
});

describe("the way an order sells on every sale, pay, park and round body (A1522)", () => {
  const lines = [{ menuItemId: "toast", quantity: "1" }];
  const sends: [string, (api: TillApi, dining: Dining) => Promise<unknown>][] = [
    [
      "recordSale",
      (api, dining) =>
        api.recordSale(
          lines,
          { method: "cash", amount: "3.00" },
          "wo-1",
          undefined,
          undefined,
          undefined,
          undefined,
          null,
          dining,
          null,
        ),
    ],
    [
      "pay",
      (api, dining) =>
        api.pay({ expectedEdit: null, id: "wo-1", lines, dining, shownInvoice: null }),
    ],
    ["parkOrder", (api, dining) => api.parkOrder({ id: "wo-1", lines, dining })],
    [
      "updateWorkingOrder",
      (api, dining) =>
        api.updateWorkingOrder("wo-1", { lines, revision: 2, expectedEdit: null, dining }),
    ],
    [
      "submitDraft",
      (api, dining) =>
        api.submitDraft("v1", "d1", {
          submissionId: "sub-1",
          expectedPartyRevision: 4,
          draftRevision: 2,
          expectedEdit: { billId: "b1", editorVersion: 1, draftId: "d1", draftRevision: 2 },
          groups: [{ lineIds: ["dl-1"], release: "fire" }],
          dining,
        }),
    ],
  ];

  describe.each(sends)("%s", (_name, send) => {
    it.each(["eat_in", "takeaway"] as const)("carries dining %s", async (dining) => {
      const fetchStub = wholeBillReplies("open", "3.00");
      await send(new TillApi("", fetchStub), dining);
      const body = JSON.parse(fetchStub.mock.calls[0]![1].body) as Record<string, unknown>;
      expect(body.dining).toBe(dining);
    });
  });

  it("switchDining sends the order's way, revision and expected edit, and answers the revision", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ revision: 4 }));
    const expectedEdit = { billId: "wo-1", editorVersion: 2, draftId: null, draftRevision: null };
    await expect(
      new TillApi("", fetchStub).switchDining("wo-1", "takeaway", 3, expectedEdit),
    ).resolves.toEqual({ revision: 4 });
    const [path, init] = fetchStub.mock.calls[0]! as [string, RequestInit];
    expect(path).toBe("/api/working-orders/wo-1/dining");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(String(init.body))).toEqual({
      dining: "takeaway",
      revision: 3,
      expectedEdit,
    });
  });

  it("switchDining sends the takeaway rates chosen for custom lines when given", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ revision: 4 }));
    const customItemRates = [{ lineId: "l-1", takeawayRateBp: 2100 }];
    await new TillApi("", fetchStub).switchDining("wo-1", "takeaway", 3, null, customItemRates);
    const [, init] = fetchStub.mock.calls[0]! as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      dining: "takeaway",
      revision: 3,
      expectedEdit: null,
      customItemRates,
    });
  });
});

describe("TillApi: collecting a whole bill whose balance has moved on", () => {
  const cash = { method: "cash" as const, amount: "10.00" };

  it("answers a reader payment on a settled bill as captured with its filed ticket", async () => {
    const ticket = { invoiceNumber: "A/9" };
    const fetchStub = vi
      .fn()
      .mockImplementation(async (url: string) =>
        url === "/api/working-orders/wo1/payments"
          ? jsonResponse({ status: "settled", total: "10.00", outstanding: "0.00", payments: [] })
          : jsonResponse(ticket),
      );
    await expect(
      new TillApi("", fetchStub).pay({
        id: "wo1",
        lines: [],
        expectedEdit: null,
        dining: "takeaway",
        readerId: "r2",
        shownInvoice: null,
      }),
    ).resolves.toEqual({ outcome: "captured", ticket });
    expect(fetchStub.mock.calls.map(([url, { method }]) => [method, url])).toEqual([
      ["GET", "/api/working-orders/wo1/payments"],
      ["GET", "/api/sales/wo1"],
    ]);
  });

  it("refuses to collect a placed order whose bill is open again", async () => {
    const fetchStub = wholeBillReplies("open", "10.00");
    await expect(
      new TillApi("", fetchStub).collectOrder("wo1", cash, undefined, null, null),
    ).rejects.toEqual({ code: "working_order.not_placed", workingOrderId: "wo1" });
    expect(postedBodies(fetchStub)).toEqual([]);
  });

  it("refuses to ring up an open order whose bill was placed meanwhile", async () => {
    const fetchStub = wholeBillReplies("placed", "10.00");
    const expectedEdit = { billId: "wo1", editorVersion: 2, draftId: null, draftRevision: null };
    await expect(
      new TillApi("", fetchStub).recordSale(
        [],
        cash,
        "wo1",
        undefined,
        undefined,
        undefined,
        undefined,
        expectedEdit,
        "eat_in",
        null,
      ),
    ).rejects.toEqual({ code: "working_order.not_open", workingOrderId: "wo1" });
    expect(postedBodies(fetchStub)).toEqual([]);
  });

  it("refuses to collect while another payment on the bill is still pending", async () => {
    const fetchStub = vi.fn().mockImplementation(async () =>
      jsonResponse({
        status: "placed",
        total: "10.00",
        outstanding: "10.00",
        payments: [{ state: "pending" }],
      }),
    );
    await expect(
      new TillApi("", fetchStub).collectOrder("wo1", cash, undefined, null, null),
    ).rejects.toEqual({ code: "order.payment_in_flight", workingOrderId: "wo1" });
    expect(postedBodies(fetchStub)).toEqual([]);
  });

  it("returns the cash change and remaining hold only to direct Counter collection", async () => {
    const balance = {
      status: "placed",
      total: "120.00",
      reserved: "60.00",
      outstanding: "60.00",
      payments: [{ state: "pending", applied: "60.00" }],
    };
    const after = { ...balance, received: "60.00", outstanding: "0.00" };
    const payment = { state: "received", applied: "60.00", tendered: "100.00", change: "40.00" };
    const fetchStub = vi.fn<typeof fetch>(async (_url, init) =>
      jsonResponse(
        init?.method === "GET" ? balance : { outcome: "received", balance: after, payment },
      ),
    );
    const api = new TillApi("", fetchStub);
    const tender = { ...cash, amount: "100.00", owed: "60.00" };
    await expect(api.collectOrder("wo1", tender, undefined, null, null)).rejects.toMatchObject({
      code: "order.payment_in_flight",
    });
    const reader = { id: "wo1", lines: [], expectedEdit: null, shownInvoice: null };
    await expect(api.pay(reader, { owed: "70.00", directCounter: true })).rejects.toMatchObject({
      code: "bill.allocation_changed",
    });
    const direct = (owed: string) =>
      api.collectOrder("wo1", { ...tender, owed }, undefined, null, null, { directCounter: true });
    await expect(direct("70.00")).rejects.toMatchObject({ code: "bill.allocation_changed" });
    expect(postedBodies(fetchStub)).toEqual([]);
    await expect(direct("60.00")).resolves.toEqual({ balance: after, payment });
    expect(postedBodies(fetchStub)).toEqual([
      expect.objectContaining({ applied: "60.00", tendered: "100.00" }),
    ]);
  });

  it("refuses cash that does not cover what is still owed", async () => {
    const fetchStub = wholeBillReplies("placed", "12.00");
    await expect(
      new TillApi("", fetchStub).collectOrder("wo1", cash, undefined, null, null),
    ).rejects.toEqual({ code: "sale.tender_shortfall", workingOrderId: "wo1" });
    expect(postedBodies(fetchStub)).toEqual([]);
  });

  it.each(["open", "placed"] as const)(
    "keeps bill.payments_received for a %s bill outside direct collection without a ticket",
    async (status) => {
      const fetchStub = wholeBillReplies(status, "10.00", {
        outcome: "received",
        payment: { state: "received", applied: "10.00", tendered: "10.00", change: "0.00" },
      });
      const api = new TillApi("", fetchStub);
      await expect(
        status === "placed"
          ? api.collectOrder("wo1", cash, undefined, null, null)
          : api.recordSale(
              [],
              cash,
              "wo1",
              undefined,
              undefined,
              undefined,
              undefined,
              null,
              "eat_in",
              null,
            ),
      ).rejects.toEqual({ code: "bill.payments_received", workingOrderId: "wo1" });
      expect(postedBodies(fetchStub)).toHaveLength(1);
    },
  );

  it("words a counter sale's refused tendered amount as a shortfall", async () => {
    const fetchStub = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: "management.request_invalid", params: { field: "tendered" } } },
          400,
        ),
      );
    await expect(
      new TillApi("", fetchStub).recordSale(
        [{ menuItemId: "mi-p", quantity: "2" }],
        { method: "cash", amount: "1.00" },
        "wo1",
        undefined,
        undefined,
        undefined,
        undefined,
        null,
        "eat_in",
        null,
      ),
    ).rejects.toEqual({ code: "sale.tender_shortfall", workingOrderId: "wo1" });
  });
});

describe("TillApi: closing the cash drawer and stopping a reader payment", () => {
  const sent = (fetchStub: ReturnType<typeof vi.fn>) =>
    fetchStub.mock.calls.map(([url, init]) => [
      url,
      init.method,
      init.body === undefined ? undefined : JSON.parse(init.body as string),
    ]);

  it("reads, counts, recounts and finishes a drawer close on its own routes", async () => {
    const fetchStub = vi.fn().mockImplementation(async () => jsonResponse({ state: "x" }));
    const api = new TillApi("", fetchStub);
    await expect(api.readDrawerClose()).resolves.toEqual({ state: "x" });
    await api.saveDrawerCount({ printerId: "bar", counted: "42.00", startSequence: 7 });
    await api.recountDrawer("first", { counted: "45.00", startSequence: 8 });
    await api.finishDrawerClose("first", { amountLeft: "6.00", confirmSequence: 9 });
    expect(sent(fetchStub)).toEqual([
      ["/api/drawer/close", "GET", undefined],
      ["/api/drawer/close/count", "POST", { printerId: "bar", counted: "42.00", startSequence: 7 }],
      ["/api/drawer/close/first/recount", "POST", { counted: "45.00", startSequence: 8 }],
      ["/api/drawer/close/first/finish", "POST", { amountLeft: "6.00", confirmSequence: 9 }],
    ]);
  });

  it("checks the original submission and reads its payment on the separate bill for selected dishes", async () => {
    const payment = { submissionId: "sub/1", state: "received", id: "card" };
    const balance = { workingOrderId: "split", payments: [{ submissionId: "other" }, payment] };
    const fetchStub = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ outcome: "received", billId: "split", sourceId: "reopened" }),
      )
      .mockResolvedValueOnce(jsonResponse(balance))
      .mockResolvedValueOnce(jsonResponse({ workingOrderId: "reopened" }));
    expect(await new TillApi("", fetchStub).checkBillReaderPayment("wo1", "sub/1")).toEqual({
      outcome: "received",
      payment,
      balance,
      paidOn: "split",
      sourceBalance: { workingOrderId: "reopened" },
    });
    expect(sent(fetchStub)).toEqual([
      ["/api/working-orders/wo1/payments/sub%2F1/check", "POST", undefined],
      ["/api/working-orders/split/payments", "GET", undefined],
      ["/api/working-orders/reopened/payments", "GET", undefined],
    ]);
  });

  it.each(["count-paid", "replace"] as const)(
    "asks for %s on the original card and returns the choice that won",
    async (choice) => {
      const payment = {
        submissionId: "sub/1",
        state: "pending",
        readerChoice: choice === "replace" ? "count-paid" : "replace",
      };
      const balance = { workingOrderId: "wo1", payments: [payment] };
      const fetchStub = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ outcome: "unavailable" }))
        .mockResolvedValueOnce(jsonResponse(balance));
      const api = new TillApi("", fetchStub);
      expect(await api.checkBillReaderPayment("wo1", "sub/1", { choice })).toEqual({
        outcome: "pending",
        payment,
        balance,
      });
      expect(sent(fetchStub)).toEqual([
        [`/api/working-orders/wo1/payments/sub%2F1/${choice}`, "POST", undefined],
        ["/api/working-orders/wo1/payments", "GET", undefined],
      ]);
    },
  );

  it("stops a reader payment by its encoded submission id and answers the outcome", async () => {
    const fetchStub = vi.fn().mockResolvedValue(jsonResponse({ outcome: "cancelled" }));
    await expect(
      new TillApi("", fetchStub).cancelBillReaderPayment("wo1", "sub/1"),
    ).resolves.toEqual({ outcome: "cancelled" });
    expect(sent(fetchStub)).toEqual([
      ["/api/working-orders/wo1/payments/sub%2F1/cancel", "POST", undefined],
    ]);
  });
});
