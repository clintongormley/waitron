import { useLocale } from "../testing/locale-setup.js";
import { reorder, setHelpMode, type WtHelpTooltip, type WtRowActions } from "@waitron/ui";
import { afterEach, expect, it, vi } from "vitest";
import { focusByKeyboard, middleWithin, textLines } from "@waitron/ui/src/test-helpers.js";
import { cdp, page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import type { VariantTable } from "./variant-table.js";
import "./variant-table.js";
import type { ProductEditorVariant } from "../api/client.js";
import { setLocale, t } from "../i18n/t.js";

useLocale("es-ES");

afterEach(cleanupWidgets);

/**
 * Three variants. Each one's staff name and customer name are DIFFERENT text, so an assertion can
 * tell which of the two a cell is showing — the table is a staff screen and must show the staff
 * name. The last has never been saved, so it has no id: the table cannot depend on one.
 */
const threeVariants = (): ProductEditorVariant[] => [
  {
    id: "1f1f1f1f-1f1f-4f1f-8f1f-1f1f1f1f1f1f",
    name: "Half",
    customerName: { es: "Half serving" },
    kitchenName: "1/2",
    image: null,
    unitPrice: "6.50",
    available: true,
    active: true,
  },
  {
    id: "2f2f2f2f-2f2f-4f2f-8f2f-2f2f2f2f2f2f",
    name: "Whole",
    customerName: { es: "Full serving" },
    kitchenName: "WHL",
    image: null,
    unitPrice: "12.00",
    available: false,
    active: true,
  },
  {
    name: "Double",
    customerName: { es: "Double serving" },
    kitchenName: "DBL",
    image: null,
    unitPrice: "20.00",
    available: true,
    active: true,
  },
];

/** A Spanish price, which the suite's default language writes with a no-break space before the
 * sign. The stacked-price assertions fold every space to a plain one, so they spell it plainly. */
const euros = (amount: string) => `${amount}\u00a0€`;

async function mountTable(props: Partial<VariantTable> = {}) {
  return (
    await mountWidget<VariantTable>("dashboard-variant-table", {
      variants: threeVariants(),
      ...props,
    })
  ).el;
}

function rows(el: VariantTable) {
  return [...el.shadowRoot!.querySelectorAll("tbody tr")];
}
function cells(el: VariantTable, column: number) {
  return rows(el).map((row) => {
    // The copy of the price a narrow table shows under the name is not part of the name.
    const cell = row.children[column]!.cloneNode(true) as Element;
    cell.querySelector(".stacked-price")?.remove();
    return cell.textContent!.trim();
  });
}
/** Runs `body` with the test frame at a desktop width, where the table keeps its price column. */
async function atDesktopWidth(body: () => Promise<void>): Promise<void> {
  const width = window.innerWidth,
    height = window.innerHeight;
  await page.viewport(1280, 800);
  try {
    expect(window.innerWidth).toBe(1280);
    await body();
  } finally {
    await page.viewport(width, height);
  }
}
function centre(row: Element) {
  const box = row.getBoundingClientRect();
  return box.top + box.height / 2;
}

function pointer(target: EventTarget, type: string, clientY: number) {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientY }));
}

function handles(el: VariantTable) {
  return rows(el).map((row) => row.querySelector<HTMLButtonElement>("button.handle")!);
}
function announcement(el: VariantTable) {
  return el.shadowRoot!.querySelector('[role="status"]')!.textContent;
}
function listen(el: VariantTable, name: string) {
  const seen = vi.fn();
  el.addEventListener(name, seen);
  return seen;
}
async function click(el: VariantTable, id: string) {
  el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${id}"]`)!.click();
  await el.updateComplete;
}

/** The price heading's button, which opens the product editor's unit chooser. */
const unitButton = (el: VariantTable) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="pricing-unit"]')!;

it("draws no status dropdown or show/hide toggle for archived variants", async () => {
  const el = await mountTable({
    variants: withRemoved(),
    deletedIds: new Set([threeVariants()[1]!.id!]),
  });
  expect(el.shadowRoot!.querySelector("wt-combobox[name=variant-status]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=show-inactive]")).toBeNull();
  expect(cells(el, 1)).toEqual(["Half", "Double"]);
});

it("names a pricing unit holding a replacement pattern in the chooser's label as written", async () => {
  const el = await mountTable({ unitLabel: "box $&" });
  expect(unitButton(el).getAttribute("aria-label")).toBe(
    t("editor.change_pricing_unit").split("{unit}").join("box $&"),
  );
});

it("asks for the pricing unit chooser from a button in the price heading that names the unit", async () => {
  const el = await mountTable({ unitLabel: "kg" });
  const unit = unitButton(el);
  expect(unit).not.toBeNull();
  expect(unit.textContent!.trim()).toBe("kg");
  expect(unit.getAttribute("aria-label")).toBe(
    t("editor.change_pricing_unit").replace("{unit}", "kg"),
  );
  expect(unit.getAttribute("aria-haspopup")).toBe("dialog");
  const asked = listen(el, "wt-unit-click");
  unit.click();
  expect(asked).toHaveBeenCalledOnce();
  expect(asked.mock.calls[0]![0].detail).toEqual({});
  el.busy = true;
  await el.updateComplete;
  expect(unit.disabled).toBe(true);
});

it("lists one row per variant with its staff name and price, and names the unit in the header", async () => {
  const el = await mountTable();
  expect(rows(el)).toHaveLength(3);
  expect(cells(el, 1)).toEqual(["Half", "Whole", "Double"]);
  expect(cells(el, 2)).toEqual([euros("6,50"), euros("12,00"), euros("20,00")]);
  el.unitLabel = "kg";
  await el.updateComplete;
  const unit = unitButton(el);
  // The heading names the price once, and the button shows only the unit, so a narrow column
  // still has room to read it.
  expect(unit.textContent!.trim()).toBe("kg");
  expect(unit.closest("th")!.textContent).toContain(t("product.price"));
  const asked = listen(el, "wt-unit-click");
  unit.click();
  expect(asked).toHaveBeenCalledOnce();
  // The table is a staff screen: the customer-facing name belongs to the receipt, not here.
  expect(el.shadowRoot!.textContent).not.toContain("Half serving");
});

