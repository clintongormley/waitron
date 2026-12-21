import type { WtRowActions, WtStepper } from "@waitron/ui";
import { layerLeaving } from "@waitron/ui/src/leaving-layer.js";
import { actionSheetPart, endSlide, frames, slidIn } from "@waitron/ui/src/test-helpers.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import { cleanupWidgets, pageAt, pressTick, resetPage } from "../widgets/test-helpers.js";
import {
  beer,
  burger,
  flan,
  ham,
  mount,
  resized,
  showView,
  store,
} from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);
afterEach(resetPage);

const split = (el: TillTableOrderScreen, index = 0) =>
  el.shadowRoot!.querySelector<HTMLButtonElement>(`[data-split-draft-line="${index}"]`);

const fold = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<HTMLButtonElement>("[data-fold-draft-family]");

const familyRow = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<HTMLButtonElement>("[data-draft-family]");

async function expandedUnits() {
  const result = await draftWithUnits();
  await userEvent.click(split(result.el)!);
  await result.el.updateComplete;
  return result;
}

async function draftWithUnits() {
  const { el } = await mount();
  const draft = store(el);
  draft.addProduct(beer, "3");
  await el.updateComplete;
  await showView(el, "order");
  return { el, draft };
}

it("splits from a trailing chevron instead of a separate tool under the row", async () => {
  const { el, draft } = await draftWithUnits();
  const control = split(el)!;
  expect(control.getAttribute("slot")).toBe("end-0");
  expect(control.textContent!.trim()).toBe("");
  expect(control.querySelector('wt-icon[name="chevron-down"]')).not.toBeNull();
  expect(control.getAttribute("aria-label")).toBe("Split quantity · Beer");
  await userEvent.click(control);
  await el.updateComplete;
  expect(draft.lines.map((line) => [line.product.name, line.quantity, line.noMerge])).toEqual([
    ["Beer", "1", true],
    ["Beer", "1", true],
    ["Beer", "1", true],
  ]);
  expect(split(el)).toBeNull();
});

it("follows the shown line identity if an earlier line disappears before its click", async () => {
  const { el } = await mount();
  const draft = store(el);
  draft.addProduct(flan, "2");
  draft.addProduct(beer, "3");
  await el.updateComplete;
  const control = split(el, 1)!;
  draft.removeLine(0);
  control.click();
  expect(draft.lines.map((line) => [line.product.name, line.quantity])).toEqual([
    ["Beer", "1"],
    ["Beer", "1"],
    ["Beer", "1"],
  ]);
});

it("a removed row's old chevron cannot split the row that took its index", async () => {
  const { el, draft } = await draftWithUnits();
  draft.addProduct(flan, "2");
  await el.updateComplete;
  const control = split(el)!;
  draft.removeLine(0);
  control.click();
  expect(draft.lines.map((line) => [line.product.name, line.quantity])).toEqual([["Flan", "2"]]);
});

it("a previous bill's chevron cannot change either bill before the next render", async () => {
  const { el, draft } = await draftWithUnits();
  const control = split(el)!;
  const other = new DraftStore();
  other.addProduct(flan, "2");
  el.draftStore = other;
  control.click();
  expect(draft.lines.map((line) => line.quantity)).toEqual(["3"]);
  expect(other.lines.map((line) => line.quantity)).toEqual(["2"]);
});

it.each(["sending", "locked", "group-command"] as const)(
  "an old chevron cannot split while %s takes editing authority",
  async (busy) => {
    const { el, draft } = await draftWithUnits();
    const control = split(el)!;
    if (busy === "sending") draft.sending = true;
    else if (busy === "locked") draft.lockEdits();
    else el.groupCommandBusy = true;
    control.click();
    expect(draft.lines.map((line) => line.quantity)).toEqual(["3"]);
  },
);

it("does not offer unit splitting for measured, single or fractional quantities", async () => {
  const { el } = await mount();
  store(el).loadFrom(store(el).id, [
    { product: ham, quantity: "3" },
    { product: beer, quantity: "1" },
    { product: beer, quantity: "2.5" },
  ]);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelectorAll("[data-split-draft-line]")).toHaveLength(0);
});

