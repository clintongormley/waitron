import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { seated } from "../../test/party-app-fixture.js";
import {
  inWideShell,
  mount,
  resized,
  scrollSettled,
  showView,
} from "./till-table-order-screen.test-helpers.js";
import { current, groups, now } from "./till-table-order-screen.current-orders.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { CLOSED_NOTICE_GUARD_MS } from "../widgets/table-status.js";

const before = [innerWidth, innerHeight] as const;
beforeEach(async () => {
  setLocale("en");
  await page.viewport(390, 844);
});
afterEach(async () => {
  vi.useRealTimers();
  cleanupWidgets();
  await page.viewport(...before);
});

const billRequested = { kind: "bill_requested" as const, requestedAt: "2026-10-10T11:00:00Z" };

async function phoneWithBillRequest(held = false) {
  const table = seated({ signals: [billRequested] });
  const options = {
    currentOrders: held
      ? current({ reminder: null, groups: current().groups.slice(2), ungrouped: [] })
      : current(),
    groups,
    now,
    tables: [table],
    party: table.party,
  };
  const { el } = held
    ? await inWideShell(innerWidth, innerHeight, { ...options, handheld: innerWidth < 600 })
    : await mount(options);
  await resized(el);
  await showView(el, "order", { scripted: true, ifShown: true });
  const panel = el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
  await panel.updateComplete;
  const notice = el
    .shadowRoot!.querySelector("till-table-status")!
    .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>("wt-toast")!;
  await notice.updateComplete;
  expect(notice.open).toBe(true);
  const close = notice.shadowRoot!.querySelector<HTMLButtonElement>("button.close")!;
  const serves: CustomEvent[] = [];
  el.addEventListener("serve-lines", (event) => serves.push(event as CustomEvent));
  return { el, notice, close, panel, serves };
}

/** A real pointer press at the page point `x`, `y`. */
async function tapAt(el: TillTableOrderScreen, x: number, y: number) {
  const box = el.getBoundingClientRect();
  await userEvent.click(el, { position: { x: x - box.left, y: y - box.top } });
}

function middle(element: Element) {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

it.each([
  [390, 844],
  [1180, 820],
  [844, 390],
])(
  "at %i × %i Bill requested sits between Fire and the buttons without moving Fire",
  async (width, height) => {
    await page.viewport(width, height);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { el, notice, panel, close } = await phoneWithBillRequest(true);
    await document.fonts.ready;
    const fire = panel.shadowRoot!.querySelector<HTMLElement>("[data-group-fire]")!;
    const foot = el.shadowRoot!.querySelector("[data-order-foot-bar]")!;
    const pane = el.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!;
    await scrollSettled(pane);
    const box = notice.getBoundingClientRect();
    if (el.wide) {
      const below = [...panel.shadowRoot!.querySelectorAll("li")].filter(
        (row) => row.getBoundingClientRect().bottom > box.top + 0.5,
      );
      expect(below.length).toBeLessThanOrEqual(1);
      const rowColour = getComputedStyle(panel).backgroundColor;
      expect(getComputedStyle(pane).backgroundColor).toBe(rowColour);
      expect(getComputedStyle(foot.closest("[data-order-dock]")!).backgroundColor).toBe(rowColour);
    }
    const padding = getComputedStyle(pane).paddingBottom;
    const top = fire.getBoundingClientRect().top;
    expect(top).toBeGreaterThanOrEqual(pane.getBoundingClientRect().top);
    expect(box.height).toBeGreaterThan(0);
    expect(box.top).toBeGreaterThanOrEqual(fire.getBoundingClientRect().bottom);
    expect(box.bottom).toBeLessThanOrEqual(foot.getBoundingClientRect().top);
    expect(box.bottom).toBeLessThanOrEqual(innerHeight);
    const spot = middle(close);
    vi.advanceTimersByTime(300);
    expect(fire.getBoundingClientRect().top).toBeCloseTo(top, 0);
    vi.advanceTimersByTime(3700);
    await notice.updateComplete;
    await tapAt(el, spot.x, spot.y);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-fire-dialog]")!.hasAttribute("open")).toBe(false);
    expect(fire.getBoundingClientRect().top).toBeCloseTo(top, 0);
    vi.advanceTimersByTime(CLOSED_NOTICE_GUARD_MS);
    await notice.updateComplete;
    expect(notice.open).toBe(false);
    expect(fire.getBoundingClientRect().top).toBeCloseTo(top, 0);
    pane.scrollTop = 0;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(getComputedStyle(pane).paddingBottom).toBe(padding);
    await userEvent.click(fire);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-fire-dialog]")!.hasAttribute("open")).toBe(true);
  },
);

