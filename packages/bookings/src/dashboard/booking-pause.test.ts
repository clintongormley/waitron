import { page, userEvent } from "vitest/browser";
import { LiveData, codeMessage, setLocale } from "@waitron/dashboard-kit";
import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import type { WtBanner } from "@waitron/ui/src/components/wt-banner.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BookingApi, OnlineBookingPause } from "./client.js";
import type { BookingsScreen } from "./bookings-screen.js";
import "./bookings-screen.js";
import { bookingRows, cleanupWidgets, mountWidget } from "./test-helpers.js";

const PAUSE = "Pause online bookings for today";
const RESUME = "Resume online bookings";
const PAUSED = "Online bookings are paused for today. Other dates stay open.";

const restaurant = (paused = false): OnlineBookingPause => ({
  departmentId: "d-1",
  department: "Restaurant",
  paused,
});
const terrace = (paused = false): OnlineBookingPause => ({
  departmentId: "d-2",
  department: "Terrace",
  paused,
});

beforeEach(() => setLocale("en-GB"));
afterEach(cleanupWidgets);

async function open(answer: OnlineBookingPause[], over: Partial<BookingApi> = {}) {
  let held = answer;
  const liveData = new LiveData();
  const listPauses = vi.fn(async () => held);
  const setPause = vi.fn(async (id: string, paused: boolean) => {
    held = held.map((d) => (d.departmentId === id ? { ...d, paused } : d));
    return { enabled: true, paused };
  });
  const api = {
    liveData,
    listTables: async () => [],
    listBookings: async () => [
      {
        id: "bk-1",
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 4,
        contactName: "Morgan",
        contactPhone: null,
        notes: null,
        tables: [],
        tabId: null,
        status: "booked",
        payments: [],
      },
    ],
    listRequests: async () => [],
    listPauses,
    setPause,
    ...over,
  } as unknown as BookingApi;
  const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
  await vi.waitFor(() => expect(bookingRows(el).textContent).toContain("Morgan"));
  return {
    el,
    listPauses,
    setPause,
    answer(next: OnlineBookingPause[], type = "settings.online_booking_pause") {
      held = next;
      liveData.invalidate([{ type }]);
    },
  };
}

const menu = (el: BookingsScreen) => el.shadowRoot!.querySelector(".header wt-row-actions");
const lines = (el: BookingsScreen) =>
  [...(menu(el)?.querySelectorAll("wt-button") ?? [])].map((b) => b.textContent!.trim());
const strips = (el: BookingsScreen) =>
  [...el.shadowRoot!.querySelectorAll('wt-banner[tone="warning"]')].map(
    (b) => (b as HTMLElement).innerText || b.textContent!.trim(),
  );
const openMenu = () => page.getByRole("button", { name: "Online bookings", exact: true }).click();
const press = (name: string) => page.getByRole("button", { name, exact: true }).click();
const onHeading = (el: BookingsScreen) =>
  expect.poll(() => deepActiveElement() === el.shadowRoot!.querySelector("h1")).toBe(true);

it("shows no menu and no strip while no department takes online bookings", async () => {
  const { el, listPauses } = await open([]);
  expect(listPauses).toHaveBeenCalledOnce();
  expect(menu(el)).toBeNull();
  expect(strips(el)).toEqual([]);
});

it("pauses from the menu after the title, then offers only Resume", async () => {
  const { el, setPause } = await open([restaurant()]);
  await openMenu();
  expect(menu(el)!.previousElementSibling!.tagName).toBe("H1");
  expect(lines(el)).toEqual([PAUSE]);
  expect(menu(el)!.querySelector("wt-button")!.getAttribute("icon")).toBe("menu-start-break");
  expect(strips(el)).toEqual([]);
  await press(PAUSE);
  await expect.poll(() => strips(el)).toEqual([PAUSED]);
  expect(setPause.mock.calls).toEqual([["d-1", true]]);
  expect(lines(el)).toEqual([RESUME]);
  expect(menu(el)!.querySelector("wt-button")!.getAttribute("icon")).toBe("menu-end-break");
  expect(deepActiveElement()).not.toBe(document.body);
});

