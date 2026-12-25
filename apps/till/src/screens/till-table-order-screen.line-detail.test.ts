import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TillModifierPicker } from "../widgets/modifier-picker.js";
import type { TillBasket } from "../widgets/basket.js";
import type { TillProduct } from "../api/menu-api.js";
import { DraftStore } from "../state/draft-sync.js";
import type { TillDeadEndsSection } from "../widgets/dead-ends-section.js";
import {
  cleanupWidgets,
  pickerCancel,
  resizeTestWindow,
  stepPortionsTo,
} from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import {
  beer,
  burger,
  draftRow,
  mount,
  openRowControls,
  resized,
  showView,
  store,
} from "./till-table-order-screen.test-helpers.js";
import { heldViews, placeFor } from "../state/draft-place.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

beforeEach(() => setLocale("en"));
afterEach(async () => {
  cleanupWidgets();
  await page.viewport(1280, 900);
});

async function holding() {
  const mounted = await mount({
    courses: [
      { id: "mains", name: "Mains", displayOrder: 1, fireNowZoneIds: [] },
      { id: "dessert", name: "Dessert", displayOrder: 2, fireNowZoneIds: [] },
    ],
  });
  await resizeTestWindow(1280);
  mounted.host.style.width = "1280px";
  await resized(mounted.el);
  const draft = store(mounted.el) as DraftStore;
  // These screen tests start from held groups already arranged in the draft.
  const earlier = { id: "earlier", name: "Earlier course", displayOrder: -1, fireNowZoneIds: [] };
  draft.placer = (courseId, exceptIndex) =>
    placeFor(courseId, {
      courses: [earlier, ...mounted.el.courses],
      held: heldViews(mounted.el.currentOrders, mounted.el.groups),
      sent: [],
      placed: [
        { courseId: earlier.id, place: { kind: "fire" } },
        ...draft.lines.flatMap((line, index) =>
          index === exceptIndex
            ? []
            : [
                {
                  courseId: line.courseId ?? line.product.courseId ?? null,
                  place: line.place ?? { kind: "fire" as const },
                },
              ],
        ),
      ],
    });
  draft.addProduct(beer, "2");
  await mounted.el.updateComplete;
  return mounted;
}
async function open(el: TillTableOrderScreen, index = 0) {
  const basket = [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")].find((each) =>
    each.lineIndexes?.includes(index),
  )!;
  await basket.updateComplete;
  const controls = await openRowControls(el, index);
  await userEvent.click(controls.querySelector<HTMLElement>("[data-draft-open-options]")!);
  await basket.updateComplete;
  const picker = basket.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker")!;
  await picker.updateComplete;
  return picker;
}
function save(picker: TillModifierPicker) {
  return picker.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(".confirm")!;
}

it("A738 a mouse double click on a row opens and closes it in place, opening no panel and changing neither its quantity nor its selection", async () => {
  const { el } = await holding();
  const control = el.shadowRoot!.querySelector<HTMLElement>('[data-draft-select="0"]')!;
  await userEvent.dblClick(draftRow(el, 0)!);
  const basket = el.shadowRoot!.querySelector<TillBasket>("till-basket")!;
  await el.updateComplete;
  await basket.updateComplete;
  expect(basket.shadowRoot!.querySelectorAll("till-modifier-picker")).toHaveLength(0);
  expect(draftRow(el, 0)!.getAttribute("aria-expanded")).toBe("false");
  await expect.poll(() => el.shadowRoot!.querySelector("[data-draft-open]")).toBeNull();
  expect(store(el).lines[0]!.quantity).toBe("2");
  expect(control.getAttribute("aria-checked")).toBe("false");
});
async function note(picker: TillModifierPicker, value: string) {
  const field = picker.shadowRoot!.querySelector('[data-test="line-note"]')!;
  field.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  await picker.updateComplete;
}

it("stages a quantity and note in Options until staff press Done", async () => {
  const { el } = await holding();
  const original = store(el).lines[0]!;
  let sends = 0;
  el.addEventListener("submit-draft", () => sends++);
  const picker = await open(el);
  const root = picker.shadowRoot!;
  const heading = root.querySelector("wt-dish-facts");
  expect(heading?.heading).toBe("Beer");
  expect(
    heading?.querySelector<HTMLElementTagNameMap["wt-stepper"]>(
      '[slot="heading-control"] wt-stepper',
    )?.value,
  ).toBe(2);
  expect(pickerCancel(picker).getAttribute("aria-label")).toBe("Back");
  expect(save(picker).textContent!.trim()).toBe("Done");
  expect(save(picker).disabled).toBe(false);
  await stepPortionsTo(picker, 3);
  await note(picker, "No ice");
  expect(original.note).toBeUndefined();
  expect(original.quantity).toBe("2");
  expect(picker.shadowRoot!.querySelector('[name="course"]')).toBeNull();
  expect(save(picker).disabled).toBe(false);
  await userEvent.click(save(picker));
  await el.updateComplete;
  expect(store(el).lines[0]).toBe(original);
  expect(original.note).toBe("No ice");
  expect(original.courseId).toBeUndefined();
  expect(original.place).toEqual({ kind: "fire" });
  expect(original.quantity).toBe("3");
  expect(original.product.unitPrice).toBe("3.00");
  expect(sends).toBe(0);
  expect(
    el.shadowRoot!.querySelector('[data-draft-select="0"]')!.getAttribute("aria-checked"),
  ).toBe("false");
});