it("puts focus back on the price heading's unit button when asked", async () => {
  await atDesktopWidth(async () => {
    const el = await mountTable({ unitLabel: "kg" });
    await el.focusUnit();
    expect(el.shadowRoot!.activeElement).toBe(unitButton(el));
  });
});

it("keeps the unit button in the price heading a tap target on both axes", async () => {
  await atDesktopWidth(async () => {
    const el = await mountTable({ unitLabel: "kg" });
    const tapMin = parseFloat(getComputedStyle(el).getPropertyValue("--wt-tap-min"));
    expect(tapMin).toBeGreaterThan(0);
    const rect = unitButton(el).getBoundingClientRect();
    expect(rect.height).toBeGreaterThanOrEqual(tapMin);
    expect(rect.width).toBeGreaterThanOrEqual(tapMin);
  });
});

it("leaves a --wt-space-2 gap between Price with its middot and the unit button", async () => {
  await atDesktopWidth(async () => {
    const el = await mountTable({ unitLabel: "kg" });
    const button = unitButton(el);
    const word = [...button.parentElement!.childNodes].find(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "",
    )!;
    expect(button.parentElement!.textContent!.replace(/\s+/g, " ").trim()).toContain(
      `${t("product.price")} · kg`,
    );
    const range = document.createRange();
    range.setStartBefore(word);
    range.setEndBefore(button);
    const wordEnd = range.getBoundingClientRect().right;
    const buttonStart = button.getBoundingClientRect().left;
    expect(buttonStart).toBeGreaterThan(wordEnd);
    const space2 = parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-2"));
    expect(space2).toBeGreaterThan(0);
    expect(buttonStart - wordEnd).toBeCloseTo(space2, 0);
  });
});

it("draws the pricing unit as an unbordered link with a dropdown chevron", async () => {
  await atDesktopWidth(async () => {
    const el = await mountTable({ unitLabel: "kg" });
    const unit = unitButton(el);
    await unit.updateComplete;
    const button = unit.shadowRoot!.querySelector("button")!;
    expect(getComputedStyle(button).borderTopWidth).toBe("0px");
    expect(unit.querySelector('wt-icon[name="chevron-down"]')).not.toBeNull();
    expect(unit.getAttribute("variant")).toBe("ghost");
  });
});

it("paints the pricing unit's chevron in the brand icon colour, beside its brand-coloured text", async () => {
  await atDesktopWidth(async () => {
    const el = await mountTable({ unitLabel: "kg" });
    el.style.setProperty("--wt-color-primary-text", "rgb(4, 5, 6)");
    el.style.setProperty("--wt-color-primary", "rgb(7, 8, 9)");
    const unit = unitButton(el);
    await unit.updateComplete;
    const button = unit.shadowRoot!.querySelector("button")!;
    expect(getComputedStyle(button).color).toBe("rgb(4, 5, 6)");
    const icon = unit.querySelector('wt-icon[name="chevron-down"]')!;
    expect(getComputedStyle(icon).color).toBe("rgb(7, 8, 9)");
  });
});

// Each width shows the price exactly once, so neither a sighted person nor a screen reader meets it
// twice: in its own column on a wide table, under the name on a narrow one.
it("moves each price under its name on a narrow table, and back to its own column on a wide one", async () => {
  const shown = (element: Element | null) => (element?.getClientRects().length ?? 0) > 0;
  const el = await mountTable({ basePrice: "9.00" });
  el.variants = [{ ...threeVariants()[0]!, unitPrice: null }, ...threeVariants().slice(1)];
  await el.updateComplete;
  el.style.width = "20rem";
  await new Promise((resolve) => requestAnimationFrame(resolve));
  for (const row of rows(el)) {
    expect(shown(row.children[2]!)).toBe(false);
    expect(shown(row.querySelector(".stacked-price"))).toBe(true);
  }
  expect(shown(el.shadowRoot!.querySelector("thead th:nth-child(3)"))).toBe(false);
  const stacked = (index: number) =>
    el.shadowRoot!.querySelector(`[data-test="stacked-price-${index}"]`)!.textContent!;
  expect(stacked(0).replace(/\s+/g, " ").trim()).toBe(`${t("product.price")} 9,00 €`);
  expect(stacked(2).replace(/\s+/g, " ").trim()).toBe(`${t("product.price")} 20,00 €`);
  el.style.width = "40rem";
  await new Promise((resolve) => requestAnimationFrame(resolve));
  for (const row of rows(el)) {
    expect(shown(row.children[2]!)).toBe(true);
    expect(shown(row.querySelector(".stacked-price"))).toBe(false);
  }
  expect(cells(el, 2)).toEqual([euros("9,00"), euros("12,00"), euros("20,00")]);
});

it("leaves a gap of the smallest space token between a name and the price under it on a narrow table", async () => {
  const el = await mountTable();
  el.variants = [
    { ...threeVariants()[0]!, name: "Half portion of the long-cured house ham" },
    ...threeVariants().slice(1),
  ];
  el.style.setProperty("--wt-space-1", "4px");
  el.style.width = "20rem";
  await el.updateComplete;
  await new Promise((resolve) => requestAnimationFrame(resolve));
  for (const [index, row] of rows(el).entries()) {
    const cell = row.children[1]!;
    const name = [...cell.childNodes].find(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "",
    )!;
    const range = document.createRange();
    range.selectNodeContents(name);
    const lines = [...range.getClientRects()];
    if (index === 0) expect(new Set(lines.map((line) => line.top)).size).toBeGreaterThan(1);
    const nameBottom = Math.max(...lines.map((line) => line.bottom));
    const price = cell.querySelector(".stacked-price")!.getBoundingClientRect();
    expect(price.top - nameBottom).toBeGreaterThanOrEqual(4);
  }
});

it("caps the name cell with the shared sizing token, not a literal width", async () => {
  const el = await mountTable();
  // Read the token off the element rather than restating its number here: if the token layer did not
  // define it the first assertion fails, so the comparison below can never pass on two blanks.
  const capped = getComputedStyle(el).getPropertyValue("--wt-cell-name-max-width").trim();
  expect(capped).not.toBe("");
  expect(getComputedStyle(rows(el)[0]!.children[1]!).maxWidth).toBe(capped);
});

