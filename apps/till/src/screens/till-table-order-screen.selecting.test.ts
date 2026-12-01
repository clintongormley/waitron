import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtSelectingHeader } from "@waitron/ui";
import type { PartyAllergyRead } from "@waitron/module";
import type { TableParty } from "../api/floor-api.js";
import type { TillBasket } from "../widgets/basket.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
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
import { beer, flan, mount, showView } from "./till-table-order-screen.test-helpers.js";
import { scrollAreaOf } from "../widgets/row-text.js";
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

const header = (el: TillTableOrderScreen) => q(el, "wt-selecting-header") as WtSelectingHeader;
const status = (el: TillTableOrderScreen) =>
  header(el).shadowRoot!.querySelector('[role="status"]')!.textContent!.trim();
const box = (el: TillTableOrderScreen, index: number) => q(el, `[data-draft-select="${index}"]`);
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
const opened = (el: TillTableOrderScreen) => el.shadowRoot!.querySelector("[data-draft-open]");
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
  expect(el.shadowRoot!.querySelector(".head-actions")).toBeNull();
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
  expect(el.shadowRoot!.querySelector(".head-actions")).toBeNull();
  scrollAreaOf(el).scrollTop = 0;
  const allergy = q(el, "[data-allergy-heading]");
  const gone = q(el, "[data-bill-gone]");
  expect(allergy).toBeVisible();
  expect(gone).toBeVisible();
  const bottom = header(el).getBoundingClientRect().bottom;
  expect(allergy.getBoundingClientRect().top).toBeGreaterThanOrEqual(bottom);
  expect(gone.getBoundingClientRect().top).toBeGreaterThanOrEqual(bottom);
});

it("rows already ticked by their box stay ticked when a hold starts selecting", async () => {
  const { el } = await open();
  await userEvent.click(box(el, 1));
  await holdRow(el, 0);
  expect(ticked(el)).toEqual([0, 1]);
  expect(status(el)).toBe("3 selected");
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