it("A803: offers no split for a 200 ml line in a measure unit with no decimals", async () => {
  const { el } = await mount();
  const wine = {
    ...beer,
    id: "wine",
    menuItemId: "offer-wine",
    name: "Wine",
    unit: {
      id: "unit-ml",
      staffName: "Millilitre",
      staffAbbreviation: "ml",
      name: { en: "millilitre" },
      abbreviation: { en: "ml" },
      precision: 0,
      hardwareUnit: null,
      measure: true as const,
    },
  };
  store(el).loadFrom(store(el).id, [
    { product: wine, quantity: "200" },
    { product: beer, quantity: "2" },
  ]);
  await el.updateComplete;
  expect(
    [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-split-draft-line]")].map(
      (control) => control.dataset.splitDraftLine,
    ),
  ).toEqual(["1"]);
  await showView(el, "menu");
  expect(
    el.shadowRoot!.querySelector("[data-menu-foot-new]")!.textContent!.replace(/\s+/g, " ").trim(),
  ).toMatch(/^3 new · /);
});

it("folds the displayed portions without changing their saved lines", async () => {
  const { el, draft } = await expandedUnits();
  draft.lines[0]!.draftLineId = "saved-first";
  for (const line of draft.lines) line.note = "No salt";
  draft.markPersisted();
  const lines = [...draft.lines];
  const changed = vi.fn();
  draft.subscribe(changed);
  const header = fold(el)!;
  expect(header.getAttribute("aria-expanded")).toBe("true");
  await userEvent.click(header);
  await el.updateComplete;
  expect(fold(el)?.getAttribute("aria-expanded")).toBe("false");
  expect(familyRow(el)?.querySelector(".row-more")?.textContent?.trim()).toBe("No salt");
  expect(draft.lines).toEqual(lines);
  expect(draft.lines[0]).toBe(lines[0]);
  expect(draft.total).toBe("9.00");
  expect(draft.dirty).toBe(false);
  expect(changed).not.toHaveBeenCalled();
  await userEvent.click(fold(el)!);
  await el.updateComplete;
  expect(fold(el)?.getAttribute("aria-expanded")).toBe("true");
});

it("adds a matching menu tap to an already open family", async () => {
  const { el, draft } = await expandedUnits();
  draft.addMerging(beer, "1");
  await el.updateComplete;
  expect(fold(el)?.getAttribute("aria-expanded")).toBe("true");
  expect(familyRow(el)?.querySelector(".row-name")?.textContent?.trim()).toBe("Beer\u00a0×\u00a04");
  expect(draft.lines.map((line) => line.quantity)).toEqual(["1", "1", "1", "1"]);
});

it("folds the matching pair and keeps the third portion separate", async () => {
  const { el, draft } = await expandedUnits();
  draft.lines[0]!.extras = [
    { listId: "side", productId: "chips", name: "Chips", price: "0.50", quantity: 2 },
  ];
  draft.lines[1]!.extras = [...draft.lines[0]!.extras];
  draft.lines[0]!.note = draft.lines[1]!.note = "No salt";
  draft.lines[0]!.optionSnapshots = draft.lines[1]!.optionSnapshots = [
    {
      listName: { en: "Cooking" },
      listCustomerName: { en: "Temperature" },
      listKitchenName: "Temp",
      labelName: { en: "Medium" },
      labelCustomerName: { en: "Pink" },
      labelKitchenName: "MED",
    },
  ];
  draft.lines[2]!.extras = [
    { listId: "side", productId: "salad", name: "Salad", price: "2.00", quantity: 1 },
  ];
  el.requestUpdate();
  await el.updateComplete;
  await userEvent.click(fold(el)!);
  const control = fold(el)!;
  expect(control.getAttribute("aria-expanded")).toBe("false");
  expect(familyRow(el)!.querySelector(".row-name")?.textContent?.trim()).toBe("Beer\u00a0×\u00a02");
  expect(familyRow(el)!.querySelector(".row-more")?.textContent?.replace(/\s+/g, " ").trim()).toBe(
    "Chips × 2 · Medium · No salt",
  );
  expect(familyRow(el)!.querySelector(".row-price")?.textContent?.trim()).toBe("€8.00");
  const basket = control.closest("till-basket")!;
  await basket.updateComplete;
  expect(basket.shadowRoot!.querySelectorAll("[data-draft-row]")).toHaveLength(1);
  expect(basket.shadowRoot!.querySelector('[data-draft-row="2"]')?.textContent).toContain("Salad");
  const tick = el.shadowRoot!.querySelector<HTMLButtonElement>('[data-draft-select="0"]')!;
  await pressTick(tick);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-draft-remove]")?.getAttribute("aria-label")).toBe(
    "Remove 2",
  );
  await userEvent.keyboard("{Escape}");
  const first = draft.lines[0]!;
  expect(
    draft.setLineDetails(2, {
      quantity: "1",
      note: first.note!,
      selection: { extras: first.extras, optionSnapshots: first.optionSnapshots },
    }),
  ).toBe(true);
  await el.updateComplete;
  expect(familyRow(el)?.querySelector(".row-name")?.textContent?.trim()).toBe("Beer\u00a0×\u00a03");
});

