import { afterEach, describe, expect, it, vi } from "vitest";
import { registerIcons, setHelpMode } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { DASHBOARD_ICONS } from "../icons.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { ProductEditor } from "./product-editor.js";
import type { ProductEditorDraft } from "./product-editor-model.js";

// Scan the editor with the icons the app actually registers. Unregistered, wt-icon draws nothing,
// and a scan of blank chrome is not a scan of what an operator sees.
registerIcons(DASHBOARD_ICONS);
afterEach(cleanupWidgets);

// A staff name and a customer name that differ, so a scan of the populated editor shows both fields
// carrying real text rather than one string standing in for two.
const coffee: ProductEditorDraft = {
  name: "Coffee",
  customerName: { en: "House coffee", es: "Café de la casa" },
  description: null,
  kitchenName: "BAR",
  image: null,
  unitId: "each",
  unitPrice: "3.00",
  takeawayVatRate: "10.00",
  active: true,
  available: true,
  ordering: "public",
  variants: [],
  allergens: { milk: {} },
  dietaryDeclarations: ["vegan"],
  primaryCategoryId: "drinks",
  color: null,
  modifiers: [],
  courseId: null,
};
// One list of each kind attached, so the scan covers the Extras and options group's rows.
const withModifiers: ProductEditorDraft = {
  ...coffee,
  modifiers: [
    { kind: "extras", id: "sauces" },
    { kind: "options", id: "cooked" },
  ],
};
const extraLists = [{ id: "sauces", name: "Sauces", items: [] }];
const optionLists = [{ id: "cooked", name: "Cooked" }];
const variants: ProductEditorDraft = {
  ...coffee,
  variants: [
    {
      id: "small",
      name: "Small",
      customerName: { en: "Small cup" },
      kitchenName: "SM",
      image: null,
      unitPrice: "2.00",
      available: true,
      active: true,
    },
    {
      name: "Large",
      customerName: { en: "Large cup" },
      kitchenName: "LG",
      image: null,
      unitPrice: "3.50",
      available: false,
      active: true,
    },
    {
      id: "medium",
      name: "Medium",
      customerName: { en: "Medium cup" },
      kitchenName: "MD",
      image: null,
      unitPrice: null,
      available: true,
      active: false,
    },
    {
      id: "inherited",
      name: "Inherited portion",
      customerName: { en: "Cup at the house price" },
      kitchenName: "INH",
      image: null,
      unitPrice: null,
      available: true,
      active: true,
    },
  ],
};
// A variant's own page with every inherited field left blank, so each one draws its hint.
const variantPage: ProductEditorDraft = {
  ...coffee,
  id: "glass",
  parentId: "coffee",
  inherited: {
    name: "Coffee",
    description: { en: "Roasted in house" },
    image: "coffee.png",
    unitPrice: "3.00",
    takeawayVatRate: "10.00",
    unitId: "each",
    primaryCategoryId: "drinks",
    courseId: "starters",
    allergens: { milk: {} },
    dietaryDeclarations: ["vegan"],
  },
  name: "Glass",
  customerName: { en: "A glass" },
  kitchenName: "GLS",
  unitId: null,
  unitPrice: null,
  takeawayVatRate: null,
  allergens: null,
  dietaryDeclarations: null,
  primaryCategoryId: null,
  courseId: null,
};

