import { AppError } from "@waitron/shared";
import { expect, it, onTestFinished, vi } from "vitest";
import { createCustomerMenuApp } from "../customer-menu-public.js";
import { guestBuild } from "../testing/guest-build.js";
import type { BookingView } from "./routes.js";

const origin = "https://guest.example";
const key = "a.private-link_123";
const submissionId = "5b0e6c1e-6d0a-4f6e-9f0c-2f4a5b8f3c11";
const BOOK = "/_book/api/bookings";
const OPEN = "/_book/api/booking";
const CHANGE = "/_book/api/booking/change";
const CANCEL = "/_book/api/booking/cancel";
const TIMES = "/_book/api/times/sol?party=4&day=2027-01-10";
const calls = [
  ["book", "POST", BOOK, { submissionId, party: 4 }],
  ["open", "GET", OPEN, undefined],
  ["change", "POST", CHANGE, { party: 5, date: "2027-01-10", time: "19:00" }],
  ["cancel", "POST", CANCEL, {}],
] as const;
const malformed = [
  ["change", "POST", CHANGE, { ...calls[2][3], party: 0 }, "party"],
  ["cancel", "POST", CANCEL, { id: key }, "id"],
] as const;
const writes = calls.filter(([name]) => name !== "open");
type Call = (typeof calls)[number];
type Saved = Awaited<ReturnType<BookingView["open"]>>;
type Placed = Awaited<ReturnType<BookingView["book"]>>;

const booking = { status: "booked", name: "Laura Vega" } as unknown as Saved;
const placed = { key, booking } as unknown as Placed;

async function fixture(enabled = true) {
  const box = { ready: true };
  const view = {
    book: vi.fn<BookingView["book"]>(async () => placed),
    open: vi.fn<BookingView["open"]>(async () => booking),
    change: vi.fn<BookingView["change"]>(async () => booking),
    cancel: vi.fn<BookingView["cancel"]>(async () => booking),
  };
  const log = vi.fn();
  const app = createCustomerMenuApp(
    await guestBuild(),
    {
      read: () => Promise.reject(new Error("not a menu")),
      readPhoto: async () => null,
      readFont: async () => null,
      booking: enabled ? { ...view, ready: () => box.ready, read: async () => [] } : undefined,
    },
    async () => true,
    log,
    undefined,
    async () => origin,
  );
  const send = async (
    [, method, path, body]: Call | readonly [string, string, string, unknown],
    changes: Record<string, string | undefined> = {},
  ) => {
    const headers = new Headers({ authorization: "Bearer " + key });
    if (method === "POST") {
      headers.set("origin", origin);
      headers.set("content-type", "application/json");
    }
    for (const [name, value] of Object.entries(changes))
      if (value === undefined) headers.delete(name);
      else headers.set(name, value);
    return app.request(path, {
      method,
      headers,
      ...(body !== undefined && {
        body:
          typeof body === "string" || body instanceof ReadableStream ? body : JSON.stringify(body),
        duplex: "half",
      }),
    } as RequestInit);
  };
  const untouched = () => {
    for (const work of Object.values(view)) expect(work).not.toHaveBeenCalled();
  };
  return { app, box, view, log, send, untouched };
}
const [book, open, change, cancel] = calls;

async function refused(reply: Response, status: number, code: string, params: object = {}) {
  expect(reply.status).toBe(status);
  expect(await reply.json()).toEqual({ error: { code, params } });
  expect(reply.headers.get("cache-control")).toBe("no-store");
  const wait = reply.headers.get("retry-after");
  if (status === 429 || status === 503) expect(Number(wait)).toBeGreaterThan(0);
  else expect(wait).toBeNull();
}

/** Work that ends only when the test says so. */
function held<T>() {
  let release!: (value: T) => void;
  let fail!: (error: Error) => void;
  const work = new Promise<T>((resolve, reject) => {
    release = resolve;
    fail = reject;
  });
  return { work, release, fail };
}

it("books, reads, changes and cancels, handing on the body and the key", async () => {
  const { view, send } = await fixture();
  for (const call of calls) {
    const reply = await send(call);
    expect(reply.status).toBe(call[0] === "book" ? 201 : 200);
    expect(reply.headers.get("cache-control")).toBe("no-store");
    expect(await reply.json()).toEqual(call[0] === "book" ? placed : booking);
  }
  expect(view.book.mock.calls).toEqual([[book[3]]]);
  expect(view.open.mock.calls).toEqual([[key]]);
  expect(view.change.mock.calls).toEqual([[key, change[3]]]);
  expect(view.cancel.mock.calls).toEqual([[key, cancel[3]]]);
});