it("keeps the staged note until a missing extra is restored on Done", async () => {
  const list = burger.offeredModifiers!.find((entry) => entry.kind === "extras")!;
  const product = {
    ...burger,
    offeredModifiers: [
      { ...list, minPicks: 1, items: list.items.map((item) => ({ ...item, maxQuantity: 1 })) },
    ],
  };
  const { el, host } = await mount({ products: [product] });
  await resizeTestWindow(1280);
  host.style.width = "1280px";
  await resized(el);
  const draft = store(el);
  draft.addProduct(product, "1", {
    extras: [{ listId: list.id, productId: "p-bacon", name: "Bacon", price: "1.00", quantity: 1 }],
  });
  await el.updateComplete;
  const picker = await open(el);
  const root = picker.shadowRoot!;
  const tile = root.querySelector<HTMLElement>("#pick-list-extras-p-bacon")!;
  await note(picker, "No salt");
  tile.click();
  await picker.updateComplete;
  expect(save(picker).disabled).toBe(false);
  save(picker).click();
  await picker.updateComplete;
  await expect.poll(() => root.activeElement).toBe(tile.closest(".choice-group"));
  expect(root.querySelector(".choice-group .error")?.textContent).toContain(
    "Extras — choose at least 1",
  );
  expect(draft.lines[0]!.note).toBeUndefined();
  expect(save(picker).disabled).toBe(true);
  tile.click();
  await picker.updateComplete;
  expect(save(picker).disabled).toBe(false);
  save(picker).click();
  await el.updateComplete;
  expect(draft.lines[0]!.note).toBe("No salt");
});

it("Done closes an unchanged Options editor without writing the draft", async () => {
  const { el } = await holding();
  const picker = await open(el);
  const write = vi.spyOn(store(el), "setLineDetails");
  expect(save(picker).disabled).toBe(false);
  await userEvent.click(save(picker));
  await expect.poll(() => picker.isConnected).toBe(false);
  expect(write).not.toHaveBeenCalled();
});

it("shows a trimmed weight in Options and leaves the draft untouched on Done", async () => {
  const product: TillProduct = {
    ...beer,
    unit: {
      id: "tray",
      staffName: "Tray",
      staffAbbreviation: "tr",
      name: { en: "Tray" },
      abbreviation: { en: "tr" },
      precision: 3,
      hardwareUnit: null,
    },
  };
  const { el } = await mount({ products: [product] });
  store(el).addProduct(product, "0.350");
  await el.updateComplete;
  await showView(el, "order", { ifShown: true });
  const picker = await open(el);
  const write = vi.spyOn(store(el), "setLineDetails");
  const field = picker.shadowRoot!.querySelector("wt-price-input")!;
  expect(field.value).toBe("0.35");
  await userEvent.click(save(picker));
  await expect.poll(() => picker.isConnected).toBe(false);
  expect(write).not.toHaveBeenCalled();
  expect(store(el).lines[0]!.quantity).toBe("0.350");
});

it("Remove clears just the dish in Options, and Undo restores its saved note", async () => {
  const { el } = await holding();
  store(el).addProduct(beer, "1", { note: "Second dish" });
  store(el).setLineExtras(0, { note: "Original note" });
  await el.updateComplete;
  const picker = await open(el);
  await note(picker, "Staged note");
  const remove = picker.shadowRoot!.querySelector<HTMLElement>("[data-remove-draft]");
  expect(remove?.textContent?.trim()).toBe("Remove");
  await userEvent.click(remove!);
  await expect.poll(() => picker.isConnected).toBe(false);
  expect(store(el).lines.map((line) => [line.quantity, line.note])).toEqual([["1", "Second dish"]]);
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-undo]")!);
  expect(store(el).lines.map((line) => [line.quantity, line.note])).toEqual([
    ["2", "Original note"],
    ["1", "Second dish"],
  ]);
});

