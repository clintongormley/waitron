import { foundBooking, waitingDeposit } from "../../test/find-bill-fixtures.js";
import { describe, expect, it, vi } from "vitest";
import { TillApi } from "./client.js";
import type { BillRow, BillsQuery, TransactionsQuery } from "./find-bill-types.js";

const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const billsQuery: BillsQuery = {
  q: "0091 & Ruiz ",
  page: 1,
  sort: { key: "total", direction: "ascending" },
  staffId: "staff-1",
  owed: true,
  counter: true,
};
const transactionsQuery: TransactionsQuery = {
  q: "T1/12 ",
  page: 2,
  dates: { preset: "custom", from: "2026-10-01", to: "2026-10-15" },
  type: "corrective",
  staffId: "staff-2",
  zoneId: "zone-2",
  departmentId: "department-1",
};

describe("Find a bill client", () => {
  it("sends the Bills server query without losing trailing spaces or leading zero digits", async () => {
    const result = { rows: [], page: 1, pageSize: 50, total: 0 };
    const fetchStub = vi
      .fn<typeof fetch>()
      .mockImplementation(() => Promise.resolve(response(result)));
    const signal = new AbortController().signal;
    const api = new TillApi("", fetchStub);
    expect(api.listBills).toBeTypeOf("function");
    expect(await api.listBills(billsQuery, { signal })).toEqual(result);
    const [url, init] = fetchStub.mock.calls[0]!;
    const parsed = new URL(String(url), location.origin);
    expect(parsed.pathname).toBe("/api/bills");
    expect(Object.fromEntries(parsed.searchParams)).toEqual({
      q: "0091 & Ruiz ",
      page: "1",
      sort: "total",
      direction: "ascending",
      staffId: "staff-1",
      owed: "true",
      counter: "true",
    });
    expect(init).toEqual({ method: "GET", credentials: "include", signal });
  });
  it("encodes custom Transactions dates and every tab-specific filter", async () => {
    const result = {
      rows: [],
      total: 200,
      page: 2,
      pageSize: 50,
      dates: {
        startAt: "2026-09-30T22:00:00.000Z",
        endAt: "2026-10-15T22:00:00.000Z",
        from: "2026-10-01",
        to: "2026-10-15",
      },
    };
    const fetchStub = vi
      .fn<typeof fetch>()
      .mockImplementation(() => Promise.resolve(response(result)));
    const signal = new AbortController().signal;
    const api = new TillApi("", fetchStub);
    expect(api.listTransactions).toBeTypeOf("function");
    expect(await api.listTransactions(transactionsQuery, { signal })).toEqual(result);
    const parsed = new URL(String(fetchStub.mock.calls[0]![0]), location.origin);
    expect(parsed.pathname).toBe("/api/transactions");
    expect(Object.fromEntries(parsed.searchParams)).toEqual({
      q: "T1/12 ",
      page: "2",
      preset: "custom",
      from: "2026-10-01",
      to: "2026-10-15",
      type: "corrective",
      staffId: "staff-2",
      zoneId: "zone-2",
      departmentId: "department-1",
    });
    expect(fetchStub.mock.calls[0]![1]).toEqual({ method: "GET", credentials: "include", signal });
  });
  it("keeps the selected open status when loading the next page", async () => {
    const fetchStub = vi.fn<typeof fetch>().mockResolvedValue(response({ rows: [] }));
    await new TillApi("", fetchStub).listTransactions({
      q: "",
      page: 1,
      dates: { preset: "any" },
      type: "open",
      status: "ready",
    });
    const url = new URL(String(fetchStub.mock.calls[0]![0]), location.origin);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: "",
      page: "1",
      preset: "any",
      type: "open",
      status: "ready",
    });
  });
  it("leaves absent filters out and serializes a preset without custom date fields", async () => {
    const fetchStub = vi
      .fn<typeof fetch>()
      .mockImplementation(() =>
        Promise.resolve(response({ rows: [], page: 0, pageSize: 50, total: 0, dates: null })),
      );
    const api = new TillApi("", fetchStub);
    expect(api.listTransactions).toBeTypeOf("function");
    await api.listTransactions({ q: "", page: 0, dates: { preset: "any" } });
    expect(
      Object.fromEntries(
        new URL(String(fetchStub.mock.calls[0]![0]), location.origin).searchParams,
      ),
    ).toEqual({ q: "", page: "0", preset: "any" });
    await api.listBills({ q: "", page: 0, sort: { key: "openedAt", direction: "descending" } });
    expect(
      Object.fromEntries(
        new URL(String(fetchStub.mock.calls[1]![0]), location.origin).searchParams,
      ),
    ).toEqual({ q: "", page: "0", sort: "openedAt", direction: "descending" });
  });
  it("reads fresh selection and options with the caller's abort signal", async () => {
    const row: BillRow & { edit: null } = {
      edit: null,
      workingOrderId: "order-1",
      openedAt: "2026-10-15T12:00:00.000Z",
      orderNumber: 1,
      label: null,
      partyId: null,
      partyName: null,
      tables: [],
      zoneId: null,
      zoneName: null,
      staff: [],
      itemCount: 1,
      total: "12.10",
      paid: "2.00",
      stillOwed: "10.10",
      state: "part-paid",
      earlierDay: false,
      invoiceNumber: null,
      departedAt: null,
      orderStatus: "open",
      collectionStatus: null,
      invoiceType: "F2",
      recipient: null,
    };
    const choices = {
      timeZone: "Europe/Madrid",
      transactionStaff: [],
    };
    const fetchStub = vi
      .fn<typeof fetch>()
      .mockImplementation((url) =>
        Promise.resolve(response(String(url).endsWith("/options") ? choices : row)),
      );
    const api = new TillApi("", fetchStub);
    const signal = new AbortController().signal;
    expect(api.getFindBill).toBeTypeOf("function");
    expect(api.findBillOptions).toBeTypeOf("function");
    expect(await api.getFindBill("order/one", { signal })).toEqual(row);
    expect(await api.findBillOptions({ signal })).toEqual(choices);
    expect(fetchStub.mock.calls).toEqual([
      ["/api/bills/order%2Fone", { method: "GET", credentials: "include", signal }],
      ["/api/find-bill/options", { method: "GET", credentials: "include", signal }],
    ]);
  });
  it.each(["bills", "transactions", "selection", "options"] as const)(
    "preserves HTTP/domain refusal on %s",
    async (which) => {
      const fetchStub = vi
        .fn<typeof fetch>()
        .mockImplementation(() =>
          Promise.resolve(response({ error: { code: "session.required", params: {} } }, 401)),
        );
      const api = new TillApi("", fetchStub);
      expect(api.listBills).toBeTypeOf("function");
      const read =
        which === "bills"
          ? () => api.listBills(billsQuery)
          : which === "transactions"
            ? () => api.listTransactions(transactionsQuery)
            : which === "selection"
              ? () => api.getFindBill("order-1")
              : () => api.findBillOptions();
      await expect(read()).rejects.toMatchObject({ code: "session.required", status: 401 });
    },
  );
});
it("reads a historical receipt by sale ID with the caller's cancellation signal", async () => {
  const receipt = { invoiceNumber: "A/91", total: "12.10", lines: [], qr: "stored-qr" };
  const fetcher = vi.fn<typeof fetch>(async () => response(receipt));
  const api = new TillApi("", fetcher),
    signal = new AbortController().signal;
  expect(api.getTransactionReceipt).toBeTypeOf("function");
  expect(await api.getTransactionReceipt("sale/id", { signal })).toEqual(receipt);
  expect(fetcher.mock.calls[0]).toEqual([
    "/api/transactions/sale%2Fid/receipt",
    { method: "GET", credentials: "include", signal },
  ]);
});
it.each([undefined, "en-GB"])(
  "requests a historical duplicate with optional language %s",
  async (language) => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }));
    const api = new TillApi("", fetcher);
    expect(api.reprintTransaction).toBeTypeOf("function");
    expect(await api.reprintTransaction("sale/id", language)).toBeUndefined();
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe("/api/transactions/sale%2Fid/reprint");
    expect(init!.method).toBe("POST");
    expect(JSON.parse(String(init!.body))).toEqual(language === undefined ? {} : { language });
  },
);
it.each([
  [undefined, { printerId: "printer-bar" }],
  ["en-GB", { language: "en-GB", printerId: "printer-bar" }],
])("sends a chosen printer with a historical reprint, language %s", async (language, body) => {
  const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }));
  const api = new TillApi("", fetcher);
  expect(await api.reprintTransaction("sale/id", language, "printer-bar")).toBeUndefined();
  const [url, init] = fetcher.mock.calls[0]!;
  expect(url).toBe("/api/transactions/sale%2Fid/reprint");
  expect(JSON.parse(String(init!.body))).toEqual(body);
});
it("keeps a historical reprint refusal as a failed action", async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    response({ error: { code: "device.forbidden_action", params: { action: "reprint" } } }, 403),
  );
  const api = new TillApi("", fetcher);
  expect(api.reprintTransaction).toBeTypeOf("function");
  await expect(api.reprintTransaction("sale")).rejects.toMatchObject({
    code: "device.forbidden_action",
    action: "reprint",
    status: 403,
  });
});

