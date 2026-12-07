import {
  DialogEntryHistory,
  encodePathSegment,
  navigationGuardFor,
  type UrlStateController,
} from "@waitron/ui";
import { html, nothing } from "lit";
import type { ProductEditorVariant } from "../api/client.js";
import { t } from "../i18n/t.js";

export const variantEditor = "edit-variant";

function currentAddress(): URL {
  return new URL(navigationGuardFor(window)?.href ?? location.href);
}

function withoutVariant(pathname: string): string {
  const parts = pathname.split("/");
  for (let index = parts.length - 2; index >= 2; index--) {
    if (index % 2 === 0 && parts[index] === variantEditor) parts.splice(index, 2);
  }
  return parts.join("/");
}

export class ProductVariantAddress {
  readonly #history: DialogEntryHistory;

  constructor(
    private readonly url: UrlStateController,
    private readonly parentKey: string,
  ) {
    this.#history = new DialogEntryHistory(url, variantEditor);
  }

  read(parent: string | null): string | null {
    return parent !== null && this.url.read(this.parentKey) === parent
      ? this.url.read(variantEditor)
      : null;
  }

  href(parent: string, id: string): string | null {
    if (this.url.read(this.parentKey) !== parent) return null;
    const url = currentAddress();
    url.pathname = `${withoutVariant(url.pathname)}/${variantEditor}/${encodePathSegment(id)}`;
    return `${url.pathname}${url.search}${url.hash}`;
  }

  open(id: string): void {
    void this.#history.push(id);
  }

  close(id: string): void {
    void this.#history.close(id);
  }

  reject(id: string): void {
    // Replacing an entry opened here would leave two identical product addresses in history.
    if (this.#history.owns(id)) this.close(id);
    else this.clear();
  }

  clear(): void {
    if (this.url.read(variantEditor) === null) return;
    const guard = navigationGuardFor(window);
    if (!guard) {
      void this.url.write({ [variantEditor]: null }, true);
      return;
    }
    const url = currentAddress();
    url.pathname = withoutVariant(url.pathname);
    guard.rewrite(url);
  }
}

export function variantNavigationScopes(
  destination: URL,
  root: ParentNode,
): readonly object[] | undefined {
  const current = currentAddress();
  if (
    destination.origin !== current.origin ||
    destination.search !== current.search ||
    destination.hash !== current.hash ||
    destination.pathname === current.pathname ||
    withoutVariant(destination.pathname) !== withoutVariant(current.pathname)
  )
    return undefined;
  const form = root
    .querySelector("dashboard-product-editor")
    ?.shadowRoot?.querySelector("dashboard-variant-form");
  return form?.open ? [form] : [];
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
      ? html`<p role="status" data-test="variant-unavailable">
          ${t("editor.variant_unavailable")}
        </p>`
      : nothing;
  }
}
