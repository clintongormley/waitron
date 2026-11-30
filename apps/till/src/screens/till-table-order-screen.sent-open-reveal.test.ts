import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { DraftStore } from "../state/draft-sync.js";
import { setLocale } from "../i18n/t.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { cleanupWidgets, loadPhoneFont, PHONE_FONT } from "../widgets/test-helpers.js";
import {
  beer,
  mount,
  resized,
  scrollSettled,
  showView,
} from "./till-table-order-screen.test-helpers.js";
import { current, now, row } from "./till-table-order-screen.current-orders.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

const viewport = [innerWidth, innerHeight] as const;
beforeEach(() => setLocale("en"));
afterEach(async () => {
  cleanupWidgets();
  await page.viewport(...viewport);
});

// Each a dish of one: a row of several opens unfolded, its rows of one revealed with it.
const dishes = Array.from({ length: 16 }, (_, n) =>
  row(`l-${n}`, `Dish ${n}`, "1.000", { lineNo: n + 1 }),
);
const withGroup = (n: number) =>
  dishes.map((dish, index) => (index === n ? { ...dish, quantity: "3.000" } : dish));
const portionsOf = (el: TillTableOrderScreen) => [
  ...panel(el).shadowRoot!.querySelectorAll<HTMLElement>("li[data-sent-portion]"),
];
const panel = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<TillSentOrders>("till-sent-orders")!;
const sentRow = (el: TillTableOrderScreen, n: number) =>
  panel(el).shadowRoot!.querySelector<HTMLElement>(`[data-sent-row="l-${n}"]`)!.closest("li")!;
const barTop = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector(".draft-bar")!.getBoundingClientRect().top;

/** A handheld at `width` × `height` on Order, its scroll area the window below `head` pixels, where
 * the app draws its top bar, its text in `font` when one is named. */
