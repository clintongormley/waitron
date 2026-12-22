import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { DraftStore } from "../state/draft-sync.js";
import type { TillBasket } from "../widgets/basket.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { cleanupWidgets, touchContextMenu, pressTick } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { current, groups } from "./till-table-order-screen.current-orders.test-helpers.js";
import {
  hold,
  open,
  places,
  point,
  pointer,
  q,
} from "./till-table-order-screen.drag.test-helpers.js";
import {
  cancelSelecting,
  draftRow,
  orderPane,
  resized,
  showView,
} from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { moveSheetShown } from "./draft-move.test-helpers.js";
import { switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

beforeEach(async () => {
  setLocale("en");
  await page.viewport(1280, 1800);
});
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
  setLocale("en");
});

const box = (el: TillTableOrderScreen, index: number) => q(el, `[data-draft-select="${index}"]`);
const grip = (el: TillTableOrderScreen, index: number) => q(el, `[data-draft-grip="${index}"]`);
async function drop(el: TillTableOrderScreen, target: HTMLElement, destination: HTMLElement) {
  pointer(target, "pointerdown", point(target));
  const at = point(destination);
  pointer(window, "pointermove", at);
  await el.updateComplete;
  pointer(window, "pointerup", at);
  await el.updateComplete;
}

it("Move puts a new group at the end of firing order after the last unanchored slot", async () => {
  const { el, draft } = await open();
  const before = [...draft.lines];
  await pressTick(box(el, 3));
  await el.updateComplete;
  await userEvent.click(q(el, "[data-draft-move]"));
  await el.updateComplete;
  await userEvent.click(q(el, '[data-draft-move-to="new"]'));
  await el.updateComplete;
  expect(places(draft)).toEqual([
    { kind: "fire" },
    { kind: "new", slot: 1 },
    { kind: "new", slot: 2 },
    { kind: "new", slot: 3 },
  ]);
  expect(draft.lines.every((line, index) => line === before[index])).toBe(true);
  expect(draft.lines.map((line) => [line.product.name, line.quantity])).toEqual([
    ["Beer", "2"],
    ["Flan", "1"],
    ["Pie", "1"],
    ["Cake", "1"],
  ]);
});

it.each(['[data-draft-select="0"]', '[data-draft-grip="0"]', '[data-draft-course-grip="new:1"]'])(
  "keeps the browser menu off the draft press target %s",
  async (selector) => {
    const { el } = await open();
    expect(touchContextMenu(q(el, selector))).toBe(true);
  },
);

it("a hold on a row's hidden box lifts nothing; a grip moved past 8 px shows its row is being dragged", async () => {
  const { el } = await open();
  const start = await hold(box(el, 0));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-draft-lift]")).toBeNull();
  pointer(window, "pointerup", start);
  vi.useRealTimers();
  const control = grip(el, 0);
  const pressed = point(control);
  pointer(control, "pointerdown", pressed);
  const at = { x: pressed.x + 8, y: pressed.y };
  pointer(window, "pointermove", at);
  await el.updateComplete;
  const basket = [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")].find((basket) =>
    basket.lineIndexes?.includes(0),
  )!;
  await basket.updateComplete;
  const row = basket.shadowRoot!.querySelector('[data-draft-row="0"]')!.closest(".entry")!;
  expect(row.hasAttribute("data-draft-dragging")).toBe(true);
  expect(getComputedStyle(row).borderTopStyle).toBe("dashed");
  expect(q(el, "[data-draft-lift]")).not.toBeNull();
  pointer(window, "pointercancel", at);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-draft-lift]")).toBeNull();
});

async function openMoveTo(el: TillTableOrderScreen, ...rows: number[]) {
  for (const row of rows) await pressTick(box(el, row));
  await el.updateComplete;
  await userEvent.click(q(el, "[data-draft-move]"));
  await el.updateComplete;
  await moveSheetShown(el.shadowRoot!);
  return q(el, '[data-draft-move-to="new"]');
}

it("Move to + New course by keyboard moves an entire group to the end with no change to quantities", async () => {
  const { el, draft } = await open();
  draft.setLinePlaces([0], { kind: "new", slot: 1 });
  await el.updateComplete;
  const choice = await openMoveTo(el, 0, 1);
  expect(choice).not.toBeNull();
  choice.focus();
  await userEvent.keyboard("{Enter}");
  expect(places(draft)).toEqual([
    { kind: "new", slot: 3 },
    { kind: "new", slot: 3 },
    { kind: "new", slot: 2 },
    { kind: "join", groupId: "g3" },
  ]);
  expect(draft.lines.map((line) => line.quantity)).toEqual(["2", "1", "1", "1"]);
});

