import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtDataTable, WtInput } from "@waitron/ui";
import type { FoundVisitDto } from "../api/orders-api.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import {
  BO,
  GONE,
  LI,
  LINDQVIST,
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

it("opens ready to type, with only the field, and one letter alone asks nothing", async () => {
  const { root } = await mountFind(vi.fn());
  await expect.poll(() => root.activeElement).toBe(input(root));
  expect(input(root).placeholder).toBe("Name, phone, email, order or invoice");
  expect(table(root)).toBeNull();
  await type(root, "b");
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(root.host).toHaveProperty("api.findCustomers.mock.calls", []);
  expect(table(root)).toBeNull();
});

it("draws the design's answer to bo li", async () => {
  const { root } = await searched();
  expect(cells(root)).toEqual([
    ["Coming up"],
    ["Li Bo 655 010 204", "Booking · 2 guests", "Sat 2 Jan 14:00", "Booked", "—"],
    [
      "Bo Li 612 345 678",
      "Booking · 4 guestsDeposit: Receipt S/4 · €40.00 · 7 Dec 2026",
      "Fri 8 Jan 21:00",
      "Booked",
      "—",
    ],
    ["Past"],
    ["Bo Li X1234567L", "Terrace 3", "13 Dec 15:10", "Paid", "€84.00"],
    ["Bo Li bo.li@terrace.example.com", "Online order 1042", "2 Dec 20:15", "Paid", "€25.00"],
    ["Bo Li 612 345 678", "Booking · 3 guests", "20 Nov 21:00", "Cancelled", "—"],
    ["Li Bo 655 010 204", "Terrace 5", "7 Nov 14:20", "Left without paying", "€46.20"],
    ["Bo Lindqvist bo.lindqvist@example.com", "Online order 871", "18 Oct 13:40", "Paid", "€31.40"],
  ]);
});

it("on a phone says the status only when it is not the usual one", async () => {
  await page.viewport(390, 1100);
  const lastWeek = { ...LI.booking!, id: "b9", bookingDate: "2026-12-17" };
  const { root } = await searched([
    LI,
    { ...LI, id: "b9", part: "past", booking: lastWeek },
    TERRACE,
    { ...LEFT, order: { ...LEFT.order!, credited: "in_part" } },
  ]);
  const lines = rows(root).map((each) => text(each).replaceAll(" ", " "));
  expect(lines[1]).toContain("Booking · 2 guests · Sat 2 Jan 14:00");
  expect(lines[1]).not.toContain("Booked");
  expect(lines[3]).toContain("17 Dec 14:00 · Booked");
  expect(lines[4]).toMatch(/€84\.00.*Terrace 3 · 13 Dec 15:10$/);
  expect(lines[5]).toContain("Terrace 5 · 7 Nov 14:20 · Left without paying · Credited in part");
});

it("shows the two headings only together, with an exact number above both", async () => {
  const { root, find } = await searched([{ ...LINDQVIST, part: "exact" }, LI, TERRACE]);
  expect(names(root).map((name) => name.slice(0, 9))).toEqual([
    "Bo Lindqv",
    "Coming up",
    "Li Bo 655",
    "Past",
    "Bo Li X12",
  ]);
  find.mockResolvedValue(found([TERRACE, ONLINE]));
  await type(root, "bo");
  await expect.poll(() => rows(root).length).toBe(2);
});

it("names a visit with no customer or no table by what it has", async () => {
  const detail = { kind: "order", value: "7" };
  const bare = { ...TERRACE.order!, tables: [] };
  const { root } = await searched([
    { ...TERRACE, customer: { name: null, detail } },
    { ...LEFT, customer: { name: null, detail: null }, order: { ...bare, counter: true } },
    { ...ONLINE, order: { ...bare, label: "Lunch", credited: "in_full" } },
    { ...LINDQVIST, order: bare },
    { ...LINDQVIST, id: "s1", kind: "sale", order: { ...bare, orderNumber: null } },
  ]);
  expect(names(root).slice(0, 2)).toEqual(["7", "—"]);
  expect(cells(root).map((row) => row[1])).toEqual(["Terrace 3", "Counter", "Lunch", "No. 7", "—"]);
  expect(cells(root)[2]![3]).toBe("PaidCredited in full");
});