it("keeps space above and below a folded summary that wraps on a phone", async () => {
  await pageAt(390, 844);
  const { el, draft } = await expandedUnits();
  await resized(el);
  for (const line of draft.lines)
    line.note = "No salt, please. Serve with ice and two separate glasses.";
  el.requestUpdate();
  await el.updateComplete;
  await userEvent.click(fold(el)!);

  const row = familyRow(el)!;
  const words = row.querySelector(".row-text")!.getBoundingClientRect();
  const summary = row.querySelector(".row-more")!;
  const text = document.createRange();
  text.selectNodeContents(summary.querySelector(".dot-part")!);
  expect(new Set([...text.getClientRects()].map(({ top }) => top)).size).toBeGreaterThan(1);
  const bounds = row.getBoundingClientRect();
  expect(words.top - bounds.top).toBeGreaterThanOrEqual(7);
  expect(bounds.bottom - words.bottom).toBeGreaterThanOrEqual(7);
});

it("draws the selected portion with a different fill from its neighbours", async () => {
  const { el } = await expandedUnits();
  const tick = el.shadowRoot!.querySelector<HTMLElement>('[data-draft-select="0"]')!;
  await pressTick(tick);
  await el.updateComplete;
  expect(tick.getAttribute("aria-checked")).toBe("true");
  const basket = fold(el)!.closest("till-basket")!;
  await basket.updateComplete;
  const selected = basket.shadowRoot!.querySelector('[data-draft-row="0"]')!.closest(".entry")!;
  const neighbour = basket.shadowRoot!.querySelector('[data-draft-row="1"]')!.closest(".entry")!;
  expect(getComputedStyle(selected).backgroundColor).not.toBe(
    getComputedStyle(neighbour).backgroundColor,
  );

  await userEvent.click(fold(el)!);
  await el.updateComplete;
  expect(fold(el)!.getAttribute("aria-checked")).toBe("true");
  expect(getComputedStyle(fold(el)!).backgroundColor).toBe(
    getComputedStyle(selected).backgroundColor,
  );
});

it("keeps a short kitchen note together when the folded line wraps", async () => {
  const { el, draft } = await expandedUnits();
  for (const line of draft.lines) {
    line.note = "No salt";
    line.extras = [
      { listId: "side", productId: "chips", name: "Chips", price: "0.50", quantity: 2 },
    ];
  }
  el.requestUpdate();
  await el.updateComplete;
  await userEvent.click(fold(el)!);

  const summary = familyRow(el)!.querySelector<HTMLElement>(".row-more")!;
  summary.style.inlineSize = "88px";
  const parts = summary.querySelectorAll(":scope > .dot-part");
  expect(parts[1]?.textContent?.trim()).toBe("No salt");
  const note = document.createRange();
  note.selectNodeContents(parts[1]!);
  expect(note.getClientRects()).toHaveLength(1);
  expect(note.getBoundingClientRect().top).toBeGreaterThan(parts[0]!.getBoundingClientRect().top);
});