it("reports which variant's availability changed, and does not let the switch's own event escape", async () => {
  const el = await mountTable();
  const toggled = listen(el, "wt-toggle-available");
  const changed = listen(el, "wt-change");
  el.shadowRoot!.querySelector('[data-test="available-1"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { checked: true }, bubbles: true, composed: true }),
  );
  expect(toggled).toHaveBeenCalledTimes(1);
  expect(toggled.mock.calls[0]![0].detail).toEqual({ index: 1, available: true });
  expect(toggled.mock.calls[0]![0].bubbles).toBe(true);
  expect(toggled.mock.calls[0]![0].composed).toBe(true);
  // Re-emitting without stopping the original would have the host count one change twice.
  expect(changed).not.toHaveBeenCalled();
});

it("keeps the row menu's keyboard focus ring inside the table at 390 px", async () => {
  const { innerWidth, innerHeight } = window;
  await page.viewport(390, 844);
  try {
    const table = await mountTable();
    const menu = table.shadowRoot!.querySelector<WtRowActions>('[data-test="actions-1"]')!;
    await menu.updateComplete;
    const trigger = menu.shadowRoot!.querySelector<HTMLButtonElement>('[part="trigger"]')!;
    await focusByKeyboard(trigger);
    const style = getComputedStyle(trigger);
    expect(style.outlineStyle).toBe("solid");
    const ringRight =
      trigger.getBoundingClientRect().right +
      parseFloat(style.outlineWidth) +
      parseFloat(style.outlineOffset);
    expect(ringRight).toBeLessThanOrEqual(
      table.shadowRoot!.querySelector(".wrap")!.getBoundingClientRect().right,
    );
  } finally {
    await page.viewport(innerWidth, innerHeight);
  }
});

it("edits and removes the variant whose row the menu belongs to", async () => {
  const el = await mountTable();
  const edit = listen(el, "wt-edit");
  const remove = listen(el, "wt-remove");
  await click(el, "edit-2");
  await click(el, "remove-0");
  expect(edit.mock.calls[0]![0].detail).toEqual({ index: 2, via: "menu" });
  expect(remove.mock.calls[0]![0].detail).toEqual({ index: 0 });
  expect(edit.mock.calls[0]![0].composed).toBe(true);
  expect(remove.mock.calls[0]![0].composed).toBe(true);
});

it("moves a row on ArrowDown, tells the host where it went, and announces the new position", async () => {
  const el = await mountTable();
  const reordered = listen(el, "wt-reorder");
  const first = handles(el)[0]!;
  const key = first.dataset.test;
  first.focus();
  first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  await el.updateComplete;
  expect(reordered.mock.calls[0]![0].detail).toEqual({ from: 0, to: 1 });
  expect(cells(el, 1)).toEqual(["Whole", "Half", "Double"]);
  expect(announcement(el)).toBe(
    t("action.reordered").replace("{item}", "Half").replace("{index}", "2").replace("{total}", "3"),
  );
  // The host applies the move and hands the array back. The row keeps its identity, so the handle a
  // keyboard user is holding stays under their focus and a second press moves the same row again.
  el.variants = reorder(el.variants, 0, 1);
  await el.updateComplete;
  expect(cells(el, 1)).toEqual(["Whole", "Half", "Double"]);
  // Named first: a handle that no longer exists would make `activeElement` and the query BOTH null,
  // and the comparison would pass while proving nothing.
  const moved = el.shadowRoot!.querySelector(`[data-test="${key}"]`);
  expect(moved).not.toBeNull();
  expect(el.shadowRoot!.activeElement).toBe(moved);
});

it("moves nothing when the top row is asked to go up", async () => {
  const el = await mountTable();
  const reordered = listen(el, "wt-reorder");
  handles(el)[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
  await el.updateComplete;
  expect(reordered).not.toHaveBeenCalled();
  expect(cells(el, 1)).toEqual(["Half", "Whole", "Double"]);
});

it("changes nothing while the product is being saved", async () => {
  const el = await mountTable({ busy: true });
  const seen = ["wt-reorder", "wt-edit", "wt-remove", "wt-toggle-available"].map((name) =>
    listen(el, name),
  );
  const first = handles(el)[0]!;
  expect(first.disabled).toBe(true);
  first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  expect(activator(el, 0)!.disabled).toBe(true);
  await click(el, "edit-row-0");
  await click(el, "edit-0");
  await click(el, "remove-0");
  el.shadowRoot!.querySelector('[data-test="available-0"]')!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { checked: false }, bubbles: true, composed: true }),
  );
  for (const listener of seen) expect(listener).not.toHaveBeenCalled();
});

it("gives a variant with no name yet a spoken name, so its handle and menu are not nameless", async () => {
  const el = await mountTable({
    variants: [
      {
        name: "",
        customerName: null,
        kitchenName: null,
        image: null,
        unitPrice: "1.00",
        available: true,
        active: true,
      },
      {
        name: "Whole",
        customerName: null,
        kitchenName: null,
        image: null,
        unitPrice: "2.00",
        available: true,
        active: true,
      },
    ],
  });
  expect(handles(el)[0]!.getAttribute("aria-label")).toBe(
    `${t("editor.reorder_variant")}: ${t("editor.variant")}`,
  );
});

it("takes a variant the host adds without renaming the rows already there", async () => {
  const el = await mountTable();
  const keys = handles(el).map((handle) => handle.dataset.test);
  el.variants = [
    ...el.variants,
    {
      name: "Triple",
      customerName: null,
      kitchenName: null,
      image: null,
      unitPrice: "30.00",
      available: true,
      active: true,
    },
  ];
  await el.updateComplete;
  expect(cells(el, 1)).toEqual(["Half", "Whole", "Double", "Triple"]);
  expect(
    handles(el)
      .map((handle) => handle.dataset.test)
      .slice(0, 3),
  ).toEqual(keys);
});

it("marks the row a reported problem belongs to, and leaves the others alone", async () => {
  const el = await mountTable({ errors: { 1: "Enter a valid price" } });
  const marked = rows(el).map((row) => row.classList.contains("invalid"));
  expect(marked).toEqual([false, true, false]);
  expect(el.shadowRoot!.querySelector('[data-test="error-1"]')!.textContent!.trim()).toBe(
    "Enter a valid price",
  );
  expect(el.shadowRoot!.querySelector('[data-test="error-0"]')).toBeNull();
  // The mark has to PAINT, not merely be in the DOM: a class whose rule never reaches these nodes
  // leaves a row that looks exactly like a valid one while every attribute assertion still passes.
  const border = (index: number) =>
    getComputedStyle(rows(el)[index]!.children[0]!).borderInlineStartWidth;
  expect(border(1)).not.toBe(border(0));
  expect(border(1)).toBe("2px");
});

