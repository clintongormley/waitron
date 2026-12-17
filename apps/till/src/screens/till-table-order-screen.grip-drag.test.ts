import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtCourseHeading } from "@waitron/ui";
import { DraftStore } from "../state/draft-sync.js";
import type { TillBasket } from "../widgets/basket.js";
import { scrollAreaOf } from "../widgets/row-text.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { cleanupWidgets, resizeTestWindow } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import {
  baskets,
  hold,
  open,
  places,
  point,
  pointer,
  q,
} from "./till-table-order-screen.drag.test-helpers.js";
import {
  beer,
  flan,
  inWideShell,
  mount,
  resized,
  showView,
} from "./till-table-order-screen.test-helpers.js";
import { footerBill, footerParty } from "./till-table-order-screen.panel-footer.test-helpers.js";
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
  const copied = lift.shadowRoot!.querySelectorAll<HTMLElement>("button, [tabindex]");
  expect(copied.length).toBeGreaterThan(0);
  for (const control of copied) {
    control.focus();
    expect(lift.shadowRoot!.activeElement).toBeNull();
  }
  expect(lift.shadowRoot!.querySelector('wt-icon[name="column-grip"]')?.checkVisibility()).toBe(
    true,
  );
  expect(point(lift).x).toBeCloseTo(point(row(el, 0)).x, 0);
  expect(lift.getBoundingClientRect().top).toBeCloseTo(
    at.y + Number.parseFloat(resolved(el, "width", "var(--wt-space-6)")),
    0,
  );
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
  const changed = vi.fn();
  draft.subscribe(changed);
  const start = point(grip(el, 1));
  pointer(grip(el, 1), "pointerdown", start);
  await release(el, start);
  await take(el, 1, point(q(el, '[data-draft-select="1"]')));
  await release(el, point(q(el, '[data-draft-select="1"]')));
  expect(places(draft)).toEqual(before);
  expect(changed).not.toHaveBeenCalled();
  expect(draft.dirty).toBe(false);
  expect(q(el, '[data-draft-select="1"]').getAttribute("aria-checked")).toBe("false");
});

it("a grip starts dragging once the finger has moved 8 px, not before", async () => {
  const { el } = await open();
  const start = point(grip(el, 0));
  pointer(grip(el, 0), "pointerdown", start);
  pointer(window, "pointermove", { x: start.x + 7, y: start.y });
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-draft-lift]")).toBeNull();
  expect(row(el, 0).hasAttribute("data-draft-dragging")).toBe(false);
  pointer(window, "pointermove", { x: start.x + 8, y: start.y });
  await el.updateComplete;
  await baskets(el);
  expect(el.shadowRoot!.querySelector("[data-draft-lift]")).not.toBeNull();
  expect(row(el, 0).hasAttribute("data-draft-dragging")).toBe(true);
  pointer(window, "pointercancel", start);
});

