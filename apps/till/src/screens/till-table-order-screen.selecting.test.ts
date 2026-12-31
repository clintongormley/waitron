import { selectedRows } from "./cancel-selected.js";
import { sentSections } from "../state/sent-sections.js";
import { sentDetailsButton } from "../../test/open-sent-row.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtRowActions, WtSelectingHeader, WtStepSheet } from "@waitron/ui";
import { endSlide, frames } from "@waitron/ui/src/test-helpers.js";
import type { PartyAllergyRead } from "@waitron/module";
import type { TableParty } from "../api/floor-api.js";
import type { TillBasket } from "../widgets/basket.js";
import { cleanupWidgets, menuOpen, pressTick } from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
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
  leaveMenuSheet,
  mount,
  resized,
  showView,
} from "./till-table-order-screen.test-helpers.js";
import { partyBill, switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { scrollAreaOf } from "../widgets/row-text.js";
import { moveSheetPanel, moveSheetShown } from "./draft-move.test-helpers.js";
import {
  footerBalance,
  footerBill,
  footerParty,
} from "./till-table-order-screen.panel-footer.test-helpers.js";
import type { SubmitDraftDetail, TillTableOrderScreen } from "./till-table-order-screen.js";

beforeEach(async () => {
  setLocale("en");
  await page.viewport(1280, 1800);
});
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
  setLocale("en");
});

const header = (el: TillTableOrderScreen) => q(el, "wt-selecting-header") as WtSelectingHeader;
const status = (el: TillTableOrderScreen) =>
  header(el).shadowRoot!.querySelector('[role="status"]')!.textContent!.trim();
const box = (el: TillTableOrderScreen, index: number) => q(el, `[data-draft-select="${index}"]`);
const courseBox = (el: TillTableOrderScreen, group: string) =>
  el.shadowRoot!.querySelector<HTMLInputElement>(
    `[data-draft-group="${group}"] .draft-course-select input[type="checkbox"]`,
  );
const ticked = (el: TillTableOrderScreen) =>
  [...el.shadowRoot!.querySelectorAll<HTMLElement>('[data-draft-select][aria-checked="true"]')]
    .map((control) => Number(control.dataset.draftSelect))
    .sort((a, b) => a - b);
function basketOf(el: TillTableOrderScreen, index: number): TillBasket {
  return [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")].find((basket) =>
    basket.lineIndexes?.includes(index),
  )!;
}
const rowButton = (el: TillTableOrderScreen, index: number) =>
  basketOf(el, index).shadowRoot!.querySelector<HTMLElement>(`[data-draft-row="${index}"]`)!;
const entry = (el: TillTableOrderScreen, index: number) =>
  rowButton(el, index).closest<HTMLElement>(".entry")!;
/** What the opened row's sheet shows; none once that sheet has closed, though it is still sliding away. */
const opened = (el: TillTableOrderScreen) => {
  const shown = el.shadowRoot!.querySelector("[data-draft-open]");
  const sheet =
    shown?.closest<WtRowActions>("wt-row-actions") ??
    shown?.assignedSlot?.closest<WtRowActions>("wt-row-actions");
  return sheet && !menuOpen(sheet) ? null : shown;
};
const pickers = (el: TillTableOrderScreen) =>
  [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")].filter(
    (basket) => basket.shadowRoot!.querySelector("till-modifier-picker") !== null,
  );

/** Holds the row's own button past the hold time, then lets go: the browser's release click too. */
async function holdRow(el: TillTableOrderScreen, index: number, moveTo?: { x: number; y: number }) {
  const target = rowButton(el, index);
  const at = await hold(target);
  await el.updateComplete;
  if (moveTo !== undefined) pointer(window, "pointermove", moveTo);
  pointer(window, "pointerup", moveTo ?? at);
  vi.useRealTimers();
  if (moveTo === undefined) target.click();
  await el.updateComplete;
  await baskets(el);
}

function colourOf(el: TillTableOrderScreen, token: string): string {
  const probe = document.createElement("div");
  probe.style.background = `var(${token})`;
  el.shadowRoot!.append(probe);
  const colour = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return colour;
}

it("a 500 ms hold on a new row selects it: one selected, ticked and light blue, nothing opens or moves", async () => {
  const { el, draft } = await open();
  const before = [...draft.lines];
  expect(header(el).open).toBe(false);
  expect(el.shadowRoot!.querySelector("till-table-warning-band")).not.toBeNull();
  const target = rowButton(el, 0);
  await hold(target);
  await el.updateComplete;
  await baskets(el);
  // Ticked at once, finger still down.
  expect(header(el).open).toBe(true);
  expect(status(el)).toBe("2 selected");
  expect(ticked(el)).toEqual([0]);
  expect(getComputedStyle(entry(el, 0)).backgroundColor).toBe(
    colourOf(el, "--wt-color-surface-lifted"),
  );
  expect(el.shadowRoot!.querySelector("[data-order-top-bar]")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
  expect(el.shadowRoot!.querySelector("till-table-warning-band")).toBeNull();
  const at = point(q(el, '[data-draft-group="new:2"] [data-draft-group-name]'));
  pointer(window, "pointermove", at);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-draft-lift]")).toBeNull();
  pointer(window, "pointerup", at);
  vi.useRealTimers();
  target.click();
  await el.updateComplete;
  await baskets(el);
  expect(ticked(el)).toEqual([0]);
  expect(places(draft)).toEqual([
    { kind: "fire" },
    { kind: "new", slot: 1 },
    { kind: "new", slot: 2 },
    { kind: "join", groupId: "g3" },
  ]);
  expect(draft.lines.every((line, index) => line === before[index])).toBe(true);
  expect(pickers(el)).toEqual([]);
  expect(opened(el)).toBeNull();
});

