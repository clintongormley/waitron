import { LitElement } from "lit";
import { page } from "vitest/browser";
import { onTestFinished, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chooseOption, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { DashboardApi, ProductEditorValue } from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { ProductEditorDialog, type ProductEditorChoices } from "./product-editor-dialog.js";
import type { ProductEditor } from "./product-editor.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

class DialogHost extends LitElement {
  api!: DashboardApi;
  choices!: ProductEditorChoices;
  canExport = false;
  readonly dialog = new ProductEditorDialog(this, {
    api: () => this.api,
    canExport: () => this.canExport,
    choices: () => this.choices,
    clearError() {},
    readError() {},
    saved: async () => {},
    changeChoices: async () => {},
  });
  override render() {
    return this.dialog.render(this.choices);
  }
}
customElements.define("product-editor-dialog-test-host", DialogHost);

const product: ProductEditorValue = {
  id: "p1",
  parentId: null,
  inherited: null,
  name: "Croquettes",
  customerName: null,
  description: null,
  kitchenName: null,
  image: null,
  unitId: null,
  unitPrice: "8.50",
  active: true,
  available: true,
  ordering: "public",
  takeawayVatRate: "10.00",
  takeawayVatRateWas: "10.00",
  takeawayVatChanges: [],
  variants: [],
  categoryId: null,
  color: null,
  modifiers: [],
  allergens: {},
  dietaryDeclarations: [],
  courseId: null,
};
const variant: ProductEditorValue = {
  ...product,
  id: "v1",
  parentId: "p1",
  name: "Large",
  unitPrice: null,
  takeawayVatRate: "21.00",
  takeawayVatRateWas: "21.00",
  inherited: {
    name: "Croquettes",
    description: null,
    image: null,
    unitPrice: "8.50",
    takeawayVatRate: "10.00",
    unitId: null,
    categoryId: null,
    courseId: null,
    allergens: {},
    dietaryDeclarations: [],
  },
};

async function mountDialog(value: ProductEditorValue, refusal: unknown) {
  const updateProductEditor = vi
    .fn()
    .mockRejectedValueOnce(refusal)
    .mockResolvedValue({ ...value, declarationMenus: [] });
  const api = {
    getProductEditor: vi.fn().mockResolvedValue(value),
    updateProductEditor,
    imageLibraryRequest: vi.fn().mockResolvedValue({}),
  } as unknown as DashboardApi;
  const { el } = await mountWidget<DialogHost>("product-editor-dialog-test-host", {
    api,
    choices: {
      contentLanguages: { defaultLanguage: "en", languages: ["en"] } as never,
      menuSettings: {
        takeawayVat: true,
        vatRates: ["4.00", "10.00", "21.00"],
        defaultTakeawayVatRate: "10.00",
        dineInVatRate: "10.00",
        defaultColor: null,
      } as never,
      products: [
        {
          id: "p1",
          name: "Croquettes",
          unit: null,
          unitPrice: "8.50",
          active: true,
          variants: [{ id: "v1", name: "Large", active: true, effective: { unitPrice: "8.50" } }],
        },
      ] as never,
      categories: [],
      units: [],
      courses: [],
      extraLists: [],
      optionLists: [],
    },
  });
  await el.dialog.openExisting(value.id);
  await el.updateComplete;
  const editor = el.shadowRoot!.querySelector<ProductEditor>("dashboard-product-editor")!;
  await editor.updateComplete;
  return { el, editor, updateProductEditor };
}

function takeaway(editor: ProductEditor) {
  return editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    "[name=takeaway-tax]",
  )!;
}

async function save(el: DialogHost, editor: ProductEditor) {
  editor.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  await vi.waitFor(() => expect(el.dialog.busy).toBe(false));
  await el.updateComplete;
  await editor.updateComplete;
}

async function bottomOf(editor: ProductEditor): Promise<string> {
  const actions = editor.shadowRoot!.querySelector("wt-form-actions")!;
  return (await formMessageOf(actions))?.textContent?.trim() ?? "";
}

let locale: string;
beforeEach(() => {
  locale = currentLocale();
  setLocale("en-GB");
});
afterEach(() => {
  setLocale(locale);
  cleanupWidgets();
});

