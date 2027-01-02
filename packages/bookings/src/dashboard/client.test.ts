import { requestCards } from "./request-list.js";
import "@waitron/dashboard-kit/src/testing/ignore-send-signal.js";
import { describe, expect, it, vi } from "vitest";
import { createRequest, currentLocale, setLocale } from "@waitron/dashboard-kit";
import { type Booking, BookingApi } from "./client.js";

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return { ok, status, json: async () => body, text: async () => JSON.stringify(body) } as Response;
}

/** An empty 204, the shape the void-returning routes answer with. */
function emptyResponse(): Response {
  return { ok: true, status: 204, json: async () => undefined, text: async () => "" } as Response;
}

const api = (fetchImpl: typeof fetch) => new BookingApi(createRequest({ fetchImpl }));

describe("BookingApi — bookings", () => {
  const booking: Booking = {
    id: "bk-1",
    bookingDate: "2026-08-20",
    bookingTime: "20:00:00",
    partySize: 4,
    contactName: "Morgan",
    contactPhone: null,
    notes: null,
    tables: [],
    payments: [],
    tabId: null,
    status: "booked",
  };

  it("listBookings GETs the day's collection with the date query and credentials", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse([booking]));
    expect(await api(fetchImpl as unknown as typeof fetch).listBookings("2026-08-20")).toEqual([
      booking,
    ]);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/bookings?date=2026-08-20", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("reads waiting requests across dates and sends each answer to its own department", async () => {
    const first = { id: "one", departmentId: "hall", businessDay: "2027-01-09" };
    const second = { id: "two", departmentId: "bar", businessDay: "2027-01-12" };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([first, second]))
      .mockResolvedValue(emptyResponse());
    const client = api(fetchImpl);
    const requests = await client.listRequests();
    expect(requests).toEqual([first, second]);
    await client.answerRequest(requests[0]!, "accept");
    await client.answerRequest(requests[1]!, "decline", "We close early");
    expect(fetchImpl.mock.calls.map(([url, init]) => [init.method, url, init.body])).toEqual([
      ["GET", "/management-api/bookings/requests", undefined],
      ["POST", "/management-api/bookings/one/accept", '{"departmentId":"hall"}'],
      [
        "POST",
        "/management-api/bookings/two/decline",
        '{"departmentId":"bar","message":"We close early"}',
      ],
    ]);
  });

  it("counts a request’s sitting, period or whole business day without counting waiting parties", async ({
    onTestFinished,
  }) => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale("en-GB");
    const diary = {
      department: "Hall",
      timeZone: "Europe/Madrid",
      period: "Dinner",
      periodStart: "19:00",
      sitting: "20:30",
    };
    const day = { ...booking, departmentId: "hall", businessDay: "2026-08-19", diary };
    const requests = [
      day,
      { ...day, diary: { ...diary, sitting: null } },
      { ...day, diary: { ...diary, sitting: null, period: null, periodStart: undefined } },
    ].map((row, i) => ({ ...row, id: String(i), status: "requested" }));
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([...requests, { ...day, status: "requested" }]))
      .mockResolvedValueOnce(
        jsonResponse([
          ...requests.map((row) => ({ ...row, tables: [{ id: "4", name: "Terrace" }] })),
          day,
          { ...day, id: "later", diary: { ...diary, sitting: "22:30" } },
          { ...day, id: "other", diary: { ...diary, periodStart: "18:00" } },
          { ...day, id: "cancelled", status: "cancelled" },
        ]),
      );
    const cards = await requestCards(api(fetchImpl));
    expect(cards[0]!.request.tables).toEqual([{ id: "4", name: "Terrace" }]);
    expect(cards.map(({ request, counts }) => [request.id, counts])).toEqual([
      ["0", "1 booking, 4 guests"],
      ["1", "2 bookings, 8 guests"],
      ["2", "3 bookings, 12 guests"],
    ]);
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      "/management-api/bookings/requests",
      "/management-api/bookings?date=2026-08-19",
    ]);
  });

  it("reads which departments' online bookings are paused, and pauses one", async () => {
    const paused = [{ departmentId: "d-1", department: "Restaurant", paused: false }];
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(paused))
      .mockResolvedValueOnce(jsonResponse({ enabled: true, paused: true }));
    const client = api(fetchImpl as unknown as typeof fetch);
    expect(await client.listPauses()).toEqual(paused);
    expect(await client.setPause("d-1", true)).toEqual({ enabled: true, paused: true });
    expect(fetchImpl.mock.calls.map(([url, init]) => [init.method, url, init.body])).toEqual([
      ["GET", "/management-api/bookings/pauses", undefined],
      ["POST", "/management-api/bookings/departments/d-1/pause", '{"paused":true}'],
    ]);
  });

  it("requests the room plan with bookings for the selected Tables day", async () => {
    const day = { bookings: [booking], timeZone: "Europe/Madrid", rooms: [] };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(day));
    expect(await api(fetchImpl as unknown as typeof fetch).tablesDay("2026-08-20")).toEqual(day);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/bookings?date=2026-08-20&view=tables", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("createBooking POSTs the plain local date+time (NOT a UTC instant) and returns { id } (201)", async () => {
    const input = {
      bookingDate: "2026-08-20",
      bookingTime: "20:00",
      partySize: 4,
      contactName: "Morgan",
      contactPhone: null,
      notes: null,
      tableId: null,
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ id: "bk-1" }, true, 201));
    expect(await api(fetchImpl as unknown as typeof fetch).createBooking(input)).toEqual({
      id: "bk-1",
    });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/bookings", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const sentBody = fetchImpl.mock.calls[0]![1].body as string;
    expect(sentBody).not.toContain("T20:00");
    expect(sentBody).not.toContain("Z");
  });

  it("previewBooking POSTs the booking as the window holds it", async () => {
    const answer = {
      tables: [],
      until: "22:30",
      problem: null,
      alsoBooked: [],
      lostUntil: null,
      evening: null,
      past: false,
    };
    const input = {
      bookingId: "bk-1",
      bookingDate: "2027-01-09",
      bookingTime: "20:30",
      partySize: 5,
      tables: null,
      zoneId: "z1",
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
    expect(await api(fetchImpl as unknown as typeof fetch).previewBooking(input)).toEqual(answer);
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith("/management-api/bookings/preview", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
  });

  it("updateBooking PATCHes the patch and resolves undefined on a 204", async () => {
    const patch = { partySize: 6, contactName: "Morgan Taylor" };
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    await expect(
      api(fetchImpl as unknown as typeof fetch).updateBooking("bk-1", patch),
    ).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/bookings/bk-1", {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
  });

  it("seatBooking POSTs the optional table and returns { tabId }", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ tabId: "tab-9" }));
    expect(
      await api(fetchImpl as unknown as typeof fetch).seatBooking("bk-1", { tableId: "t-1" }),
    ).toEqual({ tabId: "tab-9" });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/bookings/bk-1/seat", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tableId: "t-1" }),
    });
  });

  it("seatBooking POSTs an empty body when no table is passed (reuse the booking's own table)", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ tabId: "tab-9" }));
    expect(await api(fetchImpl as unknown as typeof fetch).seatBooking("bk-1")).toEqual({
      tabId: "tab-9",
    });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/bookings/bk-1/seat", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
  });

  const named = [{ saleId: "s-1", amount: "40.00", invoiceNumber: "F/1" }];

  it("cancelBooking POSTs .../cancel with the payments it names and resolves each corrective's email", async () => {
    const answer = { correctives: [{ saleId: "s-1", invoiceNumber: "R/7", emailed: false }] };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
    await expect(
      api(fetchImpl as unknown as typeof fetch).cancelBooking("bk-1", { payments: [] }),
    ).resolves.toEqual(answer);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/bookings/bk-1/cancel", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payments: [] }),
    });
  });

  it("cancelBooking sends the deposit choice with the payments", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    await api(fetchImpl as unknown as typeof fetch).cancelBooking("bk-1", {
      payments: named,
      deposit: "give_back",
      place: "outside_waitron",
    });
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/bookings/bk-1/cancel", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payments: named, deposit: "give_back", place: "outside_waitron" }),
    });
  });

  it("markNoShow POSTs .../no-show with the payments it names and resolves each corrective's email", async () => {
    const answer = { correctives: [{ saleId: "s-1", invoiceNumber: "R/7", emailed: true }] };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
    await expect(
      api(fetchImpl as unknown as typeof fetch).markNoShow("bk-1", { payments: named }),
    ).resolves.toEqual(answer);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/bookings/bk-1/no-show", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payments: named }),
    });
  });

  it("refundBookingPayment POSTs the amount and document number to that payment's give-back route", async () => {
    const answer = { correctives: [{ saleId: "s-1", invoiceNumber: "R/7", emailed: false }] };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
    await expect(
      api(fetchImpl as unknown as typeof fetch).refundBookingPayment("bk-1", "s-1", {
        amount: "25.00",
        place: "outside_waitron",
        invoiceNumber: "S/4",
      }),
    ).resolves.toEqual(answer);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/bookings/bk-1/payments/s-1/give-back", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ amount: "25.00", place: "outside_waitron", invoiceNumber: "S/4" }),
    });
  });

  it("completeBooking POSTs .../complete and resolves undefined on a 204", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(emptyResponse());
    await expect(
      api(fetchImpl as unknown as typeof fetch).completeBooking("bk-1"),
    ).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/bookings/bk-1/complete", {
      method: "POST",
      credentials: "include",
    });
  });

  it("rejects with the envelope code when the table is busy (tab.already_open)", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: { code: "tab.already_open" } }, false, 409));
    await expect(
      api(fetchImpl as unknown as typeof fetch).seatBooking("bk-1", { tableId: "t-1" }),
    ).rejects.toMatchObject({
      code: "tab.already_open",
    });
  });
});