it("the only dish of the last new course, dropped on + New course, changes nothing", async () => {
  const draft = new DraftStore();
  draft.loadFrom("draft", [
    { product: beer, quantity: "1", place: { kind: "fire" } },
    { product: flan, quantity: "1", place: { kind: "new", slot: 1 } },
  ]);
  const { el } = await mount({ draftStore: draft });
  await resizeTestWindow(1280);
  el.style.width = "1280px";
  await resized(el);
  await baskets(el);
  const before = places(draft);
  const changed = vi.fn();
  draft.subscribe(changed);
  const start = point(grip(el, 1));
  await take(el, 1, { x: start.x, y: start.y + 10 });
  const end = q(el, "[data-draft-new-course]");
  end.scrollIntoView({ block: "center" });
  const at = point(end);
  pointer(window, "pointermove", at);
  expect(end.contains(el.shadowRoot!.elementFromPoint(at.x, at.y))).toBe(true);
  expect(end.hasAttribute("dropping")).toBe(false);
  await release(el, at);
  expect(places(draft)).toEqual(before);
  expect(changed).not.toHaveBeenCalled();
  expect(draft.dirty).toBe(false);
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

it("a dish joined to a sent held course, dropped on that course's heading, changes nothing", async () => {
  const { el, draft } = await open();
  const changed = vi.fn();
  draft.subscribe(changed);
  const panel = q(el, "till-sent-orders") as TillSentOrders;
  await panel.updateComplete;
  const held = panel.shadowRoot!.querySelector<WtCourseHeading>(
    '[data-held-group="g3"] wt-course-heading',
  )!;
  const at = point(held);
  await take(el, 3, at);
  expect(row(el, 3).hasAttribute("data-draft-dragging")).toBe(true);
  expect(held.dropping).toBe(false);
  await release(el, at);
  expect(draft.lines[3]!.place).toEqual({ kind: "join", groupId: "g3" });
  expect(changed).not.toHaveBeenCalled();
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
  expect(
    q(el, "[data-draft-family]")
      .closest(".draft-family-controls")
      ?.querySelector("[data-draft-grip]"),
  ).toBeNull();
  const place = draft.lines[0]!.place;
  const start = point(grip(el, 1));
  await take(el, 1, { x: start.x, y: start.y + 10 });
  const end = q(el, "[data-draft-new-course]");
  end.scrollIntoView({ block: "center" });
  const at = point(end);
  pointer(window, "pointermove", at);
  await release(el, at);
  expect(draft.lines.map((line) => [line.quantity, line.place])).toEqual([
    ["1", place],
    ["1", { kind: "new", slot: 1 }],
    ["1", place],
  ]);
  expect(q(el, "[data-draft-family] .row-name").textContent?.trim()).toBe("Beer\u00a0×\u00a02");
  const back = point(q(el, '[data-draft-select="0"]'));
  const leaving = point(grip(el, 1));
  await take(el, 1, { x: leaving.x, y: leaving.y + 10 });
  pointer(window, "pointermove", back);
  await release(el, back);
  expect(draft.lines.map((line) => line.place)).toEqual([place, { kind: "fire" }, place]);
  expect(q(el, "[data-draft-family] .row-name").textContent?.trim()).toBe("Beer\u00a0×\u00a03");
  expect(q(el, "[data-fold-draft-family]").getAttribute("aria-expanded")).toBe("true");
});

it("dragging a folded family's grip moves the whole family", async () => {
  const { el } = await mount();
  const draft = el.draftStore!;
  draft.addProduct(beer, "3");
  await showView(el, "order", { ifShown: true });
  await el.updateComplete;
  q(el, '[data-split-draft-line="0"]').click();
  await el.updateComplete;
  q(el, "[data-fold-draft-family]").click();
  await el.updateComplete;
  const start = point(grip(el, 0));
  await take(el, 0, { x: start.x, y: start.y + 10 });
  expect(el.shadowRoot!.querySelector("[data-draft-lift]")).toBeVisible();
  const end = q(el, "[data-draft-new-course]");
  end.scrollIntoView({ block: "center" });
  const at = point(end);
  pointer(window, "pointermove", at);
  await release(el, at);
  expect(draft.lines.map((line) => line.place)).toEqual([
    { kind: "new", slot: 1 },
    { kind: "new", slot: 1 },
    { kind: "new", slot: 1 },
  ]);
});

it("a screen taken out of the page mid-drag ends the drag, and put back, drags again", async () => {
  const { el, host, draft } = await open();
  const at = point(q(el, '[data-draft-select="2"]'));
  await take(el, 0, at);
  el.remove();
  expect(el.shadowRoot!.querySelector("[data-draft-lift]")).toBeNull();
  await release(el, at);
  expect(draft.lines[0]!.place).toEqual({ kind: "fire" });
  host.append(el);
  await el.updateComplete;
  await baskets(el);
  await take(el, 0, point(q(el, '[data-draft-select="2"]')));
  await release(el, point(q(el, '[data-draft-select="2"]')));
  expect(draft.lines[0]!.place).toEqual({ kind: "new", slot: 2 });
});

// The still-current check itself is tested once, by the grip drag's matrix in the drag tests.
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

it.each([
  [390, 844, true, false],
  [844, 390, true, true],
  [1280, 800, false, true],
] as const)(
  "at %i × %i, dragging at the visible edges scrolls both ways and reaches + New course",
  async (width, height, handheld, wide) => {
    const draft = new DraftStore();
    draft.loadFrom(
      "draft",
      Array.from({ length: 16 }, (_, index) => ({
        product: { ...flan, id: `dish-${index}`, name: `Dish ${index}` },
        quantity: "1",
        place: { kind: "fire" as const },
      })),
    );
    const { el } = await inWideShell(width, height, { handheld, draftStore: draft });
    await showView(el, "order", { ifShown: true, scripted: true });
    await baskets(el);
    expect(el.wide).toBe(wide);
    const scroller = scrollAreaOf(grip(el, 0));
    scroller.scrollTop = 0;
    expect(el.shadowRoot!.querySelector("[data-draft-new-course]")).toBeNull();
    const start = point(grip(el, 0));
    await take(el, 0, { x: start.x, y: start.y + 10 });
    const bin = q(el, "[data-draft-bin]");
    const dock = q(el, "[data-order-dock]");
    const end = q(el, "[data-draft-new-course]");
    const bottom = () =>
      wide ? scroller.getBoundingClientRect().bottom : dock.getBoundingClientRect().top;
    expect(end.getBoundingClientRect().top).toBeGreaterThan(bottom());
    const down = { x: start.x, y: bottom() - 8 };
    pointer(window, "pointermove", down);
    await expect.poll(() => scroller.scrollTop).toBeGreaterThan(40);

    const from = scroller.scrollTop;
    const top = wide
      ? scroller.getBoundingClientRect().top
      : q(el, "[data-order-top-bar]").getBoundingClientRect().bottom;
    pointer(window, "pointermove", { x: start.x, y: top + 8 });
    await expect.poll(() => scroller.scrollTop).toBeLessThan(from - 15);

    const overBin = point(bin);
    pointer(window, "pointermove", overBin);
    expect(bin.hasAttribute("hot")).toBe(true);
    pointer(window, "pointermove", down);
    await expect
      .poll(() => end.getBoundingClientRect().top + 16, { timeout: 4500 })
      .toBeLessThan(bottom());
    const drop = { x: point(end).x, y: end.getBoundingClientRect().top + 8 };
    pointer(window, "pointermove", drop);
    expect(end.hasAttribute("dropping")).toBe(true);
    await release(el, drop);
    expect(draft.lines[0]!.place).toEqual({ kind: "new", slot: 1 });
    expect(el.shadowRoot!.querySelector("[data-draft-new-course]")).toBeNull();
  },
);

it("on a 320 px phone, a new row draws its grip and tick box, keeps a one-word name on one line, and a grip drag moves it", async () => {
  await page.viewport(320, 640);
  const draft = new DraftStore();
  draft.loadFrom("draft", [
    {
      product: { ...flan, id: "croquettes", name: "Croquettes" },
      quantity: "1",
      place: { kind: "fire" },
    },
    { product: flan, quantity: "1", place: { kind: "new", slot: 1 } },
  ]);
  const { el } = await mount({ draftStore: draft });
  await resized(el);
  await showView(el, "order", { ifShown: true });
  await baskets(el);
  expect(innerWidth).toBe(320);
  expect(grip(el, 0).checkVisibility()).toBe(true);
  expect(q(el, '[data-draft-select="0"]').checkVisibility()).toBe(true);
  const name = row(el, 0).querySelector(".product-name")!;
  expect([name.textContent, name.getClientRects().length]).toEqual(["Croquettes", 1]);
  const target = heading(el, "new:1");
  target.scrollIntoView({ block: "center" });
  const at = point(target);
  await take(el, 0, at);
  await release(el, at);
  expect(draft.lines[0]!.place).toEqual({ kind: "new", slot: 1 });
});

it.each([
  [800, 1280],
  [844, 390],
])("at %i×%i, the order panel beside the menu draws the grip", async (width, height) => {
  await page.viewport(width, height);
  const { el } = await open("");
  await showView(el, "order", { ifShown: true });
  const basket = el.shadowRoot!.querySelector<TillBasket>("till-basket")!;
  expect(basket.getBoundingClientRect().width).toBeGreaterThanOrEqual(315);
  expect(grip(el, 0).checkVisibility()).toBe(true);
});

it.each([
  [316, true],
  [314, false],
])(
  "on a phone %i px wide, a row draws its grip, and lifts a copy showing it, only when wide enough",
  async (width, shown) => {
    await page.viewport(width, 800);
    const { el } = await open("");
    await showView(el, "order", { ifShown: true });
    await baskets(el);
    expect(innerWidth).toBe(width);
    expect(grip(el, 1).checkVisibility()).toBe(shown);
    const select = q(el, '[data-draft-select="2"]');
    select.scrollIntoView({ block: "center" });
    const at = point(select);
    if (shown) await take(el, 1, at);
    else {
      await hold(row(el, 1).querySelector('[data-draft-row="1"]')!);
      pointer(window, "pointermove", at);
      vi.useRealTimers();
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-draft-lift]")).toBeNull();
      pointer(window, "pointercancel", at);
      return;
    }
    const lift = q(el, "[data-draft-lift]");
    expect(lift.shadowRoot!.querySelector('wt-icon[name="column-grip"]')!.checkVisibility()).toBe(
      shown,
    );
    pointer(window, "pointercancel", at);
  },
);

it("on a phone under 315px wide, no grip is drawn, a held row is selected and does not move, and Move moves it", async () => {
  await page.viewport(314, 800);
  const { el, draft } = await open("");
  await showView(el, "order", { ifShown: true });
  const basket = el.shadowRoot!.querySelector<TillBasket>("till-basket")!;
  expect(basket.getBoundingClientRect().width).toBeLessThan(315);
  expect(grip(el, 0).checkVisibility()).toBe(false);
  q(el, '[data-draft-select="0"]').scrollIntoView({ block: "center" });
  const at = point(heading(el, "new:1"));
  expect(at.y).toBeLessThan(innerHeight);
  await hold(row(el, 0).querySelector('[data-draft-row="0"]')!);
  pointer(window, "pointermove", at);
  pointer(window, "pointerup", at);
  vi.useRealTimers();
  await el.updateComplete;
  expect(q(el, '[data-draft-select="0"]').getAttribute("aria-checked")).toBe("true");
  expect(draft.lines[0]!.place).toEqual({ kind: "fire" });
  await userEvent.click(q(el, "[data-selection-foot] [data-draft-move]"));
  await el.updateComplete;
  await userEvent.click(q(el, '[data-draft-move-to="new:1"]'));
  expect(draft.lines[0]!.place).toEqual({ kind: "new", slot: 1 });
});

/** What `property: value` computes to inside the screen, where its tokens reach. */
function resolved(el: TillTableOrderScreen, property: string, value: string): string {
  const probe = document.createElement("div");
  probe.style.position = "absolute";
  probe.style.setProperty(property, value);
  el.shadowRoot!.append(probe);
  const computed = getComputedStyle(probe).getPropertyValue(property);
  probe.remove();
  return computed;
}

it("draws the grip, + New course and the lifted copy as frame af does, from tokens", async () => {
  const { el } = await open();
  const lg = resolved(el, "width", "var(--wt-font-size-lg)");
  const muted = resolved(el, "color", "var(--wt-color-text-muted)");
  const icon = grip(el, 0).querySelector("wt-icon")!;
  expect(getComputedStyle(icon).width).toBe(lg);
  expect(getComputedStyle(icon).color).toBe(muted);

  await take(el, 0, point(q(el, '[data-draft-select="2"]')));
  const end = q(el, "[data-draft-new-course]");
  expect(getComputedStyle(end).fontWeight).toBe(
    resolved(el, "font-weight", "var(--wt-font-weight-bold)"),
  );
  const plus = end.querySelector("wt-icon")!;
  expect(getComputedStyle(plus).width).toBe(lg);
  expect(getComputedStyle(plus).color).toBe(resolved(el, "color", "var(--wt-color-primary-text)"));
  const lastRowBottom = Math.max(
    ...[0, 1, 2, 3].map((i) => row(el, i).getBoundingClientRect().bottom),
  );
  expect(end.getBoundingClientRect().top - lastRowBottom).toBeCloseTo(
    Number.parseFloat(resolved(el, "width", "calc(var(--wt-space-1) * 2.5)")),
    1,
  );
  const sections = q(el, "[data-draft-sections]");
  expect(getComputedStyle(sections).rowGap).toBe(resolved(el, "width", "var(--wt-space-3)"));

  const lift = q(el, "[data-draft-lift]");
  const copy = lift.shadowRoot!.querySelector<HTMLElement>(".entry.draft-row")!;
  expect(getComputedStyle(copy).boxShadow).toBe(resolved(el, "box-shadow", "var(--wt-shadow-2)"));
  const liftedGrip = lift.shadowRoot!.querySelector('wt-icon[name="column-grip"]')!;
  expect(getComputedStyle(liftedGrip).width).toBe(lg);
  expect(getComputedStyle(liftedGrip).color).toBe(muted);
  pointer(window, "pointercancel", point(lift));
});

it("at phone size, the lifted copy hangs just below the finger, so the heading it is over reads in full", async () => {
  await page.viewport(390, 844);
  const { el } = await open("");
  await showView(el, "order", { ifShown: true });
  await baskets(el);
  const target = heading(el, "new:2");
  target.scrollIntoView({ block: "center" });
  const at = point(target);
  await take(el, 0, at);
  expect(target.dropping).toBe(true);
  const lift = q(el, "[data-draft-lift]");
  const copy = lift.shadowRoot!.querySelector(".entry.draft-row")!;
  const rect = copy.getBoundingClientRect();
  const lit = target.getBoundingClientRect();
  expect(rect.top).toBeGreaterThanOrEqual(lit.bottom);
  expect(rect.top - lit.bottom).toBeLessThanOrEqual(
    Number.parseFloat(resolved(el, "width", "var(--wt-space-2)")),
  );
  const basket = (row(el, 0).getRootNode() as ShadowRoot).host.getBoundingClientRect();
  for (const x of [basket.left - 10, basket.right + 10]) {
    pointer(window, "pointermove", { x, y: at.y });
    expect(copy.getBoundingClientRect().left).toBeGreaterThanOrEqual(basket.left);
    expect(copy.getBoundingClientRect().right).toBeLessThanOrEqual(basket.right);
  }
  pointer(window, "pointercancel", at);
});

it("+ New course lights only under the dragged dish and disappears on cancellation or drop", async () => {
  const { el, draft } = await open();
  const start = point(grip(el, 0));
  await take(el, 0, { x: start.x, y: start.y + 10 });
  const end = q(el, "[data-draft-new-course]");
  end.scrollIntoView({ block: "center" });
  const at = point(end);
  const lifted = resolved(el, "background-color", "var(--wt-color-surface-lifted)");
  const primary = resolved(el, "color", "var(--wt-color-primary)");
  const idle = getComputedStyle(end).backgroundColor;
  expect(idle).not.toBe(lifted);
  expect(getComputedStyle(end).borderTopColor).not.toBe(primary);
  pointer(window, "pointermove", at);
  expect(end.hasAttribute("dropping")).toBe(true);
  expect(getComputedStyle(end).backgroundColor).toBe(lifted);
  for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
    expect(getComputedStyle(end)[`border${side}Color`]).toBe(primary);
    expect(getComputedStyle(end)[`border${side}Style`]).toBe("dashed");
    expect(getComputedStyle(end)[`border${side}Width`]).toBe(
      resolved(el, "width", "var(--wt-field-line-width-active)"),
    );
  }
  const away = point(q(el, '[data-draft-select="0"]'));
  pointer(window, "pointermove", away);
  expect(end.hasAttribute("dropping")).toBe(false);
  expect(getComputedStyle(end).backgroundColor).toBe(idle);
  pointer(window, "pointermove", at);
  expect(end.hasAttribute("dropping")).toBe(true);
  pointer(window, "pointercancel", at);
  expect(end.hasAttribute("dropping")).toBe(false);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-draft-new-course]")).toBeNull();
  await take(el, 0, at);
  const next = q(el, "[data-draft-new-course]");
  expect(next.contains(el.shadowRoot!.elementFromPoint(at.x, at.y))).toBe(true);
  expect(next.hasAttribute("dropping")).toBe(true);
  await release(el, at);
  expect(draft.lines[0]!.place).toEqual({ kind: "new", slot: 3 });
  await baskets(el);
  expect(el.shadowRoot!.querySelector("[data-draft-new-course]")).toBeNull();
});

