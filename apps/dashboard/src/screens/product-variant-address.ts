import type { UrlStateController } from "@waitron/ui";
import { html, nothing } from "lit";
import "@waitron/ui/src/components/wt-notice.js";
import type { ProductEditorVariant } from "../api/client.js";
import { t } from "../i18n/t.js";
import { ChildEditorAddress, childNavigationScopes } from "./child-editor-address.js";

export const variantEditor = "edit-variant";

export class ProductVariantAddress extends ChildEditorAddress {
  constructor(url: UrlStateController, parentKey: string) {
    super(url, parentKey, variantEditor);
  }
}

export function variantNavigationScopes(
  destination: URL,
  root: ParentNode,
): readonly object[] | undefined {
  return childNavigationScopes(destination, variantEditor, () =>
    root
      .querySelector("dashboard-product-editor")
      ?.shadowRoot?.querySelector("dashboard-variant-form"),
  );
}

export class ProductVariantSelection {
  #missing = false;

  reset(): void {
    this.#missing = false;
  }

  resolve(
    id: string,
    saved: readonly ProductEditorVariant[],
    draft: readonly ProductEditorVariant[],
  ): number {
    this.#missing = !saved.some((variant) => variant.id === id && variant.active);
    return this.#missing ? -1 : draft.findIndex((variant) => variant.id === id && variant.active);
  }

  notice() {
    return this.#missing
      ? html`<wt-notice duration="0" data-test="variant-unavailable">
          ${t("editor.variant_unavailable")}
        </wt-notice>`
      : nothing;
  }
}