it.each(["api", "revision", "changed-draft", "busy", "locked", "bill", "visit"] as const)(
  "an open Move to refuses a stale %s + New course choice",
  async (change) => {
    const { el, draft } = await open();
    const choice = await openMoveTo(el, 1);
    expect(choice).not.toBeNull();
    if (change === "api") el.api = {} as TillTableOrderScreen["api"];
    if (change === "revision") el.currentOrders = { ...current(), revision: 8 };
    if (change === "changed-draft") draft.setLineQuantity(0, "3");
    if (change === "busy") el.busy = true;
    if (change === "locked") draft.lockEdits();
    if (change === "bill") el.orderId = "other";
    if (change === "visit") el.serviceVisit++;
    choice.click();
    expect(draft.lines[1]!.place).toEqual({ kind: "new", slot: 1 });
    expect(draft.lines[2]!.place).toEqual({ kind: "new", slot: 2 });
  },
);

it("an identical service refresh leaves an open Move to usable", async () => {
  const { el, draft } = await open();
  const choice = await openMoveTo(el, 2);
  el.currentOrders = structuredClone(current());
  el.groups = structuredClone(groups);
  await el.updateComplete;
  expect(choice.isConnected).toBe(true);
  await userEvent.click(choice);
  expect(draft.lines[2]!.place).toEqual({ kind: "new", slot: 3 });
});

it("a row can be dropped back into Fire now", async () => {
  const { el, draft } = await open();
  await drop(el, grip(el, 1), q(el, '[data-draft-group="fire"] [data-draft-group-name]'));
  expect(draft.lines[1]!.place).toEqual({ kind: "fire" });
  expect(draft.lines[2]!.place).toEqual({ kind: "new", slot: 2 });
});

it("a drop on another mounted table cannot move this bill's draft", async () => {
  const { el, draft } = await open();
  const other = await open();
  other.el.style.position = "fixed";
  other.el.style.inset = "0 auto auto 0";
  other.el.style.width = "500px";
  other.el.style.zIndex = "10";
  await resized(other.el);
  await showView(other.el, "order", { ifShown: true });
  await drop(el, grip(el, 0), q(other.el, '[data-draft-group="new:2"] [data-draft-group-name]'));
  expect(draft.lines[0]!.place).toEqual({ kind: "fire" });
  expect(other.draft.lines[0]!.place).toEqual({ kind: "fire" });
});

/** Side by side, the order's own pane, 220 px tall so the order scrolls in it. */
function shortOrderScroller(el: TillTableOrderScreen): HTMLElement {
  expect(el.wide).toBe(true);
  const pane = orderPane(el);
  pane.style.height = "220px";
  expect(pane.scrollHeight).toBeGreaterThan(pane.clientHeight);
  return pane;
}

it("a short swipe scrolls the nearest draft ancestor without selecting, opening or moving", async () => {
  const { el, draft } = await open();
  const scroller = shortOrderScroller(el);
  const target = box(el, 0);
  const at = point(target);
  pointer(target, "pointerdown", at);
  pointer(window, "pointermove", { x: at.x, y: at.y - 60 });
  pointer(window, "pointerup", { x: at.x, y: at.y - 60 });
  expect(scroller.scrollTop).toBeGreaterThan(0);
  expect(draft.lines[0]!.place).toEqual({ kind: "fire" });
  target.click();
  await el.updateComplete;
  expect(target.getAttribute("aria-checked")).toBe("false");
  await pressTick(box(el, 1));
  expect(box(el, 1).getAttribute("aria-checked")).toBe("true");
});

it.each(["busy", "sending", "locked"] as const)(
  "a short swipe still scrolls when the draft is %s",
  async (blocked) => {
    const { el, draft } = await open();
    const scroller = shortOrderScroller(el);
    const control = box(el, 0);
    const at = point(control);
    if (blocked === "busy") el.busy = true;
    if (blocked === "sending") draft.sending = true;
    if (blocked === "locked") draft.lockEdits();
    pointer(control, "pointerdown", at);
    pointer(window, "pointermove", { x: at.x, y: at.y - 60 });
    pointer(window, "pointerup", { x: at.x, y: at.y - 60 });
    expect(scroller.scrollTop).toBeGreaterThan(0);
    expect(draft.lines[0]!.place).toEqual({ kind: "fire" });
  },
);

