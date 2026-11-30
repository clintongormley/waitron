import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { DraftStore } from "../state/draft-sync.js";
import type { TillBasket } from "../widgets/basket.js";
import type { TillSentOrders } from "../widgets/sent-orders.js";
import { cleanupWidgets, touchContextMenu } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { current, groups, now } from "./till-table-order-screen.current-orders.test-helpers.js";
import {
  beer,
  flan,
  mount,
  orderPane,
  resized,
  showView,
} from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";

beforeEach(async () => {
  setLocale("en");
  await page.viewport(1280, 1800);
});
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
  setLocale("en");
});

async function open() {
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
  const { el, host } = await mount({ draftStore: draft, currentOrders: current(), groups, now });
  el.style.width = "1280px";
  await resized(el);
  for (const basket of el.shadowRoot!.querySelectorAll<TillBasket>("till-basket"))
    await basket.updateComplete;
  return { el, host, draft };
}
const q = (el: TillTableOrderScreen, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector)!;
const lead = (el: TillTableOrderScreen, index: number) => q(el, `[data-draft-select="${index}"]`);
function point(target: HTMLElement) {
  const box = target.getBoundingClientRect();
  expect(box.width).toBeGreaterThan(0);
  expect(box.height).toBeGreaterThan(0);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
function pointer(target: EventTarget, type: string, at: { x: number; y: number }, id = 71) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      cancelable: true,
      pointerId: id,
      pointerType: "touch",
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
      clientX: at.x,
      clientY: at.y,
    }),
  );
}
async function hold(target: HTMLElement) {
  const at = point(target);
  vi.useFakeTimers();
  pointer(target, "pointerdown", at);
  await vi.advanceTimersByTimeAsync(500);
  return at;
}
async function drop(el: TillTableOrderScreen, target: HTMLElement, destination: HTMLElement) {
  await hold(target);
  const at = point(destination);
  pointer(window, "pointermove", at);
  await el.updateComplete;
  pointer(window, "pointerup", at);
  vi.useRealTimers();
  await el.updateComplete;
}
const places = (draft: DraftStore) => draft.lines.map((line) => line.place);

it("Move creates a group after its joined held group beyond existing new slots", async () => {
  const { el, draft } = await open();
  const before = [...draft.lines];
  await userEvent.click(lead(el, 3));
  await el.updateComplete;
  await userEvent.click(q(el, "[data-draft-move]"));
  await el.updateComplete;
  await userEvent.click(q(el, '[data-draft-move-to="new"]'));
  await el.updateComplete;
  expect(places(draft)).toEqual([
    { kind: "fire" },
    { kind: "new", slot: 1 },
    { kind: "new", slot: 2 },
    { kind: "new", slot: 3, afterGroupId: "g3" },
  ]);
  expect(draft.lines.every((line, index) => line === before[index])).toBe(true);
  expect(draft.lines.map((line) => [line.product.name, line.quantity])).toEqual([
    ["Beer", "2"],
    ["Flan", "1"],
    ["Pie", "1"],
    ["Cake", "1"],
  ]);
});

it.each(['[data-draft-select="0"]', '[data-draft-drag-heading="new:1"]'])(
  "keeps the browser menu off the draft hold target %s",
  async (selector) => {
    const { el } = await open();
    expect(touchContextMenu(q(el, selector))).toBe(true);
  },
);

it("a held row shows that it is ready to drag before moving", async () => {
  const { el } = await open();
  const control = lead(el, 0);
  const at = await hold(control);
  await el.updateComplete;
  const basket = [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")].find((basket) =>
    basket.lineIndexes?.includes(0),
  )!;
  await basket.updateComplete;
  const row = basket.shadowRoot!.querySelector('[data-draft-row="0"]')!.closest(".entry")!;
  expect(row.hasAttribute("data-draft-dragging")).toBe(true);
  pointer(window, "pointercancel", at);
});

async function openMoveTo(el: TillTableOrderScreen, ...rows: number[]) {
  for (const row of rows) await userEvent.click(lead(el, row));
  await el.updateComplete;
  await userEvent.click(q(el, "[data-draft-move]"));
  await el.updateComplete;
  return q(el, '[data-draft-move-to="new"]');
}

