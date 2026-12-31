import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtDataTable, WtInput } from "@waitron/ui";
import type { FoundVisitDto } from "../api/orders-api.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import {
  BO,
  LI,
  mountFind,
  NOW,
  ONLINE,
  ROWS,
  SEATED,
  TERRACE,
  LEFT,
  found,
} from "../testing/find-customer-fixture.js";

beforeEach(async () => {
  await page.viewport(1280, 900);
  setLocale("en-GB");
  vi.setSystemTime(NOW);
  history.replaceState(null, "", "/find");
});
afterEach(() => {
  cleanupWidgets();
  vi.useRealTimers();
  setLocale("es-ES");
});

type Root = ShadowRoot;
const input = (root: Root) => root.querySelector<WtInput>('wt-input[name="q"]')!;
const type = (root: Root, value: string) =>
  userEvent.fill(input(root).shadowRoot!.querySelector("input")!, value);
const table = (root: Root) => root.querySelector<WtDataTable<unknown>>("wt-data-table");
const text = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();
const rows = (root: Root) => [
  ...(table(root)?.shadowRoot!.querySelectorAll<HTMLElement>("tbody tr") ?? []),
];
const cells = (root: Root) =>
  rows(root).map((row) => [...row.querySelectorAll("td:not([data-pinned]), th")].map(text));
const names = (root: Root) => rows(root).map((row) => text(row.querySelector("td, th")!));
const row = (root: Root, words: string) => rows(root).find((each) => text(each).includes(words))!;
const link = (root: Root, words: string) =>
  row(root, words).querySelector<HTMLAnchorElement>("a.row-activate")!;
const menu = (root: Root, words: string) => row(root, words).querySelector("wt-row-actions");
const orderWindow = (root: Root) =>
  root.querySelector("dashboard-order-detail-dialog")!.shadowRoot!.querySelector("wt-dialog");
const more = (root: Root) => root.querySelector<HTMLElement>("[data-test=show-more]");
const facts = (root: Root) =>
  root.querySelector("dashboard-booking-facts")?.shadowRoot!.querySelector("wt-dialog");

/** The page after "bo li" was typed and answered. */
async function searched(answer: FoundVisitDto[] = ROWS, options = {}) {
  const find = vi.fn().mockResolvedValue(found(answer));
  const mounted = await mountFind(find, options);
  await type(mounted.root, "bo li");
  await expect.poll(() => rows(mounted.root).length).toBeGreaterThan(0);
  return { ...mounted, find };
}

it("checks a waiting refund drawer until the search gets its result", async () => {
  const booking = structuredClone(BO);
  const payment = booking.booking!.payments[0]!;
  const place = { name: "Bar", opening: "waiting" as const };
  payment.waiting = false;
  payment.outcome = { kind: "given_back", on: "2026-12-24", place };
  const find = vi.fn().mockResolvedValue(found([booking]));
  const { root, request } = await mountFind(find);
  vi.useFakeTimers();
  input(root).dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Bo" } }));
  await vi.advanceTimersByTimeAsync(300);
  const updated = structuredClone(booking.booking!);
  Object.assign(updated.payments[0]!.outcome!.place!, { opening: "failed" });
  request.mockRejectedValueOnce(new Error()).mockResolvedValueOnce(updated);
  await vi.advanceTimersByTimeAsync(5100);
  expect(find).toHaveBeenCalledTimes(1);
  expect(text(rows(root)[0]!)).toContain("Refunded from Bar drawer");
  await vi.advanceTimersByTimeAsync(5100);
  expect(text(rows(root)[0]!)).toContain("Drawer didn’t open");
  await vi.advanceTimersByTimeAsync(5100);
  expect(request.mock.calls.filter(([url]) => url.endsWith("/b1"))).toHaveLength(2);
});

it("opens ready to type, with only the field, and one letter alone asks nothing", async () => {
  const { root, request } = await mountFind(vi.fn());
  await expect.poll(() => root.activeElement).toBe(input(root));
  expect(input(root).placeholder).toBe("Name, phone, email, order or invoice");
  expect(table(root)).toBeNull();
  await type(root, "b");
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(root.host).toHaveProperty("api.findCustomers.mock.calls", []);
  expect(request).not.toHaveBeenCalled();
  expect(table(root)).toBeNull();
});