it("lifts the newest dish on the plain row surface, its quantity straight after the grip", async () => {
  const { el, draft } = await open();
  draft.addProduct({ ...flan, id: "tart", name: "Tart" }, "1");
  await el.updateComplete;
  await baskets(el);
  const index = draft.lines.length - 1;
  expect(row(el, index).hasAttribute("data-last-added")).toBe(true);
  await take(el, index, point(q(el, '[data-draft-select="2"]')));
  const lift = q(el, "[data-draft-lift]");
  const copy = lift.shadowRoot!.querySelector<HTMLElement>(".entry.draft-row")!;
  expect(getComputedStyle(copy).backgroundColor).toBe(
    resolved(el, "background-color", "var(--wt-color-surface)"),
  );
  const liftedGrip = copy.querySelector<HTMLElement>(".draft-row-grip")!;
  const opener = copy.querySelector<HTMLElement>(".draft-row-open")!;
  expect(copy.querySelector(".draft-row-lead")).toBeNull();
  expect(opener.offsetLeft).toBe(liftedGrip.offsetLeft + liftedGrip.offsetWidth);
  pointer(window, "pointercancel", point(lift));
});

/** The alpha of a computed colour: 1 unless it is `transparent` or carries an alpha part. */
function colourAlpha(colour: string): number {
  if (colour === "transparent") return 0;
  const rgba = /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/.exec(colour);
  if (rgba) return Number(rgba[1]);
  const slash = /\/\s*([\d.]+)(%?)\s*\)$/.exec(colour);
  if (slash) return slash[2] === "%" ? Number(slash[1]) / 100 : Number(slash[1]);
  return 1;
}