it("resumes from the strip and moves the keyboard to the title once its button is gone", async () => {
  const { el, setPause } = await open([restaurant(true)]);
  await expect.poll(() => strips(el)).toEqual([PAUSED]);
  await press(RESUME);
  await expect.poll(() => strips(el)).toEqual([]);
  expect(setPause.mock.calls).toEqual([["d-1", false]]);
  await onHeading(el);
  expect(lines(el)).toEqual([PAUSE]);
});

it("keeps the strip on another date", async () => {
  const { el } = await open([restaurant(true)]);
  await expect.poll(() => strips(el)).toEqual([PAUSED]);
  el.shadowRoot!.querySelector("[data-test=booking-date-picker]")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "2027-01-12" } }),
  );
  await el.updateComplete;
  expect(strips(el)).toEqual([PAUSED]);
});

it("names each department once several take online bookings", async () => {
  const { el, setPause } = await open([restaurant(true), terrace()]);
  await expect.poll(() => strips(el)).toEqual([`Restaurant · ${PAUSED}`]);
  expect(lines(el)).toEqual([`Restaurant · ${RESUME}`, `Terrace · ${PAUSE}`]);
  await openMenu();
  await press(`Terrace · ${PAUSE}`);
  await expect.poll(() => strips(el)).toEqual([`Restaurant · ${PAUSED}`, `Terrace · ${PAUSED}`]);
  expect(setPause.mock.calls).toEqual([["d-2", true]]);
});

it("follows a pause ended on another screen, and online booking turned off, without losing the keyboard", async () => {
  const { el, answer } = await open([restaurant(true)]);
  const resume = page.getByRole("button", { name: RESUME, exact: true });
  await expect.element(resume).toBeVisible();
  (resume.element() as HTMLElement).focus();
  answer([restaurant()]);
  await expect.poll(() => strips(el)).toEqual([]);
  await onHeading(el);
  (menu(el) as HTMLElement).focus();
  answer([], "settings.online_booking");
  await expect.poll(() => menu(el)).toBeNull();
  await onHeading(el);
});

it.each(["strip", "menu"])(
  "never hands one department's Resume in the %s, or the keyboard on it, to the next",
  async (place) => {
    const { el, answer, setPause } = await open([restaurant(true), terrace(true)]);
    await expect.poll(() => strips(el)).toHaveLength(2);
    if (place === "menu") await openMenu();
    const name = place === "menu" ? `Restaurant · ${RESUME}` : RESUME;
    const resume = page.getByRole("button", { name, exact: true }).first();
    (resume.element() as HTMLElement).focus();
    answer([terrace(true)], "settings.online_booking");
    await expect.poll(() => strips(el)).toEqual([PAUSED]);
    await userEvent.keyboard("{Enter}");
    expect(setPause).not.toHaveBeenCalled();
    await onHeading(el);
  },
);

