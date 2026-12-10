import { css, type LitElement } from "lit";
import { ListRefusalActions, type UrlStateController } from "@waitron/ui";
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
  static readonly styles = [
    ListRefusalActions.styles,
    css`
      .list-refusal {
        --wt-floating-refusal-position: relative;
      }
    `,
  ];

  #missing = false;
  readonly #refusals: ListRefusalActions;

  constructor(host: LitElement) {
    this.#refusals = new ListRefusalActions(host, '[data-group="variants"]', () => {
      if (!this.#missing) return;
      this.reset();
      host.requestUpdate();
    });
  }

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
    return this.#refusals.render(
      this.#missing ? t("editor.variant_unavailable") : null,
      t("action.close"),
    );
  }
}