it("draws the design's answer to bo li, each row a link to the visit itself", async () => {
  const { root } = await searched();
  expect(cells(root)).toEqual([
    ["Coming up"],
    ["Li Bo 655 010 204", "Booking · 2 guests", "Sat 2 Jan 14:00", "Booked", "—"],
    [
      "Bo Li 612 345 678",
      "Booking · 4 guestsAdvance payment: Receipt S/4 · €40.00 · outside Waitron · 7 Dec 2026",
      "Fri 8 Jan 21:00",
      "Booked",
      "—",
    ],
    ["Past"],
    ["Bo Li X1234567L", "Terrace 3", "13 Dec 15:10", "Paid", "€84.00"],
    ["Bo Li bo.li@terrace.example.com", "Online order 1042", "2 Dec 20:15", "Paid", "€25.00"],
    ["Bo Li 612 345 678", "Booking · 2 guests", "20 Nov 21:00", "Cancelled", "—"],
    ["Li Bo 655 010 204", "Terrace 5", "7 Nov 14:20", "Left without paying", "€46.20"],
  ]);
  const href = (words: string) => link(root, words).getAttribute("href");
  expect(href("Fri 8 Jan")).toBe("/bookings/date/2027-01-08/booking/b1");
  expect(href("1042")).toBe("/orders/order/o2");
  expect(href("Cancelled")).toBe("/find/booking/b3");
});

it("on a phone says the status only when it is not the usual one", async () => {
  await page.viewport(390, 1100);
  const { root } = await searched([
    LI,
    { ...LI, id: "b8", at: "2026-12-24T12:00:00Z" },
    { ...LI, id: "b9", part: "past", coming: false, at: "2026-12-17T13:00:00Z" },
    TERRACE,
    { ...LEFT, order: { ...LEFT.order!, credited: "in_part" } },
  ]);
  const lines = rows(root).map((each) => text(each).replaceAll(" ", " "));
  expect(lines[1]).toContain("Booking · 2 guests · Sat 2 Jan 14:00");
  expect(lines[1]).not.toContain("Booked");
  expect(lines[2]).toContain("Today 13:00");
  expect(lines[2]).not.toContain("Booked");
  expect(lines[4]).toContain("17 Dec 14:00 · Booked");
  expect(lines[5]).toMatch(/€84\.00.*Terrace 3 · 13 Dec 15:10$/);
  expect(lines[6]).toContain("Terrace 5 · 7 Nov 14:20 · Left without paying · Credited in part");
});

it("shows the two headings only together, with an exact number above both", async () => {
  const { root, find } = await searched([{ ...ONLINE, part: "exact" }, LI, TERRACE]);
  expect(names(root)).toEqual([
    "Bo Li bo.li@terrace.example.com",
    "Coming up",
    "Li Bo 655 010 204",
    "Past",
    "Bo Li X1234567L",
  ]);
  find.mockResolvedValue(found([TERRACE, ONLINE]));
  await type(root, "bo");
  await expect.poll(() => rows(root).length).toBe(2);
});

it("names a visit with no customer or no table by what it has", async () => {
  const bare = { ...TERRACE.order!, tables: [] };
  const { root } = await searched([
    { ...TERRACE, customer: { name: "7", detail: null } },
    { ...LEFT, customer: { name: null, detail: null }, order: { ...bare, counter: true } },
    { ...ONLINE, order: { ...bare, label: "Lunch", credited: "in_full" } },
    { ...TERRACE, id: "o9", order: bare },
    { ...TERRACE, id: "s1", order: { ...bare, orderNumber: null } },
  ]);
  expect(names(root).slice(0, 2)).toEqual(["7", "—"]);
  expect(cells(root).map((row) => row[1])).toEqual(["Terrace 3", "Counter", "Lunch", "No. 7", "—"]);
  expect(cells(root)[2]![3]).toBe("PaidCredited in full");
});