/** The three variants with the middle one removed: Inactive, and saved, as only a saved variant can
 * be (a new one that is removed leaves the draft instead). */
const withRemoved = (): ProductEditorVariant[] =>
  threeVariants().map((variant, index) => (index === 1 ? { ...variant, active: false } : variant));

it("shows a variant with no price of its own as the base price it sells at", async () => {
  const el = await mountTable({
    basePrice: "9.00",
    variants: threeVariants().map((variant, index) =>
      index === 0 ? { ...variant, unitPrice: null } : variant,
    ),
  });
  expect(cells(el, 2)).toEqual([euros("9,00"), euros("12,00"), euros("20,00")]);
});

it.each([
  {
    locale: "en-GB",
    archive: "Delete",
    keep: "Keep",
    remove: "Remove",
    badge: "Deleted when saved",
    none: "No variants.",
  },
  {
    locale: "es-ES",
    archive: "Eliminar",
    keep: "Conservar",
    remove: "Eliminar",
    badge: "Se elimina al guardar",
    none: "No hay variantes.",
  },
])(
  "in $locale, archives and keeps a saved variant, and removes one never saved",
  async ({ locale, archive, keep, remove, badge, none }) => {
    setLocale(locale);
    try {
      const el = await mountTable({ variants: withRemoved() });
      const label = (test: string) => {
        const control = el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${test}"]`);
        expect(control, test).not.toBeNull();
        return control!.textContent!.trim();
      };
      expect(label("remove-0")).toBe(archive);
      expect([label("remove-0"), label("restore-1"), label("remove-2")]).toEqual([
        archive,
        keep,
        remove,
      ]);
      expect(label("inactive-1")).toBe(badge);
      el.variants = el.variants.map((variant) => ({ ...variant, id: variant.name, active: false }));
      el.deletedIds = new Set(el.variants.map((variant) => variant.id!));
      await el.updateComplete;
      expect(label("no-variants")).toBe(none);
    } finally {
      setLocale("es-ES");
    }
  },
);

it("never draws a row whose id was archived before this draft, even with a row error", async () => {
  const el = await mountTable({
    variants: threeVariants(),
    deletedIds: new Set([threeVariants()[1]!.id!]),
  });
  expect(cells(el, 1)).toEqual(["Half", "Double"]);
  el.errors = { 1: "Enter a name" };
  await el.updateComplete;
  expect(cells(el, 1)).toEqual(["Half", "Double"]);
  expect(el.shadowRoot!.querySelector('[data-test="actions-1"]')).toBeNull();
});

it("says so when every variant was archived before and keeps those rows hidden", async () => {
  const el = await mountTable();
  expect(el.shadowRoot!.querySelector('[data-test="no-variants"]')).toBeNull();
  el.variants = el.variants.map((variant) => ({ ...variant, id: variant.name, active: false }));
  el.deletedIds = new Set(el.variants.map((variant) => variant.id!));
  await el.updateComplete;
  expect(rows(el)).toHaveLength(0);
  expect(
    el.shadowRoot!.querySelector('[data-test="no-variants"] .empty-read-message[role=status]'),
  ).not.toBeNull();
  expect(el.shadowRoot!.querySelector('[data-test="no-variants"]')!.textContent!.trim()).toBe(
    t("editor.variants_all_deleted"),
  );
  el.variants = [...el.variants];
  await el.updateComplete;
  expect(rows(el)).toHaveLength(0);
});

it("names each row by its place in the whole list, hidden rows included", async () => {
  const el = await mountTable({
    variants: withRemoved(),
    deletedIds: new Set([threeVariants()[1]!.id!]),
  });
  const edit = listen(el, "wt-edit");
  const remove = listen(el, "wt-remove");
  expect(rows(el).map((row) => row.getAttribute("data-test"))).toEqual(["row-0", "row-2"]);
  // Double is the second row on screen and the THIRD variant the host holds.
  await click(el, "edit-2");
  await click(el, "remove-2");
  expect(edit.mock.calls[0]![0].detail).toEqual({ index: 2, via: "menu" });
  expect(remove.mock.calls[0]![0].detail).toEqual({ index: 2 });
});

it("offers Keep instead of Remove on a variant archived in this draft", async () => {
  const el = await mountTable({ variants: withRemoved() });
  expect(el.shadowRoot!.querySelector('[data-test="remove-1"]')).toBeNull();
  const restore = listen(el, "wt-restore");
  await click(el, "restore-1");
  expect(restore.mock.calls[0]![0].detail).toEqual({ index: 1 });
  expect(restore.mock.calls[0]![0].composed).toBe(true);
});

it("with help on, Keep has a badge that explains it, and Keep still works", async () => {
  setLocale("en-GB");
  setHelpMode(true);
  try {
    const el = await mountTable({ variants: withRemoved() });
    const menu = el.shadowRoot!.querySelector<WtRowActions>('[data-test="actions-1"]')!;
    const popup = menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    menu.show();
    await vi.waitFor(() => expect(popup.matches(":popover-open")).toBe(true));
    const keep = el.shadowRoot!.querySelector<HTMLElement>('[data-test="restore-1"]')!;
    const row = keep.closest("wt-menu-row")!;
    expect(row).not.toBeNull();
    const badge = row.shadowRoot!.querySelector<WtHelpTooltip>("wt-help-tooltip")!;
    await badge.updateComplete;
    const badgeButton = badge.shadowRoot!.querySelector("button")!;
    await expect.element(badgeButton).toHaveAccessibleName("Help: Keep");
    expect(badge.textContent!.trim()).toBe(t("help.products.keep_variant"));
    expect(el.shadowRoot!.querySelectorAll("wt-menu-row")).toHaveLength(1);

    const restore = listen(el, "wt-restore");
    await userEvent.click(badgeButton);
    const box = badge.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    await vi.waitFor(() => expect(box.matches(":popover-open")).toBe(true));
    expect(restore).not.toHaveBeenCalled();

    await userEvent.click(keep.shadowRoot!.querySelector("button")!);
    expect(restore).toHaveBeenCalledOnce();
    expect(restore.mock.calls[0]![0].detail).toEqual({ index: 1 });
  } finally {
    setHelpMode(false);
    setLocale("es-ES");
  }
});

