import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { WtCourseHeading } from "@waitron/ui";
import { DraftStore } from "../state/draft-sync.js";
import type { TillBasket } from "../widgets/basket.js";
import { scrollAreaOf } from "../widgets/row-text.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { current, groups, now } from "./till-table-order-screen.current-orders.test-helpers.js";
import { beer, flan, mount, resized, showView } from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

beforeEach(async () => {
  setLocale("en");
  await page.viewport(1280, 1800);
});
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
  setLocale("en");
});

async function open(width = "1280px") {
  const draft = new DraftStore();
  draft.loadFrom("draft", [
    { product: beer, quantity: "2", place: { kind: "fire" } },
    { product: flan, quantity: "1", place: { kind: "new", slot: 1 } },
    {
      product: { ...flan, id: "pie", name: "Pie" },
      quantity: "1",
      place: { kind: "new", slot: 2 },
    },
    {
      product: { ...flan, id: "cake", name: "Cake" },
      quantity: "1",
      place: { kind: "join", groupId: "g3" },
    },
  ]);
  const { el } = await mount({ draftStore: draft, currentOrders: current(), groups, now });
  el.style.width = width;
  await resized(el);
  await baskets(el);
  return { el, draft };
}
async function baskets(el: TillTableOrderScreen) {
  for (const basket of el.shadowRoot!.querySelectorAll<TillBasket>("till-basket"))
    await basket.updateComplete;
}
const q = (el: TillTableOrderScreen, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector)!;
const grip = (el: TillTableOrderScreen, index: number) => q(el, `[data-draft-grip="${index}"]`);
const heading = (el: TillTableOrderScreen, key: string) =>
  q(el, `[data-draft-group="${key}"] wt-course-heading`) as WtCourseHeading;
function row(el: TillTableOrderScreen, index: number): HTMLElement {
  const basket = [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")].find((basket) =>
    basket.lineIndexes?.includes(index),
  )!;
  return basket
    .shadowRoot!.querySelector<HTMLElement>(`[data-draft-row="${index}"]`)!
    .closest(".entry")!;
}
function point(target: Element) {
  const box = target.getBoundingClientRect();
  expect(box.width).toBeGreaterThan(0);
  expect(box.height).toBeGreaterThan(0);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
function pointer(target: EventTarget, type: string, at: { x: number; y: number }) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      cancelable: true,
      pointerId: 81,
      pointerType: "touch",
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
      clientX: at.x,
      clientY: at.y,
    }),
  );
}
/** Presses a row's grip and moves the finger to `at`, as far as the screen's next render. */
async function take(el: TillTableOrderScreen, index: number, at: { x: number; y: number }) {
  const start = point(grip(el, index));
  pointer(grip(el, index), "pointerdown", start);
  pointer(window, "pointermove", at);
  await el.updateComplete;
  await baskets(el);
}
async function release(el: TillTableOrderScreen, at: { x: number; y: number }) {
  pointer(window, "pointerup", at);
  await el.updateComplete;
}
const places = (draft: DraftStore) => draft.lines.map((line) => line.place);

it("a grip carries its row over another course, lighting that heading, and drops it there", async () => {
  const { el, draft } = await open();
  const at = point(q(el, '[data-draft-select="2"]'));
  await take(el, 0, at);
  expect(heading(el, "new:2").dropping).toBe(true);
  expect(heading(el, "new:1").dropping).toBe(false);
  const slot = row(el, 0);
  expect(slot.hasAttribute("data-draft-dragging")).toBe(true);
  expect(getComputedStyle(slot).borderTopStyle).toBe("dashed");
  const lift = q(el, "[data-draft-lift]");
  expect(lift.getAttribute("aria-hidden")).toBe("true");
  expect(lift.shadowRoot!.querySelector('wt-icon[name="column-grip"]')?.checkVisibility()).toBe(
    true,
  );
  const centre = point(lift);
  expect(centre.x).toBeCloseTo(at.x, 0);
  expect(centre.y).toBeCloseTo(at.y, 0);
  await release(el, at);
  expect(places(draft)).toEqual([
    { kind: "new", slot: 2 },
    { kind: "new", slot: 1 },
    { kind: "new", slot: 2 },
    { kind: "join", groupId: "g3" },
  ]);
  expect(heading(el, "new:2").dropping).toBe(false);
  expect(el.shadowRoot!.querySelector("[data-draft-lift]")).toBeNull();
});

it("a grip tap, and a grip swipe that ends on its own course, change nothing", async () => {
  const { el, draft } = await open();
  const before = places(draft);
  const start = point(grip(el, 1));
  pointer(grip(el, 1), "pointerdown", start);
  await release(el, start);
  await take(el, 1, point(q(el, '[data-draft-select="1"]')));
  await release(el, point(q(el, '[data-draft-select="1"]')));
  expect(places(draft)).toEqual(before);
  expect(q(el, '[data-draft-select="1"]').getAttribute("aria-checked")).toBe("false");
});