async function onOrder(width: number, height: number, ungrouped = dishes, head = 0, font?: string) {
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
  host.style.height = `calc(100vh - ${head}px)`;
  host.style.overflowY = "auto";
  if (font) host.style.setProperty("--wt-font-family", font);
  if (head > 0) {
    host.style.position = "fixed";
    host.style.top = `${head}px`;
    host.style.left = "0";
  }
  await resized(el);
  await showView(el, "order", { ifShown: true, scripted: true });
  await resized(el);
  await panel(el).updateComplete;
  return { el, host };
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

const gapOf = (el: TillTableOrderScreen, token: "--wt-space-1" | "--wt-space-2") => {
  const gap = Number.parseFloat(getComputedStyle(el).getPropertyValue(token));
  expect(gap).toBeGreaterThan(0);
  return gap;
};

/** The whole box, which fits between the top of the scroll area and the bar, shows: its foot
 * stops --wt-space-1 above the bar's top, its top below the scroll area's top. */
function expectAboveBar(el: TillTableOrderScreen, host: HTMLElement, box: HTMLElement) {
  const top = barTop(el);
  const gap = gapOf(el, "--wt-space-1");
  expect(box.querySelectorAll("[data-sent-serve]").length).toBeGreaterThan(0);
  const { top: boxTop, bottom: foot } = box.getBoundingClientRect();
  expect(top - foot).toBeGreaterThanOrEqual(gap - 0.5);
  expect(top - foot).toBeLessThanOrEqual(gap + 1.5);
  expect(boxTop).toBeGreaterThanOrEqual(host.getBoundingClientRect().top + host.clientTop);
}

it("on a handheld turned sideways, a sent row opened low in the list brings its whole box above the bar", async () => {
  const { el, host } = await onOrder(844, 390);
  const n = 4;
  await lastShowing(el, host, n);
  const before = host.scrollTop;
  await open(el, host, n);
  expect(sentRow(el, n).hasAttribute("data-open")).toBe(true);
  expect(host.scrollTop).toBeGreaterThan(before);
  expectAboveBar(el, host, sentRow(el, n));
});

it("a sent row opened upright is brought back above the bar when the handheld turns sideways", async () => {
  const { el, host } = await onOrder(390, 844);
  const n = 8;
  await lastShowing(el, host, n);
  await open(el, host, n);
  expectAboveBar(el, host, sentRow(el, n));
  await page.viewport(844, 390);
  await resized(el);
  await resized(el);
  await scrollSettled(host);
  expect(sentRow(el, n).hasAttribute("data-open")).toBe(true);
  expectAboveBar(el, host, sentRow(el, n));
});

it("a sent row with nothing to serve, opened low, brings its box's foot above the bar", async () => {
  const { el, host } = await onOrder(
    844,
    390,
    dishes.map((dish) => ({ ...dish, released: false })),
  );
  const n = 4;
  await lastShowing(el, host, n);
  await open(el, host, n);
  const box = sentRow(el, n);
  expect(box.hasAttribute("data-open")).toBe(true);
  expect(box.querySelector("[data-sent-serve]")).toBeNull();
  const gap = (top: number) => top - box.getBoundingClientRect().bottom;
  expect(gap(barTop(el))).toBeGreaterThanOrEqual(gapOf(el, "--wt-space-2") - 0.5);
  expect(gap(barTop(el))).toBeLessThanOrEqual(gapOf(el, "--wt-space-2") + 1.5);
});

it("a sent row of several dishes, opened low, brings its box and its rows of one above the bar", async () => {
  const { el, host } = await onOrder(390, 844, withGroup(8));
  const n = 8;
  await lastShowing(el, host, n);
  await open(el, host, n);
  const box = sentRow(el, n);
  expect(box.hasAttribute("data-open")).toBe(true);
  const portions = portionsOf(el);
  expect(portions).toHaveLength(3);
  const foot = portions.at(-1)!.getBoundingClientRect().bottom;
  const gap = gapOf(el, "--wt-space-1");
  expect(barTop(el) - foot).toBeGreaterThanOrEqual(gap - 0.5);
  expect(barTop(el) - foot).toBeLessThanOrEqual(gap + 1.5);
  expect(box.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    host.getBoundingClientRect().top + host.clientTop,
  );
});

describe("on a handheld turned sideways, with the strip the app leaves above the bar", () => {
  // In the app at 844 × 390 the top bar ends 69 px down and the order shows about 175 px above
  // the dock (till-app-order-dock-messages.test.ts).
  const head = 69;
  // Whether a long line fits the strip turns on the font, so every case here measures in one.
  let face: FontFace;
  beforeEach(async () => {
    face = await loadPhoneFont();
  });
  afterEach(() => {
    document.fonts.delete(face);
  });
  const noted = dishes.map((dish, n) =>
    n === 4
      ? {
          ...dish,
          note: "no onions, sauce on the side, well done please, the chips on a separate plate, no salt on anything, a little extra lemon, and the dressing apart",
        }
      : dish,
  );
  const visibleTop = (host: HTMLElement) => host.getBoundingClientRect().top + host.clientTop;

  it("a sent dish whose line runs to several lines, opened low, keeps its line in view, its Serve buttons giving way", async () => {
    const { el, host } = await onOrder(844, 390, noted, head, PHONE_FONT);
    const n = 4;
    await lastShowing(el, host, n);
    const strip = barTop(el) - visibleTop(host);
    expect(strip).toBeGreaterThan(165);
    expect(strip).toBeLessThan(185);
    const before = host.scrollTop;
    await open(el, host, n);
    const box = sentRow(el, n);
    expect(box.hasAttribute("data-open")).toBe(true);
    const text = box.querySelector("[data-sent-row] .row-text")!;
    expect(getComputedStyle(text).fontFamily).toBe(PHONE_FONT);
    const line = text.getBoundingClientRect();
    const name = box.querySelector(".row-name")!.getBoundingClientRect();
    const more = box.querySelector(".row-more")!.getBoundingClientRect();
    expect(more.top).toBeGreaterThanOrEqual(name.bottom - 0.5);
    const serve = [...box.querySelectorAll("[data-sent-serve]")].at(-1)!.getBoundingClientRect();
    // Line and buttons cannot both show between the scroll area's top and the bar.
    expect(serve.bottom - line.top + gapOf(el, "--wt-space-1")).toBeGreaterThan(
      barTop(el) - visibleTop(host),
    );
    expect(host.scrollTop).toBeGreaterThan(before);
    expect(line.top).toBeGreaterThanOrEqual(visibleTop(host) - 0.5);
    expect(line.top).toBeLessThanOrEqual(visibleTop(host) + 1.5);
    expect(name.top).toBeGreaterThanOrEqual(visibleTop(host));
  });

  it("a sent row of several dishes, opened low, shows its rows of one as far as fit, its box's top at the area's top", async () => {
    const { el, host } = await onOrder(844, 390, withGroup(4), head, PHONE_FONT);
    const n = 4;
    await lastShowing(el, host, n);
    await open(el, host, n);
    const box = sentRow(el, n).getBoundingClientRect();
    const foot = portionsOf(el).at(-1)!.getBoundingClientRect().bottom;
    // The box and its three rows of one cannot all show between the area's top and the bar.
    expect(foot - box.top).toBeGreaterThan(barTop(el) - visibleTop(host));
    expect(box.top).toBeGreaterThanOrEqual(visibleTop(host) - 0.5);
    expect(box.top).toBeLessThanOrEqual(visibleTop(host) + 1.5);
  });

  it("a one-line sent dish, opened low, brings its whole box above the bar, its foot clear of it", async () => {
    const { el, host } = await onOrder(844, 390, dishes, head, PHONE_FONT);
    const n = 4;
    await lastShowing(el, host, n);
    const before = host.scrollTop;
    await open(el, host, n);
    expect(sentRow(el, n).hasAttribute("data-open")).toBe(true);
    expect(host.scrollTop).toBeGreaterThan(before);
    expectAboveBar(el, host, sentRow(el, n));
  });

  it("a sent dish with nothing to serve, too tall to fit when opened low, keeps its line and More in view", async () => {
    const tall = dishes.map((dish, n) => ({
      ...dish,
      released: false,
      ...(n === 4
        ? {
            note: "no onions, sauce on the side, well done please, the chips on a separate plate, no salt on anything, a little extra lemon, the dressing apart, and bring it with the second round of drinks once the table has finished its starters",
          }
        : {}),
    }));
    const { el, host } = await onOrder(844, 390, tall, head, PHONE_FONT);
    const n = 4;
    await lastShowing(el, host, n);
    await open(el, host, n);
    const box = sentRow(el, n);
    expect(box.hasAttribute("data-open")).toBe(true);
    expect(box.querySelector("[data-sent-serve]")).toBeNull();
    expect(box.getBoundingClientRect().height + gapOf(el, "--wt-space-2")).toBeGreaterThan(
      barTop(el) - visibleTop(host),
    );
    // More stands taller than the name's first line, so its top is the dish line's top.
    const more = box.querySelector("[data-sent-more]")!.getBoundingClientRect();
    const name = box.querySelector(".row-name")!.getBoundingClientRect();
    expect(more.top).toBeLessThanOrEqual(name.top);
    expect(more.top).toBeGreaterThanOrEqual(visibleTop(host) - 0.5);
    expect(more.top).toBeLessThanOrEqual(visibleTop(host) + 1.5);
    expect(more.bottom).toBeLessThanOrEqual(barTop(el) - gapOf(el, "--wt-space-2") + 0.5);
  });
});
