import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  saveActionState,
  tickList,
  tickListStyles,
  type DraftScope,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { byLabel, categoryPath, categoryWithDescendants } from "./category-form.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import type { CategorySummary } from "../api/catalog-api.js";
import { currentLocale, t } from "../i18n/t.js";

export interface AddableProduct {
  id: string;
  /** The staff name. */
  name: string;
  /** The main reporting category, or null when it has none. */
  categoryId: string | null;
}

/**
 * Picks several products to add to one section. A product the section already holds is not
 * offered; one elsewhere on the menu around it is only marked, since a product may sit in several
 * sections. A host may put its own Cancel in the `cancel` slot, which lands beside the confirm
 * action. A refused request is given through `requestError` to the bottom action row.
 */
@customElement("dashboard-section-add-products")
export class SectionAddProducts extends LitElement {
  static override styles = [
    baseStyles,
    tickListStyles,
    css`
      :host {
        display: block;
      }
      /* A fixed basis, so choosing a category does not move the search field beside it. */
      .category {
        flex: 0 1 calc(var(--wt-space-6) * 6);
        min-width: 0;
      }
      .error {
        margin: 0;
        color: var(--wt-color-danger);
        font-size: var(--wt-font-size-sm);
      }
      /* Inside a scrolling window body this stays at the body's visible bottom. Sticky stops at the
         body's padding, so the negative inset and margin, with matching padding, carry the block
         over the body's bottom padding, where list rows would otherwise show below the buttons. */
      .bottom {
        position: sticky;
        bottom: calc(-1 * var(--wt-space-5));
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        margin: var(--wt-space-2) 0 calc(-1 * var(--wt-space-5));
        padding: var(--wt-space-3) 0 var(--wt-space-5);
        border-top: 1px solid var(--wt-color-border);
        background: var(--wt-color-surface-raised);
        --wt-form-actions-surface: var(--wt-color-surface-raised);
      }
      .bottom .tick-list-count {
        margin: 0;
      }
    `,
  ];

  @property({ attribute: false }) products: AddableProduct[] = [];
  /** The reporting-category tree, each category naming its one parent. */
  @property({ attribute: false }) categories: CategorySummary[] = [];
  @property({ attribute: false }) inSection: string[] = [];
  /** Null outside a menu, where there is no menu to mark. */
  @property({ attribute: false }) onMenu: string[] | null = null;
  @property({ type: Boolean }) busy = false;
  @property() requestError = "";
  @property() confirmLabel = "";
  @state() private categoryId = "";
  @state() private search = "";
  @state() private selected: ReadonlySet<string> = new Set();
  @state() private error = false;
  /** Every product the section does not already hold, by name. */
  #offered: AddableProduct[] = [];
  #offeredLocale = "";

  constructor() {
    super();
    new LocaleChangeController(this);
  }
  #options: { id: string; path: string }[] = [];
  /** Null when no category is chosen. */
  #within: ReadonlySet<string> | null = null;
  #scope?: DraftScope<string[]>;
  #baseline?: string[];

  #bottomHeight = 0;