it("leaves the keyboard where it is when a strip it is not on goes", async () => {
  const { el, answer } = await open([restaurant(true)]);
  await expect.poll(() => strips(el)).toEqual([PAUSED]);
  const add = el.shadowRoot!.querySelector<HTMLElement>("[data-test=add-booking]")!;
  add.focus();
  answer([restaurant()]);
  await expect.poll(() => strips(el)).toEqual([]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(el.shadowRoot!.activeElement).toBe(add);
});

it("sends one request for a double press", async () => {
  let finish!: (value: { enabled: boolean; paused: boolean }) => void;
  const setPause = vi.fn(
    () => new Promise<{ enabled: boolean; paused: boolean }>((resolve) => (finish = resolve)),
  );
  await open([restaurant(true)], { setPause });
  await expect.element(page.getByRole("button", { name: RESUME, exact: true })).toBeVisible();
  await userEvent.dblClick(page.getByRole("button", { name: RESUME, exact: true }));
  expect(setPause).toHaveBeenCalledOnce();
  finish({ enabled: true, paused: false });
});

/** The press waits until the test answers it. */
function held() {
  const answers: {
    resolve: (v: { enabled: boolean; paused: boolean }) => void;
    reject: (e: unknown) => void;
  }[] = [];
  const setPause = vi.fn(
    () =>
      new Promise<{ enabled: boolean; paused: boolean }>((resolve, reject) =>
        answers.push({ resolve, reject }),
      ),
  );
  return { setPause, answers };
}
const sending = (el: BookingsScreen) => ({
  menu: !!menu(el)!.querySelector('wt-spinner[slot="trigger"]'),
  lines: [...menu(el)!.querySelectorAll("wt-button")].map((b) => b.loading),
  strips: [...el.shadowRoot!.querySelectorAll<WtBanner>('wt-banner[tone="warning"]')].map(
    (b) => b.actionLoading,
  ),
});

it("shows a spinner on the pressed strip alone until the box answers", async () => {
  const { setPause, answers } = held();
  const { el } = await open([restaurant(true), terrace(true)], { setPause });
  await expect.poll(() => strips(el)).toHaveLength(2);
  await page.getByRole("button", { name: RESUME, exact: true }).nth(1).click();
  const quiet = { menu: false, lines: [false, false], strips: [false, false] };
  await expect.poll(() => sending(el)).toEqual({ ...quiet, strips: [false, true] });
  answers[0]!.reject({ code: "booking.not_found" });
  await expect.poll(() => sending(el)).toEqual(quiet);
});

it("shows a spinner in place of the dots, and beside the pressed choice, until the box answers", async () => {
  const { setPause, answers } = held();
  const { el } = await open([restaurant(), terrace()], { setPause });
  await openMenu();
  await press(`Terrace · ${PAUSE}`);
  await expect.poll(() => sending(el)).toEqual({ menu: true, lines: [false, true], strips: [] });
  expect(lines(el)).toEqual([`Restaurant · ${PAUSE}`, `Terrace · ${PAUSE}`]);
  answers[0]!.resolve({ enabled: true, paused: true });
  await expect
    .poll(() => sending(el))
    .toEqual({ menu: false, lines: [false, false], strips: [false] });
});

it("reads the pauses again at once when the answer to a press is lost", async () => {
  const { setPause, answers } = held();
  const listPauses = vi
    .fn()
    .mockResolvedValueOnce([restaurant(true)])
    .mockResolvedValue([restaurant()]);
  const { el } = await open([], { setPause, listPauses });
  await press(RESUME);
  await expect.poll(() => answers.length).toBe(1);
  answers[0]!.reject(new TypeError("Failed to fetch"));
  await expect.poll(() => strips(el)).toEqual([]);
  expect(listPauses).toHaveBeenCalledTimes(2);
  expect(page.getByRole("alert").elements()).toHaveLength(1);
});

it("keeps what a newer read showed when a press is answered late", async () => {
  const { setPause, answers } = held();
  const listPauses = vi.fn(async () => [restaurant()]);
  const { el, answer } = await open([], { setPause, listPauses });
  await openMenu();
  await press(PAUSE);
  await expect.poll(() => answers.length).toBe(1);
  answer([]);
  await expect.poll(() => listPauses.mock.results.length).toBe(2);
  await listPauses.mock.results[1]!.value;
  listPauses.mockRejectedValue({ code: "internal" });
  answers[0]!.resolve({ enabled: true, paused: true });
  await expect.poll(() => listPauses.mock.results.length).toBe(3);
  await expect.poll(() => sending(el).menu).toBe(false);
  expect(strips(el)).toEqual([]);
});

it("says why a press was refused, over the list, until the next press", async () => {
  const setPause = vi
    .fn()
    .mockRejectedValueOnce({ code: "booking.not_found" })
    .mockResolvedValue({ enabled: true, paused: false });
  const { el } = await open([restaurant(true)], { setPause });
  await press(RESUME);
  const alert = page.getByRole("alert");
  await expect
    .poll(() => (alert.elements()[0] as WtBanner | undefined)?.message)
    .toBe(codeMessage("booking.not_found"));
  expect(strips(el)).toEqual([PAUSED]);
  await press(RESUME);
  await expect.poll(() => alert.elements()).toEqual([]);
  expect(setPause).toHaveBeenCalledTimes(2);
});

it("keeps the diary when the pauses cannot be read, and reads them again", async () => {
  const listPauses = vi
    .fn()
    .mockRejectedValueOnce({ code: "internal" })
    .mockResolvedValue([restaurant(true)]);
  const { el } = await open([], { listPauses });
  await expect
    .poll(() => el.shadowRoot!.querySelector("[data-first-read-failed]")?.textContent)
    .toContain("The pause on online bookings could not be loaded.");
  expect(bookingRows(el).textContent).toContain("Morgan");
  await press("Try again");
  await expect.poll(() => strips(el)).toEqual([PAUSED]);
  expect(el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull();
});
