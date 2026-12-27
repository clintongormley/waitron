import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import {
  actionSheetPart,
  endSlide,
  endSlideOf,
  frames,
  slidIn,
} from "@waitron/ui/src/test-helpers.js";
import { layerLeaving } from "@waitron/ui/src/leaving-layer.js";
import type { WtDishFacts, WtStepper } from "@waitron/ui";
import { DraftStore, DraftSync } from "../state/draft-sync.js";
import type { TillBasket } from "../widgets/basket.js";
import type { TillModifierPicker } from "../widgets/modifier-picker.js";
import {
  cleanupWidgets,
  draftServer,
  expectSlidesAway,
  pickerCancel,
  pressTick,
  resizeTestWindow,
} from "../widgets/test-helpers.js";
import { es } from "../i18n/strings.js";
import { fill, setLocale } from "../i18n/t.js";
import {
  beer,
  burger,
  flan,
  ham,
  menuOf,
  mount,
  resized,
  scrollSettled,
  showView,
  shownView,
  cancelSelecting,
} from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import type { OrderLine } from "../state/working-order.js";
import { usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

beforeEach(async () => {
  setLocale("en");
  await page.viewport(1280, 1800);
});
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
});

async function open(lines: OrderLine[] = [], tablePayFirst = false) {
  const draft = new DraftStore();
  draft.loadFrom(
    "draft",
    lines.length > 0
      ? lines
      : [
          { product: beer, quantity: "2", place: { kind: "fire" } },
          { product: flan, quantity: "1", place: { kind: "new", slot: 1 } },
        ],
  );
  const { el } = await mount({ draftStore: draft, tablePayFirst });
  await resizeTestWindow(1280);
  el.style.width = "1280px";
  await resized(el);
  await settled(el);
  return { el, draft };
}

async function settled(el: TillTableOrderScreen) {
  await el.updateComplete;
  for (const basket of el.shadowRoot!.querySelectorAll<TillBasket>("till-basket"))
    await basket.updateComplete;
}

const basketOf = (el: TillTableOrderScreen, index: number) =>
  [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")].find((basket) =>
    basket.lineIndexes?.includes(index),
  )!;
const row = (el: TillTableOrderScreen, index: number) =>
  basketOf(el, index).shadowRoot!.querySelector<HTMLButtonElement>(`[data-draft-row="${index}"]`)!;