// axe does not score a placeholder's contrast, so a test of a hinted field measures its own ratio.
// The parser reads rgb()/rgba() only, which is why each colour is checked for that form first.
function contrastRatio(a: string, b: string): number {
  const luminance = (rgb: string) => {
    expect(rgb).toMatch(/^rgba?\(/);
    const [r, g, bl] = rgb
      .match(/\d+(\.\d+)?/g)!
      .slice(0, 3)
      .map((part) => Number(part) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

describe.each(["light", "dark"] as const)("product editor accessibility (%s)", (theme) => {
  it.each([
    "empty",
    "errors",
    "changed",
    "selected",
    "variants",
    "modifiers",
    "open-sections",
    "categories",
    "category-tree",
    "variant-window",
    "inactive",
    "variant-page",
    "ordering",
    "ordering-refused",
    "photo",
    "photo-none",
    "photo-inherited",
    "photo-refused",
    "color-category",
    "color-category-none",
    "color-own",
    "color-refused",
    "takeaway",
    "takeaway-refused",
    "takeaway-variant",
  ])("renders %s", async (state) => {
    const { el, host } = await mountWidget<ProductEditor>(
      "dashboard-product-editor",
      {
        open: true,
        locales: ["en", "es"],
        units: [
          {
            staffName: "Staff unit",
            staffAbbreviation: "su",
            id: "each",
            name: { en: "Each" },
            abbreviation: { en: "ea" },
          },
        ],
        value:
          state === "empty" || state === "errors"
            ? null
            : state === "variants"
              ? variants
              : state === "modifiers"
                ? withModifiers
                : state === "inactive"
                  ? { ...coffee, active: false, available: false }
                  : state === "variant-page" || state === "takeaway-variant"
                    ? variantPage
                    : state === "categories" || state === "category-tree"
                      ? { ...coffee, primaryCategoryId: "wine" }
                      : state === "ordering"
                        ? { ...coffee, ordering: "staff_only" }
                        : state === "photo"
                          ? { ...coffee, image: "coffee.png" }
                          : state === "photo-inherited"
                            ? variantPage
                            : state === "color-own"
                              ? { ...coffee, color: "red" }
                              : state === "color-category-none"
                                ? { ...coffee, primaryCategoryId: "food" }
                                : coffee,
        extraLists,
        optionLists,
        categories: [
          {
            id: "drinks",
            name: "Drinks",
            parentId: null,
            color: state.startsWith("color") ? "green" : null,
          },
          { id: "food", name: "Food", parentId: null, color: null },
          { id: "wine", name: "Wine", parentId: "drinks", color: null },
        ],
        courses: [{ id: "starters", name: "Starters" }],
        fieldErrors:
          state === "ordering-refused"
            ? { ordering: "The server rejected this value." }
            : state === "photo-refused"
              ? { image: "The photo is gone." }
              : state === "color-refused"
                ? { "product-color": "The server rejected this value." }
                : state === "takeaway-refused"
                  ? { "takeaway-tax": "The server rejected this value." }
                  : {},
        takeawayVat: state.startsWith("takeaway"),
        vatRates: ["0.00", "4.00", "10.00", "21.00"],
        ...(state.startsWith("photo")
          ? { api: { imageLibraryRequest: vi.fn().mockResolvedValue({}) } as never }
          : {}),
      },
      theme,
    );
    if (state === "ordering" || state === "ordering-refused") {
      // Without these the scan could pass on an editor that drew no choices, no help and no refusal.
      const field = el.shadowRoot!.querySelector<
        HTMLElement & { value: string; error: string; updateComplete: Promise<unknown> }
      >("wt-segmented-control[name=ordering]")!;
      expect(field.value).toBe(state === "ordering" ? "staff_only" : "public");
      if (state === "ordering-refused") expect(field.error).not.toBe("");
      await field.updateComplete;
      const details = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
        '[data-section="details"]',
      )!;
      details.open = true;
      await details.updateComplete;
      const choices = [...field.shadowRoot!.querySelectorAll<HTMLElement>('[role="radio"]')];
      expect(choices.map((choice) => choice.checkVisibility())).toEqual([true, true, true]);
      expect(field.shadowRoot!.querySelectorAll(".hint")).toHaveLength(1);
    }

    if (state.startsWith("photo")) {
      // Without these the scan could pass on an editor that drew no photo beside Name.
      const upload = el.shadowRoot!.querySelector("[data-section=name] dashboard-image-upload")!;
      await (upload as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
      expect(upload.shadowRoot!.querySelector("[data-test=choose-image]")).not.toBeNull();
      if (state === "photo-inherited")
        expect(
          el
            .shadowRoot!.querySelector("dashboard-product-appearance")!
            .shadowRoot!.querySelector("[data-test=inherited-caption]"),
        ).not.toBeNull();
      if (state === "photo-refused")
        expect(el.shadowRoot!.querySelector("[data-test=image-error]")).not.toBeNull();
    }
    if (state === "errors" || state === "changed") {
      // Save stays disabled on an untouched form, so one edit comes first.
      if (state === "errors")
        el.shadowRoot!.querySelector("wt-switch[name=available]")!.dispatchEvent(
          new CustomEvent("wt-change", {
            detail: { checked: false },
            bubbles: true,
            composed: true,
          }),
        );
      else
        el.shadowRoot!.querySelector("wt-input[name=name]")!.dispatchEvent(
          new CustomEvent("wt-change", { detail: { value: "Tea" }, bubbles: true, composed: true }),
        );
      await el.updateComplete;
      const save = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "wt-button[data-test=save]",
      )!;
      expect([save.variant, save.disabled]).toEqual(["primary", false]);
      if (state === "errors") {
        save.click();
        await el.updateComplete;
        // Without this the scan could pass on a form that never showed its errors.
        expect(
          el.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-input[name=name]")!
            .error,
        ).not.toBe("");
      }
    }
    if (state === "categories" || state === "category-tree") {
      // Without this the scan could pass on an editor that drew no chosen category.
      const field = el.shadowRoot!.querySelector<
        HTMLElement & { value: string; updateComplete: Promise<unknown> }
      >('wt-combobox[name="primary"]')!;
      expect(field.value).toBe("wine");
      await field.updateComplete;
      if (state === "category-tree") {
        // Open, so the scan reads the tree's rows, an indented one among them.
        field.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
        await field.updateComplete;
        const rows = [...field.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')];
        expect(rows.map((row) => row.checkVisibility())).toEqual([true, true, true, true, true]);
      }
    }
    if (state === "variant-page") {
      // Without these the scan could pass on a variant's page that drew no category path, or a
      // unit button where its product's unit is fixed text.
      expect(el.shadowRoot!.querySelector("[data-test=category-path]")!.textContent).toContain(
        "Drinks",
      );
      const price = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
        "wt-price-input[name=unit-price]",
      )!;
      await price.updateComplete;
      expect(price.shadowRoot!.querySelector("span.unit")).not.toBeNull();
    }
    if (state.startsWith("color")) {
      const chooser = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-colour-chooser"]>(
        "wt-colour-chooser[name=product-color]",
      )!;
      const inherit = chooser.shadowRoot!.querySelector('[data-value=""]')!;
      expect(
        inherit.querySelector(".swatch")!.getAttribute("style")?.includes("--wt-color-palette-") ??
          false,
      ).toBe(state !== "color-category-none");
      if (state === "color-own") expect(chooser.value).toBe("red");
      expect(chooser.error !== "").toBe(state === "color-refused");
    }
    if (state.startsWith("takeaway")) {
      // Without these the scan could pass on an editor that drew no takeaway field or no refusal.
      const field = el.shadowRoot!.querySelector<
        HTMLElement & { error: string; updateComplete: Promise<unknown> }
      >("wt-combobox[name=takeaway-tax]")!;
      await field.updateComplete;
      const details = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
        '[data-section="details"]',
      )!;
      details.open = true;
      await details.updateComplete;
      expect(field.checkVisibility()).toBe(true);
      expect(field.error !== "").toBe(state === "takeaway-refused");
      expect((field as unknown as { value: string }).value).toBe(
        state === "takeaway-variant" ? "" : "10.00",
      );
    }
    if (state === "inactive") {
      // The retired controls must stay absent in this state.
      expect(el.shadowRoot!.querySelector("[data-test=restore]")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-test=inactive-notice]")).toBeNull();
    }
    if (state === "modifiers") {
      // Without this the scan could pass on an editor that never rendered an attached list.
      expect(el.shadowRoot!.querySelectorAll("[data-test=attached-modifier]")).toHaveLength(2);
    }
    if (state === "variant-window") {
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=add-variant]")!.click();
      await el.updateComplete;
      const form = el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>(
        "dashboard-variant-form",
      )!;
      expect(form.open).toBe(true);
    }
    if (state === "variants") {
      // Stage an archive so the scan includes Keep and an inherited price.
      const table = el.shadowRoot!.querySelector("dashboard-variant-table")!;
      await table.updateComplete;
      table.dispatchEvent(
        new CustomEvent("wt-remove", { detail: { index: 0 }, bubbles: true, composed: true }),
      );
      await el.updateComplete;
      await table.updateComplete;
      expect(table.shadowRoot!.querySelectorAll("tbody tr")).toHaveLength(3);
      expect(table.shadowRoot!.querySelector("[data-test=restore-0]")).not.toBeNull();
      expect(table.shadowRoot!.querySelector("[data-test=row-2]")).toBeNull();
      expect(table.shadowRoot!.querySelector("[data-test=row-3] .inherited")).not.toBeNull();
    }
    if (state === "open-sections" || state === "variant-page") {
      for (const name of ["details"]) {
        const disclosure = el.shadowRoot!.querySelector<
          HTMLElement & { open: boolean; updateComplete: Promise<unknown> }
        >(`[data-section="${name}"]`)!;
        await disclosure.updateComplete;
        if (!disclosure.open)
          disclosure.shadowRoot!.querySelector<HTMLElement>("button.header")!.click();
        await disclosure.updateComplete;
        expect(disclosure.open, name).toBe(true);
      }
    }
    await el.updateComplete;
    if (state === "variant-page") {
      const picker = el.shadowRoot!.querySelector("dashboard-product-nutrition-picker")!;
      await picker.updateComplete;
      expect(
        picker.shadowRoot!.querySelector('[data-choice="inherit"]')!.getAttribute("aria-pressed"),
      ).toBe("true");
      expect(
        picker.shadowRoot!.querySelectorAll('.derived[aria-pressed="true"]').length,
      ).toBeGreaterThan(0);
      const area = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-textarea"]>(
        "wt-textarea[name=description-en]",
      )!;
      expect(area.inherited?.value).toBe("Roasted in house");
      // The text box itself is see-through; the filled field box behind it is what it is read on.
      expect(
        contrastRatio(
          getComputedStyle(area.shadowRoot!.querySelector("textarea")!, "::placeholder").color,
          getComputedStyle(area.shadowRoot!.querySelector(".field")!).backgroundColor,
        ),
      ).toBeGreaterThanOrEqual(4.5);
    }
    await expectNoA11yViolations(host);
  });
});