it("keeps the separator beside the detail it follows when the folded line wraps", async () => {
  const { el, draft } = await expandedUnits();
  for (const line of draft.lines) {
    line.note = "Serve with ice";
    line.extras = [
      { listId: "side", productId: "chips", name: "Chips", price: "0.50", quantity: 2 },
    ];
  }
  el.requestUpdate();
  await el.updateComplete;
  await userEvent.click(fold(el)!);

  const summary = familyRow(el)!.querySelector<HTMLElement>(".row-more")!;
  const first = summary.querySelector(":scope > .dot-part")!;
  const words = first.querySelector(":scope > span:first-child")!;
  const dot = first.querySelector(":scope > .dot")!;
  summary.style.inlineSize = "max-content";
  summary.style.inlineSize = `${Math.ceil(first.getBoundingClientRect().width)}px`;
  const lastWord = [...words.getClientRects()].at(-1)!;
  const separator = dot.getBoundingClientRect();
  expect(lastWord.bottom).toBeGreaterThan(separator.top);
  expect(lastWord.top).toBeLessThan(separator.bottom);
});

it("keeps the keyboard focus outline clear of the selected portion's quantity", async () => {
  await pageAt(390, 844);
  const { el } = await expandedUnits();
  await resized(el);
  const tick = () => el.shadowRoot!.querySelector<HTMLElement>('[data-draft-select="0"]')!;
  await pressTick(tick());
  await el.updateComplete;
  const basket = fold(el)!.closest("till-basket")!;
  await basket.updateComplete;
  expect(tick().matches(":focus-visible")).toBe(true);
  expect(tick().getAttribute("aria-checked")).toBe("true");
  const quantity = basket.shadowRoot!.querySelector('[data-draft-row="0"] .row-name')!;
  const rightEdges = [tick(), tick().querySelector(".draft-select-box")!].flatMap((element) => {
    const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(element);
    return outlineStyle === "none"
      ? []
      : [
          element.getBoundingClientRect().right +
            parseFloat(outlineWidth) +
            parseFloat(outlineOffset),
        ];
  });
  expect(rightEdges).not.toHaveLength(0);
  expect(Math.max(...rightEdges)).toBeLessThanOrEqual(quantity.getBoundingClientRect().left);
});

it.each([false, true])(
  "a portion returns to the destination with its fold state intact (open %s)",
  async (open) => {
    const { el, draft } = await expandedUnits();
    const [first, leaving, third] = draft.lines;
    draft.setLinePlaces([1], { kind: "new", slot: 1 });
    await el.updateComplete;
    if (!open) await userEvent.click(fold(el)!);
    expect(familyRow(el)?.querySelector(".row-name")?.textContent?.trim()).toBe(
      "Beer\u00a0×\u00a02",
    );
    draft.setLinePlaces([1], { kind: "fire" });
    await el.updateComplete;
    expect(fold(el)?.getAttribute("aria-expanded")).toBe(String(open));
    expect(familyRow(el)?.querySelector(".row-name")?.textContent?.trim()).toBe(
      "Beer\u00a0×\u00a03",
    );
    expect(draft.lines).toEqual([first, leaving, third]);
  },
);

it("opens a portion's Options and Note without a quantity stepper", async () => {
  const { el } = await expandedUnits();
  const basket = fold(el)!.closest("till-basket")!;
  await basket.updateComplete;
  // A position among identically named Beer buttons can point to another portion by tap time.
  const portion = basket.shadowRoot!.querySelector<HTMLElement>('[data-draft-row="1"]')!;
  portion.dataset.testid = "middle-portion";
  await userEvent.click(page.getByTestId("middle-portion"));
  await expect.poll(() => basket.querySelector('[data-draft-open="1"]')).not.toBeNull();
  const controls = basket.querySelector('[data-draft-open="1"]')!;
  expect(controls.querySelector("[data-draft-open-options]")).toBeVisible();
  expect(controls.querySelector("[data-draft-open-note]")).toBeVisible();
  expect(controls.querySelector("wt-stepper")).toBeNull();
});