// listTables is core's read, not a booking route: the screen needs it for the table picker.
describe("BookingApi — listTables", () => {
  it("listTables GETs /management-api/tables with credentials", async () => {
    const rows = [
      {
        id: "t1",
        label: "4",
        zoneId: "z1",
        planTableId: null,
        createdAt: "2026-08-17T00:00:00Z",
      },
    ];
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(rows));
    expect(await api(fetchImpl as unknown as typeof fetch).listTables()).toEqual(rows);
    expect(fetchImpl).toHaveBeenCalledWith("/management-api/tables", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });
});

// `background` is the copy live refreshes read through: its GETs are passive, so an automatic poll
// does not count as session activity. The primitive marks a passive GET `x-waitron-live: 1`.
describe("BookingApi — background", () => {
  it("marks the background copy's GETs passive and leaves the original's GETs active", async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => jsonResponse([]));
    const liveData = {} as NonNullable<BookingApi["liveData"]>;
    const foreground = new BookingApi(
      createRequest({ fetchImpl: fetchImpl as unknown as typeof fetch }),
      liveData,
    );
    const background = foreground.background;

    await background.listBookings("2026-08-20");
    await background.listTables();
    await foreground.listBookings("2026-08-20");
    await foreground.listTables();

    const calls = fetchImpl.mock.calls as [string, RequestInit][];
    expect(calls.map(([url, init]) => [url, init.method])).toEqual([
      ["/management-api/bookings?date=2026-08-20", "GET"],
      ["/management-api/tables", "GET"],
      ["/management-api/bookings?date=2026-08-20", "GET"],
      ["/management-api/tables", "GET"],
    ]);
    for (const [, init] of calls.slice(0, 2)) {
      expect(new Headers(init.headers).get("x-waitron-live")).toBe("1");
    }
    // The original's GETs carry no headers at all — the exact init the wire-pin cases above expect.
    expect(fetchImpl).toHaveBeenNthCalledWith(3, "/management-api/bookings?date=2026-08-20", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
    expect(fetchImpl).toHaveBeenNthCalledWith(4, "/management-api/tables", {
      method: "GET",
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
    // The copy carries the same live-data source.
    expect(background.liveData).toBe(liveData);
    expect(background).not.toBe(foreground);
  });
});

describe("BookingApi — a booking's payments", () => {
  const sent = (fetchImpl: ReturnType<typeof vi.fn>) => {
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    return { url, method: init.method, body: JSON.parse(init.body as string) as unknown };
  };

  it("recordBookingPayment POSTs the payment to the booking's payments route", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ saleId: "sale-1" }, true, 201));
    const body = {
      amount: "1000.00",
      place: "outside_waitron",
      receivedOn: "2026-12-05",
      invoice: { kind: "ticket" as const },
      submissionId: "11111111-1111-4111-8111-111111111111",
      delivery: { medium: "email" as const, recipient: "ana@example.com" },
    };
    expect(
      await api(fetchImpl as unknown as typeof fetch).recordBookingPayment("bk-1", body),
    ).toEqual({ saleId: "sale-1" });
    expect(sent(fetchImpl)).toEqual({
      url: "/management-api/bookings/bk-1/payments",
      method: "POST",
      body,
    });
  });

  it("readPaymentDelivery reads the ways that booking's payment document can go", async () => {
    const ways = {
      receipt: { printers: [], startsOn: null },
      invoice: { printers: [], startsOn: null },
      emailAvailable: true,
    };
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(ways));
    expect(await api(fetchImpl as unknown as typeof fetch).readPaymentDelivery("bk-1")).toEqual(
      ways,
    );
    expect(fetchImpl.mock.calls[0]).toMatchObject([
      "/management-api/bookings/bk-1/payment-delivery",
      { method: "GET" },
    ]);
  });

  it("emailBookingPayment POSTs the address and request key to that payment's delivery route", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ id: "d-1", status: "pending" }));
    await api(fetchImpl as unknown as typeof fetch).emailBookingPayment(
      "bk-1",
      "sale-1",
      "accounts@acme.example",
      "key-1",
    );
    expect(sent(fetchImpl)).toEqual({
      url: "/management-api/bookings/bk-1/payments/sale-1/invoice-deliveries",
      method: "POST",
      body: { recipient: "accounts@acme.example", requestKey: "key-1" },
    });
  });

  it("addressLookup POSTs the operation to the management address route", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ available: true }));
    await api(fetchImpl as unknown as typeof fetch).addressLookup({ kind: "available" });
    expect(sent(fetchImpl)).toEqual({
      url: "/management-api/address-lookup",
      method: "POST",
      body: { kind: "available" },
    });
  });
});
