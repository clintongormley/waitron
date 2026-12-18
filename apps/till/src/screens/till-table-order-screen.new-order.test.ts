import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { OrderGroup } from "../api/kitchen-api.js";
import type { WtButton, WtStepSheet } from "@waitron/ui";
import { DraftStore } from "../state/draft-sync.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { galicianOrderEntry } from "../i18n/strings/order-gl.js";
import type { TillBasket } from "../widgets/basket.js";
import {
  cleanupWidgets,
  tokenColour,
  pressTick,
  focusTick,
  resizeTestWindow,
} from "../widgets/test-helpers.js";
import {
  beer,
  flan,
  mount,
  resized,
  rows,
  showView,
  store,
  tap,
} from "./till-table-order-screen.test-helpers.js";
import { point, pointer } from "./till-table-order-screen.drag.test-helpers.js";
import { moveChoiceText } from "./draft-move.test-helpers.js";
import type { SubmitDraftDetail, TillTableOrderScreen } from "./till-table-order-screen.js";
import { pastEarlyPress, usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

const held = (id: string, position: number, displayNumber: number): OrderGroup => ({
  id,
  position,
  displayNumber,
  numberPartyId: "party",
  state: "held",
  firedAt: null,
  remindAt: null,
  lineIds: [],
  courseIds: ["mains"],
  summary: "Sent steak",
});
const courses = [
  { id: "mains", name: "Mains", displayOrder: 1, fireNowZoneIds: [] },
  { id: "dessert", name: "Desserts", displayOrder: 2, fireNowZoneIds: [] },
];
const dish = (name: string, courseId: string | null = null) => ({
  ...beer,
  id: name,
  menuItemId: `offer-${name}`,
  name,
  courseId,
});
const root = (el: TillTableOrderScreen) => el.shadowRoot!;
const group = (el: TillTableOrderScreen, key: string) =>
  root(el).querySelector<HTMLElement>(`[data-draft-group="${key}"]`);
const rowTicks = (el: TillTableOrderScreen, key: string) => [
  ...group(el, key)!.querySelectorAll<HTMLButtonElement>("[data-draft-select]"),
];
const ticked = (el: TillTableOrderScreen, key: string) =>
  rowTicks(el, key).map((box) => box.getAttribute("aria-checked"));
async function tickGroup(el: TillTableOrderScreen, key: string) {
  for (const box of rowTicks(el, key)) await pressTick(box);
  await el.updateComplete;
}
const move = (el: TillTableOrderScreen) => root(el).querySelector<WtButton>("[data-draft-move]");
async function chooseMove(el: TillTableOrderScreen, key: string) {
  await userEvent.click(move(el)!);
  await el.updateComplete;
  await userEvent.click(root(el).querySelector<WtButton>(`[data-draft-move-to="${key}"]`)!);
  await el.updateComplete;
}

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

describe("New order: stored placement and selection", () => {
  it.each(["locked", "sending", "command"])(
    "ignores a retained row tick while %s, then allows a fresh selection",
    async (state) => {
      const { el } = await mount();
      const draft = store(el);
      draft.addProduct(beer, "1");
      await el.updateComplete;
      await showView(el, "order", { scripted: true });
      const retained = rowTicks(el, "fire")[0]!;
      let release: (() => void) | undefined;
      if (state === "locked") release = draft.lockEdits();
      else if (state === "sending") draft.sending = true;
      else el.groupCommandBusy = true;
      retained.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
      if (state === "locked") release!();
      else if (state === "sending") draft.sending = false;
      else el.groupCommandBusy = false;
      await el.updateComplete;
      expect(ticked(el, "fire")).toEqual(["false"]);
      await tickGroup(el, "fire");
      expect(ticked(el, "fire")).toEqual(["true"]);
      expect(root(el).querySelectorAll('[data-draft-select][aria-checked="true"]')).toHaveLength(1);
    },
  );
  it("names courses in firing order and sorts dishes inside their stored places", async () => {
    const { el } = await mount({ courses, groups: [held("held", 1, 7)] });
    const draft = store(el);
    draft.addProduct(dish("Zebra", "mains"), "1");
    draft.addProduct(dish("Apple", "mains"), "1");
    draft.addProduct(flan, "1");
    draft.addProduct(dish("Joined dish"), "1");
    draft.setLinePlaces([0, 1], { kind: "new", slot: 2 });
    draft.setLinePlaces([2], { kind: "fire" });
    draft.setLinePlaces([3], { kind: "join", groupId: "held" });
    await el.updateComplete;

    expect(
      [...root(el).querySelectorAll("[data-draft-group]")].map((part) =>
        part.getAttribute("data-draft-group"),
      ),
    ).toEqual(["fire", "join:held", "new:2"]);
    expect(
      [...root(el).querySelectorAll("[data-draft-group-name]")].map((name) =>
        name.textContent!.replace(/\s+/g, " ").trim(),
      ),
    ).toEqual(["No course", "No course · Joins Mains", "Mains"]);
    expect(
      [...group(el, "new:2")!.querySelectorAll("[data-draft-select]")].map((row) =>
        row.getAttribute("data-draft-select"),
      ),
    ).toEqual(["1", "0"]);
    expect(group(el, "new:2")!.querySelector(".draft-section-name")).toBeNull();
    expect(group(el, "join:held")!.textContent).not.toContain("Sent steak");
    expect(draft.lines.map((line) => line.product.name)).toEqual([
      "Zebra",
      "Apple",
      "Flan",
      "Joined dish",
    ]);
  });

  it("gives a mixed group one heading naming its courses, with no course sub-headings", async () => {
    const { el } = await mount({ courses });
    const draft = store(el);
    draft.addProduct({ ...flan, courseId: "dessert" }, "1");
    draft.addProduct({ ...beer, courseId: "mains" }, "1");
    draft.addProduct(dish("Bread"), "1");
    draft.setLinePlaces([0, 1, 2], { kind: "new", slot: 1 });
    await el.updateComplete;

    const part = group(el, "new:1");
    expect(part).not.toBeNull();
    expect(
      [...part!.querySelectorAll("wt-course-heading, h3, h4")].map((heading) =>
        heading.textContent!.trim(),
      ),
    ).toEqual(["Mains + No course + Desserts"]);
    expect(
      part!.querySelectorAll(".draft-section-name, [data-draft-group-name] button"),
    ).toHaveLength(0);
    expect(
      [...part!.querySelectorAll("[data-draft-select]")].map((row) =>
        row.getAttribute("data-draft-select"),
      ),
    ).toEqual(["2", "1", "0"]);
  });

  it("ticks a group's rows one by one, leaving other groups' rows unticked", async () => {
    const { el } = await mount({ courses, groups: [held("held", 1, 7)] });
    const draft = store(el);
    draft.addProduct(beer, "1");
    draft.addProduct(flan, "1");
    draft.addProduct(dish("Other"), "1");
    draft.setLinePlaces([0, 1], { kind: "new", slot: 1 });
    draft.setLinePlaces([2], { kind: "join", groupId: "held" });
    await el.updateComplete;

    expect(rowTicks(el, "new:1")).toHaveLength(2);
    await showView(el, "order", { scripted: true });
    await tickGroup(el, "new:1");
    expect(ticked(el, "new:1")).toEqual(["true", "true"]);
    expect(
      [...root(el).querySelectorAll('[data-draft-select][aria-checked="true"]')].map((row) =>
        row.getAttribute("data-draft-select"),
      ),
    ).toEqual(["0", "1"]);
    expect(ticked(el, "join:held")).toEqual(["false"]);

    await pressTick(root(el).querySelector<HTMLButtonElement>('[data-draft-select="0"]')!);
    await el.updateComplete;
    expect(ticked(el, "new:1")).toEqual(["false", "true"]);
    await pressTick(root(el).querySelector<HTMLButtonElement>('[data-draft-select="0"]')!);
    await el.updateComplete;
    expect(ticked(el, "new:1")).toEqual(["true", "true"]);
    await tickGroup(el, "new:1");
    expect(root(el).querySelectorAll('[data-draft-select][aria-checked="true"]')).toHaveLength(0);
  });

  it("removes unsent selection when the bill becomes read-only, keeping its arrangement visible", async () => {
    const { el } = await mount();
    const draft = store(el);
    draft.addProduct(beer, "1");
    await el.updateComplete;
    expect(rowTicks(el, "fire")).toHaveLength(1);
    await showView(el, "order", { scripted: true });
    await tickGroup(el, "fire");
    draft.lockEdits();
    await el.updateComplete;

    expect(group(el, "fire")).not.toBeNull();
    expect(group(el, "fire")!.querySelector("[data-draft-group-name]")!.textContent!.trim()).toBe(
      "No course",
    );
    expect(root(el).querySelectorAll("[data-draft-select]")).toHaveLength(0);
    const basket = group(el, "fire")!.querySelector<TillBasket>("till-basket")!;
    await basket.updateComplete;
    expect(basket.shadowRoot!.querySelector('[data-draft-row="0"]')!.textContent).toContain("Beer");
  });

  it("hides Move until selected, and offers Fire now, every new slot, held targets and a new course", async () => {
    const { el } = await mount({ groups: [held("later", 3, 4), held("first", 1, 7)] });
    const draft = store(el);
    draft.addProduct(beer, "1");
    draft.addProduct(flan, "1");
    draft.setLinePlaces([1], { kind: "new", slot: 2 });
    await el.updateComplete;
    expect(move(el)).toBeNull();
    await showView(el, "order", { scripted: true });
    await tickGroup(el, "fire");
    await el.updateComplete;
    expect(move(el)!.disabled).toBe(false);
    await userEvent.click(move(el)!);
    await el.updateComplete;
    expect(
      [...root(el).querySelectorAll("[data-draft-move-to]")].map((choice) =>
        choice.getAttribute("data-draft-move-to"),
      ),
    ).toEqual(["fire", "new:2", "join:first", "join:later", "new"]);
    expect(moveChoiceText(root(el).querySelector('[data-draft-move-to="join:first"]')!)).toContain(
      "Joins Group 7",
    );
    expect(moveChoiceText(root(el).querySelector('[data-draft-move-to="new"]')!)).toBe(
      "New course",
    );
  });

  it("moves exactly the selected rows into an existing slot, retains its held anchor and clears no other placement", async () => {
    const { el } = await mount({ groups: [held("held", 1, 7)] });
    const draft = store(el);
    draft.addProduct(beer, "1");
    draft.addProduct(flan, "1");
    draft.addProduct(dish("Other"), "1");
    draft.setLinePlaces([1], { kind: "new", slot: 2, afterGroupId: "held" });
    draft.setLinePlaces([2], { kind: "join", groupId: "held" });
    await el.updateComplete;
    await showView(el, "order", { scripted: true });
    await tickGroup(el, "fire");
    await chooseMove(el, "new:2");
    expect(draft.lines.map((line) => line.place)).toEqual([
      { kind: "new", slot: 2, afterGroupId: "held" },
      { kind: "new", slot: 2, afterGroupId: "held" },
      { kind: "join", groupId: "held" },
    ]);
    expect(root(el).querySelector<WtStepSheet>("[data-draft-move-sheet]")!.open).toBe(false);
  });

  it("puts the selection in a new slot after every other slot, leaving the other slots in place", async () => {
    const { el } = await mount();
    const draft = store(el);
    for (const name of ["A", "B", "C", "D"]) draft.addProduct(dish(name), "1");
    draft.setLinePlaces([0], { kind: "new", slot: 1 });
    draft.setLinePlaces([1, 2], { kind: "new", slot: 3 });
    draft.setLinePlaces([3], { kind: "new", slot: 4 });
    await el.updateComplete;
    await showView(el, "order", { scripted: true });
    await pressTick(root(el).querySelector<HTMLButtonElement>('[data-draft-select="0"]')!);
    await pressTick(root(el).querySelector<HTMLButtonElement>('[data-draft-select="1"]')!);
    await chooseMove(el, "new");
    expect(draft.lines.map((line) => line.place)).toEqual([
      { kind: "new", slot: 5 },
      { kind: "new", slot: 5 },
      { kind: "new", slot: 3 },
      { kind: "new", slot: 4 },
    ]);
  });

  it("puts a new course at the end of firing order when an unanchored course follows the joins", async () => {
    const { el } = await mount({ groups: [held("first", 1, 7), held("later", 2, 8)] });
    const draft = store(el);
    for (const name of ["A", "B", "C"]) draft.addProduct(dish(name), "1");
    draft.setLinePlaces([0], { kind: "new", slot: 3, afterGroupId: "later" });
    draft.setLinePlaces([1], { kind: "join", groupId: "first" });
    draft.setLinePlaces([2], { kind: "new", slot: 4 });
    await el.updateComplete;
    await showView(el, "order", { scripted: true });
    await tickGroup(el, "new:3");
    await tickGroup(el, "join:first");
    await chooseMove(el, "new");
    expect(draft.lines.map((line) => line.place)).toEqual([
      { kind: "new", slot: 5 },
      { kind: "new", slot: 5 },
      { kind: "new", slot: 4 },
    ]);
  });

  it("refuses a move from an open chooser after the bill loses editing authority", async () => {
    const { el } = await mount();
    const draft = store(el);
    draft.addProduct(beer, "1");
    await el.updateComplete;
    expect(move(el)).toBeNull();
    await showView(el, "order", { scripted: true });
    await tickGroup(el, "fire");
    await userEvent.click(move(el)!);
    await el.updateComplete;
    const oldChoice = root(el).querySelector<WtButton>('[data-draft-move-to="new"]')!;
    draft.lockEdits();
    await el.updateComplete;
    oldChoice.click();
    await el.updateComplete;
    expect(draft.lines[0]!.place).toBeUndefined();
    expect(root(el).querySelector<WtStepSheet>("[data-draft-move-sheet]")!.open).toBe(false);
  });

  it("keeps the origin label on joins whose permanent number collides after tables join", async () => {
    const { el } = await mount({
      groups: [{ ...held("held", 1, 7), numberPartyLabel: "Table 4" }],
    });
    const draft = store(el);
    draft.addProduct(beer, "1");
    draft.setLinePlaces([0], { kind: "join", groupId: "held" });
    await el.updateComplete;
    const heading = group(el, "join:held")!.querySelector("wt-course-heading")!;
    expect(heading.textContent!.replace(/\s+/g, " ").trim()).toBe(
      "No course · Joins Group 7 · Table 4",
    );
    await heading.updateComplete;
    expect(heading.shadowRoot!.querySelector('wt-lozenge[part="mark"]')?.textContent?.trim()).toBe(
      "Held · fire later",
    );
  });

  it("moves to a held group, then to Fire now, leaving the other row's stored place intact", async () => {
    const { el } = await mount({ groups: [held("held", 1, 7)] });
    const draft = store(el);
    draft.addProduct(beer, "1");
    draft.addProduct(flan, "1");
    draft.setLinePlaces([1], { kind: "new", slot: 2 });
    await el.updateComplete;
    await showView(el, "order", { scripted: true });
    await tickGroup(el, "fire");
    await chooseMove(el, "join:held");
    expect(draft.lines.map((line) => line.place)).toEqual([
      { kind: "join", groupId: "held" },
      { kind: "new", slot: 2 },
    ]);
    // Move ends selecting, so the moved row is ticked again.
    expect(move(el)).toBeNull();
    await tickGroup(el, "join:held");
    await chooseMove(el, "fire");
    expect(draft.lines.map((line) => line.place)).toEqual([
      { kind: "fire" },
      { kind: "new", slot: 2 },
    ]);
  });

  it("puts a held source's rows in a new course after every other slot at that anchor", async () => {
    const { el } = await mount({ groups: [held("held", 1, 7)] });
    const draft = store(el);
    draft.addProduct(beer, "1");
    draft.addProduct(flan, "1");
    draft.setLinePlaces([0], { kind: "join", groupId: "held" });
    draft.setLinePlaces([1], { kind: "new", slot: 2, afterGroupId: "held" });
    await el.updateComplete;
    await showView(el, "order", { scripted: true });
    await tickGroup(el, "join:held");
    await chooseMove(el, "new");
    expect(draft.lines.map((line) => line.place)).toEqual([
      { kind: "new", slot: 3, afterGroupId: "held" },
      { kind: "new", slot: 2, afterGroupId: "held" },
    ]);
  });

  it("ignores a captured held target after that group fires while the chooser is open", async () => {
    const { el } = await mount({ groups: [held("held", 1, 7)] });
    const draft = store(el);
    draft.addProduct(beer, "1");
    await el.updateComplete;
    await showView(el, "order", { scripted: true });
    await tickGroup(el, "fire");
    await userEvent.click(move(el)!);
    await el.updateComplete;
    const oldChoice = root(el).querySelector<WtButton>('[data-draft-move-to="join:held"]')!;
    el.groups = [{ ...held("held", 1, 7), state: "fired" }];
    await el.updateComplete;
    oldChoice.click();
    await el.updateComplete;
    expect(draft.lines[0]!.place).toBeUndefined();
  });

  it("closes the old chooser and drops the old selection when switching away and back to a bill", async () => {
    const { el } = await mount();
    const draft = store(el);
    draft.addProduct(beer, "1");
    await el.updateComplete;
    await showView(el, "order", { scripted: true });
    await tickGroup(el, "fire");
    await userEvent.click(move(el)!);
    await el.updateComplete;
    const oldChoice = root(el).querySelector<WtButton>('[data-draft-move-to="new"]')!;
    const other = new DraftStore();
    other.addProduct(flan, "1");
    el.draftStore = other;
    await el.updateComplete;
    oldChoice.click();
    await el.updateComplete;
    expect(draft.lines[0]!.place).toBeUndefined();
    expect(other.lines[0]!.place).toBeUndefined();
    expect(root(el).querySelector<WtStepSheet>("[data-draft-move-sheet]")!.open).toBe(false);

    el.draftStore = draft;
    await el.updateComplete;
    expect(ticked(el, "fire")).toEqual(["false"]);
    expect(move(el)).toBeNull();
  });

  it("ignores a captured new-slot choice after that slot has emptied", async () => {
    const { el } = await mount();
    const draft = store(el);
    draft.addProduct(beer, "1");
    draft.addProduct(flan, "1");
    draft.setLinePlaces([1], { kind: "new", slot: 2 });
    await el.updateComplete;
    await showView(el, "order", { scripted: true });
    await tickGroup(el, "fire");
    await userEvent.click(move(el)!);
    await el.updateComplete;
    const oldChoice = root(el).querySelector<WtButton>('[data-draft-move-to="new:2"]')!;
    draft.removeLine(1);
    await el.updateComplete;
    oldChoice.click();
    await el.updateComplete;
    expect(draft.lines[0]!.place).toBeUndefined();
    expect(group(el, "new:2")).toBeNull();
  });

  it("keeps the chooser closed after a sending interval, even before native close is reported", async () => {
    const { el } = await mount();
    const draft = store(el);
    draft.addProduct(beer, "1");
    await el.updateComplete;
    await showView(el, "order", { scripted: true });
    await tickGroup(el, "fire");
    await userEvent.click(move(el)!);
    await el.updateComplete;
    draft.sending = true;
    await el.updateComplete;
    draft.sending = false;
    await el.updateComplete;
    expect(root(el).querySelector<WtStepSheet>("[data-draft-move-sheet]")!.open).toBe(false);
    expect(draft.lines[0]!.place).toBeUndefined();
    expect(ticked(el, "fire")).toEqual(["true"]);
  });
});

describe("New order: compact rows", () => {
  beforeEach(async () => {
    await page.viewport(1280, 1800);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function wide(over: Parameters<typeof mount>[0] = {}) {
    const mounted = await mount(over);
    await resizeTestWindow(1280);
    mounted.el.style.width = "1280px";
    await resized(mounted.el);
    return mounted;
  }
  const basketOf = (el: TillTableOrderScreen, index: number) =>
    [...root(el).querySelectorAll<TillBasket>("till-basket")].find((basket) =>
      basket.lineIndexes?.includes(index),
    )!;
  async function rowOf(el: TillTableOrderScreen, index: number) {
    await el.updateComplete;
    const basket = basketOf(el, index);
    await basket.updateComplete;
    return basket.shadowRoot!.querySelector<HTMLButtonElement>(`[data-draft-row="${index}"]`)!;
  }
  const pickerOf = (el: TillTableOrderScreen, index: number) =>
    basketOf(el, index).shadowRoot!.querySelector("till-modifier-picker");
  function point(target: HTMLElement) {
    const box = target.getBoundingClientRect();
    expect(box.width).toBeGreaterThan(0);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  function pointer(target: EventTarget, type: string, at: { x: number; y: number }) {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        composed: true,
        cancelable: true,
        pointerId: 72,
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

  it("adds a second tap on one dish to its row, which reads 2", async () => {
    const { el } = await wide();
    await tap(el, "Beer");
    await tap(el, "Beer");
    expect(rows(el)).toEqual(["Beer ×2"]);
    const row = await rowOf(el, 0);
    expect(row.querySelector(".row-name")!.textContent!.trim()).toBe("Beer\u00a0×\u00a02");
    expect(
      [...root(el).querySelectorAll<TillBasket>("till-basket")].flatMap((basket) => [
        ...basket.shadowRoot!.querySelectorAll("[data-draft-row]"),
      ]),
    ).toHaveLength(1);
  });

  it("opens the dish in place on a tap on its row, and its details once through Options", async () => {
    const { el } = await wide();
    store(el).addProduct(beer, "1");
    const row = await rowOf(el, 0);
    const open = vi.spyOn(basketOf(el, 0), "openLineDetails");
    await userEvent.click(row);
    await basketOf(el, 0).updateComplete;
    expect(open).not.toHaveBeenCalled();
    expect(pickerOf(el, 0)).toBeNull();
    expect(row.getAttribute("aria-expanded")).toBe("true");
    const options = root(el).querySelector<HTMLElement>(
      '[data-draft-open="0"] [data-draft-open-options]',
    )!;
    await userEvent.click(options);
    await basketOf(el, 0).updateComplete;
    expect(open).toHaveBeenCalledTimes(1);
    expect(pickerOf(el, 0)).not.toBeNull();
  });

  it("does nothing on a row while the order is sending", async () => {
    const { el } = await wide();
    const draft = store(el);
    draft.addProduct(beer, "1");
    draft.sending = true;
    const row = await rowOf(el, 0);
    expect(row.disabled).toBe(true);
    row.click();
    await basketOf(el, 0).updateComplete;
    expect(pickerOf(el, 0)).toBeNull();
  });

  it("ticks and unticks the selection box, drawn as the selecting checkbox", async () => {
    const { el } = await wide();
    store(el).addProduct(beer, "1");
    await rowOf(el, 0);
    const select = root(el).querySelector<HTMLButtonElement>('[data-draft-select="0"]')!;
    expect(select.slot).toBe("grip-0");
    await focusTick(select);
    expect(select.classList.contains("draft-row-select")).toBe(true);
    expect(select.getAttribute("aria-label")).toBe("Select · Beer");
    expect(select.textContent!.trim()).toBe("");
    const box = select.querySelector<HTMLElement>(".draft-select-box")!;
    const look = getComputedStyle(box);
    const unticked = look.backgroundColor;
    expect([look.width, look.height, look.borderTopWidth, look.borderTopLeftRadius]).toEqual([
      "24px",
      "24px",
      "2px",
      "6px",
    ]);
    const target = select.getBoundingClientRect();
    expect([target.width, target.height].every((side) => side >= 44)).toBe(true);
    const drawn = box.getBoundingClientRect();
    expect(drawn.left - target.left).toBeCloseTo(target.right - drawn.right, 0);
    expect(drawn.top - target.top).toBeCloseTo(target.bottom - drawn.bottom, 0);
    expect(box.hasAttribute("data-ticked")).toBe(false);
    expect(box.querySelector('wt-icon[name="check"]')).toBeNull();

    await pressTick(select);
    await el.updateComplete;
    expect(select.getAttribute("aria-checked")).toBe("true");
    const ticked = select.querySelector<HTMLElement>(".draft-select-box")!;
    expect(ticked.hasAttribute("data-ticked")).toBe(true);
    expect(ticked.querySelector('wt-icon[name="check"]')).not.toBeNull();
    expect(getComputedStyle(ticked).backgroundColor).not.toBe(unticked);

    await userEvent.click(select);
    await el.updateComplete;
    expect(select.getAttribute("aria-checked")).toBe("false");
    expect(select.querySelector(".draft-select-box")!.hasAttribute("data-ticked")).toBe(false);
  });

  it("names each selection box by its dish's quantity and note, so two rows of one dish differ", async () => {
    const draft = new DraftStore();
    draft.loadFrom("draft", [
      { product: beer, quantity: "1", place: { kind: "fire" } },
      { product: beer, quantity: "2", place: { kind: "new", slot: 1 } },
      {
        product: beer,
        quantity: "2",
        place: { kind: "new", slot: 2 },
        extras: [
          { listId: "side", productId: "cheese", name: "Cheese", price: "1.00", quantity: 2 },
        ],
        note: "No ice",
      },
    ]);
    const { el } = await wide({ draftStore: draft });
    await rowOf(el, 2);
    const names = [...root(el).querySelectorAll("[data-draft-select]")].map((box) =>
      box.getAttribute("aria-label"),
    );
    expect(names).toEqual([
      "Select · Beer",
      "Select · Beer\u00a0×\u00a02",
      "Select · Beer\u00a0×\u00a02 · Cheese\u00a0×\u00a02 · No ice",
    ]);
  });

  it("a held row is ticked and light blue, not its selection box outlined; the grip still moves it", async () => {
    const draft = new DraftStore();
    draft.loadFrom("draft", [
      { product: beer, quantity: "1", place: { kind: "fire" } },
      { product: flan, quantity: "1", place: { kind: "new", slot: 1 } },
    ]);
    const { el } = await wide({ draftStore: draft });
    const row = await rowOf(el, 1);
    const entry = row.closest<HTMLElement>(".entry")!;
    const select = root(el).querySelector<HTMLElement>('[data-draft-select="1"]')!;
    expect(getComputedStyle(entry).outlineStyle).toBe("none");
    const at = await hold(row);
    await el.updateComplete;
    await basketOf(el, 1).updateComplete;
    expect(select.getAttribute("aria-checked")).toBe("true");
    expect(getComputedStyle(entry).backgroundColor).toBe(
      tokenColour(root(el), "--wt-color-surface-lifted"),
    );
    expect(getComputedStyle(select).outlineStyle).toBe("none");
    pointer(window, "pointerup", at);
    vi.useRealTimers();
    row.click();
    await el.updateComplete;
    await basketOf(el, 1).updateComplete;
    expect(select.getAttribute("aria-checked")).toBe("true");
    expect(root(el).querySelector('[data-draft-grip="1"]')).toBeNull();
    await userEvent.click(
      root(el).querySelector("wt-selecting-header")!.shadowRoot!.querySelector("wt-button")!,
    );
    await el.updateComplete;
    await basketOf(el, 1).updateComplete;
    const grip = root(el).querySelector<HTMLElement>('[data-draft-grip="1"]')!;
    const to = point(group(el, "fire")!.querySelector<HTMLElement>("[data-draft-group-name]")!);
    pointer(grip, "pointerdown", point(grip));
    pointer(window, "pointermove", to);
    await el.updateComplete;
    pointer(window, "pointerup", to);
    await el.updateComplete;
    expect(draft.lines[1]!.place).toEqual({ kind: "fire" });
  });

  it.each(["locked", "sending", "in flight on its basket"] as const)(
    "opens no details on a tap that arrives once the order is %s, before it redraws",
    async (state) => {
      const { el } = await wide();
      const draft = store(el);
      draft.addProduct(beer, "1");
      const row = await rowOf(el, 0);
      const basket = basketOf(el, 0);
      const open = vi.spyOn(basket, "openLineDetails");
      if (state === "locked") draft.lockEdits();
      else if (state === "sending") draft.sending = true;
      else basket.orderInFlight = true;
      row.click();
      expect(open).not.toHaveBeenCalled();
    },
  );

  it("a row pressed and moved from the row itself is ticked and does not move, opening nothing", async () => {
    const draft = new DraftStore();
    draft.loadFrom("draft", [
      { product: beer, quantity: "1", place: { kind: "fire" } },
      { product: flan, quantity: "1", place: { kind: "new", slot: 1 } },
    ]);
    const { el } = await wide({ draftStore: draft });
    const row = await rowOf(el, 1);
    const open = vi.spyOn(basketOf(el, 1), "openLineDetails");
    await hold(row);
    const at = point(group(el, "fire")!.querySelector<HTMLElement>("[data-draft-group-name]")!);
    pointer(window, "pointermove", at);
    await el.updateComplete;
    pointer(window, "pointerup", at);
    row.click();
    vi.useRealTimers();
    await el.updateComplete;
    expect(draft.lines[1]!.place).toEqual({ kind: "new", slot: 1 });
    expect(root(el).querySelector('[data-draft-select="1"]')!.getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(open).not.toHaveBeenCalled();
  });

  it("ticks the row once on a long press that does not move, opening nothing", async () => {
    const { el } = await wide();
    store(el).addProduct(beer, "1");
    const row = await rowOf(el, 0);
    const open = vi.spyOn(basketOf(el, 0), "openLineDetails");
    const at = await hold(row);
    pointer(window, "pointerup", at);
    row.click();
    vi.useRealTimers();
    await basketOf(el, 0).updateComplete;
    expect(open).not.toHaveBeenCalled();
    expect(pickerOf(el, 0)).toBeNull();
    expect(root(el).querySelector('[data-draft-select="0"]')!.getAttribute("aria-checked")).toBe(
      "true",
    );
  });

  const remove = (el: TillTableOrderScreen) =>
    root(el).querySelector<WtButton>("[data-draft-remove]");
  async function selectRow(el: TillTableOrderScreen, index: number) {
    await rowOf(el, index);
    await pressTick(root(el).querySelector<HTMLElement>(`[data-draft-select="${index}"]`)!);
    await el.updateComplete;
  }

  it("removes every selected row with the selection foot's bin, and only those", async () => {
    const { el } = await wide();
    const draft = store(el);
    draft.addProduct(beer, "1");
    draft.addProduct(flan, "1");
    draft.addProduct(dish("Other"), "1");
    await selectRow(el, 0);
    await selectRow(el, 2);
    expect(remove(el)!.disabled).toBe(false);
    expect(remove(el)!.getAttribute("aria-label")).toBe("Remove 2");
    await userEvent.click(remove(el)!);
    await el.updateComplete;
    expect(draft.lines.map((line) => line.product.name)).toEqual(["Flan"]);
    expect(root(el).querySelectorAll('[data-draft-select][aria-checked="true"]')).toHaveLength(0);
    // Side by side the selection foot leaves with the last ticked row.
    expect(el.wide).toBe(true);
    expect(remove(el)).toBeNull();
  });

  it("draws no Remove side by side while no row is selected, and a ready one once one is", async () => {
    const { el } = await wide();
    const draft = store(el);
    draft.addProduct(beer, "1");
    await rowOf(el, 0);
    expect(el.wide).toBe(true);
    expect(remove(el)).toBeNull();
    expect(draft.lines).toHaveLength(1);
    await selectRow(el, 0);
    expect(remove(el)!.disabled).toBe(false);
    expect(remove(el)!.hasAttribute("data-selected-bin")).toBe(true);
    expect(remove(el)!.closest("[data-selection-foot]")).not.toBeNull();
  });

  it.each(["sending", "command"])("removes nothing while %s", async (state) => {
    const { el } = await wide();
    const draft = store(el);
    draft.addProduct(beer, "1");
    await selectRow(el, 0);
    const button = remove(el)!;
    if (state === "sending") draft.sending = true;
    else el.groupCommandBusy = true;
    await el.updateComplete;
    expect(button.disabled).toBe(true);
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(draft.lines).toHaveLength(1);
  });

  it.each(["locked", "sending", "command"])(
    "removes nothing on a click that arrives once %s starts, before the bar redraws",
    async (state) => {
      const { el } = await wide();
      const draft = store(el);
      draft.addProduct(beer, "1");
      await selectRow(el, 0);
      const button = remove(el)!;
      if (state === "locked") draft.lockEdits();
      else if (state === "sending") draft.sending = true;
      else el.groupCommandBusy = true;
      button.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
      expect(draft.lines).toHaveLength(1);
      await el.updateComplete;
      expect(root(el).activeElement).not.toBe(root(el).querySelector("#draft-title"));
    },
  );

  it.each([
    ["another dish remains", 2],
    ["the last dish goes", 1],
  ] as const)(
    "puts focus on the order's heading after Remove by keyboard when %s",
    async (_case, count) => {
      const { el } = await wide();
      const draft = store(el);
      draft.addProduct(beer, "1");
      if (count === 2) draft.addProduct(flan, "1");
      await selectRow(el, 0);
      const button = remove(el)!;
      await button.updateComplete;
      button.shadowRoot!.querySelector<HTMLButtonElement>("button")!.focus();
      await userEvent.keyboard("{Enter}");
      expect(draft.lines).toHaveLength(count - 1);
      await vi.waitFor(() =>
        expect(root(el).activeElement).toBe(root(el).querySelector("#draft-title")),
      );
    },
  );

  it("scrolls the last-added row into view", async () => {
    const { el } = await wide();
    await tap(el, "Beer");
    await rowOf(el, 0);
    const scrolled: Element[] = [];
    const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(function (
      this: HTMLElement,
    ) {
      scrolled.push(this);
    });
    try {
      await tap(el, "Flan");
      const row = await rowOf(el, 1);
      await vi.waitFor(() => expect(scrolled).toContain(row.closest(".entry")));
      expect(row.closest(".entry")!.hasAttribute("data-last-added")).toBe(true);
    } finally {
      scroll.mockRestore();
    }
  });
});

describe("New order: course headings", () => {
  const heading = (el: TillTableOrderScreen, key: string) =>
    group(el, key)!.querySelector<HTMLElementTagNameMap["wt-course-heading"]>(
      "wt-course-heading[data-draft-group-name]",
    )!;
  const pills = (el: TillTableOrderScreen) =>
    [
      ...root(el).querySelectorAll<HTMLElementTagNameMap["wt-course-heading"]>(
        "[data-draft-group-name]",
      ),
    ].map((each) => [each.textContent!.replace(/\s+/g, " ").trim(), each.mark, each.markLabel]);
  const preview = (el: TillTableOrderScreen) =>
    root(el).querySelector(".drag-copy, [data-course-drag-source], [data-drop-position]");

  it("counts the dishes to send in Galician", async () => {
    const previous = currentLocale();
    try {
      setLocale("gl-ES");
      const { el } = await mount({ courses });
      store(el).addProduct(dish("Steak", "mains"), "1");
      store(el).addProduct(dish("Baked cod", "mains"), "1");
      await el.updateComplete;
      await showView(el, "order", { ifShown: true, scripted: true });

      expect(root(el).querySelector('[data-draft-action="send-all"]')?.textContent?.trim()).toBe(
        galicianOrderEntry["table.foot_send"].replace("{n}", "2"),
      );
    } finally {
      setLocale(previous);
    }
  });

  it("switches which Mains sends and keeps automatic drinks sending now", async () => {
    const drinks = {
      id: "drinks",
      name: "Drinks",
      displayOrder: 3,
      fireNowZoneIds: [],
      fireAnyTime: true,
    };
    const { el } = await mount({ courses: [...courses, drinks] });
    const draft = store(el);
    draft.addProduct(dish("Steak", "mains"), "1");
    draft.addProduct(dish("Baked cod", "mains"), "1");
    draft.addProduct(dish("Beer", "drinks"), "1");
    draft.setLinePlaces([1], { kind: "new", slot: 1 });
    await el.updateComplete;
    await showView(el, "order", { ifShown: true, scripted: true });

    const timing = (key: string) =>
      heading(el, key).shadowRoot!.querySelector<HTMLButtonElement>("button[part=mark]");
    expect(timing("new:1")?.textContent?.trim()).toBe("held · fire later");
    await userEvent.click(timing("new:1")!);
    timing("fire")!.focus();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;

    expect(pills(el)).toEqual([
      ["Drinks", "now", "sends now"],
      ["Mains · 1", "held", "held · fire later"],
      ["Mains · 2", "now", "sends now"],
    ]);
    expect(draft.lines[2]!.place?.kind ?? "fire").toBe("fire");
    expect(heading(el, "fire").shadowRoot!.querySelector("button")).toBeNull();
    expect(heading(el, "new:1").shadowRoot!.activeElement).toBe(timing("new:1"));
    draft.removeLine(0);
    await el.updateComplete;
    expect(root(el).querySelector("[data-draft-course-grip]")).toBeNull();
  });

  it("moves the whole split course above automatic Mains without changing timing until tapped", async () => {
    const drinks = {
      id: "drinks",
      name: "Drinks",
      displayOrder: 3,
      fireNowZoneIds: [],
      fireAnyTime: true,
    };
    const { el } = await mount({ courses: [...courses, drinks] });
    const draft = store(el);
    for (const [name, course] of [
      ["Steak", "mains"],
      ["Baked cod", "mains"],
      ["Beer", "drinks"],
      ["Rice", "mains"],
    ] as const)
      draft.addProduct(dish(name, course), "1");
    draft.setLinePlaces([1, 3], { kind: "new", slot: 1 });
    const submissions: SubmitDraftDetail[] = [];
    el.addEventListener("submit-draft", (event) =>
      submissions.push((event as CustomEvent<SubmitDraftDetail>).detail),
    );
    await el.updateComplete;
    await showView(el, "order", { ifShown: true, scripted: true });

    const grip = group(el, "new:1")!.querySelector<HTMLButtonElement>("[data-draft-course-grip]")!;
    const gripBox = grip.getBoundingClientRect();
    expect(Math.min(gripBox.width, gripBox.height)).toBeGreaterThanOrEqual(44);
    const dots = grip.querySelector("wt-icon")!.shadowRoot!.querySelector("svg path")!;
    const words = heading(el, "new:1").querySelector("span")!;
    expect(dots.getBoundingClientRect().right).toBeLessThan(words.getBoundingClientRect().left);
    for (const x of [gripBox.left + 1, gripBox.right - 1]) {
      expect(root(el).elementFromPoint(x, point(grip).y)).toBe(grip);
    }
    const first = heading(el, "fire").getBoundingClientRect();
    const at = { x: first.x + first.width / 2, y: first.y + 6 };
    pointer(grip!, "pointerdown", point(grip!));
    pointer(window, "pointermove", at);
    const copy = root(el).querySelector(".drag-copy")!;
    expect(copy?.textContent).toBe("Mains");
    const target = group(el, "fire")!;
    const lineBottom = target.getBoundingClientRect().top + 2;
    expect.soft(copy.getBoundingClientRect().top - lineBottom).toBeCloseTo(10, 0);
    const firstTickBox = rowTicks(el, "fire")[0]!.querySelector(".draft-select-box")!;
    expect(
      firstTickBox.getBoundingClientRect().top - copy.getBoundingClientRect().bottom,
    ).toBeGreaterThanOrEqual(8);
    const source = grip.parentElement!;
    expect.soft(getComputedStyle(source, "::before").borderTopStyle).toBe("dashed");
    expect.soft(getComputedStyle(grip).opacity).toBe("0");
    expect(getComputedStyle(rowTicks(el, "new:1")[0]!).visibility).toBe("visible");
    expect(target.dataset.dropPosition).toBe("before");
    expect(getComputedStyle(target).position).toBe("relative");
    expect(getComputedStyle(target, "::after").borderTopStyle).toBe("dashed");
    pointer(window, "pointerup", at);
    await el.updateComplete;
    expect(preview(el)).toBeNull();
    expect(rowTicks(el, "new:1").map((row) => row.dataset.draftSelect)).toEqual(["1", "3"]);
    expect(pills(el).map(([, mark]) => mark)).toEqual(["now", "held", "now"]);

    for (const key of ["new:1", "new:2"])
      await userEvent.click(heading(el, key).shadowRoot!.querySelector("button[part=mark]")!);
    pastEarlyPress();
    await userEvent.click(root(el).querySelector<HTMLElement>('[data-draft-action="send-all"]')!);
    expect(submissions[0]!.lines.map(({ menuItemId }) => menuItemId)).toEqual([
      "offer-Beer",
      "offer-Baked cod",
      "offer-Rice",
      "offer-Steak",
    ]);
    expect(submissions[0]!.groups).toEqual([
      { release: "fire", lineIndexes: [0, 1, 2] },
      { release: "hold", lineIndexes: [3] },
    ]);
  });

  it.each([
    { sourceKey: "new:2", longKey: "fire", landingKey: "new:1", edge: "before", lastSlot: [7] },
    {
      sourceKey: "fire",
      longKey: "new:2",
      landingKey: "new:2",
      edge: "after",
      lastSlot: [1, 2, 3, 4, 5, 7],
    },
  ])(
    "clears the $edge landing line over a long course's last dish and cancels with Escape",
    async ({ sourceKey, longKey, landingKey, edge, lastSlot }) => {
      const { innerWidth, innerHeight } = window;
      onTestFinished(() => page.viewport(innerWidth, innerHeight));
      await page.viewport(390, 1050);
      const { el } = await mount({ courses });
      const draft = store(el);
      for (let index = 0; index < 8; index++) draft.addProduct(dish(`Dish ${index}`, "mains"), "1");
      draft.setLinePlaces([6], { kind: "new", slot: 1 });
      draft.setLinePlaces(lastSlot, { kind: "new", slot: 2 });
      await el.updateComplete;
      await resized(el);
      await showView(el, "order", { ifShown: true, scripted: true });

      const before = [...draft.lines];
      const grip = group(el, sourceKey)!.querySelector<HTMLButtonElement>(
        "[data-draft-course-grip]",
      )!;
      const start = point(grip);
      const first = heading(el, longKey);
      pointer(grip, "pointerdown", start);
      pointer(window, "pointermove", point(first));
      const copy = root(el).querySelector<HTMLElement>(".drag-copy");
      expect(copy).not.toBeNull();
      const dishes = group(el, longKey)!
        .querySelector(".draft-group-rows")!
        .getBoundingClientRect();
      expect(copy!.getBoundingClientRect().bottom).toBeLessThanOrEqual(dishes.top + 1);

      const at = point(rowTicks(el, longKey).at(-1)!);
      at.y -= 4;
      const next = group(el, landingKey)!;
      pointer(window, "pointermove", at);
      expect(next.dataset.dropPosition).toBe(edge);
      const box = copy!.getBoundingClientRect();
      expect(Math.abs(box.top - at.y)).toBeLessThanOrEqual(box.height + 24);
      const { top, bottom } = next.getBoundingClientRect();
      const lineWidth = Number.parseFloat(getComputedStyle(next, "::after").borderTopWidth);
      const lineTop = edge === "before" ? top : bottom - lineWidth;
      expect(box.bottom <= lineTop || box.top >= lineTop + lineWidth).toBe(true);

      pointer(window, "pointermove", start);
      expect(root(el).querySelector("[data-drop-position]")).toBeNull();
      pointer(window, "pointermove", at);
      expect(next.dataset.dropPosition).toBe(edge);
      grip.focus();
      await userEvent.keyboard("{Escape}");
      pointer(window, "pointerup", at);
      await el.updateComplete;
      expect(preview(el)).toBeNull();
      expect(draft.lines).toEqual(before);
    },
  );

  it.each(["new", "join"] as const)(
    "holds the automatic course ahead of the first draft %s at its sent-group anchor",
    async (kind) => {
      const { el } = await mount({ courses, groups: [held("sent", 1, 7)] });
      const draft = store(el);
      draft.addProduct(dish("Steak", "mains"), "1");
      draft.addProduct(dish("Flan", "dessert"), "1");
      draft.setLinePlaces(
        [1],
        kind === "new" ? { kind, slot: 1, afterGroupId: "sent" } : { kind, groupId: "sent" },
      );
      const submissions: SubmitDraftDetail[] = [];
      el.addEventListener("submit-draft", (event) =>
        submissions.push((event as CustomEvent<SubmitDraftDetail>).detail),
      );
      await el.updateComplete;
      await showView(el, "order", { ifShown: true, scripted: true });
      await userEvent.click(heading(el, "fire").shadowRoot!.querySelector("button[part=mark]")!);
      await el.updateComplete;
      pastEarlyPress();
      await userEvent.click(root(el).querySelector<HTMLElement>('[data-draft-action="send-all"]')!);

      expect(submissions[0]!.lines.map(({ menuItemId }) => menuItemId)).toEqual([
        "offer-Steak",
        "offer-Flan",
      ]);
      expect(submissions[0]!.groups).toEqual([
        {
          release: "hold",
          [kind === "new" ? "afterGroupId" : "beforeGroupId"]: "sent",
          lineIndexes: [0],
        },
        {
          release: "hold",
          [kind === "new" ? "afterGroupId" : "joinGroupId"]: "sent",
          lineIndexes: [1],
        },
      ]);
    },
  );

  it("gives a mixed course one heading naming its courses, with its pill and no course sub-headings", async () => {
    const { el } = await mount({ courses });
    const draft = store(el);
    draft.addProduct({ ...flan, courseId: "dessert" }, "1");
    draft.addProduct(dish("Steak", "mains"), "1");
    draft.addProduct(dish("Fish", "mains"), "1");
    draft.addProduct(dish("Bread"), "1");
    draft.setLinePlaces([0, 1, 2], { kind: "new", slot: 1 });
    draft.setLinePlaces([3], { kind: "fire" });
    await el.updateComplete;

    expect(pills(el)).toEqual([
      ["No course", "now", "sends now"],
      ["Mains + Desserts", "held", "held · fire later"],
    ]);
    expect(heading(el, "new:1").closest("section")!.getAttribute("aria-label")).toBe(
      "Mains + Desserts",
    );
    expect(
      root(el).querySelectorAll("[data-draft-group-select], [data-draft-group-more]"),
    ).toHaveLength(0);
  });

  it("draws a mixed course's dishes as one list, with no gap between its courses", async () => {
    const { el } = await mount({ courses });
    const draft = store(el);
    draft.addProduct({ ...flan, courseId: "dessert" }, "1");
    draft.addProduct(dish("Steak", "mains"), "1");
    draft.addProduct(dish("Fish", "mains"), "1");
    draft.setLinePlaces([0, 1, 2], { kind: "new", slot: 1 });
    await el.updateComplete;
    await showView(el, "order", { ifShown: true, scripted: true });
    const entries = [];
    for (const basket of group(el, "new:1")!.querySelectorAll<TillBasket>("till-basket")) {
      await basket.updateComplete;
      entries.push(...basket.shadowRoot!.querySelectorAll<HTMLElement>(".entry.draft-row"));
    }
    const boxes = entries.map((entry) => entry.getBoundingClientRect());

    expect(group(el, "new:1")!.querySelectorAll("[data-draft-section]")).toHaveLength(2);
    expect(boxes).toHaveLength(3);
    expect(boxes.every((box) => box.height > 0)).toBe(true);
    for (let at = 1; at < boxes.length; at++) {
      expect(Math.abs(boxes[at]!.top - boxes[at - 1]!.bottom)).toBeLessThanOrEqual(1);
    }
  });

  it("names two Mains courses apart in Move to, each with its pill", async () => {
    const { el } = await mount({ courses });
    const draft = store(el);
    draft.addProduct(dish("Steak", "mains"), "1");
    draft.addProduct(dish("Fish", "mains"), "1");
    draft.addProduct(dish("Pie", "mains"), "1");
    draft.setLinePlaces([0], { kind: "fire" });
    draft.setLinePlaces([1], { kind: "new", slot: 1 });
    draft.setLinePlaces([2], { kind: "new", slot: 2 });
    await el.updateComplete;
    await showView(el, "order", { ifShown: true, scripted: true });
    await pressTick(root(el).querySelector<HTMLButtonElement>('[data-draft-select="0"]')!);
    await userEvent.click(move(el)!);
    await el.updateComplete;

    expect(
      [...root(el).querySelectorAll("[data-draft-move-to]")].map((choice) => [
        choice.getAttribute("data-draft-move-to"),
        moveChoiceText(choice),
      ]),
    ).toEqual([
      ["fire", "Mains · 1 · sends now"],
      ["new:1", "Mains · 2 · held · fire later"],
      ["new:2", "Mains · 3 · held · fire later"],
      ["new", "New course"],
    ]);
  });

  it("puts dishes moved to + New course after every other course, held, and sends them as the pills say with their own course", async () => {
    const { el, host } = await mount({ courses });
    await resizeTestWindow(1280);
    host.style.width = "1280px";
    await resized(el);
    const draft = store(el);
    draft.addProduct(dish("Steak"), "1");
    draft.addProduct(dish("Bread"), "1");
    draft.addProduct({ ...flan, courseId: "dessert" }, "1");
    draft.addProduct(dish("Pie", "mains"), "1");
    draft.setLineCourse(0, "mains");
    draft.setLinePlaces([0, 1], { kind: "fire" });
    draft.setLinePlaces([2], { kind: "new", slot: 1 });
    draft.setLinePlaces([3], { kind: "new", slot: 2 });
    const submissions: SubmitDraftDetail[] = [];
    el.addEventListener("submit-draft", (event) =>
      submissions.push((event as CustomEvent<SubmitDraftDetail>).detail),
    );
    await el.updateComplete;
    await pressTick(root(el).querySelector<HTMLButtonElement>('[data-draft-select="0"]')!);
    await chooseMove(el, "new");

    expect(draft.lines[0]!.place).toEqual({ kind: "new", slot: 3 });
    expect(pills(el)).toEqual([
      ["No course", "now", "sends now"],
      ["Desserts", "held", "held · fire later"],
      ["Mains · 1", "held", "held · fire later"],
      ["Mains · 2", "held", "held · fire later"],
    ]);
    expect(heading(el, "new:3").textContent!.replace(/\s+/g, " ").trim()).toBe("Mains · 2");
    const releases = pills(el).map(([, mark]) => (mark === "now" ? "fire" : "hold"));

    pastEarlyPress();
    await userEvent.click(root(el).querySelector<HTMLElement>('[data-draft-action="send-all"]')!);
    expect(submissions).toHaveLength(1);
    expect(submissions[0]!.groups.map((each) => each.release)).toEqual(releases);
    expect(submissions[0]!.groups.at(-1)!.lineIndexes).toEqual([3]);
    expect(submissions[0]!.sent[3]).toBe(draft.lines[0]);
    expect(submissions[0]!.lines[3]).toMatchObject({
      menuItemId: "offer-Steak",
      courseId: "mains",
    });
  });
});