  readonly #bottomSize = new ResizeObserver(() => this.#fitBottom());

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
    if (this.hasUpdated) this.#observeBottom();
  }

  override disconnectedCallback(): void {
    this.#bottomSize.disconnect();
    this.#bottomHeight = 0;
    this.#scope?.dispose();
    this.#scope = undefined;
    super.disconnectedCallback();
  }

  override firstUpdated(): void {
    this.#observeBottom();
  }

  #observeBottom(): void {
    this.#bottomSize.observe(this.renderRoot.querySelector(".bottom")!);
  }

  #fitBottom(): void {
    const bottom = this.renderRoot.querySelector(".bottom")!.getBoundingClientRect();
    const growth = bottom.height - this.#bottomHeight;
    const measured = this.#bottomHeight > 0;
    this.#bottomHeight = bottom.height;
    this.style.setProperty("--tick-list-footer-height", `${bottom.height}px`);
    const last = this.renderRoot.querySelector<HTMLElement>("li:last-child");
    if (measured && growth > 0 && last) {
      const edge = last.getBoundingClientRect().bottom;
      // Follow only a last row that the growing footer has just covered.
      if (edge > bottom.top && edge <= bottom.top + growth)
        last.scrollIntoView({ block: "nearest" });
    }
  }

  commitSaved(productIds: readonly string[]): void {
    this.#baseline = [...productIds].sort();
    this.#scope?.commit(this.#baseline);
  }

  override willUpdate(changed: PropertyValues): void {
    if (this.isConnected && !this.#scope) {
      this.#scope = draftScopeFor<string[]>(this, {
        id: this,
        current: () => [...this.selected].sort(),
        snapshot: (value) => [...value],
        equal: (a, b) => a.length === b.length && a.every((id, index) => id === b[index]),
        restore: (value) => {
          this.selected = new Set(value);
        },
      }).scope;
      this.#baseline ??= [...this.selected].sort();
      this.#scope.commit(this.#baseline);
    }
    if (
      changed.has("products") ||
      changed.has("inSection") ||
      this.#offeredLocale !== currentLocale()
    ) {
      this.#offeredLocale = currentLocale();
      const held = new Set(this.inSection);
      this.#offered = this.products
        .filter((product) => !held.has(product.id))
        .sort((a, b) => byLabel(a.name, b.name));
    }
    // A category deleted under the filter would otherwise hide every product behind a dropdown
    // that has fallen back to "All categories".
    if (
      changed.has("categories") &&
      !this.categories.some((category) => category.id === this.categoryId)
    )
      this.categoryId = "";
    if (changed.has("categories")) {
      this.#options = this.categories.map((category) => ({
        id: category.id,
        path: categoryPath(category, this.categories),
      }));
    }
    if (changed.has("categories") || changed.has("categoryId"))
      this.#within = this.categoryId
        ? categoryWithDescendants(this.categoryId, this.categories)
        : null;
  }

  #chosen(): string[] {
    return this.#offered.filter((product) => this.selected.has(product.id)).map(({ id }) => id);
  }

  #confirm(event: Event): void {
    event.stopPropagation();
    if (this.busy) return;
    if (saveActionState(this.#scope).unchanged) return;
    const productIds = this.#chosen();
    if (productIds.length === 0) {
      this.error = true;
      return;
    }
    this.dispatchEvent(
      new CustomEvent("wt-add-products", {
        detail: { productIds },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #category() {
    return html`<wt-combobox
      class="category"
      name="category"
      label=${t("add_products.category")}
      search="auto"
      placeholder=${t("add_products.all_categories")}
      searchPlaceholder=${t("categories.combobox_search")}
      noResultsLabel=${t("categories.combobox_no_results")}
      .options=${[
        { value: "", label: t("add_products.all_categories") },
        ...this.#options.map((option) => ({ value: option.id, label: option.path })),
      ]}
      .value=${this.categoryId}
      .disabled=${this.busy}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        this.categoryId = event.detail.value;
      }}
    ></wt-combobox>`;
  }

  override render() {
    const addAction = saveActionState(this.#scope);
    const onMenu = new Set(this.onMenu ?? []);
    const within = this.#within;
    const list = tickList({
      rows: this.#offered.map(({ id, name, categoryId }) => ({
        id,
        label: name,
        hidden: within !== null && (categoryId === null || !within.has(categoryId)),
        mark: onMenu.has(id) ? t("add_products.on_menu") : undefined,
      })),
      getSelected: () => this.selected,
      name: "product",
      label: t("add_products.list"),
      disabled: this.busy,
      describedBy: this.error ? "add-products-error" : undefined,
      beforeSearch: this.#category(),
      search: {
        value: this.search,
        placeholder: t("add_products.search"),
        clearLabel: t("search.clear"),
        change: (value) => {
          this.search = value;
        },
      },
      empty:
        this.products.length === 0
          ? html`<p class="notice" data-test="empty">${t("add_products.empty")}</p>`
          : html`<p class="notice" data-test="all-in-section">
              ${t("add_products.all_in_section")}
            </p>`,
      noMatches: t("add_products.no_matches"),
      selectListed: {
        label: t("add_products.select_listed"),
        accessibleLabel: t("add_products.select_listed_label"),
      },
      countLabel: (count) => t("add_products.selected").replace("{count}", String(count)),
      change: (selected) => {
        this.selected = selected;
        this.#scope?.changed();
        this.error = false;
      },
    });
    return html`${list.filters}${list.choices}
      <div class="bottom">
        ${
          this.error
            ? html`<p class="error" id="add-products-error" data-test="error">
                ${t("add_products.none_chosen")}
              </p>`
            : nothing
        }
        ${list.count}
        <wt-form-actions .error=${this.requestError}>
          <slot name="cancel" slot="cancel"></slot>
          <wt-button
            variant=${addAction.variant}
            data-test="add"
            .disabled=${addAction.unchanged || this.busy}
            @click=${(event: Event) => this.#confirm(event)}
            >${this.confirmLabel || t("add_products.confirm")}</wt-button
          >
        </wt-form-actions>
      </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-section-add-products": SectionAddProducts;
  }
}