it("the order's head gives way to the header, and the allergy heading and bill-gone notice stay under it", async () => {
  await page.viewport(390, 844);
  const { el } = await open("390px");
  const party: TableParty = {
    id: "party",
    revision: 7,
    guestCount: 3,
    state: "open",
    name: null,
    displayName: "4",
    openingBillId: "wo-4",
    outstanding: "0.00",
    billCount: 2,
    tableIds: ["table"],
    unsentDrafts: [],
    reminder: null,
    kitchenNote: { scope: { partyId: "party" }, note: "", revision: 0, ownerRevision: 7 },
  };
  const allergyView: PartyAllergyRead = {
    partyId: "party",
    snapshot: {
      answer: "allergies",
      revision: 7,
      changedAt: null,
      changedBy: null,
      guests: [
        { id: "guest", position: 0, who: "Blue shirt", allergens: { milk: {} }, note: null },
      ],
      ticks: [],
    },
    dishes: [],
  };
  el.party = party;
  el.allergyView = allergyView;
  el.billGone = "Bill 3 was paid on another device";
  await el.updateComplete;
  await showView(el, "order", { ifShown: true });
  await baskets(el);
  expect(el.shadowRoot!.querySelector("[data-order-top-bar]")).not.toBeNull();
  await holdRow(el, 1);
  expect(header(el).open).toBe(true);
  expect(status(el)).toBe("1 selected");
  expect(el.shadowRoot!.querySelector("[data-order-top-bar]")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
  scrollAreaOf(el).scrollTop = 0;
  const allergy = q(el, "[data-allergy-heading]");
  const gone = q(el, "[data-bill-gone]");
  expect(allergy).toBeVisible();
  expect(gone).toBeVisible();
  const bottom = header(el).getBoundingClientRect().bottom;
  expect(allergy.getBoundingClientRect().top).toBeGreaterThanOrEqual(bottom);
  expect(gone.getBoundingClientRect().top).toBeGreaterThanOrEqual(bottom);
});

it("a hold while selecting adds its row to the ones already ticked", async () => {
  const { el } = await open();
  await pressTick(box(el, 1));
  await holdRow(el, 0);
  expect(ticked(el)).toEqual([0, 1]);
  expect(status(el)).toBe("3 selected");
});

it("at rest there is no selection foot, and ticking a box starts selecting with that row, the foot offering Send these", async () => {
  const { el } = await open();
  expect(header(el).open).toBe(false);
  expect(el.shadowRoot!.querySelector("[data-selection-foot]")).toBeNull();
  await pressTick(box(el, 1));
  await el.updateComplete;
  await baskets(el);
  expect(header(el).open).toBe(true);
  expect(status(el)).toBe("1 selected");
  expect(ticked(el)).toEqual([1]);
  expect(el.shadowRoot!.querySelector("[data-order-foot-bar]")).toBeNull();
  expect(
    q(el, '[data-selection-foot] [data-draft-action="fire-selected"]').textContent!.trim(),
  ).toBe("Send 1 now");
  await pressTick(box(el, 1));
  await el.updateComplete;
  expect(header(el).open).toBe(false);
  expect(ticked(el)).toEqual([]);
});

it("a tap while selecting ticks another row, opening nothing, and the header counts dishes", async () => {
  const { el } = await open();
  await userEvent.click(rowButton(el, 2));
  await el.updateComplete;
  expect(opened(el)).not.toBeNull();
  await holdRow(el, 0);
  // The row opened before closes when selecting starts.
  expect(opened(el)).toBeNull();
  await userEvent.click(rowButton(el, 1));
  await el.updateComplete;
  await baskets(el);
  expect(ticked(el)).toEqual([0, 1]);
  expect(status(el)).toBe("3 selected");
  expect(opened(el)).toBeNull();
  expect(pickers(el)).toEqual([]);
  // One box a row: the box sits where the grip was, and the split arrow is not drawn.
  expect(el.shadowRoot!.querySelectorAll("[data-draft-grip]")).toHaveLength(0);
  expect(el.shadowRoot!.querySelectorAll("[data-split-draft-line]")).toHaveLength(0);
  expect(box(el, 0).getAttribute("slot")).toBe("grip-0");
  expect(el.shadowRoot!.querySelectorAll('[slot^="lead-"]')).toHaveLength(0);
});

it("ticking an unfolded dish's own row ticks each of its single rows", async () => {
  const { el } = await mount();
  const draft = el.draftStore!;
  draft.addProduct(flan, "1");
  draft.addProduct(beer, "3");
  await el.updateComplete;
  await showView(el, "order", { ifShown: true });
  q(el, '[data-split-draft-line="1"]').click();
  await el.updateComplete;
  await baskets(el);
  expect(draft.lines).toHaveLength(4);
  await holdRow(el, 0);
  const family = q(el, "[data-fold-draft-family]");
  expect(family.getAttribute("aria-checked")).toBe("false");
  await userEvent.click(family);
  await el.updateComplete;
  await baskets(el);
  expect(ticked(el)).toEqual([0, 1, 2, 3]);
  expect(family.getAttribute("aria-checked")).toBe("true");
  expect(status(el)).toBe("4 selected");
  expect(draft.lines).toHaveLength(4);
});

it("selects an entire fire group across courses and unfolded rows, without changing another group", async () => {
  const { el } = await mount({
    courses: [
      { id: "drinks", name: "Drinks", displayOrder: 1, fireNowZoneIds: [] },
      { id: "starters", name: "Starters", displayOrder: 2, fireNowZoneIds: [] },
    ],
  });
  const draft = el.draftStore!;
  draft.addProduct(flan, "1");
  draft.addProduct({ ...beer, courseId: "drinks" }, "3");
  draft.addProduct(
    { ...flan, id: "bread", menuItemId: "offer-bread", name: "Bread", courseId: "starters" },
    "1",
  );
  draft.setLinePlaces([0], { kind: "new", slot: 1 });
  await el.updateComplete;
  await showView(el, "order", { ifShown: true });
  q(el, '[data-split-draft-line="1"]').click();
  await el.updateComplete;
  await baskets(el);

  expect(courseBox(el, "fire")).toBeNull();
  await holdRow(el, 1);
  expect(ticked(el)).toEqual([1]);
  expect(courseBox(el, "fire")?.indeterminate).toBe(true);
  expect(courseBox(el, "new:1")?.checked).toBe(false);

  await userEvent.click(courseBox(el, "new:1")!);
  courseBox(el, "fire")!.focus();
  await userEvent.keyboard(" ");
  await el.updateComplete;
  expect(ticked(el)).toEqual([0, 1, 2, 3, 4]);
  expect(status(el)).toBe("5 selected");
  expect(courseBox(el, "fire")?.indeterminate).toBe(false);
  expect(courseBox(el, "fire")?.checked).toBe(true);

  await userEvent.click(courseBox(el, "fire")!);
  await el.updateComplete;
  expect(ticked(el)).toEqual([0]);
  expect(status(el)).toBe("1 selected");
  expect(courseBox(el, "fire")?.checked).toBe(false);
  expect(courseBox(el, "new:1")?.checked).toBe(true);
});

it.each([390, 1280])(
  "at %i px, the course title rests at its own inset, makes room for its box while selecting, and the boxes line up",
  async (width) => {
    await page.viewport(width, 844);
    const { el } = await open(`${width}px`);
    await showView(el, "order", { ifShown: true });
    await baskets(el);
    const courseHeading = q(el, '[data-draft-group="fire"] wt-course-heading');
    const title = courseHeading.shadowRoot!.querySelector('[role="heading"]')!;
    const titleInset = () =>
      title.getBoundingClientRect().left - courseHeading.getBoundingClientRect().left;
    const restingInset = parseFloat(
      getComputedStyle(courseHeading).getPropertyValue("--wt-space-4"),
    );
    const headerHeight = () => courseHeading.parentElement!.getBoundingClientRect().height;
    const height = headerHeight();
    const grip = () => el.shadowRoot!.querySelector('[data-draft-course-grip="fire"]');
    const gripVisible = () => grip()?.checkVisibility({ visibilityProperty: true }) ?? false;
    const titleFromHeader = () =>
      title.getBoundingClientRect().left -
      courseHeading.parentElement!.getBoundingClientRect().left;
    const before = titleFromHeader();
    // The box's column, then the heading's own inset.
    const selectingFromHeader = ["--wt-space-6", "--wt-space-1", "--wt-space-4"].reduce(
      (total, token) => total + parseFloat(getComputedStyle(courseHeading).getPropertyValue(token)),
      0,
    );
    expect.soft(before).toBe(restingInset);
    expect.soft(gripVisible()).toBe(true);
    expect.soft(titleInset()).toBe(restingInset);

    await holdRow(el, 0);
    expect.soft(gripVisible()).toBe(false);
    const courseInput = courseBox(el, "fire")!;
    const courseMark =
      courseInput.closest("label")!.querySelector(".draft-select-box") ?? courseInput;
    const dishMark = box(el, 0).querySelector(".draft-select-box")!;
    expect.soft(headerHeight()).toBe(height);
    expect
      .soft(courseMark.getBoundingClientRect().left)
      .toBe(dishMark.getBoundingClientRect().left);
    expect.soft(titleFromHeader()).toBe(selectingFromHeader);

    await userEvent.click(header(el).shadowRoot!.querySelector("wt-button")!);
    await el.updateComplete;
    expect(gripVisible()).toBe(true);
    expect(titleFromHeader()).toBe(before);
  },
);

it("returns keyboard focus to the first dish when clearing a course ends selection", async () => {
  const { el } = await open();
  await holdRow(el, 1);
  courseBox(el, "new:1")!.focus();
  await userEvent.keyboard(" ");
  await el.updateComplete;
  expect(courseBox(el, "new:1")).toBeNull();
  expect(header(el).open).toBe(false);
  await expect.poll(() => rowButton(el, 1).matches(":focus")).toBe(true);
});

it("an unfolded dish's own row, where a hold starts selecting, opens no touch menu and selects no text but lets a swipe scroll, at rest or while selecting", async () => {
  const { el } = await mount();
  const draft = el.draftStore!;
  draft.addProduct(flan, "1");
  draft.addProduct(beer, "3");
  await el.updateComplete;
  await showView(el, "order", { ifShown: true });
  q(el, '[data-split-draft-line="1"]').click();
  await el.updateComplete;
  await baskets(el);
  const touchMenu = (target: HTMLElement) =>
    !target.dispatchEvent(
      new PointerEvent("contextmenu", {
        bubbles: true,
        composed: true,
        cancelable: true,
        pointerType: "touch",
      }),
    );
  for (const selecting of [false, true]) {
    if (selecting) await holdRow(el, 0);
    const family = q(el, "[data-draft-family]");
    expect(family.matches(".draft-family-toggle")).toBe(!selecting);
    expect(touchMenu(family)).toBe(true);
    const style = getComputedStyle(family);
    expect(style.userSelect).toBe("none");
    // Nothing scrolls the list by hand from this row, so the browser must still scroll a swipe.
    expect(style.touchAction).not.toBe("none");
  }
});

it("during a group command, tapping an unfolded dish's own row changes no ticks, as its single rows' boxes do not", async () => {
  const { el } = await mount();
  const draft = el.draftStore!;
  draft.addProduct(flan, "1");
  draft.addProduct(beer, "3");
  await el.updateComplete;
  await showView(el, "order", { ifShown: true });
  q(el, '[data-split-draft-line="1"]').click();
  await el.updateComplete;
  await baskets(el);
  await holdRow(el, 1);
  expect(ticked(el)).toEqual([1]);
  const family = q(el, "[data-fold-draft-family]") as HTMLButtonElement;
  const course = courseBox(el, "fire")!;
  // The clicks land before the screen has drawn the command's greyed state.
  el.groupCommandBusy = true;
  family.click();
  course.click();
  await el.updateComplete;
  await baskets(el);
  expect(ticked(el)).toEqual([1]);
  expect(family.disabled).toBe(true);
  expect(course.disabled).toBe(true);
  expect(course.checked).toBe(false);
  expect(course.indeterminate).toBe(true);
  expect((box(el, 2) as HTMLButtonElement).disabled).toBe(true);
  family.click();
  await el.updateComplete;
  expect(ticked(el)).toEqual([1]);
  expect(family.getAttribute("aria-checked")).toBe("false");
});

it("at 390×844 an unfolded dish's own row is a plain row while selecting: its box in the rows' column, then count, name and total", async () => {
  await page.viewport(390, 844);
  const { el } = await mount();
  el.style.width = "390px";
  await resized(el);
  const draft = el.draftStore!;
  draft.addProduct(flan, "1");
  draft.addProduct(beer, "3");
  await el.updateComplete;
  await showView(el, "order", { ifShown: true });
  q(el, '[data-split-draft-line="1"]').click();
  await el.updateComplete;
  await baskets(el);
  await holdRow(el, 0);
  const family = q(el, "[data-fold-draft-family]");
  const plainBox = box(el, 0).querySelector(".draft-select-box")!.getBoundingClientRect();
  const familyBox = family.querySelector(".draft-select-box")!.getBoundingClientRect();
  expect(familyBox.left).toBe(plainBox.left);
  for (const single of [1, 2, 3])
    expect(box(el, single).querySelector(".draft-select-box")!.getBoundingClientRect().left).toBe(
      plainBox.left + 24,
    );
  const row = family.getBoundingClientRect();
  const plain = entry(el, 0).getBoundingClientRect();
  expect([row.left, row.width]).toEqual([plain.left, plain.width]);
  expect(getComputedStyle(family).borderTopWidth).toBe("0px");
  expect(family.querySelector(".row-name")!.textContent!.trim()).toBe("Beer\u00a0×\u00a03");
  expect(family.querySelector(".row-price")!.textContent!.trim()).toBe("€9.00");
  const [name, price] = [".row-name", ".row-price"].map((cell) =>
    family.querySelector(cell)!.getBoundingClientRect(),
  );
  const [plainName, plainPrice] = [".row-name", ".row-price"].map((cell) =>
    rowButton(el, 0).querySelector(cell)!.getBoundingClientRect(),
  );
  expect([name!.left, price!.right]).toEqual([plainName!.left, plainPrice!.right]);
});

it("at 390×844 with nothing for the head to show, the order starts under the header with no empty band, and New course stays hidden through selection", async () => {
  await page.viewport(390, 844);
  const { el } = await open("390px");
  await showView(el, "order", { ifShown: true });
  await baskets(el);
  expect(el.shadowRoot!.querySelector("[data-draft-new-course]")).toBeNull();
  await holdRow(el, 0);
  scrollAreaOf(el).scrollTop = 0;
  const gap = parseFloat(getComputedStyle(q(el, ".screen")).rowGap);
  expect(
    q(el, ".layout").getBoundingClientRect().top - header(el).getBoundingClientRect().bottom,
  ).toBe(gap);
  expect(el.shadowRoot!.querySelector("[data-draft-new-course]")).toBeNull();
  await userEvent.click(header(el).shadowRoot!.querySelector("wt-button")!);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-draft-new-course]")).toBeNull();
});