it("a grip drag into another new group changes only that row's saved place", async () => {
  const { el, draft } = await open();
  await drop(el, grip(el, 0), q(el, '[data-draft-group="new:2"] [data-draft-group-name]'));
  expect(places(draft)).toEqual([
    { kind: "new", slot: 2 },
    { kind: "new", slot: 1 },
    { kind: "new", slot: 2 },
    { kind: "join", groupId: "g3" },
  ]);
  expect(draft.lines.map((line) => line.quantity)).toEqual(["2", "1", "1", "1"]);
});

it("Move moves all ticked rows and keeps their identities", async () => {
  const { el, draft } = await open();
  const originals = [...draft.lines];
  await pressTick(box(el, 0));
  await pressTick(box(el, 1));
  await userEvent.click(q(el, "[data-selection-foot] [data-draft-move]"));
  await el.updateComplete;
  await userEvent.click(q(el, '[data-draft-move-to="join:g3"]'));
  await el.updateComplete;
  expect(places(draft)).toEqual([
    { kind: "join", groupId: "g3" },
    { kind: "join", groupId: "g3" },
    { kind: "new", slot: 2 },
    { kind: "join", groupId: "g3" },
  ]);
  expect(draft.lines.every((line, i) => line === originals[i])).toBe(true);
});

it("a tick starts selecting, which draws no grip; after Cancel a grip drag leaves the untouched row where it was", async () => {
  const { el, draft } = await open();
  await pressTick(box(el, 1));
  expect(el.shadowRoot!.querySelector('[data-draft-grip="0"]')).toBeNull();
  await cancelSelecting(el);
  await drop(el, grip(el, 0), q(el, '[data-draft-group="join:g3"] [data-draft-group-name]'));
  expect(draft.lines[0]!.place).toEqual({ kind: "join", groupId: "g3" });
  expect(draft.lines[1]!.place).toEqual({ kind: "new", slot: 1 });
});

it("while selecting, dragging row 0 from its start or its middle moves nothing and leaves row 1 ticked", async () => {
  const { el, draft } = await open();
  const originals = [...draft.lines];
  const before = places(draft);
  await pressTick(box(el, 1));
  const ticked = () =>
    [
      ...el.shadowRoot!.querySelectorAll<HTMLElement>('[data-draft-select][aria-checked="true"]'),
    ].map((tick) => Number(tick.dataset.draftSelect));
  expect(ticked()).toEqual([1]);
  const target = q(el, '[data-draft-group="join:g3"] [data-draft-group-name]');
  // Where the grip sits at rest, the row's start; then the row itself.
  for (const from of [q(el, '[slot="grip-0"]'), draftRow(el, 0)!]) {
    await drop(el, from, target);
    expect(places(draft)).toEqual(before);
    expect(draft.lines.every((line, index) => line === originals[index])).toBe(true);
    expect(ticked()).toEqual([1]);
  }
});

it("+ New course after a join keeps its held anchor on the new group", async () => {
  const { el, draft } = await open();
  draft.setLinePlaces([1], { kind: "new", slot: 1, beforeGroupId: "g3" });
  draft.setLinePlaces([2], { kind: "new", slot: 2, beforeGroupId: "g3" });
  await el.updateComplete;
  const handle = grip(el, 0);
  const start = point(handle);
  pointer(handle, "pointerdown", start);
  pointer(window, "pointermove", { x: start.x + 8, y: start.y });
  await el.updateComplete;
  const gap = q(el, "[data-draft-new-course]");
  expect(gap).not.toBeNull();
  gap.scrollIntoView({ block: "center" });
  const { x, y } = point(gap);
  expect(gap.contains(el.shadowRoot!.elementFromPoint(x, y))).toBe(true);
  pointer(window, "pointermove", { x, y });
  pointer(window, "pointerup", { x, y });
  await el.updateComplete;
  expect(draft.lines[0]!.place).toEqual({ kind: "new", slot: 3, afterGroupId: "g3" });
});

it("a course dropped on a sent held course stays where it was", async () => {
  const { el, draft } = await open();
  const panel = q(el, "till-sent-orders") as TillSentOrders;
  await panel.updateComplete;
  const before = places(draft);
  await drop(
    el,
    q(el, '[data-draft-course-grip="new:1"]'),
    panel.shadowRoot!.querySelector<HTMLElement>('[data-held-group="g4"] wt-course-heading')!,
  );
  expect(places(draft)).toEqual(before);
});