it("saves Options once for both portions in a folded group from separate splits", async () => {
  const { el } = await mount();
  const draft = store(el);
  draft.loadFrom(draft.id, [
    { product: burger, quantity: "2", note: "First table" },
    { product: burger, quantity: "2", note: "Second table" },
  ]);
  draft.splitLine(0);
  draft.splitLine(2);
  draft.setLineExtras(0, { note: "" });
  draft.setLineExtras(2, { note: "" });
  await el.updateComplete;
  await showView(el, "order");
  const basket = fold(el)!.closest("till-basket")!;
  await basket.updateComplete;
  const group = basket.querySelector<HTMLElement>('[data-draft-family="0"]')!;
  await userEvent.click(group);
  expect(fold(el)?.getAttribute("aria-expanded")).toBe("false");
  const options = basket.querySelector<HTMLElement>("[data-draft-open-options]");
  expect(options).toBeVisible();
  await userEvent.click(options!);
  await basket.updateComplete;
  const picker = basket.renderRoot.querySelector("till-modifier-picker")!;
  await picker.updateComplete;
  await userEvent.click(
    picker.renderRoot.querySelector<HTMLElement>("#label-list-cooked-label-rare")!,
  );
  const changed = vi.fn();
  draft.on("changed", changed);
  await userEvent.click(picker.renderRoot.querySelector<HTMLElement>(".confirm")!);
  expect(changed).toHaveBeenCalledOnce();
  expect(draft.lines.map((line) => line.options)).toEqual([
    [{ listId: "list-cooked", labelId: "label-rare" }],
    undefined,
    [{ listId: "list-cooked", labelId: "label-rare" }],
    undefined,
  ]);
  expect(draft.lines.map((line) => line.quantity)).toEqual(["1", "1", "1", "1"]);
});

it("keeps the folded count on the dish sheet and lets Options remove and restore the whole group", async () => {
  const { el, draft } = await expandedUnits();
  draft.addProduct(flan, "1");
  await el.updateComplete;
  await userEvent.click(fold(el)!);
  await userEvent.click(familyRow(el)!);
  const basket = familyRow(el)!.closest("till-basket")!;
  expect(basket.querySelector("wt-stepper")?.value).toBe(3);
  await userEvent.click(basket.querySelector<HTMLElement>("[data-draft-open-options]")!);
  const picker = basket.renderRoot.querySelector("till-modifier-picker")!;
  await picker.updateComplete;
  expect(picker.renderRoot.querySelector(".dish-options-quantity")).toBeNull();
  const remove = picker.renderRoot.querySelector<HTMLElement>("[data-remove-draft]");
  expect(remove).not.toBeNull();
  await userEvent.click(remove!);
  expect(draft.lines.map((line) => line.product.name)).toEqual(["Flan"]);
  await userEvent.click(el.renderRoot.querySelector<HTMLElement>("[data-undo]")!);
  expect(draft.lines.map((line) => [line.product.name, line.quantity])).toEqual([
    ["Beer", "1"],
    ["Beer", "1"],
    ["Beer", "1"],
    ["Flan", "1"],
  ]);
});

it("adds a portion to a folded group without changing the following dish", async () => {
  const { el, draft } = await expandedUnits();
  draft.addProduct(flan, "1");
  await el.updateComplete;
  await userEvent.click(fold(el)!);
  await userEvent.click(familyRow(el)!);
  const basket = familyRow(el)!.closest("till-basket")!;
  const stepper = basket.querySelector<WtStepper>("[data-draft-open] wt-stepper")!;
  await userEvent.click(stepper.renderRoot.querySelector<HTMLElement>('[data-step="1"]')!);
  expect(draft.lines.map((line) => [line.product.name, line.quantity])).toEqual([
    ["Beer", "1"],
    ["Beer", "1"],
    ["Beer", "1"],
    ["Beer", "1"],
    ["Flan", "1"],
  ]);
});