it("hides Pay while selecting and restores it afterwards on a phone, a sideways phone and a till", async () => {
  const charge = (el: TillTableOrderScreen) => el.shadowRoot!.querySelector("[data-pay-sheet]");
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [1280, 800],
  ] as const) {
    await page.viewport(width, height);
    const { el } = await open(`${width}px`);
    el.party = footerParty;
    el.bills = [{ ...footerBill, outstanding: "8.00", hasPayments: true }];
    el.billBalance = footerBalance;
    await showView(el, "order", { ifShown: true });
    await baskets(el);
    expect(el.shadowRoot!.querySelector("[data-bill-totals] [data-last] dd")?.textContent).toBe(
      "€23.00",
    );
    expect(charge(el)).not.toBeNull();
    await holdRow(el, 0);
    expect(header(el).open).toBe(true);
    expect(charge(el)).toBeNull();
    await userEvent.click(header(el).shadowRoot!.querySelector("wt-button")!);
    await el.updateComplete;
    expect(charge(el)).not.toBeNull();
    // Unticking the last ticked row ends selecting too.
    await holdRow(el, 0);
    expect(charge(el)).toBeNull();
    await userEvent.click(rowButton(el, 0));
    await el.updateComplete;
    expect(header(el).open).toBe(false);
    expect(charge(el)).not.toBeNull();
    cleanupWidgets();
  }
});