it("passes on the venue's refusal, and needs no key to book", async () => {
  const { view, send } = await fixture();
  const params = { times: [], zones: [{ id: "room", name: "Room" }] };
  view.book.mockResolvedValueOnce({ status: 409, error: { code: "booking.full", params } });
  await refused(await send(book, { authorization: "Basic x" }), 409, "booking.full", params);
  const gone = { status: 410, error: { code: "booking.link_ended", params: {} } } as const;
  view.open.mockResolvedValueOnce(gone);
  await refused(await send(open), 410, "booking.link_ended");
  const held = { status: 503, error: { code: "venue.unavailable", params: {} } } as const;
  view.cancel.mockResolvedValueOnce(held);
  await refused(await send(cancel), 503, "venue.unavailable");
});

it("answers 404 to another method or path, and to all four without booking", async () => {
  const { app, send, untouched } = await fixture();
  for (const [name, , path] of calls)
    expect((await send([name, "PUT", path, {}])).status).toBe(404);
  for (const path of ["/_book/api/place/sol", OPEN, BOOK + "/", CHANGE + "/x"])
    expect((await send(["", "POST", path, {}])).status).toBe(404);
  for (const path of [BOOK, CHANGE, CANCEL])
    expect((await send(["", "GET", path, undefined])).status).toBe(404);
  expect((await app.request(OPEN, { method: "HEAD" })).status).toBe(404);
  untouched();
  const off = await fixture(false);
  for (const call of calls) expect((await off.send(call)).status).toBe(404);
  off.untouched();
});

it("answers 404 to all four with a query, and counts none of them", async () => {
  const { send, untouched } = await fixture();
  for (let i = 0; i < 31; i++)
    for (const [name, method, path, body] of calls)
      expect((await send([name, method, path + "?extra=1", body])).status).toBe(404);
  untouched();
  for (const call of calls) expect((await send(call)).status).toBe(call === book ? 201 : 200);
});

it("refuses another site, and a write that names none", async () => {
  const { send, untouched, view } = await fixture();
  for (const call of calls)
    await refused(await send(call, { origin: "https://other.example" }), 403, "request.foreign");
  for (const call of writes)
    await refused(await send(call, { origin: undefined }), 403, "request.foreign");
  untouched();
  expect((await send(open, { origin })).status).toBe(200);
  expect(view.open).toHaveBeenCalledOnce();
});

it.each([undefined, "Bearer " + "x".repeat(15), "Basic " + key])(
  "refuses to read, change or cancel with the key %s",
  async (authorization) => {
    const { send, untouched } = await fixture();
    for (const call of [open, change, cancel])
      await refused(await send(call, { authorization }), 401, "pass.invalid");
    untouched();
  },
);

it("checks the site, then the key, then the body, before it counts a press", async () => {
  const { send, box, untouched } = await fixture();
  const bad = ["change", "POST", CHANGE, "{"] as const;
  const foreign = { origin: undefined, authorization: undefined };
  box.ready = false;
  await refused(await send(bad, foreign), 503, "venue.unavailable");
  box.ready = true;
  await refused(await send(bad, foreign), 403, "request.foreign");
  await refused(await send(bad, { authorization: undefined }), 401, "pass.invalid");
  const invalid = { field: "body" };
  for (let i = 0; i < 21; i++) await refused(await send(bad), 400, "request.invalid", invalid);
  untouched();
  expect((await send(change)).status).toBe(200);
});

it("refuses a body that is not JSON, or is over 65,536 bytes", async () => {
  const { send, untouched } = await fixture();
  for (const [name, method, path] of writes) {
    const call = (body: string) => [name, method, path, body] as const;
    const invalid = { field: "body" };
    await refused(await send(call("{")), 400, "request.invalid", invalid);
    const text = { "content-type": "text/plain" };
    await refused(await send(call("{}"), text), 400, "request.invalid", invalid);
    await refused(await send(call(" ".repeat(65537))), 413, "request.too_large");
  }
  untouched();
});

it("counts 20 changes and cancellations, and 30 reads, a minute for each key", async () => {
  const { send, view } = await fixture();
  let time = 100;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => time);
  onTestFinished(() => clock.mockRestore());
  const other = { authorization: "Bearer another.private-link_456" };
  for (let i = 0; i < 20; i++) expect((await send(i % 2 ? change : cancel)).status).toBe(200);
  for (const call of [change, cancel]) {
    await refused(await send(call), 429, "limit.reached");
    expect((await send(call, other)).status).toBe(200);
  }
  expect(view.change).toHaveBeenCalledTimes(11);
  for (let i = 0; i < 30; i++) expect((await send(open)).status).toBe(200);
  await refused(await send(open), 429, "limit.reached");
  expect((await send(open, other)).status).toBe(200);
  time += 60000;
  for (const call of [open, change]) expect((await send(call)).status).toBe(200);
});

it("counts a change or a cancellation with a wrong field in its key's minute", async () => {
  const { send, untouched } = await fixture();
  for (let i = 0; i < 20; i++) {
    const [name, method, path, body] = malformed[i % 2]!;
    expect((await send([name, method, path, body])).status).toBe(400);
  }
  for (const [name, method, path, body] of malformed)
    await refused(await send([name, method, path, body]), 429, "limit.reached");
  untouched();
});

