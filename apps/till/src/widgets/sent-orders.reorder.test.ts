import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtRowActions } from "@waitron/ui";
import type { CurrentOrders } from "../api/kitchen-api.js";
import { setLocale } from "../i18n/t.js";
import {
  current,
  currentGroup,
  now,
  row,
} from "../screens/till-table-order-screen.current-orders.test-helpers.js";
import { cleanupWidgets, mountWidget, touchContextMenu } from "./test-helpers.js";
import { TillSentOrders } from "./sent-orders.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

function data(): CurrentOrders {
  const orders = structuredClone(current({ reminder: null }));
  const first = orders.groups.find((group) => group.id === "g3")!;
  const last = orders.groups.find((group) => group.id === "g4")!;
  first.position = 10;
  first.displayNumber = 30;
  last.position = 30;
  last.displayNumber = 4;
  orders.groups = [
    last,
    currentGroup("other-bill", 20, "held", [
      row("other-food", "Other bill's dessert", "1.000", {
        workingOrderId: "other",
        released: false,
      }),
    ]),
    ...orders.groups.filter((group) => group.id !== "g4"),
  ];
  return orders;
}
async function mount(orders = data()) {
  const mounted = await mountWidget<TillSentOrders>("till-sent-orders", {
    scope: "visit",
    billId: "wo-4",
    now,
    snapshot: { scope: "visit", billId: "wo-4", current: orders },
  });
  return mounted.el;
}
const q = (el: TillSentOrders, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector)!;
function collect(el: TillSentOrders, name = "reorder-held") {
  const events: CustomEvent[] = [];
  el.addEventListener(name, (event) => events.push(event as CustomEvent));
  return events;
}
async function menu(el: TillSentOrders, id: string) {
  const more = q(el, `[data-group-more="${id}"]`) as WtRowActions;
  expect(more).not.toBeNull();
  await more.updateComplete;
  await userEvent.click(more.shadowRoot!.querySelector<HTMLButtonElement>("button")!);
  expect(more.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
  return more;
}

it.each([
  ["g3", "later", ["other-bill", "g3", "g4"]],
  ["g4", "earlier", ["g3", "g4", "other-bill"]],
] as const)(
  "the native %s heading menu moves it %s through every bill's held groups",
  async (id, direction, want) => {
    const el = await mount();
    const events = collect(el);
    const more = await menu(el, id);
    const button = more.querySelector<HTMLElement>(`[data-group-${direction}]`)!;
    expect(button).not.toBeNull();
    await userEvent.click(button);
    expect(events.map((event) => [event.detail, event.bubbles, event.composed])).toEqual([
      [
        {
          heldGroupIds: want,
          expected: {
            scope: "visit",
            billId: "wo-4",
            revision: 7,
            ids: ["g3", "other-bill", "g4"],
          },
        },
        true,
        true,
      ],
    ]);
    expect(q(el, '[data-group-fire="g3"]').getAttribute("aria-label")).toContain("Group 30");
    expect(q(el, '[data-group-fire="g4"]').getAttribute("aria-label")).toContain("Group 4");
    expect(more.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
  },
);

it("the first/last headings offer only the direction that can move, with no arrow strip", async () => {
  const el = await mount();
  expect(q(el, '[data-group-more="g3"] [data-group-earlier]')).toBeNull();
  expect(q(el, '[data-group-more="g4"] [data-group-later]')).toBeNull();
  expect(q(el, "[data-group-up], [data-group-down]")).toBeNull();
  const more = await menu(el, "g3");
  expect(more.querySelectorAll("wt-button")).toHaveLength(1);
});

it.each([
  "busy",
  "scope",
  "bill",
  "revision",
  "fired",
  "removed",
  "inserted",
  "reordered",
  "unread",
  "disconnected",
] as const)(
  "a retained heading action sends nothing after %s changes, even before rendering",
  async (change) => {
    const el = await mount();
    const events = collect(el);
    const more = await menu(el, "g3");
    const button = more.querySelector<HTMLElement>("[data-group-later]")!;
    expect(button).not.toBeNull();
    if (change === "busy") el.busy = true;
    else if (change === "scope") el.scope = "another-visit";
    else if (change === "bill") el.billId = "another-bill";
    else if (change === "unread") el.snapshot = null;
    else if (change === "disconnected") el.remove();
    else {
      const orders = data();
      if (change === "revision") orders.revision++;
      if (change === "fired") orders.groups.find((group) => group.id === "g3")!.state = "fired";
      if (change === "removed")
        orders.groups = orders.groups.filter((group) => group.id !== "other-bill");
      if (change === "inserted") orders.groups.push(currentGroup("new", 15, "held", []));
      if (change === "reordered")
        orders.groups.find((group) => group.id === "other-bill")!.position = 5;
      el.snapshot = { scope: "visit", billId: "wo-4", current: orders };
    }
    button.click();
    expect(events).toEqual([]);
  },
);

it("unchanged passive refresh keeps an open heading menu usable", async () => {
  const el = await mount();
  const events = collect(el);
  const more = await menu(el, "g3");
  el.snapshot = { scope: "visit", billId: "wo-4", current: data() };
  await el.updateComplete;
  expect(more.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
  await userEvent.click(more.querySelector<HTMLElement>("[data-group-later]")!);
  expect(events.map((event) => event.detail.heldGroupIds)).toEqual([["other-bill", "g3", "g4"]]);
});

it("a changed service read closes the old menu before it can target a different group", async () => {
  const el = await mount();
  const events = collect(el);
  const more = await menu(el, "g3");
  const oldButton = more.querySelector<HTMLElement>("[data-group-later]")!;
  const orders = data();
  orders.revision++;
  orders.groups.find((group) => group.id === "g4")!.position = 5;
  el.snapshot = { scope: "visit", billId: "wo-4", current: orders };
  await el.updateComplete;
  expect(more.isConnected).toBe(false);
  oldButton.click();
  expect(events).toEqual([]);
  const headings = [...el.shadowRoot!.querySelectorAll("[data-held-group] [data-group-fire]")].map(
    (fire) => fire.getAttribute("aria-label"),
  );
  expect(headings).toEqual(["Fire · Group 4", "Fire · Group 30"]);
  await menu(el, "g3");
  await userEvent.click(q(el, '[data-group-more="g3"] [data-group-earlier]'));
  expect(events.map((event) => event.detail.heldGroupIds)).toEqual([["g3", "g4", "other-bill"]]);
});

it("one held group has no empty More menu", async () => {
  const el = await mount();
  const orders = data();
  orders.groups = orders.groups.filter((group) => group.id === "g3");
  el.snapshot = { scope: "visit", billId: "wo-4", current: orders };
  await el.updateComplete;
  expect(q(el, "[data-group-more]")).toBeNull();
  expect(q(el, '[data-group-fire="g3"]')).not.toBeNull();
});

it.each(['[data-group-drag="g3"]', '[data-held-group="g3"] [data-held-line] .sent-row-open'])(
  "keeps the browser menu off the held-order target %s",
  async (selector) => {
    expect(touchContextMenu(q(await mount(), selector))).toBe(true);
  },
);

it("only the heading reserves touch dragging; the rows retain native scrolling", async () => {
  const el = await mount();
  const heading = q(el, '[data-group-drag="g3"]');
  expect(getComputedStyle(heading).touchAction).toBe("none");
  expect(getComputedStyle(heading).userSelect).toBe("none");
  expect(heading.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  expect(getComputedStyle(q(el, "[data-held-line] .sent-row-open")).touchAction).toBe("auto");
  expect(getComputedStyle(q(el, "[data-group-fire]")).touchAction).toBe("auto");
});

it("keeps the held course title reachable by a pointer when its heading can fold", async () => {
  const el = await mount();
  const title = q(el, '[data-group-drag="g3"]');
  let pressed = false;
  title.addEventListener("pointerdown", () => (pressed = true));
  await userEvent.click(page.elementLocator(title), { force: true });
  expect(pressed).toBe(true);
  expect(q(el, '[data-held-group="g3"] ul').checkVisibility()).toBe(false);
  expect(q(el, '[data-group-fire="g3"]')).toBeNull();
});

function pointer(target: EventTarget, type: string, x: number, y: number) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      pointerId: 91,
      pointerType: "touch",
      button: 0,
      clientX: x,
      clientY: y,
    }),
  );
}
const center = (el: Element) => {
  const rect = el.getBoundingClientRect();
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
};
async function hold(el: TillSentOrders, id = "g3") {
  const heading = q(el, `[data-group-drag="${id}"]`);
  expect(heading).not.toBeNull();
  const start = center(heading);
  pointer(heading, "pointerdown", start.x, start.y);
  await new Promise((resolve) => setTimeout(resolve, 550));
  return start;
}

