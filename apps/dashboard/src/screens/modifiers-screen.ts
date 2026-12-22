import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { isUnreachableReadError, tableNoMatches } from "@waitron/dashboard-kit";
import {
  DialogEntryHistory,
  itemEditLink,
  tableTextLinkStyles,
  rowActionTail,
  rowLinkColumn,
  UrlStateController,
  navigationGuardFor,
  baseStyles,
  pageTitleStyles,
  setContentLanguages,
  type DataTableColumn,
  type DeleteDialogCopy,
} from "@waitron/ui";
import type { ContentLanguages, DeleteImpact } from "@waitron/shared";
import "@waitron/ui/src/components/wt-data-table.js";
import {
  phoneRowJoined,
  phoneRowLabelled,
  type TablePhoneRow,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import { ListRefusalActions } from "@waitron/ui/src/list-refusal-actions.js";
import "../widgets/option-list-form.js";
import "../widgets/extra-list-form.js";
import type {
  DashboardApi,
  ExtraList,
  ExtraListDependants,
  ExtraListInput,
  ExtraListRow,
  OptionList,
  OptionListDependants,
  OptionListInput,
  OptionListSaveBody,
  OptionListRow,
  Product,
} from "../api/client.js";
import { DashboardQueries } from "../api/query-controller.js";
import { guideHref } from "../help-guide.js";
import {
  dashboardPath,
  leftToBrowser,
  modifierListPath,
  modifierUsagePath,
  productAddress,
  requestProductEdit,
  usedBy,
  optionEditor,
} from "../navigation.js";
import { ChildEditorAddress, childNavigationScopes } from "./child-editor-address.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { extraProductChoices, type ExtraProductChoice } from "../widgets/extra-product-choices.js";
import { MenuStructureProductEditor } from "../widgets/menu-structure-product-editor.js";
import { titleRowStyles } from "../widgets/title-row.js";

type Kind = "extras" | "options";

type Modal = "view" | "delete";

type ModifierList = ExtraListRow | OptionListRow;

type Dependant = { id: string; name: string };
type UsageDependant = Dependant & { type: "product" };

/**
 * No order count: options never touch an order, and an extras-list delete leaves an open order's
 * child lines alone: each records the list's id with no foreign key into it.
 */
type ListDependants = { products: Dependant[] };

/** The list a modal is open on. The name is COPIED at open, so the heading does not depend on the
 * row still being in the list a later refresh loads. */
type Target = { kind: Kind; id: string; name: string; active: boolean };

/** The extras form picks its rows from products but never loads them: this screen reads them and
 * hands them over. */
@customElement("dashboard-modifiers-screen")
export class ModifiersScreen extends LitElement {
  static override styles = [
    ListRefusalActions.styles,
    dashboardReadNoticeStyles,
    baseStyles,
    pageTitleStyles,
    titleRowStyles,
    tableTextLinkStyles,
    css`
      :host {
        display: block;
        container-type: inline-size;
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
      .description {
        margin: 0 0 var(--wt-space-4);
        max-inline-size: var(--wt-form-max-width);
        color: var(--wt-color-text-muted);
      }
      .description a {
        color: var(--wt-color-primary-text);
        text-decoration: underline;
      }
      wt-data-table:not([phone-rows])::part(used-by) {
        display: inline-flex;
        align-items: center;
        min-block-size: var(--wt-tap-min);
        min-inline-size: var(--wt-tap-min);
      }
      /* In a phone row the count is a link in a line of small text. It takes a little room round its
         words without making the line taller, so the name above it stays pressable, and its focus
         outline sits close round the words, clear of the name. The ::after below takes as much
         again under them, outside the outline. */
      wt-data-table[phone-rows]::part(used-by) {
        position: relative;
        padding: var(--wt-space-1);
        margin: calc(-1 * var(--wt-space-1));
      }
      wt-data-table[phone-rows]::part(used-by)::after {
        content: "";
        position: absolute;
        inset: 0 0 calc(-1 * var(--wt-space-1));
      }
      wt-data-table[phone-rows]::part(used-by):focus-visible {
        outline-offset: calc(-1 * var(--wt-space-1));
      }
      wt-data-table::part(used-by-line) {
        white-space: nowrap;
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) canEditProducts = false;
  @property() kind: Kind = "extras";
  @property({ type: Boolean }) canReadCourses = true;
  readonly #url = new UrlStateController(this, () => this.#restore(), dashboardPath);
  readonly #editorHistory = new DialogEntryHistory(this.#url, "list");
  readonly #optionAddress = new ChildEditorAddress(this.#url, "list", optionEditor, () =>
    this.#restore(),
  );
  @state() private optionId: string | null = null;

  navigationScopes(destination: URL): readonly object[] | undefined {
    return childNavigationScopes(destination, optionEditor, () =>
      this.shadowRoot
        ?.querySelector("dashboard-option-list-form")
        ?.shadowRoot?.querySelector("dashboard-option-label-form"),
    );
  }
  @state() private unavailableList = false;
  readonly #listRefusals = new ListRefusalActions(
    this,
    'wt-data-table[data-test="extra-lists"], wt-data-table[data-test="option-lists"]',
    () => {
      this.unavailableList = false;
    },
  );
  @state() private extraLists: ExtraListRow[] = [];
  @state() private optionLists: OptionListRow[] = [];
  @state() private products: Product[] = [];
  @state() private locales: ContentLanguages | null = null;
  @state() private openingProduct = false;
  @state() private productReadError: { error: unknown } | null = null;
  @state() private productPickerError = "";
  @state() private productNeedsVariant = false;
  @state() private pendingProduct: string | null = null;
  @state() private loading = true;
  @state() private loadError: { error: unknown } | null = null;
  @state() private error: string | null = null;
  /** A null `value` is a create. */
  @state() private editing: { kind: Kind; value: ModifierList | null } | null = null;
  @state() private busy = false;
  @state() private fieldErrors: Record<string, string> = {};
  @state() private deleting: Target | null = null;
  @state() private deleteAction: "delete" | "disable" | null = null;
  @state() private dependants: ListDependants | null = null;
  /** The preview fetch failed. Distinct from `dependants === null` (still loading) and from a
   * loaded object whose lists are both empty (genuinely nothing depends on this). */
  @state() private dependantsError = false;
  @state() private dependantsUnreachable = false;
  @state() private viewing: Target | null = null;
  @state() private usage: ListDependants | null = null;
  /** The detail read failed. Distinct from `usage === null` (still loading) and from a loaded
   * object whose lists are both empty (nothing carries this list yet). */
  @state() private usageError: { error: unknown } | null = null;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.loadError = { error };
    },
    () => {
      this.loadError = null;
      if (this.#loadFailed) void this.#load();
      else if (this.#url.read("view") === usedBy) this.#restore();
    },
  );
  #loadFailed = false;
  readonly #productEditor = new MenuStructureProductEditor(this, {
    api: () => this.api,
    canReadCourses: () => this.canReadCourses,
    products: () => this.products,
    languages: () => this.locales,
    draftParent: () => this.#extraEditor ?? undefined,
    showError: (message) => {
      this.productPickerError = message ?? "";
    },
    refreshProducts: async (product, created, current) => {
      if (!created || !current() || this.editing?.kind !== "extras") return;
      this.pendingProduct = product.id;
      await this.#reloadProduct();
    },
  });

  get #extraEditor() {
    return this.shadowRoot?.querySelector("dashboard-extra-list-form");
  }

  async #openNewProduct(): Promise<void> {
    const editing = this.editing;
    if (editing?.kind !== "extras" || this.openingProduct || this.pendingProduct) return;
    this.openingProduct = true;
    this.productPickerError = "";
    this.productReadError = null;
    this.productNeedsVariant = false;
    const current = () => this.isConnected && this.editing === editing;
    try {
      await this.#productEditor.openNew(current);
    } catch (error) {
      if (current()) this.productReadError = { error };
    } finally {
      if (current()) this.openingProduct = false;
    }
  }

  async #reloadProduct(): Promise<void> {
    const id = this.pendingProduct;
    await this.#load();
    if (id !== null && this.pendingProduct === id)
      this.productReadError = this.loadError ?? { error: null };
  }

  async #showProducts(products: Product[]): Promise<void> {
    this.products = products;
    const id = this.pendingProduct;
    const product = id === null ? undefined : products.find((each) => each.id === id);
    if (!product) return;
    await this.updateComplete;
    const form = this.#extraEditor;
    await form?.updateComplete;
    if (!this.isConnected || this.pendingProduct !== id || !form?.open) return;
    this.pendingProduct = null;
    this.productPickerError = "";
    this.productReadError = null;
    this.productNeedsVariant = product.variants.some((variant) => variant.active);
    if (this.productNeedsVariant) form.focusProductPicker();
    else form.addProduct(product.id);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }
  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has("products")) this.#productById = extraProductChoices(this.products);
    if (changed.has("products") || changed.has("extraLists"))
      this.#itemNamesByList = new Map(
        this.extraLists.map((list) => [list.id, this.#joinItemNames(list)]),
      );
    if (
      changed.has("usageError") &&
      this.usageError === null &&
      this.viewing !== null &&
      this.shadowRoot?.activeElement?.hasAttribute("data-first-read-retry")
    )
      this.renderRoot.querySelector<HTMLElement>('[data-test="close-detail"]')?.focus();
  }
  async #load(): Promise<void> {
    this.loadError = null;
    this.#loadFailed = false;
    try {
      await Promise.all([
        this.kind === "extras"
          ? Promise.all([
              this.#queries.watch("listExtraLists", [], (value) => {
                this.extraLists = value;
              }),
              this.#queries.watch("listProducts", [], (products) => this.#showProducts(products)),
            ])
          : this.#queries.watch("listOptionLists", [], (value) => {
              this.optionLists = value;
            }),
        this.#queries.watch("getContentLanguages", [], (value) => {
          this.locales = value;
          setContentLanguages(value);
        }),
      ]);
    } catch (error) {
      this.#loadFailed = true;
      this.loadError = { error };
    } finally {
      this.loading = false;
    }
    this.#restore();
  }
  #restore(): void {
    if (this.#url.read("dashboard") !== this.kind) return;
    const id = this.#url.read("list");
    const usage = this.#url.read("view") === usedBy;
    if (this.viewing && (!usage || this.viewing.id !== id)) this.#closeModal("view");
    if (id === null) {
      this.optionId = null;
      if (this.editing?.value) this.#dismissEditor();
      this.#optionAddress.clear();
      return;
    }
    if (this.loading || this.loadError) return;
    const list = this.#lists(this.kind).find((each) => each.id === id);
    if (usage && list) {
      if (this.editing) this.#dismissEditor();
      if (!this.viewing) this.#openModal("view", this.kind, list);
      return;
    }
    this.optionId = this.#optionAddress.read(id);
    if (this.editing?.value?.id === id) return;
    if (list) this.#edit(this.kind, list);
    else {
      this.#dismissEditor();
      this.unavailableList = true;
      this.#replaceWithList();
    }
  }
  #openList(id: string, view: typeof usedBy | null = null, replace = false): void {
    if (this.#url.read("dashboard") !== this.kind) return;
    void this.#editorHistory.writeStep(
      id,
      { view, [optionEditor]: null },
      { start: true, replace },
    );
    if (!navigationGuardFor(window)) this.#restore();
  }
  #closeUsage(): void {
    if (!this.viewing) return;
    void this.#editorHistory.close(this.viewing.id, ["view", optionEditor]);
    if (!navigationGuardFor(window) && this.#url.read("list") === null) this.#restore();
  }
  #closeEditor(): void {
    const id = this.editing?.value?.id;
    if (
      id === undefined ||
      this.#url.read("dashboard") !== this.kind ||
      this.#url.read("list") !== id
    ) {
      this.#dismissEditor();
      return;
    }
    if (this.#editorHistory.owns(id)) history.back();
    else this.#replaceWithList();
    if (!navigationGuardFor(window)) this.#restore();
  }
  #replaceWithList(): void {
    const guard = navigationGuardFor(window);
    if (guard) {
      const address = new URL(guard.href);
      address.pathname = modifierListPath(this.kind);
      guard.rewrite(address);
    } else this.#url.write({ list: null, view: null, [optionEditor]: null }, true);
  }
  #dismissEditor(): void {
    this.#resetProductEditor();
    this.editing = null;
    this.optionId = null;
  }
  #lists(kind: Kind): ModifierList[] {
    return kind === "extras" ? this.extraLists : this.optionLists;
  }
  #edit(kind: Kind, value: ModifierList | null): void {
    this.#resetProductEditor();
    this.unavailableList = false;
    this.fieldErrors = {};
    this.editing = { kind, value };
  }
  #resetProductEditor(): void {
    this.#productEditor.close();
    this.openingProduct = false;
    this.pendingProduct = null;
    this.productPickerError = "";
    this.productReadError = null;
    this.productNeedsVariant = false;
  }
  #dependantsOf(kind: Kind, id: string): Promise<ExtraListDependants | OptionListDependants> {
    return kind === "extras"
      ? this.api.getExtraListDependants(id)
      : this.api.getOptionListDependants(id);
  }
  #shown(rows: ExtraListDependants | OptionListDependants): ListDependants {
    return { products: rows.products };
  }
  /** How far each modal has been reopened. Only a response minted under the CURRENT count is
   * applied: comparing the open list's id alone cannot tell a superseded fetch from the current one
   * when the SAME list is reopened. */
  #generation: Record<Modal, number> = { view: 0, delete: 0 };
  #setTarget(modal: Modal, target: Target | null): void {
    if (modal === "view") this.viewing = target;
    else this.deleting = target;
  }
  #setDependants(
    modal: Modal,
    rows: ListDependants | null,
    failure: { error: unknown } | null,
  ): void {
    if (modal === "view") {
      this.usage = rows;
      this.usageError = failure;
    } else {
      this.dependants = rows;
      this.dependantsError = failure !== null;
      this.dependantsUnreachable = failure !== null && isUnreachableReadError(failure.error);
    }
  }
  #openModal(modal: Modal, kind: Kind, list: ModifierList): void {
    if (modal === "delete") this.error = null;
    this.#setDependants(modal, null, null);
    this.#setTarget(modal, { kind, id: list.id, name: list.name, active: list.active });
    void this.#loadDependants(modal, kind, list.id, ++this.#generation[modal]);
  }
  #closeModal(modal: Modal): void {
    if (modal === "delete") this.error = null;
    this.#setTarget(modal, null);
    this.#setDependants(modal, null, null);
    this.#generation[modal]++;
  }
  /** A failed fetch keeps its failure rather than empty lists, which would read as "nothing depends
   * on this" and have a manager confirm the cascade blind. */
  async #loadDependants(modal: Modal, kind: Kind, id: string, generation: number): Promise<void> {
    try {
      const rows = await this.#dependantsOf(kind, id);
      if (generation === this.#generation[modal])
        this.#setDependants(modal, this.#shown(rows), null);
    } catch (error) {
      if (generation !== this.#generation[modal]) return;
      this.#setDependants(modal, null, { error });
    }
  }
  /** The extras and options saves' refusals that name an input — `extras.invalid`, `options.invalid`,
   * `extras.product_has_variants` and both `*.translation_required` codes — declare `field`
   * (packages/menu/src/errors.ts). */
  #fieldOf(error: unknown): string {
    const params =
      typeof error === "object" && error !== null && "params" in error ? error.params : null;
    return params &&
      typeof params === "object" &&
      "field" in params &&
      typeof params.field === "string"
      ? params.field
      : "_form";
  }
  async #save(
    kind: Kind,
    event: CustomEvent<{ value: ExtraListInput | OptionListInput; body?: OptionListSaveBody }>,
  ): Promise<void> {
    event.stopPropagation();
    if (this.busy) return;
    const editing = this.editing;
    if (!editing) return;
    this.busy = true;
    this.fieldErrors = {};
    try {
      const value = event.detail.value;
      if (kind === "extras") {
        const input = value as ExtraListInput;
        if (editing.value) await this.api.updateExtraList(editing.value.id, input);
        else await this.api.createExtraList(input);
      } else {
        const input = value as OptionListInput;
        if (editing.value) await this.api.updateOptionList(editing.value.id, event.detail.body!);
        else await this.api.createOptionList(input);
      }
    } catch (error) {
      if (this.editing === editing)
        this.fieldErrors = { [this.#fieldOf(error)]: codeMessage(codeOf(error)) };
      this.busy = false;
      return;
    }
    const savedList = editing.value;
    const openEditor = this.editing;
    if (
      openEditor !== editing &&
      (!savedList || openEditor?.kind !== kind || openEditor.value?.id !== savedList.id)
    ) {
      this.busy = false;
      await this.#load();
      return;
    }
    // The write succeeded, so the editor closes BEFORE the refresh: a failed refresh is a load
    // failure, not a failed save, and a retained create form invites a duplicate submission.
    if (kind === "extras")
      this.shadowRoot!.querySelector("dashboard-extra-list-form")!.closeSaved(
        event.detail.value as ExtraListInput,
      );
    else
      this.shadowRoot!.querySelector("dashboard-option-list-form")!.closeSaved(
        event.detail.value as OptionListInput,
      );
    this.#closeEditor();
    this.busy = false;
    await this.#load();
  }
  async #actOnList(action: "delete" | "disable"): Promise<void> {
    const target = this.deleting;
    if (this.busy || !target || !this.dependants || (action === "disable" && !target.active))
      return;
    this.busy = true;
    this.deleteAction = action;
    this.error = null;
    try {
      if (action === "disable") await this.api.disableModifierList(target.kind, target.id);
      else if (target.kind === "extras") await this.api.deleteExtraList(target.id);
      else await this.api.deleteOptionList(target.id);
    } catch (error) {
      this.error = codeMessage(codeOf(error));
      this.busy = false;
      this.deleteAction = null;
      return;
    }
    this.#closeModal("delete");
    this.busy = false;
    this.deleteAction = null;
    await this.#load();
  }
  /** Built in `willUpdate`, not per read: the joined names feed the items column's cell, search and
   * sort, which run per row on every keystroke. */
  #productById = new Map<string, ExtraProductChoice>();
  #itemNamesByList = new Map<string, string>();
  /** A product the screen no longer holds is skipped: the editor's picker reports a missing one. */
  #joinItemNames(list: ExtraList): string {
    return list.items
      .map((item) => this.#productById.get(item.productId)?.name)
      .filter((name): name is string => name !== undefined)
      .join(", ");
  }
  #itemNames(list: ExtraList): string {
    return this.#itemNamesByList.get(list.id) ?? this.#joinItemNames(list);
  }
  #labelNames(list: OptionList): string {
    return list.labels.map((label) => label.name).join(", ");
  }
  #statusText(kind: Kind, list: ModifierList): string {
    return list.active ? t(`${kind}.active`) : t(`${kind}.disabled`);
  }
  #count(key: "products", count: number): string {
    return count === 1
      ? t(`modifiers.count_${key}_one`)
      : t(`modifiers.count_${key}`).replace("{count}", String(count));
  }
  /** The non-zero counts, products first; empty when nothing carries the list. */
  #usageCounts(list: ModifierList): string[] {
    const counts: string[] = [];
    if (list.usage.products > 0) counts.push(this.#count("products", list.usage.products));
    return counts;
  }
  #usageCell(kind: Kind, list: ModifierList) {
    const counts = this.#usageCounts(list);
    if (counts.length === 0) return t("modifiers.not_used");
    return html`<a
      href=${modifierUsagePath(kind, list.id)}
      data-own-click
      data-test=${`used-by-${kind === "extras" ? "extra" : "option"}-${list.id}`}
      aria-label=${`${this.#usedByHeading(list)}: ${counts.join(" · ")}`}
      part="table-text-link used-by"
      @click=${(event: MouseEvent) => {
        if (leftToBrowser(event)) return;
        event.preventDefault();
        this.#openList(list.id, usedBy);
      }}
      >${counts.join(" · ")}</a
    >`;
  }
  #phoneRow(kind: Kind, list: ModifierList): TablePhoneRow {
    const usage = this.#usageCell(kind, list);
    return {
      title: list.name,
      end: this.#statusText(kind, list),
      detail: phoneRowJoined(
        [
          kind === "extras"
            ? this.#itemNames(list as ExtraList)
            : this.#labelNames(list as OptionList),
          list.usage.products > 0
            ? html`<span part="used-by-line"
                >${phoneRowLabelled(t("modifiers.used_by"), usage)}</span
              >`
            : usage,
        ],
        " · ",
      ),
    };
  }
  #columnLists = new Map<
    Kind,
    { locale: string; names: unknown; list: DataTableColumn<ModifierList>[] }
  >();

  /** Rebuilt when the extras' names change too: the table keeps each row's search text while its
   * rows and columns stay the same, and those names come from the products, not the row. */
  #columns(kind: Kind): DataTableColumn<ModifierList>[] {
    const locale = currentLocale();
    const names = kind === "extras" ? this.#itemNamesByList : null;
    const cached = this.#columnLists.get(kind);
    if (cached?.locale === locale && cached.names === names) return cached.list;
    const list = this.#buildColumns(kind);
    this.#columnLists.set(kind, { locale, names, list });
    return list;
  }

  #buildColumns(kind: Kind): DataTableColumn<ModifierList>[] {
    const detail: DataTableColumn<ModifierList> =
      kind === "extras"
        ? {
            key: "items",
            label: t("extras.items"),
            choosable: "shown",
            searchValue: (list) => this.#itemNames(list as ExtraList),
            sortValue: (list) => this.#itemNames(list as ExtraList),
            cell: (list) => this.#itemNames(list as ExtraList),
          }
        : {
            key: "labels",
            label: t("options.labels"),
            choosable: "shown",
            searchValue: (list) => this.#labelNames(list as OptionList),
            sortValue: (list) => this.#labelNames(list as OptionList),
            cell: (list) => this.#labelNames(list as OptionList),
          };
    const row = kind === "extras" ? "extra" : "option";
    return [
      {
        key: "name",
        label: t("modifiers.name"),
        searchValue: (list) => list.name,
        sortValue: (list) => list.name,
        cell: (list) => list.name,
      },
      detail,
      {
        key: "usedBy",
        label: t("modifiers.used_by"),
        choosable: "shown",
        sortValue: (list) => list.usage.products,
        cell: (list) => this.#usageCell(kind, list),
      },
      {
        key: "status",
        label: t(`${kind}.status`),
        choosable: "shown",
        sortValue: (list) => this.#statusText(kind, list),
        cell: (list) => this.#statusText(kind, list),
        filter: {
          preserveOrder: true, // Active before disabled.
          label: t(`${kind}.status`),
          allLabel: t(`${kind}.filter_status_all`),
          value: (list) => (list.active ? "active" : "inactive"),
          options: [
            { value: "active", label: t(`${kind}.active`) },
            { value: "inactive", label: t(`${kind}.disabled`) },
          ],
        },
      },
      {
        key: "actions",
        label: t("modifiers.actions"),
        pinned: "end",
        cell: (list) =>
          html`<wt-row-actions label=${`${t("modifiers.actions")}: ${list.name}`}
            >${itemEditLink({
              test: `edit-${row}-${list.id}`,
              href: modifierListPath(kind, list.id),
              disabled: false,
              content: t("action.edit_dialog"),
              open: () => this.#openList(list.id),
            })}${rowActionTail(true, [
              html`<wt-button
                icon="menu-delete"
                variant="danger"
                data-test=${`delete-${row}-${list.id}`}
                @click=${() => this.#openModal("delete", kind, list)}
                >${t("action.delete_dialog")}</wt-button
              >`,
            ])}</wt-row-actions
          >`,
      },
    ];
  }
  #nameColumn<T extends Dependant>(): DataTableColumn<T> {
    return {
      key: "name",
      label: t("modifiers.name"),
      cell: (entry) => entry.name,
      searchValue: (entry) => entry.name,
      sortValue: (entry) => entry.name,
    };
  }
  /** An options list is carried by products alone, so its table has no Type column. */
  #renderUsage(viewing: Target) {
    if (this.usageError)
      return html`<div data-test="usage-error">
        ${dashboardReadNotice(
          this.usageError.error,
          () => this.#loadDependants("view", viewing.kind, viewing.id, ++this.#generation.view),
          t("modifiers.usage_error"),
        )}
      </div>`;
    const canEdit = this.canEditProducts;
    const columns = [this.#nameColumn<UsageDependant>()];
    if (canEdit) columns.push(rowLinkColumn(t("action.edit")));
    const rows: UsageDependant[] = (this.usage?.products ?? []).map((entry) => ({
      ...entry,
      type: "product" as const,
    }));
    return html`<wt-data-table
      noMatchesMessage=${tableNoMatches()}
      data-test="list-usage"
      aria-label=${this.#usedByHeading(viewing)}
      searchable
      searchLabel=${t("modifiers.search_products")}
      viewKey=${`waitron.modifiers.${viewing.kind}.usage.table`}
      sortKey="name"
      sortDirection="ascending"
      .loading=${this.usage === null}
      loadingMessage=${t("products.loading")}
      .rows=${rows}
      .columns=${columns}
      .rowHref=${canEdit ? (entry: UsageDependant) => productAddress(entry.id) : undefined}
      .rowClick=${canEdit ? (entry: UsageDependant) => requestProductEdit(this, entry.id) : undefined}
      .rowClickLabel=${(entry: UsageDependant) => `${t("action.edit")}: ${entry.name}`}
      .rowKey=${(entry: UsageDependant) => `${entry.type}:${entry.id}`}
      .emptyMessage=${t("modifiers.no_product_usage")}
    ></wt-data-table>`;
  }
  #usedByHeading(list: { name: string }): string {
    return fill("modifiers.used_by_named", { name: list.name });
  }
  #renderDeleteDialog() {
    const target = this.deleting;
    const impact: DeleteImpact | null =
      target && this.dependants
        ? {
            target: { id: target.id, name: target.name },
            refusals: [],
            ends: [],
            removes: this.dependants.products.map((product) => ({
              key: product.id,
              count: 1,
              targets: [product],
            })),
          }
        : null;
    const copy: DeleteDialogCopy = {
      heading: fill("modifiers.delete_list", { name: target?.name ?? "" }),
      nameInHeading: true,
      refusals: "",
      ends: "",
      removes: t("modifiers.affected_products"),
      cancel: t("action.cancel"),
      confirm: t("action.delete"),
      retry: t("modifiers.delete_retry"),
      loading: t("modifiers.delete_loading"),
      irreversible: t("modifiers.delete_warning_intro"),
      secondary: impact && target?.active ? t("modifiers.disable") : undefined,
      refusal: ({ code }) => codeMessage(code),
      item: ({ targets }) => targets[0]!.name,
    };
    return html`<wt-delete-dialog
      .open=${target !== null}
      .impact=${impact}
      .loading=${target !== null && impact === null && !this.dependantsError}
      .submitting=${this.deleteAction === "delete"}
      .submittingSecondary=${this.deleteAction === "disable"}
      .readError=${this.dependantsError ? (this.dependantsUnreachable ? readStateCopy(currentLocale()).unreachable : t("action.delete_preview_error")) : ""}
      .readUnreachable=${this.dependantsUnreachable}
      .actionError=${this.error ?? ""}
      .copy=${copy}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (!this.busy) this.#closeModal("delete");
      }}
      @wt-delete-confirm=${() => void this.#actOnList("delete")}
      @wt-delete-secondary=${() => void this.#actOnList("disable")}
      @wt-delete-retry=${() => {
        if (!target) return;
        this.dependantsError = false;
        void this.#loadDependants("delete", target.kind, target.id, ++this.#generation.delete);
      }}
    ></wt-delete-dialog>`;
  }
  #renderAdd(kind: Kind) {
    const row = kind === "extras" ? "extra" : "option";
    return html`<wt-button
      data-test=${`add-${row}-list`}
      variant=${this.locales ? "primary" : "secondary"}
      .disabled=${this.loading || !this.locales}
      @click=${() => this.#edit(kind, null)}
      >${t(`${kind}.add`)}</wt-button
    >`;
  }
  #renderTable(kind: Kind) {
    const row = kind === "extras" ? "extra" : "option";
    return html`<wt-data-table
      .loading=${this.loading}
      loadingMessage=${t(`${kind}.loading`)}
      noMatchesMessage=${tableNoMatches()}
      filterSearchPlaceholder=${t("categories.combobox_search")}
      filterNoResultsLabel=${t("categories.combobox_no_results")}
      data-test=${`${row}-lists`}
      aria-label=${t(`${kind}.title`)}
      searchable
      searchLabel=${t(`${kind}.search`)}
      viewKey=${`waitron.modifiers.${kind}.table`}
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
      .rows=${this.#lists(kind)}
      .columns=${this.#columns(kind)}
      .phoneRow=${(list: ModifierList) => this.#phoneRow(kind, list)}
      .rowKey=${(list: ModifierList) => list.id}
      .rowHref=${(list: ModifierList) => modifierListPath(kind, list.id)}
      .rowClick=${(list: ModifierList) => this.#openList(list.id)}
      .rowClickLabel=${(list: ModifierList) => `${t("action.edit")}: ${list.name}`}
      .emptyMessage=${t(`${kind}.empty`)}
      >${this.#listRefusals.render(
        this.unavailableList ? t(`${kind}.address_unavailable`) : null,
        t("action.close"),
        "row-refusal",
      )}</wt-data-table
    >`;
  }
  override render() {
    const editing = this.editing;
    const viewing = this.#viewedList();
    const canEdit = this.locales !== null && !this.loadError;
    const kind = this.kind;
    const other = kind === "extras" ? "options" : "extras";
    return html`<div class="heading">
        <div class="title">
          <h1>${t(`${kind}.title`)}</h1>
          <wt-help-tooltip
            mode="help-mode"
            aria-label=${t(`${kind}.help_label`)}
            guide-href=${guideHref("modifiers.kinds")}
            guide-label=${t("help.guide_link")}
            >${t(`${kind}.help`)}</wt-help-tooltip
          >
        </div>
        ${this.loadError ? nothing : this.#renderAdd(kind)}
      </div>
      <p class="description">
        ${t(`${kind}.description`)} <a href=${`/${other}`}>${t(`${other}.title`)}</a>.
      </p>
      ${
        this.loadError && this.productReadError !== this.loadError
          ? html`<div data-test="load-error">
              ${dashboardReadNotice(this.loadError.error, () => this.#load(), t(`${kind}.load_error`))}
            </div>`
          : nothing
      }
      ${this.loadError ? nothing : this.#renderTable(kind)}
      <dashboard-extra-list-form
        .open=${editing?.kind === "extras"}
        .value=${editing?.kind === "extras" ? (editing.value as ExtraList | null) : null}
        .busy=${this.busy}
        .products=${this.products}
        .canCreateProduct=${editing?.kind === "extras"}
        .creatingProduct=${this.openingProduct || this.pendingProduct !== null}
        .productPickerError=${this.productPickerError}
        .productPickerHint=${this.productNeedsVariant ? t("extras.new_product_variant") : ""}
        .productReadError=${this.productReadError}
        .retryProducts=${() => (this.pendingProduct === null ? this.#openNewProduct() : this.#reloadProduct())}
        .languages=${this.locales ?? { defaultLanguage: "en", languages: ["en"] }}
        .fieldErrors=${this.fieldErrors}
        @new-product=${() => void this.#openNewProduct()}
        @product-picked=${() => {
          if (this.pendingProduct === null) {
            this.productPickerError = "";
            this.productReadError = null;
          }
          this.productNeedsVariant = false;
        }}
        @wt-submit=${(event: CustomEvent<{ value: ExtraListInput }>) =>
          void this.#save("extras", event)}
        @wt-cancel=${(event: Event) => {
          event.stopPropagation();
          if (!this.busy) this.#closeEditor();
        }}
      ></dashboard-extra-list-form>
      ${this.#productEditor.render(editing?.kind === "extras")}
      <dashboard-option-list-form
        .open=${editing?.kind === "options"}
        .optionAddress=${this.#optionAddress}
        .optionId=${this.optionId}
        .value=${editing?.kind === "options" ? (editing.value as OptionList | null) : null}
        .busy=${this.busy}
        .languages=${this.locales ?? { defaultLanguage: "en", languages: ["en"] }}
        .fieldErrors=${this.fieldErrors}
        @wt-submit=${(event: CustomEvent<{ value: OptionListInput; body: OptionListSaveBody }>) =>
          void this.#save("options", event)}
        @wt-cancel=${(event: Event) => {
          event.stopPropagation();
          if (!this.busy) this.#closeEditor();
        }}
      ></dashboard-option-list-form>
      ${this.#renderDeleteDialog()}
      <wt-modal
        size="compact"
        data-test="detail-modal"
        .open=${this.viewing !== null}
        heading=${this.viewing ? this.#usedByHeading(this.viewing) : ""}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          this.#closeUsage();
        }}
        >${this.viewing ? this.#renderUsage(this.viewing) : nothing}<wt-form-actions slot="footer"
          ><wt-button
            slot="cancel"
            data-test="close-detail"
            variant="secondary"
            @click=${() => this.#closeUsage()}
            >${t("action.close")}</wt-button
          ><wt-button
            data-test="detail-edit"
            variant=${canEdit ? "primary" : "secondary"}
            .disabled=${!canEdit}
            data-own-click
            .href=${viewing ? modifierListPath(viewing.kind, viewing.id) : undefined}
            @click=${(event: MouseEvent) => {
              if (leftToBrowser(event)) return;
              event.preventDefault();
              this.#editViewed();
            }}
            >${t("modifiers.edit_list")}</wt-button
          ></wt-form-actions
        ></wt-modal
      >`;
  }
  /** Re-reads the list from the loaded rows, so an edit started after a background refresh edits what
   * the screen holds now rather than the snapshot the modal opened on. */
  #viewedList(): Target | null {
    const viewing = this.viewing;
    return viewing && this.#lists(viewing.kind).some((each) => each.id === viewing.id)
      ? viewing
      : null;
  }

  #editViewed(): void {
    const list = this.#viewedList();
    if (list) this.#openList(list.id, null, true);
    else this.#closeUsage();
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-modifiers-screen": ModifiersScreen;
  }
}