it.each([
  { tablePayFirst: true, drawn: false },
  { tablePayFirst: false, drawn: true },
])(
  "a phone draws grips only where dishes can be dragged (pay first: $tablePayFirst)",
  async ({ tablePayFirst, drawn }) => {
    await page.viewport(390, 844);
    const draft = new DraftStore();
    draft.loadFrom("draft", [
      { product: beer, quantity: "1" },
      { product: flan, quantity: "1", place: { kind: "new", slot: 1 } },
    ]);
    const { el } = await mount({
      draftStore: draft,
      tablePayFirst,
      takesPayment: true,
      party: footerParty,
      bills: [footerBill],
    });
    await resized(el);
    await showView(el, "order", { ifShown: true });
    await baskets(el);
    const root = el.shadowRoot!;
    expect(root.querySelector('[data-draft-select="0"]')).not.toBeNull();
    expect.soft(root.querySelectorAll("[data-draft-grip]")).toHaveLength(drawn ? 2 : 0);
    expect.soft(root.querySelector("[data-draft-new-course]")).toBeNull();
  },
);

it.each([
  ["en", "Remove", "2 Beer removed", "Undo"],
  ["es", "Quitar", "Quitado: 2 Beer", "Deshacer"],
] as const)(
  "in %s a dragged row turns the foot into a red Remove area, solid while over it, and a drop there removes it and offers Undo",
  async (locale, remove, removed, undo) => {
    setLocale(locale);
    const { el, draft } = await open();
    const dock = q(el, "[data-order-dock]");
    expect(dock.querySelector('[data-foot="send"]')).not.toBeNull();
    await take(el, 0, point(q(el, '[data-draft-select="2"]')));
    expect(dock.querySelector('[data-foot="send"]')).toBeNull();
    expect(dock.querySelector("[data-selection-foot]")).toBeNull();
    const bin = dock.querySelector<HTMLElement>("till-drag-bin")!;
    expect(bin.shadowRoot!.textContent!.trim()).toBe(remove);
    expect(bin.shadowRoot!.querySelector('wt-icon[name="menu-delete"]')).not.toBeNull();
    expect(getComputedStyle(bin).borderTopStyle).toBe("dashed");
    const lift = q(el, "[data-draft-lift]");
    expect(lift.hasAttribute("over")).toBe(false);
    const at = point(bin);
    pointer(window, "pointermove", at);
    expect(bin.hasAttribute("hot")).toBe(true);
    expect(getComputedStyle(bin).borderTopStyle).toBe("solid");
    expect(lift.hasAttribute("over")).toBe(true);
    expect(getComputedStyle(lift).opacity).toBe("1");
    const copyRow = lift.shadowRoot!.querySelector<HTMLElement>(".entry.draft-row")!;
    expect(colourAlpha(getComputedStyle(copyRow).backgroundColor)).toBe(1);
    await release(el, at);
    expect(draft.lines.map((line) => line.product.name)).toEqual(["Flan", "Pie", "Cake"]);
    expect(dock.querySelector("till-drag-bin")).toBeNull();
    expect(dock.querySelector('[data-foot="send"]')).not.toBeNull();
    const bar = dock.querySelector<HTMLElement>("[data-undo-bar]")!;
    expect(bar.getAttribute("message")).toBe(removed);
    expect(bar.querySelector("[data-undo]")!.textContent).toBe(undo);
  },
);