it("a second finger neither moves nor drops the row the first holds", async () => {
  const { el, draft } = await open();
  const at = point(q(el, '[data-draft-group="new:2"] [data-draft-group-name]'));
  pointer(grip(el, 0), "pointerdown", point(grip(el, 0)));
  pointer(window, "pointermove", at, 72);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-draft-lift]")).toBeNull();
  pointer(window, "pointermove", at);
  pointer(window, "pointerup", at, 72);
  expect(draft.lines[0]!.place).toEqual({ kind: "fire" });
  pointer(window, "pointerup", at);
  expect(draft.lines[0]!.place).toEqual({ kind: "new", slot: 2 });
});

it("a row dropped directly on a sent held group joins it without sending the draft", async () => {
  const { el, draft } = await open();
  const sends = vi.fn();
  el.addEventListener("submit-draft", sends);
  const panel = q(el, "till-sent-orders") as TillSentOrders;
  await panel.updateComplete;
  await drop(
    el,
    grip(el, 0),
    panel.shadowRoot!.querySelector<HTMLElement>('[data-held-group="g4"] wt-course-heading')!,
  );
  expect(places(draft)).toEqual([
    { kind: "join", groupId: "g4" },
    { kind: "new", slot: 1 },
    { kind: "new", slot: 2 },
    { kind: "join", groupId: "g3" },
  ]);
  expect(sends).not.toHaveBeenCalled();
});

it("a short native tap still selects once and never moves or opens details", async () => {
  const { el, draft } = await open();
  await pressTick(box(el, 0));
  expect(box(el, 0).getAttribute("aria-checked")).toBe("true");
  expect(draft.lines[0]!.place).toEqual({ kind: "fire" });
  for (const basket of el.shadowRoot!.querySelectorAll<TillBasket>("till-basket"))
    expect(basket.shadowRoot!.querySelector("till-modifier-picker")).toBeNull();
});

it.each(["cancel", "second-pointer", "escape", "outside", "short-pan"] as const)(
  "%s ends a row gesture without moving it or sending an order",
  async (end) => {
    const { el, draft } = await open();
    const sends = vi.fn();
    el.addEventListener("submit-draft", sends);
    const start = point(grip(el, 0));
    pointer(grip(el, 0), "pointerdown", start);
    pointer(window, "pointermove", { x: start.x + 8, y: start.y });
    if (end === "cancel") pointer(window, "pointercancel", start);
    if (end === "second-pointer") pointer(box(el, 0), "pointerdown", start, 72);
    if (end === "escape")
      el.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }),
      );
    const at =
      end === "outside"
        ? { x: -100, y: -100 }
        : point(q(el, '[data-draft-group="new:2"] [data-draft-group-name]'));
    if (end === "short-pan") {
      pointer(window, "pointercancel", start);
      pointer(box(el, 0), "pointerdown", start);
    }
    pointer(window, "pointermove", at);
    pointer(window, "pointerup", at);
    pointer(window, "pointerup", at, 72);
    expect(draft.lines[0]!.place).toEqual({ kind: "fire" });
    expect(sends).not.toHaveBeenCalled();
  },
);

it.each([
  "busy",
  "command",
  "lock",
  "sending",
  "api",
  "bill",
  "visit",
  "revision",
  "fired",
  "store",
  "line",
  "disconnected",
  "ownership",
  "bill-status",
  "unread",
  "party",
] as const)("a grip drag cannot apply after %s changes, before a render", async (change) => {
  const { el, draft } = await open();
  const target = point(q(el, '[data-draft-group="new:2"] [data-draft-group-name]'));
  pointer(grip(el, 0), "pointerdown", point(grip(el, 0)));
  pointer(window, "pointermove", target);
  if (change === "busy") el.busy = true;
  if (change === "command") el.groupCommandBusy = true;
  if (change === "lock") draft.lockEdits();
  if (change === "ownership") draft.ownershipLocked = true;
  if (change === "bill-status") draft.billStatus = "settled";
  if (change === "unread") el.currentOrdersUnread = true;
  if (change === "party") el.party = { ...switcherParty, id: "other" };
  if (change === "sending") draft.sending = true;
  if (change === "api") el.api = {} as TillTableOrderScreen["api"];
  if (change === "bill") el.orderId = "other";
  if (change === "visit") el.serviceVisit++;
  if (change === "revision") el.currentOrders = { ...current(), revision: 8 };
  if (change === "fired")
    el.groups = groups.map((g) => (g.id === "g3" ? { ...g, state: "fired" } : g));
  if (change === "store") el.draftStore = new DraftStore();
  if (change === "line") draft.setLineQuantity(0, "3");
  if (change === "disconnected") el.remove();
  pointer(window, "pointerup", target);
  expect(draft.lines[0]!.place).toEqual({ kind: "fire" });
});