describe.each(["light", "dark"] as const)(
  "product editor's unit chooser accessibility (%s)",
  (theme) => {
    it.each(["open", "refused"])("renders the chooser %s", async (state) => {
      const { el, host } = await mountWidget<ProductEditor>(
        "dashboard-product-editor",
        {
          open: true,
          locales: ["en", "es"],
          units: [
            {
              staffName: "Staff unit",
              staffAbbreviation: "su",
              id: "each",
              name: { en: "Each" },
              abbreviation: { en: "ea" },
            },
          ],
          value: coffee,
          fieldErrors: state === "refused" ? { unit: "The server rejected this value." } : {},
        },
        theme,
      );
      if (state === "open")
        el.shadowRoot!.querySelector("[name=unit-price]")!.dispatchEvent(
          new CustomEvent("wt-unit-click", { detail: {}, bubbles: true, composed: true }),
        );
      await el.updateComplete;
      // Without these the scan could pass on an editor that never opened the chooser or drew its error.
      const dialog = el.shadowRoot!.querySelector<
        HTMLElement & { open: boolean; updateComplete: Promise<unknown> }
      >("wt-dialog[data-test=unit-chooser]")!;
      await dialog.updateComplete;
      expect(dialog.shadowRoot!.querySelector("dialog")!.open).toBe(true);
      const field = el.shadowRoot!.querySelector<HTMLElement & { error: string }>(
        "wt-combobox[name=unit]",
      )!;
      expect(field.error).toBe(state === "refused" ? "The server rejected this value." : "");
      await expectNoA11yViolations(host);
    });
  },
);