const controls = (el: TillTableOrderScreen, index: number) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-draft-open="${index}"]`);
const stepper = (el: TillTableOrderScreen, index: number) =>
  controls(el, index)?.querySelector<WtStepper>("wt-stepper") ?? null;
const step = (el: TillTableOrderScreen, index: number, delta: -1 | 1) =>
  stepper(el, index)!.shadowRoot!.querySelector<HTMLButtonElement>(`[data-step="${delta}"]`)!;
const sheet = (el: TillTableOrderScreen, index: number) =>
  row(el, index).closest("wt-row-actions")!;
const sheetBody = (el: TillTableOrderScreen, index: number) =>
  actionSheetPart(sheet(el, index).shadowRoot!);
const removeRow = (el: TillTableOrderScreen, index: number) =>
  controls(el, index)!.querySelector<HTMLButtonElement>("[data-draft-open-remove]")!;
async function closeDishSheet(el: TillTableOrderScreen, index: number) {
  sheet(el, index).hide();
  await vi.waitFor(() => expect(controls(el, index)).toBeNull());
}
const options = (el: TillTableOrderScreen, index: number) =>
  controls(el, index)!.querySelector<HTMLButtonElement>("[data-draft-open-options]")!;
const note = (el: TillTableOrderScreen, index: number) =>
  controls(el, index)!.querySelector<HTMLButtonElement>("[data-draft-open-note]")!;
const picker = (el: TillTableOrderScreen, index: number) =>
  basketOf(el, index).shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker");

async function tapRow(el: TillTableOrderScreen, index: number) {
  await userEvent.click(row(el, index));
  await settled(el);
  await stepper(el, index)?.updateComplete;
  if (controls(el, index) !== null) await slidIn(sheetBody(el, index));
}

/** Dish 0's open sheet, slowed so that its slide away can be read. */
function slowedSheet(el: TillTableOrderScreen) {
  const popup = sheet(el, 0).shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  const shown = controls(el, 0)!;
  sheet(el, 0).style.setProperty("--wt-duration-move", "9s");
  return { popup, shown, text: shown.textContent };
}

/** Holds that the sheet is sliding away still showing what it showed, then empty once it has gone. */
async function expectSlidAwayAsItWas(
  el: TillTableOrderScreen,
  { popup, shown, text }: ReturnType<typeof slowedSheet>,
) {
  await frames(2);
  expect([popup.matches(":popover-open"), layerLeaving(popup)]).toEqual([true, true]);
  expect(controls(el, 0)).toBe(shown);
  expect(shown.textContent).toBe(text);
  await endSlide(popup, actionSheetPart(popup));
  expect(popup.matches(":popover-open")).toBe(false);
  expect(controls(el, 0)).toBeNull();
}

it("a sold-out unsent dish shows why and can only be reduced or removed", async () => {
  const { el, draft } = await open();
  draft.setLineQuantity(1, "2");
  draft.setBlocked([undefined, "unavailable"]);
  await settled(el);
  await tapRow(el, 1);
  const facts = controls(el, 1)!.querySelector<WtDishFacts>("wt-dish-facts")!;
  expect
    .soft(facts.renderRoot.querySelector('[part="subtitle"]')!.textContent)
    .toContain("Sold out");
  expect(step(el, 1, 1).disabled).toBe(true);
  await userEvent.click(step(el, 1, -1));
  await settled(el);
  expect(draft.lines[1]!.quantity).toBe("1");
  expect(step(el, 1, 1).disabled).toBe(true);
  await userEvent.click(step(el, 1, -1));
  await settled(el);
  await userEvent.click(
    controls(el, 1)!.querySelector<HTMLElement>("[data-draft-remove-confirm]")!,
  );
  expect(draft.lines.map((line) => line.product.id)).toEqual(["beer"]);
});

it("opens a draft dish in a sheet when staff tap the row", async () => {
  const { el } = await open();
  await tapRow(el, 0);
  const sheet = basketOf(el, 0).renderRoot.querySelector("wt-row-actions[data-draft-dish-sheet]");
  expect(sheet?.shadowRoot?.querySelector("[popover]")?.matches(":popover-open")).toBe(true);
  expect(sheet?.contains(row(el, 0))).toBe(true);
  expect(row(el, 0).closest(".entry")?.hasAttribute("data-open")).toBe(false);
});

it("keeps a draft dish's sheet as it was while it slides away, then empties it", async () => {
  const { el } = await open();
  await tapRow(el, 0);
  const popup = sheet(el, 0).shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  const shown = controls(el, 0);
  const text = shown!.textContent;
  sheet(el, 0).style.setProperty("--wt-duration-move", "9s");
  sheet(el, 0).hide();
  await settled(el);
  await frames(2);
  expect(popup.matches(":popover-open")).toBe(true);
  expect(controls(el, 0)).toBe(shown);
  expect(shown!.textContent).toBe(text);
  await endSlide(popup, actionSheetPart(popup));
  expect(popup.matches(":popover-open")).toBe(false);
  expect(controls(el, 0)).toBeNull();
});

it.each(["closed", "in flight"] as const)(
  "under reduced motion, a draft dish's sheet %s goes at once",
  async (closing) => {
    const { el } = await open();
    await commands.emulateReducedMotion(true);
    try {
      await tapRow(el, 0);
      const popup = sheet(el, 0).shadowRoot!.querySelector<HTMLElement>("[popover]")!;
      if (closing === "closed") sheet(el, 0).hide();
      else el.groupCommandBusy = true;
      await settled(el);
      expect(popup.matches(":popover-open")).toBe(false);
      expect(controls(el, 0)).toBeNull();
    } finally {
      await commands.emulateReducedMotion(false);
    }
  },
);

it("lines up a draft dish’s title and stepper with its action rows", async () => {
  const { el } = await open();
  await tapRow(el, 0);
  const facts = controls(el, 0)!.querySelector<WtDishFacts>("wt-dish-facts")!;
  await facts.updateComplete;
  const title = facts.renderRoot.querySelector('[part="title"]')!.getBoundingClientRect();
  const choiceIcon = options(el, 0).querySelector("wt-icon")!.getBoundingClientRect();
  const surface = sheetBody(el, 0).getBoundingClientRect();
  const amount = stepper(el, 0)!.getBoundingClientRect();
  expect(Math.abs(title.left - choiceIcon.left)).toBeLessThan(2);
  expect(surface.right - amount.right).toBeGreaterThanOrEqual(16);
  expect(facts.renderRoot.querySelector('[part="subtitle"]')?.textContent).toContain(
    "€3.00 each · Not sent",
  );
});

it("asks before removing the last portion with minus and keeps Undo after removal", async () => {
  const { el, draft } = await open();
  await tapRow(el, 1);
  expect(stepper(el, 1)!.shadowRoot!.querySelector('[data-step="-1"]:enabled')).not.toBeNull();
  await userEvent.click(step(el, 1, -1));
  await settled(el);
  expect(draft.lines.map((line) => line.product.id)).toEqual(["beer", "flan"]);
  const remove = controls(el, 1)!.querySelector<HTMLElement>("[data-draft-remove-confirm]");
  expect(remove).not.toBeNull();
  const question = controls(el, 1)!.querySelector("[data-sheet-question]")!;
  const surface = sheetBody(el, 1).getBoundingClientRect();
  const questionLeft =
    question.getBoundingClientRect().left + parseFloat(getComputedStyle(question).paddingLeft);
  expect(questionLeft - surface.left).toBeGreaterThanOrEqual(16);
  await userEvent.click(remove!);
  await settled(el);
  expect(draft.lines.map((line) => line.product.id)).toEqual(["beer"]);
  expect(el.renderRoot.querySelector("[data-undo-bar]")).not.toBeNull();
});

it("does not offer a course field when Options opens for a dish with a course", async () => {
  const course = { id: "drinks", name: "Drinks", displayOrder: 0, fireNowZoneIds: [] };
  const { el } = await open([
    { product: beer, quantity: "1", course, courseId: course.id, place: { kind: "fire" } },
  ]);
  el.courses = [course];
  await settled(el);
  await tapRow(el, 0);
  await userEvent.click(options(el, 0));
  await settled(el);
  const details = picker(el, 0)!;
  await details.updateComplete;
  expect(details.renderRoot.querySelector('wt-combobox[name="course"]')).toBeNull();
});

it("shows the draft controls in the dish sheet and returns focus to the dish when closed", async () => {
  const { el } = await open();
  expect(controls(el, 0)).toBeNull();
  await tapRow(el, 0);
  expect(sheet(el, 0).hasAttribute("data-open")).toBe(true);
  expect(controls(el, 0)!.slot).toBe("opened-0");
  expect(controls(el, 0)!.assignedSlot?.name).toBe("opened-0");
  expect(stepper(el, 0)!.value).toBe(2);
  expect(options(el, 0).querySelector("wt-menu-row")?.label).toBe("Options");
  expect(note(el, 0).querySelector("wt-menu-row")?.label).toBe("Note");
  expect(picker(el, 0)).toBeNull();
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(controls(el, 0)).toBeNull());
  expect(picker(el, 0)).toBeNull();
  expect(basketOf(el, 0).shadowRoot!.activeElement).toBe(row(el, 0));
});

it("opens just the newly tapped dish after leaving the first sheet", async () => {
  const { el } = await open();
  await tapRow(el, 0);
  await closeDishSheet(el, 0);
  await tapRow(el, 1);
  expect(controls(el, 0)).toBeNull();
  expect(sheet(el, 0).hasAttribute("data-open")).toBe(false);
  expect(controls(el, 1)).not.toBeNull();
  expect(sheet(el, 1).hasAttribute("data-open")).toBe(true);
});

it("+ and − change the dish's count, its row's price and the order total at once, leaving the draft unsaved", async () => {
  const { el, draft } = await open();
  const total = () =>
    el.shadowRoot!.querySelector("[data-pay-sheet] .foot-amount")!.textContent!.replace(/\s/g, "");
  const price = () => row(el, 0).querySelector(".row-price")!.textContent!.trim();
  expect(price()).toBe("€6.00");
  expect(total()).toBe("€9.00");
  await tapRow(el, 0);
  expect(draft.dirty).toBe(false);
  await userEvent.click(step(el, 0, 1));
  await settled(el);
  expect(draft.lines[0]!.quantity).toBe("3");
  expect(draft.dirty).toBe(true);
  expect(price()).toBe("€9.00");
  expect(total()).toBe("€12.00");
  expect(stepper(el, 0)!.value).toBe(3);
  await userEvent.click(step(el, 0, -1));
  await userEvent.click(step(el, 0, -1));
  await settled(el);
  await stepper(el, 0)!.updateComplete;
  expect(draft.lines[0]!.quantity).toBe("1");
  expect(price()).toBe("€3.00");
  expect(total()).toBe("€6.00");
  expect(step(el, 0, -1).disabled).toBe(false);
  expect(step(el, 0, 1).disabled).toBe(false);
  expect(controls(el, 0)).not.toBeNull();
});

describe("removing a draft dish from its sheet", () => {
  it("names the removal question in Spanish and Back returns to the dish", async () => {
    setLocale("es");
    const { el } = await open();
    await tapRow(el, 1);
    await userEvent.click(step(el, 1, -1));
    await settled(el);
    const pane = controls(el, 1)!;
    const openingQuestionMark = "\u00bf";
    const removeLabel = fill(es["action.remove_named"], { label: "Flan" });
    expect(pane.querySelector("[data-sheet-question]")?.textContent?.trim()).toBe(
      `${openingQuestionMark}${removeLabel}?`,
    );
    await userEvent.click(pane.querySelector("[data-sent-change-back]")!);
    await settled(el);
    expect(stepper(el, 1)?.value).toBe(1);
    expect(sheet(el, 1).hasAttribute("data-open")).toBe(true);
  });

  it("removes the dish as the selection foot's bin does: focus moves to the order's heading", async () => {
    const { el, draft } = await open();
    const select = el.shadowRoot!.querySelector<HTMLElement>('[data-draft-select="1"]')!;
    await pressTick(select);
    await settled(el);
    const remove = () => el.shadowRoot!.querySelector<HTMLElement>("[data-draft-remove]")!;
    expect(remove().hasAttribute("disabled")).toBe(false);
    // A tick starts selecting, where a tap ticks rather than opens: tapping Beer ticks it, and
    // tapping the ticked Flan unticks it; neither row opens, and Beer's tick keeps selecting on.
    const ticks = () =>
      [0, 1].map(
        (index) =>
          el
            .shadowRoot!.querySelector(`[data-draft-select="${index}"]`)!
            .getAttribute("aria-checked") === "true",
      );
    await tapRow(el, 0);
    expect(ticks()).toEqual([true, true]);
    await tapRow(el, 1);
    expect(ticks()).toEqual([true, false]);
    expect(controls(el, 0)).toBeNull();
    expect(controls(el, 1)).toBeNull();
    expect(row(el, 1).getAttribute("aria-expanded")).toBe("false");
    expect(el.shadowRoot!.querySelector("[data-selection-foot]")).not.toBeNull();
    expect(draft.lines.map((line) => line.product.id)).toEqual(["beer", "flan"]);
    // Cancel ends selecting; at rest a tap opens the unticked row and its bin removes the dish.
    await cancelSelecting(el);
    await tapRow(el, 1);
    await userEvent.click(removeRow(el, 1));
    await settled(el);
    expect(draft.lines.map((line) => line.product.id)).toEqual(["beer"]);
    expect(draft.dirty).toBe(true);
    expect(controls(el, 1)).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-draft-remove]")).toBeNull();
    expect(el.shadowRoot!.activeElement?.id).toBe("draft-title");
  });

  it("a last-portion confirmation pressed after the count rises to 2 leaves the dish", async () => {
    const { el, draft } = await open();
    await tapRow(el, 1);
    await userEvent.click(step(el, 1, -1));
    await settled(el);
    const shown = controls(el, 1)!.querySelector<HTMLElement>("[data-draft-remove-confirm]")!;
    draft.setLineQuantity(1, "2");
    shown.click();
    await settled(el);
    expect(draft.lines.map((line) => [line.product.id, line.quantity])).toEqual([
      ["beer", "2"],
      ["flan", "2"],
    ]);
    expect(controls(el, 1)).not.toBeNull();
  });

  it("is not offered while Remove would refuse, and a press Remove refuses leaves the dish", async () => {
    const { el, draft } = await open();
    await tapRow(el, 1);
    const shown = stepper(el, 1)!;
    el.draftActionsAllowed = false;
    shown.dispatchEvent(
      new CustomEvent("wt-remove", { detail: { value: 1 }, bubbles: true, composed: true }),
    );
    await settled(el);
    await shown.updateComplete;
    expect(draft.lines.map((line) => line.product.id)).toEqual(["beer", "flan"]);
    expect(controls(el, 1)!.querySelector("[data-draft-open-remove]")).toBeNull();
    expect(step(el, 1, -1).disabled).toBe(true);
    await userEvent.click(options(el, 1));
    const editor = picker(el, 1)!;
    await editor.updateComplete;
    const remove =
      editor.renderRoot.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-remove-draft]")!;
    expect(remove.disabled).toBe(true);
    el.draftActionsAllowed = true;
    await expect.poll(() => remove.disabled).toBe(false);
    el.draftActionsAllowed = false;
    remove.click();
    await settled(el);
    expect(picker(el, 1)).toBe(editor);
    expect(draft.lines.map((line) => line.product.id)).toEqual(["beer", "flan"]);
  });
});

it("a dish's name reaches the stepper's button names unchanged", async () => {
  const { el } = await open([
    { product: { ...beer, name: "Fish $& chips $'" }, quantity: "2", place: { kind: "fire" } },
  ]);
  await tapRow(el, 0);
  expect(step(el, 0, 1).getAttribute("aria-label")).toBe("Increase Fish $& chips $'");
  expect(step(el, 0, -1).getAttribute("aria-label")).toBe("Decrease Fish $& chips $'");
});

it("a step pressed while the draft is saving reaches the server in the next save", async () => {
  const server = draftServer();
  const sync = new DraftSync({
    api: server,
    partyId: "v1",
    billId: "wo-4",
    personId: "p1",
    rebuild: (lines) =>
      lines.map((line) => ({ product: beer, quantity: line.quantity.replace(/\.0+$/, "") })),
    onRefused: () => {},
    requestLimitMs: 5_000,
  });
  await sync.load();
  const save = server.saveDraft.getMockImplementation()!;
  let release!: () => void;
  server.saveDraft.mockImplementationOnce(async (...args) => {
    const answer = await save(...args);
    await new Promise<void>((resolve) => (release = resolve));
    return answer;
  });
  sync.store.addProduct(beer, "2");
  await vi.waitFor(() => expect(server.saveDraft).toHaveBeenCalledOnce());
  const { el } = await mount({ draftStore: sync.store });
  await resizeTestWindow(1280);
  el.style.width = "1280px";
  await resized(el);
  await settled(el);
  await tapRow(el, 0);
  await userEvent.click(step(el, 0, 1));
  await settled(el);
  expect(sync.store.lines[0]!.quantity).toBe("3");
  expect(controls(el, 0)).not.toBeNull();
  release();
  await vi.waitFor(() => expect(server.saveDraft).toHaveBeenCalledTimes(2));
  expect(server.saveDraft.mock.calls[0]![1].lines[0]!.quantity).toBe("2");
  expect(server.saveDraft.mock.calls[1]![1].lines[0]!.quantity).toBe("3");
});

it("+ is disabled when the dish cannot be added", async () => {
  const { el } = await open();
  el.productSelectable = (product) => product.id !== "beer";
  await settled(el);
  await tapRow(el, 0);
  expect(step(el, 0, 1).disabled).toBe(true);
  expect(step(el, 0, -1).disabled).toBe(false);
  await closeDishSheet(el, 0);
  await tapRow(el, 1);
  expect(step(el, 1, 1).disabled).toBe(false);
});

it("+ is disabled on a dish holding a pick the menu no longer offers", async () => {
  const { el } = await open([
    {
      product: burger,
      quantity: "1",
      place: { kind: "fire" },
      notOfferedExtras: [
        { listId: "list-gone", productId: "p-gone", name: "Gone", quantity: 1, price: "1.00" },
      ],
    } as OrderLine,
  ]);
  await tapRow(el, 0);
  expect(step(el, 0, 1).disabled).toBe(true);
});

it("a weighed dish and a set-menu dish get Options and Note but no stepper", async () => {
  const { el } = await open([
    { product: ham, quantity: "0.250", place: { kind: "fire" } },
    { product: flan, quantity: "1", place: { kind: "fire" }, setMenuId: "daily" },
  ]);
  for (const index of [0, 1]) {
    await tapRow(el, index);
    expect(controls(el, index)).not.toBeNull();
    expect(controls(el, index)!.querySelector("[data-draft-open-remove]")).not.toBeNull();
    expect(stepper(el, index)).toBeNull();
    const facts = controls(el, index)!.querySelector<WtDishFacts>("wt-dish-facts")!;
    expect(facts.heading).toBe(index === 0 ? `${ham.name}\u00a0250\u00a0g` : "Flan");
    expect(options(el, index)).not.toBeNull();
    expect(note(el, index)).not.toBeNull();
    await closeDishSheet(el, index);
  }
});

it("Options opens the dish's details, and Note opens them with focus in the note field", async () => {
  const { el } = await open();
  await tapRow(el, 0);
  await userEvent.click(options(el, 0));
  await settled(el);
  let details = picker(el, 0)!;
  expect(details).not.toBeNull();
  await details.updateComplete;
  const dialog = details.shadowRoot!.querySelector("wt-dialog")!;
  expect(dialog.fullScreen).toBe(true);
  expect(details.shadowRoot!.querySelector("wt-modal")).toBeNull();
  expect(dialog.querySelector("wt-dish-facts")!.heading).toBe("Beer");
  expect(details.shadowRoot!.querySelector(".confirm")!.textContent!.trim()).toBe("Done");
  const noteField = details.shadowRoot!.querySelector('wt-input[data-test="line-note"]');
  expect(noteField).not.toBeNull();
  expect(details.shadowRoot!.activeElement).not.toBe(noteField);
  await userEvent.click(pickerCancel(details));
  await settled(el);
  expect(picker(el, 0)).toBeNull();
  expect(sheet(el, 0).hasAttribute("data-open")).toBe(false);
  await tapRow(el, 0);
  await userEvent.click(note(el, 0));
  await settled(el);
  details = picker(el, 0)!;
  await vi.waitFor(() =>
    expect(details.shadowRoot!.activeElement).toBe(
      details.shadowRoot!.querySelector('wt-input[data-test="line-note"]'),
    ),
  );
});

it.each(["Back", "Escape"] as const)(
  "%s on a new dish's Options returns focus to the dish on the order as the details go",
  async (how) => {
    const { el } = await open();
    await tapRow(el, 0);
    await userEvent.click(options(el, 0));
    await settled(el);
    const details = picker(el, 0)!;
    await details.updateComplete;
    await endSlideOf(details);
    const popup = sheet(el, 0).shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    basketOf(el, 0).style.setProperty("--wt-duration-move", "9s");
    if (how === "Back") await userEvent.click(pickerCancel(details));
    else await userEvent.keyboard("{Escape}");
    await settled(el);
    await frames(2);
    expect([popup.matches(":popover-open"), layerLeaving(popup)]).toEqual([false, false]);
    expect(row(el, 0)).toBeVisible();
    expect(row(el, 0).matches(":focus")).toBe(true);
    expect(row(el, 0).getAttribute("aria-expanded")).toBe("false");
    if (how === "Escape") await expectSlidesAway(details);
    expect(picker(el, 0)).toBeNull();
  },
);

it("opens the complete sheet on the first tap after saving Options", async () => {
  const { el, draft } = await open([{ product: burger, quantity: "1", place: { kind: "fire" } }]);
  await tapRow(el, 0);
  await userEvent.click(options(el, 0));
  const details = picker(el, 0)!;
  await details.updateComplete;
  await userEvent.click(
    details.renderRoot.querySelector<HTMLElement>("#label-list-cooked-label-rare")!,
  );
  await userEvent.click(details.renderRoot.querySelector<HTMLElement>(".confirm")!);
  await settled(el);
  expect(picker(el, 0)).toBeNull();
  expect(draft.lines[0]!.options).toEqual([{ listId: "list-cooked", labelId: "label-rare" }]);
  await tapRow(el, 0);
  expect(options(el, 0)).toBeVisible();
  expect(stepper(el, 0)?.value).toBe(1);
});

it.each(["sending", "locked", "in flight"] as const)(
  "the opened row closes while %s, its sheet sliding away as it was",
  async (state) => {
    const { el, draft } = await open();
    await tapRow(el, 0);
    const slowed = slowedSheet(el);
    if (state === "sending") draft.sending = true;
    if (state === "locked") draft.lockEdits();
    if (state === "in flight") el.groupCommandBusy = true;
    await settled(el);
    await expectSlidAwayAsItWas(el, slowed);
    if (state !== "locked") {
      expect(row(el, 0).disabled).toBe(true);
      expect(row(el, 0).getAttribute("aria-expanded")).toBe("false");
    }
  },
);

it("the opened row closes when its dish leaves the order or the order is read again", async () => {
  const { el, draft } = await open();
  await tapRow(el, 1);
  draft.removeLine(1);
  await settled(el);
  expect(el.shadowRoot!.querySelector("[data-draft-open]")).toBeNull();
  await tapRow(el, 0);
  const slowed = slowedSheet(el);
  draft.loadFrom("draft", [{ product: beer, quantity: "2", place: { kind: "fire" } }]);
  await settled(el);
  expect(row(el, 0).getAttribute("aria-expanded")).toBe("false");
  await expectSlidAwayAsItWas(el, slowed);
});

it("the opened row closes when the screen moves to another bill's order", async () => {
  const { el } = await open();
  await tapRow(el, 0);
  const slowed = slowedSheet(el);
  const other = new DraftStore();
  other.loadFrom("other", [{ product: beer, quantity: "2", place: { kind: "fire" } }]);
  el.draftStore = other;
  await settled(el);
  await expectSlidAwayAsItWas(el, slowed);
});

function point(target: HTMLElement) {
  const box = target.getBoundingClientRect();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
function pointer(target: EventTarget, type: string, at: { x: number; y: number }) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      cancelable: true,
      pointerId: 71,
      pointerType: "touch",
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
      clientX: at.x,
      clientY: at.y,
    }),
  );
}

it("holding an open row selects it and closes the row, its sheet sliding away as it was", async () => {
  const { el } = await open();
  await tapRow(el, 0);
  expect(row(el, 0).getAttribute("aria-expanded")).toBe("true");
  const slowed = slowedSheet(el);
  const at = point(row(el, 0));
  vi.useFakeTimers();
  pointer(row(el, 0), "pointerdown", at);
  await vi.advanceTimersByTimeAsync(500);
  pointer(window, "pointerup", at);
  vi.useRealTimers();
  await settled(el);
  expect(
    el.shadowRoot!.querySelector('[data-draft-select="0"]')!.getAttribute("aria-checked"),
  ).toBe("true");
  expect(picker(el, 0)).toBeNull();
  expect(row(el, 0).getAttribute("aria-expanded")).toBe("false");
  await expectSlidAwayAsItWas(el, slowed);
});

it("dragging a row by its grip to another group opens nothing", async () => {
  const { el, draft } = await open();
  const grip = el.shadowRoot!.querySelector<HTMLElement>('[data-draft-grip="0"]')!;
  pointer(grip, "pointerdown", point(grip));
  const to = point(
    el.shadowRoot!.querySelector<HTMLElement>(
      '[data-draft-group="new:1"] [data-draft-group-name]',
    )!,
  );
  pointer(window, "pointermove", to);
  await el.updateComplete;
  pointer(window, "pointerup", to);
  await settled(el);
  expect(draft.lines[0]!.place).toEqual({ kind: "new", slot: 1 });
  expect(el.shadowRoot!.querySelector("[data-draft-open]")).toBeNull();
  for (const basket of el.shadowRoot!.querySelectorAll<TillBasket>("till-basket"))
    expect(basket.shadowRoot!.querySelector("till-modifier-picker")).toBeNull();
});

it("a step, Options or Note pressed after an order goes in flight, before the row redraws closed, does nothing", async () => {
  const { el, draft } = await open();
  await tapRow(el, 0);
  const plus = step(el, 0, 1);
  const buttons = [options(el, 0), note(el, 0)];
  sheet(el, 0).style.setProperty("--wt-duration-move", "9s");
  el.groupCommandBusy = true;
  plus.click();
  for (const button of buttons) button.click();
  await settled(el);
  expect(draft.lines[0]!.quantity).toBe("2");
  expect(picker(el, 0)).toBeNull();
  const popup = sheet(el, 0).shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  expect([popup.inert, layerLeaving(popup)]).toEqual([true, true]);
  await endSlide(popup, actionSheetPart(popup));
  expect(controls(el, 0)).toBeNull();
});

it("a step, Options or Note pressed on a sheet sliding away after an order goes in flight does nothing", async () => {
  const { el, draft } = await open();
  await tapRow(el, 0);
  const popup = sheet(el, 0).shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  sheet(el, 0).style.setProperty("--wt-duration-move", "9s");
  const details = vi.spyOn(basketOf(el, 0), "openLineDetails");
  el.groupCommandBusy = true;
  await settled(el);
  await frames(2);
  expect(layerLeaving(popup)).toBe(true);
  step(el, 0, 1).click();
  for (const button of [options(el, 0), note(el, 0)]) button.click();
  await settled(el);
  expect(draft.lines[0]!.quantity).toBe("2");
  expect(details).not.toHaveBeenCalled();
  expect(picker(el, 0)).toBeNull();
});

it("a step, Options or Note pressed after the screen moves to another order, before the redraw, does nothing", async () => {
  const { el, draft } = await open();
  await tapRow(el, 0);
  const plus = step(el, 0, 1);
  const buttons = [options(el, 0), note(el, 0)];
  const quantity = vi.spyOn(draft, "setLineQuantity");
  const details = vi.spyOn(basketOf(el, 0), "openLineDetails");
  const other = new DraftStore();
  other.loadFrom("other", [{ product: beer, quantity: "2", place: { kind: "fire" } }]);
  el.draftStore = other;
  plus.click();
  for (const button of buttons) button.click();
  await settled(el);
  expect(quantity).not.toHaveBeenCalled();
  expect(details).not.toHaveBeenCalled();
  expect(draft.lines[0]!.quantity).toBe("2");
});

it("a step pressed after its dish leaves the order, before the redraw, does nothing", async () => {
  const { el, draft } = await open();
  await tapRow(el, 0);
  const plus = step(el, 0, 1);
  const quantity = vi.spyOn(draft, "setLineQuantity");
  draft.removeLine(0);
  plus.click();
  await settled(el);
  expect(quantity).not.toHaveBeenCalled();
  expect(draft.lines.map((line) => line.quantity)).toEqual(["1"]);
});

describe("opening a row near the window's foot", () => {
  const many = Array.from({ length: 20 }, (_, n) => ({
    ...beer,
    id: `dish-${n}`,
    menuItemId: `offer-dish-${n}`,
    name: `Dish ${n}`,
  }));

  async function inWindow(width: number, height: number) {
    const draft = new DraftStore();
    draft.loadFrom(
      "draft",
      many.map((product) => ({ product, quantity: "2", place: { kind: "fire" } })),
    );
    const { el, host } = await mount({
      products: many,
      menus: menuOf(many),
      draftStore: draft,
    });
    await resizeTestWindow(width, height);
    host.style.width = `${width}px`;
    host.style.height = `${height}px`;
    host.style.overflowY = "auto";
    await resized(el);
    await showView(el, "order", { ifShown: true, scripted: true });
    await settled(el);
    await resized(el);
    host.scrollTop = 0;
    await scrollSettled(host);
    return { el, host };
  }

  const barTop = (el: TillTableOrderScreen) =>
    el.shadowRoot!.querySelector("[data-order-dock]")!.getBoundingClientRect().top;
  const orderPane = (el: TillTableOrderScreen) =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-draft-pane]")!;
  /** What the order scrolls in: side by side its own pane, narrow the host. */
  const orderScroller = (el: TillTableOrderScreen, host: HTMLElement) =>
    el.wide ? orderPane(el) : host;
  /** Where what the order shows ends: side by side the pane's bottom, narrow the bar's top. */
  const orderFoot = (el: TillTableOrderScreen) =>
    el.wide ? orderPane(el).getBoundingClientRect().bottom : barTop(el);

  function expectInOrder(el: TillTableOrderScreen, index: number) {
    const body = sheetBody(el, index).getBoundingClientRect();
    const bounds = orderPane(el).getBoundingClientRect();
    expect(body.height).toBeGreaterThan(0);
    expect(body.left).toBeGreaterThanOrEqual((el.wide ? bounds.left : 0) - 0.5);
    expect(body.right).toBeLessThanOrEqual((el.wide ? bounds.right : innerWidth) + 0.5);
    expect(body.bottom).toBeLessThanOrEqual(
      (el.wide ? el.getBoundingClientRect().bottom : innerHeight) + 0.5,
    );
  }

  /** Scrolls the list so the row's line ends just above the order's foot, as the last one
   * showing. */
  async function lastShowing(el: TillTableOrderScreen, host: HTMLElement, index: number) {
    const scroller = orderScroller(el, host);
    // The bar's top moved after a first scroll here, so a second pass measures it again.
    for (let pass = 0; pass < 2; pass++) {
      scroller.scrollTop += row(el, index).getBoundingClientRect().bottom - orderFoot(el) + 1;
      await scrollSettled(scroller);
    }
    expect(row(el, index).getBoundingClientRect().bottom).toBeLessThanOrEqual(orderFoot(el));
    expect(row(el, index + 1).getBoundingClientRect().top).toBeGreaterThan(orderFoot(el) - 2);
  }

  it.each([
    [1024, 768],
    [390, 700],
    [844, 390],
  ])(
    "at %i × %i the dish sheet stays in the order and keeps Note visible",
    async (width, height) => {
      const { el, host } = await inWindow(width, height);
      expect(el.wide).toBe(width >= 800);
      await lastShowing(el, host, 8);
      await tapRow(el, 8);
      expectInOrder(el, 8);
      expect(note(el, 8).getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
    },
  );

  it.each([
    [700, 200],
    [844, 258],
  ])("at %i × %i the dish sheet scrolls to the Note action", async (width, height) => {
    setLocale("es");
    const { el, host } = await inWindow(width, height);
    await lastShowing(el, host, 8);
    await tapRow(el, 8);
    expectInOrder(el, 8);
    note(el, 8).scrollIntoView({ block: "nearest" });
    expect(note(el, 8).getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
  });

  it.each([
    [390, 844, 844, 390],
    [844, 390, 390, 844],
  ])(
    "on a handheld turned from %i × %i to %i × %i, the dish sheet stays in the order",
    async (fromWidth, fromHeight, toWidth, toHeight) => {
      await page.viewport(fromWidth, fromHeight);
      const draft = new DraftStore();
      draft.loadFrom(
        "draft",
        many.map((product) => ({ product, quantity: "2", place: { kind: "fire" } })),
      );
      const { el, host } = await mount({
        products: many,
        menus: menuOf(many),
        draftStore: draft,
        handheld: true,
      });
      host.style.width = "100vw";
      host.style.height = "100vh";
      host.style.overflowY = "auto";
      await resized(el);
      await showView(el, "order", { ifShown: true, scripted: true });
      await settled(el);
      await resized(el);
      await page.viewport(toWidth, toHeight);
      await resized(el);
      await showView(el, "order", { ifShown: true, scripted: true });
      await settled(el);
      await resized(el);
      const docked = el.shadowRoot!.querySelector("[data-order-dock]");
      expect(docked).not.toBeNull();
      expect(docked!.querySelector("[data-selection-foot]")).toBeNull();
      const scroller = orderScroller(el, host);
      expect(scroller === host).toBe(toWidth < 800);
      scroller.scrollTop = 0;
      await scrollSettled(scroller);
      await lastShowing(el, host, 8);
      await tapRow(el, 8);
      await scrollSettled(scroller);
      expectInOrder(el, 8);
    },
  );

  // Turned upright the other way, the till shows the menu, and Order opens at its top.
  it("a dish sheet opened upright follows the order pane when the handheld turns sideways", async () => {
    await page.viewport(390, 844);
    const draft = new DraftStore();
    draft.loadFrom(
      "draft",
      many.map((product) => ({ product, quantity: "2", place: { kind: "fire" } })),
    );
    const { el, host } = await mount({
      products: many,
      menus: menuOf(many),
      draftStore: draft,
      handheld: true,
    });
    host.style.width = "100vw";
    host.style.height = "100vh";
    host.style.overflowY = "auto";
    await resized(el);
    await showView(el, "order", { scripted: true });
    await settled(el);
    await resized(el);
    host.scrollTop = 0;
    await scrollSettled(host);
    await lastShowing(el, host, 8);
    await tapRow(el, 8);
    await scrollSettled(host);
    expectInOrder(el, 8);
    await page.viewport(844, 390);
    await resized(el);
    await settled(el);
    await resized(el);
    // Sideways the screen is side by side, and the order scrolls in its own pane.
    expect(el.wide).toBe(true);
    await scrollSettled(orderScroller(el, host));
    expect(controls(el, 8)).not.toBeNull();
    expectInOrder(el, 8);
  });

  it("a dish sheet stays with Order when the handheld turns sideways and back upright", async () => {
    await page.viewport(390, 844);
    try {
      const draft = new DraftStore();
      draft.loadFrom(
        "draft",
        many.map((product) => ({ product, quantity: "2", place: { kind: "fire" } })),
      );
      const { el, host } = await mount({
        products: many,
        menus: menuOf(many),
        draftStore: draft,
        handheld: true,
      });
      host.style.width = "100vw";
      host.style.height = "100vh";
      host.style.overflowY = "auto";
      await resized(el);
      await showView(el, "order", { scripted: true });
      await settled(el);
      await resized(el);
      host.scrollTop = 0;
      await scrollSettled(host);
      await lastShowing(el, host, 8);
      await tapRow(el, 8);
      await scrollSettled(host);
      expectInOrder(el, 8);
      for (const [width, height] of [
        [844, 390],
        [390, 844],
      ] as const) {
        await page.viewport(width, height);
        await resized(el);
        await settled(el);
        await resized(el);
        await scrollSettled(host);
      }
      expect(shownView(el)).toBe("order");
      expect(controls(el, 8)).not.toBeNull();
      expectInOrder(el, 8);
    } finally {
      await page.viewport(1280, 1800);
    }
  });

  it("a row whose opened box already shows whole does not move the list", async () => {
    const { el, host } = await inWindow(1024, 768);
    await tapRow(el, 0);
    await scrollSettled(host);
    expect(host.scrollTop).toBe(0);
  });
});

it.each([1280, 390, 314])(
  "opening a draft dish at %i px leaves its grip, tick and text in place",
  async (width) => {
    const { el } = await open(
      [
        { product: beer, quantity: "2", place: { kind: "fire" } },
        { product: flan, quantity: "1", place: { kind: "fire" } },
      ],
      true,
    );
    await resizeTestWindow(width);
    await page.viewport(width, 844);
    el.style.width = `${width}px`;
    await resized(el);
    await showView(el, "order", { ifShown: true, scripted: true });
    await settled(el);
    const tick = el.shadowRoot!.querySelector<HTMLElement>('[data-draft-select="0"]')!;
    const grip = el.shadowRoot!.querySelector<HTMLElement>('[data-draft-grip="0"]')!;
    const rects = () =>
      [
        tick,
        grip,
        row(el, 0).querySelector(".row-qty")!,
        row(el, 0).querySelector(".row-name")!,
      ].map((node) =>
        node === null
          ? null
          : [node.getBoundingClientRect().left, node.getBoundingClientRect().width],
      );
    const before = rects();
    const tap = parseFloat(getComputedStyle(el).getPropertyValue("--wt-tap-min"));
    expect(tick.getBoundingClientRect().width).toBeGreaterThanOrEqual(tap - 0.5);
    if (width === 314) expect(grip?.checkVisibility() ?? false).toBe(false);
    await tapRow(el, 0);
    expect(sheet(el, 0).hasAttribute("data-open")).toBe(true);
    expect(rects()).toEqual(before);
  },
);