it("opens a saved variant's own page, and offers nothing to open for one never saved", async () => {
  const el = await mountTable();
  const open = listen(el, "wt-open");
  await click(el, "open-1");
  expect(open.mock.calls[0]![0].detail).toEqual({ index: 1 });
  expect(open.mock.calls[0]![0].composed).toBe(true);
  // Double has no id yet, so there is no page to open until the product is saved.
  expect(el.shadowRoot!.querySelector('[data-test="open-2"]')).toBeNull();
});

it("offers the full variant link to the browser and handles plain Open in place", async () => {
  const href = "/products/product/half";
  const el = await mountTable({ openHref: () => href });
  const opened = listen(el, "wt-open");
  const link = el.shadowRoot!.querySelector<HTMLAnchorElement>('a[data-test="open-0"]');
  expect(link?.getAttribute("href")).toBe(href);
  expect(link?.draggable).toBe(false);
  expect(link?.querySelector("wt-icon")?.getAttribute("name")).toBe("menu-open");
  const gesture = { bubbles: true, composed: true, cancelable: true };
  for (const event of [
    new MouseEvent("click", { ...gesture, ctrlKey: true }),
    new MouseEvent("click", { ...gesture, metaKey: true }),
    new MouseEvent("auxclick", { ...gesture, button: 1 }),
  ]) {
    const observed = vi.fn((click: Event) => {
      const offeredToBrowser = !click.defaultPrevented;
      click.preventDefault();
      return offeredToBrowser;
    });
    document.addEventListener(event.type, observed, { once: true });
    try {
      link!.dispatchEvent(event);
      expect(observed).toHaveReturnedWith(true);
    } finally {
      document.removeEventListener(event.type, observed);
    }
  }
  expect(opened).not.toHaveBeenCalled();
  await click(el, "open-0");
  expect(opened).toHaveBeenCalledOnce();
  expect(opened.mock.lastCall?.[0].detail).toEqual({ index: 0 });
});

it("moves a row among the rows on screen and reports the move in the whole list", async () => {
  const el = await mountTable({
    variants: withRemoved(),
    deletedIds: new Set([threeVariants()[1]!.id!]),
  });
  const reordered = listen(el, "wt-reorder");
  handles(el)[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  await el.updateComplete;
  expect(cells(el, 1)).toEqual(["Double", "Half"]);
  // Half lands where Double was, past the hidden Whole, so the host's list reads Whole, Double,
  // Half — the same order among the visible rows as the screen shows.
  expect(reordered.mock.calls[0]![0].detail).toEqual({ from: 0, to: 2 });
  expect(reorder(withRemoved(), 0, 2).map((variant) => variant.name)).toEqual([
    "Whole",
    "Double",
    "Half",
  ]);
  expect(announcement(el)).toBe(
    t("action.reordered").replace("{item}", "Half").replace("{index}", "2").replace("{total}", "2"),
  );
});

it("puts the whole list back, hidden rows included, when Escape cancels a drag", async () => {
  const el = await mountTable({
    variants: withRemoved(),
    deletedIds: new Set([threeVariants()[1]!.id!]),
  });
  // What the host's list becomes as it applies each move the table reports.
  let list = withRemoved();
  el.addEventListener("wt-reorder", (event) => {
    const { from, to } = (event as CustomEvent<{ from: number; to: number }>).detail;
    list = reorder(list, from, to);
  });
  const [half, double] = rows(el);
  pointer(handles(el)[0]!, "pointerdown", centre(half!));
  pointer(document, "pointermove", centre(double!));
  await el.updateComplete;
  expect(cells(el, 1)).toEqual(["Double", "Half"]);
  expect(list.map((variant) => variant.name)).toEqual(["Whole", "Double", "Half"]);
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await el.updateComplete;
  expect(cells(el, 1)).toEqual(["Half", "Double"]);
  expect(list.map((variant) => variant.name)).toEqual(["Half", "Whole", "Double"]);
});

it("reports no move when Escape finds the dragged row's starting place gone from the list", async () => {
  const el = await mountTable();
  const reordered = listen(el, "wt-reorder");
  const [, whole, double] = el.variants;
  pointer(handles(el)[2]!, "pointerdown", centre(rows(el)[2]!));
  pointer(document, "pointermove", centre(rows(el)[1]!));
  await el.updateComplete;
  pointer(document, "pointermove", centre(rows(el)[0]!));
  await el.updateComplete;
  expect(cells(el, 1)).toEqual(["Double", "Half", "Whole"]);
  expect(reordered).toHaveBeenCalledTimes(2);
  // Mid-drag the host's list loses Half, so the third place Double started from no longer exists.
  el.variants = [double!, whole!];
  await el.updateComplete;
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await el.updateComplete;
  expect(reordered).toHaveBeenCalledTimes(2);
  expect(cells(el, 1)).toEqual(["Double", "Whole"]);
});

it("shows a problem beside a variant archived in this draft", async () => {
  const el = await mountTable({ variants: withRemoved(), errors: { 1: "Enter a name" } });
  expect(cells(el, 1)[1]).toContain("Whole");
  expect(el.shadowRoot!.querySelector('[data-test="error-1"]')).not.toBeNull();
});

it("changes nothing from Open or Restore while the product is being saved", async () => {
  const el = await mountTable({
    variants: withRemoved(),
    busy: true,
    openHref: () => "/products/product/half",
  });
  expect(el.shadowRoot!.querySelector('a[data-test="open-0"]')).toBeNull();
  const seen = ["wt-open", "wt-restore"].map((name) => listen(el, name));
  await click(el, "open-0");
  await click(el, "restore-1");
  for (const listener of seen) expect(listener).not.toHaveBeenCalled();
});

it("shows every row when a variant is added that the hidden rows would hide", async () => {
  const el = await mountTable({ variants: withRemoved().slice(0, 2) });
  expect(cells(el, 1)).toHaveLength(2);
  el.variants = [...el.variants, { ...threeVariants()[2]!, active: false }];
  await el.updateComplete;
  expect(cells(el, 1).map((text) => text.split(/\s/)[0])).toEqual(["Half", "Whole", "Double"]);
  expect(el.shadowRoot!.querySelector("[data-test=show-inactive]")).toBeNull();
});

it("does not ask the host for a show/hide toggle when a draft row has an error", async () => {
  const el = await mountTable({ variants: withRemoved() });
  const shown = listen(el, "wt-show-inactive");
  el.variants = [...el.variants];
  await el.updateComplete;
  expect(shown).not.toHaveBeenCalled();
  el.errors = { 1: "Enter a name" };
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=error-1]")).not.toBeNull();
  expect(shown).not.toHaveBeenCalled();
});

