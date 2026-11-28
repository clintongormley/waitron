import type { ContentLanguages, DeleteImpact } from "@waitron/shared";
import {
  rowActionTail,
  baseStyles,
  currentContentLanguages,
  pageTitleStyles,
  setContentLanguages,
  leaveCoordinatorFor,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import type { DataTableColumn } from "@waitron/ui/src/components/wt-data-table.js";
import type { DeleteDialogCopy } from "@waitron/ui/src/components/wt-delete-dialog.js";
import { LitElement, css, html, nothing } from "lit";
import { ifDefined } from "lit/directives/if-defined.js";
import { customElement, property, state } from "lit/decorators.js";
import { tableNoMatches } from "@waitron/dashboard-kit";
import { unitPresentation } from "@waitron/menu/src/unit-presentation.js";
import type { DashboardApi } from "../api/client.js";
import type {
  ProductUsingUnit,
  Unit,
  UnitInput,
  UnitWithProductCount,
} from "../api/catalog-api.js";
import { DashboardQueries } from "../api/query-controller.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { guideHref } from "../help-guide.js";
import { currentLocale, t } from "../i18n/t.js";
import {
  unitDecimalExample,
  unitRefusalErrors,
  type UnitFormErrors,
} from "../widgets/unit-form.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-row-actions.js";

type ReassignmentDraft = { products: string[]; target: string };

type UnitError = { code?: string };
type UnitDeletion = {
  unit: Unit;
  impact: DeleteImpact | null;
  readError: string;
  actionError: string;
};

/** The reassign target that means "no unit" (Each). Distinct from a uuid and from the placeholder
 * "", so the disabled guard treats it as a real choice; `#changeUnit` maps it to a null target. */
const REASSIGN_EACH = "__each__";
const productKey = (product: ProductUsingUnit) => product.id;

function rowMenuOpener(control: HTMLElement | null): HTMLElement | null {
  const menu = control?.closest("wt-row-actions");
  return menu?.shadowRoot?.querySelector("button") ?? null;
}

@customElement("dashboard-units-screen")
export class UnitsScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
      }
      .heading {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-3);
      }
      h1 {
        margin: var(--wt-space-4) 0 var(--wt-space-2);
      }
      .title {
        position: relative;
      }
      .header-actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-3);
        align-items: center;
      }
      .description {
        margin: 0 0 var(--wt-space-4);
        color: var(--wt-color-text-muted);
      }
      wt-data-table::part(decimal-example) {
        color: var(--wt-color-text-muted);
      }
      .error {
        color: var(--wt-color-danger);
      }
      wt-delete-dialog {
        --wt-modal-compact-width: var(--wt-modal-standard-width);
      }
      .in-use-summary {
        margin: var(--wt-space-5) 0 var(--wt-space-3);
      }
      .in-use-toolbar {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-3);
        margin: var(--wt-space-3) 0;
      }
      .product-filters,
      .reassign {
        display: flex;
        flex: 1 1 calc(var(--wt-space-6) * 8);
        min-inline-size: 0;
        gap: var(--wt-space-3);
        align-items: center;
      }
      .in-use-search,
      .reassign wt-combobox {
        flex: 1;
        min-inline-size: 0;
      }
      .in-use-search {
        --wt-field-max-width: none;
      }
      .in-use-toolbar wt-button {
        flex: none;
      }
      @media (width >= 640px) {
        .reassign {
          flex: 0 1 calc(var(--wt-space-6) * 9);
        }
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) resumeProductsUnitId: string | null = null;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => this.#showReadError(error),
    (error) => {
      if (this.error === error) this.#showError(null);
    },
  );
  readonly #impactQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      if (this.deleting)
        this.deleting = { ...this.deleting, readError: codeMessage(codeOf(error)) };
    },
  );
  @state() private units: UnitWithProductCount[] = [];
  @state() private deleting: UnitDeletion | null = null;
  @state() private languages: ContentLanguages | null = null;
  @state() private loading = true;
  @state() private editorOpen = false;
  @state() private editing: Unit | null = null;
  @state() private busy = false;
  @state() private error: UnitError | null = null;
  /** Whether `error` is a read's failure, the only message a later read's failure may replace. */
  #readErrorShown = false;
  @state() private fieldErrors: UnitFormErrors = {};
  @state() private inUseUnitId: string | null = null;
  @state() private inUseProducts: ProductUsingUnit[] = [];
  #pendingProductsRead?: symbol;
  @state() private inUseSearch = "";
  @state() private selectedProducts: string[] = [];
  @state() private selectingProducts = false;
  @state() private reassignTarget = "";
  private focusTarget: HTMLElement | null = null;
  readonly #reassignmentOwner = {};
  #reassignmentScope?: DraftScope<ReassignmentDraft>;
  #leave?: LeaveCoordinator;
  readonly #beforeInUseClose = async (reason: LeaveReason): Promise<boolean> =>
    this.isConnected &&
    !this.busy &&
    (await this.#leave!.request({ scopes: [this.#reassignmentOwner], reason, proceed() {} })) ===
      "proceeded";

  #reassignmentDraft(): ReassignmentDraft {
    return { products: [...this.selectedProducts].sort(), target: this.reassignTarget };
  }

  #releaseReassignment(): void {
    this.#reassignmentScope?.dispose();
    this.#reassignmentScope = undefined;
    this.#leave = undefined;
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (this.inUseUnitId === null) this.#releaseReassignment();
    else if (!this.#reassignmentScope) {
      this.#leave = leaveCoordinatorFor(this);
      this.#reassignmentScope = this.#leave?.register<ReassignmentDraft>({
        id: this.#reassignmentOwner,
        parent: this,
        current: () => this.#reassignmentDraft(),
        snapshot: (value) => structuredClone(value),
        equal: (a, b) =>
          a.target === b.target &&
          a.products.length === b.products.length &&
          a.products.every((id, index) => id === b.products[index]),
        restore: (value) => {
          this.selectedProducts = [...value.products];
          this.reassignTarget = value.target;
        },
      });
      this.#reassignmentScope?.commit({ products: [], target: "" });
    }
    if (changed.has("busy") && this.busy)
      this.#reassignmentScope?.commit({ products: [], target: "" });
  }

  override disconnectedCallback(): void {
    this.#releaseReassignment();
    super.disconnectedCallback();
  }

  #requestInUseClose(): void {
    if (!this.isConnected || this.busy) return;
    if (this.#reassignmentScope)
      void this.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
        "[data-test=in-use-dialog]",
      )!.requestClose("cancel");
    else this.#closeInUse();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
    void this.#load();
  }

  async #load(): Promise<void> {
    this.loading = true;
    try {
      await Promise.all([
        this.#queries.watch("listUnitsWithProductCounts", [], (value) => {
          this.units = value;
        }),
        this.#queries.watch("getContentLanguages", [], (value) => {
          this.languages = value;
          setContentLanguages(value);
        }),
      ]);
    } catch (error) {
      this.#showReadError(error);
    } finally {
      this.loading = false;
    }
    const resume = this.units.find((unit) => unit.id === this.resumeProductsUnitId);
    if (!this.isConnected || this.inUseUnitId !== null || !resume) return;
    await this.updateComplete;
    const table = this.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    if (
      !this.isConnected ||
      this.editorOpen ||
      this.deleting ||
      this.inUseUnitId !== null ||
      this.resumeProductsUnitId !== resume.id
    )
      return;
    this.focusTarget = rowMenuOpener(
      table.shadowRoot!.querySelector(`[data-test="products-${CSS.escape(resume.id)}"]`),
    );
    await this.#openUnitProducts(resume);
  }

  #showError(error: UnitError | null, fromRead = false): void {
    this.error = error;
    this.#readErrorShown = fromRead;
  }

  /** A read's failure never replaces an action's message. */
  #showReadError(error: unknown): void {
    if (this.error === null || this.#readErrorShown) this.#showError(error as UnitError, true);
  }

  #renderCreate(slot?: "empty-action") {
    return html`<wt-button
      data-test="create"
      slot=${ifDefined(slot)}
      variant="primary"
      @click=${this.#openCreate}
      >${t("units.add")}</wt-button
    >`;
  }

  #openCreate(event: Event): void {
    event.stopPropagation();
    this.#pendingProductsRead = undefined;
    this.focusTarget = event.currentTarget as HTMLElement;
    this.editing = null;
    this.#showError(null);
    this.fieldErrors = {};
    this.editorOpen = true;
  }

  #openEdit(unit: Unit, event?: Event): void {
    event?.stopPropagation();
    this.#pendingProductsRead = undefined;
    const opener = event
      ? rowMenuOpener(event.currentTarget as HTMLElement)
      : this.shadowRoot!.querySelector("wt-data-table")?.shadowRoot?.activeElement;
    this.focusTarget = opener instanceof HTMLElement ? opener : null;
    this.editing = unit;
    this.#showError(null);
    this.fieldErrors = {};
    this.editorOpen = true;
  }

  #closeEditor(): void {
    this.editorOpen = false;
    this.editing = null;
    requestAnimationFrame(() => {
      // The empty table's create button is gone once the unit it made is listed.
      const header = this.shadowRoot!.querySelector<HTMLElement>(
        ".header-actions [data-test=create]",
      );
      (this.focusTarget?.isConnected ? this.focusTarget : header)?.focus();
    });
  }

  async #save(event: CustomEvent<{ value: UnitInput }>): Promise<void> {
    event.stopPropagation();
    if (this.busy) return;
    this.busy = true;
    this.#showError(null);
    this.fieldErrors = {};
    try {
      const canonical = this.editing
        ? await this.api.updateUnit(this.editing.id, event.detail.value)
        : await this.api.createUnit(event.detail.value);
      this.units = this.editing
        ? this.units.map((unit) =>
            unit.id === canonical.id ? { ...canonical, productCount: unit.productCount } : unit,
          )
        : [...this.units, { ...canonical, productCount: 0 }];
      this.shadowRoot!.querySelector("dashboard-unit-form")!.closeSaved(event.detail.value);
      this.#closeEditor();
      this.api.liveData.invalidate([{ type: "units" }]);
    } catch (error) {
      this.fieldErrors = unitRefusalErrors(error);
    } finally {
      this.busy = false;
    }
  }

  async #deleteUnit(id: string): Promise<void> {
    const target = this.deleting;
    if (
      this.busy ||
      target?.impact?.target.id !== id ||
      target.readError ||
      target.impact.refusals.length
    )
      return;
    this.busy = true;
    this.deleting = { ...target, actionError: "" };
    try {
      await this.api.deleteUnit(id);
      this.units = this.units.filter((unit) => unit.id !== id);
      this.#closeDelete();
      await this.updateComplete;
      this.shadowRoot!.querySelector<HTMLElement>(".header-actions [data-test=create]")?.focus();
    } catch (error) {
      if (this.deleting)
        this.deleting = { ...this.deleting, actionError: codeMessage(codeOf(error)) };
    } finally {
      this.busy = false;
    }
  }

  #requestDelete(unit: Unit, event: Event): void {
    event.stopPropagation();
    if (this.busy || this.deleting) return;
    this.#pendingProductsRead = undefined;
    this.#showError(null);
    this.focusTarget = rowMenuOpener(event.currentTarget as HTMLElement);
    this.deleting = { unit, impact: null, readError: "", actionError: "" };
    this.#readDeleteImpact(unit.id);
  }

  #readDeleteImpact(id: string): void {
    if (this.deleting?.unit.id !== id || this.busy) return;
    this.deleting = { ...this.deleting, impact: null, readError: "" };
    void this.#impactQueries
      .watch("getUnitDeleteImpact", [id], (impact) => {
        if (this.deleting?.unit.id !== id) return;
        this.deleting =
          impact.target.id === id
            ? { ...this.deleting, impact, readError: "" }
            : { ...this.deleting, readError: codeMessage("connection.failed") };
      })
      .catch(() => undefined);
  }

  #closeDelete(): void {
    this.#impactQueries.release("getUnitDeleteImpact");
    this.deleting = null;
  }

  async #showProductsFromDelete(): Promise<void> {
    if (this.busy || !this.deleting?.impact?.refusals.length) return;
    const unit = this.deleting.unit;
    this.#closeDelete();
    await this.updateComplete;
    await this.#openUnitProducts(unit);
  }

  async #openUnitProducts(unit: Unit): Promise<void> {
    if (this.busy || this.#pendingProductsRead) return;
    const read = Symbol();
    this.#pendingProductsRead = read;
    this.#showError(null);
    try {
      const products = await this.api.listUnitProducts(unit.id);
      if (this.#pendingProductsRead !== read) return;
      this.#openInUse(unit.id, products);
      await this.updateComplete;
      const modal = this.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
        "[data-test=in-use-dialog]",
      )!;
      const close = modal.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-test=cancel-in-use]",
      )!;
      await modal.updateComplete;
      await close.updateComplete;
      if (this.inUseUnitId === unit.id) close.focus();
    } catch (error) {
      if (this.#pendingProductsRead === read) this.#showReadError(error);
    } finally {
      if (this.#pendingProductsRead === read) this.#pendingProductsRead = undefined;
    }
  }

  #openInUse(unitId: string, products: ProductUsingUnit[]): void {
    this.#releaseReassignment();
    this.inUseUnitId = unitId;
    this.inUseProducts = products;
    this.inUseSearch = "";
    this.selectedProducts = [];
    this.selectingProducts = false;
    this.reassignTarget = "";
  }

  #closeInUse(): void {
    const unitId = this.inUseUnitId;
    this.#releaseReassignment();
    this.inUseUnitId = null;
    this.inUseProducts = [];
    this.inUseSearch = "";
    this.selectedProducts = [];
    this.selectingProducts = false;
    this.reassignTarget = "";
    if (unitId !== null)
      this.dispatchEvent(
        new CustomEvent("wt-unit-products-closed", {
          detail: { unitId },
          bubbles: true,
          composed: true,
        }),
      );
    requestAnimationFrame(() => this.focusTarget?.focus());
  }

  #onSelectionChange(event: CustomEvent<{ selected: string[] }>): void {
    event.stopPropagation();
    if (!this.isConnected || this.inUseUnitId === null || this.busy) return;
    this.selectedProducts = [...event.detail.selected];
    this.#reassignmentScope?.changed();
  }

  async #changeUnit(): Promise<void> {
    if (
      this.inUseUnitId === null ||
      this.selectedProducts.length === 0 ||
      this.reassignTarget === "" ||
      this.busy
    )
      return;
    this.busy = true;
    this.#showError(null);
    const target = this.reassignTarget === REASSIGN_EACH ? null : this.reassignTarget;
    try {
      this.inUseProducts = await this.api.reassignProductsUnit(
        this.inUseUnitId,
        this.selectedProducts,
        target,
      );
      this.selectedProducts = [];
      this.reassignTarget = "";
      this.#reassignmentScope?.commit({ products: [], target: "" });
      this.api.liveData.invalidate([{ type: "products" }]);
    } catch (error) {
      this.#showError(error as UnitError);
    } finally {
      this.busy = false;
    }
  }

  #editProduct(productId: string, event: Event): void {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("wt-edit-product", {
        detail: { productId, unitId: this.inUseUnitId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #productColumnsMemo?: { locale: string; columns: DataTableColumn<ProductUsingUnit>[] };

  /** The same array while the language is unchanged, so a typed search does not make the table
   * fold every row again. */
  #productColumns(): DataTableColumn<ProductUsingUnit>[] {
    const locale = currentLocale();
    if (this.#productColumnsMemo?.locale !== locale)
      this.#productColumnsMemo = { locale, columns: this.#buildProductColumns() };
    return this.#productColumnsMemo.columns;
  }

  #buildProductColumns(): DataTableColumn<ProductUsingUnit>[] {
    return [
      {
        key: "name",
        label: t("units.name"),
        cell: (product) => product.name,
        sortValue: (product) => product.name,
        searchValue: (product) => product.name,
      },
      {
        key: "status",
        label: t("units.status"),
        cell: (product) =>
          product.active ? t("product.active_badge") : t("product.deleted_badge"),
        sortValue: (product) => (product.active ? 1 : 0),
      },
      {
        key: "edit",
        label: t("units.actions"),
        pinned: "end",
        cell: (product) => html`
          <wt-button
            data-test=${`edit-product-${product.id}`}
            variant="ghost"
            @click=${(event: Event) => this.#editProduct(product.id, event)}
            >${t("action.edit")}</wt-button
          >
        `,
      },
    ];
  }

  #precisionOptions(): { value: string; label: string }[] {
    return [...new Set(this.units.map((unit) => unit.precision))]
      .sort((a, b) => a - b)
      .map((precision) => ({ value: String(precision), label: String(precision) }));
  }

  #columnKey = "";
  #columnList: DataTableColumn<UnitWithProductCount>[] = [];

  #columns(): DataTableColumn<UnitWithProductCount>[] {
    const options = this.#precisionOptions();
    const key = JSON.stringify([currentLocale(), options]);
    if (key !== this.#columnKey) {
      this.#columnKey = key;
      this.#columnList = this.#buildColumns(options);
    }
    return this.#columnList;
  }

  #buildColumns(
    options: { value: string; label: string }[],
  ): DataTableColumn<UnitWithProductCount>[] {
    return [
      {
        key: "name",
        label: t("units.name"),
        cell: (unit) => unit.staffName,
        searchValue: (unit) => [unit.staffName, ...Object.values(unit.name)].join(" "),
        sortValue: (unit) => unit.staffName,
      },
      {
        key: "abbreviation",
        label: t("units.abbreviation"),
        choosable: "shown",
        cell: (unit) => unit.staffAbbreviation,
        searchValue: (unit) =>
          [unit.staffAbbreviation, ...Object.values(unit.abbreviation)].join(" "),
        sortValue: (unit) => unit.staffAbbreviation,
      },
      {
        key: "precision",
        label: t("units.precision"),
        choosable: "shown",
        cell: (unit) =>
          html`${unit.precision}
            <span part="decimal-example"
              >(${unitDecimalExample(unit.precision, unit.staffAbbreviation)})</span
            >`,
        sortValue: (unit) => unit.precision,
        filter: {
          preserveOrder: true, // Increasing decimal precision.
          label: t("units.precision"),
          allLabel: t("units.filter_precision_all"),
          multiple: {
            countLabel: (count) => t("units.selected_count").replace("{count}", String(count)),
          },
          value: (unit) => String(unit.precision),
          options,
        },
      },
      {
        key: "measure",
        label: t("units.measure_column"),
        choosable: "shown",
        cell: (unit) => t(unit.measure === true ? "units.yes" : "units.no"),
        sortValue: (unit) => (unit.measure === true ? 1 : 0),
      },
      {
        key: "products",
        label: t("units.products"),
        choosable: "shown",
        align: "end",
        cell: (unit) => String(unit.productCount),
        sortValue: (unit) => unit.productCount,
      },
      {
        key: "actions",
        label: t("units.actions"),
        pinned: "end",
        cell: (unit) => html`
          <wt-row-actions align="end" label=${`${t("units.actions")}: ${unit.staffName}`}>
            <wt-button
              icon="menu-edit"
              data-test=${`edit-${unit.id}`}
              @click=${(event: Event) => this.#openEdit(unit, event)}
              >${t("action.edit")}</wt-button
            >
            <wt-button
              icon="menu-list"
              data-test=${`products-${unit.id}`}
              @click=${(event: Event) => {
                event.stopPropagation();
                if (this.busy) return;
                this.focusTarget = rowMenuOpener(event.currentTarget as HTMLElement);
                void this.#openUnitProducts(unit);
              }}
              >${t("units.products_action").replace("{count}", String(unit.productCount))}</wt-button
            >
            ${rowActionTail(true, [
              html`<wt-button
                icon="menu-delete"
                variant="danger"
                data-test=${`delete-${unit.id}`}
                @click=${(event: Event) => this.#requestDelete(unit, event)}
                >${t("action.delete")}</wt-button
              >`,
            ])}
          </wt-row-actions>
        `,
      },
    ];
  }

  #deleteDialog() {
    const target = this.deleting;
    if (!target) return nothing;
    const copy: DeleteDialogCopy = {
      heading: t("units.delete_unit"),
      refusals: t("units.delete_refused"),
      ends: "",
      removes: "",
      cancel: t("action.cancel"),
      confirm: t("action.delete"),
      retry: t("units.delete_retry"),
      loading: t("units.delete_loading"),
      refusal: ({ params }) => {
        const count = Number(params?.count);
        return t(count === 1 ? "units.delete_in_use_one" : "units.delete_in_use").replace(
          "{count}",
          String(count),
        );
      },
      item: (item) => item.key,
      ...(target.impact?.refusals.length
        ? { secondary: t("units.show_products") }
        : { irreversible: t("units.delete_irreversible") }),
    };
    return html`<wt-delete-dialog
      open
      .impact=${target.impact}
      .loading=${target.impact === null && target.readError === ""}
      .submitting=${this.busy}
      .readError=${target.readError}
      .actionError=${target.actionError}
      .copy=${copy}
      .opener=${this.focusTarget}
      @wt-delete-confirm=${(event: CustomEvent<{ id: string }>) => {
        event.stopPropagation();
        void this.#deleteUnit(event.detail.id);
      }}
      @wt-delete-retry=${(event: Event) => {
        event.stopPropagation();
        this.#readDeleteImpact(target.unit.id);
      }}
      @wt-delete-secondary=${(event: Event) => {
        event.stopPropagation();
        void this.#showProductsFromDelete();
      }}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (!this.busy) this.#closeDelete();
      }}
    ></wt-delete-dialog>`;
  }

  override render() {
    const locale = currentLocale();
    const languages = this.languages ?? currentContentLanguages();
    const unitNameCollator = new Intl.Collator(locale, { sensitivity: "base" });
    const productUnit = this.units.find((unit) => unit.id === this.inUseUnitId);
    const productHeading = t("units.products_heading").replace(
      "{name}",
      () => productUnit?.staffName ?? "",
    );
    const selectionCount =
      this.selectedProducts.length === 1
        ? t("units.selected_one")
        : t("units.selected_count").replace("{count}", String(this.selectedProducts.length));
    const otherUnits = this.units
      .filter((unit) => unit.id !== this.inUseUnitId)
      .map((unit) => ({ value: unit.id, label: unitPresentation(unit, locale, languages).name }))
      .sort((left, right) => unitNameCollator.compare(left.label, right.label));
    return html`
      <div class="heading">
        <div class="title">
          <h1>${t("units.title")}</h1>
          <wt-help-tooltip
            mode="help-mode"
            aria-label=${t("units.help_label")}
            guide-href=${guideHref("products.units")}
            guide-label=${t("units.help_label")}
            >${t("units.help")}</wt-help-tooltip
          >
        </div>
        <div class="header-actions">${this.#renderCreate()}</div>
      </div>
      <p class="description">${t("units.description")}</p>
      ${
        this.error
          ? html`<div class="error" role="alert">
              ${
                // A failure carrying a domain code states itself; only a codeless failure (a
                // network drop during the initial load) falls back to the load message.
                this.error.code ? codeMessage(this.error.code) : t("units.load_error")
              }
            </div>`
          : nothing
      }
      <wt-data-table
        noMatchesMessage=${tableNoMatches()}
        filterSearchPlaceholder=${t("categories.combobox_search")}
        filterNoResultsLabel=${t("categories.combobox_no_results")}
        aria-label=${t("units.title")}
        searchable
        searchLabel=${t("units.search")}
        viewKey="waitron.units.table"
        customiseColumnsLabel=${t("table.customise_columns")}
        customiseLabel=${t("table.customise")}
        restoreColumnsLabel=${t("table.restore_columns")}
        doneLabel=${t("table.done")}
        moveColumnLabel=${t("table.move_column")}
        showColumnLabel=${t("table.show_column")}
        hideColumnLabel=${t("table.hide_column")}
        alwaysShownColumnLabel=${t("table.column_always_shown")}
        lastShownColumnLabel=${t("table.column_last_shown")}
        columnPositionLabel=${t("table.column_position")}
        filtersLabel=${t("table.filters")}
        filteredColumnLabel=${t("table.filtered_column")}
        filtersClearAllLabel=${t("table.filters_clear_all")}
        filtersCloseLabel=${t("table.filters_close")}
        sortKey="name"
        sortDirection="ascending"
        .rows=${this.units}
        .columns=${this.#columns()}
        .rowKey=${(unit: Unit) => unit.id}
        .rowClick=${(unit: Unit) => this.#openEdit(unit)}
        .rowClickLabel=${(unit: Unit) => t("units.edit_named").replace("{name}", () => unit.staffName)}
        .loading=${this.loading}
        emptyMessage=${t("units.empty")}
        >${this.units.length === 0 ? this.#renderCreate("empty-action") : nothing}</wt-data-table
      >
      <dashboard-unit-form
        .open=${this.editorOpen}
        .api=${this.api}
        .busy=${this.busy}
        .locales=${this.languages?.languages ?? []}
        .value=${this.editing}
        .fieldErrors=${this.fieldErrors}
        @wt-submit=${(event: CustomEvent<{ value: UnitInput }>) => void this.#save(event)}
        @wt-cancel=${(event: Event) => {
          event.stopPropagation();
          this.#closeEditor();
        }}
      ></dashboard-unit-form>
      ${this.#deleteDialog()}
      <wt-modal
        size="wide"
        data-test="in-use-dialog"
        .open=${this.inUseUnitId !== null}
        heading=${productHeading}
        .dismissible=${!this.busy}
        .beforeClose=${this.#reassignmentScope ? this.#beforeInUseClose : undefined}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (event.target !== event.currentTarget) return;
          this.#closeInUse();
        }}
      >
        ${
          this.inUseProducts.length === 0
            ? html`<p class="in-use-summary">${t("units.in_use_empty")}</p>`
            : html`<p class="in-use-summary">
                ${t(this.inUseProducts.length === 1 ? "units.products_one" : "units.products_many").replace("{count}", String(this.inUseProducts.length))}
              </p>`
        }
        ${
          this.inUseProducts.length > 0
            ? html`
                <div class="in-use-toolbar">
                  <div class="product-filters">
                    <wt-button
                      data-test="select-products"
                      variant="secondary"
                      ?disabled=${this.busy}
                      @click=${() => {
                        if (!this.isConnected || this.inUseUnitId === null || this.busy) return;
                        this.selectingProducts = !this.selectingProducts;
                        if (!this.selectingProducts) this.selectedProducts = [];
                        this.#reassignmentScope?.changed();
                      }}
                      >${t(this.selectingProducts ? "units.cancel_selection" : "units.select")}</wt-button
                    >
                    <wt-input
                      class="in-use-search"
                      data-test="in-use-search"
                      name="in-use-search"
                      label=${t("units.in_use_search")}
                      placeholder=${t("units.in_use_search")}
                      variant="outlined"
                      @wt-change=${(event: CustomEvent<{ value: string }>) => {
                        event.stopPropagation();
                        this.inUseSearch = event.detail.value;
                      }}
                    ></wt-input>
                  </div>
                  <div class="reassign">
                    <wt-combobox
                      data-test="reassign-unit"
                      name="reassign-unit"
                      label=${t("units.change_unit")}
                      hide-label
                      search="auto"
                      placeholder=${t("units.change_unit_placeholder")}
                      searchPlaceholder=${t("categories.combobox_search")}
                      noResultsLabel=${t("categories.combobox_no_results")}
                      .options=${[
                        { value: "", label: t("units.change_unit_placeholder") },
                        { value: REASSIGN_EACH, fixed: true, label: t("units.change_unit_each") },
                        ...otherUnits,
                      ]}
                      .disabled=${this.busy}
                      .value=${this.reassignTarget}
                      @wt-change=${(event: CustomEvent<{ value: string }>) => {
                        event.stopPropagation();
                        if (!this.isConnected || this.inUseUnitId === null || this.busy) return;
                        this.reassignTarget = event.detail.value;
                        this.#reassignmentScope?.changed();
                      }}
                    ></wt-combobox>
                    <wt-button
                      data-test="change-unit"
                      variant="secondary"
                      ?disabled=${
                        this.selectedProducts.length === 0 ||
                        this.reassignTarget === "" ||
                        this.busy
                      }
                      @click=${() => void this.#changeUnit()}
                      >${t("units.move")}</wt-button
                    >
                  </div>
                </div>
                ${
                  this.selectingProducts
                    ? html`<p data-test="selected-count" aria-live="polite">${selectionCount}</p>`
                    : nothing
                }
                <wt-data-table
                  noMatchesMessage=${tableNoMatches()}
                  aria-label=${t("units.in_use_title")}
                  .rows=${this.inUseProducts}
                  .searchTerm=${this.inUseSearch}
                  .columns=${this.#productColumns()}
                  .rowKey=${productKey}
                  .selectable=${this.selectingProducts && !this.busy}
                  .selected=${this.selectedProducts}
                  .selectionLabel=${(product: ProductUsingUnit) =>
                    `${t("units.select_product")}: ${product.name}`}
                  selectAllLabel=${t("units.select_all")}
                  @wt-selection-change=${this.#onSelectionChange}
                ></wt-data-table>
              `
            : nothing
        }
        <wt-form-actions slot="footer">
          <wt-button data-test="cancel-in-use" variant="secondary" @click=${this.#requestInUseClose}
            >${t("action.close")}</wt-button
          >
        </wt-form-actions>
      </wt-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-units-screen": UnitsScreen;
  }
}
