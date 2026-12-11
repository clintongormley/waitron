import type { ContentLanguages, DeleteImpact } from "@waitron/shared";
import {
  ListRefusalActions,
  rowActionTail,
  baseStyles,
  currentContentLanguages,
  pageTitleStyles,
  setContentLanguages,
  leaveCoordinatorFor,
  UrlStateController,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import type { DataTableColumn } from "@waitron/ui/src/components/wt-data-table.js";
import type { DeleteDialogCopy } from "@waitron/ui/src/components/wt-delete-dialog.js";
import { selectionEscape } from "@waitron/ui/src/components/wt-selecting-header.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { tableNoMatches } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import type {
  ProductUsingUnit,
  Unit,
  UnitInput,
  UnitWithProductCount,
} from "../api/catalog-api.js";
import { DashboardQueries } from "../api/query-controller.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { dashboardPath, productAddress } from "../navigation.js";
import {
  unitAddress,
  unitMenuLinks,
  unitMenuOpener,
  unitOpener,
  UnitsAddress,
  type UnitWindow,
} from "./units-address.js";
import { guideHref } from "../help-guide.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { deletePreviewReadError } from "../widgets/dashboard-read-notice.js";
import { REASSIGN_EACH, unitMovePicker } from "../widgets/unit-move-picker.js";
import {
  unitDecimalExample,
  unitRefusalErrors,
  type UnitFormErrors,
} from "../widgets/unit-form.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import { titleRowStyles } from "../widgets/title-row.js";

type ReassignmentDraft = { products: string[]; target: string };

type UnitError = { code?: string };
type UnitDeletion = {
  unit: Unit;
  impact: DeleteImpact | null;
  readError: string;
  readUnreachable?: boolean;
  actionError: string;
};

const productKey = (product: ProductUsingUnit) => product.id;