it("shows no price hint at all while the product has no base price yet", async () => {
  const el = await mountTable({
    basePrice: "",
    variants: threeVariants().map((variant, index) =>
      index === 0 ? { ...variant, unitPrice: null } : variant,
    ),
  });
  expect(cells(el, 2)).toEqual(["", euros("12,00"), euros("20,00")]);
});

it("disables Open and says why while the product has changes not yet saved", async () => {
  const el = await mountTable({ openBlocked: true, openHref: () => "/products/product/half" });
  const open = listen(el, "wt-open");
  const button = el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
    '[data-test="open-0"]',
  )!;
  expect(button.disabled).toBe(true);
  button.click();
  expect(open).not.toHaveBeenCalled();
  expect(el.shadowRoot!.querySelector('[data-test="open-blocked"]')!.textContent!.trim()).toBe(
    t("editor.open_variant_blocked"),
  );
  // Edit and Remove act on the draft itself, so they stay available.
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>('[data-test="edit-0"]')!
      .disabled,
  ).toBe(false);
  el.openBlocked = false;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector('[data-test="open-blocked"]')).toBeNull();
  await click(el, "open-0");
  expect(open).toHaveBeenCalledOnce();
});

it("names each row's availability switch without repeating the column heading beside it", async () => {
  const el = await mountTable();
  const toggle = el.shadowRoot!.querySelector('[data-test="available-0"]')!;
  expect(toggle.hasAttribute("hide-label")).toBe(true);
  expect(toggle.getAttribute("label")).toBe(t("editor.available"));
});

/** Applies Remove and Restore the way the product editor does: the variant is handed back as a NEW
 * object, or — one never saved — dropped. */
function applyRemoveAndRestore(el: VariantTable) {
  const set = (index: number, active: boolean) =>
    el.variants.map((variant, i) => (i === index ? { ...variant, active } : variant));
  el.addEventListener("wt-remove", (event) => {
    const { index } = (event as CustomEvent<{ index: number }>).detail;
    el.variants =
      el.variants[index]!.id === undefined
        ? el.variants.filter((_, i) => i !== index)
        : set(index, false);
  });
  el.addEventListener("wt-restore", (event) => {
    el.variants = set((event as CustomEvent<{ index: number }>).detail.index, true);
  });
}
/** Chooses a row's action from its menu, the way a keyboard user does. */
async function chooseFromMenu(el: VariantTable, action: string, index: number) {
  el.shadowRoot!.querySelector<HTMLElement & { show(): void }>(
    `[data-test="actions-${index}"]`,
  )!.show();
  const button = el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${action}-${index}"]`)!;
  button.focus();
  button.click();
  await el.updateComplete;
}
const focused = (el: VariantTable) => {
  const active = el.shadowRoot!.activeElement;
  return active?.getAttribute("data-test") ?? active?.getAttribute("name") ?? null;
};

it("keeps focus on a row's actions when Remove or Restore leaves the row on screen", async () => {
  const el = await mountTable({ variants: withRemoved() });
  applyRemoveAndRestore(el);
  await chooseFromMenu(el, "restore", 1);
  await expect.poll(() => focused(el)).toBe("actions-1");
  await chooseFromMenu(el, "remove", 1);
  await expect.poll(() => focused(el)).toBe("actions-1");
  expect(el.variants[1]!.active).toBe(false);
});

it("moves focus to the next unsaved row when Remove drops a row, and leaves it to the host when none is left", async () => {
  const el = await mountTable({
    variants: threeVariants().map((variant) => {
      const fresh = { ...variant };
      delete fresh.id;
      return fresh;
    }),
  });
  applyRemoveAndRestore(el);
  await chooseFromMenu(el, "remove", 0);
  await expect.poll(() => focused(el)).toBe("actions-0");
  expect(el.variants.map((variant) => variant.name)).toEqual(["Whole", "Double"]);
  await chooseFromMenu(el, "remove", 1);
  await expect.poll(() => focused(el)).toBe("actions-0");
  await chooseFromMenu(el, "remove", 0);
  await el.updateComplete;
  expect(rows(el)).toHaveLength(0);
  expect(focused(el)).toBeNull();
});

// Spanish writes a no-break space (U+00A0) before the sign, spelled out here rather than taken from
// the formatter the table calls.
it.each([
  { locale: "en-GB", base: "€9.00", own: "€12.00" },
  { locale: "es-ES", base: "9,00\u00a0€", own: "12,00\u00a0€" },
])(
  "writes each price, and the base price a variant sells at, with the euro sign where $locale writes it",
  async ({ locale, base, own }) => {
    setLocale(locale);
    try {
      const el = await mountTable({
        basePrice: "9.00",
        variants: threeVariants().map((variant, index) =>
          index === 0 ? { ...variant, unitPrice: null } : variant,
        ),
      });
      const amounts = (at: Element) =>
        [...at.querySelectorAll(".amount")].map((a) => a.textContent);
      expect(cells(el, 2).slice(0, 2)).toEqual([base, own]);
      expect(amounts(rows(el)[1]!.children[2]!)).toEqual([own]);
      // The copy under the name, which a narrow table shows, is written the same way.
      expect(amounts(el.shadowRoot!.querySelector('[data-test="stacked-price-0"]')!)).toEqual([
        base,
      ]);
      expect(amounts(el.shadowRoot!.querySelector('[data-test="stacked-price-1"]')!)).toEqual([
        own,
      ]);
    } finally {
      setLocale("es-ES");
    }
  },
);