it("a 500ms hold and drag moves a held heading after its target without renumbering", async () => {
  await page.viewport(390, 844);
  const el = await mount();
  const events = collect(el);
  const activity = collect(el, "pointerdown");
  await hold(el);
  const target = q(el, '[data-group-drag="g4"]');
  const rect = target.getBoundingClientRect();
  const end = { x: rect.x + rect.width / 2, y: rect.bottom - 1 };
  pointer(window, "pointermove", end.x, end.y);
  await el.updateComplete;
  const source = q(el, '[data-held-group="g3"]');
  const destination = q(el, '[data-held-group="g4"]');
  const copy = q(el, ".drag-copy");
  expect(copy).not.toBeNull();
  expect(copy.textContent).toBe(source.querySelector("[data-section-title]")!.textContent!.trim());
  expect(copy.querySelector("wt-icon, button")).toBeNull();
  expect(copy.inert).toBe(true);
  const titleStyle = getComputedStyle(source.querySelector("[data-section-title]")!);
  const copyStyle = getComputedStyle(copy);
  expect(copyStyle.textTransform).toBe(titleStyle.textTransform);
  expect(copyStyle.letterSpacing).toBe(titleStyle.letterSpacing);
  expect(copyStyle.fontWeight).toBe(titleStyle.fontWeight);
  expect(copy.getBoundingClientRect().width).toBeGreaterThan(source.clientWidth * 0.8);
  expect(copy.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    destination.querySelector("ul")!.getBoundingClientRect().top,
  );
  const sourceHeading = source.querySelector("wt-course-heading")!;
  expect(getComputedStyle(sourceHeading).visibility).toBe("hidden");
  expect(copy.offsetHeight).toBeCloseTo(sourceHeading.clientHeight, 0);
  const gap = getComputedStyle(sourceHeading, "::before");
  expect(gap.content).toBe('""');
  expect(gap.display).not.toBe("none");
  expect(gap.visibility).toBe("visible");
  expect(gap.borderTopStyle).toBe("dashed");
  expect(
    source.querySelector("[data-held-line]")!.checkVisibility({ visibilityProperty: true }),
  ).toBe(true);
  const line = getComputedStyle(destination, "::after");
  expect(line.content).toBe('""');
  expect(line.display).not.toBe("none");
  expect(line.borderTopStyle).toBe("dashed");
  expect(line.bottom).toBe("0px");
  const inset = Number.parseFloat(getComputedStyle(destination).getPropertyValue("--wt-space-2"));
  expect(Number.parseFloat(line.width)).toBeCloseTo(destination.clientWidth - 2 * inset, 0);
  const bounds = el.getBoundingClientRect();
  for (const x of [bounds.left + 1, bounds.right - 1]) {
    pointer(window, "pointermove", x, end.y);
    expect(copy.getBoundingClientRect().left).toBeGreaterThanOrEqual(bounds.left);
    expect(copy.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right);
  }
  pointer(window, "pointerup", end.x, end.y);
  await el.updateComplete;
  expect(events.map((event) => event.detail.heldGroupIds)).toEqual([["other-bill", "g4", "g3"]]);
  expect(activity).toHaveLength(1);
  expect(getComputedStyle(sourceHeading).visibility).toBe("visible");
  expect(q(el, ".drag-copy")).toBeNull();
  expect(destination.hasAttribute("data-drop-position")).toBe(false);
  expect(q(el, '[data-group-fire="g3"]').getAttribute("aria-label")).toContain("Group 30");
});

