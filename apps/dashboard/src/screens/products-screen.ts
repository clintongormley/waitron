import { ItemAddress } from "@waitron/ui/src/item-address.js";
import { conjunctionList } from "../i18n/list.js";
import { goToLabel } from "../widgets/alert-format.js";
import { menuReviewPath } from "./configuration-export.js";
import "@waitron/ui/src/components/wt-banner.js";
import type { MenuSettingsAnswer, MenuSummary } from "../api/menu-api.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { customElement, property, state } from "lit/decorators.js";
import type { ContentLanguages } from "@waitron/shared";
import type { RoutingModel } from "@waitron/venue-service/routing";
import {
  baseStyles,
  navigationGuardFor,
  pageTitleStyles,
  pressLinkOnSpace,
  setContentLanguages,
  UrlStateController,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import { DashboardQueries } from "../api/query-controller.js";
import type { DashboardApi, ExtraList, OptionList, Product } from "../api/client.js";
import type { Course } from "../api/kitchen-api.js";
import type { CategorySummary, Unit } from "../api/catalog-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import { dashboardPath, productAddress } from "../navigation.js";
import {
  knowsEditorProduct,
  ProductEditorDialog,
  productSaveRefusalText,
  type ProductEditorChoices,
} from "../widgets/product-editor-dialog.js";
import {
  placementMenus,
  type PlacementFailure,
  type PlacementMenu,
} from "../widgets/add-to-menus.js";
import "../widgets/product-browser.js";
import { productsAddAction, productsAddActionStyles } from "./products-add-action.js";
import { ProductsEditorHistory, type ProductsEditorAddress } from "./products-editor-history.js";
import { ProductVariantAddress, variantNavigationScopes } from "./product-variant-address.js";
import { offMenusSentence } from "../widgets/off-menus.js";
import {
  deleteExtraListWarning,
  deleteExtraListWarningStyles,
} from "../widgets/delete-extra-lists.js";
import { refusalText } from "../widgets/delete-refusal.js";
import { productsWithAvailability } from "../widgets/product-tree-availability.js";
import {
  dashboardReadError,
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { dashboardQuery, type DashboardQueryName } from "../api/live-queries.js";
import { titleRowStyles } from "../widgets/title-row.js";

type Choice = "unit" | "extras" | "options" | "courses";

function restartSharedLanguagesRead(api: DashboardApi): Promise<void> {
  api.liveData?.invalidate(dashboardQuery(api, "getContentLanguages", []).dependencies);
  // Start the scheduled read before a new watch can reuse the shell's failed snapshot.
  return Promise.resolve();
}

@customElement("dashboard-products-screen")
export class ProductsScreen extends LitElement {
  static override styles = [
    baseStyles,
    dashboardReadNoticeStyles,
    deleteExtraListWarningStyles,
    pageTitleStyles,
    titleRowStyles,
    productsAddActionStyles,
    css`
      .unpublished-menus {
        margin-bottom: var(--wt-space-4);
        border-radius: var(--wt-radius-md);
        overflow-wrap: anywhere;
      }
      .unpublished-menus [slot="message"] {
        font-weight: var(--wt-font-weight-normal);
      }
      :host {
        display: block;
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  /** Whether the person holds `report.export`. */
  @property({ attribute: false }) canExport = false;
  @state() private menus: MenuSummary[] = [];
  @state() private statuses: Awaited<ReturnType<DashboardApi["getMenuStatuses"]>> = {};
  readonly #menuQueries = new DashboardQueries(
    this,
    () => this.api,
    () => this.requestUpdate(),
  );
  @state() private menuSettings: MenuSettingsAnswer | null = null;
  @state() private contentLanguages: ContentLanguages | null = null;
  @state() private categories: CategorySummary[] = [];
  @state() private units: Unit[] = [];
  @state() private extraLists: ExtraList[] = [];
  @state() private optionLists: OptionList[] = [];
  @state() private products: Product[] = [];
  @state() private productsLoaded = false;
  @state() private initialLoadError: { error: unknown } | null = null;
  @state() private productsReadError: { error: unknown } | null = null;
  @state() private categoriesReadError: { error: unknown } | null = null;
  @state() private retrying: "table" | "with-routing" | null = null;
  @state() private routing: RoutingModel | null = null;
  @state() private routingError: { error: unknown } | null = null;
  @state() private courses: Course[] = [];
  @state() private deleting = false;
  private get busy(): boolean {
    return this.deleting || this.#editor.busy;
  }
  @state() private categoryId: string | null = null;
  @state() private failedEdit: { error: unknown; retry: () => Promise<void> } | null = null;
  @state() private deleteOpen = false;
  @state() private deletingProduct: { id: string; name: string; isVariant: boolean } | null = null;
  @state() private deleteErrorKey: string | null = null;
  @state() private deleteErrorParams: unknown = null;
  /** Undefined while checking, null if the count could not be read. */
  @state() private deletingMenus: number | null | undefined;
  #deletingRead = 0;
  /** The product just created, while the Add to menus step that follows its create is open. */
  @state() private placing: { id: string; name: string } | null = null;
  @state() private placementMenus: PlacementMenu[] | null = null;
  @state() private placementLoadError: { error: unknown } | null = null;
  @state() private placementFailures: PlacementFailure[] = [];
  @state() private placementBusy = false;
  #restoreAddFocus: (() => void) | null = null;
  #linkedEditor: ProductsEditorAddress | null = null;
  #loading = false;
  readonly #resumeInitialLoad = (): void => {
    if (!this.productsLoaded && this.initialLoadError !== null) void this.#load();
  };
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    () => this.requestUpdate(),
    this.#resumeInitialLoad,
  );
  readonly #categoriesQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.categoriesReadError = { error };
    },
    this.#resumeInitialLoad,
  );
  readonly #productsQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.productsReadError = { error };
    },
    () => {
      if (this.productsLoaded) void this.#openLinkedEditor();
      else this.#resumeInitialLoad();
    },
  );
  readonly #routingQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.routing = null;
      this.routingError = codeOf(error) === "authorization.not_permitted" ? null : { error };
    },
  );
  // A re-read that fails after the step's first load keeps the menus it already shows.
  readonly #placementQueries = new DashboardQueries(
    this,
    () => this.api,
    () => undefined,
    () => {
      this.placementLoadError = null;
    },
  );
  readonly #url = new UrlStateController(
    this,
    () => {
      if (this.#url.read("dashboard") !== "products") return;
      this.categoryId = this.#url.read("category");
      if (this.#url.read("product") === null) this.#variants.clear();
      this.requestUpdate();
      const address = this.#history.accept(this.#editor.open);
      if (address === undefined) return;
      if (this.#editor.open || this.#editor.reading) this.#editor.close();
      this.failedEdit = null;
      this.#linkedEditor = address;
      void this.#openLinkedEditor();
    },
    dashboardPath,
  );
  readonly #rename = new ItemAddress(this.#url, "products", "rename-folder");
  readonly #color = new ItemAddress(this.#url, "products", "folder-color");
  #checkedColorId: string | null = null;
  #readyId(address: ItemAddress) {
    return this.productsLoaded &&
      this.#url.read("product") === null &&
      this.#url.read("editor") !== "new"
      ? address.id
      : null;
  }

  override updated(): void {
    this.#clearIfGone(this.#rename);
    // Checked only as the address opens: clearing it under an open window would ask about its draft.
    const colorId = this.#readyId(this.#color);
    if (colorId === this.#checkedColorId) return;
    this.#checkedColorId = colorId;
    this.#clearIfGone(this.#color);
  }

  #clearIfGone(address: ItemAddress): void {
    const id = this.#readyId(address);
    if (id === null || this.categories.some((category) => category.id === id)) return;
    address.clear(id);
    this.#showError("category.not_found");
  }

  #clearRename(): void {
    const id = this.#rename.id;
    if (id !== null) this.#rename.clear(id);
  }

  readonly #history = new ProductsEditorHistory(this.#url);
  readonly #variants = new ProductVariantAddress(this.#url, "product");

  navigationScopes(destination: URL): readonly object[] | undefined {
    return variantNavigationScopes(destination, this.renderRoot);
  }
  readonly #editor = new ProductEditorDialog(this, {
    reloadProducts: () => this.#watchProducts(),
    api: () => this.api,
    variantAddress: () => this.#variants,
    variantLink: (_parent, id, action) =>
      action === "open" ? productAddress(id, this.categoryId) : null,
    canExport: () => this.canExport,
    choices: () => this.#editorChoices(),
    clearError: () => {
      this.failedEdit = null;
      this.#showError(null);
    },
    readError: (error, retry) => {
      if (retry) this.failedEdit = { error, retry };
      else if (this.failedChoice?.error !== error) this.#showError(codeOf(error));
    },
    unavailableFromAddress: (code) => this.#linkedProductUnavailable(code),
    lateRefused: (_product, error) => this.#showSaveRefusal(error),
    opened: (productId, field) => this.#pushEditor({ productId, field }),
    closed: () => {
      this.#linkedEditor = null;
      this.#history.close();
    },
    afterClose: () => {
      if (this.placing === null) this.#refocusAdd();
    },
    saved: async (saved, created, current) => {
      if (created && current()) void this.#openPlacement(saved);
      const refreshed = await this.#reloadProducts();
      await this.updateComplete;
      if (current()) await this.#browser()?.showSavedProduct(refreshed ? saved.id : null, created);
    },
    changeChoices: (kind) => this.#refreshChoice(kind),
  });

  @state() private failedChoice: { error: unknown; kind: Choice } | null = null;

  async #refreshChoice(kind: Choice): Promise<void> {
    try {
      if (kind === "unit") {
        const units = await this.api.background.listUnits();
        this.units = units;
      } else if (kind === "extras") {
        const lists = await this.api.background.listExtraLists();
        this.extraLists = lists;
      } else if (kind === "options") {
        const lists = await this.api.background.listOptionLists();
        this.optionLists = lists;
      } else {
        const courses = await this.api.background.listCourses();
        this.courses = courses;
      }
      if (this.failedChoice?.kind === kind) this.failedChoice = null;
    } catch (error) {
      this.failedChoice = { kind, error };
      throw error;
    }
  }

  #showSaveRefusal(error: unknown): void {
    this.#showError(codeOf(error), (error as { params?: unknown }).params);
  }

  #editorChoices(): ProductEditorChoices {
    return {
      contentLanguages: this.contentLanguages,
      menuSettings: this.menuSettings,
      products: this.products,
      categories: this.categories,
      units: this.units,
      courses: this.courses,
      extraLists: this.extraLists,
      optionLists: this.optionLists,
    };
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#showError(null);
    void this.#load();
    void Promise.allSettled([
      this.#menuQueries.watch(
        "listMenus",
        [],
        (value) => {
          this.menus = value;
        },
        { passive: true },
      ),
      this.#menuQueries.watch(
        "getMenuStatuses",
        [],
        (value) => {
          this.statuses = value;
        },
        { passive: true },
      ),
    ]);
  }

  #unpublishedMenus() {
    if (this.#menuQueries.anyFailure) return nothing;
    const changed = this.menus.filter(
      (menu) =>
        menu.active && menu.kind !== "set_menu" && this.statuses[menu.id]?.state === "changed",
    );
    const [first, second] = changed;
    if (!first) return nothing;
    const message = !second
      ? fill("products.changed_menu", { name: first.name })
      : changed.length === 2
        ? fill("products.changed_pair", { names: conjunctionList([first.name, second.name]) })
        : fill("products.changed_many", { count: String(changed.length) });
    return html`<wt-banner
      class="unpublished-menus"
      tone="warning"
      action-variant="secondary"
      .actionLabel=${second ? goToLabel("menus") : t("menus.review_publish")}
      .actionHref=${second ? "/menus" : menuReviewPath(first.id)}
      @keydown=${pressLinkOnSpace}
      ><span slot="message">${message}</span></wt-banner
    >`;
  }

  async #load(): Promise<void> {
    if (this.#loading) return;
    this.#loading = true;
    try {
      await Promise.all([
        ...this.#watchChoices("all"),
        this.#watchCategories(),
        this.#watchRouting(),
        this.#watchProducts(),
      ]);
      this.productsLoaded = true;
      this.initialLoadError = null;
      await this.#openLinkedEditor();
    } catch (error) {
      if (!this.productsLoaded) this.initialLoadError = { error };
    } finally {
      this.#loading = false;
    }
  }

  #watchChoices(which: "all" | "failed") {
    const wants = (name: DashboardQueryName) => which === "all" || this.#queries.failing(name);
    return [
      wants("getMenuSettings") &&
        this.#queries.watch("getMenuSettings", [], (value) => {
          this.menuSettings = value;
        }),
      wants("getContentLanguages") &&
        this.#queries.watch("getContentLanguages", [], (value) => {
          this.contentLanguages = value;
          setContentLanguages(value);
        }),
      wants("listUnits") &&
        this.#queries.watch("listUnits", [], (value) => {
          this.units = value;
        }),
      wants("listExtraLists") &&
        this.#queries.watch("listExtraLists", [], (value) => {
          this.extraLists = value;
        }),
      wants("listOptionLists") &&
        this.#queries.watch("listOptionLists", [], (value) => {
          this.optionLists = value;
        }),
      wants("listCourses") &&
        this.#queries.watch("listCourses", [], (value) => {
          this.courses = value;
        }),
    ];
  }

  #watchCategories(): Promise<void> {
    return this.#categoriesQueries.watch("listCategories", [], (value) => {
      this.categories = value;
    });
  }

  #watchRouting(): Promise<void> {
    return this.#routingQueries
      .watch("getFolderRouting", [], (value) => {
        this.routing = value;
        this.routingError = null;
      })
      .catch(() => undefined);
  }

  #tableReadError(): { error: unknown } | null {
    if (this.#productsQueries.failing("listProducts")) return this.productsReadError;
    if (this.#categoriesQueries.failing("listCategories")) return this.categoriesReadError;
    return this.productsLoaded ? null : this.initialLoadError;
  }

  async #retryTable(retryRouting: boolean, table: boolean, related: boolean): Promise<void> {
    if (this.retrying) return;
    this.retrying = retryRouting ? "with-routing" : "table";
    try {
      if (!this.productsLoaded) {
        if (this.#queries.failing("getContentLanguages"))
          await restartSharedLanguagesRead(this.api);
        await this.#load();
      } else {
        if (related && this.#queries.failing("getContentLanguages"))
          await restartSharedLanguagesRead(this.api);
        await Promise.allSettled([
          table && this.#productsQueries.failing("listProducts") && this.#reloadProducts(),
          table && this.#categoriesQueries.failing("listCategories") && this.#watchCategories(),
          retryRouting && this.#watchRouting(),
          ...(related ? this.#watchChoices("failed") : []),
          related && this.failedEdit?.retry(),
          related && this.failedChoice && this.#refreshChoice(this.failedChoice.kind),
        ]);
      }
    } finally {
      this.retrying = null;
    }
  }

  #showError(code: string | null, params?: unknown): void {
    this.#browser()?.showPageRefusal(code ? productSaveRefusalText(code, params) : null);
  }

  #relatedFailure() {
    if (!this.productsLoaded) return;
    if (this.failedEdit)
      return { error: this.failedEdit.error, subject: t("products.edit_load_error") };
    for (const [name, key, kind] of [
      ["getMenuSettings", "products.settings_load_error"],
      ["getContentLanguages", "content_languages.load_error"],
      ["listUnits", "units.load_error", "unit"],
      ["listExtraLists", "extras.load_error", "extras"],
      ["listOptionLists", "options.load_error", "options"],
      ["listCourses", "courses.load_error", "courses"],
    ] as const) {
      if (kind && this.failedChoice?.kind === kind)
        return { error: this.failedChoice.error, subject: t(key) };
      const failure = this.#queries.failure(name);
      if (failure) return { ...failure, subject: t(key) };
    }
  }

  #watchProducts(): Promise<void> {
    return this.#productsQueries.watch("listProducts", [], (products) => {
      this.products = products;
    });
  }

  async #reloadProducts(): Promise<boolean> {
    try {
      await this.#watchProducts();
    } catch {
      return false;
    }
    await this.#openLinkedEditor();
    return true;
  }

  async #openLinkedEditor(): Promise<void> {
    const address = this.#linkedEditor;
    if (!this.productsLoaded || address === null) return;
    const { productId, field } = address;
    if (productId === null) {
      if (this.menuSettings === null) return;
      this.#linkedEditor = null;
      if (this.units.length && this.contentLanguages?.languages.length) this.#editor.openNew(null);
      else this.#history.close();
    } else {
      this.#linkedEditor = null;
      if (knowsEditorProduct(this.products, productId))
        await this.#editor.openExisting(productId, field, { fromAddress: true });
      else this.#linkedProductUnavailable("product.not_found");
    }
  }

  #linkedProductUnavailable(code: string): void {
    this.#showError(code);
    this.#history.close({ replace: true });
  }

  #pushEditor(address: ProductsEditorAddress): void {
    // A blur save can finish after the editor opens. Back must return to the list.
    this.#clearRename();
    this.#history.push(address);
  }

  #addProduct(categoryId: string | null): void {
    this.#linkedEditor = null;
    this.#editor.openNew(categoryId);
    this.#pushEditor({ productId: null });
  }

  #openDelete(productId: string): void {
    const product = this.products.find(({ id }) => id === productId);
    const variant = this.products
      .flatMap(({ variants }) => variants)
      .find(({ id }) => id === productId);
    const found = product ?? variant;
    this.deletingProduct = found
      ? { id: found.id, name: found.name, isVariant: product === undefined }
      : null;
    this.deleteOpen = found !== undefined;
    this.deleteErrorKey = null;
    this.deleteErrorParams = null;
    this.#showError(null);
    if (found) void this.#readDeletingMenus(found.id);
  }

  async #readDeletingMenus(productId: string): Promise<void> {
    const read = ++this.#deletingRead;
    this.deletingMenus = undefined;
    let menus: number | null = null;
    try {
      menus = await (this.api.background ?? this.api).countProductMenus([productId], "delete");
    } catch (error) {
      if (read === this.#deletingRead && codeOf(error) === "product.on_live_menu") {
        this.deleteErrorKey = "product.on_live_menu";
        this.deleteErrorParams = (error as { params?: unknown }).params;
      }
    }
    if (read === this.#deletingRead) this.deletingMenus = menus;
  }

  #closeDelete(): void {
    this.deleteOpen = false;
    this.deleteErrorKey = null;
    this.deleteErrorParams = null;
  }

  get #liveMenuBlocksDelete(): boolean {
    return this.deleteErrorKey === "product.on_live_menu";
  }

  async #deleteProduct(): Promise<void> {
    const product = this.deletingProduct;
    if (!this.deleteOpen || !product || this.busy || this.#liveMenuBlocksDelete) return;
    this.deleting = true;
    this.#showError(null);
    this.deleteErrorKey = null;
    this.deleteErrorParams = null;
    try {
      const value = await this.api.getProductEditor(product.id);
      await this.api.updateProductEditor(product.id, { ...value, active: false });
    } catch (error) {
      this.deleteErrorKey = codeOf(error);
      this.deleteErrorParams = (error as { params?: unknown }).params;
      this.deleting = false;
      return;
    }
    this.#closeDelete();
    await this.#reloadProducts();
    this.deleting = false;
  }

  #renderDelete() {
    const target = this.deletingProduct;
    if (!target) return nothing;
    const loading = this.deletingMenus === undefined;
    return html`<wt-delete-dialog
      data-test="delete-dialog"
      .open=${this.deleteOpen}
      .loading=${loading}
      .impact=${loading ? null : { target, refusals: [], ends: [], removes: [] }}
      .copy=${{
        heading: fill(target.isVariant ? "product.delete_variant_named" : "product.delete_named", {
          name: target.name,
        }),
        summary: () => ({
          sentence: "",
          ends: [
            t(target.isVariant ? "product.delete_variant_warning" : "product.delete_warning"),
            t(
              target.isVariant
                ? "product.delete_keeps_sales"
                : "product.delete_keeps_sales_and_name",
            ),
            offMenusSentence("product.off_menus", this.deletingMenus ?? null),
          ].filter((line) => line && !this.#liveMenuBlocksDelete),
          irreversible: this.#liveMenuBlocksDelete
            ? undefined
            : t("folders.delete_contents_warning"),
        }),
        refusals: "",
        ends: t("product.delete_changes"),
        cancel: t("action.cancel"),
        confirm: t("action.delete"),
        retry: "",
        loading: t("menus.status_loading"),
        refusal: () => "",
      }}
      .submitting=${this.busy}
      .confirmDisabled=${this.#liveMenuBlocksDelete}
      .actionError=${this.deleteErrorKey ? refusalText(this.deleteErrorKey, this.deleteErrorParams) : ""}
      @wt-delete-confirm=${() => void this.#deleteProduct()}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (!this.busy) this.#closeDelete();
      }}
      >${loading || this.#liveMenuBlocksDelete ? nothing : deleteExtraListWarning(this.products, [target.id], this.extraLists)}</wt-delete-dialog
    >`;
  }

  async #openPlacement(product: { id: string; name: string }): Promise<void> {
    const placing = { id: product.id, name: product.name };
    this.placing = placing;
    this.placementMenus = null;
    this.placementLoadError = null;
    this.placementFailures = [];
    try {
      await this.#placementQueries.watch("getMenuStructures", [], (rows) => {
        if (this.placing === placing)
          this.placementMenus = placementMenus(
            rows.map((row) => row.menu),
            rows.map((row) => row.structure),
          );
      });
    } catch (error) {
      if (this.placing === placing) this.placementLoadError = { error };
    }
  }

  /** One request per section, so a section that refuses leaves the others' additions in place. */
  async #place(event: CustomEvent<{ sectionIds: string[] }>): Promise<void> {
    event.stopPropagation();
    const placing = this.placing;
    if (placing === null || this.placementBusy) return;
    this.placementBusy = true;
    this.placementFailures = [];
    const { sectionIds } = event.detail;
    const settled = await Promise.allSettled(
      sectionIds.map((sectionId) => this.api.addSectionProducts(sectionId, [placing.id])),
    );
    const failures = settled.flatMap((result, index): PlacementFailure[] =>
      result.status === "rejected"
        ? [{ sectionId: sectionIds[index]!, reason: codeMessage(codeOf(result.reason)) }]
        : [],
    );
    this.placementBusy = false;
    if (this.placing !== placing) return;
    this.shadowRoot!.querySelector("dashboard-add-to-menus")!.commitAdded(
      sectionIds.filter((_id, index) => settled[index]!.status === "fulfilled"),
    );
    if (failures.length) this.placementFailures = failures;
    else this.#closePlacement();
  }

  blocksNavigation(): true | undefined {
    return this.#browser()?.colorBusy || undefined;
  }

  #browser() {
    return this.shadowRoot?.querySelector("dashboard-product-browser") ?? null;
  }

  #refocusAdd(): void {
    const restore = this.#restoreAddFocus;
    this.#restoreAddFocus = null;
    restore?.();
  }

  readonly #addFromHeading = (): void => {
    this.#restoreAddFocus = () =>
      this.renderRoot.querySelector<HTMLElement>('.heading [data-test="add-product"]')?.focus();
    this.#addProduct(null);
  };

  #closePlacement(): void {
    this.placing = null;
    this.placementMenus = null;
    this.placementLoadError = null;
    this.placementFailures = [];
    this.#placementQueries.release("getMenuStructures");
  }

  override update(changed: PropertyValues): void {
    const focus = deepActiveElement()?.getRootNode();
    const leavingRetry =
      focus instanceof ShadowRoot &&
      composedContains(this, focus.host) &&
      !this.#editor.open &&
      focus.host.hasAttribute("data-first-read-retry") &&
      (focus.host.closest('[data-test="routing-unavailable"]')
        ? this.routingError === null
        : focus.host.getRootNode() === this.renderRoot && this.productsLoaded
          ? !this.#relatedFailure()
          : this.#tableReadError() === null);
    super.update(changed);
    if (leavingRetry) this.renderRoot.querySelector("h1")?.focus();
  }

  override render() {
    const readError = this.#tableReadError();
    const tableHidden = !this.productsLoaded;
    const related = this.#relatedFailure();
    const tableOffline = readError && isUnreachableReadError(readError.error);
    const relatedOffline = related && isUnreachableReadError(related.error);
    const routingOffline = this.routingError && isUnreachableReadError(this.routingError.error);
    const retryTogether = routingOffline && (tableOffline || relatedOffline);
    const retry = () =>
      this.#retryTable(
        !!(tableOffline && routingOffline),
        true,
        !!(tableOffline && relatedOffline),
      );
    const relatedNotice =
      related && !(tableOffline && relatedOffline)
        ? dashboardReadNotice(
            related.error,
            () => this.#retryTable(!!(relatedOffline && routingOffline), false, true),
            related.subject,
            this.retrying !== null,
          )
        : nothing;
    const editorWarning =
      readError && (!relatedOffline || tableOffline)
        ? dashboardReadNotice(
            readError.error,
            retry,
            t("products.load_error"),
            this.retrying !== null,
          )
        : relatedNotice;
    const locales = this.contentLanguages?.languages ?? [];
    const readyToAdd = this.productsLoaded && this.menuSettings !== null;
    const hasUnits = this.units.length > 0;
    const hasLanguages = locales.length > 0;
    return html`
      <div class="heading">
        <h1 tabindex="-1">${t("nav.products")}</h1>
        ${productsAddAction(readyToAdd, hasLanguages, hasUnits, this.#addFromHeading)}
      </div>
      ${
        tableHidden && readError !== null
          ? dashboardReadNotice(
              readError.error,
              retry,
              t("products.load_error"),
              this.retrying !== null,
            )
          : nothing
      }
      ${tableHidden ? nothing : this.#unpublishedMenus()}
      <dashboard-product-browser
        .tableHidden=${tableHidden}
        .tableLoading=${tableHidden && readError === null}
        .tableReadError=${tableHidden || readError === null ? undefined : { ...dashboardReadError(readError.error, t("products.load_error")), retry }}
        .api=${this.api}
        .renameId=${this.#readyId(this.#rename)}
        .changeRename=${(id: string, open: boolean) => {
          if (open) this.#url.write({ "rename-folder": id }, true);
          else this.#rename.clear(id);
        }}
        .colorId=${this.#readyId(this.#color)}
        .changeColor=${(id: string, open: boolean) => {
          if (!open) {
            // A Back the guard is holding leaves this address itself; closing it asks for a second Back.
            if (!navigationGuardFor(window)?.hasPendingNavigation) void this.#color.close(id);
            return;
          }
          this.#clearRename();
          void this.#color.open(id);
        }}
        .categoryId=${this.categoryId}
        @open-category=${(event: CustomEvent<{ categoryId: string | null }>) => {
          event.stopPropagation();
          this.categoryId = event.detail.categoryId;
          this.#url.write({ category: this.categoryId }, true);
        }}
        .products=${this.products}
        .availabilitySaved=${(ids: readonly string[], available: boolean) => {
          this.products = productsWithAvailability(this.products, ids, available);
          void this.#reloadProducts();
        }}
        .courses=${this.courses}
        .routing=${this.routing}
        .routingError=${retryTogether || this.retrying === "with-routing" ? null : this.routingError}
        .retryRouting=${() => this.#watchRouting()}
        .categories=${this.categories}
        .extraLists=${this.extraLists}
        .optionLists=${this.optionLists}
        .canAddProduct=${readyToAdd && hasLanguages && hasUnits}
        .defaultColor=${this.menuSettings?.defaultColor ?? null}
        .takeawayVat=${this.menuSettings?.takeawayVat ?? false}
        .vatRates=${this.menuSettings?.vatRates ?? []}
        .takeawayVatToday=${this.menuSettings?.takeawayVatToday ?? null}
        .canExport=${this.canExport}
        @add-product=${(event: CustomEvent<{ categoryId: string | null }>) => {
          event.stopPropagation();
          const { categoryId } = event.detail;
          this.#restoreAddFocus = () => this.#browser()?.focusRowMenu(categoryId);
          this.#addProduct(categoryId);
        }}
        @edit-product=${(event: CustomEvent<{ productId: string; field?: string }>) => {
          event.stopPropagation();
          this.#linkedEditor = null;
          void this.#editor.openExisting(event.detail.productId, event.detail.field);
        }}
        @delete-product=${(event: CustomEvent<{ productId: string }>) => {
          event.stopPropagation();
          this.#openDelete(event.detail.productId);
        }}
      >
        <div slot="toolbar-bottom">${relatedNotice}</div>
      </dashboard-product-browser>
      ${this.#editor.render(this.#editorChoices(), this.busy, editorWarning)}
      <dashboard-add-to-menus
        @wt-close=${() => this.#refocusAdd()}
        .open=${this.placing !== null}
        .busy=${this.placementBusy}
        productName=${this.placing?.name ?? ""}
        .menus=${this.placementMenus}
        .loadError=${this.placementLoadError}
        .retryLoad=${async () => {
          if (this.placing) await this.#openPlacement(this.placing);
        }}
        .failures=${this.placementFailures}
        @wt-submit=${(event: CustomEvent<{ sectionIds: string[] }>) => void this.#place(event)}
        @wt-cancel=${(event: Event) => {
          event.stopPropagation();
          if (!this.placementBusy) this.#closePlacement();
        }}
      ></dashboard-add-to-menus>
      ${this.#renderDelete()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-products-screen": ProductsScreen;
  }
}
