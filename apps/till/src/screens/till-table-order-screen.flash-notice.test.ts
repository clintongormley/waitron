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
  expect(
    el.shadowRoot!.querySelector("till-table-status[open], [data-order-dock] wt-toast[open]"),
  ).toBeNull();
  const serves: CustomEvent[] = [];
  el.addEventListener("serve-lines", (event) => serves.push(event as CustomEvent));
  return { el, panel, serves };
}
it.each([
  [390, 844],
  [1180, 820],
  [844, 390],
])("at %i × %i a bill request leaves Fire visible above the buttons", async (width, height) => {
  await page.viewport(width, height);
  const { el, panel } = await phoneWithBillRequest(true);
  await document.fonts.ready;
  const fire = panel.shadowRoot!.querySelector<HTMLElement>("[data-group-fire]")!;
  const foot = el.shadowRoot!.querySelector("[data-order-foot-bar]")!;
  const pane = el.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!;
  await scrollSettled(pane);
  const box = foot.getBoundingClientRect();
  if (el.wide) {
    const below = [...panel.shadowRoot!.querySelectorAll("li")].filter(
      (row) => row.getBoundingClientRect().bottom > box.top + 0.5,
    );
    expect(below.length).toBeLessThanOrEqual(1);
    const rowColour = getComputedStyle(panel).backgroundColor;
    expect(getComputedStyle(pane).backgroundColor).toBe(rowColour);
    expect(getComputedStyle(foot.closest("[data-order-dock]")!).backgroundColor).toBe(rowColour);
  }
  const top = fire.getBoundingClientRect().top;
  expect(top).toBeGreaterThanOrEqual(pane.getBoundingClientRect().top);
  expect(fire.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.top);
  pane.scrollTop = 0;
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await userEvent.click(fire);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-fire-dialog]")!.hasAttribute("open")).toBe(true);
});

it("on a scrolled phone, Serve all works directly after a bill request", async () => {
  const { el, panel, serves } = await phoneWithBillRequest();
  const scroller = document.scrollingElement!;
  scroller.scrollTop = scroller.scrollHeight;
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(scroller.scrollTop).toBeGreaterThan(0);
  expect(
    panel.shadowRoot!.querySelector("[data-serve-all]")!.getBoundingClientRect().bottom,
  ).toBeLessThanOrEqual(innerHeight);
  scroller.scrollTop = 0;
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await userEvent.click(panel.shadowRoot!.querySelector<HTMLElement>("[data-serve-all]")!);
  await el.updateComplete;
  expect(serves).toHaveLength(1);
});