it("Move to + New course by keyboard moves an entire group to the end with no change to quantities", async () => {
  const { el, draft } = await open();
  draft.setLinePlaces([0], { kind: "new", slot: 1 });
  await el.updateComplete;
  const choice = await openMoveTo(el, 0, 1);
  expect(choice).not.toBeNull();
  await (choice as HTMLElementTagNameMap["wt-button"]).updateComplete;
  choice.shadowRoot!.querySelector<HTMLButtonElement>("button")!.focus();
  await userEvent.keyboard("{Enter}");
  expect(places(draft)).toEqual([
    { kind: "new", slot: 3, afterGroupId: "g3" },
    { kind: "new", slot: 3, afterGroupId: "g3" },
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
  expect(draft.lines[2]!.place).toEqual({ kind: "new", slot: 3, afterGroupId: "g3" });
});

it("a row can be dropped back into Fire now", async () => {
  const { el, draft } = await open();
  await drop(el, lead(el, 1), q(el, '[data-draft-group="fire"] [data-draft-group-name]'));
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
  await drop(el, lead(el, 0), q(other.el, '[data-draft-group="new:2"] [data-draft-group-name]'));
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
  const target = lead(el, 0);
  const at = point(target);
  pointer(target, "pointerdown", at);
  pointer(window, "pointermove", { x: at.x, y: at.y - 60 });
  pointer(window, "pointerup", { x: at.x, y: at.y - 60 });
  expect(scroller.scrollTop).toBeGreaterThan(0);
  expect(draft.lines[0]!.place).toEqual({ kind: "fire" });
  target.click();
  await el.updateComplete;
  expect(target.getAttribute("aria-checked")).toBe("false");
  await userEvent.click(lead(el, 1));
  expect(lead(el, 1).getAttribute("aria-checked")).toBe("true");
});

it.each(["busy", "sending", "locked"] as const)(
  "a short swipe still scrolls when the draft is %s",
  async (blocked) => {
    const { el, draft } = await open();
    const scroller = shortOrderScroller(el);
    const control = lead(el, 0);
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

// Removing the hold/drop wiring leaves the original fire/new placement instead of the literal destination.
it("a held row moved into another new group changes only that row's saved place", async () => {
  const { el, draft } = await open();
  await drop(el, lead(el, 0), q(el, '[data-draft-group="new:2"] [data-draft-group-name]'));
  expect(places(draft)).toEqual([
    { kind: "new", slot: 2 },
    { kind: "new", slot: 1 },
    { kind: "new", slot: 2 },
    { kind: "join", groupId: "g3" },
  ]);
  expect(draft.lines.map((line) => line.quantity)).toEqual(["2", "1", "1", "1"]);
});

it("dragging a selected row moves all selected rows and keeps their identities", async () => {
  const { el, draft } = await open();
  const originals = [...draft.lines];
  await userEvent.click(lead(el, 0));
  await userEvent.click(lead(el, 1));
  await drop(el, lead(el, 0), q(el, '[data-draft-group="join:g3"] [data-draft-group-name]'));
  expect(places(draft)).toEqual([
    { kind: "join", groupId: "g3" },
    { kind: "join", groupId: "g3" },
    { kind: "new", slot: 2 },
    { kind: "join", groupId: "g3" },
  ]);
  expect(draft.lines.every((line, i) => line === originals[i])).toBe(true);
});

it("dragging an unselected row leaves the selected row where it was", async () => {
  const { el, draft } = await open();
  await userEvent.click(lead(el, 1));
  await drop(el, lead(el, 0), q(el, '[data-draft-group="join:g3"] [data-draft-group-name]'));
  expect(draft.lines[0]!.place).toEqual({ kind: "join", groupId: "g3" });
  expect(draft.lines[1]!.place).toEqual({ kind: "new", slot: 1 });
});

it("a group gap inserts a nonempty group there and shifts the later slots", async () => {
  const { el, draft } = await open();
  const gap = q(el, '[data-draft-gap="new:2"]');
  expect(gap).not.toBeNull();
  await drop(el, lead(el, 0), gap);
  expect(places(draft)).toEqual([
    { kind: "new", slot: 2 },
    { kind: "new", slot: 1 },
    { kind: "new", slot: 3 },
    { kind: "join", groupId: "g3" },
  ]);
});

it("a gap after a join preserves its held anchor on the new group", async () => {
  const { el, draft } = await open();
  const gap = q(el, '[data-draft-gap="end"]');
  expect(gap).not.toBeNull();
  gap.scrollIntoView({ block: "center" });
  const { x, y } = point(gap);
  expect(el.shadowRoot!.elementFromPoint(x, y)).toBe(gap);
  await drop(el, lead(el, 0), gap);
  expect(draft.lines[0]!.place).toEqual({ kind: "new", slot: 3, afterGroupId: "g3" });
});

it("holding a new heading and dropping after another reorders its entire slot", async () => {
  const { el, draft } = await open();
  const source = q(el, '[data-draft-group="new:1"] [data-draft-group-name]');
  const target = q(el, '[data-draft-group="new:2"] [data-draft-group-name]');
  await hold(source);
  const box = target.getBoundingClientRect();
  const at = { x: box.x + box.width / 2, y: box.bottom - 2 };
  pointer(window, "pointermove", at);
  pointer(window, "pointerup", at);
  vi.useRealTimers();
  await el.updateComplete;
  expect(draft.lines[1]!.place).toEqual({ kind: "new", slot: 2 });
  expect(draft.lines[2]!.place).toEqual({ kind: "new", slot: 1 });
  expect(draft.lines[0]!.place).toEqual({ kind: "fire" });
});

it.each(["first", "last"] as const)(
  "a new heading dropped on the %s gap moves its whole group without empty slots",
  async (destination) => {
    const { el, draft } = await open();
    draft.setLinePlaces([0], { kind: "new", slot: destination === "first" ? 2 : 1 });
    await el.updateComplete;
    const source = destination === "first" ? "new:2" : "new:1";
    const gap = destination === "first" ? "new:1" : "end";
    // The sent rows above can push the end gap under the sticky draft bar: bring it into view,
    // as staff would, and drop only where it is the element hit.
    const target = q(el, `[data-draft-gap="${gap}"]`);
    target.scrollIntoView({ block: "center" });
    const { x, y } = point(target);
    expect(el.shadowRoot!.elementFromPoint(x, y)).toBe(target);
    await drop(el, q(el, `[data-draft-group="${source}"] [data-draft-group-name]`), target);
    expect(places(draft)).toEqual([
      { kind: "new", slot: destination === "first" ? 1 : 2 },
      { kind: "new", slot: 2 },
      { kind: "new", slot: 1 },
      { kind: "join", groupId: "g3" },
    ]);
    expect(draft.lines.map((line) => line.quantity)).toEqual(["2", "1", "1", "1"]);
  },
);

it("a row dropped on the first gap inserts before the first held group when Fire now is empty", async () => {
  const { el, draft } = await open();
  draft.setLinePlaces([0], { kind: "new", slot: 2 });
  await el.updateComplete;
  await drop(el, lead(el, 3), q(el, '[data-draft-gap="new:1"]'));
  expect(places(draft)).toEqual([
    { kind: "new", slot: 3 },
    { kind: "new", slot: 2 },
    { kind: "new", slot: 3 },
    { kind: "new", slot: 1 },
  ]);
  expect(draft.lines.map((line) => line.quantity)).toEqual(["2", "1", "1", "1"]);
});

it("a row dropped directly on a sent held group joins it without sending the draft", async () => {
  const { el, draft } = await open();
  const sends = vi.fn();
  el.addEventListener("submit-draft", sends);
  const panel = q(el, "till-sent-orders") as TillSentOrders;
  await panel.updateComplete;
  await drop(
    el,
    lead(el, 0),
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

it("a stationary hold opens the existing line editor and does not select or move it", async () => {
  const { el, draft } = await open();
  const target = lead(el, 0);
  const at = await hold(target);
  pointer(window, "pointerup", at);
  vi.useRealTimers();
  await el.updateComplete;
  const basket = [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")].find((basket) =>
    basket.lineIndexes?.includes(0),
  )!;
  await basket.updateComplete;
  const picker = basket.shadowRoot!.querySelector<HTMLElement>("till-modifier-picker")!;
  expect(picker).not.toBeNull();
  await (picker as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(picker.shadowRoot!.querySelector("wt-top-bar")!.heading).toBe("Beer");
  target.click();
  await el.updateComplete;
  expect(target.getAttribute("aria-checked")).toBe("false");
  expect(draft.lines[0]!.place).toEqual({ kind: "fire" });
});

it("a short native tap still selects once and never moves or opens details", async () => {
  const { el, draft } = await open();
  await userEvent.click(lead(el, 0));
  expect(lead(el, 0).getAttribute("aria-checked")).toBe("true");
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
    const start = await hold(lead(el, 0));
    if (end === "cancel") pointer(window, "pointercancel", start);
    if (end === "second-pointer") pointer(lead(el, 0), "pointerdown", start, 72);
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
      pointer(lead(el, 0), "pointerdown", start);
    }
    pointer(window, "pointermove", at);
    pointer(window, "pointerup", at);
    pointer(window, "pointerup", at, 72);
    vi.useRealTimers();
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
] as const)("a held drag cannot apply after %s changes, before a render", async (change) => {
  const { el, draft } = await open();
  const target = point(q(el, '[data-draft-group="new:2"] [data-draft-group-name]'));
  await hold(lead(el, 0));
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
  vi.useRealTimers();
  expect(draft.lines[0]!.place).toEqual({ kind: "fire" });
});