it("keeps the quantity sheet with the remaining dish when a folded group drops to one", async () => {
  const { el } = await mount();
  const draft = store(el);
  draft.loadFrom(draft.id, [{ product: beer, quantity: "2" }]);
  draft.splitLine(0);
  await el.updateComplete;
  await showView(el, "order");
  const basket = fold(el)!.closest("till-basket")!;
  await basket.updateComplete;
  await userEvent.click(basket.querySelector<HTMLElement>("[data-draft-family]")!);
  const stepper = () => basket.querySelector<WtStepper>("[data-draft-open] wt-stepper");
  await userEvent.click(stepper()!.renderRoot.querySelector<HTMLElement>('[data-step="-1"]')!);
  expect(draft.lines.map((line) => line.quantity)).toEqual(["1"]);
  await expect.poll(() => stepper()?.value).toBe(1);
  await expect
    .poll(() => basket.renderRoot.querySelector("wt-row-actions[data-open]"))
    .not.toBeNull();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => basket.renderRoot.querySelector("wt-row-actions[data-open]")).toBeNull();
  await userEvent.click(basket.renderRoot.querySelector<HTMLElement>("[data-draft-row]")!);
  await expect.poll(() => basket.querySelector("[data-draft-open-options]")).toBeVisible();
});

it.each(["closed", "sending", "locked", "in flight"] as const)(
  "keeps a folded group's sheet as it was while it slides away once %s, then empties it",
  async (closing) => {
    const { el } = await mount();
    const draft = store(el);
    draft.loadFrom(draft.id, [{ product: beer, quantity: "2" }]);
    draft.splitLine(0);
    await el.updateComplete;
    await showView(el, "order");
    const basket = fold(el)!.closest("till-basket")!;
    await basket.updateComplete;
    await userEvent.click(basket.querySelector<HTMLElement>("[data-draft-family]")!);
    const sheet = basket.querySelector<WtRowActions>("wt-row-actions[data-draft-dish-sheet]")!;
    const popup = sheet.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    await slidIn(actionSheetPart(popup));
    const shown = basket.querySelector("[data-draft-open]");
    expect(shown).not.toBeNull();
    const text = shown!.textContent;
    sheet.style.setProperty("--wt-duration-move", "9s");
    if (closing === "closed") sheet.hide();
    else if (closing === "sending") draft.sending = true;
    else if (closing === "locked") draft.lockEdits();
    else el.groupCommandBusy = true;
    await el.updateComplete;
    await basket.updateComplete;
    await frames(2);
    expect([popup.matches(":popover-open"), layerLeaving(popup)]).toEqual([true, true]);
    expect(basket.querySelector("[data-draft-open]")).toBe(shown);
    expect(shown!.textContent).toBe(text);
    await endSlide(popup, actionSheetPart(popup));
    expect(popup.matches(":popover-open")).toBe(false);
    expect(basket.querySelector("[data-draft-open]")).toBeNull();
  },
);

it("highlights a matching addition on its folded group", async () => {
  const { el, draft } = await expandedUnits();
  await userEvent.click(fold(el)!);
  draft.addMerging(beer, "1");
  await el.updateComplete;
  expect(fold(el)?.getAttribute("aria-expanded")).toBe("false");
  expect(familyRow(el)?.querySelector(".row-name")?.textContent?.trim()).toBe("Beer\u00a0×\u00a04");
  expect(fold(el)?.closest("[data-draft-family-latest]")).toBeVisible();
  expect(draft.lastAdded?.quantity).toBe("1");
});

it("keeps quantity controls for a counted line added to an open group", async () => {
  const { el, draft } = await expandedUnits();
  draft.addMerging(beer, "1");
  draft.addMerging(beer, "1");
  await el.updateComplete;
  const basket = fold(el)!.closest("till-basket")!;
  await basket.updateComplete;
  await userEvent.click(basket.shadowRoot!.querySelector<HTMLElement>('[data-draft-row="3"]')!);
  await expect.poll(() => basket.querySelector('[data-draft-open="3"] wt-stepper')).not.toBeNull();
  const stepper = basket.querySelector('[data-draft-open="3"] wt-stepper')!;
  expect(stepper).toBeVisible();
  await userEvent.click(stepper.shadowRoot!.querySelector<HTMLElement>('[data-step="-1"]')!);
  expect(draft.lines[3]!.quantity).toBe("1");
  expect(basket.querySelector('[data-draft-open="3"] wt-stepper')).toBe(stepper);
  expect(stepper.shadowRoot!.querySelector('[data-step="-1"]:enabled')).toBeVisible();
  await userEvent.click(stepper.shadowRoot!.querySelector<HTMLElement>('[data-step="1"]')!);
  await userEvent.keyboard("{Escape}");
  await userEvent.click(split(el, 3)!);
  expect(draft.lines.map((line) => line.quantity)).toEqual(["1", "1", "1", "1", "1"]);
});