describe.each(["light", "dark"] as const)("product editor with help on (%s)", (theme) => {
  afterEach(() => setHelpMode(false));

  it("renders its help badges accessibly", async () => {
    setHelpMode(true);
    const { el, host } = await mountWidget<ProductEditor>(
      "dashboard-product-editor",
      {
        open: true,
        locales: ["en", "es"],
        units: [
          {
            id: "each",
            staffName: "Staff unit",
            staffAbbreviation: "su",
            name: { en: "Each" },
            abbreviation: { en: "ea" },
          },
        ],
        courses: [{ id: "starters", name: "Starters" }],
        value: variants,
        dineInVatRate: "10.00",
      },
      theme,
    );
    for (const section of ["details"]) {
      const fold = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
        `wt-disclosure[data-section="${section}"]`,
      )!;
      await fold.updateComplete;
      if (!fold.open) fold.shadowRoot!.querySelector<HTMLElement>("button.header")!.click();
      await fold.updateComplete;
    }
    await el.updateComplete;
    const badges = [
      ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-help-tooltip"]>(
        "wt-help-tooltip",
      ),
    ];
    await Promise.all(badges.map((badge) => badge.updateComplete));
    expect(badges.filter((badge) => badge.checkVisibility())).toHaveLength(4);
    await expectNoA11yViolations(host, { enable: ["target-size"] });
  });
});