@customElement("dashboard-units-screen")
export class UnitsScreen extends LitElement {
  static override styles = [
    ListRefusalActions.styles,
    baseStyles,
    pageTitleStyles,
    titleRowStyles,
    css`
      :host {
        display: block;
      }
      .heading {
        margin: 0;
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
      .in-use-summary {
        margin: 0 0 var(--wt-space-3);
      }
      .in-use-toolbar {
        display: flex;
        gap: var(--wt-space-3);
        margin: var(--wt-space-3) 0;
        align-items: center;
      }
      .in-use-search {
        flex: 1;
        min-inline-size: 0;
        --wt-field-max-width: none;
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  // The screen observes navigation while the shell owns its history across remounts.
  @property({ attribute: false }) address = new UnitsAddress(
    new UrlStateController(this, () => void this.#restoreAddress(), dashboardPath),
  );
  #unitsLoaded = false;
  #productsAddressRead: string | null = null;
  @state() private linkUnavailable = false;
  readonly #savedLinkRefusal = new ListRefusalActions(
    this,
    'wt-data-table[viewKey="waitron.units.table"]',
    () => {
      this.linkUnavailable = false;
    },
  );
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
      if (this.deleting) this.deleting = { ...this.deleting, ...deletePreviewReadError(error) };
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
  @state() private movingProducts = false;
  @state() private reassignTarget = "";
  @state() private moveError = "";
  private focusTarget: HTMLElement | null = null;
  readonly #reassignmentOwner = {};
  #reassignmentScope?: DraftScope<ReassignmentDraft>;
  #leave?: LeaveCoordinator;
  readonly #beforeInUseClose = async (reason: LeaveReason): Promise<boolean> => {
    if (!this.isConnected || this.busy || this.movingProducts) return false;
    if (reason === "escape" && this.selectingProducts) {
      await this.#leaveProductSelection();
      return false;
    }
    return (
      !this.#leave ||
      (await this.#leave.request({ scopes: [this.#reassignmentOwner], reason, proceed() {} })) ===
        "proceeded"
    );
  };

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
          this.movingProducts = false;
          this.reassignTarget = value.target;
          this.moveError = "";
        },
      });
      this.#reassignmentScope?.commit({ products: [], target: "" });
    }
    if (changed.has("busy") && this.busy)
      this.#reassignmentScope?.commit({ products: [], target: "" });
  }

  override disconnectedCallback(): void {
    this.#releaseReassignment();
    this.#pendingProductsRead = undefined;
    this.#productsAddressRead = null;
    super.disconnectedCallback();
  }

  #requestInUseClose(): void {
    if (!this.isConnected || this.busy) return;
    void this.renderRoot
      .querySelector<HTMLElementTagNameMap["wt-modal"]>("[data-test=in-use-dialog]")!
      .requestClose("cancel");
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
          this.#unitsLoaded = true;
          void this.#restoreAddress();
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
  }

  async #restoreAddress(): Promise<void> {
    await this.updateComplete;
    if (!this.isConnected) return;
    const target = this.address.target;
    if (
      this.#productsAddressRead !== null &&
      (target?.window !== "view" || this.#productsAddressRead !== target.id)
    ) {
      this.#pendingProductsRead = undefined;
      this.#productsAddressRead = null;
    }
    if (!this.address.onList) return;
    if (this.editing && (target?.window !== "unit" || target.id !== this.editing.id))
      this.#closeEditor();
    if (this.inUseUnitId !== null && (target?.window !== "view" || target.id !== this.inUseUnitId))
      this.#closeInUse();
    if (
      !target ||
      !this.#unitsLoaded ||
      this.editorOpen ||
      this.deleting ||
      this.inUseUnitId !== null
    )
      return;
    const unit = this.units.find((row) => row.id === target.id);
    if (!unit) {
      this.linkUnavailable = true;
      await this.address.clear();
      return;
    }
    this.focusTarget ??= unitOpener(this.shadowRoot, unit.id, target.window);
    if (target.window === "unit") this.#openEditor(unit);
    else if (this.#productsAddressRead !== unit.id) {
      this.#productsAddressRead = unit.id;
      await this.#openUnitProducts(unit);
    }
  }

  async #openLinkedUnit(unit: Unit, window: UnitWindow, opener: HTMLElement | null): Promise<void> {
    if (this.busy) return;
    this.focusTarget = opener;
    this.linkUnavailable = false;
    if (!this.address.onList) {
      if (window === "unit") this.#openEditor(unit);
      else await this.#openUnitProducts(unit);
      return;
    }
    if (window === "view" && !this.#pendingProductsRead) this.#productsAddressRead = null;
    await this.address.open(window, unit.id);
    await this.#restoreAddress();
  }

  #discardPendingAddress(): void {
    this.#pendingProductsRead = undefined;
    const target = this.address.target;
    if (target) void this.address.close(target.window, target.id);
    this.linkUnavailable = false;
  }

  #showError(error: UnitError | null, fromRead = false): void {
    this.error = error;
    this.#readErrorShown = fromRead;
  }

  /** A read's failure never replaces an action's message. */
  #showReadError(error: unknown): void {
    if (this.error === null || this.#readErrorShown) this.#showError(error as UnitError, true);
  }

  #renderCreate() {
    return html`<wt-button data-test="create" variant="primary" @click=${this.#openCreate}
      >${t("units.add")}</wt-button
    >`;
  }

  #openCreate(event: Event): void {
    event.stopPropagation();
    this.#discardPendingAddress();
    this.focusTarget = event.currentTarget as HTMLElement;
    this.#openEditor(null);
  }

  #openEditor(unit: Unit | null): void {
    this.editing = unit;
    this.#showError(null);
    this.fieldErrors = {};
    this.editorOpen = true;
  }

  async #closeWindow(window: UnitWindow, id: string | null): Promise<void> {
    if (id !== null && this.address.target?.window === window) {
      await this.address.close(window, id);
      await this.#restoreAddress();
    } else if (window === "unit") this.#closeEditor();
    else this.#closeInUse();
  }

  #closeEditor(): void {
    this.editorOpen = false;
    this.editing = null;
    const opener = this.focusTarget;
    this.focusTarget = null;
    requestAnimationFrame(() => {
      const header = this.shadowRoot!.querySelector<HTMLElement>(
        ".header-actions [data-test=create]",
      );
      (opener?.isConnected ? opener : header)?.focus();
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
      void this.#closeWindow("unit", this.editing?.id ?? null);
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
    this.#discardPendingAddress();
    this.#showError(null);
    this.focusTarget = unitMenuOpener(event.currentTarget as HTMLElement);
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
            : { ...this.deleting, ...deletePreviewReadError(undefined) };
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
    await this.#openLinkedUnit(unit, "view", this.focusTarget);
  }

  async #openUnitProducts(unit: Unit): Promise<void> {
    if (this.busy || this.#pendingProductsRead) return;
    const read = Symbol();
    this.#pendingProductsRead = read;
    this.#showError(null);
    try {
      const products = await this.api.listUnitProducts(unit.id);
      if (this.#pendingProductsRead !== read) return;
      this.#setInUse(unit.id, products);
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

  #setInUse(unitId: string | null, products: ProductUsingUnit[]): void {
    this.#releaseReassignment();
    this.inUseUnitId = unitId;
    this.inUseProducts = products;
    this.inUseSearch = "";
    this.selectedProducts = [];
    this.selectingProducts = false;
    this.#resetMove();
  }

  #closeInUse(): void {
    this.#setInUse(null, []);
    const opener = this.focusTarget;
    this.focusTarget = null;
    requestAnimationFrame(() => opener?.focus());
  }

  #onSelectionChange(event: CustomEvent<{ selected: string[] }>): void {
    event.stopPropagation();
    if (!this.isConnected || this.inUseUnitId === null || this.busy) return;
    this.selectedProducts = [...event.detail.selected];
    this.#reassignmentScope?.changed();
  }

  async #enterProductSelection(): Promise<void> {
    if (!this.isConnected || this.inUseUnitId === null || this.busy) return;
    this.selectingProducts = true;
    await this.updateComplete;
    const bar = this.renderRoot.querySelector("wt-selecting-header");
    await bar?.updateComplete;
    bar?.focusCancel();
  }

  async #leaveProductSelection(): Promise<void> {
    if (this.busy || this.movingProducts) return;
    this.selectingProducts = false;
    this.selectedProducts = [];
    this.#reassignmentScope?.changed();
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>("[data-test=select-products]")?.focus();
  }

  #resetMove(): void {
    this.movingProducts = false;
    this.reassignTarget = "";
    this.moveError = "";
  }

  #renderSelectionBar() {
    const count = this.selectedProducts.length;
    return html`<wt-selecting-header
      slot="toolbar-bottom"
      layout="dashboard"
      .open=${this.selectingProducts}
      .label=${count === 1 ? t("units.selected_one") : t("units.selected_count").replace("{count}", String(count))}
      .emptySelection=${count === 0}
      .cancelLabel=${t("action.cancel")}
      .cancelDisabled=${this.busy}
      .actions=${[{ id: "move-products", label: t("folders.move"), disabled: count === 0 || this.busy }]}
      @wt-selecting-cancel=${(event: Event) => {
        event.stopPropagation();
        void this.#leaveProductSelection();
      }}
      @wt-selecting-action=${async (event: CustomEvent<{ action: string }>) => {
        event.stopPropagation();
        if (event.detail.action !== "move-products" || count === 0 || this.busy) return;
        const bar = event.currentTarget as HTMLElementTagNameMap["wt-selecting-header"];
        bar.focusAction(event.detail.action);
        this.movingProducts = true;
        await this.updateComplete;
        const destination = this.renderRoot.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
          "wt-combobox[name=reassign-unit]",
        );
        await destination?.updateComplete;
        destination?.focus();
      }}
    ></wt-selecting-header>`;
  }

  async #changeUnit(): Promise<void> {
    if (
      this.inUseUnitId === null ||
      !this.movingProducts ||
      this.selectedProducts.length === 0 ||
      this.reassignTarget === "" ||
      this.busy
    )
      return;
    this.busy = true;
    this.moveError = "";
    const target = this.reassignTarget === REASSIGN_EACH ? null : this.reassignTarget;
    try {
      this.inUseProducts = await this.api.reassignProductsUnit(
        this.inUseUnitId,
        this.selectedProducts,
        target,
      );
      this.selectedProducts = [];
      if (this.inUseProducts.length === 0) this.selectingProducts = false;
      this.#resetMove();
      this.#reassignmentScope?.commit({ products: [], target: "" });
      this.api.liveData.invalidate([{ type: "products" }]);
    } catch (error) {
      const code = codeOf(error);
      this.moveError = code ? codeMessage(code) : t("units.move_error");
    } finally {
      this.busy = false;
    }
  }

  #editProduct(productId: string): void {
    this.dispatchEvent(
      new CustomEvent("wt-edit-product", {
        detail: { productId },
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
        cell: () => t("action.edit"),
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
          multiple: true,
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
        numeric: true,
        cell: (unit) => String(unit.productCount),
        sortValue: (unit) => unit.productCount,
      },
      {
        key: "actions",
        label: t("units.actions"),
        pinned: "end",
        cell: (unit) => html`
          <wt-row-actions align="end" label=${`${t("units.actions")}: ${unit.staffName}`}>
            ${unitMenuLinks(
              unit,
              this.busy,
              (window) =>
                void this.#openLinkedUnit(
                  unit,
                  window,
                  unitOpener(this.shadowRoot, unit.id, "view"),
                ),
            )}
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
      heading: fill("units.delete_unit", {
        name: target.impact?.target.name ?? target.unit.staffName,
      }),
      nameInHeading: true,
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
        : { note: t("units.delete_unused"), irreversible: t("units.delete_irreversible") }),
    };
    return html`<wt-delete-dialog
      open
      .impact=${target.impact}
      .loading=${target.impact === null && target.readError === ""}
      .submitting=${this.busy}
      .readError=${target.readError}
      .readUnreachable=${target.readUnreachable === true}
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
    const productUnit = this.units.find((unit) => unit.id === this.inUseUnitId);
    const productHeading = t("units.products_heading").replace(
      "{name}",
      () => productUnit?.staffName ?? "",
    );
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
              ${this.error.code ? codeMessage(this.error.code) : t("units.load_error")}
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
        .rowHref=${(unit: Unit) => unitAddress("unit", unit.id)}
        .rowClick=${(unit: Unit, opener: HTMLElement) => void this.#openLinkedUnit(unit, "unit", opener)}
        .rowClickLabel=${(unit: Unit) => t("units.edit_named").replace("{name}", () => unit.staffName)}
        .loading=${this.loading}
        emptyMessage=${t("units.empty")}
        >${this.#savedLinkRefusal.render(
          this.linkUnavailable ? t("units.link_unavailable") : null,
          t("action.close"),
          "row-refusal",
        )}</wt-data-table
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
          void this.#closeWindow("unit", this.editing?.id ?? null);
        }}
      ></dashboard-unit-form>
      ${this.#deleteDialog()}
      <wt-modal
        size="wide"
        fixed-heading
        data-test="in-use-dialog"
        .open=${this.inUseUnitId !== null}
        heading=${productHeading}
        .dismissible=${!this.busy}
        .beforeClose=${this.#beforeInUseClose}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (event.target !== event.currentTarget) return;
          void this.#closeWindow("view", this.inUseUnitId);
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
                  ${
                    this.selectingProducts
                      ? nothing
                      : html`<wt-button
                          data-test="select-products"
                          variant="secondary"
                          ?disabled=${this.busy}
                          @click=${this.#enterProductSelection}
                          >${t("units.select")}</wt-button
                        >`
                  }
                  <wt-input
                    class="in-use-search"
                    data-test="in-use-search"
                    name="in-use-search"
                    type="search"
                    label=${t("units.in_use_search")}
                    placeholder=${t("units.in_use_search")}
                    variant="outlined"
                    clear-label=${t("search.clear")}
                    @keydown=${(event: KeyboardEvent) => {
                      if (this.selectingProducts)
                        selectionEscape(event, () => void this.#leaveProductSelection());
                    }}
                    @wt-change=${(event: CustomEvent<{ value: string }>) => {
                      event.stopPropagation();
                      this.inUseSearch = event.detail.value;
                    }}
                  ></wt-input>
                </div>
                <wt-data-table
                  noMatchesMessage=${tableNoMatches()}
                  aria-label=${t("units.in_use_title")}
                  .rows=${this.inUseProducts}
                  .searchTerm=${this.inUseSearch}
                  .columns=${this.#productColumns()}
                  .rowKey=${productKey}
                  .rowHref=${(product: ProductUsingUnit) => productAddress(product.id)}
                  .rowClick=${(product: ProductUsingUnit) => this.#editProduct(product.id)}
                  .rowClickLabel=${(product: ProductUsingUnit) =>
                    `${t("action.edit")}: ${product.name}`}
                  .selectable=${this.selectingProducts && !this.busy}
                  .selected=${this.selectedProducts}
                  .selectionLabel=${(product: ProductUsingUnit) =>
                    `${t("units.select_product")}: ${product.name}`}
                  selectAllLabel=${t("units.select_all")}
                  @wt-selection-change=${this.#onSelectionChange}
                  >${this.#renderSelectionBar()}</wt-data-table
                >
              `
            : nothing
        }
        <wt-form-actions slot="footer">
          <wt-button data-test="cancel-in-use" variant="secondary" @click=${this.#requestInUseClose}
            >${t("action.close")}</wt-button
          >
        </wt-form-actions>
      </wt-modal>
      ${unitMovePicker({
        open: this.movingProducts,
        busy: this.busy,
        error: this.moveError,
        target: this.reassignTarget,
        units: this.units,
        source: this.inUseUnitId,
        locale,
        languages,
        choose: (value) => {
          if (!this.isConnected || !this.movingProducts || this.busy) return;
          this.reassignTarget = value;
          this.moveError = "";
          this.#reassignmentScope?.changed();
        },
        close: () => {
          this.#resetMove();
          this.#reassignmentScope?.changed();
        },
        submit: () => void this.#changeUnit(),
      })}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-units-screen": UnitsScreen;
  }
}
