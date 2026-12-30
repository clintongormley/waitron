import type { ComboboxOption } from "@waitron/ui";
import type { ExtraListForm } from "./extra-list-form.js";
import { MenuStructureProductEditor } from "./menu-structure-product-editor.js";
import { t } from "../i18n/t.js";

export class ExtraProductEditor {
  readonly #editor: MenuStructureProductEditor;
  #pending: string | null = null;
  #name = "";
  #generation = 0;

  constructor(private readonly form: ExtraListForm) {
    this.#editor = new MenuStructureProductEditor(form, {
      api: () => form.api!,
      canReadCourses: () => form.canReadCourses,
      products: () => form.products,
      languages: () => form.languages,
      draftParent: () => form,
      showError: (message) => {
        form.productPickerError = message ?? "";
      },
      refreshProducts: async (product, created, current) => {
        if (!created || !current() || !form.open) return;
        this.#pending = product.id;
        form.creatingProduct = true;
        await this.retry();
      },
    });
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
        await this.#editor.openNew(current, this.#name);
        return;
      }
      if (form.reloadProducts) await form.reloadProducts();
      else {
        const products = await (form.api!.background ?? form.api!).listProducts();
        if (current()) form.products = products;
      }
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
    return this.#editor.render(this.form.open && this.form.canCreateProduct);
  }
}