describe("a deletion while editing a product", () => {
  async function refused(value: ProductEditorValue, field: string, reason?: string) {
    const dialog = await mountDialog(value, {
      code: reason ? "product.invalid" : "product.deleted",
      params: { field, reason },
      status: reason ? 400 : 409,
    });
    const { el, editor } = dialog;
    await chooseOption(takeaway(editor), "4.00");
    await editor.updateComplete;
    await save(el, editor);
    return dialog;
  }

  it("explains the missing photo at the photo picker", async () => {
    const { editor } = await refused(
      { ...product, image: "gone.webp" },
      "image",
      "image.not_found",
    );
    expect(editor.shadowRoot!.querySelector("[data-test=image-error]")?.textContent).toContain(
      "This image was deleted.",
    );
  });

  it.each([
    ["active", undefined, "This variant was deleted."],
    ["image", "image.not_found", "This image was deleted."],
  ] as const)("names the deletion on the variant row for %s", async (field, reason, message) => {
    const before = [innerWidth, innerHeight] as const;
    onTestFinished(() => page.viewport(...before));
    await page.viewport(1280, 844);
    const { editor, el, updateProductEditor } = await refused(
      {
        ...product,
        variants: [
          {
            id: "v1",
            name: "Large",
            active: true,
            available: true,
            unitPrice: null,
            customerName: null,
            kitchenName: null,
            image: field === "image" ? "gone.webp" : null,
          },
        ],
      },
      `variants.0.${field}`,
      reason,
    );
    const table = editor.shadowRoot!.querySelector("dashboard-variant-table")!;
    await table.updateComplete;
    const problem = table.shadowRoot!.querySelector<HTMLElement>("[data-test=error-0]")!;
    expect(problem.textContent).toContain(message);
    if (field === "active") {
      const text = document.createRange();
      text.selectNodeContents(problem);
      expect(table.clientWidth).toBeGreaterThan(480);
      expect(text.getClientRects().length).toBeLessThanOrEqual(2);
      table.shadowRoot!.querySelector<HTMLElement>("[data-test=remove-0]")!.click();
      await editor.updateComplete;
      await save(el, editor);
      expect(updateProductEditor.mock.calls[1]![1]).toMatchObject({
        takeawayVatRate: "4.00",
        variants: [{ id: "v1", active: false }],
      });
    }
  });

  it("keeps the message on the missing list until that row is removed", async () => {
    const { editor } = await refused(
      {
        ...product,
        modifiers: [
          { kind: "extras", id: "one" },
          { kind: "options", id: "two" },
        ],
      },
      "modifiers.1.id",
      "list.not_found",
    );
    const root = editor.shadowRoot!;
    const row = () => root.querySelector('[data-modifier="options:two"]')!;
    expect(root.activeElement).toBe(row().querySelector("wt-row-actions"));
    expect(getComputedStyle(row().firstElementChild!).borderInlineStartWidth).toBe("2px");
    expect(await bottomOf(editor)).toBe("");
    expect(root.querySelector('[data-modifier="extras:one"]')!.textContent).not.toContain(
      "deleted",
    );
    for (const key of ["extras:one", "options:two"]) {
      expect(row().textContent).toContain("This list was deleted.");
      root.querySelector<HTMLElement>(`[data-test="remove-modifier-${key}"]`)!.click();
      await editor.updateComplete;
    }
    expect(row()).toBeNull();
    expect(await bottomOf(editor)).not.toContain("deleted");
  });
});

describe("a takeaway rate that changed while the editor was open", () => {
  const refusal = {
    code: "product.takeaway_vat_changed",
    params: { productId: "p1", field: "takeawayVatRate", rate: "21.00" },
    status: 409,
  };

  it("says so under VAT when taken away, keeps 4%, and the next Save sends the new rate", async () => {
    const { el, editor, updateProductEditor } = await mountDialog(product, refusal);
    await chooseOption(takeaway(editor), "4.00");
    await editor.updateComplete;
    await save(el, editor);
    expect(updateProductEditor.mock.calls[0]![1]).toMatchObject({
      takeawayVatRate: "4.00",
      takeawayVatRateWas: "10.00",
    });
    expect(editor.open).toBe(true);
    expect(takeaway(editor).error).toBe("Its takeaway VAT changed to 21% while you were editing.");
    expect(takeaway(editor).error).not.toBe(t("editor.field_rejected"));
    expect(takeaway(editor).value).toBe("4.00");
    editor.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    await vi.waitFor(() => expect(updateProductEditor).toHaveBeenCalledTimes(2));
    expect(updateProductEditor.mock.calls[1]![1]).toMatchObject({
      takeawayVatRate: "4.00",
      takeawayVatRateWas: "21.00",
    });
  });

  it("says it in Spanish", async () => {
    setLocale("es-ES");
    const { el, editor } = await mountDialog(product, refusal);
    await chooseOption(takeaway(editor), "4.00");
    await editor.updateComplete;
    await save(el, editor);
    expect(takeaway(editor).error).toBe(
      codeMessage("product.takeaway_vat_changed", "es-ES", refusal.params),
    );
    expect(takeaway(editor).error).not.toBe(
      codeMessage("product.takeaway_vat_changed", "en-GB", refusal.params),
    );
  });

  it("names the product's rate when the variant now follows it", async () => {
    const { el, editor, updateProductEditor } = await mountDialog(variant, {
      ...refusal,
      params: { productId: "v1", field: "takeawayVatRate", rate: null },
    });
    await chooseOption(takeaway(editor), "4.00");
    await editor.updateComplete;
    await save(el, editor);
    expect(takeaway(editor).error).toBe(
      "Its takeaway VAT changed to its product's rate while you were editing.",
    );
    editor.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
    await vi.waitFor(() => expect(updateProductEditor).toHaveBeenCalledTimes(2));
    expect(updateProductEditor.mock.calls[1]![1]).toMatchObject({
      takeawayVatRate: "4.00",
      takeawayVatRateWas: null,
    });
  });
});