it("a drop on the Remove area leaves no focus ring on the order's heading", async () => {
  const { el, draft } = await open();
  await take(el, 0, point(q(el, '[data-draft-select="2"]')));
  const bin = q(el, "[data-order-dock] till-drag-bin");
  const at = point(bin);
  pointer(window, "pointermove", at);
  await release(el, at);
  await el.updateComplete;
  await new Promise((done) => requestAnimationFrame(done));
  expect(draft.lines).toHaveLength(3);
  const title = q(el, "#draft-title");
  expect(el.shadowRoot!.activeElement).not.toBe(title);
  expect(title.matches(":focus-visible")).toBe(false);
});

it("over the Remove area the lifted copy hangs whole just above it, and back over the list it hangs below the finger again", async () => {
  await page.viewport(390, 844);
  const { el } = await open("");
  await showView(el, "order", { ifShown: true });
  await baskets(el);
  const target = heading(el, "new:2");
  target.scrollIntoView({ block: "center" });
  const spot = point(target);
  const away = { x: spot.x, y: spot.y + 6 };
  await take(el, 0, away);
  const bin = q(el, "[data-order-dock] till-drag-bin");
  const lift = q(el, "[data-draft-lift]");
  const copy = () => lift.shadowRoot!.querySelector(".entry.draft-row")!.getBoundingClientRect();
  const gap = Number.parseFloat(resolved(el, "width", "calc(var(--wt-space-1) * 2.5)"));
  const below = Number.parseFloat(resolved(el, "width", "var(--wt-space-6)"));
  const at = point(bin);
  pointer(window, "pointermove", at);
  expect(lift.hasAttribute("over")).toBe(true);
  const box = bin.getBoundingClientRect();
  expect(lift.getBoundingClientRect().bottom).toBeCloseTo(box.top - gap, 0);
  expect(copy().bottom).toBeLessThanOrEqual(box.top);
  expect(point(lift).x).toBeCloseTo(point(row(el, 0)).x, 0);
  expect(
    getComputedStyle(lift.shadowRoot!.querySelector(".entry.draft-row")!).backgroundColor,
  ).toBe(resolved(el, "background-color", "var(--wt-color-surface)"));
  pointer(window, "pointermove", { x: at.x - 20, y: at.y + 4 });
  expect(lift.getBoundingClientRect().bottom).toBeCloseTo(box.top - gap, 0);
  pointer(window, "pointermove", { x: at.x, y: box.top - 2 });
  expect(lift.hasAttribute("over")).toBe(false);
  const icon = bin.shadowRoot!.querySelector("wt-icon")!;
  const label = bin.shadowRoot!.querySelector("span")!;
  expect(copy().bottom).toBeGreaterThan(box.top);
  expect(copy().bottom).toBeLessThanOrEqual(icon.getBoundingClientRect().top);
  expect(copy().bottom).toBeLessThanOrEqual(label.getBoundingClientRect().top);
  pointer(window, "pointermove", away);
  expect(lift.hasAttribute("over")).toBe(false);
  expect(lift.getBoundingClientRect().top).toBeCloseTo(away.y + below, 0);
  expect(point(lift).x).toBeCloseTo(point(row(el, 0)).x, 0);
  pointer(window, "pointercancel", away);
});

it("above Remove on a phone, the lifted dish leaves the lit course heading readable", async () => {
  await page.viewport(390, 844);
  const { el } = await open("");
  await showView(el, "order", { ifShown: true });
  await baskets(el);
  const target = heading(el, "new:2");
  const dish = q(el, '[data-draft-select="2"]');
  await take(el, 0, point(target));
  const dock = q(el, "[data-order-dock]");
  const justAbove = dock.getBoundingClientRect().top - 4;
  const scroller = scrollAreaOf(dish);
  scroller.scrollTop += point(dish).y - justAbove;
  const at = { x: point(dish).x, y: justAbove };
  pointer(window, "pointermove", at);
  expect(target.dropping).toBe(true);
  const lift = q(el, "[data-draft-lift]");
  expect(lift.hasAttribute("over")).toBe(false);
  const copy = lift.shadowRoot!.querySelector(".entry.draft-row")!.getBoundingClientRect();
  expect(copy.top).toBeGreaterThanOrEqual(target.getBoundingClientRect().bottom);
  pointer(window, "pointercancel", at);
});