it("uses the dish text color for diet labels on the highlighted folded group", async () => {
  const product = {
    ...burger,
    offeredModifiers: burger.offeredModifiers?.map((list) =>
      list.kind === "extras"
        ? {
            ...list,
            items: list.items.map((item) => ({
              ...item,
              name: "Chips",
              suitableFor: ["vegan" as const],
            })),
          }
        : list,
    ),
  };
  const extras = [
    { listId: "list-extras", productId: "p-bacon", name: "Chips", price: "1.00", quantity: 2 },
  ];
  const { el } = await mount();
  const draft = store(el);
  draft.addProduct(product, "2", { extras });
  await el.updateComplete;
  await showView(el, "order", { ifShown: true });
  await userEvent.click(split(el)!);
  await userEvent.click(fold(el)!);
  draft.addMerging(product, "1", { extras });
  await el.updateComplete;
  const group = familyRow(el)!;
  expect(group.querySelector(".row-more")?.textContent?.trim()).toMatch(
    /^Chips\u00a0×\u00a02\s+Vegan$/,
  );
  const label = group.querySelector("[data-diet=vegan]")!;
  expect(label).toBeVisible();
  expect(getComputedStyle(label).color).toBe(
    getComputedStyle(group.querySelector(".row-name")!).color,
  );
});

it("starts selecting from the folded group's keyboard checkbox", async () => {
  const { el } = await expandedUnits();
  await userEvent.click(fold(el)!);
  const tick = el.shadowRoot!.querySelector<HTMLButtonElement>('[data-draft-select="0"]')!;
  expect(tick?.getAttribute("aria-label")).toContain("Beer\u00a0×\u00a03");
  tick.focus();
  await userEvent.keyboard(" ");
  await el.updateComplete;
  expect(fold(el)?.getAttribute("aria-checked")).toBe("true");
  await expect.poll(() => familyRow(el)?.matches(":focus")).toBe(true);
  expect(el.shadowRoot!.querySelector("[data-draft-remove]")?.getAttribute("aria-label")).toBe(
    "Remove 3",
  );
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => fold(el)?.getAttribute("aria-expanded")).toBe("false");
  await expect.poll(() => familyRow(el)?.matches(":focus")).toBe(true);
});

it("reveals a folded portion's warning and holds the group open", async () => {
  const { el, draft } = await expandedUnits();
  await userEvent.click(fold(el)!);
  const control = fold(el)!;
  expect(control.getAttribute("aria-expanded")).toBe("false");
  const basket = control.closest("till-basket")!;
  draft.lines[1]!.unavailableOnServer = true;
  el.requestUpdate();
  await el.updateComplete;
  await basket.updateComplete;
  expect(fold(el)?.getAttribute("aria-expanded")).toBe("true");
  expect(fold(el)?.querySelector("wt-icon")).toBeNull();
  expect(basket.shadowRoot!.querySelector('[data-draft-row="1"] .not-offered')).toBeVisible();
});

it("keeps the destination folded when the most recently added dish moves there", async () => {
  const { el, draft } = await expandedUnits();
  await userEvent.click(fold(el)!);
  draft.addMerging(beer, "1");
  draft.setLinePlaces([3], { kind: "new", slot: 1 });
  await el.updateComplete;
  expect(fold(el)?.getAttribute("aria-expanded")).toBe("false");
  draft.setLinePlaces([3], { kind: "fire" });
  await el.updateComplete;
  expect(familyRow(el)?.querySelector(".row-name")?.textContent?.trim()).toBe("Beer\u00a0×\u00a04");
  expect(fold(el)?.getAttribute("aria-expanded")).toBe("false");
});