it("while selecting, an unfolded dish's own row says it is unfolded on a muted second line; at rest its header does not", async () => {
  for (const [locale, word] of [
    ["en", "unfolded"],
    ["es", "desplegado"],
  ] as const) {
    setLocale(locale);
    const { el } = await mount();
    const draft = el.draftStore!;
    draft.addProduct(flan, "1");
    draft.addProduct(beer, "3");
    await el.updateComplete;
    await showView(el, "order", { ifShown: true });
    q(el, '[data-split-draft-line="1"]').click();
    await el.updateComplete;
    await baskets(el);
    expect(q(el, "[data-fold-draft-family]").textContent).not.toContain(word);
    await holdRow(el, 0);
    const family = q(el, "[data-fold-draft-family]");
    const note = family.querySelector<HTMLElement>("[data-draft-family-unfolded]");
    expect(note?.textContent?.trim()).toBe(word);
    const name = family.querySelector(".row-name")!.getBoundingClientRect();
    expect(note!.getBoundingClientRect().top).toBeGreaterThanOrEqual(name.bottom);
    expect(note!.getBoundingClientRect().left).toBe(name.left);
    const style = getComputedStyle(note!);
    expect(style.color).toBe(colourOf(el, "--wt-color-text-muted"));
    expect(parseFloat(style.fontSize)).toBeLessThan(
      parseFloat(getComputedStyle(family.querySelector(".row-name")!).fontSize),
    );
    cleanupWidgets();
  }
});

it("a grip drag moves one row and never starts selecting, nor does a hold on the grip", async () => {
  const { el, draft } = await open();
  const grip = q(el, '[data-draft-grip="0"]');
  const start = await hold(grip);
  await el.updateComplete;
  expect(header(el).open).toBe(false);
  pointer(window, "pointerup", start);
  vi.useRealTimers();
  await el.updateComplete;
  const at = point(q(el, '[data-draft-group="new:2"] [data-draft-group-name]'));
  pointer(grip, "pointerdown", point(grip));
  pointer(window, "pointermove", at);
  await el.updateComplete;
  pointer(window, "pointerup", at);
  await el.updateComplete;
  expect(places(draft)).toEqual([
    { kind: "new", slot: 2 },
    { kind: "new", slot: 1 },
    { kind: "new", slot: 2 },
    { kind: "join", groupId: "g3" },
  ]);
  expect(header(el).open).toBe(false);
  expect(ticked(el)).toEqual([]);
});

it.each(["cancel", "escape", "untick", "bill", "lock"] as const)(
  "%s ends selecting with nothing changed",
  async (end) => {
    const { el, draft } = await open();
    const before = draft.lines.map((line) => [line, line.quantity, line.place]);
    await holdRow(el, 1);
    await userEvent.click(rowButton(el, 0));
    await el.updateComplete;
    if (end === "untick") {
      await userEvent.click(rowButton(el, 1));
      await el.updateComplete;
      expect(header(el).open).toBe(true);
      await userEvent.click(rowButton(el, 0));
    }
    if (end === "cancel") await userEvent.click(header(el).shadowRoot!.querySelector("wt-button")!);
    if (end === "escape") {
      q(el, "#draft-title").focus();
      await userEvent.keyboard("{Escape}");
    }
    if (end === "bill") el.orderId = "other";
    if (end === "lock") draft.lockEdits();
    await el.updateComplete;
    await baskets(el);
    expect(header(el).open).toBe(false);
    expect(ticked(el)).toEqual([]);
    expect(draft.lines.map((line) => [line, line.quantity, line.place])).toEqual(before);
    if (end === "cancel") expect(basketOf(el, 0).shadowRoot!.activeElement).toBe(rowButton(el, 0));
    if (end !== "lock") expect(el.shadowRoot!.querySelector("[data-order-top-bar]")).not.toBeNull();
  },
);