it("gives ⋮ only to a booking that still has an action, and › to every other row", async () => {
  const { root } = await searched([...ROWS, SEATED]);
  const items = (words: string) =>
    [...menu(root, words)!.querySelectorAll("wt-button, a")].map(text);
  expect(items("Fri 8 Jan")).toEqual([
    "Seat…",
    "Record a payment…",
    "No-show",
    "Edit…",
    "Refund €40.00 deposit…",
    "Email Receipt S/4…",
    "Cancel booking",
  ]);
  expect(items("Eva")).toEqual(["Complete"]);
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

it("links each row to the visit itself, so a new tab opens that", async () => {
  const { root } = await searched();
  const href = (words: string) => link(root, words).getAttribute("href");
  expect(href("Fri 8 Jan")).toBe("/bookings/date/2027-01-08/booking/b1");
  expect(href("1042")).toBe("/orders/order/o2");
  expect(href("Cancelled")).toBe("/find/booking/b3");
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
  expect(rows(root)).toHaveLength(9);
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
  expect(rows(root)).toHaveLength(9);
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

it("says nothing of a booking that proves gone after Back", async () => {
  const { root, request } = await mountFind(vi.fn());
  let refuse!: (error: unknown) => void;
  request.mockReturnValue(new Promise((_, reject) => (refuse = reject)));
  const go = (path: string) => {
    history.replaceState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  };
  go("/find/booking/gone");
  await expect.poll(() => request.mock.calls.flat()).toContain("/management-api/bookings/gone");
  go("/find");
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
  expect(rows(root)).toHaveLength(9);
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

it("adds the next fifty with Show more, each visit once", async () => {
  const find = vi.fn(async (_text: string, at: number) =>
    found(at === 0 ? [TERRACE, ONLINE] : [ONLINE, LEFT], { page: at, total: 52 }),
  );
  const { root } = await mountFind(find);
  await type(root, "bo li");
  const more = () => root.querySelector<HTMLElement>('[data-test="show-more"]');
  await expect.poll(more).not.toBeNull();
  more()!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => rows(root).length).toBe(3);
  expect(find.mock.calls).toEqual([
    ["bo li", 0],
    ["bo li", 1],
  ]);
  expect(more()).toBeNull();
  await expect.poll(() => root.activeElement).toBe(root.querySelector("h1"));
});

it("Show more adds nothing to the last results once the text has changed", async () => {
  const find = vi.fn().mockResolvedValue(found([LI], { total: 90 }));
  const { root } = await mountFind(find);
  await type(root, "bo li");
  await expect.poll(() => root.querySelector("[data-test=show-more]")).not.toBeNull();
  find.mockResolvedValue(found([BO]));
  const typed = input(root).shadowRoot!.querySelector("input")!;
  typed.value = "bo lind";
  typed.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  root.querySelector<HTMLElement>("[data-test=show-more]")!.click();
  await expect.poll(() => names(root).join()).toContain("Bo Li");
  expect(find.mock.calls).toEqual([
    ["bo li", 0],
    ["bo lind", 0],
  ]);
});

it("says what failed, and Try again searches again", async () => {
  const find = vi
    .fn()
    .mockResolvedValueOnce(found([TERRACE]))
    .mockResolvedValue({ state: "failed" });
  const { root } = await mountFind(find);
  await type(root, "bo");
  await expect.poll(() => rows(root).length).toBe(1);
  await type(root, "bo li");
  const failed = () => table(root)?.shadowRoot!.querySelector("[data-first-read-failed]") ?? null;
  await expect.poll(failed).not.toBeNull();
  expect(text(failed()!)).toContain("Search results could not be loaded.");
  expect(rows(root)).toEqual([]);
  find.mockResolvedValue(found([ONLINE]));
  failed()!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await expect.poll(() => rows(root).length).toBe(1);
  expect(failed()).toBeNull();
});

it("asks again while the box prepares its list", async () => {
  const find = vi
    .fn()
    .mockResolvedValueOnce({ state: "preparing" })
    .mockResolvedValue(found([TERRACE]));
  const { root } = await mountFind(find);
  await type(root, "bo li");
  await expect.poll(() => find.mock.calls.length).toBe(1);
  expect(table(root)!.loading).toBe(true);
  await expect.poll(() => rows(root).length, { timeout: 4_000 }).toBe(1);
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

it("says that nothing matches, with no word of filters", async () => {
  const { root } = await mountFind(vi.fn().mockResolvedValue(found([])));
  await type(root, "bo lix");
  await expect
    .poll(() => table(root)?.shadowRoot!.textContent)
    .toContain("Nothing matches your search.");
  expect(table(root)!.shadowRoot!.textContent).not.toContain("filters");
});

it("reads every page shown again after a booking changed", async () => {
  const { root, request, find } = await searched([BO, SEATED]);
  const pages = () => find.mock.calls.map(([, at]) => at as number);
  find.mockImplementation(async (_text: string, at: number) =>
    found(at === 0 ? [BO, SEATED] : [TERRACE], { page: at, total: 52 }),
  );
  await type(root, "bo");
  await expect.poll(() => root.querySelector('[data-test="show-more"]')).not.toBeNull();
  root.querySelector<HTMLElement>('[data-test="show-more"]')!.click();
  await expect.poll(() => text(rows(root).at(-1)!)).toContain("Terrace 3");
  request.mockResolvedValue([]);
  menu(root, "Eva")!.querySelector<HTMLElement>("wt-button")!.click();
  await expect.poll(pages).toEqual([0, 0, 1, 0, 1]);
});

it("keeps the rows when the next page fails, and Try again asks for that page", async () => {
  const { root, find } = await searched([TERRACE]);
  find.mockResolvedValueOnce(found([TERRACE], { total: 51 }));
  await type(root, "bo");
  await expect.poll(() => root.querySelector('[data-test="show-more"]')).not.toBeNull();
  find.mockRejectedValueOnce({ code: "server.internal" });
  root.querySelector<HTMLElement>('[data-test="show-more"]')!.click();
  const again = () =>
    table(root)!.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
  await expect.poll(again).not.toBeNull();
  expect(rows(root)).toHaveLength(1);
  find.mockResolvedValueOnce(found([ONLINE], { page: 1, total: 51 }));
  again()!.click();
  await expect.poll(() => rows(root).length).toBe(2);
  expect(find.mock.lastCall).toEqual(["bo", 1]);
});

it("prints an order's receipt again from its window, and says so", async () => {
  const { root } = await searched();
  link(root, "1042").click();
  await expect.poll(() => orderWindow(root)?.open).toBe(true);
  const reprint = root.querySelector("dashboard-order-reprint-dialog")!;
  const rowOf = (invoiceType: string) => ({ ...ONLINE.order, id: "o2", invoiceType });
  for (const [invoiceType, mode] of [
    ["F1", "choose"],
    ["F2", "receipt"],
  ]) {
    root
      .querySelector("dashboard-order-detail-dialog")!
      .dispatchEvent(new CustomEvent("order-reprint", { detail: { row: rowOf(invoiceType!) } }));
    await expect.poll(() => reprint.mode).toBe(mode);
    expect(reprint.row).toMatchObject({ id: "o2" });
  }
  reprint.dispatchEvent(new CustomEvent("order-print-queued", { detail: "Sent" }));
  await expect.poll(() => root.querySelector("wt-toast")?.message).toBe("Sent");
  expect(reprint.row).toBeNull();
});

it("without Bookings, or its permission, draws no booking windows", async () => {
  history.replaceState(null, "", "/find/booking/b3");
  const { root } = await searched([TERRACE, ONLINE], { bookings: false });
  expect(root.querySelector("dashboard-booking-facts, dashboard-booking-form")).toBeNull();
  expect(location.pathname).toBe("/find");
  expect(GONE.booking).not.toBeNull();
});
