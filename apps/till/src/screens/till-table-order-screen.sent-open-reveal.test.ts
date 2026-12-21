import { afterEach, beforeEach, expect, it } from "vitest";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import { page, userEvent } from "vitest/browser";
import { DraftStore } from "../state/draft-sync.js";
import { setLocale } from "../i18n/t.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import {
  beer,
  mount,
  resized,
  scrollSettled,
  showView,
} from "./till-table-order-screen.test-helpers.js";
import { current, now, row } from "./till-table-order-screen.current-orders.test-helpers.js";
import { expandSentCourse } from "../../test/open-sent-row.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

const viewport = [innerWidth, innerHeight] as const;
beforeEach(() => setLocale("en"));
afterEach(async () => {
  cleanupWidgets();
  await page.viewport(...viewport);
});

const dishes = Array.from({ length: 16 }, (_, n) =>
  row(`l-${n}`, `Dish ${n}`, "1.000", { lineNo: n + 1 }),
);
const lowRow = dishes.length - 2;
const withGroup = (n: number) =>
  dishes.map((dish, index) => (index === n ? { ...dish, quantity: "3.000" } : dish));
const panel = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
const sentRow = (el: TillTableOrderScreen, n: number) =>
  panel(el).shadowRoot!.querySelector<HTMLElement>(`[data-sent-row="l-${n}"]`)!.closest("li")!;
const pane = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!;
/** Where what the order shows ends: side by side the order pane's bottom, narrow the bar's top. */
const barTop = (el: TillTableOrderScreen) =>
  el.wide
    ? pane(el).getBoundingClientRect().bottom
    : el.shadowRoot!.querySelector("[data-order-dock]")!.getBoundingClientRect().top;

async function onOrder(width: number, height: number, ungrouped = dishes) {
  await page.viewport(width, height);
  const draft = new DraftStore();
  draft.loadFrom("draft", [{ product: beer, quantity: "1", place: { kind: "fire" } }]);
  const { el, host } = await mount({
    currentOrders: current({ groups: [], hasGroups: false, reminder: null, ungrouped }),
    groups: [],
    now,
    draftStore: draft,
    handheld: true,
  });
  host.style.width = "100vw";
  host.style.height = "100vh";
  host.style.overflowY = "auto";
  await resized(el);
  await showView(el, "order", { ifShown: true, scripted: true });
  await resized(el);
  await panel(el).updateComplete;
  await expandSentCourse(panel(el).shadowRoot!.querySelector("wt-course-heading")!);
  // What the order scrolls in: side by side its own pane, narrow the host.
  return { el, host: el.wide ? pane(el) : host };
}

/** Scrolls the list so sent row `n` ends just above the bar, as the last one showing. */
async function lastShowing(el: TillTableOrderScreen, host: HTMLElement, n: number) {
  // The bar's top moved after a first scroll here, so a second pass measures it again.
  for (let pass = 0; pass < 2; pass++) {
    host.scrollTop += sentRow(el, n).getBoundingClientRect().bottom - barTop(el) + 1;
    await scrollSettled(host);
  }
  expect(sentRow(el, n).getBoundingClientRect().bottom).toBeLessThanOrEqual(barTop(el));
  expect(sentRow(el, n + 1).getBoundingClientRect().top).toBeGreaterThan(barTop(el) - 2);
}

async function open(el: TillTableOrderScreen, host: HTMLElement, n: number) {
  await userEvent.click(
    panel(el).shadowRoot!.querySelector<HTMLElement>(`[data-sent-row="l-${n}"]`)!,
  );
  await panel(el).updateComplete;
  await scrollSettled(host);
}

function drawnSheet(el: TillTableOrderScreen, index: number) {
  const menu = sentRow(el, index).querySelector("wt-row-actions")!;
  expect(menu.hasAttribute("data-open")).toBe(true);
  return actionSheetPart(menu.renderRoot);
}

async function expectInOrder(el: TillTableOrderScreen, index: number) {
  const sheet = drawnSheet(el, index);
  await slidIn(sheet);
  const bounds = sheet.getBoundingClientRect();
  const column = pane(el).getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual((el.wide ? column.left : 0) - 0.5);
  expect(bounds.right).toBeLessThanOrEqual((el.wide ? column.right : innerWidth) + 0.5);
  expect(bounds.bottom).toBeLessThanOrEqual(innerHeight + 0.5);
}

it.each([
  [390, 844],
  [844, 390],
  [844, 209],
])("keeps a sent sheet opened low in the list inside Order at %i × %i", async (width, height) => {
  const { el, host } = await onOrder(width, height);
  await lastShowing(el, host, lowRow);
  const scroll = host.scrollTop;
  await open(el, host, lowRow);
  await expectInOrder(el, lowRow);
  expect(host.scrollTop).toBe(scroll);
  expect(sentRow(el, lowRow).querySelector("[data-sent-serve]")).toBeVisible();
});

it("keeps the open sent sheet in the order column when the handheld turns sideways", async () => {
  const { el, host } = await onOrder(390, 844);
  await lastShowing(el, host, lowRow);
  await open(el, host, lowRow);
  await expectInOrder(el, lowRow);
  await page.viewport(844, 390);
  await resized(el);
  await panel(el).updateComplete;
  expect(el.wide).toBe(true);
  await expectInOrder(el, lowRow);
});

it("opens a low grouped dish without expanding the portions in the order", async () => {
  const { el, host } = await onOrder(390, 844, withGroup(lowRow));
  await lastShowing(el, host, lowRow);
  await open(el, host, lowRow);
  await expectInOrder(el, lowRow);
  expect(panel(el).renderRoot.querySelector("[data-sent-portion]")).toBeNull();
  expect(sentRow(el, lowRow).querySelector("[data-sent-serve=rest]")?.textContent?.trim()).toBe(
    "Serve 3",
  );
});