const foot = (el: TillTableOrderScreen) => q(el, "[data-selection-foot]");
const footButton = (el: TillTableOrderScreen, hook: string) =>
  foot(el).querySelector<HTMLElementTagNameMap["wt-button"]>(`[${hook}]`)!;
const bin = (el: TillTableOrderScreen) => footButton(el, "data-selected-bin");
const move = (el: TillTableOrderScreen) => footButton(el, "data-draft-move");
const sendThese = (el: TillTableOrderScreen) => footButton(el, 'data-draft-action="fire-selected"');
const undoBar = (el: TillTableOrderScreen) => q(el, "[data-undo-bar]");

/** Selects Flan (new 1) by a hold and Pie (new 2) by a tap: two dishes. */
async function selectTwo(el: TillTableOrderScreen) {
  await holdRow(el, 1);
  await userEvent.click(rowButton(el, 2));
  await el.updateComplete;
  await baskets(el);
  expect(ticked(el)).toEqual([1, 2]);
}

it("while selecting, the foot is the bin, Move and Send these with dish counts, in place of the order foot", async () => {
  await page.viewport(390, 844);
  const { el } = await open("390px");
  await showView(el, "order", { ifShown: true });
  await baskets(el);
  expect(q(el, "[data-order-foot-bar]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-selection-foot]")).toBeNull();
  await holdRow(el, 0);
  expect(foot(el).parentElement).toBe(q(el, "[data-order-dock]"));
  expect(bin(el).getAttribute("aria-label")).toBe("Remove 2");
  expect(move(el).textContent!.trim()).toBe("Move");
  expect(sendThese(el).textContent!.trim()).toBe("Send these 2 now");
  for (const button of [bin(el), move(el), sendThese(el)]) expect(button.disabled).toBe(false);
  expect(el.shadowRoot!.querySelector("[data-order-foot-bar]")).toBeNull();
  expect(el.shadowRoot!.querySelector('[data-foot="menu"]')).toBeNull();
  expect(el.shadowRoot!.querySelector('[data-draft-action="send-all"]')).toBeNull();
  await userEvent.click(rowButton(el, 1));
  await el.updateComplete;
  expect(bin(el).getAttribute("aria-label")).toBe("Remove 3");
  expect(sendThese(el).textContent!.trim()).toBe("Send these 3 now");
});

it("Send these sends exactly the ticked dishes as one fire group; the ticks stay until they leave the draft", async () => {
  const { el, draft } = await open();
  const submissions: SubmitDraftDetail[] = [];
  el.addEventListener("submit-draft", (event) =>
    submissions.push((event as CustomEvent<SubmitDraftDetail>).detail),
  );
  await selectTwo(el);
  const [flanLine, pieLine] = [draft.lines[1]!, draft.lines[2]!];
  await userEvent.click(sendThese(el));
  expect(submissions).toHaveLength(1);
  expect(submissions[0]!.sent).toEqual([flanLine, pieLine]);
  expect(submissions[0]!.groups).toEqual([{ release: "fire", lineIndexes: [0, 1] }]);
  // While the send is under way the ticks stay and the foot is greyed.
  draft.sending = true;
  await el.updateComplete;
  await baskets(el);
  expect(header(el).open).toBe(true);
  expect(ticked(el)).toEqual([1, 2]);
  for (const button of [bin(el), move(el), sendThese(el)]) expect(button.disabled).toBe(true);
  draft.sending = false;
  draft.removeLines([flanLine, pieLine]);
  await el.updateComplete;
  await baskets(el);
  expect(header(el).open).toBe(false);
  expect(ticked(el)).toEqual([]);
  await el.updateComplete;
  expect(el.shadowRoot!.activeElement).toBe(q(el, "#draft-title"));
});

it("the bin removes the ticked dishes with no dialog, offers Undo and ends selecting", async () => {
  const { el, draft } = await open();
  const [beerLine, cakeLine] = [draft.lines[0]!, draft.lines[3]!];
  await selectTwo(el);
  await userEvent.click(bin(el));
  await el.updateComplete;
  await baskets(el);
  expect(draft.lines).toEqual([beerLine, cakeLine]);
  expect(el.shadowRoot!.querySelector("wt-dialog[open]")).toBeNull();
  expect(undoBar(el).getAttribute("message")).toBe("2 dishes removed");
  expect(undoBar(el).querySelector("[data-undo]")!.textContent).toBe("Undo");
  expect(header(el).open).toBe(false);
  expect(el.shadowRoot!.activeElement).toBe(q(el, "#draft-title"));
});

it.each([390, 1280])(
  "at %i wide the Move to sheet slides away from where it stood, as it stood, once New course is chosen",
  async (width) => {
    await page.viewport(width, 900);
    const { el } = await open(width === 390 ? "390px" : undefined);
    await selectTwo(el);
    el.style.setProperty("--wt-duration-move", "9s");
    const step = q(el, "[data-draft-move-sheet]") as WtStepSheet;
    await userEvent.click(move(el));
    await el.updateComplete;
    const layer = moveSheetPanel(el.shadowRoot!);
    await expect.poll(() => layer.matches(":popover-open")).toBe(true);
    await frames(3);
    const panel = layer.querySelector<HTMLElement>(".sheet")!;
    await endSlide(layer, panel);
    const drawn = () => {
      const { left, width, height } = panel.getBoundingClientRect();
      // A moving panel is measured with a little rounding: 383.00003 for 383.
      return [left, width, height].map((px) => px.toFixed(2));
    };
    const before = drawn();
    q(el, '[data-draft-move-to="new"]').click();
    await el.updateComplete;
    await frames(2);
    expect(step.open).toBe(false);
    expect(layer.matches(":popover-open")).toBe(true);
    expect(drawn()).toEqual(before);
    await endSlide(layer, panel);
    expect(layer.matches(":popover-open")).toBe(false);
  },
);