it("draws the base price a variant sells at in muted ink, like a field's hint", async () => {
  const el = await mountTable({
    basePrice: "9.00",
    variants: threeVariants().map((variant, index) =>
      index === 0 ? { ...variant, unitPrice: null } : variant,
    ),
  });
  el.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
  for (const at of [
    rows(el)[0]!.children[2]!,
    el.shadowRoot!.querySelector('[data-test="stacked-price-0"]')!,
  ]) {
    const amount = at.querySelector(".amount")!;
    expect(getComputedStyle(amount).color).toBe("rgb(7, 8, 9)");
  }
  expect(getComputedStyle(rows(el)[1]!.children[2]!.querySelector(".amount")!).color).not.toBe(
    "rgb(7, 8, 9)",
  );
});

it("shows a base price still being typed as it stands, not as a sign beside NaN", async () => {
  const el = await mountTable({
    basePrice: "9,5x",
    variants: threeVariants().map((variant, index) =>
      index === 0 ? { ...variant, unitPrice: null } : variant,
    ),
  });
  expect(cells(el, 2)[0]).toBe("9,5x");
});

/** The control a click anywhere on a row's free space lands on: the row is an Edit button. */
function activator(el: VariantTable, index: number) {
  return el.shadowRoot!.querySelector<HTMLButtonElement>(`[data-test="edit-row-${index}"]`);
}
/** What a pointer at the middle of `target` would land on, as the table's shadow root sees it. */
function hit(el: VariantTable, target: Element): Element | null {
  const box = target.getBoundingClientRect();
  return el.shadowRoot!.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
}

it("opens a variant's edit window from a click anywhere on its row", async () => {
  await atDesktopWidth(async () => {
    const el = await mountTable({ variants: withRemoved() });
    const edit = listen(el, "wt-edit");
    // What is under the pointer on the name and on the price is what gets the click.
    const onName = hit(el, rows(el)[2]!.children[1]!);
    const onPrice = hit(el, rows(el)[0]!.children[2]!);
    expect(onName).toBe(activator(el, 2));
    expect(onPrice).toBe(activator(el, 0));
    (onName as HTMLElement).click();
    (onPrice as HTMLElement).click();
    expect(edit.mock.calls.map(([event]) => event.detail)).toEqual([
      { index: 2, via: "row" },
      { index: 0, via: "row" },
    ]);
    expect(edit.mock.calls[0]![0].bubbles).toBe(true);
    expect(edit.mock.calls[0]![0].composed).toBe(true);
  });
});

it("opens a variant's edit window from Enter on its row, named for a screen reader", async () => {
  const el = await mountTable();
  const edit = listen(el, "wt-edit");
  const row = activator(el, 1)!;
  expect(row).not.toBeNull();
  expect(row.getAttribute("aria-label")).toBe(`${t("action.edit")}: Whole`);
  row.focus();
  await userEvent.keyboard("{Enter}");
  expect(edit.mock.calls.map(([event]) => event.detail)).toEqual([{ index: 1, via: "row" }]);
});

it("links both saved variant Edit controls and leaves draft Edit as a button", async () => {
  const href = "/products/product/p1/edit-variant/1f1f1f1f-1f1f-4f1f-8f1f-1f1f1f1f1f1f";
  const el = await mountTable({
    editHref: (id: string) => `/products/product/p1/edit-variant/${id}`,
  });
  const edits = listen(el, "wt-edit");
  for (const [test, via] of [
    ["edit-row-0", "row"],
    ["edit-0", "menu"],
  ] as const) {
    const link = el.shadowRoot!.querySelector<HTMLAnchorElement>(`a[data-test="${test}"]`);
    expect(link?.getAttribute("href")).toBe(href);
    expect(link?.draggable).toBe(false);
    for (const event of [
      new MouseEvent("click", { metaKey: true, cancelable: true }),
      new MouseEvent("auxclick", { button: 1, cancelable: true }),
    ]) {
      let offeredToBrowser = false;
      link!.addEventListener(
        event.type,
        (event) => {
          offeredToBrowser = !event.defaultPrevented;
          event.preventDefault();
        },
        { once: true },
      );
      link!.dispatchEvent(event);
      expect(offeredToBrowser).toBe(true);
    }
    link!.click();
    expect(edits.mock.lastCall?.[0].detail).toEqual({ index: 0, via });
  }
  expect(edits).toHaveBeenCalledTimes(2);
  expect(activator(el, 2)).toBeInstanceOf(HTMLButtonElement);
  expect(el.shadowRoot!.querySelector('wt-button[data-test="edit-2"]')).not.toBeNull();
});

it("opens a saved variant after the pointer moves slightly on its row link", async () => {
  const el = await mountTable({ editHref: () => "/products/product/p1/edit-variant/half" });
  const edits = listen(el, "wt-edit");
  const name = rows(el)[0]!.children[1]!.getBoundingClientRect();
  const frame = window.frameElement!.getBoundingClientRect();
  const scale = frame.width / innerWidth;
  const x = frame.left + (name.left + name.width / 2) * scale;
  const y = frame.top + (name.top + name.height / 2) * scale;
  const mouse = cdp();
  await mouse.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x,
    y,
    button: "left",
    clickCount: 1,
  });
  await mouse.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + 7, y, buttons: 1 });
  await mouse.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: x + 7,
    y,
    button: "left",
    clickCount: 1,
  });
  expect(edits.mock.calls.map(([event]) => event.detail)).toEqual([{ index: 0, via: "row" }]);
});

it("leaves the drag handle, the Available switch and the row menu under the pointer", async () => {
  await atDesktopWidth(async () => {
    const el = await mountTable();
    const row = rows(el)[0]!;
    expect(activator(el, 0)).not.toBeNull();
    for (const control of [
      row.querySelector("button.handle")!,
      row.querySelector('[data-test="available-0"]')!,
      row.querySelector('[data-test="actions-0"]')!,
    ]) {
      const under = hit(el, control);
      expect(under === control || control.contains(under)).toBe(true);
    }
  });
});

/** A point inside `cell` that is not on `control`: the strip of padding above it. */
function besideControl(cell: Element, control: Element): { x: number; y: number } {
  const room = cell.getBoundingClientRect();
  const y = room.top + 2;
  expect(y).toBeLessThan(control.getBoundingClientRect().top);
  return { x: room.left + room.width / 2, y };
}