it("gives ⋮ only to a booking that still has an action, and › to every other row", async () => {
  const { root } = await searched([...ROWS, SEATED]);
  for (const words of ["Fri 8 Jan", "Eva"]) expect(menu(root, words)).not.toBeNull();
  for (const words of ["Terrace 3", "1042", "Cancelled", "Left without"]) {
    expect(menu(root, words)).toBeNull();
    expect(row(root, words).querySelector('[part~="row-link-chevron"]')).not.toBeNull();
  }
});

it.each([1280, 390])("⋮ makes no row taller than one with › at %i px", async (width) => {
  await page.viewport(width, 1100);
  const { root } = await searched([LI, TERRACE]);
  await expect.poll(() => menu(root, "Li Bo")).not.toBeNull();
  const height = (words: string) => row(root, words).getBoundingClientRect().height;
  await expect.poll(() => Math.abs(height("Li Bo") - height("X1234567L"))).toBeLessThanOrEqual(1);
});

it("Close returns to the same results and the same row, and nothing typed is in an address", async () => {
  const { root, find } = await searched();
  link(root, "1042").focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => orderWindow(root)?.open).toBe(true);
  expect(location.pathname).toBe("/find/order/o2");
  orderWindow(root)!.requestClose("cancel");
  await expect.poll(() => location.pathname).toBe("/find");
  await expect.poll(() => orderWindow(root)?.open ?? false).toBe(false);
  expect(rows(root)).toHaveLength(8);
  expect(input(root).value).toBe("bo li");
  await expect.poll(() => table(root)!.shadowRoot!.activeElement).toBe(link(root, "1042"));
  expect(find).toHaveBeenCalledOnce();
  expect(location.href + JSON.stringify(history.state)).not.toMatch(/bo.{0,3}li/);
});

it("opens a past booking's facts over the results, and Back closes them", async () => {
  const { root } = await searched();
  link(root, "Cancelled").click();
  await expect.poll(() => facts(root)?.open).toBe(true);
  expect(location.pathname).toBe("/find/booking/b3");
  history.back();
  await expect.poll(() => facts(root)?.open).toBe(false);
  expect(rows(root)).toHaveLength(8);
});

it("opens Edit from ⋮ at the booking's address, and Close puts the address back", async () => {
  const { root } = await searched();
  [...menu(root, "Fri 8 Jan")!.querySelectorAll<HTMLElement>("wt-button, a")]
    .find((item) => text(item) === "Edit…")!
    .click();
  await expect.poll(() => location.pathname).toBe("/find/booking/b1");
  const form = root.querySelector("dashboard-booking-form") as HTMLElement & { open: boolean };
  await expect.poll(() => form.open).toBe(true);
  form
    .shadowRoot!.querySelector<HTMLElement & { requestClose(why: string): void }>("wt-modal")!
    .requestClose("cancel");
  await expect.poll(() => location.pathname).toBe("/find");
});

it("a saved link opens its order, and says so when a booking is gone", async () => {
  history.replaceState(null, "", "/find/order/o2");
  const { root } = await mountFind(vi.fn());
  await expect.poll(() => orderWindow(root)?.open).toBe(true);
  expect(root.activeElement).not.toBe(input(root));
  cleanupWidgets();
  history.replaceState(null, "", "/find/booking/gone");
  const gone = await mountFind(vi.fn());
  await expect
    .poll(() => gone.root.querySelector("wt-banner")?.message)
    .toBe("That booking could not be found.");
  expect(location.pathname).toBe("/find");
});

it("keeps a linked booking on connection failure and retries that address", async () => {
  const { root, request } = await mountFind(vi.fn());
  request.mockRejectedValueOnce({ code: "connection.failed" });
  visitBooking("/find/booking/b3");
  const retry = () => root.querySelector<HTMLElement>("[data-first-read-retry]");
  await expect.poll(retry).not.toBeNull();
  expect(location.pathname).toBe("/find/booking/b3");
  request.mockResolvedValueOnce(ROWS[4]!.booking);
  retry()!.click();
  await expect.poll(() => facts(root)?.open).toBe(true);
  expect(retry()).toBeNull();
  expect(request.mock.calls.map(([url]) => url)).toEqual(
    Array(2).fill("/management-api/bookings/b3"),
  );
});