it("Move moves every ticked dish, keeping the same line objects, and ends selecting; closing it keeps selecting", async () => {
  const { el, draft } = await open();
  const before = [...draft.lines];
  await selectTwo(el);
  const dialog = q(el, "[data-draft-move-sheet]") as WtStepSheet;
  await userEvent.click(move(el));
  await el.updateComplete;
  await dialog.updateComplete;
  await moveSheetShown(el.shadowRoot!);
  expect(dialog.open).toBe(true);
  const closed = new Promise<void>((resolve) =>
    dialog.addEventListener("wt-step-sheet-dismiss", () => resolve(), { once: true }),
  );
  await userEvent.keyboard("{Escape}");
  await closed;
  await el.updateComplete;
  expect(dialog.open).toBe(false);
  await moveSheetShown(el.shadowRoot!, false);
  expect(move(el).shadowRoot!.activeElement).toBe(move(el).shadowRoot!.querySelector("button"));
  expect(header(el).open).toBe(true);
  expect(ticked(el)).toEqual([1, 2]);
  await userEvent.click(move(el));
  await el.updateComplete;
  await dialog.updateComplete;
  await moveSheetShown(el.shadowRoot!);
  await userEvent.click(q(el, '[data-draft-move-to="fire"]'));
  await el.updateComplete;
  await baskets(el);
  expect(draft.lines.every((line, index) => line === before[index])).toBe(true);
  expect(places(draft)).toEqual([
    { kind: "fire" },
    { kind: "fire" },
    { kind: "fire" },
    { kind: "join", groupId: "g3" },
  ]);
  expect(header(el).open).toBe(false);
  expect(ticked(el)).toEqual([]);
});

it.each([
  [1280, 800, true],
  [390, 844, false],
] as const)(
  "at %i × %i the Move to sheet is a panel over the order column above Move when the window is over 480 px wide, else a bottom sheet across the window",
  async (width, height, panel) => {
    await page.viewport(width, height);
    const { el } = await open(width < 800 ? `${width}px` : undefined);
    if (width < 800) await showView(el, "order", { ifShown: true });
    await baskets(el);
    await selectTwo(el);
    await userEvent.click(move(el));
    await el.updateComplete;
    const sheet = q(el, "[data-draft-move-sheet]");
    await moveSheetShown(el.shadowRoot!);
    expect(sheet.hasAttribute("data-sheet-panel")).toBe(panel);
    const drawn = moveSheetPanel(el.shadowRoot!).querySelector(".sheet")!.getBoundingClientRect();
    if (panel) {
      const column = q(el, "[data-draft-pane]").getBoundingClientRect();
      expect(drawn.left).toBeGreaterThanOrEqual(column.left - 1);
      expect(drawn.right).toBeLessThanOrEqual(column.right + 1);
      expect(drawn.bottom).toBeLessThanOrEqual(move(el).getBoundingClientRect().top + 1);
    } else {
      expect(drawn.left).toBeLessThanOrEqual(1);
      expect(drawn.right).toBeGreaterThanOrEqual(width - 1);
      // The sheet rises into place as it opens.
      await expect
        .poll(
          () =>
            moveSheetPanel(el.shadowRoot!).querySelector(".sheet")!.getBoundingClientRect().bottom,
        )
        .toBeCloseTo(height, 0);
    }
  },
);

it("Move opens a sheet headed Move to: one row per course, its pill word at the right, and a tap moves", async () => {
  const { el, draft } = await open();
  await selectTwo(el);
  await userEvent.click(move(el));
  await el.updateComplete;
  const sheet = q(el, "[data-draft-move-sheet]");
  await moveSheetShown(el.shadowRoot!);
  expect(el.shadowRoot!.querySelector("wt-dialog[data-draft-move-sheet]")).toBeNull();
  expect(sheet.localName).toBe("wt-step-sheet");
  expect(sheet.shadowRoot!.querySelector("h2")!.textContent).toBe("Move to");
  const choices = [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-move-to]")];
  expect(choices.map((choice) => choice.localName)).toEqual(choices.map(() => "button"));
  expect(choices.every((choice) => choice.hasAttribute("data-row-choice"))).toBe(true);
  const rows = choices.map((choice) => {
    const rowsIn = choice.querySelectorAll("wt-menu-row");
    expect(rowsIn).toHaveLength(1);
    return [choice.dataset.draftMoveTo, rowsIn[0]!.label, String(rowsIn[0]!.value)];
  });
  expect(rows).toEqual([
    ["fire", "No course · 1", "sends now"],
    ["new:1", "No course · 2", "held · fire later"],
    ["new:2", "No course · 3", "held · fire later"],
    ["join:g3", "No course · Joins Group 3", "held · fire later"],
    ["join:g4", "Joins Group 4", ""],
    ["new", "New course", ""],
  ]);
  await userEvent.click(q(el, '[data-draft-move-to="new:2"]'));
  await el.updateComplete;
  await baskets(el);
  expect(places(draft)).toEqual([
    { kind: "fire" },
    { kind: "new", slot: 2 },
    { kind: "new", slot: 2 },
    { kind: "join", groupId: "g3" },
  ]);
  await moveSheetShown(el.shadowRoot!, false);
  expect(header(el).open).toBe(false);
});

it("Move to's New course row is teal with the plus icon before its words, as the bills sheet's New bill is; a course row is not", async () => {
  const { el } = await open();
  await selectTwo(el);
  await userEvent.click(move(el));
  await el.updateComplete;
  await moveSheetShown(el.shadowRoot!);
  const choice = q(el, '[data-draft-move-to="new"]');
  const label = (of: HTMLElement) =>
    getComputedStyle(of.querySelector("wt-menu-row")!.shadowRoot!.querySelector(".label")!);
  expect(choice.querySelector("wt-menu-row")!.label).toBe("New course");
  expect(label(choice).color).toBe(colourOf(el, "--wt-color-primary-text"));
  const icon = choice.querySelector<HTMLElement>(":scope > wt-icon")!;
  expect(icon.getAttribute("name")).toBe("plus");
  expect(icon.getAttribute("aria-hidden")).toBe("true");
  expect(getComputedStyle(icon).color).toBe(colourOf(el, "--wt-color-primary"));
  expect(icon.getBoundingClientRect().right).toBeLessThanOrEqual(
    choice
      .querySelector("wt-menu-row")!
      .shadowRoot!.querySelector(".label")!
      .getBoundingClientRect().left,
  );
  const course = q(el, '[data-draft-move-to="fire"]');
  expect(label(course).color).toBe(colourOf(el, "--wt-color-text"));
});