describe("a variant that cannot go back to its product's rate", () => {
  const history = (reason: string) => ({
    code: "product.takeaway_vat_history",
    params: { productId: "v1", field: "takeawayVatRate", reason, productRate: "10.00" },
    status: 409,
  });

  it.each([
    [
      "en-GB",
      "own_rate_before_today",
      "This variant had a takeaway VAT rate of its own before today, so it keeps one. Its product's current rate is 10%.",
    ],
    [
      "en-GB",
      "scheduled_changes",
      "This variant has takeaway VAT changes scheduled, so it keeps a rate of its own.",
    ],
    [
      "es-ES",
      "own_rate_before_today",
      codeMessage("product.takeaway_vat_history", "es-ES", history("own_rate_before_today").params),
    ],
    [
      "es-ES",
      "scheduled_changes",
      codeMessage("product.takeaway_vat_history", "es-ES", history("scheduled_changes").params),
    ],
  ])("in %s, words %s under VAT when taken away", async (language, reason, words) => {
    setLocale(language);
    const { el, editor } = await mountDialog(variant, history(reason));
    await chooseOption(takeaway(editor), "");
    await editor.updateComplete;
    await save(el, editor);
    expect(takeaway(editor).error).toBe(words);
    expect(takeaway(editor).value).toBe("");
  });

  it("keeps the variant's scheduled changes listed with Remove while its product's rate is chosen", async () => {
    setLocale("en-GB");
    const scheduled = { ...variant, takeawayVatChanges: [{ from: "2999-01-01", rate: "4.00" }] };
    const { el, editor } = await mountDialog(scheduled, history("scheduled_changes"));
    await chooseOption(takeaway(editor), "");
    await editor.updateComplete;
    await save(el, editor);
    expect(takeaway(editor).value).toBe("");
    expect(takeaway(editor).error).not.toBe("");
    const rows = [...editor.shadowRoot!.querySelectorAll("[data-test=takeaway-vat-change]")];
    expect(rows.map((row) => row.textContent!.replace(/\s+/g, " ").trim())).toEqual([
      "4% from 1 Jan 2999 Remove",
    ]);
    const remove = rows[0]!.querySelector<HTMLElement>("[data-test=takeaway-vat-remove]")!;
    expect(remove.hasAttribute("disabled")).toBe(false);
    expect(remove.checkVisibility()).toBe(true);
  });
});

it("shows a wait for the box's time as the message above Save, under no field", async () => {
  const { el, editor } = await mountDialog(product, {
    code: "clock.unconfirmed",
    params: {},
    status: 409,
  });
  await chooseOption(takeaway(editor), "4.00");
  await editor.updateComplete;
  await save(el, editor);
  expect(takeaway(editor).error).toBe("");
  expect(await bottomOf(editor)).toBe(
    "Not saved: the box is waiting for its time to be confirmed.",
  );
});

it("closes after a saved rate and, reopened, sends the rate it reads again", async () => {
  const { el, editor, updateProductEditor } = await mountDialog(product, null);
  updateProductEditor.mockReset().mockResolvedValue({ ...product, declarationMenus: [] });
  const getProductEditor = vi.mocked(el.api.getProductEditor);
  getProductEditor.mockResolvedValue({
    declarationMenus: [],
    ...product,
    takeawayVatRate: "4.00",
    takeawayVatRateWas: "4.00",
  });
  await chooseOption(takeaway(editor), "4.00");
  await editor.updateComplete;
  await save(el, editor);
  expect(editor.open).toBe(false);
  await el.dialog.openExisting("p1");
  await el.updateComplete;
  await editor.updateComplete;
  expect(getProductEditor).toHaveBeenCalledTimes(2);
  await chooseOption(takeaway(editor), "21.00");
  await editor.updateComplete;
  editor.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  await vi.waitFor(() => expect(updateProductEditor).toHaveBeenCalledTimes(2));
  expect(updateProductEditor.mock.calls[1]![1]).not.toHaveProperty("declarationMenus");
  expect(updateProductEditor.mock.calls[1]![1]).toMatchObject({
    takeawayVatRate: "21.00",
    takeawayVatRateWas: "4.00",
  });
});

it.each([false, true])(
  "hands the editor whether the person may download reports (%s)",
  async (canExport) => {
    const { el, editor } = await mountDialog(product, null);
    el.canExport = canExport;
    el.requestUpdate();
    await el.updateComplete;
    expect(editor.canExport).toBe(canExport);
  },
);