it("a held heading drops before another heading after an unchanged passive read", async () => {
  const orders = { ...data(), reminder: { groupId: "g3", dueAt: new Date(now).toISOString() } };
  const el = await mount(orders);
  const events = collect(el);
  await hold(el, "g4");
  el.snapshot = { scope: "visit", billId: "wo-4", current: structuredClone(orders) };
  await el.updateComplete;
  const rect = q(el, '[data-group-drag="g3"]').getBoundingClientRect();
  pointer(window, "pointermove", rect.x + rect.width / 2, rect.top + 1);
  const destination = q(el, '[data-held-group="g3"]');
  const reminder = q(el, "[data-group-reminder]");
  expect(q(el, "[data-drop-position]")).toBe(reminder);
  expect(reminder.nextElementSibling).toBe(destination);
  const line = getComputedStyle(reminder, "::after");
  expect(line.content).toBe('""');
  expect(line.display).not.toBe("none");
  expect(line.borderTopStyle).toBe("dashed");
  expect(line.top).toBe("0px");
  const inset = Number.parseFloat(getComputedStyle(destination).getPropertyValue("--wt-space-2"));
  expect(Number.parseFloat(line.width)).toBeCloseTo(destination.clientWidth - 2 * inset, 0);
  pointer(window, "pointerup", rect.x + rect.width / 2, rect.top + 1);
  expect(events.map((event) => event.detail.heldGroupIds)).toEqual([["g4", "g3", "other-bill"]]);
});