it("Move to marks the course the ticked dishes are all in with a teal check, and none when they are in two", async () => {
  const { el } = await open();
  await holdRow(el, 1);
  expect(ticked(el)).toEqual([1]);
  await userEvent.click(move(el));
  await el.updateComplete;
  await moveSheetShown(el.shadowRoot!);
  const marked = () =>
    [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-move-to]")]
      .filter((choice) => {
        const check = choice.querySelector(":scope > [data-row-check]");
        return check !== null && check.checkVisibility({ visibilityProperty: true });
      })
      .map((choice) => choice.dataset.draftMoveTo);
  expect(marked()).toEqual(["new:1"]);
  const current = q(el, '[data-draft-move-to="new:1"]');
  expect(current.getAttribute("aria-current")).toBe("true");
  const check = current.querySelector<HTMLElement>(":scope > [data-row-check]")!;
  expect(getComputedStyle(check).color).toBe(colourOf(el, "--wt-color-primary"));
  // Every row's words start in one column, the New course row's included.
  const starts = [...el.shadowRoot!.querySelectorAll("[data-draft-move-to] > wt-menu-row")].map(
    (row) => Math.round(row.shadowRoot!.querySelector(".label")!.getBoundingClientRect().left),
  );
  expect(new Set(starts).size).toBe(1);
  await userEvent.keyboard("{Escape}");
  await moveSheetShown(el.shadowRoot!, false);
  await userEvent.click(rowButton(el, 2));
  await el.updateComplete;
  await baskets(el);
  await userEvent.click(move(el));
  await el.updateComplete;
  await moveSheetShown(el.shadowRoot!);
  expect(marked()).toEqual([]);
  expect(el.shadowRoot!.querySelector("[data-draft-move-to][aria-current]")).toBeNull();
});

it("Move to's rows put their icon and words where the bills sheet puts New bill's", async () => {
  /** Where a row's icon starts in it, and how far after the icon its words start. */
  const spacing = (choice: Element) => {
    const row = choice.getBoundingClientRect();
    const icon = choice.querySelector(":scope > wt-icon")!.getBoundingClientRect();
    const words = choice
      .querySelector("wt-menu-row")!
      .shadowRoot!.querySelector(".label")!
      .getBoundingClientRect();
    return { icon: icon.left - row.left, words: words.left - icon.right };
  };
  const bills = await mount({
    orderId: "wo-1",
    party: switcherParty,
    bills: [partyBill("wo-1", 1, "38.50"), partyBill("wo-2", 2, "12.00")],
  });
  await leaveMenuSheet(bills.el);
  const switcher = q(bills.el, "[data-bill-switcher]");
  await userEvent.click(switcher.shadowRoot!.querySelector("button")!);
  const newBill = spacing(switcher.querySelector("[data-new-bill]")!);
  expect(newBill.icon).toBeGreaterThan(0);
  expect(newBill.words).toBeGreaterThan(0);
  cleanupWidgets();

  const { el } = await open();
  await holdRow(el, 1);
  await userEvent.click(move(el));
  await el.updateComplete;
  await moveSheetShown(el.shadowRoot!);
  for (const key of ["new:1", "new"]) {
    const drawn = spacing(q(el, `[data-draft-move-to="${key}"]`));
    expect(drawn.icon, key).toBeCloseTo(newBill.icon, 0);
    expect(drawn.words, key).toBeCloseTo(newBill.words, 0);
  }
});

it("a bill print in progress greys the foot and keeps the ticks", async () => {
  const { el } = await open();
  await selectTwo(el);
  el.busy = true;
  await el.updateComplete;
  await baskets(el);
  for (const button of [bin(el), move(el), sendThese(el)]) expect(button.disabled).toBe(true);
  expect(header(el).open).toBe(true);
  expect(ticked(el)).toEqual([1, 2]);
  el.busy = false;
  await el.updateComplete;
  for (const button of [bin(el), move(el), sendThese(el)]) expect(button.disabled).toBe(false);
});

it("a device zone that does not allow draft actions greys all three", async () => {
  const { el } = await open();
  await selectTwo(el);
  el.draftActionsAllowed = false;
  await el.updateComplete;
  for (const button of [bin(el), move(el), sendThese(el)]) expect(button.disabled).toBe(true);
});

it("at 390×844 the foot and the Undo bar are both whole, and a tap at Undo lands on Undo", async () => {
  await page.viewport(390, 844);
  const { el } = await open("390px");
  await showView(el, "order", { ifShown: true });
  await baskets(el);
  await holdRow(el, 0);
  await userEvent.click(rowButton(el, 1));
  await el.updateComplete;
  await userEvent.click(bin(el));
  await el.updateComplete;
  await holdRow(el, 0);
  const undo = undoBar(el).querySelector<HTMLElement>("[data-undo]")!;
  for (const part of [undoBar(el), foot(el)]) {
    const box = part.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(844);
    expect(box.right).toBeLessThanOrEqual(390);
  }
  expect(undoBar(el).getBoundingClientRect().bottom).toBeLessThanOrEqual(
    foot(el).getBoundingClientRect().top,
  );
  const box = undo.getBoundingClientRect();
  const at = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  expect(el.shadowRoot!.elementFromPoint(at.x, at.y)).toBe(undo);
});

async function startSent(el: TillTableOrderScreen) {
  el.party = switcherParty;
  el.bills = [partyBill("wo-4", 1, "38.50")];
  await el.updateComplete;
  const target = await sentDetailsButton(
    el.shadowRoot!.querySelector("till-sent-orders")!,
    "l-croq",
    "fired",
  );
  const at = await hold(target);
  pointer(window, "pointerup", at);
  vi.useRealTimers();
  await el.updateComplete;
  expect(status(el)).toBe(t("table.selected_count").replace("{n}", "2"));
}

it("sent selection counts only the unserved part of a partly served dish and drops vanished dishes without a draft", async () => {
  const { el } = await open();
  el.draftStore = null;
  await startSent(el);
  expect(el.shadowRoot!.querySelector("[data-order-top-bar]")).toBeNull();
  (await sentDetailsButton(el.shadowRoot!.querySelector("till-sent-orders")!, "l-coffee")).click();
  await el.updateComplete;
  expect(status(el)).toBe("3 selected");
  const panel = el.shadowRoot!.querySelector("till-sent-orders")!;
  expect(panel.shadowRoot!.querySelector('[data-sent-select="l-salad"]')).toBeNull();
  await panel.updateComplete;
  expect(panel.shadowRoot!.querySelector("[data-sent-dish-sheet][data-open]")).toBeNull();
  el.currentOrders = { ...el.currentOrders!, groups: [], revision: 8 };
  await el.updateComplete;
  expect(status(el)).toBe("1 selected");
  (await sentDetailsButton(el.shadowRoot!.querySelector("till-sent-orders")!, "l-coffee")).click();
  await el.updateComplete;
  expect(header(el).open).toBe(false);
});