function visitBooking(path: string) {
  history.replaceState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

it.each(["shared.invalid_id", "authorization.not_permitted"])(
  "closes a refused booking link for %s",
  async (code) => {
    const { root, request } = await mountFind(vi.fn());
    request.mockRejectedValueOnce({ code });
    visitBooking("/find/booking/bad");
    await expect.poll(() => location.pathname).toBe("/find");
    expect(root.querySelector("wt-banner")).not.toBeNull();
    expect(root.querySelector("[data-first-read-retry]")).toBeNull();
  },
);

it("opens the failed link from the matching row without another booking read", async () => {
  const { root, request } = await mountFind(vi.fn().mockResolvedValue(found(ROWS)));
  request.mockRejectedValueOnce({ code: "server.internal" });
  visitBooking("/find/booking/b3");
  await expect.poll(() => root.querySelector("[data-first-read-retry]")).not.toBeNull();
  expect(root.querySelector("[role=alert]")?.textContent).toContain(
    "Bookings could not be loaded.",
  );
  await type(root, "bo li");
  await expect.poll(() => rows(root).length).toBe(8);
  expect(location.pathname).toBe("/find");
  expect(retryIn(root)).toBeNull();
  link(root, "Cancelled").click();
  await expect.poll(() => facts(root)?.open).toBe(true);
  expect(root.querySelector("[data-first-read-retry]")).toBeNull();
  expect(request.mock.calls.filter(([url]) => url.endsWith("/bookings/b3"))).toHaveLength(1);
});

it("opens a matching row when a search answers after the link fails", async () => {
  let answer!: (rows: ReturnType<typeof found>) => void;
  const find = vi.fn(
    () =>
      new Promise<ReturnType<typeof found>>((resolve) => {
        answer = resolve;
      }),
  );
  const { root, request } = await mountFind(find);
  await type(root, "bo li");
  await expect.poll(() => find.mock.calls.length).toBe(1);
  request.mockRejectedValueOnce({ code: "connection.failed" });
  visitBooking("/find/booking/b3");
  await expect.poll(() => retryIn(root)).not.toBeNull();
  answer(found(ROWS));
  await expect.poll(() => rows(root).length).toBe(8);
  link(root, "Cancelled").click();
  await expect.poll(() => facts(root)?.open).toBe(true);
  expect(retryIn(root)).toBeNull();
});

it("drops a failed booking panel when leaving the address", async () => {
  const { root, request } = await mountFind(vi.fn());
  request.mockRejectedValueOnce({ code: "connection.failed" });
  visitBooking("/find/booking/b3");
  const retry = () => root.querySelector("[data-first-read-retry]");
  await expect.poll(retry).not.toBeNull();
  visitBooking("/find");
  await expect.poll(retry).toBeNull();
});

it("retries both failed reads from one panel during an outage", async () => {
  const offline = { code: "connection.failed" };
  const find = vi.fn().mockRejectedValueOnce(offline).mockResolvedValue(found([]));
  const { root, request } = await mountFind(find);
  request.mockRejectedValueOnce(offline).mockResolvedValueOnce(ROWS[4]!.booking);
  await type(root, "bo li");
  await expect.poll(() => find.mock.calls.length).toBe(1);
  visitBooking("/find/booking/b3");
  await expect.poll(() => retryIn(root)).not.toBeNull();
  const buttons = () =>
    [root, table(root)?.shadowRoot].flatMap((at) =>
      Array.from(at?.querySelectorAll<HTMLElement>("[data-first-read-retry]") ?? []),
    );
  expect(buttons()).toHaveLength(1);
  expect(table(root)).toBeNull();
  buttons()[0]!.click();
  await expect.poll(() => facts(root)?.open).toBe(true);
  expect(find).toHaveBeenCalledTimes(2);
  expect(buttons()).toHaveLength(0);
});

it("names both failed reads when a search and linked booking fail on the server", async () => {
  const failure = { code: "server.internal" };
  const { root, request } = await mountFind(vi.fn().mockRejectedValue(failure));
  await type(root, "bo li");
  await expect
    .poll(() => table(root)?.shadowRoot?.querySelector("[data-first-read-retry]"))
    .toBeTruthy();
  request.mockRejectedValueOnce(failure);
  visitBooking("/find/booking/b3");
  await expect
    .poll(() => root.querySelector("[role=alert]")?.textContent)
    .toContain("Search results could not be loaded.");
  expect(root.querySelector("[role=alert]")?.textContent).toContain(
    "Bookings could not be loaded.",
  );
});

it("retries the table list without seating anyone or losing the search", async () => {
  const { root, request } = await mountFind(vi.fn().mockResolvedValue(found(ROWS)));
  request.mockRejectedValueOnce({ code: "server.internal" });
  await type(root, "bo li");
  const seat = () => menu(root, "Fri 8 Jan")?.querySelector<HTMLElement>("wt-button");
  await expect.poll(() => seat()?.textContent?.trim()).toBe("Seat");
  root.host.parentElement!.style.cssText += ";height:250px;overflow:auto";
  root.host.parentElement!.scrollTop = 300;
  seat()!.click();
  const retry = () => root.querySelector<HTMLElement>("[data-first-read-retry]");
  await expect.poll(retry).not.toBeNull();
  expect(retry()!.getBoundingClientRect().top).toBeLessThan(
    table(root)!.getBoundingClientRect().top,
  );
  expect(retry()!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    root.host.parentElement!.getBoundingClientRect().top,
  );
  retry()!.focus();
  retry()!.click();
  await expect.poll(() => seat()?.textContent?.trim()).toBe("Seat…");
  expect(retry()).toBeNull();
  expect(input(root).value).toBe("bo li");
  expect(request.mock.calls.map(([url]) => url)).toEqual(Array(2).fill("/management-api/tables"));
});

it("says nothing of a booking that proves gone after Back", async () => {
  const { root, request } = await mountFind(vi.fn());
  let refuse!: (error: unknown) => void;
  request.mockReturnValue(new Promise((_, reject) => (refuse = reject)));
  visitBooking("/find/booking/gone");
  await expect.poll(() => request.mock.calls.flat()).toContain("/management-api/bookings/gone");
  visitBooking("/find");
  refuse({ code: "booking.not_found" });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(root.querySelector("wt-banner")).toBeNull();
});

it("says that an order is no longer available, and keeps the results", async () => {
  const getOrder = vi.fn().mockRejectedValue({ code: "working_order.not_found", status: 404 });
  const { root } = await searched(ROWS, { api: { getOrder } });
  link(root, "1042").click();
  await expect
    .poll(() => root.querySelector("wt-banner")?.message)
    .toBe("This order is no longer available.");
  await expect.poll(() => location.pathname).toBe("/find");
  expect(rows(root)).toHaveLength(8);
});

it("keeps the last results until the new ones come, and drops a late answer", async () => {
  const answers = new Map<string, (value: unknown) => void>();
  const find = vi.fn((asked: string) => new Promise((resolve) => answers.set(asked, resolve)));
  const { root } = await mountFind(find);
  await type(root, "bo");
  await expect.poll(() => answers.has("bo")).toBe(true);
  answers.get("bo")!(found([TERRACE]));
  await expect.poll(() => rows(root).length).toBe(1);
  await type(root, "bo l");
  await expect.poll(() => answers.has("bo l")).toBe(true);
  await type(root, "bo li");
  await expect.poll(() => answers.has("bo li")).toBe(true);
  expect(text(rows(root)[0]!)).toContain("Terrace 3");
  answers.get("bo li")!(found([ONLINE]));
  await expect.poll(() => text(rows(root)[0]!)).toContain("1042");
  answers.get("bo l")!(found([LEFT]));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(text(rows(root)[0]!)).toContain("1042");
  await type(root, "");
  await expect.poll(() => table(root)).toBeNull();
});

it("shows what the box answers for one page more with Show more, whatever left the first", async () => {
  const find = vi.fn(async (_text: string, pages: number) =>
    pages === 1 ? found([TERRACE, ONLINE], true) : found([ONLINE, LEFT]),
  );
  const { root } = await mountFind(find);
  await type(root, "bo li");
  await expect.poll(() => more(root)).not.toBeNull();
  more(root)!.focus();
  await userEvent.keyboard("{Enter}");
  const visits = () => cells(root).map((row) => row[1]);
  await expect.poll(visits).toEqual(["Online order 1042", "Terrace 5"]);
  expect(find.mock.calls).toEqual([
    ["bo li", 1],
    ["bo li", 2],
  ]);
  expect(more(root)).toBeNull();
  await expect.poll(() => root.activeElement).toBe(root.querySelector("h1"));
});

it("Show more adds nothing to the last results once the text has changed", async () => {
  const find = vi.fn().mockResolvedValue(found([LI], true));
  const { root } = await mountFind(find);
  await type(root, "bo li");
  await expect.poll(() => more(root)).not.toBeNull();
  find.mockResolvedValue(found([BO]));
  const typed = input(root).shadowRoot!.querySelector("input")!;
  typed.value = "bo lind";
  typed.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  more(root)!.click();
  await expect.poll(() => names(root).join()).toContain("Bo Li");
  expect(find.mock.calls).toEqual([
    ["bo li", 1],
    ["bo lind", 1],
  ]);
});

const retryIn = (at: ParentNode) => at.querySelector<HTMLElement>("[data-first-read-retry]");

it("says beside Show more that only more results failed, and Try again asks for them", async () => {
  const { root, find } = await searched([TERRACE]);
  find.mockResolvedValueOnce(found([TERRACE], true));
  await type(root, "bo");
  await expect.poll(() => more(root)).not.toBeNull();
  for (const press of [() => more(root)!.click(), () => retryIn(root)!.click()]) {
    find.mockRejectedValueOnce({ code: "server.internal" });
    const asked = find.mock.calls.length;
    press();
    await expect.poll(() => find.mock.calls.length).toBe(asked + 1);
    await expect.poll(() => retryIn(root)).not.toBeNull();
    expect(text(root.querySelector("wt-data-table ~ * [data-first-read-failed]")!)).toContain(
      "More results could not be loaded.",
    );
    expect(retryIn(table(root)!.shadowRoot!)).toBeNull();
    expect(rows(root)).toHaveLength(1);
    await expect.poll(() => more(root)?.hasAttribute("loading")).toBe(false);
  }
  await expect.poll(() => retryIn(root)?.hasAttribute("loading")).toBe(false);
  find.mockResolvedValueOnce(found([TERRACE, ONLINE], true));
  retryIn(root)!.click();
  await expect.poll(() => rows(root).length).toBe(2);
  expect(find.mock.lastCall).toEqual(["bo", 2]);
  expect(retryIn(root)).toBeNull();
});

it("says in the table that a search failed, or the rows' own reading again, and Try again asks the same", async () => {
  const find = vi.fn().mockRejectedValueOnce({ code: "server.internal" });
  const { root, request } = await mountFind(find.mockResolvedValue(found([SEATED, TERRACE])));
  const again = () => retryIn(table(root)!.shadowRoot!);
  await type(root, "bo li");
  await expect.poll(() => table(root) && again()).toBeTruthy();
  again()!.click();
  await expect.poll(() => rows(root).length).toBe(2);
  request.mockResolvedValue([]);
  find.mockRejectedValueOnce({ code: "server.internal" });
  menu(root, "Eva")!.querySelector<HTMLElement>("wt-button")!.click();
  await expect.poll(again).not.toBeNull();
  expect(rows(root)).toHaveLength(2);
  expect(retryIn(root)).toBeNull();

  find.mockResolvedValueOnce({ state: "failed" });
  await type(root, "bo lix");
  await expect.poll(() => rows(root)).toEqual([]);
  expect(text(table(root)!.shadowRoot!.querySelector("[data-first-read-failed]")!)).toContain(
    "Search results could not be loaded.",
  );
  find.mockResolvedValueOnce(found([ONLINE]));
  again()!.click();
  await expect.poll(() => rows(root).length).toBe(1);
  expect(find.mock.lastCall).toEqual(["bo lix", 1]);
  expect(again()).toBeNull();
});

it("asks again while the box prepares its list, and says that nothing matches, with no word of filters", async () => {
  const find = vi.fn().mockResolvedValueOnce({ state: "preparing" }).mockResolvedValue(found([]));
  const { root } = await mountFind(find);
  await type(root, "bo lix");
  await expect.poll(() => find.mock.calls.length).toBe(1);
  expect(table(root)!.loading).toBe(true);
  const words = () => table(root)!.shadowRoot!.textContent;
  await expect.poll(words, { timeout: 4_000 }).toContain("Nothing matches your search.");
  expect(words()).not.toContain("filters");
  expect(find).toHaveBeenCalledTimes(2);
});

it("puts a search that is too long beside the field", async () => {
  const find = vi
    .fn()
    .mockRejectedValue({ code: "management.request_invalid", params: { field: "text" } });
  const { root } = await mountFind(find);
  await type(root, "b".repeat(101));
  await expect.poll(() => input(root).error).toBe("The search is longer than 100 characters.");
  expect(table(root)).toBeNull();
});

it("reads every page shown again, in one ask, after a booking changed", async () => {
  const { root, request, find } = await searched([BO, SEATED]);
  find.mockImplementation(async (_text: string, pages: number) =>
    pages === 1 ? found([BO, SEATED], true) : found([BO, SEATED, TERRACE]),
  );
  await type(root, "bo");
  await expect.poll(() => more(root)).not.toBeNull();
  more(root)!.click();
  await expect.poll(() => text(rows(root).at(-1)!)).toContain("Terrace 3");
  request.mockResolvedValue([]);
  find.mockResolvedValue(found([BO, TERRACE]));
  menu(root, "Eva")!.querySelector<HTMLElement>("wt-button")!.click();
  await expect.poll(() => row(root, "Eva")).toBeUndefined();
  expect(find.mock.calls.map(([, pages]) => pages as number)).toEqual([1, 1, 2, 2]);
  expect(row(root, "Terrace 3")).toBeDefined();
});

it("tells one person's visits apart by name: each says the visit and its date", async () => {
  const { root } = await searched([
    BO,
    TERRACE,
    { ...TERRACE, id: "o9", customer: { name: null, detail: null } },
  ]);
  const spoken = [...table(root)!.shadowRoot!.querySelectorAll("a.row-activate")].map((each) =>
    each.getAttribute("aria-label"),
  );
  expect(spoken).toEqual([
    "Edit: Bo Li · Booking · 4 guests · Fri 8 Jan 21:00",
    "View details: Bo Li · Terrace 3 · 13 Dec 15:10",
    "View details: Terrace 3 · 13 Dec 15:10",
  ]);
});

it("shows a guest's request with its status, to look at and not to edit", async () => {
  const request = { ...LI, booking: { ...LI.booking!, status: "requested" as const } };
  const { root } = await searched([request]);
  expect(text(row(root, "Li Bo"))).toContain("Requested");
  expect(menu(root, "Li Bo")).toBeNull();
  expect(link(root, "Li Bo").getAttribute("href")).toBe("/find/booking/b2");
  expect(link(root, "Li Bo").getAttribute("aria-label")).toMatch(/^View details: /);
  await page.viewport(390, 1100);
  await expect.poll(() => text(row(root, "Li Bo"))).toContain("Sat 2 Jan 14:00 · Requested");
});

it("prints an order's receipt again from its window, and says so there", async () => {
  history.replaceState(null, "", "/find/order/o2");
  const { root } = await mountFind(vi.fn());
  const detail = root.querySelector("dashboard-order-detail-dialog")!;
  const row = { ...ONLINE.order, id: "o2" };
  detail.dispatchEvent(new CustomEvent("order-reprint", { detail: { row } }));
  const reprint = root.querySelector("dashboard-order-reprint-dialog")!;
  await expect.poll(() => reprint.row).toBe(row);
  reprint.dispatchEvent(new CustomEvent("order-print-queued", { detail: "Sent" }));
  await expect.poll(() => detail.querySelector("wt-toast")?.message).toBe("Sent");
  expect(reprint.row).toBeNull();
});

it("without Bookings, or its permission, draws no booking windows", async () => {
  history.replaceState(null, "", "/find/booking/b3");
  const { root } = await searched([TERRACE, ONLINE], { bookings: false });
  expect(root.querySelector("dashboard-booking-facts, dashboard-booking-form")).toBeNull();
  expect(location.pathname).toBe("/find");
});