it("opens a variant's edit window from the empty space beside the handle, the switch and the menu", async () => {
  await atDesktopWidth(async () => {
    const el = await mountTable();
    const edit = listen(el, "wt-edit");
    const row = rows(el)[1]!;
    const button = activator(el, 1)!;
    for (const control of [
      row.querySelector("button.handle")!,
      row.querySelector('[data-test="available-1"]')!,
      row.querySelector('[data-test="actions-1"]')!,
    ]) {
      const { x, y } = besideControl(control.closest("td")!, control);
      expect(el.shadowRoot!.elementFromPoint(x, y)).toBe(button);
      // A real click: Playwright refuses one whose point some other element would take.
      const box = button.getBoundingClientRect();
      await userEvent.click(button, { position: { x: x - box.left, y: y - box.top } });
    }
    expect(edit.mock.calls.map(([event]) => event.detail)).toEqual([
      { index: 1, via: "row" },
      { index: 1, via: "row" },
      { index: 1, via: "row" },
    ]);
  });
});

it("keeps every part of the Available switch above the row's button", async () => {
  await atDesktopWidth(async () => {
    const el = await mountTable();
    const edit = listen(el, "wt-edit");
    const toggle = el.shadowRoot!.querySelector<HTMLElement>('[data-test="available-0"]')!;
    const box = toggle.getBoundingClientRect();
    const thumb = toggle.shadowRoot!.querySelector(".thumb")!.getBoundingClientRect();
    const points = [
      { x: box.left + 1, y: box.top + 1 },
      { x: box.right - 1, y: box.top + 1 },
      { x: box.left + 1, y: box.bottom - 1 },
      { x: box.right - 1, y: box.bottom - 1 },
      { x: box.left + box.width / 2, y: box.top + box.height / 2 },
      { x: thumb.left + thumb.width / 2, y: thumb.top + thumb.height / 2 },
    ];
    for (const { x, y } of points) expect(el.shadowRoot!.elementFromPoint(x, y)).toBe(toggle);
    for (const { x, y } of points) {
      await userEvent.click(toggle, { position: { x: x - box.left, y: y - box.top } });
    }
    expect(edit).not.toHaveBeenCalled();
  });
});

/** The colour `token` resolves to where the table is mounted, read off a probe painted with it. */
function resolved(el: VariantTable, token: string): string {
  const probe = document.createElement("div");
  probe.style.background = `var(${token})`;
  el.parentElement!.appendChild(probe);
  const colour = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return colour;
}

it.each(["light", "dark"] as const)(
  "tints hovered and focused rows but leaves the drag gap clear (%s)",
  async (theme) => {
    const { el } = await mountWidget<VariantTable>(
      "dashboard-variant-table",
      { variants: threeVariants() },
      theme,
    );
    const tint = resolved(el, "--wt-color-bg");
    // In the app the table sits inside a dialog painted with the raised surface.
    expect(tint).not.toBe(resolved(el, "--wt-color-surface-raised"));
    const name = (index: number) => rows(el)[index]!.children[1]!;
    expect(getComputedStyle(name(0)).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    // Aimed at the name, which nothing but the row's button covers.
    const button = activator(el, 0)!.getBoundingClientRect();
    const onName = name(0).getBoundingClientRect();
    const y = onName.top + onName.height / 2;
    await userEvent.hover(activator(el, 0)!, {
      position: { x: onName.left + onName.width / 2 - button.left, y: y - button.top },
    });
    expect(getComputedStyle(name(0)).backgroundColor).toBe(tint);
    await focusByKeyboard(activator(el, 1)!);
    expect(getComputedStyle(name(1)).backgroundColor).toBe(tint);

    const row = rows(el)[0] as HTMLElement;
    handles(el)[0]!.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, clientY: y }),
    );
    try {
      expect(row.hasAttribute("data-dragging")).toBe(true);
      expect(row.matches(":hover")).toBe(true);
      expect(getComputedStyle(name(0)).backgroundColor).toBe("rgba(0, 0, 0, 0)");
      await focusByKeyboard(activator(el, 0)!);
      expect(getComputedStyle(name(0)).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    } finally {
      document.dispatchEvent(
        new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientY: y }),
      );
    }
  },
);

it.each([
  [1280, "light"],
  [1280, "dark"],
  [390, "light"],
  [390, "dark"],
] as const)(
  "puts a row's grip, price, Available switch and row menu on the first line of a wrapping name at %ipx (%s)",
  async (frame, theme) => {
    const width = window.innerWidth,
      height = window.innerHeight;
    await page.viewport(frame, 844);
    try {
      const [first, ...rest] = threeVariants();
      const { el } = await mountWidget<VariantTable>(
        "dashboard-variant-table",
        {
          variants: [
            {
              ...first!,
              name: "Half a portion for sharing between two at the bar, served on the small board with bread and a little olive oil from the village, cut thin at the counter while you wait and finished with salt flakes and a twist of black pepper",
            },
            ...rest,
          ],
        },
        theme,
      );
      expect(el.parentElement!.getAttribute("data-theme")).toBe(theme);
      const row = rows(el)[0]!;
      const name = row.children[1]!;
      const handle = handles(el)[0]!;

      expect(window.innerWidth).toBe(frame);
      expect(row.getBoundingClientRect().height).toBeGreaterThan(
        handle.getBoundingClientRect().height * 1.5,
      );
      expect(textLines(name).length, "the name wraps").toBeGreaterThan(1);
      const line = textLines(name)[0]!;
      const within = middleWithin(line);
      const icon = (handle.querySelector("wt-icon") ?? handle).getBoundingClientRect();
      const toggle = row
        .querySelector('[data-test="available-0"]')!
        .shadowRoot!.querySelector(".track")!
        .getBoundingClientRect();
      const menu = row.querySelector('[data-test="actions-0"]')!.getBoundingClientRect();
      // A narrow table moves the price under the name and hides its column.
      const price = textLines(row.children[2]!)[0];
      expect(
        {
          icon: within(icon),
          toggle: within(toggle),
          menu: within(menu),
          price: price ? within(price) : "hidden",
        },
        JSON.stringify({ line, icon, toggle, menu, price }),
      ).toEqual({
        icon: true,
        toggle: true,
        menu: true,
        price: frame === 1280 ? true : "hidden",
      });
    } finally {
      await page.viewport(width, height);
    }
  },
);
