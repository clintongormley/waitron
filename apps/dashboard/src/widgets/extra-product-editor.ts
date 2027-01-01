import type { ComboboxOption } from "@waitron/ui";
import type { ExtraListForm } from "./extra-list-form.js";
import { nothing } from "lit";
import { codeMessage, codeOf } from "../i18n/codes.js";
import {
  ProductEditorDialog,
  type ProductEditorChoices,
  readProductChoices,
} from "./product-editor-dialog.js";
import { t } from "../i18n/t.js";

export class ExtraProductEditor {
  readonly #editor: ProductEditorDialog;
  #lists: Omit<ProductEditorChoices, "products" | "contentLanguages"> = {
    units: [],
    courses: [],
    extraLists: [],
    optionLists: [],
    categories: [],
    menuSettings: null,
  };
  #pending: string | null = null;
  #name = "";
  #generation = 0;

  constructor(private readonly form: ExtraListForm) {
    this.#editor = new ProductEditorDialog(form, {
      api: () => form.api!,
      canReadCourses: () => form.canReadCourses,
      choices: () => this.#choices(),
      draftParent: () => form,
      clearError: () => {
        form.productPickerError = "";
      },
      readError: (error) => {
        form.productPickerError = codeMessage(codeOf(error));
      },
      changeChoices: (kind, current) => this.#editor.refreshChoice(kind, current, this.#lists),
      saved: async (product, created, current) => {
        if (!created || !current() || !form.open) return;
        this.#pending = product.id;
        form.creatingProduct = true;
        await this.retry();
      },
    });
  }

  #choices(): ProductEditorChoices {
    return { ...this.#lists, products: this.form.products, contentLanguages: this.form.languages };
  }

  reset() {
    this.#generation++;
    this.#editor.close();
    this.#pending = null;
    this.form.creatingProduct = false;
    this.picked();
  }

  picked() {
    if (!this.#pending) {
      this.form.productPickerError = "";
      this.form.productReadError = null;
    }
    this.form.productPickerHint = "";
  }

  action(): ComboboxOption {
    return {
      value: "new-product",
      label: t("extras.new_product"),
      actionLabelForSearch: (text) =>
        text
          ? t("extras.new_product_named").replace("{name}", () => text)
          : t("extras.new_product"),
      icon: "plus",
      action: true,
      primary: true,
      disabled: this.form.creatingProduct,
    };
  }

  open(name: string) {
    if (this.form.creatingProduct) return;
    this.#name = name;
    this.picked();
    return this.retry();
  }

  retry = async () => {
    const form = this.form;
    const generation = this.#generation;
    const current = () => form.isConnected && form.open && this.#generation === generation;
    form.creatingProduct = true;
    form.productReadError = null;
    try {
      if (!this.#pending) {
        const api = this.#editor.background;
        const [lists, categories, menuSettings] = await Promise.all([
          readProductChoices(api, form.canReadCourses),
          api.listCategories(),
          api.getMenuSettings(),
        ]);
        if (!current()) return;
        this.#lists = { ...lists, categories, menuSettings };
        this.#editor.openNew(null, this.#name);
        return;
      }
      await form.reloadProducts!();
      await form.updateComplete;
      if (current() && this.#pending) form.productReadError = { error: null };
    } catch (error) {
      if (current()) form.productReadError = { error };
    } finally {
      if (current()) form.creatingProduct = this.#pending !== null;
    }
  };

  productsChanged() {
    if (!this.#pending) return;
    const product = this.form.products.find(({ id }) => id === this.#pending);
    if (!product) return;
    this.#pending = null;
    this.form.creatingProduct = false;
    this.picked();
    if (product.variants.some((variant) => variant.active)) {
      this.form.productPickerHint = t("extras.new_product_variant");
      this.form.focusProductPicker();
    } else this.form.addProduct(product.id);
  }

  render() {
    return this.form.open && this.form.canCreateProduct
      ? this.#editor.render(this.#choices())
      : nothing;
  }
}