it("closing an unsaved note leaves the dish and its arrangement unchanged", async () => {
  const { el } = await holding();
  const picker = await open(el);
  await note(picker, "No cream");
  await userEvent.click(pickerCancel(picker));
  await el.updateComplete;
  expect(store(el).lines[0]!.courseId).toBeUndefined();
  expect(store(el).lines[0]!.note).toBeUndefined();
  expect(store(el).lines[0]!.place).toEqual({ kind: "fire" });
});

it("a retained line editor cannot write after bill takeover", async () => {
  const { el } = await holding();
  const picker = await open(el);
  await note(picker, "No ice");
  store(el).lockEdits();
  picker.dispatchEvent(
    new CustomEvent("wt-modifier-confirm", {
      detail: { product: beer, note: "stale" },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  expect(store(el).lines[0]!.courseId).toBeUndefined();
  expect(store(el).lines[0]!.note).toBeUndefined();
  expect(store(el).lines[0]!.place).toEqual({ kind: "fire" });
});

it("keeps an unavailable reason and symbol in the row and moves Keep/Remove into the row's panel", async () => {
  const { el } = await holding();
  store(el).lines[0]!.unavailableOnServer = true;
  store(el).emit("changed");
  await el.updateComplete;
  const warning = el.shadowRoot!.querySelector<HTMLElement>("[data-flag-warning]");
  expect(warning).not.toBeNull();
  expect(warning!.textContent).toContain("⚠");
  const controls = el.shadowRoot!.querySelector<HTMLElement>("[data-draft-line-details]")!;
  expect(controls.checkVisibility()).toBe(false);
  const picker = await open(el);
  expect(controls.checkVisibility()).toBe(true);
  const keep = controls.querySelector<HTMLElement>("[data-flag-keep]")!;
  expect(keep.checkVisibility()).toBe(true);
  await userEvent.click(keep);
  await el.updateComplete;
  expect(controls.textContent).toContain(t("table.flag_kept"));
  expect(el.shadowRoot!.activeElement).toBe(controls.querySelector("[data-flag-kept]"));
  expect(store(el).lines[0]!.unavailableOnServer).toBe(true);
  expect(store(el).lines[0]!.quantity).toBe("2");
  expect(picker.shadowRoot!.querySelector("[data-more]")).toBeNull();
});

it("keeps a routing reason on the row and resolves it through the row's panel", async () => {
  const { el } = await holding();
  const checked = new Promise<{
    sent: readonly import("../state/working-order.js").OrderLine[];
    checkId: number;
  }>((resolve) =>
    el.addEventListener(
      "check-dead-ends",
      (event) => {
        event.preventDefault();
        resolve((event as CustomEvent).detail);
      },
      { once: true },
    ),
  );
  el.billEdit = { billId: el.orderId!, editorVersion: 1, draftId: "draft", draftRevision: 1 };
  el.routingRevision = 1;
  const check = await checked;
  el.answerDeadEnds(
    check.sent,
    {
      sends: true,
      deadEnds: [
        {
          key: "0",
          name: "Beer",
          quantity: "2",
          stationId: "bar",
          stationName: "Bar",
          why: "closed",
        },
      ],
      stations: [{ id: "kitchen", name: "Kitchen", open: true }],
    },
    check.checkId,
  );
  await el.updateComplete;
  const warning = el.shadowRoot!.querySelector<HTMLElement>("[data-draft-routing-warning]")!;
  expect(warning.textContent).toContain("Bar");
  expect(warning.textContent).toContain("⚠");
  expect(warning.querySelector("till-dead-ends-section")).toBeNull();
  await open(el);
  const details = el.shadowRoot!.querySelector<HTMLElement>("[data-draft-line-details]")!;
  const choices = details.querySelector<TillDeadEndsSection>("till-dead-ends-section")!;
  await choices.updateComplete;
  expect(choices.checkVisibility()).toBe(true);
  choices.dispatchEvent(new CustomEvent("make-at", { detail: { key: "0", stationId: "kitchen" } }));
  await el.updateComplete;
  expect(store(el).lines[0]!.makeAt).toBe("kitchen");
  expect(el.shadowRoot!.querySelector("[data-draft-routing-warning]")).toBeNull();
  expect(store(el).lines[0]!.quantity).toBe("2");
});

it.each(["sending", "locked", "group-command", "departed"] as const)(
  "retained unavailable choices cannot mutate after %s",
  async (state) => {
    const { el } = await holding();
    store(el).lines[0]!.unavailableOnServer = true;
    store(el).emit("changed");
    await el.updateComplete;
    await open(el);
    const remove = el.shadowRoot!.querySelector<HTMLElement>("[data-flag-remove]")!;
    const keep = el.shadowRoot!.querySelector<HTMLElement>("[data-flag-keep]")!;
    if (state === "sending") store(el).sending = true;
    if (state === "locked") store(el).lockEdits();
    if (state === "group-command") el.groupCommandBusy = true;
    if (state === "departed") el.remove();
    keep.click();
    remove.click();
    await el.updateComplete;
    expect(store(el).lines.map((line) => [line.product.id, line.quantity])).toEqual([
      ["beer", "2"],
    ]);
    if (state !== "departed") expect(el.shadowRoot!.querySelector("[data-flag-kept]")).toBeNull();
  },
);

it.each(["group-command", "departed", "other-bill"] as const)(
  "A738 a retained row's panel refuses edits after %s",
  async (state) => {
    const { el } = await holding();
    el.stations = ["bar", "kitchen"].map((id) => ({
      id,
      name: id,
      open: true,
      active: true,
      isDefault: false,
      byHand: null,
      sendsTo: null,
      why: "default" as const,
    }));
    await el.updateComplete;
    const picker = await open(el);
    expect(el.shadowRoot!.querySelector('[data-make-at="0"]')).toBeNull();
    const original = store(el);
    if (state === "group-command") el.groupCommandBusy = true;
    if (state === "departed") el.remove();
    if (state === "other-bill") {
      el.draftStore = new DraftStore();
      el.draftStore.addProduct(beer, "1");
      el.orderId = "other-bill";
    }
    await el.updateComplete;
    picker.dispatchEvent(
      new CustomEvent("wt-modifier-confirm", {
        detail: { product: beer, quantity: "3", note: "Stale note" },
        bubbles: true,
        composed: true,
      }),
    );
    expect(original.lines[0]!.makeAt).toBeUndefined();
    expect(original.lines[0]!.quantity).toBe("2");
  },
);

it("shows a retained course without offering that retired course for a new choice", async () => {
  const { el } = await holding();
  store(el).setLineCourse(0, "retired", {
    id: "retired",
    name: "Recorded course",
    displayOrder: 3,
    fireNowZoneIds: [],
  });
  await el.updateComplete;
  const picker = await open(el);
  expect(picker.shadowRoot!.querySelector('[name="course"]')).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-draft-group-name]")?.textContent?.trim()).toBe(
    "Recorded course",
  );
});

/** The space between each pair of drawn sections under the note, top to bottom. */
function sectionGaps(picker: TillModifierPicker, sections: Element[]): number[] {
  const note = picker.shadowRoot!.querySelector('[data-test="line-note"]')!;
  const boxes = [note, ...sections].map((each) => each.getBoundingClientRect());
  return boxes.slice(1).map((box, index) => box.top - boxes[index]!.bottom);
}

/** `--wt-space-3` in pixels, as the picker resolves it. */
function spaceThree(picker: TillModifierPicker, token = "--wt-space-3"): number {
  const probe = document.createElement("div");
  probe.style.blockSize = `var(${token})`;
  picker.shadowRoot!.append(probe);
  const size = probe.getBoundingClientRect().height;
  probe.remove();
  return size;
}

it.each([false, true])(
  "separates the sections under a row's note by one gap at 390, and starts the declarations a group's gap below them, with tools %s",
  async (withTools) => {
    const { el, host } = await holding();
    if (withTools) {
      store(el).lines[0]!.unavailableOnServer = true;
      store(el).emit("changed");
    }
    host.style.width = "390px";
    await page.viewport(390, 844);
    await resized(el);
    await showView(el, "order", { ifShown: true });
    const picker = await open(el);
    const root = picker.shadowRoot!;
    const noteField = root.querySelector('[data-test="line-note"]')!;
    const facts = root.querySelector("[data-line-nutrition] > :first-child")!;
    const tools = withTools ? el.shadowRoot!.querySelector("[data-draft-line-details]")! : null;
    if (tools !== null)
      expect(tools.querySelector("[data-flag-remove]")!.checkVisibility()).toBe(true);
    const gap = spaceThree(picker);
    expect(gap).toBeGreaterThan(0);
    const sections = tools === null ? [] : [tools];
    const gaps = sectionGaps(picker, sections);
    for (const each of gaps) expect(each).toBeCloseTo(gap, 0);
    const groupGap = spaceThree(picker, "--wt-space-4");
    expect(groupGap).toBeGreaterThan(gap);
    const factsTop =
      facts.getBoundingClientRect().top + parseFloat(getComputedStyle(facts).paddingTop);
    expect(factsTop - (tools ?? noteField).getBoundingClientRect().bottom).toBeCloseTo(groupGap, 0);
  },
);