describe.each(["light", "dark"] as const)(
  "product editor with a scheduled takeaway VAT change (%s)",
  (theme) => {
    it("renders the listed change and a refusal under it accessibly", async () => {
      const { el, host } = await mountWidget<ProductEditor>(
        "dashboard-product-editor",
        {
          open: true,
          locales: ["en"],
          takeawayVat: true,
          vatRates: ["4.00", "10.00", "21.00"],
          takeawayVatToday: "2026-12-31",
          value: {
            ...coffee,
            id: "coffee",
            takeawayVatRateWas: "10.00",
            takeawayVatChanges: [{ from: "2999-01-01", rate: "21.00" }],
          },
          api: {
            imageLibraryRequest: vi.fn().mockResolvedValue({}),
            removeTakeawayVatChange: vi
              .fn()
              .mockRejectedValue({ code: "clock.unconfirmed", params: {} }),
          } as never,
        },
        theme,
      );
      const fold = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
        'wt-disclosure[data-section="details"]',
      )!;
      await fold.updateComplete;
      if (!fold.open) fold.shadowRoot!.querySelector<HTMLElement>("button.header")!.click();
      await fold.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=takeaway-vat-remove]")!.click();
      await expect
        .poll(() =>
          el.shadowRoot!.querySelector(
            ".takeaway-vat-changes > .form-message:has(+ [data-test=takeaway-vat-change-from])",
          ),
        )
        .not.toBeNull();
      expect(el.shadowRoot!.querySelectorAll("[data-test=takeaway-vat-change]")).toHaveLength(1);
      await expectNoA11yViolations(host, { enable: ["target-size"] });
    });
  },
);

describe.each(["light", "dark"] as const)(
  "product editor with a recorded takeaway VAT correction (%s)",
  (theme) => {
    it.each(["recorded", "refused download"] as const)(
      "renders the %s line accessibly",
      async (state) => {
        const { el, host } = await mountWidget<ProductEditor>(
          "dashboard-product-editor",
          {
            open: true,
            locales: ["en"],
            takeawayVat: true,
            vatRates: ["4.00", "10.00", "21.00"],
            takeawayVatToday: "2026-11-29",
            canExport: true,
            value: { ...coffee, id: "coffee", takeawayVatRateWas: "10.00", takeawayVatChanges: [] },
            api: {
              imageLibraryRequest: vi.fn().mockResolvedValue({}),
              correctTakeawayVatRate: vi.fn().mockResolvedValue({
                takeawayVatRate: "21.00",
                takeawayVatRateWas: "21.00",
                takeawayVatChanges: [],
                recordingId: "rec-1",
              }),
              downloadWrongVatRates: vi
                .fn()
                .mockRejectedValue({ code: "authorization.not_permitted" }),
            } as never,
          },
          theme,
        );
        const fold = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
          'wt-disclosure[data-section="details"]',
        )!;
        await fold.updateComplete;
        if (!fold.open) fold.shadowRoot!.querySelector<HTMLElement>("button.header")!.click();
        await fold.updateComplete;
        el.shadowRoot!.querySelector<HTMLElement>("[data-test=takeaway-vat-change-from]")!.click();
        await el.updateComplete;
        const dialog = el.shadowRoot!.querySelector("dashboard-takeaway-vat-change-dialog")!;
        await dialog.updateComplete;
        await chooseOption(
          dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox")!,
          "21.00",
        );
        dialog.shadowRoot!.querySelector("wt-input[name=takeawayVatFrom]")!.dispatchEvent(
          new CustomEvent("wt-change", {
            detail: { value: "2026-09-15" },
            bubbles: true,
            composed: true,
          }),
        );
        await dialog.updateComplete;
        dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=takeaway-vat-save]")!.click();
        await expect
          .poll(() => el.shadowRoot!.querySelector("[data-test=takeaway-vat-recorded]"))
          .not.toBeNull();
        await vi.waitFor(() => expect(dialog.open).toBe(false));
        await dialog.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
        expect(
          el.shadowRoot!.querySelector("[data-test=takeaway-vat-download-report]"),
        ).not.toBeNull();
        if (state === "refused download") {
          el.shadowRoot!.querySelector<HTMLElement>(
            "[data-test=takeaway-vat-download-report]",
          )!.click();
          await expect
            .poll(() =>
              el.shadowRoot!.querySelector(
                ".takeaway-vat-recorded > .form-message:has(+ [data-test=takeaway-vat-download-report])",
              ),
            )
            .not.toBeNull();
        }
        await expectNoA11yViolations(host, { enable: ["target-size"] });
      },
    );
  },
);