it("starts a fresh read of separate saved portions folded", async () => {
  const { el, draft } = await expandedUnits();
  draft.loadFrom(
    draft.id,
    draft.lines.map((line, index) => ({ ...line, draftLineId: `saved-${index}` })),
  );
  await el.updateComplete;
  expect(fold(el)?.getAttribute("aria-expanded")).toBe("false");
  expect(familyRow(el)?.querySelector(".row-name")?.textContent?.trim()).toBe("Beer\u00a0×\u00a03");
});

it.each(["sending", "locked", "group-command", "other-bill", "removed-screen"] as const)(
  "an old family header cannot fold after %s takes authority",
  async (busy) => {
    const { el, draft } = await expandedUnits();
    const header = fold(el);
    expect(header).not.toBeNull();
    if (busy === "sending") draft.sending = true;
    else if (busy === "locked") draft.lockEdits();
    else if (busy === "group-command") el.groupCommandBusy = true;
    else if (busy === "other-bill") el.draftStore = new DraftStore();
    else el.remove();
    header!.click();
    expect(draft.lines.map((line) => line.quantity)).toEqual(["1", "1", "1"]);
  },
);

it("on a pay-first table, where a tick does not start selecting, clears a partial family selection when folding so the tick cannot take in extra units", async () => {
  const { el, draft } = await expandedUnits();
  el.tablePayFirst = true;
  await el.updateComplete;
  await pressTick(el.shadowRoot!.querySelector<HTMLElement>('[data-draft-select="2"]')!);
  await el.updateComplete;
  expect(fold(el)).not.toBeNull();
  await userEvent.click(fold(el)!);
  await el.updateComplete;
  expect(draft.lines.map((line) => line.quantity)).toEqual(["1", "1", "1"]);
  expect(
    el.shadowRoot!.querySelector('[data-draft-select="0"]')!.getAttribute("aria-checked"),
  ).toBe("false");
});

it("on a pay-first table, keeps the folded line selected when every expanded unit was ticked", async () => {
  const { el, draft } = await expandedUnits();
  el.tablePayFirst = true;
  await el.updateComplete;
  const ticks = [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-select]")];
  expect(ticks).toHaveLength(3);
  for (const tick of ticks) await userEvent.click(tick);
  await el.updateComplete;
  expect(fold(el)).not.toBeNull();
  await userEvent.click(fold(el)!);
  await el.updateComplete;
  expect(draft.lines.map((line) => line.quantity)).toEqual(["1", "1", "1"]);
  expect(
    el.shadowRoot!.querySelector('[data-draft-select="0"]')!.getAttribute("aria-checked"),
  ).toBe("true");
});

it("at an ordinary table, where a tick starts selecting, tapping the dish's own row with one unit ticked ticks every unit and folds nothing; tapping it again unticks them all and ends selecting", async () => {
  const { el, draft } = await expandedUnits();
  const checked = () =>
    [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-draft-select]")].map((tick) =>
      tick.getAttribute("aria-checked"),
    );
  await pressTick(el.shadowRoot!.querySelector<HTMLElement>('[data-draft-select="2"]')!);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-selection-foot]")).not.toBeNull();
  expect(checked()).toEqual(["false", "false", "true"]);
  expect(fold(el)!.getAttribute("aria-checked")).toBe("false");
  await userEvent.click(fold(el)!);
  await el.updateComplete;
  expect(draft.lines.map((line) => line.quantity)).toEqual(["1", "1", "1"]);
  expect(checked()).toEqual(["true", "true", "true"]);
  expect(fold(el)!.getAttribute("aria-checked")).toBe("true");
  await userEvent.click(fold(el)!);
  await el.updateComplete;
  expect(draft.lines.map((line) => line.quantity)).toEqual(["1", "1", "1"]);
  expect(checked()).toEqual(["false", "false", "false"]);
  expect(el.shadowRoot!.querySelector("[data-selection-foot]")).toBeNull();
});