it("routes orderless Invoice status and actions by escaped sale identity", async () => {
  const fetcher = vi.fn<typeof fetch>(async () => response({ status: "done" }));
  const api = new TillApi("", fetcher);
  await api.getTransactionDeliveries("sale/id");
  await api.getTransactionReceiptPrint("sale/id");
  await api.printTransactionInvoice("sale/id", "printer", "key");
  await api.transactionReceiptInstead("sale/id", "delivery/id", "key-2");
  await api.retryTransactionReceipt("sale/id");
  await api.confirmTransactionReceiptHandover("sale/id");
  expect(
    fetcher.mock.calls.map(([url, init]) => [
      url,
      init!.method,
      init!.body === undefined ? undefined : JSON.parse(String(init!.body)),
    ]),
  ).toEqual([
    ["/api/transactions/sale%2Fid/deliveries", "GET", undefined],
    ["/api/transactions/sale%2Fid/receipt-print", "GET", undefined],
    [
      "/api/transactions/sale%2Fid/deliveries",
      "POST",
      { medium: "print", printerId: "printer", requestKey: "key" },
    ],
    [
      "/api/transactions/sale%2Fid/deliveries/delivery%2Fid/to-receipt",
      "POST",
      { requestKey: "key-2" },
    ],
    ["/api/transactions/sale%2Fid/receipt-print/retry", "POST", {}],
    ["/api/transactions/sale%2Fid/receipt-print/handover", "POST", {}],
  ]);
});

