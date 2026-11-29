import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtButton, WtInput } from "@waitron/ui";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import type { TillProduct } from "../api/menu-api.js";
import type { ModifierConfirmDetail, TillModifierPicker } from "./modifier-picker.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  lineNoteBox,
  mountWidget,
} from "./test-helpers.js";
import "./modifier-picker.js";

const product: TillProduct = {
  id: "dish",
  name: "Staff soup",
  unitPrice: "5.00",
  pricingUnit: "each",
  category: null,
  allergens: null,
};
afterEach(cleanupWidgets);
const noteField = '[data-test="line-note"]';

it.each(["en-GB", "es-ES"])(
  "A738 an empty line note's field is shown at once without making Save dirty (%s)",
  async (locale) => {
    const prior = currentLocale();
    setLocale(locale);
    try {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        product,
        quantity: "2",
        initialSelections: {},
        lineDetails: true,
        withNote: true,
      });
      expect(el.shadowRoot!.querySelector(".add-note")).toBeNull();
      const field = el.shadowRoot!.querySelector<WtInput>(noteField)!;
      expect(field).not.toBeNull();
      await field.updateComplete;
      expect(field.label).toBe(t("line.note.kitchen"));
      expect(field.value).toBe("");
      expect(el.shadowRoot!.querySelector<WtButton>(".confirm")!.disabled).toBe(true);
      const sent: ModifierConfirmDetail[] = [];
      el.addEventListener("wt-modifier-confirm", (event) =>
        sent.push((event as CustomEvent<ModifierConfirmDetail>).detail),
      );
      el.shadowRoot!.querySelector<WtButton>(".confirm")!.click();
      expect(sent).toEqual([]);
      await userEvent.fill(lineNoteBox(el), " No salt ");
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector<WtButton>(".confirm")!.disabled).toBe(false);
      await userEvent.click(el.shadowRoot!.querySelector<WtButton>(".confirm")!);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ quantity: "2", note: "No salt" });
    } finally {
      setLocale(prior);
    }
  },
);

it("A738 a recorded note shows in its field and add-dish note entry stays available", async () => {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product,
    initialSelections: { note: "No salt" },
    lineDetails: true,
    withNote: true,
  });
  expect(el.shadowRoot!.querySelector<WtInput>(noteField)!.value).toBe("No salt");
  expect(el.shadowRoot!.querySelector(".add-note")).toBeNull();
  const note = el.shadowRoot!.querySelector<WtInput>(noteField)!;
  await userEvent.fill(lineNoteBox(el), "");
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(noteField)).toBe(note);
  expect(el.shadowRoot!.querySelector<WtButton>(".confirm")!.disabled).toBe(false);
  const { el: addDish } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product,
  });
  expect(addDish.shadowRoot!.querySelector('wt-input[data-test="line-note"]')).not.toBeNull();
});

it("A738 sent empty-note inspection offers neither Add a note nor an editor", async () => {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product,
    initialSelections: {},
    lineDetails: true,
    withNote: true,
    readOnly: true,
  });
  expect(el.shadowRoot!.querySelector(".add-note")).toBeNull();
  expect(el.shadowRoot!.querySelector(noteField)).toBeNull();
  expect(el.shadowRoot!.querySelector(".confirm")).toBeNull();
});

for (const theme of ["light", "dark"] as const)
  for (const locale of ["en-GB", "es-ES"])
    it.each([390, 1280])(`A738 an empty note's field fits ${theme} ${locale} %s`, async (width) => {
      const prior = currentLocale(),
        oldWidth = window.innerWidth,
        oldHeight = window.innerHeight;
      setLocale(locale);
      await page.viewport(width, 844);
      try {
        const { el, host } = await mountWidget<TillModifierPicker>(
          "till-modifier-picker",
          {
            product,
            initialSelections: {},
            lineDetails: true,
            withNote: true,
          },
          theme,
        );
        const modal = el.shadowRoot!.querySelector("wt-dialog")!;
        await modal.updateComplete;
        const dialog = modal.shadowRoot!.querySelector("dialog")!;
        await expectNoA11yViolations(host);
        expect(dialog.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
        expect(dialog.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
        const note = el.shadowRoot!.querySelector<WtInput>(noteField)!;
        await note.updateComplete;
        const box = lineNoteBox(el).getBoundingClientRect();
        const minimum = parseFloat(getComputedStyle(el).getPropertyValue("--wt-tap-min"));
        expect(box.height).toBeGreaterThanOrEqual(minimum);
        expect(box.right).toBeLessThanOrEqual(width);
        await page.screenshot({
          element: dialog,
          path: `__screenshots__/a738-note/${locale}-${theme}-${width}.png`,
        });
        await userEvent.keyboard("{Escape}");
        await expect.poll(() => dialog.open).toBe(false);
      } finally {
        cleanupWidgets();
        setLocale(prior);
        await page.viewport(oldWidth, oldHeight);
      }
    });

it.each([
  ["an empty note", {}],
  ["a recorded note", { note: "No salt" }],
])("focusNote opens with %s's field open and focused, leaving Save quiet", async (_, selection) => {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product,
    initialSelections: selection,
    lineDetails: true,
    withNote: true,
    focusNote: true,
  });
  await expect.poll(() => el.shadowRoot!.activeElement?.localName).toBe("wt-input");
  const field = el.shadowRoot!.querySelector<WtInput>(noteField)!;
  expect(el.shadowRoot!.activeElement).toBe(field);
  expect(field.shadowRoot!.activeElement).toBe(lineNoteBox(el));
  expect(el.shadowRoot!.querySelector(".add-note")).toBeNull();
  expect(el.shadowRoot!.querySelector<WtButton>(".confirm")!.disabled).toBe(true);
});

it("without focusNote the note is shown unfocused, and a read-only window has no note field", async () => {
  for (const over of [{}, { focusNote: true, readOnly: true }] as { readOnly?: boolean }[]) {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product,
      initialSelections: {},
      lineDetails: true,
      withNote: true,
      ...over,
    });
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(noteField) !== null).toBe(over.readOnly !== true);
    expect(el.shadowRoot!.activeElement?.matches(noteField) ?? false).toBe(false);
    expect(el.shadowRoot!.querySelector(".add-note")).toBeNull();
    cleanupWidgets();
  }
});