it("shows the gap when moving past a held group on another bill", async () => {
  const el = await mount();
  const events = collect(el);
  await hold(el);
  const destination = q(el, '[data-held-group="g4"]');
  const rect = q(el, '[data-group-drag="g4"]').getBoundingClientRect();
  const x = rect.x + rect.width / 2;
  pointer(window, "pointermove", x, rect.top + 1);
  expect(destination.getAttribute("data-drop-position")).toBe("before");
  pointer(window, "pointerup", x, rect.top + 1);
  expect(events.map((event) => event.detail.heldGroupIds)).toEqual([["other-bill", "g3", "g4"]]);
});

it.each(["held", "fired", "served"] as const)(
  "a sent %s row held and then moved cannot open, drag a group or serve on release",
  async (kind) => {
    const el = await mount();
    const id = { held: "l-flan", fired: "l-croq", served: "l-salad" }[kind];
    const line = q(el, `[data-${kind}-line="${id}"] .sent-row-open`);
    const reorder = collect(el);
    const serve = collect(el, "serve-lines");
    const info = collect(el, "sent-line-info");
    const start = center(line);
    pointer(line, "pointerdown", start.x, start.y);
    await new Promise((resolve) => setTimeout(resolve, 550));
    const end = center(q(el, '[data-group-drag="g4"]'));
    pointer(window, "pointermove", end.x, end.y);
    pointer(window, "pointerup", end.x, end.y);
    line.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, detail: 1 }));
    await el.updateComplete;
    expect(line.getAttribute("aria-expanded")).toBe("false");
    expect([reorder, serve, info]).toEqual([[], [], []]);
  },
);

it.each([
  [false, false],
  [true, false],
  [true, true],
])("a heading swipe scrolls across a shadow boundary %s while busy %s", async (shadow, busy) => {
  const el = await mount();
  el.busy = busy;
  await el.updateComplete;
  const host = el.parentElement!;
  const wrapper = document.createElement("div");
  host.append(wrapper);
  const parent = shadow ? wrapper.attachShadow({ mode: "open" }) : wrapper;
  const scroll = document.createElement("div");
  scroll.style.cssText = "height: 160px; overflow-y: auto";
  parent.append(scroll);
  scroll.append(el);
  await el.updateComplete;
  const heading = q(el, '[data-group-drag="g3"]');
  heading.scrollIntoView({ block: "center" });
  const before = scroll.scrollTop;
  expect(before).toBeGreaterThan(0);
  const start = center(heading);
  const events = collect(el);
  pointer(heading, "pointerdown", start.x, start.y);
  pointer(window, "pointermove", start.x, start.y - 12);
  pointer(window, "pointermove", start.x, start.y - 32);
  pointer(window, "pointerup", start.x, start.y - 32);
  expect(scroll.scrollTop).toBe(before + 32);
  expect(events).toEqual([]);
  const next = center(q(el, '[data-group-fire="g3"]'));
  pointer(q(el, '[data-group-fire="g3"]'), "pointerdown", next.x, next.y);
  pointer(window, "pointermove", next.x, next.y - 12);
  pointer(window, "pointerup", next.x, next.y - 12);
  expect(scroll.scrollTop).toBe(before + 32);
});

it.each([
  "short",
  "scroll",
  "cancel",
  "second-pointer",
  "revision",
  "busy",
  "outside",
  "same-position",
] as const)("%s does not reorder held headings", async (change) => {
  const el = await mount();
  const events = collect(el);
  let start: { x: number; y: number };
  if (change === "short" || change === "scroll") {
    const heading = q(el, '[data-group-drag="g3"]');
    expect(heading).not.toBeNull();
    start = center(heading);
    pointer(heading, "pointerdown", start.x, start.y);
  } else start = await hold(el);
  const target = center(q(el, '[data-group-drag="g4"]'));
  if (change === "revision")
    el.snapshot = { scope: "visit", billId: "wo-4", current: { ...data(), revision: 8 } };
  if (change === "busy") el.busy = true;
  if (change === "second-pointer")
    el.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        composed: true,
        pointerId: 92,
        pointerType: "touch",
        button: 0,
        clientX: start.x,
        clientY: start.y,
      }),
    );
  const end =
    change === "outside" ? { x: -20, y: -20 } : change === "same-position" ? start : target;
  pointer(window, "pointermove", end.x, end.y);
  if (["same-position", "revision", "busy"].includes(change))
    expect(q(el, "[data-drop-position]")).toBeNull();
  pointer(window, change === "cancel" ? "pointercancel" : "pointerup", end.x, end.y);
  expect(q(el, ".drag-copy, [data-drop-position]")).toBeNull();
  expect(events).toEqual([]);
});