it("emails an orderless corrective invoice, and sends its ended email again, by escaped sale identity", async () => {
  const fetcher = vi.fn<typeof fetch>(async () => response({ id: "d1" }));
  const api = new TillApi("", fetcher);
  await api.emailTransactionInvoice("sale/id", "guest@example.test", "key");
  await api.retryTransactionEmail("sale/id", "delivery/id", "key-2");
  expect(
    fetcher.mock.calls.map(([url, init]) => [url, init!.method, JSON.parse(String(init!.body))]),
  ).toEqual([
    [
      "/api/transactions/sale%2Fid/deliveries",
      "POST",
      { medium: "email", recipient: "guest@example.test", requestKey: "key" },
    ],
    ["/api/transactions/sale%2Fid/deliveries/delivery%2Fid/retry", "POST", { requestKey: "key-2" }],
  ]);
});

it("reads, changes and cancels a booking, naming an approver only when there is one", async () => {
  const fetchStub = vi
    .fn<typeof fetch>()
    .mockImplementation((_url, init) =>
      Promise.resolve(
        init?.method === "GET" ? response({ booking: {} }) : new Response(null, { status: 204 }),
      ),
    );
  const api = new TillApi("", fetchStub);
  const override = { personId: "m1", pin: "1234" };
  expect(await api.getBooking("b 1")).toEqual({ booking: {} });
  await api.changeBooking("b 1", { partySize: 6, tableId: null });
  await api.changeBooking("b 1", { partySize: 6 }, override);
  await api.cancelBooking("b 1");
  await api.cancelBooking("b 1", override);
  expect(
    fetchStub.mock.calls.map(([url, init]) => [
      init?.method,
      url,
      init?.body === undefined ? undefined : JSON.parse(String(init.body)),
    ]),
  ).toEqual([
    ["GET", "/api/bookings/b%201", undefined],
    ["PATCH", "/api/bookings/b%201", { partySize: 6, tableId: null }],
    ["PATCH", "/api/bookings/b%201", { partySize: 6, override }],
    ["POST", "/api/bookings/b%201/cancel", {}],
    ["POST", "/api/bookings/b%201/cancel", { override }],
  ]);
});