it.each(["cancel", "escape", "bill", "settled", "visit", "party", "another party"])(
  "%s clears sent selection alongside new dishes",
  async (end) => {
    const { el } = await open();
    await startSent(el);
    await holdRow(el, 1);
    expect(ticked(el)).toEqual([]);
    expect(status(el)).toBe("2 selected");
    if (end === "cancel") await userEvent.click(header(el).shadowRoot!.querySelector("wt-button")!);
    if (end === "escape") {
      q(el, "#draft-title").focus();
      await userEvent.keyboard("{Escape}");
    }
    if (end === "bill") el.orderId = "other";
    if (end === "visit") el.serviceVisit++;
    if (end === "another party") el.party = { ...switcherParty, id: "another" };
    if (end === "party") el.party = null;
    if (end === "settled") el.bills = [partyBill("wo-4", 1, "0.00", { status: "settled" })];
    await el.updateComplete;
    expect(header(el).open).toBe(false);
  },
);

it("keeps new dishes visible without their grips or tick boxes while choosing sent dishes", async () => {
  const { el } = await open();
  const grips = () =>
    [
      ...el.shadowRoot!.querySelectorAll(
        "[data-draft-grip], [data-draft-course-grip], [data-draft-select]",
      ),
    ].filter((node) => node.checkVisibility());
  expect(grips().length).toBeGreaterThan(0);
  await startSent(el);
  expect(rowButton(el, 1).checkVisibility()).toBe(true);
  expect(grips().length).toBe(0);
  await userEvent.click(header(el).shadowRoot!.querySelector("wt-button")!);
  expect(grips().length).toBeGreaterThan(0);
});

it("explains an unavailable Station in the foot even with no new dishes", async () => {
  const { el } = await open();
  el.draftStore = null;
  await startSent(el);
  const button = el.shadowRoot!.querySelector<HTMLElement>("[data-selected-station]");
  expect(button).not.toBeNull();
  expect(button!.hasAttribute("unavailable")).toBe(true);
  await userEvent.click(button!);
  expect(el.shadowRoot!.querySelector("[slot=message][role=alert]")?.textContent).toContain(
    "Croquetas has already been served",
  );
  expect(status(el)).toBe("2 selected");
});

it.each(["en", "es"] as const)(
  "counts several served dishes in the Station refusal in %s",
  async (locale) => {
    const { el } = await open();
    setLocale(locale);
    const orders = structuredClone(el.currentOrders!);
    const salad = orders.groups
      .flatMap((group) => group.rows)
      .find((row) => row.lineId === "l-salad")!;
    Object.assign(salad, { quantity: "2.000", servedAt: null });
    el.currentOrders = orders;
    await startSent(el);
    el.sentSelection.toggle(["l-salad"]);
    await el.updateComplete;
    await userEvent.click(q(el, "[data-selected-station]"));
    expect(el.shadowRoot!.querySelector("[slot=message][role=alert]")?.textContent).toContain(
      t("table.several_served", locale).replace("{n}", "3"),
    );
  },
);

it("selects a paid dish on hold for cancellation only", async () => {
  const { el } = await open();
  el.party = switcherParty;
  el.bills = [partyBill("wo-4", 1, "0.00", { status: "settled" })];
  for (const row of el.currentOrders!.groups[0]!.rows) row.billStatus = "settled";
  await el.updateComplete;
  const panel = el.shadowRoot!.querySelector("till-sent-orders")!;
  const target = await sentDetailsButton(panel, "l-croq", "fired");
  const at = await hold(target);
  vi.useRealTimers();
  pointer(window, "pointerup", at);
  await frames(3);
  expect(panel.shadowRoot!.querySelector("[data-sent-select]")).not.toBeNull();
  expect(target.closest("li")!.hasAttribute("data-open")).toBe(false);
  expect(status(el)).toBe("2 selected");
  expect(panel.shadowRoot!.querySelector('[data-sent-select="l-salad"]')).toBeNull();
  const cancel = vi.fn();
  el.addEventListener("cancel-item", cancel);
  q(el, "[data-selected-cancel]")!.click();
  expect(cancel.mock.calls[0]![0].detail.selection).toMatchObject({
    count: 2,
    summary: "Croquetas\u00a0×\u00a02",
  });
  expect(el.shadowRoot!.querySelector("[data-selected-cancel]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-selected-station]")).toBeNull();
});

it("keeps the selection when Escape belongs to a dialog", async () => {
  const { el } = await open();
  await startSent(el);
  const dialog = document.createElement("dialog");
  el.shadowRoot!.append(dialog);
  dialog.showModal();
  expect(el.shadowRoot!.activeElement).toBe(dialog);
  await userEvent.keyboard("{Escape}");
  expect(status(el)).toBe("2 selected");
  expect(dialog.open).toBe(false);
});

it("keeps Serve all Undo above the full-width pair of sent actions", async () => {
  const { el } = await open();
  const undo = document.createElement("button");
  undo.slot = "served-undo";
  undo.textContent = "Undo";
  el.append(undo);
  el.servedUndoPending = true;
  await startSent(el);
  const station = q(el, "[data-selected-station]").getBoundingClientRect();
  const cancel = q(el, "[data-selected-cancel]").getBoundingClientRect();
  expect(cancel.right).toBeLessThanOrEqual(station.left);
  expect(cancel.width).toBeGreaterThan(foot(el).getBoundingClientRect().width * 0.4);
  expect
    .soft(station.width + cancel.width)
    .toBeGreaterThan(foot(el).getBoundingClientRect().width * 0.9);
  expect(undo.checkVisibility()).toBe(true);
  expect(undo.getBoundingClientRect().bottom).toBeLessThanOrEqual(station.top);
});

it("never submits just the surviving row when a selected dish is missing", async () => {
  const { el } = await open();
  const rows = sentSections(el.currentOrders!, el.orderId!).flatMap((section) => section.rows);
  expect(selectedRows(rows, new Set(["l-coffee"]))).toEqual([{ lineId: "l-coffee" }]);
  expect(selectedRows(rows, new Set(["l-coffee", "gone"]))).toEqual([]);
});