it("takes 300 bookings, changes and cancellations a minute in all", async () => {
  const { send } = await fixture();
  let time = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => (time += 5));
  onTestFinished(() => clock.mockRestore());
  for (const [name, method, path, body, field] of malformed)
    await refused(await send([name, method, path, body]), 400, "request.invalid", { field });
  for (let i = 0; i < 298; i++) expect((await send(book)).status).toBe(201);
  for (const call of [change, cancel]) expect((await send(call)).status).toBe(200);
  for (const call of writes) await refused(await send(call), 429, "limit.reached");
  expect((await send(open)).status).toBe(200);
});

it.each(["an answer", "a refusal", "an error"])(
  "works on two writes at once, and gives a place back after %s",
  async (end) => {
    const { app, view, send } = await fixture();
    const first = held<Placed>();
    const second = held<Saved>();
    view.book.mockReturnValueOnce(first.work);
    view.change.mockReturnValueOnce(second.work);
    const busy = [send(book), send(change)];
    await vi.waitFor(() => expect(view.change).toHaveBeenCalledOnce());
    for (const call of writes) await refused(await send(call), 429, "limit.reached");
    for (const body of [{}, null, { submissionId: "1" }])
      await refused(await send(["book", "POST", BOOK, body]), 400, "request.invalid", {
        field: body ? "submissionId" : "body",
      });
    for (const [name, method, path, body, field] of malformed)
      await refused(await send([name, method, path, body]), 400, "request.invalid", { field });
    expect((await app.request(TIMES)).status).toBe(200);
    expect((await send(open)).status).toBe(200);
    expect(view.book).toHaveBeenCalledOnce();
    if (end === "an answer") first.release(placed);
    else if (end === "a refusal")
      first.release({ status: 409, error: { code: "booking.off", params: {} } });
    else first.fail(new Error("broken"));
    expect((await busy[0]!).status).toBe({ "an answer": 201, "a refusal": 409 }[end] ?? 503);
    expect((await send(book)).status).toBe(201);
    second.release(booking);
    expect((await busy[1]!).status).toBe(200);
  },
);

it("answers after four seconds, and keeps the place until the work ends", async () => {
  const { view, send } = await fixture();
  const slow = [held<Placed>(), held<Placed>()];
  for (const { work } of slow) view.book.mockReturnValueOnce(work);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => void vi.useRealTimers());
  const late = [send(book), send(book)];
  for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(0);
  expect(view.book).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(4000);
  for (const reply of late) await refused(await reply, 503, "venue.unavailable");
  await refused(await send(book), 429, "limit.reached");
  slow[0]!.release(placed);
  await vi.advanceTimersByTimeAsync(0);
  expect((await send(book)).status).toBe(201);
  slow[1]!.release(placed);
});

it("keeps bodies that never end away from the reads, and forgets them once they stop", async () => {
  const { app, send, untouched } = await fixture();
  const senders: ReadableStreamDefaultController[] = [];
  const stalled = Array.from({ length: 8 }, () =>
    send([
      "book",
      "POST",
      BOOK,
      new ReadableStream({ start: (sender) => void senders.push(sender) }),
    ]),
  );
  await refused(await send(book), 429, "limit.reached");
  expect((await app.request(TIMES)).status).toBe(200);
  expect((await send(open, { authorization: undefined })).status).toBe(401);
  untouched();
  for (const sender of senders) sender.error(new Error("closed"));
  for (const reply of stalled) expect((await reply).status).toBe(503);
  const again = await Promise.all([send(book), send(book)]);
  expect(again.map(({ status }) => status)).toEqual([201, 201]);
});

it("refuses while the box waits, before the work and when it ends", async () => {
  const { box, view, send, untouched } = await fixture();
  box.ready = false;
  for (const call of calls) await refused(await send(call), 503, "venue.unavailable");
  untouched();
  for (const call of calls) {
    box.ready = true;
    view[call[0]].mockImplementationOnce(async () => {
      box.ready = false;
      return { status: 409, error: { code: "booking.off", params: {} } };
    });
    await refused(await send(call), 503, "venue.unavailable");
  }
});

it("logs a failure by its code alone", async () => {
  const { view, log, send } = await fixture();
  const error = new AppError("management.request_invalid", { field: submissionId + key });
  for (const call of [book, change]) {
    log.mockClear();
    view[call[0]].mockRejectedValueOnce(error);
    await refused(await send(call), 503, "venue.unavailable");
    expect(log.mock.calls).toEqual([
      ["warn", "server.customer_menu_read_failed", { errorCode: error.code }],
    ]);
  }
  log.mockClear();
  view.book.mockRejectedValueOnce(new Error(submissionId + key));
  await refused(await send(book), 503, "venue.unavailable");
  expect(log.mock.calls).toEqual([
    ["warn", "server.customer_menu_read_failed", { errorCode: "unknown" }],
  ]);
});