it("puts just the waiting amounts on the chosen bill in one request", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response({ workingOrderId: "bill" }));
  const booking = foundBooking({
    id: "b 1",
    payments: [
      waitingDeposit({ saleId: "first", left: "7.00" }),
      waitingDeposit({ saleId: "spent", waiting: false, left: null, usedOn: { table: "Bar" } }),
      waitingDeposit({ saleId: "second" }),
    ],
  });
  const target = {
    partyId: "party",
    expectedPartyRevision: 4,
    workingOrderId: "bill",
    revision: 3,
  };
  expect(await new TillApi("", fetcher).assignBookingPayments(booking, target, "submit")).toEqual({
    workingOrderId: "bill",
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, init] = fetcher.mock.calls[0]!;
  expect([url, init?.method]).toEqual(["/api/bookings/b%201/assign", "POST"]);
  expect(JSON.parse(String(init?.body))).toEqual({
    ...target,
    submissionId: "submit",
    payments: [
      { saleId: "first", left: "7.00" },
      { saleId: "second", left: "40.00" },
    ],
  });
});

it("sends the source revision and corrected group when moving", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response({ workingOrderId: "bill" }));
  const move = { fromOrderId: "old", fromRevision: 3, payments: [{ saleId: "s", left: "6.00" }] };
  const party = { partyId: "p", expectedPartyRevision: 1 };
  await new TillApi("", fetcher).assignBookingPayments(foundBooking({ move }), party, "s");
  expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toEqual({
    ...party,
    ...move,
    submissionId: "s",
  });
});

it("sends a table choice without inventing a list of waiting payments", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response({ workingOrderId: "bill" }));
  const target = {
    partyId: "party",
    expectedPartyRevision: 4,
    previousBookingId: "old",
    fromTableIds: ["t9"],
    paid: null,
  };
  await new TillApi("", fetcher).assignBookingPayments({ id: "next" }, target, "submit");
  expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toEqual({
    ...target,
    submissionId: "submit",
  });
});

it("stops waiting for a silent booking assignment", async () => {
  vi.useFakeTimers();
  try {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
        }),
    );
    const destination = { workingOrderId: "bill", revision: 3, reopen: true } as const;
    const result = new TillApi("", fetcher)
      .assignBookingPayments(foundBooking(), destination, "submit")
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    const error = await result;
    expect(error).toBeInstanceOf(TypeError);
    expect(error).toMatchObject({ cause: { name: "AbortError" } });
    expect(error).not.toHaveProperty("code");
  } finally {
    vi.useRealTimers();
  }
});