it("a grip drop on a sent held course lights its heading and joins it without sending", async () => {
  const { el, draft } = await open();
  const sends = vi.fn();
  el.addEventListener("submit-draft", sends);
  const panel = q(el, "till-sent-orders") as TillSentOrders;
  await panel.updateComplete;
  const held = panel.shadowRoot!.querySelector<WtCourseHeading>(
    '[data-held-group="g4"] wt-course-heading',
  )!;
  const at = point(held);
  await take(el, 0, at);
  expect(held.dropping).toBe(true);
  await release(el, at);
  expect(held.dropping).toBe(false);
  expect(draft.lines[0]!.place).toEqual({ kind: "join", groupId: "g4" });
  expect(sends).not.toHaveBeenCalled();
});

it("an unfolded dish's portion has its own grip, its fold header none, and moves alone", async () => {
  const { el } = await mount();
  const draft = el.draftStore!;
  draft.addProduct(beer, "3");
  await el.updateComplete;
  await showView(el, "order", { ifShown: true });
  q(el, '[data-split-draft-line="0"]').click();
  await el.updateComplete;
  await baskets(el);
  expect(el.shadowRoot!.querySelectorAll("[data-draft-grip]")).toHaveLength(3);
  expect(q(el, "[data-fold-draft-family]").querySelector("[data-draft-grip]")).toBeNull();
  const place = draft.lines[0]!.place;
  const end = q(el, "[data-draft-new-course]");
  end.scrollIntoView({ block: "center" });
  const at = point(end);
  await take(el, 1, at);
  await release(el, at);
  expect(draft.lines.map((line) => [line.quantity, line.place])).toEqual([
    ["1", place],
    ["1", { kind: "new", slot: 1 }],
    ["1", place],
  ]);
  expect(q(el, "[data-fold-draft-family]").textContent!.replace(/\s+/g, " ").trim()).toBe(
    "Beer ×2 ⌃",
  );
});

// The still-current check itself is tested once, by the held drag's matrix in the drag tests.
it("a grip drag moves nothing when the screen turns busy before the drop", async () => {
  const { el, draft } = await open();
  const at = point(q(el, '[data-draft-select="2"]'));
  await take(el, 0, at);
  el.busy = true;
  pointer(window, "pointerup", at);
  expect(draft.lines[0]!.place).toEqual({ kind: "fire" });
});

it("at phone size, a row held near the foot scrolls the list", async () => {
  await page.viewport(390, 844);
  const draft = new DraftStore();
  draft.loadFrom(
    "draft",
    Array.from({ length: 16 }, (_, index) => ({
      product: { ...flan, id: `dish-${index}`, name: `Dish ${index}` },
      quantity: "1",
      place: { kind: "fire" as const },
    })),
  );
  const { el } = await mount({ draftStore: draft });
  await resized(el);
  await showView(el, "order", { ifShown: true });
  await baskets(el);
  const scroller = scrollAreaOf(grip(el, 0));
  scroller.scrollTop = 0;
  const top = scroller.scrollTop;
  const bottom = Math.min(
    window.innerHeight,
    scroller === document.scrollingElement ? Infinity : scroller.getBoundingClientRect().bottom,
  );
  const at = { x: point(grip(el, 0)).x, y: bottom - 4 };
  await take(el, 0, at);
  await vi.waitFor(() => expect(scroller.scrollTop).toBeGreaterThan(top));
  pointer(window, "pointercancel", at);
});

it("in the narrow order panel beside the menu, no grip is drawn and a held row still drags", async () => {
  await page.viewport(800, 1280);
  const { el, draft } = await open("");
  await showView(el, "order", { ifShown: true });
  const basket = el.shadowRoot!.querySelector<TillBasket>("till-basket")!;
  expect(basket.getBoundingClientRect().width).toBeLessThan(360);
  expect(grip(el, 0).checkVisibility()).toBe(false);
  q(el, '[data-draft-select="0"]').scrollIntoView({ block: "center" });
  const start = point(q(el, '[data-draft-select="0"]'));
  const at = point(heading(el, "new:1"));
  expect(at.y).toBeLessThan(innerHeight);
  vi.useFakeTimers();
  pointer(q(el, '[data-draft-select="0"]'), "pointerdown", start);
  await vi.advanceTimersByTimeAsync(500);
  pointer(window, "pointermove", at);
  pointer(window, "pointerup", at);
  vi.useRealTimers();
  expect(draft.lines[0]!.place).toEqual({ kind: "new", slot: 1 });
});