it("on a scrolled phone, the closed notice catches a late tap and Fire stays put", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { el, notice, close, panel, serves } = await phoneWithBillRequest();
  const scroller = document.scrollingElement!;
  scroller.scrollTop = scroller.scrollHeight;
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(scroller.scrollTop).toBeGreaterThan(0);
  const spot = middle(close);
  const serve = panel.shadowRoot!.querySelector("[data-serve-all]")!;
  const fire = [...panel.shadowRoot!.querySelectorAll("[data-group-fire]")].at(-1)!;
  const top = fire.getBoundingClientRect().top;
  expect(top).toBeGreaterThan(0);
  expect(fire.getBoundingClientRect().bottom).toBeLessThan(spot.y);
  expect(spot.y).toBeGreaterThan(serve.getBoundingClientRect().bottom);
  vi.advanceTimersByTime(4000);
  await notice.updateComplete;
  expect(notice.open).toBe(false);
  const root = notice.getRootNode() as ShadowRoot;
  expect(root.elementFromPoint(spot.x, spot.y)).toBe(notice);
  await tapAt(el, spot.x, spot.y);
  await el.updateComplete;
  expect(serves).toEqual([]);

  vi.advanceTimersByTime(CLOSED_NOTICE_GUARD_MS);
  expect(root.elementFromPoint(spot.x, spot.y)).not.toBe(notice);
  expect(fire.getBoundingClientRect().top).toBeCloseTo(top, 0);
  scroller.scrollTop = 0;
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(
    el
      .shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!
      .style.getPropertyValue("--order-scroll-room"),
  ).toBe("");
  await userEvent.click(panel.shadowRoot!.querySelector<HTMLElement>("[data-serve-all]")!);
  await el.updateComplete;
  expect(serves).toHaveLength(1);
});

it("releases the previous order's scroll room on a new party and on leaving", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { el, notice } = await phoneWithBillRequest();
  const pane = el.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!;
  const room = () => pane.style.getPropertyValue("--order-scroll-room");
  const expire = async () => {
    const scroller = document.scrollingElement!;
    scroller.scrollTop = scroller.scrollHeight;
    vi.advanceTimersByTime(4000);
    await notice.updateComplete;
    expect(room()).not.toBe("");
  };
  await expire();
  const next = seated({ signals: [billRequested] }, { id: "another" });
  el.party = next.party;
  el.tables = [next];
  await el.updateComplete;
  await notice.updateComplete;
  expect(room()).toBe("");
  await expire();
  el.remove();
  expect(room()).toBe("");
});

it("on a phone, a tap at the notice's close just after a new reading of the tables clears it serves nothing", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { el, notice, close, panel, serves } = await phoneWithBillRequest();
  const spot = middle(close);

  el.tables = [seated({ timingBand: "fresh" })];
  await el.updateComplete;
  await notice.updateComplete;
  expect(notice.open).toBe(false);
  const statusRoot = notice.getRootNode() as ShadowRoot;
  expect(
    statusRoot.elementFromPoint(spot.x, spot.y) === notice,
    "the old close spot is guarded",
  ).toBe(true);
  await tapAt(el, spot.x, spot.y);
  await el.updateComplete;
  expect(serves).toEqual([]);

  vi.advanceTimersByTime(CLOSED_NOTICE_GUARD_MS);
  expect(statusRoot.elementFromPoint(spot.x, spot.y) === notice).toBe(false);
  await userEvent.click(panel.shadowRoot!.querySelector<HTMLElement>("[data-serve-all]")!);
  await el.updateComplete;
  expect(serves, "Serve all works at its new position once the guard ends").toHaveLength(1);
});

it("on a phone, the notice's close still closes it, and Serve all tapped directly serves", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { el, notice, close, panel, serves } = await phoneWithBillRequest();
  await userEvent.click(close);
  await notice.updateComplete;
  expect(notice.open).toBe(false);
  expect(serves).toEqual([]);

  vi.advanceTimersByTime(CLOSED_NOTICE_GUARD_MS);

  await userEvent.click(panel.shadowRoot!.querySelector<HTMLElement>("[data-serve-all]")!);
  await el.updateComplete;
  expect(serves).toHaveLength(1);
});
