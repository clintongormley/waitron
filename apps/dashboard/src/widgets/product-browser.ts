import type { CalendarColour } from "@waitron/shared";
import type { ProductItemsChange } from "@waitron/menu";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  leaveCoordinatorFor,
  FormFeedback,
  formMessage,
  ListRefusalActions,
  formMessageStyles,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import type { RoutingModel } from "@waitron/venue-service/routing";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon-button.js";
import "@waitron/ui/src/components/wt-icon.js";
import type { ExtraList, DashboardApi, Product } from "../api/client.js";
import type { Course } from "../api/kitchen-api.js";
import type {
  CategorySummary,
  ProductSelection,
  FolderContents,
  FolderSummary,
} from "../api/catalog-api.js";
import type { ModifierListChoice } from "./product-editor-model.js";
import {
  activeProductIdsInCategories,
  categoryRefusalErrors,
  saveCategoryName,
  renamedCategory,
  categoryWithDescendants,
  chooserInheritedColor,
  colorHeading,
  type ColorTarget,
} from "./category-form.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { currentLocale, t } from "../i18n/t.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { productBrowserStyles } from "./product-browser-styles.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import {
  acceptsMenuDrop,
  type CategoryNameDraft,
  type ProductList,
  type ProductsView,
} from "./product-list.js";
import { folderMadeAt, isRouted, type FolderMadeAt } from "./folder-made-at.js";
import { categoryTree } from "./classification-fields.js";
import "./category-color-form.js";
import { menuColourUsers } from "./menu-colour-choices.js";
import { refusalText } from "./delete-refusal.js";
import { ProductMovePreview } from "./product-move-preview.js";
import {
  clearProductSearch,
  hiddenProductSave,
  productRoutingFeedback,
  availabilityRefusalText,
  productBatchNotice,
} from "./product-list-action-feedback.js";
import { dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { pageToastStyles, syncPageToast } from "./page-toast.js";
import { selectionEscape } from "@waitron/ui/src/components/wt-selecting-header.js";
import { ProductAvailabilityActions, productSelectionOf } from "./product-availability-actions.js";
import { ProductTakeawayVatActions } from "./product-takeaway-vat-actions.js";
import type { ProductAvailabilityChange } from "./product-tree-availability.js";
import { deleteExtraListWarning, deleteExtraListWarningStyles } from "./delete-extra-lists.js";
import { offMenusSentence } from "./off-menus.js";
import { countOf } from "./count-text.js";
import {
  deleteSelectionHeading,
  categoryDeleteChoices,
  categoryDeletePaths,
  categoryDeleteImpact,
  productCategoryDeleteStyles,
} from "./product-category-delete.js";
import {
  observeProductsWidth,
  productSearchAndSelect,
  productSelectionBar,
  productsToolbarStyles,
  productViewSwitch,
  rememberedProductsView,
  rememberProductsView,
} from "./product-list-toolbar.js";

interface OperationDraft {
  destination: string;
  contents: FolderContents;
}

@customElement("dashboard-product-browser")
export class ProductBrowser extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
    observeProductsWidth(this, (phone) => (this.phone = phone));
  }
  static override styles = [
    ListRefusalActions.styles,
    baseStyles,
    deleteExtraListWarningStyles,
    ProductMovePreview.styles,
    formMessageStyles,
    dashboardReadNoticeStyles,
    pageToastStyles,
    productCategoryDeleteStyles,
    productsToolbarStyles,
    productBrowserStyles,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) products: Product[] = [];
  @property({ attribute: false }) courses: Course[] = [];
  @property({ attribute: false }) routing: RoutingModel | null = null;
  @property({ attribute: false }) routingError: { error: unknown } | null = null;
  @property({ attribute: false }) categories: CategorySummary[] = [];
  @property({ attribute: false }) extraLists: ExtraList[] = [];
  @property({ attribute: false }) optionLists: ModifierListChoice[] = [];
  @property({ attribute: false }) categoryId: string | null = null;
  @property({ type: Boolean }) canAddProduct = false;
  @property({ type: Boolean }) tableHidden = false;
  @property({ type: Boolean }) tableLoading = false;
  @property({ attribute: false }) tableReadError?: ProductList["readError"];
  @property({ attribute: false }) retryRouting?: () => Promise<void>;
  @property({ attribute: false }) defaultColor: CalendarColour | null = null;
  @property({ attribute: false }) takeawayVat = false;
  @property({ attribute: false }) vatRates: string[] = [];
  @property({ attribute: false }) takeawayVatToday: string | null = null;
  @property({ attribute: false }) canExport = false;
  @state() private search = "";
  @state() private hiddenSave: { id: string; name: string } | null = null;
  @property({ attribute: false }) renameId: string | null = null;
  @property({ attribute: false }) changeRename?: (id: string, open: boolean) => void;
  @property({ attribute: false }) colorId: string | null = null;
  @property({ attribute: false }) changeColor?: (id: string, open: boolean) => void;
  @state() private nameDraft: CategoryNameDraft | null = null;
  @state() private nameError = "";
  @state() private nameColor: CalendarColour | null | undefined = undefined;
  @state() private colorTarget: ColorTarget | null = null;
  @state() colorBusy = false;
  @state() private colorErrors: Record<string, string> = {};

  @state() private selecting = false;
  @state() private selected: string[] = [];
  @state() private hiddenSelected = 0;
  #selectionVersion = 0;
  @state() private operation: "move" | "delete" | null = null;
  @state() private operationSelection: ProductSelection = { productIds: [], categoryIds: [] };
  @state() private destination = "";
  @state() private contents: FolderContents = "move_up";
  @state() private summaries: FolderSummary[] = [];
  @state() private summaryLoading = false;
  @state() private summaryFailed: false | "failed" | "unreachable" = false;
  @state() private liveMenuBlockedChoice: FolderContents | null = null;
  @state() private affectedMenuCount: number | null | undefined = null;
  #summaryRead = 0;
  #productsToDelete: string[] = [];
  @state() private operationBusy = false;
  @state() private operationError = "";
  readonly #preview = new ProductMovePreview(
    this,
    () => this.api,
    () => this.#routingChange(),
  );
  readonly #operationFeedback = new FormFeedback(this);

  @property({ attribute: false }) availabilitySaved?: (
    ids: readonly string[],
    available: boolean,
  ) => void;
  readonly #availability = new ProductAvailabilityActions(this, {
    keys: () => this.selected,
    version: () => this.#selectionVersion,
    ready: () => this.selecting && !this.summaryLoading && !this.operationBusy,
    keep: (keys) => (this.selected = keys),
  });
  readonly #takeawayVatActions = new ProductTakeawayVatActions(this, this.#availability, () =>
    this.#focusSelectionExit(),
  );
  @state() private actionError: { message: string; announced: boolean } | null = null;
  readonly #operationOwner = {};
  #operationScope?: DraftScope<OperationDraft>;
  #operationLeave?: LeaveCoordinator;
  #moveDrop?: { keys: string[]; destination: string };
  get #operationBaseline(): OperationDraft {
    return {
      destination: this.operation === "move" ? (this.#moveDrop?.destination ?? "") : "",
      contents: "move_up",
    };
  }
  readonly #beforeOperationClose = async (reason: LeaveReason): Promise<boolean> =>
    this.isConnected &&
    !this.operationBusy &&
    (await this.#operationLeave!.request({
      scopes: [this.#operationOwner],
      reason,
      proceed() {},
    })) === "proceeded";

  #operationDraft(): OperationDraft {
    return {
      destination: this.operation === "move" ? this.destination : "",
      contents: this.operation === "delete" ? this.#contentsChoice() : "move_up",
    };
  }
  #releaseOperation(): void {
    this.#operationScope?.dispose();
    this.#operationScope = undefined;
    this.#operationLeave = undefined;
  }
  override disconnectedCallback(): void {
    this.#releaseOperation();
    super.disconnectedCallback();
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }
  #requestOperationClose(): void {
    if (!this.isConnected || this.operationBusy || this.summaryLoading) return;
    if (this.#operationScope)
      void this.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
        "wt-modal",
      )!.requestClose("cancel");
    else this.operation = null;
  }
  @state() private view = rememberedProductsView();
  @state() private phone = false;
  #revealed: string | null = null;
  #folderMadeAt: ReadonlyMap<string, FolderMadeAt> = new Map();

  #drop(keys: string[], folderId: string | null): void {
    if (
      this.operationBusy ||
      this.summaryLoading ||
      !acceptsMenuDrop(keys, folderId, this.categories)
    )
      return;
    this.#openMove(keys, folderId ?? "top");
  }
  override willUpdate(changed: PropertyValues): void {
    const target = this.renameId;
    const current = this.nameDraft?.kind === "rename" ? this.nameDraft.categoryId : null;
    // Opening a colour window clears the Rename address, but a refused name keeps its box.
    const keepName = target === null && this.colorId !== null;
    if (changed.has("renameId") && target !== current && !keepName) {
      this.nameError = "";
      this.nameDraft = target === null ? null : { kind: "rename", categoryId: target };
    }
    const colorOpen = this.colorTarget?.kind === "row" ? this.colorTarget.category.id : null;
    if (changed.has("colorId") && this.colorId !== colorOpen) this.#openColor(this.colorId);
    if (
      this.view === "list" &&
      ((changed.has("renameId") && target !== null) ||
        (changed.has("colorId") && this.colorId !== null) ||
        (changed.has("categoryId") && this.categoryId !== null))
    ) {
      this.#setView("tree");
      void this.updateComplete.then(() => this.#resetCategoryOnRenderedList());
    }
    if (!this.#hasRowsToActOn) this.selecting = false;
    if (changed.has("search")) this.hiddenSave = null;
    if (!this.operation && !this.colorTarget && this.#actionNotice)
      this.#availabilityRefusals.clear();
    if (this.operation === null) this.#releaseOperation();
    else if (!this.#operationScope) {
      this.#operationLeave = leaveCoordinatorFor(this);
      this.#operationScope = this.#operationLeave?.register<OperationDraft>({
        id: this.#operationOwner,
        parent: this,
        current: () => this.#operationDraft(),
        snapshot: (value) => ({ ...value }),
        equal: (a, b) => a.destination === b.destination && a.contents === b.contents,
        restore: (value) => {
          this.destination = value.destination;
          this.contents = value.contents;
        },
      });
      this.#operationScope?.commit(this.#operationBaseline);
    }
    if (changed.has("summaries")) this.#operationScope?.changed();
    if (changed.has("operationError")) this.#operationFeedback.newRefusal();
    if (changed.has("products") || changed.has("categories")) this.#keepSelectionOwned();
    const action = this.renderRoot.querySelector("wt-selecting-header")?.focusedAction();
    if (
      this.selecting &&
      !changed.has("view") &&
      (action?.startsWith("mark-") || action === "change-takeaway-vat") &&
      !this.#availability.ids().length
    )
      this.#focusSelectionExit();
    if (
      [
        "operation",
        "destination",
        "operationSelection",
        "categories",
        "products",
        "routing",
        "operationBusy",
      ].some((key) => changed.has(key)) &&
      !this.operationBusy
    )
      void this.#preview.read();
    if (
      ["operation", "operationSelection", "contents", "summaries", "categories", "products"].some(
        (key) => changed.has(key),
      )
    )
      this.#syncDeleteImpact();
    if (changed.has("nameDraft")) this.nameColor = undefined;
    if (changed.has("routing") || changed.has("categories"))
      this.#folderMadeAt = this.routing ? folderMadeAt(this.routing, this.categories) : new Map();
  }

  readonly #listRefusals = new ListRefusalActions(this, "dashboard-product-list", () => {
    if (!this.#actionNotice) return;
    this.actionError = null;
    this.nameError = "";
  });

  readonly #availabilityRefusals = new ListRefusalActions(
    this,
    "dashboard-product-list",
    () => {
      const notice = this.#availability.batchNotice;
      if (notice && ("error" in notice || "refusalWords" in notice)) {
        if (this.renderRoot.querySelector(".list-refusal:focus-within"))
          queueMicrotask(() => this.#focusSelectionExit());
        this.#availability.dismissBatchNotice();
      } else if (this.#availability.refusal) {
        this.#availability.refusal = null;
        this.requestUpdate();
      }
    },
    (event) => event.type === "wt-selection-change" || event.type === "wt-row-actions-toggle",
  );

  showPageRefusal(message: string | null): void {
    this.actionError = message ? { message, announced: false } : null;
  }

  get #actionNotice() {
    const nameError = this.nameError ? { message: this.nameError, announced: false } : null;
    if (this.view === "list") return this.actionError ?? nameError;
    return (this.nameDraft?.kind === "rename" ? nameError : null) ?? this.actionError;
  }

  override updated(changed: PropertyValues): void {
    syncPageToast(
      this.renderRoot.querySelector<HTMLElementTagNameMap["wt-toast"]>(
        '[data-test="batch-availability-notice"]',
      ),
    );
    if (this.tableHidden) return;
    if (changed.get("tableHidden") === true) this.#list()?.fitShownTable();
    if (["selected", "search", "products", "categories"].some((key) => changed.has(key)))
      void this.#refreshHiddenSelected();
    const saved = this.hiddenSave;
    if (saved && (changed.has("products") || changed.has("categories")))
      void this.#list()
        ?.hiddenSavedProductName(saved.id)
        .then((name) => {
          if (name !== saved.name && this.hiddenSave === saved)
            this.hiddenSave = name === undefined ? null : { id: saved.id, name };
        });
    if (changed.has("categoryId") || changed.has("categories") || changed.has("tableHidden")) {
      const id = this.categoryId;
      if (
        id !== null &&
        id !== this.#revealed &&
        this.categories.some((category) => category.id === id)
      ) {
        this.#revealed = id;
        void this.#list()?.revealCategory(id);
      }
    }
  }

  #setView(view: ProductsView): void {
    this.#list()?.resetCategoryView();
    this.view = view;
    this.#resetSelection();
    this.hiddenSave = null;
    this.#revealed = null;
  }

  async #resetCategoryOnRenderedList(): Promise<void> {
    const list = this.#list();
    await list?.updateComplete;
    list?.resetCategoryView();
  }

  readonly #chooseView = (view: ProductsView): void => {
    this.#setView(view);
    rememberProductsView(view);
    if (view === "list" && this.nameDraft?.kind === "rename") this.#endName();
    if (view === "list" && this.categoryId !== null) {
      this.categoryId = null;
      this.#emit("open-category", { categoryId: null });
    }
    void this.updateComplete.then(async () => {
      if (view === "list" && this.view === view) await this.#resetCategoryOnRenderedList();
      else await this.#list()?.updateComplete;
      this.renderRoot.querySelector("wt-segmented-control")?.focus();
    });
  };

  #list(): ProductList | null {
    return this.shadowRoot?.querySelector("dashboard-product-list") ?? null;
  }

  async #refreshHiddenSelected(): Promise<void> {
    const { selected, search } = this;
    const hidden = selected.length ? await this.#list()?.hiddenSelectedCount() : 0;
    if (selected === this.selected && search === this.search) this.hiddenSelected = hidden ?? 0;
  }

  async showSavedProduct(id: string | null, created: boolean): Promise<void> {
    await this.updateComplete;
    const list = this.#list();
    const name = id === null ? undefined : await list?.hiddenSavedProductName(id);
    this.hiddenSave = id !== null && name !== undefined ? { id, name } : null;
    if (created && id !== null && name === undefined) await list?.revealProduct(id);
  }
  readonly #clearProductSearch = (): void => {
    this.#listRefusals.clear();
    const saved = this.hiddenSave;
    this.search = "";
    this.hiddenSave = null;
    this.#list()?.clearFilters();
    if (this.#hasRowsToActOn) {
      this.renderRoot.querySelector<HTMLElement>('wt-input[name="menu-search"]')?.focus();
    } else {
      this.renderRoot.querySelector("wt-segmented-control")?.focus();
    }
    if (saved) void this.updateComplete.then(() => this.#list()?.revealProduct(saved.id));
  };

  focusRowMenu(categoryId: string | null): void {
    this.#list()?.focusRowMenu(categoryId);
  }

  #categoryToggled(event: CustomEvent<{ categoryId: string | null; open: boolean }>): void {
    event.stopPropagation();
    const { categoryId, open } = event.detail;
    if (categoryId === null) {
      if (!open && this.categoryId !== null) {
        this.#revealed = null;
        this.#emit("open-category", { categoryId: null });
      }
      return;
    }
    if (open) {
      this.#revealed = categoryId;
      this.#emit("open-category", { categoryId });
      return;
    }
    if (
      this.categoryId === null ||
      !categoryWithDescendants(categoryId, this.categories).has(this.categoryId)
    )
      return;
    const parentId = this.categories.find(({ id }) => id === categoryId)?.parentId ?? null;
    this.#revealed = parentId;
    this.#emit("open-category", { categoryId: parentId });
  }

  #keepSelectionOwned(): void {
    const products = new Set(this.products.map(({ id }) => id));
    const categories = new Set(this.categories.map(({ id }) => id));
    this.selected = this.selected.filter((key) =>
      key.startsWith("folder:") ? categories.has(key.slice(7)) : products.has(key),
    );
    if ((!this.operation && !this.summaryLoading) || this.operationBusy) return;
    this.operationSelection = {
      productIds: this.operationSelection.productIds.filter((id) => products.has(id)),
      categoryIds: this.operationSelection.categoryIds.filter((id) => categories.has(id)),
    };
    if (!this.operationSelection.productIds.length && !this.operationSelection.categoryIds.length)
      this.operation = null;
    if (this.destination && this.destination !== "top" && !categories.has(this.destination))
      this.destination = "";
  }

  /** A row inside a category that moves goes with it; listed as well, the server would re-file it
   * at the destination and pull it out of its category. */
  #outermost(selection: ProductSelection): ProductSelection {
    const under = (categoryId: string | null, self?: string) =>
      categoryId !== null &&
      selection.categoryIds.some(
        (id) => id !== self && categoryWithDescendants(id, this.categories).has(categoryId),
      );
    return {
      productIds: selection.productIds.filter(
        (id) => !under(this.products.find((product) => product.id === id)?.categoryId ?? null),
      ),
      categoryIds: selection.categoryIds.filter((id) => !under(id, id)),
    };
  }
  #routingChange(): ProductItemsChange | null {
    return this.operation === "move" && this.destination
      ? {
          kind: "move",
          selection: this.operationSelection,
          to: this.destination === "top" ? null : this.destination,
        }
      : null;
  }

  #openMove(keys = this.selected, droppedDestination?: string): void {
    if (this.operationBusy || this.summaryLoading) return;
    this.#listRefusals.clear();
    this.#operationFeedback.reset();
    this.summaryFailed = false;
    this.operationSelection = this.#outermost(productSelectionOf(keys));
    this.#moveDrop =
      droppedDestination === undefined ? undefined : { keys, destination: droppedDestination };
    this.destination = droppedDestination ?? "";
    this.operationError = "";
    this.operation = "move";
  }
  async #openDelete(selection = productSelectionOf(this.selected)): Promise<void> {
    if (this.operationBusy || this.summaryLoading) return;
    this.#listRefusals.clear();
    this.#operationFeedback.reset();
    this.operationSelection = selection;
    this.contents = "move_up";
    this.summaries = [];
    this.summaryFailed = false;
    this.liveMenuBlockedChoice = null;
    this.operationError = "";
    this.operation = "delete";
    if (!selection.categoryIds.length) return;
    const read = ++this.#summaryRead;
    this.summaryLoading = true;
    try {
      const summaries = await this.api.summariseFolders(selection.categoryIds);
      if (read !== this.#summaryRead) return;
      const current = this.operationSelection;
      if (!current.productIds.length && !current.categoryIds.length) return;
      if (current.categoryIds.some((id) => !summaries.some((summary) => summary.id === id)))
        throw new Error("incomplete summary");
      this.summaries = current.categoryIds.map((id) =>
        summaries.find((summary) => summary.id === id)!,
      );
    } catch (error) {
      if (read !== this.#summaryRead) return;
      if (!this.operationSelection.productIds.length && !this.operationSelection.categoryIds.length)
        return;
      this.summaryFailed = isUnreachableReadError(error) ? "unreachable" : "failed";
    } finally {
      if (read === this.#summaryRead) this.summaryLoading = false;
    }
  }
  #syncDeleteImpact(): void {
    const deleting = this.operation === "delete";
    const active = deleting ? this.products.filter((product) => product.active) : [];
    const activeIds = new Set(active.map(({ id }) => id));
    const productIds = new Set(
      this.operationSelection.productIds.filter((id) => activeIds.has(id)),
    );
    if (deleting && this.#contentsChoice() === "delete") {
      for (const id of activeProductIdsInCategories(
        this.operationSelection.categoryIds,
        active,
        this.categories,
      ))
        productIds.add(id);
    }
    if (
      productIds.size === this.#productsToDelete.length &&
      this.#productsToDelete.every((id) => productIds.has(id))
    )
      return;
    this.#productsToDelete = [...productIds];
    void this.#readDeleteImpact(this.#productsToDelete);
  }
  async #readDeleteImpact(ids: string[]): Promise<void> {
    const check = ids.length > 0 && !this.operationSelection.categoryIds.length;
    this.affectedMenuCount = check ? undefined : null;
    if (!ids.length) return;
    let menus: number | null = null;
    try {
      const api = this.api.background ?? this.api;
      menus = await (check ? api.countProductMenus(ids, "delete") : api.countProductMenus(ids));
    } catch (error) {
      const code = codeOf(error);
      if (ids !== this.#productsToDelete) return;
      if (check && code === "product.on_live_menu") {
        this.liveMenuBlockedChoice = this.#contentsChoice();
        this.operationError = refusalText(code, (error as { params?: unknown }).params, {
          includeSingleProduct: ids.length > 1,
        });
      }
    }
    if (ids === this.#productsToDelete) this.affectedMenuCount = menus;
  }
  get #deleteWaiting(): boolean {
    return !this.selected.length || this.summaryLoading;
  }
  async #confirm(): Promise<void> {
    const operation = this.operation;
    this.#operationFeedback.press();
    if (!this.#preview.ready) return;
    if (
      this.operationBusy ||
      this.summaryLoading ||
      this.summaryFailed ||
      this.affectedMenuCount === undefined ||
      !operation ||
      (operation === "delete" && this.liveMenuBlockedChoice !== null) ||
      (operation === "move" && !this.destination)
    )
      return;
    this.operationBusy = true;
    this.actionError = null;
    this.#operationScope?.commit(this.#operationBaseline);
    this.operationError = "";
    try {
      if (operation === "move")
        await this.api.moveProductItems(
          this.operationSelection,
          this.destination === "top" ? null : this.destination,
        );
      else {
        if (this.operationSelection.categoryIds.length && !(await this.#unchanged())) return;
        try {
          await this.api.deleteProductItems(
            this.operationSelection,
            this.#contentsChoice(),
            this.summaries.map(({ id, folders, products, activeProducts, routes, ownRoutes }) => ({
              id,
              folders,
              products,
              activeProducts,
              routes,
              ownRoutes,
            })),
          );
        } catch (error) {
          if (codeOf(error, "") !== "category.contents_changed") throw error;
          this.operation = operation;
          const fresh = await this.#readAgain();
          if (fresh) {
            this.operationError = this.#summaryMatches(fresh, "contents")
              ? t("folders.changed_unshown")
              : codeMessage("category.contents_changed");
            this.summaries = fresh;
          }
          return;
        }
      }
      const drop = operation === "move" ? this.#moveDrop : undefined;
      this.#releaseOperation();
      this.operation = null;
      this.selected = drop ? this.selected.filter((key) => !drop.keys.includes(key)) : [];
      void this.updateComplete.then(() => requestAnimationFrame(this.#keepFocus));
    } catch (error) {
      const code = codeOf(error);
      this.operation = operation;
      this.liveMenuBlockedChoice =
        operation === "delete" && code === "product.on_live_menu" ? this.#contentsChoice() : null;
      this.operationError = refusalText(code, (error as { params?: unknown } | null)?.params, {
        includeSingleProduct:
          !!this.operationSelection.categoryIds.length || this.#productsToDelete.length > 1,
      });
      if (operation === "move")
        this.actionError = { message: this.operationError, announced: true };
    } finally {
      this.operationBusy = false;
    }
  }
  async #readAgain(): Promise<FolderSummary[] | null> {
    const ids = this.operationSelection.categoryIds;
    let read: unknown;
    try {
      read = await this.api.summariseFolders(ids);
    } catch (error) {
      if (codeOf(error, "") !== "") throw error;
    }
    const list: FolderSummary[] = Array.isArray(read) ? read : [];
    const fresh = ids.map((id) => list.find((summary) => summary.id === id));
    if (fresh.some((summary) => summary === undefined)) {
      this.operationError = t("action.delete_preview_error");
      return null;
    }
    return fresh as FolderSummary[];
  }
  /** Require another confirmation if contents or routing changed. Pass the entire fresh summary
   * to the delete request so the server can also check changes after this read. */
  async #unchanged(): Promise<boolean> {
    const fresh = await this.#readAgain();
    if (!fresh) return false;
    const same = this.#summaryMatches(fresh, "contents-and-routing");
    this.summaries = fresh;
    if (same) return true;
    this.operationError = t("folders.summary_changed");
    return false;
  }
  #summaryMatches(
    fresh: readonly FolderSummary[],
    scope: "contents" | "contents-and-routing",
  ): boolean {
    return fresh.every((summary, index) => {
      const shown = this.summaries[index];
      return (
        shown !== undefined &&
        summary.folders === shown.folders &&
        summary.activeProducts === shown.activeProducts &&
        (scope === "contents" ||
          (summary.routes === shown.routes && summary.ownRoutes === shown.ownRoutes))
      );
    });
  }
  #contentsImpact() {
    return categoryDeleteImpact(
      this.operationSelection,
      this.summaries,
      this.categories,
      this.products,
    );
  }
  #contentsChoice(): FolderContents {
    if (this.contents === "move_up") return "move_up";
    const { folders, active } = this.#contentsImpact();
    return folders || active ? "delete" : "move_up";
  }
  #chooseContents(event: Event): void {
    const radio = event.currentTarget as HTMLInputElement;
    if (!radio.isConnected || this.operationBusy || this.operation !== "delete") return;
    const choice = radio.value === "delete" ? "delete" : "move_up";
    if (choice === this.contents) return;
    this.contents = choice;
    if (this.liveMenuBlockedChoice === "delete" && choice === "move_up") {
      this.liveMenuBlockedChoice = null;
      this.operationError = "";
    }
    this.#operationScope?.changed();
  }
  #closeOperation(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !(event.currentTarget as HTMLElement).isConnected)
      return;
    if (this.operationBusy) return;
    this.#summaryRead++;
    this.summaryLoading = false;
    this.operation = null;
  }

  #operationDialog() {
    if (this.operation === "delete") return this.#deleteDialog();
    if (this.operation !== "move") return nothing;
    const selection = this.operationSelection;
    const count = selection.productIds.length + selection.categoryIds.length;
    const excluded = new Set(
      selection.categoryIds.flatMap((id) => [...categoryWithDescendants(id, this.categories)]),
    );
    const destinations = [
      { value: "top", label: t("categories.none") },
      ...categoryTree(this.categories).filter(({ value }) => !excluded.has(value)),
    ];
    const hasMoves = Boolean(this.#preview.preview?.moves.length);
    const blocked = !this.#preview.ready || !this.destination;
    const bottom = this.#operationFeedback.message(
      { action: this.operationError, preview: this.#preview.refusal },
      new Set(),
      "",
    );
    return html`<wt-modal
      size=${hasMoves ? "wide" : "compact"}
      .height=${hasMoves ? "medium" : undefined}
      .open=${true}
      .heading=${countOf("folders.move_heading", count)}
      .dismissible=${!this.operationBusy}
      .beforeClose=${this.#operationScope ? this.#beforeOperationClose : undefined}
      @wt-close=${this.#closeOperation}
    >
      <form
        @submit=${(event: Event) => {
          event.preventDefault();
          if ((event.currentTarget as HTMLElement).isConnected) void this.#confirm();
        }}
      >
        <wt-combobox
          preserve-order
          name="destination"
          required
          label=${t("folders.destination")}
          searchPlaceholder=${t("categories.combobox_search")}
          noResultsLabel=${t("categories.combobox_no_results")}
          .options=${destinations}
          .value=${this.destination}
          .disabled=${this.operationBusy}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            if (
              !(event.currentTarget as HTMLElement).isConnected ||
              this.operationBusy ||
              !this.operation
            )
              return;
            this.destination = event.detail.value;
            this.#operationScope?.changed();
          }}
        ></wt-combobox>
        ${this.#preview.render()}
      </form>
      <div slot="footer" class="operation-footer">
        ${formMessage(bottom)}
        <wt-form-actions>
          <wt-button
            slot="cancel"
            variant="secondary"
            .disabled=${this.operationBusy}
            @click=${(event: Event) => {
              if ((event.currentTarget as HTMLElement).isConnected) this.#requestOperationClose();
            }}
            >${t("folders.cancel_selection")}</wt-button
          >
          <wt-button
            data-test="confirm"
            variant=${blocked ? "secondary" : "primary"}
            .loading=${this.operationBusy}
            .disabled=${this.operationBusy || blocked}
            @click=${(event: Event) => {
              if ((event.currentTarget as HTMLElement).isConnected) void this.#confirm();
            }}
            >${t("folders.confirm_move")}</wt-button
          >
        </wt-form-actions>
      </div>
    </wt-modal>`;
  }

  #deleteDialog() {
    const selection = this.operationSelection;
    const copy = readStateCopy(currentLocale());
    const impact = selection.categoryIds.length ? this.#contentsImpact() : null;
    const blocked = this.liveMenuBlockedChoice !== null || this.affectedMenuCount === undefined;
    const hideEffects = impact || blocked;
    const heading = deleteSelectionHeading(selection, this.categories, this.products);
    const singleProduct = selection.productIds.length === 1;
    const [summary] = this.summaries;
    const emptyCategory =
      selection.categoryIds.length === 1 &&
      selection.productIds.length === 0 &&
      summary?.folders === 0 &&
      summary.products === 0 &&
      summary.routes === 0;
    const deletesContents = impact !== null && this.#contentsChoice() === "delete";
    const offMenus = this.#productsToDelete.length
      ? offMenusSentence(
          deletesContents
            ? "folders.delete_off_menus"
            : singleProduct
              ? "product.off_menus"
              : "folders.off_menus",
          this.affectedMenuCount ?? null,
        )
      : "";
    return html`<wt-delete-dialog
      open
      .impact=${{
        target: { id: selection.categoryIds[0] ?? selection.productIds[0]!, name: heading },
        refusals: [],
        ends: [],
        removes: [],
      }}
      .copy=${{
        heading,
        summary: () => ({
          sentence: emptyCategory ? t("folders.delete_empty") : "",
          ends: hideEffects
            ? []
            : [
                t(singleProduct ? "product.delete_warning" : "folders.delete_products_body"),
                t(
                  singleProduct
                    ? "product.delete_keeps_sales_and_name"
                    : "product.delete_keeps_many_sales",
                ),
                offMenus,
              ].filter(Boolean),
          irreversible: blocked ? undefined : t("folders.delete_contents_warning"),
        }),
        refusals: "",
        ends: t("product.delete_changes"),
        cancel: t("folders.cancel_selection"),
        confirm: t("action.delete"),
        retry: copy.retry,
        loading: t("folders.summary_loading"),
        refusal: () => "",
      }}
      .loading=${this.summaryLoading || this.affectedMenuCount === undefined}
      .readError=${this.summaryFailed === "unreachable" ? copy.unreachable : this.summaryFailed ? t("action.delete_preview_error") : ""}
      .readUnreachable=${this.summaryFailed === "unreachable"}
      @wt-delete-retry=${() => void this.#openDelete(selection)}
      .confirmDisabled=${!!this.summaryFailed || this.liveMenuBlockedChoice !== null}
      .submitting=${this.operationBusy}
      .beforeClose=${this.#operationScope ? this.#beforeOperationClose : undefined}
      .actionError=${this.operationError}
      @wt-close=${this.#closeOperation}
      @wt-delete-confirm=${(event: Event) => {
        if ((event.currentTarget as HTMLElement).isConnected) void this.#confirm();
      }}
    >
      <form
        @submit=${(event: Event) => {
          event.preventDefault();
          if ((event.currentTarget as HTMLElement).isConnected) void this.#confirm();
        }}
      >
        ${impact ? categoryDeletePaths(selection, this.categories) : nothing}
        ${
          impact && !this.summaryLoading && !this.summaryFailed
            ? categoryDeleteChoices(
                selection,
                this.categories,
                impact,
                this.contents,
                this.operationBusy,
                (event) => this.#chooseContents(event),
              )
            : nothing
        }
        ${impact && offMenus ? html`<p>${offMenus}</p>` : nothing}
        ${blocked && !impact ? nothing : deleteExtraListWarning(this.products, this.#productsToDelete, this.extraLists)}
      </form>
    </wt-delete-dialog>`;
  }

  #unroutedFolderIds(): string[] {
    return [...this.#folderMadeAt].filter(([, made]) => !isRouted(made)).map(([id]) => id);
  }
  #emit(name: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
  #endName(): void {
    if (this.nameDraft?.kind === "rename") this.changeRename?.(this.nameDraft.categoryId, false);
    this.nameDraft = null;
    this.nameError = "";
  }
  async #saveName(event: CustomEvent<{ name: string }>): Promise<void> {
    event.stopPropagation();
    // A box sends its name once until refused, so saves run alongside each other, and each answer
    // reaches its own box only while that box is still open.
    const draft = this.nameDraft;
    if (!draft) return;
    this.nameError = "";
    const parentId = draft.kind === "create" ? draft.parentId : null;
    try {
      await saveCategoryName(this.api, draft, event.detail.name, this.nameColor, this.categories);
      if (this.nameDraft === draft) this.#endName();
    } catch (error) {
      const message = Object.values(categoryRefusalErrors(error, parentId))[0]!;
      if (this.nameDraft === draft) this.nameError = message;
      else this.actionError = { message, announced: false };
    }
  }
  /** From a row the colour is sent alone, never a name or a parent, so a rename or a move made
   * while the chooser was open is kept. */
  async #chooseColor(color: CalendarColour | null): Promise<void> {
    const target = this.colorTarget;
    if (!target) return;
    if (target.kind === "box") {
      this.nameColor = color;
      this.colorTarget = null;
      return;
    }
    if (this.colorBusy) return;
    this.colorBusy = true;
    this.colorErrors = {};
    let saved = false;
    try {
      if (target.kind === "default") await this.api.saveMenuDefaultColor(color);
      else await this.api.updateCategory(target.category.id, { color });
      saved = true;
    } catch (error) {
      this.colorErrors = categoryRefusalErrors(error, null);
    } finally {
      this.colorBusy = false;
    }
    if (saved && this.colorTarget === target) await this.#closeColor();
  }
  #openColor(id: string | null): void {
    const category = this.categories.find((category) => category.id === id);
    this.colorErrors = {};
    this.colorTarget = category ? { kind: "row", category } : null;
  }
  async #closeColor(): Promise<void> {
    const target = this.colorTarget;
    this.colorTarget = null;
    if (target?.kind !== "row") return;
    // The form drops its draft as it renders closed; until then, a new address asks about it.
    await this.updateComplete;
    await this.renderRoot.querySelector("dashboard-category-color-form")?.updateComplete;
    this.changeColor?.(target.category.id, false);
  }
  #resetSelection(): void {
    this.#availability.dismissBatchNotice(true);
    this.selected = [];
    this.hiddenSelected = 0;
    this.#selectionVersion++;
  }

  async #leaveSelection(): Promise<void> {
    this.#listRefusals.clear();
    this.#resetSelection();
    this.selecting = false;
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>('[data-test="select"]')?.focus();
  }
  #focusSelectionExit(options?: FocusOptions): void {
    if (!this.selecting || !this.renderRoot.querySelector("wt-selecting-header")?.focusCancel())
      this.renderRoot.querySelector<HTMLElement>('[data-test="select"]')?.focus(options);
  }
  // Select can be scrolled out of sight above the row the person acted on.
  readonly #keepFocus = (): void => {
    if (document.activeElement === document.body) this.#focusSelectionExit({ preventScroll: true });
  };
  readonly #dismissBatchNotice = (event: Event): void => {
    event.stopPropagation();
    if ((event.currentTarget as HTMLElement).matches(":focus-within")) this.#focusSelectionExit();
    this.#availability.dismissBatchNotice();
  };

  readonly #changeAvailability = (event: CustomEvent<ProductAvailabilityChange>): void => {
    event.stopPropagation();
    this.#listRefusals.clear();
    void this.#availability.changeOne(event.detail);
  };

  get #emptyProducts(): boolean {
    return !this.products.some(({ active }) => active);
  }

  get #hasRowsToActOn(): boolean {
    return !this.#emptyProducts || (this.view === "tree" && this.categories.length > 0);
  }

  override render() {
    const renamed = renamedCategory(this.nameDraft, this.categories);
    const boxColor = this.nameColor !== undefined ? this.nameColor : (renamed?.color ?? null);
    const availability = this.#availability.ids();
    const batchNotice = this.tableHidden
      ? null
      : this.#availability.noticeFor(this.selecting, this.#selectionVersion);
    const actionNotice = this.operation || this.colorTarget ? null : this.#actionNotice;
    const batchFailed = batchNotice && ("error" in batchNotice || "refusalWords" in batchNotice);
    const failure = batchFailed ? batchNotice : this.#availability.refusal;
    return html`<slot name="toolbar-bottom"></slot>${productBatchNotice(
        batchFailed ? null : batchNotice,
        this.#dismissBatchNotice,
        this.#takeawayVatActions.noticeAction(batchNotice),
      )}<dashboard-product-list
        .addressCategoryId=${this.categoryId}
        .view=${this.view}
        .availabilityPending=${this.#availability.pending}
        @change-availability=${this.#changeAvailability}
        .hidden=${this.tableHidden && !this.tableLoading}
        .loading=${this.tableLoading}
        .readError=${this.tableReadError}
        @drop-items=${(event: CustomEvent<{ keys: string[]; folderId: string | null }>) => {
          event.stopPropagation();
          this.#drop(event.detail.keys, event.detail.folderId);
        }}
        @keydown=${(event: KeyboardEvent) => {
          if (this.selecting) selectionEscape(event, () => void this.#leaveSelection());
        }}
        .selecting=${this.selecting}
        .reordering=${this.selecting}
        .selected=${this.selected}
        @wt-selection-change=${(event: CustomEvent<{ selected: string[] }>) => {
          event.stopPropagation();
          this.selected = event.detail.selected;
        }}
        @wt-filter-change=${(event: Event) => {
          event.stopPropagation();
          this.hiddenSave = null;
          void this.#refreshHiddenSelected();
        }}
        @delete-folder=${(event: CustomEvent<{ folderId: string }>) => {
          event.stopPropagation();
          void this.#openDelete(productSelectionOf([`folder:${event.detail.folderId}`]));
        }}
        @category-toggle=${this.#categoryToggled}
        .canAddProduct=${this.canAddProduct}
        @move-folder=${(event: CustomEvent<{ folderId: string }>) => {
          event.stopPropagation();
          this.#openMove([`folder:${event.detail.folderId}`]);
        }}
        .nameDraft=${this.nameDraft}
        .nameError=${this.nameError}
        @add-category=${(event: CustomEvent<{ parentId: string | null }>) => {
          event.stopPropagation();
          this.search = "";
          this.actionError = null;
          this.#endName();
          this.nameDraft = { kind: "create", parentId: event.detail.parentId };
        }}
        .categories=${this.categories}
        .products=${this.products}
        .search=${this.search}
        .courses=${this.courses}
        .unroutedFolderIds=${this.#unroutedFolderIds()}
        .extraLists=${this.extraLists}
        .optionLists=${this.optionLists}
        @rename-folder=${(event: CustomEvent<{ folderId: string }>) => {
          event.stopPropagation();
          this.actionError = null;
          this.nameError = "";
          this.nameDraft = { kind: "rename", categoryId: event.detail.folderId };
          this.changeRename?.(event.detail.folderId, true);
        }}
        @folder-color=${(event: CustomEvent<{ folderId: string }>) => {
          event.stopPropagation();
          this.#openColor(event.detail.folderId);
          this.changeColor?.(event.detail.folderId, true);
        }}
        @root-color=${(event: Event) => {
          event.stopPropagation();
          this.colorErrors = {};
          this.colorTarget = { kind: "default" };
        }}
        .defaultColor=${this.defaultColor}
        .takeawayVat=${this.takeawayVat}
        .nameColor=${boxColor}
        .choosingColor=${this.colorTarget?.kind === "box"}
        @name-color=${(event: Event) => {
          event.stopPropagation();
          this.colorErrors = {};
          this.colorTarget = { kind: "box" };
        }}
        @name-commit=${(event: CustomEvent<{ name: string }>) => void this.#saveName(event)}
        @name-cancel=${(event: Event) => {
          event.stopPropagation();
          this.#endName();
        }}
      >
        ${productSearchAndSelect(
          this.search,
          (search) => {
            if (search !== this.search) this.#listRefusals.clear();
            this.search = search;
            if (search === "" && !this.#hasRowsToActOn) {
              this.renderRoot.querySelector("wt-segmented-control")?.focus();
            }
          },
          this.selecting,
          () => {
            this.actionError = null;
            this.#resetSelection();
            this.selecting = !this.selecting;
          },
          this.view,
          this.tableLoading || !this.#hasRowsToActOn,
          this.phone,
        )}
        ${productViewSwitch(this.view, this.phone, this.#chooseView)}
        ${productSelectionBar({
          selecting: this.selecting,
          busy: this.summaryLoading || this.operationBusy,
          count: this.selected.length,
          hidden: this.hiddenSelected,
          deleteWaiting: this.#deleteWaiting,
          deleting: this.operationBusy && this.operation !== "move",
          availabilityCount: availability.length,
          availabilityWaiting: availability.some((id) => this.#availability.pending.has(id)),
          availabilityWriting: this.#availability.batch,
          showAvailabilityProgress: this.#availability.selectionVersion === this.#selectionVersion,
          markAvailability: (available) => {
            this.#listRefusals.clear();
            void this.#availability.markSelected(available);
          },
          takeawayVat: this.takeawayVat,
          changeTakeawayVat: () => {
            this.#listRefusals.clear();
            this.#takeawayVatActions.open();
          },
          move: () => this.#openMove(),
          remove: () => void this.#openDelete(),
          done: () => void this.#leaveSelection(),
        })}
        ${
          this.routingError && this.categories.length
            ? productRoutingFeedback(this.routingError.error, this.retryRouting)
            : nothing
        }
        ${
          this.hiddenSave === null
            ? clearProductSearch(this.#clearProductSearch, "no-matches-action")
            : hiddenProductSave(this.hiddenSave.name, this.#clearProductSearch)
        }
        ${
          !actionNotice && failure
            ? this.#availabilityRefusals.render(
                "refusalWords" in failure
                  ? failure.refusalWords()
                  : availabilityRefusalText(failure),
                t("action.close"),
                "row-refusal",
              )
            : this.#listRefusals.render(
                actionNotice?.message ?? null,
                t("action.close"),
                "row-refusal",
                !actionNotice?.announced,
              )
        }
      </dashboard-product-list>
      ${this.#operationDialog()}${this.#takeawayVatActions.render({ vatRates: this.vatRates, today: this.takeawayVatToday })}<dashboard-category-color-form
        .open=${this.colorTarget !== null}
        .busy=${this.colorBusy}
        heading=${this.colorTarget ? colorHeading(this.colorTarget, renamed) : ""}
        .color=${
          this.colorTarget?.kind === "row"
            ? this.colorTarget.category.color
            : this.colorTarget?.kind === "default"
              ? this.defaultColor
              : boxColor
        }
        .inheritedColor=${chooserInheritedColor(
          this.colorTarget,
          this.nameDraft,
          this.categories,
          this.defaultColor,
        )}
        .users=${menuColourUsers(
          this.categories,
          this.colorTarget?.kind === "row" ? this.colorTarget.category.id : renamed?.id,
        )}
        .errors=${this.colorErrors}
        @wt-choose=${(event: CustomEvent<{ color: CalendarColour | null }>) => {
          event.stopPropagation();
          void this.#chooseColor(event.detail.color);
        }}
        @wt-cancel=${(event: Event) => {
          event.stopPropagation();
          void this.#closeColor();
        }}
      ></dashboard-category-color-form>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-product-browser": ProductBrowser;
  }
}
