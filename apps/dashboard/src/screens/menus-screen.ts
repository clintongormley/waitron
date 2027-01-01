import type { Review } from "../widgets/menu-structure-draft.js";
import { ItemAddress } from "@waitron/ui/src/item-address.js";
import {
  dashboardReadNotice,
  dashboardReadError,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import {
  firstUnusedCalendarColour,
  type CalendarColour,
  type ContentLanguages,
  type MenuStructureSaveResult,
} from "@waitron/shared";
import type { CustomerMenuCloudStatus } from "../api/cloud-api.js";
import { customerMenuLink, customerMenuPublicUrl } from "../widgets/customer-menu-link.js";
import type { MenuSettingsAnswer } from "../api/menu-api.js";
import {
  MenuStructureProductEditor,
  structureEditorInputsChanged,
  type StructureProductEdit,
} from "../widgets/menu-structure-product-editor.js";
import { MenuRaisePrices } from "../widgets/menu-raise-prices.js";
import { MenuStructureSave } from "../widgets/menu-structure-save.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  isUnreachableReadError,
  readFailureText,
  panelReadFailure,
  tableNoMatches,
  type DashboardPermissionContinuation,
  type MenuPeriodUsage,
  type MenuPeriodUsageProvider,
} from "@waitron/dashboard-kit";
import { ifDefined } from "lit/directives/if-defined.js";
import { guard } from "lit/directives/guard.js";
import {
  baseStyles,
  ListRefusalActions,
  formMessage,
  formMessageStyles,
  ChangeObserver,
  subscribeContentLanguages,
  pageTitleStyles,
  navigationGuardFor,
  leaveCoordinatorFor,
  draftScopeFor,
  saveActionState,
  type DraftScope,
  type LeaveReason,
  setContentLanguages,
  currentContentLanguages,
  UrlStateController,
  encodePathSegment,
  itemEditLink,
  rowActionTail,
  type DataTableColumn,
  tableTextLinkStyles,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import { selectionEscape } from "@waitron/ui/src/components/wt-selecting-header.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import "@waitron/ui/src/components/wt-toast.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon-button.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-tabs.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { PATH_SEPARATOR } from "../widgets/category-form.js";
import { FOLLOWING_FOLDER } from "@waitron/menu/src/include-folder-presentation.js";
import { foldName } from "@waitron/menu/src/name-uniqueness.js";
import { menuSectionColourUsers } from "../widgets/menu-colour-choices.js";
import { memberName } from "../widgets/member-names.js";
import "../widgets/menu-structure-table.js";
import { MenuStructureRefusal } from "../widgets/menu-structure-refusal.js";
import { sectionIdsWithin, type StructureAddAction } from "../widgets/menu-structure-table.js";
import "../widgets/section-add-products.js";
import "../widgets/device-home-preview.js";
import "../widgets/home-shortcut-picker.js";
import "../widgets/menu-patch-dialog.js";
import { renderPatchAction, renderPatchDialog } from "../widgets/menu-patch-tree.js";
import "../widgets/status-dot.js";
import "../widgets/menu-copy-dialog.js";
import "../widgets/menu-delete-dialog.js";
import { overtakeSentence } from "../widgets/menu-publications.js";
import {
  publishAction,
  scheduleAction,
  type MenuPublicationHeading,
} from "../widgets/menu-publication-actions.js";
import { publishFailure, statusWords, type PublishResult } from "../widgets/menu-preview.js";
import "../widgets/section-details-form.js";
import { renderIncludeEditor } from "../widgets/include-folder-form.js";
import { MenuHomeSave } from "../widgets/menu-home-save.js";
import { countOf } from "../widgets/count-text.js";
import type {
  DashboardApi,
  HomeOrder,
  IncludeFolderInput,
  MenuHome,
  SectionDetails,
  SectionInput,
  MenuPreview,
  MenuPriceRow,
  MenuStatus,
  Product,
} from "../api/client.js";
import type { CategorySummary } from "../api/catalog-api.js";
import type {
  MenuSummary,
  MenuReadModels,
  MenuReadPart,
  MenuReadResult,
  MenuStructure,
  MenuStructureNode,
} from "../api/menu-api.js";
import { MenuReadController } from "../api/menu-read-controller.js";
import { DashboardQueries } from "../api/query-controller.js";
import { HOME_ORDERS } from "@waitron/shared";
import { dashboardPath, leftToBrowser, menuClashesAddress } from "../navigation.js";
import {
  menuListCellStyles,
  menuPeriodCell,
  menuPhoneRow,
  menuStatusCell,
  PERIOD_LABELS,
  PERIOD_ROLES,
  type MenuListContext,
  type MenuRow,
  type PeriodUse,
  type PeriodUses,
} from "./menu-list-cells.js";
import { menuListStyles } from "./menu-list-layout.js";
import { menuStatusChoices, menuStatusOptions } from "./menu-list-filter.js";
import {
  clearStructureAddress,
  listIdOf,
  MenuStructureAddress,
  ownedSections,
  placesOf,
} from "./menu-section-address.js";
import {
  clearCustomerStyle,
  customerStyleScopes,
  customerStyleWindow,
  MenuPatchAddress,
  namesCustomerStyle,
} from "./menu-window-address.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage, codeOf, fieldOf, paramsOf } from "../i18n/codes.js";
import {
  menuEditorHeading,
  menuEditorHeadingStyles,
  menuEditorNamePlaceholder,
} from "./menu-editor-heading.js";
import { renderCustomerOnlineEditor } from "../widgets/menu-customer-online-editor.js";
import { MenuOnlineSave, menuOnlineStyles } from "../widgets/menu-online-save.js";

const TABS = ["structure", "home", "preview", "customer-menu"] as const;
type Tab = (typeof TABS)[number];

const isTab = (value: string | null): value is (typeof TABS)[number] =>
  TABS.includes(value as (typeof TABS)[number]);

/** A list being edited, by section id, with the name it was shown under and the menu and path
 * it was reached by. */
interface ListTarget {
  menuId: string;
  path: string[];
  listId: string;
  name: string;
}

const NO_NAMES: ReadonlyMap<string, string> = new Map();

const STATUS_ORDER = ["unpublished", "changed", "current", "loading", "failed"];

/** The live version and when it went live; a menu never published says so instead. */
function liveWords(status: MenuStatus, now: () => Date) {
  const { label, live } = statusWords(status, now);
  if (live === null) return label;
  return html`<span class="version">${live.version} ·</span>
    <span class="time">${live.time}</span>`;
}

function tabAddress(menuId: string, tab: Tab): string {
  return `/menus/menu/${encodeURIComponent(menuId)}/view/${tab}`;
}

function refusal(error: unknown): Record<string, string> {
  return { [fieldOf(error)]: codeMessage(codeOf(error)) };
}

/** Every product and section the structure holds, at any depth. */
function reachable(nodes: MenuStructureNode[]): { products: string[]; sections: Set<string> } {
  const products = new Set<string>();
  const sections = new Set<string>();
  const walk = (list: MenuStructureNode[]): void => {
    for (const node of list)
      if (node.ref.kind === "product") products.add(node.ref.productId);
      else if (node.ref.kind === "section") {
        sections.add(node.ref.sectionId);
        walk(node.children ?? []);
      }
  };
  walk(nodes);
  return { products: [...products], sections };
}

/** The section nodes `path` follows from the menu's top level, as far as the structure still has it. */
function trailOf(structure: MenuStructure | null, path: readonly string[]): MenuStructureNode[] {
  const trail: MenuStructureNode[] = [];
  let nodes = structure?.nodes ?? [];
  for (const memberId of path) {
    const node = nodes.find((candidate) => candidate.memberId === memberId);
    if (node?.ref.kind !== "section") break;
    trail.push(node);
    nodes = node.children ?? [];
  }
  return trail;
}

/** The node at `path`, of any kind, or undefined when the path leaves the structure. */
function nodeAt(
  structure: MenuStructure | null,
  path: readonly string[],
): MenuStructureNode | undefined {
  let nodes = structure?.nodes ?? [];
  let node: MenuStructureNode | undefined;
  for (const memberId of path) {
    node = nodes.find((candidate) => candidate.memberId === memberId);
    if (!node) return undefined;
    nodes = node.children ?? [];
  }
  return node;
}

/** The keys of the tree rows the menu owns: everything but what an included menu holds. */
function ownedKeys(nodes: readonly MenuStructureNode[], parent = ""): string[] {
  return nodes.flatMap((node) => {
    const key = parent ? `${parent}/${node.memberId}` : node.memberId;
    return [key, ...(node.includedMenuId ? [] : ownedKeys(node.children ?? [], key))];
  });
}

/** The id of the section at tree row `key` when the menu owns it, not an included menu. */
function ownedSectionAt(structure: MenuStructure | null, key: string): string | undefined {
  const node = nodeAt(structure, key.split("/"));
  return node?.ref.kind === "section" && !node.includedMenuId ? node.ref.sectionId : undefined;
}

@customElement("dashboard-menus-screen")
export class MenusScreen extends LitElement {
  @property({ attribute: false }) reportLateSave?: (name: string) => void;
  static override styles = [
    tableTextLinkStyles,
    MenuStructureRefusal.styles,
    dashboardReadNoticeStyles,
    baseStyles,
    menuOnlineStyles,
    pageTitleStyles,
    menuListStyles,
    menuListCellStyles,
    ListRefusalActions.styles,
    formMessageStyles,
    menuEditorHeadingStyles,
    css`
      .list > [data-first-read-failed] {
        margin-bottom: var(--wt-space-3);
      }
      [data-test="included-by"] a {
        display: inline-flex;
        align-items: center;
        min-width: var(--wt-tap-min);
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-2);
        border-radius: var(--wt-radius-md);
        color: var(--wt-color-text);
        font: inherit;
        text-decoration: underline;
      }
      :host {
        display: block;
      }
      :host([menu-edit-open]) {
        flex: 1 0 auto;
        display: flex;
        flex-direction: column;
        min-block-size: var(--wt-table-max, auto);
      }
      .structure-undo[open] {
        margin-block-end: var(--wt-space-3);
      }
      @media (360px <= width <= 640px) {
        .heading:has(.review-publish) {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          align-items: start;
        }
        .heading:has(.review-publish) .title {
          grid-column: 1 / -1;
        }
        .heading-status .version,
        .review-publish {
          white-space: nowrap;
        }
      }
      /* Padding on an inline link makes its tap target a tap target tall without making its line
         taller, so the line keeps its height whether the label is a link or words. */
      .status-line a {
        padding-block: calc((var(--wt-tap-min) - 1lh) / 2);
        color: var(--wt-color-primary-text);
      }
      .status-line a:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      .fields {
        display: grid;
        gap: var(--wt-space-3);
        min-width: 0;
      }
      .sep,
      .help {
        color: var(--wt-color-text-muted);
      }
      .help {
        margin: 0;
        font-size: var(--wt-font-size-sm);
      }
      .home {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--wt-space-3);
      }
      .home-settings {
        max-inline-size: var(--wt-form-max-width);
      }
      @media (width > 48rem) {
        .home-settings {
          display: flex;
          align-items: center;
          gap: var(--wt-space-3);
          inline-size: fit-content;
        }
        .home-settings::part(label) {
          margin-block-end: 0;
        }
      }
      .status-line {
        margin: calc(var(--wt-space-3) * -1) 0 var(--wt-space-4);
      }
      .status-line .clashes {
        color: var(--wt-color-danger);
      }
      dashboard-menu-structure-table {
        container-type: inline-size;
      }
      @media (width <= 480px) {
        wt-tabs::part(tab) {
          padding-inline: var(--wt-space-1);
        }
        wt-tabs:has(.online-workspace)::part(tab) {
          padding-inline: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
        }
        wt-tabs[data-overflow="start"]:has(.online-workspace)::part(tablist) {
          mask-image: none;
        }
      }
      wt-input[name="structure-search"] {
        flex: 1;
        min-width: 0;
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) canEditProducts = false;
  @property({ attribute: false }) canOpenCloudServices = false;
  @property({ attribute: false }) canExport = false;
  @state() private menuSettings: MenuSettingsAnswer | null = null;
  @state() private contentLanguages: ContentLanguages | null = null;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  @property({ attribute: false }) menuPeriodUsage?: MenuPeriodUsageProvider;
  @state() private periodUses?: ReadonlyMap<string, PeriodUses> | null;
  @state() private periodError?: { error: unknown };
  #followedUsage?: MenuPeriodUsageProvider;
  #stopUsage?: () => void;
  /** Replaced by a test, so how long ago a menu was published reads the same on any day. */
  @property({ attribute: false }) now = (): Date => new Date();
  @state() private menus: MenuSummary[] = [];
  @state() private statusFiltered = false;
  @state() private deletingMenu: MenuSummary | null = null;
  private get sections(): SectionDetails[] {
    const result: (SectionDetails & Review)[] = [];
    const walk = (nodes: MenuStructureNode[]) => {
      for (const node of nodes)
        if (node.ref.kind === "section") {
          result.push({
            id: node.ref.sectionId,
            reviewedNames: (node as Review).reviewedNames,
            internalName: node.internalName ?? "",
            names: node.names ?? {},
            image: node.image ?? null,
            color: node.color ?? null,
            members: (node.children ?? []).map((child, position) => ({
              id: child.memberId,
              position,
              ref: child.ref,
            })),
          });
          walk(node.children ?? []);
        }
    };
    walk(this.structure?.nodes ?? []);
    return [...new Map(result.map((section) => [section.id, section])).values()];
  }
  @state() private products: Product[] = [];
  @state() private categories: CategorySummary[] = [];

  @state() private loading = true;
  @state() private loadError: { error: unknown } | null = null;
  @state() private retryingConnection = false;
  @state() private unavailableMenu:
    "menus.unavailable" | "menus.link_unavailable" | "authorization.not_permitted" | null = null;
  readonly #menuLinkRefusals = new ListRefusalActions(this, '[data-test="menus"]', () => {
    this.unavailableMenu = null;
    this.patchNotice = undefined;
  });

  @state() private menuId: string | null = null;
  @state() private structure: MenuStructure | null = null;
  @state() private structureError: { error: unknown } | null = null;
  @state() private structureReview = false;
  /** The member ids followed from the menu's top level to the list being edited. */
  @state() private path: string[] = [];
  @state() private busy = false;
  @state() private structureSearch = "";
  @state() private structureSelecting = false;
  @state() private structureSelected: string[] = [];
  /** The row keys the open Remove confirm sends, or null while it is shut. */
  @state() private removingSelected: string[] | null = null;
  /** The row keys the open Move dialog sends, or null while it is shut. */
  @state() private movingSelected: string[] | null = null;
  /** The chosen destination list's id; empty until one is chosen. */
  @state() private moveDestination = "";
  @state() private moveSelectedError = "";
  #moveScope?: DraftScope<string>;
  readonly #moveId = {};
  @state() private memberError: string | null = null;
  @state() private view: Tab = TABS[0];
  readonly #cellRead = new FirstListRead(
    this,
    () =>
      this.menuId === null &&
      !this.loading &&
      !this.loadError &&
      this.#rows.length > 0 &&
      ((!this.statusFiltered && this.statuses === null && !this.statusesError) ||
        (this.menuPeriodUsage !== undefined && this.periodUses === undefined)),
  );
  readonly #headingRead = new FirstListRead(
    this,
    () => this.menuId !== null && this.status === null && !this.statusError,
  );
  readonly #structureRead = new FirstListRead(
    this,
    () =>
      this.menuId !== null &&
      this.view === "structure" &&
      this.#structureSave.draft.structure === null &&
      !this.structureError,
  );
  readonly #homeRead = new FirstListRead(
    this,
    () =>
      this.menuId !== null &&
      this.view === "home" &&
      this.#homeSave.home === null &&
      !this.homeLoadError,
  );
  readonly #homePreviewRead = new FirstListRead(
    this,
    () =>
      this.menuId !== null &&
      this.view === "home" &&
      this.#homeSave.home !== null &&
      this.preview === null &&
      !this.previewError,
  );
  #clashAddress = false;
  #filterClashes = false;

  /** Every menu's publication state, followed while the list is shown; null until read. */
  @state() private statuses: Record<string, MenuStatus> | null = null;
  @state() private statusesError: { error: unknown } | null = null;
  /** The open menu's publication state, followed while its editor is shown: on the Preview tab
   * through the preview, which carries it. Null until read. */
  @state() private status: MenuStatus | null = null;
  @state() private statusError: { error: unknown } | null = null;
  @state() private preview: MenuPreview | null = null;
  @state() private previewError: { error: unknown } | null = null;
  @state() private previewResetRequired = false;
  @state() private publishing: ReadonlySet<string> = new Set();
  @state() private copyingMenu: MenuSummary | null = null;
  @state() private publishResult: PublishResult | null = null;
  @state() private patchNotice?: () => string;
  @state() private patching: { id: string; name: string } | null = null;
  @state() private scheduleAvailable = false;
  readonly #publicationHeading: MenuPublicationHeading = {
    scheduleChanged: (available) => {
      this.scheduleAvailable = available;
    },
    focusFallback: () =>
      this.view === "preview" ? this.renderRoot.querySelector<HTMLElement>(".heading h1") : null,
  };

  /** Null while closed; `id` is null while creating. */
  @state() private menuForm: { id: string | null; name: string } | null = null;
  /** Each name form's last refusal, less its name once the operator changes it. */
  @state() private menuFormErrors: Record<string, string> = {};

  /** The list the new-section form adds to, while it is open. */
  @state() private creatingSection: ListTarget | null = null;
  @state() private editingSection: SectionDetails | null = null;
  @state() private deletingSection: string[] | null = null;
  @state() private includingMenu: ListTarget | null = null;
  #menuFormGeneration = 0;
  @state() private placingSetMenu = false;
  @state() private includedRoot = "";
  @state() private menuFormStructure: MenuStructure | null = null;
  /** The include whose Edit dialog is open, as the structure held it when the dialog opened. */
  @state() private editingInclude: MenuStructureNode | null = null;

  /** The list the product picker adds to, while it is open. */
  @state() private addingProducts: ListTarget | null = null;

  @state() private homeLoadError: { error: unknown } | null = null;
  @state() private addingShortcut = false;

  readonly #structureRefusal = new MenuStructureRefusal(this);
  @state() private editFailure: { error: unknown; retry: () => void } | null = null;
  readonly #productEditor = new MenuStructureProductEditor(this, {
    reloadProducts: () => this.#watchLibraryProducts(),
    api: () => this.api,
    address: () => this.#structureAddress,
    savedProduct: (id) => this.#structureSave.draft.savedProductIds().has(id),
    canExport: () => this.canExport,
    products: () => this.products,
    categories: () => this.categories,
    settings: () => this.menuSettings,
    languages: () => this.contentLanguages,
    failedEdit: (failure) => {
      this.editFailure = failure;
    },
    showAddressError: (code) => this.#structureRefusal.productUnavailable(code),
    showError: (message) => {
      if (message === null) this.memberError = null;
      this.#structureRefusal.show(message);
    },
    reportRefusal: (name, error) => this.#reportRefused(name, error),
    // The query reports a failed refresh through the screen's load state.
    refreshProducts: () => this.#watchLibraryProducts().catch(() => undefined),
    returnFocusTo: (path, photo) => this.#returnFocusTo(path, false, photo),
    windowClosed: () =>
      this.#windowClosed(this.#productEditor.saving ? this.#focusedElement() : undefined),
  });

  get #canOpenProduct(): boolean {
    return this.canEditProducts && this.contentLanguages !== null && this.menuSettings !== null;
  }

  #watchLibraryProducts(): Promise<void> {
    return this.#queries.watch("listLibraryProducts", [], (products) => {
      this.products = products;
    });
  }

  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.loadError = { error };
    },
    () => {
      this.loadError = null;
    },
  );
  readonly #menuReads = new MenuReadController(
    this,
    () => this.api,
    (error) => {
      this.#menuReadFailed(error);
    },
  );
  #includedStatusesFor: string | null = null;
  #menuReadKey = "";
  #menuReadGeneration = 0;
  #lastSentSelection: {
    structure: MenuStructure | null;
    selected: string[];
    sent: string[];
  } | null = null;
  readonly #statusQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.statusesError = { error };
    },
  );
  /** The menu whose state is followed, null for every menu's, undefined before the first. */
  #statusFor: string | null | undefined = undefined;
  /** An unknown menu or tab is replaced rather than pushed, so Back still leaves the screen. */
  readonly #url = new UrlStateController(this, () => this.#restore(), dashboardPath);
  readonly #structureAddress = new MenuStructureAddress(this.#url);

  /** Built once: `dashboard-app.ts` renders each screen under `keyed(currentLocale(), …)`, so a
   * language change builds a new screen. */
  readonly #columns = this.#buildColumns();
  readonly #usageColumns = this.#buildColumns(true);
  #rows: MenuRow[] = [];
  #sectionNames = new Map<string, string>();
  #onMenu: string[] = [];
  /** The products the add-products window's own list already holds, which it does not offer. */
  #pickerHeld: string[] = [];
  #addable: Product[] = [];
  #focusReturn:
    | { menuId: string; key: string; swatch: boolean; focusWhenClosed?: Element | null }
    | { menuId: string; shortcuts: string[] }
    | null = null;
  #windowShut = false;
  #removalNotice = { key: "", name: "", count: 0 };
  readonly #raise = new MenuRaisePrices(
    this,
    () => this.#returnFocusTo([], true),
    (scope, reason) => this.#beforeDraftClose(scope, reason),
  );
  readonly #structureSave = new MenuStructureSave(
    this,
    () => {
      this.structure = this.#structureSave.draft.structure;
      this.requestUpdate();
    },
    () => this.api,
  );
  readonly #homeSave = new MenuHomeSave(this, () => this.api);
  readonly #onlineSave = new MenuOnlineSave(
    this,
    () => this.api,
    () => this.canOpenCloudServices,
  );
  @state() private menuCloud: CustomerMenuCloudStatus | null = null;
  @state() private menuCloudError: { error: unknown } | null = null;
  readonly #menuCloudQuery = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.menuCloud = null;
      this.menuCloudError = { error };
    },
  );
  #watchMenuCloud(): void {
    void this.#menuCloudQuery
      .watch(
        "getCustomerMenuCloudStatus",
        [],
        (value) => {
          this.menuCloud = value;
          this.menuCloudError = null;
        },
        { passive: true },
      )
      .catch(() => {});
  }
  get pendingMenuSave(): Promise<void> | undefined {
    return (
      this.#structureSave.pendingWrite ??
      this.#homeSave.pendingWrite ??
      this.#onlineSave.pendingWrite
    );
  }

  navigationScopes(destination: URL): readonly object[] | undefined {
    return (
      customerStyleScopes(destination, this.renderRoot) ??
      this.#structureAddress.scopes(destination, this.renderRoot)
    );
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
    this.#watchMenuCloud();
    void this.#followUsage();
  }

  protected override updated(): void {
    this.toggleAttribute(
      "menu-edit-open",
      this.menuId !== null && (this.view === "structure" || this.view === "home"),
    );
    this.#returnFocus();
    if (this.#filterClashes) void this.#applyClashFilter();
    if (this.menuId === null) void this.#syncStatusFilter();
  }

  async #syncStatusFilter(): Promise<void> {
    const table = this.renderRoot.querySelector<HTMLElementTagNameMap["wt-data-table"]>(
      'wt-data-table[data-test="menus"]',
    );
    if (!table) return;
    await table.updateComplete;
    if (!table.isConnected) return;
    this.statusFiltered = table.filterValues("status").length > 0;
  }

  constructor() {
    super();
    new ChangeObserver(this, subscribeContentLanguages, () => this.requestUpdate());
  }

  protected override willUpdate(changed: PropertyValues): void {
    this.#onlineSave.show(this.view === "customer-menu" ? this.menuId : null);
    this.#structureSave.watchIncludes(this.view === "structure");
    void this.#followUsage();
    if (this.busy || changed.has("structureSelecting")) this.#productEditor.cancelRead();
    if (
      !this.canEditProducts ||
      this.view !== "structure" ||
      this.creatingSection ||
      this.editingSection ||
      this.deletingSection ||
      this.includingMenu ||
      this.editingInclude ||
      this.addingProducts ||
      this.movingSelected ||
      this.removingSelected
    )
      this.#productEditor.close();
    if (
      changed.has("menus") ||
      changed.has("menuCloud") ||
      changed.has("contentLanguages") ||
      changed.has("statuses") ||
      changed.has("statusesError")
    )
      this.#rows = this.menus
        .filter(({ kind, active }) => kind !== "set_menu" && active)
        .map((menu): MenuRow => {
          const status = this.statusesError ? "failed" : (this.statuses?.[menu.id] ?? "loading");
          const language = this.contentLanguages?.defaultLanguage;
          const onlineUrl =
            typeof status !== "string" && status.state !== "unpublished"
              ? customerMenuPublicUrl(this.menuCloud, menu.onlineAddress, language)
              : undefined;
          return { ...menu, status, onlineUrl };
        });
    if (changed.has("structure")) {
      this.#sectionNames = new Map(this.sections.map(({ id, internalName }) => [id, internalName]));
    }
    if (structureEditorInputsChanged(changed)) this.#restoreStructureEditor();
    if (changed.has("structure"))
      this.#keepSelectionOwned(changed.get("structure") as MenuStructure | null | undefined);
    this.#trackMoveDraft();
    if (changed.has("structure") || changed.has("path") || changed.has("view")) {
      this.#resolvePath();
      this.#closeLostList();
    }
    if (changed.has("structure")) {
      const reached = reachable(this.structure?.nodes ?? []);
      this.#onMenu = reached.products;
    }
    if (changed.has("structure") || changed.has("addingProducts")) {
      const target = this.addingProducts;
      const nodes = target ? (placesOf(this.structure, target.listId)[0] ?? []) : [];
      this.#pickerHeld = nodes.flatMap(({ ref }) =>
        ref.kind === "product" ? [ref.productId] : [],
      );
    }
    if (changed.has("products")) this.#addable = this.products.filter((product) => product.active);
    if (changed.has("structure") || changed.has("products")) {
      const products = new Map(
        this.products.filter((product) => product.active).map(({ id, name }) => [id, name]),
      );
      const foundProducts = new Map<string, string>();
      const foundSections = new Map<string, { label: string; name: string }>();
      const visit = (nodes: MenuStructureNode[], path: string[]) => {
        for (const node of nodes) {
          if (node.ref.kind === "product") {
            const name = products.get(node.ref.productId);
            if (name !== undefined && !foundProducts.has(node.ref.productId))
              foundProducts.set(node.ref.productId, [...path, name].join(PATH_SEPARATOR));
          } else if (node.ref.kind === "section") {
            const name = node.internalName ?? "";
            const next = [...path, name];
            if (!foundSections.has(node.ref.sectionId)) {
              const label = [
                ...path,
                node.includedMenuId ? fill("menus.menu_prefix", { name }) : name,
              ].join(PATH_SEPARATOR);
              foundSections.set(node.ref.sectionId, { name, label });
            }
            visit(node.children ?? [], next);
          }
        }
      };
      visit(this.structure?.nodes ?? [], []);
      this.#homeSave.choices([
        ...[...foundProducts].map(([productId, label]) => ({
          value: `product:${productId}`,
          label,
          name: products.get(productId)!,
          ref: { kind: "product" as const, productId },
        })),
        ...[...foundSections].map(([sectionId, { label, name }]) => ({
          value: `section:${sectionId}`,
          label: fill("home.section_option", { name: label }),
          name,
          ref: { kind: "section" as const, sectionId },
        })),
      ]);
    }
  }

  /** Keeps the longest valid prefix once the structure arrives. */
  #resolvePath(): void {
    if (this.structure === null) return;
    const trail = trailOf(this.structure, this.path);
    if (trail.length < this.path.length) this.path = this.path.slice(0, trail.length);
    if (this.view === "structure") this.#writeSectionAddress(this.path.join("/") || null);
  }

  #writeSectionAddress(section: string | null): void {
    const menu = this.menuId;
    if (
      menu === null ||
      this.#url.read("dashboard") !== "menus" ||
      this.#url.read("menu") !== menu ||
      this.#url.read("view") !== "structure" ||
      this.#url.read("section") === section
    )
      return;
    this.#rewriteStructureAddress(section, this.#clashAddress ? "clashes" : null);
  }

  #rewriteStructureAddress(section: string | null, filter: "clashes" | null): void {
    this.#setClashAddress(filter === "clashes");
    this.#structureAddress.rewrite(this.menuId!, section, filter);
  }

  #setClashAddress(active: boolean): void {
    if (active === this.#clashAddress) return;
    this.#clashAddress = active;
    this.#filterClashes = active;
    if (active) this.requestUpdate();
    else this.#structurePriceTable()?.restoreFilter("price");
  }

  #structurePriceTable() {
    return this.renderRoot
      .querySelector("dashboard-menu-structure-table")
      ?.shadowRoot?.querySelector("wt-data-table");
  }

  async #applyClashFilter(): Promise<void> {
    if (this.view !== "structure" || !this.#structureSave.draft.structure) return;
    const tree = this.renderRoot.querySelector("dashboard-menu-structure-table");
    if (!tree) return;
    await tree.updateComplete;
    const table = this.#structurePriceTable();
    if (!table) return;
    await table.updateComplete;
    if (
      this.#filterClashes &&
      this.view === "structure" &&
      tree.isConnected &&
      table === this.#structurePriceTable()
    ) {
      this.#filterClashes = false;
      this.#structureRefusal.withTemporaryFilter(() =>
        table.chooseFilter("price", ["clashes"], { remember: false }),
      );
    }
  }

  /** Whether the target's path, followed as far as the menu on screen still has it, ends at the
   * target's list. */
  #holds(target: ListTarget): boolean {
    return listIdOf(this.structure, trailOf(this.structure, target.path)) === target.listId;
  }

  /** Closes a window whose path no longer leads to its list, except while its request is out, so
   * the outcome is shown in the window that names its list, and except before its menu's structure
   * is read, when this runs again as it arrives. Only a list lost within the same menu is
   * explained; the menu itself changes only by navigation, and then the window closes without a
   * message. Says whether it closed one. */
  #closeLostList(): boolean {
    const target = this.addingProducts ?? this.creatingSection ?? this.includingMenu;
    if (target === null || this.busy) return false;
    if (target.menuId === this.menuId && (this.structure === null || this.#holds(target)))
      return false;
    this.addingProducts = null;
    this.creatingSection = null;
    this.includingMenu = null;
    if (target.menuId === this.menuId)
      this.memberError = fill("menus.list_gone", { name: target.name });
    return true;
  }

  #reportRefused(name: string, error: unknown): void {
    this.memberError = fill("menus.change_not_saved", { name, reason: codeMessage(codeOf(error)) });
  }

  #targetAt(path: string[]): ListTarget {
    const trail = trailOf(this.structure, path);
    const last = trail.at(-1);
    return {
      menuId: this.menuId!,
      path,
      listId: listIdOf(this.structure, trail)!,
      name: last ? this.#nodeName(last) : this.#menuName(),
    };
  }

  async #load(): Promise<void> {
    this.loadError = null;
    void this.#followStatus();
    try {
      await Promise.all([
        this.#watchMenus(),
        this.#watchLibraryProducts(),
        this.#queries.watch("listCategories", [], (value) => {
          this.categories = value;
        }),
        this.#queries.watch("getMenuSettings", [], (value) => {
          this.menuSettings = value;
        }),
        this.#queries.watch("getContentLanguages", [], (value) => {
          this.contentLanguages = value;
          setContentLanguages(value);
        }),
      ]);
    } catch (error) {
      this.loadError = { error };
    } finally {
      this.loading = false;
    }
    this.#checkAddress();
    this.#restoreStructureEditor();
  }

  #watchMenus(): Promise<void> {
    return this.#queries.watch("listMenus", [], (value) => {
      this.menus = value;
      this.#checkAddress();
    });
  }

  #menuReadParts(): MenuReadPart[] {
    return [
      "structure",
      ...(this.view === "structure" ? ["prices" as const] : []),
      ...(this.view === "home" ? ["home" as const] : []),
      this.view === "home" || this.view === "preview" ? "preview" : "status",
    ];
  }

  #menuReadFailed(error: unknown, parts = this.#menuReadParts()): void {
    for (const part of parts) {
      if (part === "structure" || part === "prices") this.structureError = { error };
      if (part === "home") this.homeLoadError = { error };
      if (part === "preview") {
        this.previewError = { error };
        this.previewResetRequired = codeOf(error) === "menu.reset_required";
      }
      if (part === "status" || (part === "preview" && this.status === null)) {
        this.statusError = { error };
      }
    }
  }

  #applyMenuRead(menuId: string, result: MenuReadResult): void {
    if (
      this.view === "structure" &&
      result.structure?.status === 200 &&
      result.prices?.status === 200
    ) {
      this.#structureSave.draft.accept(
        result.structure.body as MenuStructure,
        result.prices.body as MenuPriceRow[],
      );
      this.#structureSave.changed();
    }
    for (const part of this.#menuReadParts()) {
      const response = result[part];
      if (response === undefined) continue;
      if (response.status !== 200) {
        const error = (response.body as { error: unknown }).error;
        this.#menuReadFailed(
          { code: codeOf(error), params: paramsOf(error), status: response.status },
          [part],
        );
        continue;
      }
      if (part === "structure") {
        if (this.view !== "structure" || this.#structureSave.draft.structure === null)
          this.structure = response.body as MenuReadModels["structure"];
        this.structureError = null;
        if (this.structure?.includedBy.length && this.#includedStatusesFor !== menuId) {
          this.#includedStatusesFor = menuId;
          void this.#watchListStatuses();
        }
      }
      if (part === "home") {
        this.#homeSave.accept(response.body as MenuReadModels["home"], result.revision);
        this.homeLoadError = null;
      }
      if (part === "preview") {
        this.preview = response.body as MenuReadModels["preview"];
        this.previewError = null;
        this.previewResetRequired = false;
        this.status = this.preview.status;
      }
      if (part === "status") this.status = response.body as MenuReadModels["status"];
      if (part === "status" || part === "preview") {
        this.statusError = null;
      }
    }
  }

  async #watchMenu(again = false): Promise<void> {
    const menuId = this.menuId;
    if (menuId === null) return;
    const parts = this.#menuReadParts();
    const key = JSON.stringify([menuId, parts]);
    if (key !== this.#menuReadKey) {
      this.#menuReadKey = key;
      this.#menuReadGeneration++;
    }
    const generation = this.#menuReadGeneration;
    const initialRead = async (): Promise<MenuReadResult> => {
      if (parts.includes("prices"))
        return (this.api.background ?? this.api).getMenuRead(menuId, parts);
      const cached = {
        structure: this.structureError ? null : this.structure,
        home: this.homeLoadError ? null : this.#homeSave.saved,
        status: null,
        preview: this.previewError ? null : this.preview,
      };
      const reads = {
        structure: () => this.api.getMenuStructure(menuId),
        home: () => this.api.getMenuHome(menuId),
        status: () => this.api.getMenuStatus(menuId),
        preview: () => this.api.getMenuPreview(menuId),
      };
      const entries = await Promise.all(
        parts
          .filter((part) => part !== "prices")
          .map(async (part) => {
            let response;
            try {
              response = { status: 200, body: cached[part] ?? (await reads[part]()) };
            } catch (error) {
              if (this.#menuReadGeneration === generation && this.menuId === menuId)
                this.#menuReadFailed(error, [part]);
              return [part, undefined];
            }
            if (this.#menuReadGeneration === generation && this.menuId === menuId)
              this.#applyMenuRead(menuId, { [part]: response } as MenuReadResult);
            return [part, response];
          }),
      );
      return Object.fromEntries(entries) as MenuReadResult;
    };
    try {
      await this.#menuReads.watch(
        menuId,
        parts,
        (value) => this.#applyMenuRead(menuId, value),
        initialRead,
      );
    } catch {
      // The controller reports read failures independently of write refusals.
    }
    if (again) await this.#menuReads.refresh();
  }

  #followStatus(again = false): Promise<unknown> {
    const menuId = this.menuId;
    if (menuId !== null) {
      this.#statusFor = menuId;
      if (!this.structure?.includedBy.length) {
        this.#statusQueries.release("getMenuStatuses");
        this.#includedStatusesFor = null;
      }
      return again && (this.view === "preview" || this.view === "home")
        ? this.#watchPreview(menuId)
        : this.#watchMenu(again);
    }
    if (!again && this.#statusFor === null) return Promise.resolve();
    this.#statusFor = null;
    this.statuses = null;
    this.statusesError = null;
    return this.#watchListStatuses();
  }

  #watchListStatuses(): Promise<unknown> {
    return this.#statusQueries
      .watch("getMenuStatuses", [], (value) => {
        this.statuses = value;
        this.statusesError = null;
      })
      .catch(() => undefined);
  }

  #watchPreview(menuId: string): Promise<void> {
    if (this.menuId !== menuId) return Promise.resolve();
    this.preview = null;
    this.previewError = null;
    this.previewResetRequired = false;
    return this.#watchMenu(true);
  }

  #releasePreview(): void {
    this.preview = null;
    this.scheduleAvailable = false;
    this.previewError = null;
    this.previewResetRequired = false;
  }

  get #tabStatusOutage() {
    const included =
      this.structure?.includedBy.length && isUnreachableReadError(this.statusesError?.error);
    if (this.view === "customer-menu")
      return (
        this.#onlineSave.settingsConnectionFailed &&
        (included || isUnreachableReadError(this.statusError?.error))
      );
    return (
      included &&
      (isUnreachableReadError(this.homeLoadError?.error) ||
        isUnreachableReadError(this.previewError?.error))
    );
  }

  /** Asks for the publications in the same turn as the press: Preview's own retry, which asks for
   * them too, then finds no failure left and does not send a second read. */
  #retryMenu(): Promise<unknown> {
    this.retryingConnection = this.#editorConnection;
    const read = this.#watchMenu();
    const generation = this.#menuReadGeneration;
    this.#structureSave.watchIncludes(this.view === "structure", true);
    return Promise.all([
      this.loadError && this.#load(),
      this.statusesError && this.#watchListStatuses(),
      this.renderRoot.querySelector("dashboard-menu-preview")?.retryPublications(),
      read.then(() =>
        generation === this.#menuReadGeneration ? this.#menuReads.retry() : undefined,
      ),
    ]).finally(() => (this.retryingConnection = false));
  }

  #releaseHome(): void {
    this.#homeSave.reset();
    this.homeLoadError = null;
    this.addingShortcut = false;
  }

  #showView(view: Tab): void {
    this.view = view;
    void this.#followStatus();
    if (view !== "preview" && view !== "home") this.#releasePreview();
    if (view !== "home") this.#releaseHome();
  }

  /** A write that succeeded is never reported as a failed one: a failure here is a load failure. */
  async #refresh(afterWrite = true): Promise<void> {
    await this.#menuReads.refresh(afterWrite);
  }

  readonly #rename = new ItemAddress(this.#url, "menus", "rename");
  #renameTarget: string | null = null;
  readonly #patch = new MenuPatchAddress(this.#url, () => this.#checkAddress());

  #restore(): void {
    if (this.#renameTarget !== null && this.#renameTarget !== this.#rename.id) {
      this.#menuFormGeneration++;
      this.#renameTarget = null;
      this.menuForm = null;
    }
    if (this.#url.read("dashboard") !== "menus") {
      this.#menuFormGeneration++;
      this.menuForm = null;
      return;
    }
    this.#select(this.#url.read("menu"));
    const section = this.#url.read("section");
    if (
      this.menuId !== null &&
      this.#url.read("view") === "structure" &&
      (section !== null || this.view === "structure") &&
      (section ?? "") !== this.path.join("/")
    )
      this.path = section?.split("/") ?? [];
    this.#checkAddress();
    this.#restoreStructureEditor();
  }

  #restoreStructureEditor(): void {
    const draft = this.#structureSave.draft;
    this.#productEditor.restore(
      this.loading ||
        this.loadError ||
        this.#queries.failing("listLibraryProducts") ||
        this.structureError ||
        this.menuSettings === null ||
        this.contentLanguages === null
        ? null
        : (draft.structure?.nodes ?? null),
      this.canEditProducts,
    );
    const editor = this.#structureAddress.restore(draft, (key) =>
      this.#structureRefusal.folderMissing(key),
    );
    if (editor === undefined) return;
    if (editor) this.#structureRefusal.clear();
    this.editingSection =
      editor?.key === "edit-section"
        ? (this.sections.find((section) => section.id === editor.id) ?? null)
        : null;
    const placement =
      editor?.key === "edit-placement" ? draft.includePlacement(editor.id) : undefined;
    if (placement) this.#returnFocusTo(placement.path);
    this.editingInclude = placement?.node ?? null;
  }

  async #closeSectionEditor(): Promise<void> {
    this.editingSection = null;
    await this.#structureAddress.close("edit-section");
    this.#restoreStructureEditor();
  }

  async #closeIncludeEditor(): Promise<void> {
    this.editingInclude = null;
    await this.#structureAddress.close("edit-placement");
    this.#restoreStructureEditor();
  }

  #select(menuId: string | null): void {
    if (menuId === this.menuId) return;
    this.#productEditor.close(false);
    this.#structureRefusal.clear();
    this.#menuFormGeneration++;
    this.menuForm = null;
    this.#menuReads.release();
    this.#menuReadGeneration++;
    this.#menuReadKey = "";
    this.#includedStatusesFor = null;
    this.statusesError = null;
    this.menuId = menuId;
    if (menuId !== null) this.unavailableMenu = null;
    this.#setClashAddress(false);
    this.status = null;
    this.statusError = null;
    this.path = [];
    this.structureSearch = "";
    this.structureSelecting = false;
    this.structureSelected = [];
    this.removingSelected = null;
    this.movingSelected = null;
    this.editingSection = null;
    this.editingInclude = null;
    this.deletingSection = null;
    this.#raise.close();
    this.#structureSave.reset();
    this.structureReview = false;
    this.structure = null;
    this.structureError = null;
    this.memberError = null;
    this.publishResult = null;
    this.patchNotice = undefined;
    this.patching = null;
    this.#releasePreview();
    this.#releaseHome();
    // An open menu's state waits for `#showView`, which each caller opening a menu runs next and
    // which knows whether the preview carries it, so no query starts only to be released.
    if (menuId === null) {
      void this.#followStatus();
    }
  }

  /** Opens the window the address names, and replaces an address naming a menu that does not exist
   * or a tab the editor does not have. */
  #checkAddress(): void {
    if (this.#url.read("dashboard") !== "menus") return;
    const rename = this.#rename.id;
    if (rename !== null) {
      if (this.menuId !== null) void this.#rename.clear(rename);
      else if (
        !this.loading &&
        !this.loadError &&
        this.contentLanguages &&
        this.#renameTarget !== rename
      ) {
        const menu = this.menus.find(({ id }) => id === rename);
        if (!menu?.active || menu.kind === "set_menu") {
          this.unavailableMenu = menu?.active ? "menus.unavailable" : "menus.link_unavailable";
          void this.#rename.clear(rename);
        } else void this.#openMenuForm(menu);
      }
    }
    if (this.menuId !== null) this.#patch.clear();
    else {
      const judged = !this.loading && !this.loadError && this.contentLanguages !== null;
      const patch = this.#patch.restore(judged ? this.menus : null);
      if (patch) {
        if (patch.menu) this.patchNotice = undefined;
        this.patching = patch.menu;
        this.unavailableMenu = patch.refusal;
      }
    }
    const addressView = this.#url.read("view");
    const priceFilter = this.#url.read("price-filter");
    const section = this.#url.read("section");
    const customerStyle = namesCustomerStyle(this.#url);
    if (this.menuId === null) {
      if (
        customerStyle ||
        addressView !== null ||
        priceFilter !== null ||
        section !== null ||
        this.#structureAddress.editor !== null
      )
        this.#url.write({ view: null, ...clearStructureAddress }, true);
      return;
    }
    const menu = this.#selectedMenu();
    if (!menu && !this.loading && !this.loadError) {
      this.unavailableMenu = this.menus.some(({ id, active }) => id === this.menuId && active)
        ? "menus.unavailable"
        : "menus.link_unavailable";
      this.#select(null);
      this.#url.write({ menu: null, view: null, ...clearStructureAddress }, true);
      return;
    }
    const view = isTab(addressView) ? addressView : TABS[0];
    const clashes = addressView === "structure" && priceFilter === "clashes";
    this.#setClashAddress(clashes);
    if (view !== this.view || this.#statusFor !== this.menuId) this.#showView(view);
    if (
      menu &&
      (view !== addressView ||
        this.#structureAddress.needsNormalization ||
        (customerStyle && view !== "customer-menu") ||
        ((section !== null || this.#structureAddress.editor !== null) && view !== "structure") ||
        (priceFilter !== null && !clashes))
    )
      this.#url.write(
        {
          view,
          section: view === "structure" ? section : null,
          "price-filter": clashes ? priceFilter : null,
          ...(view === "customer-menu" ? {} : clearCustomerStyle),
          ...this.#structureAddress.fields(view === "structure"),
        },
        true,
      );
  }

  #open(menuId: string, view: Tab = TABS[0], priceFilter: "clashes" | null = null): void {
    if (!navigationGuardFor(window)) {
      this.#select(menuId);
      this.#setClashAddress(priceFilter === "clashes");
      this.#showView(view);
    }
    this.#url.write({
      dashboard: "menus",
      rename: null,
      menu: menuId,
      view,
      ...clearStructureAddress,
      "price-filter": priceFilter,
    });
  }

  #backToList(): void {
    if (!navigationGuardFor(window)) this.#select(null);
    this.#url.write({
      dashboard: "menus",
      rename: null,
      menu: null,
      view: null,
      ...clearStructureAddress,
    });
  }

  #selectedMenu(): MenuSummary | undefined {
    return this.menus.find(
      ({ id, kind, active }) => id === this.menuId && kind !== "set_menu" && active,
    );
  }

  #menuName(): string {
    return this.#selectedMenu()?.name ?? "";
  }

  /** Every node on the path is a section, so no product name is needed. */
  #nodeName(node: MenuStructureNode): string {
    return node.ref.kind === "section" ? memberName(node.ref, NO_NAMES, this.#sectionNames) : "";
  }

  // ── Menus ────────────────────────────────────────────────────────────────────────────────────

  override disconnectedCallback(): void {
    this.#stopUsage?.();
    this.#stopUsage = undefined;
    this.#followedUsage = undefined;
    this.periodUses = undefined;
    this.#moveScope?.dispose();
    this.#moveScope = undefined;
    this.#menuFormGeneration++;
    this.#renameTarget = null;
    this.#menuReadGeneration++;
    this.#menuReadKey = "";
    this.#includedStatusesFor = null;
    super.disconnectedCallback();
  }

  /** The Add menu that opened the create form, which the closing dialog hands focus back to. */
  #addOpener: HTMLElement | null = null;

  async #openMenuForm(menu: MenuSummary | null): Promise<void> {
    this.unavailableMenu = null;
    this.#renameTarget = menu?.id ?? null;
    const rename = this.#rename.id;
    if (!menu && rename !== null) void this.#rename.clear(rename);
    const generation = ++this.#menuFormGeneration;
    this.menuFormErrors = {};
    this.menuFormStructure = null;
    this.menuForm = null;
    let structure: MenuStructure | null = null;
    if (menu) {
      try {
        structure = await this.api.getMenuStructure(menu.id);
      } catch (error) {
        if (generation !== this.#menuFormGeneration) return;
        this.#renameTarget = null;
        const code = codeOf(error);
        if (code === "authorization.not_permitted" || code === "menu.not_found") {
          this.unavailableMenu = code === "menu.not_found" ? "menus.link_unavailable" : code;
          void this.#rename.clear(menu.id);
        } else this.loadError = { error };
        return;
      }
    }
    if (generation !== this.#menuFormGeneration) return;
    if (menu) {
      await this.#rename.open(menu.id);
      if (generation !== this.#menuFormGeneration || this.#rename.id !== menu.id) return;
    }
    this.menuFormStructure = structure;
    this.menuForm = { id: menu?.id ?? null, name: menu?.name ?? "" };
  }

  blocksNavigation(): true | undefined {
    const patch = this.renderRoot.querySelector("dashboard-menu-patch-dialog");
    const style = customerStyleWindow(this.renderRoot);
    return (this.menuForm?.id && this.busy) || patch?.sending || style?.saving ? true : undefined;
  }

  #closeMenuForm(): void {
    const id = this.menuForm?.id;
    this.#menuFormGeneration++;
    this.menuForm = null;
    if (id) void this.#rename.close(id);
  }

  async #saveMenu(input: SectionInput): Promise<void> {
    const form = this.menuForm;
    if (!form || this.busy) return;
    this.busy = true;
    this.menuFormErrors = {};
    try {
      if (form.id === null) {
        const { internalName, ...details } = input;
        await this.api.createMenu(internalName, details);
      } else await this.api.updateMenuDetails(form.id, input);
    } catch (error) {
      const errors =
        codeOf(error) === "menu.name_taken" ? { name: t("menus.name_taken") } : refusal(error);
      this.menuFormErrors = errors.name ? { internalName: errors.name } : errors;
      this.busy = false;
      return;
    }
    this.#sectionForm("menu-form").closeSaved(input);
    const opener = form.id === null ? this.#addOpener : null;
    this.busy = false;
    this.#closeMenuForm();
    await this.#watchMenus().catch(() => undefined);
    await this.updateComplete;
    // The empty table's Add menu is gone once the menu it made is listed.
    if (opener?.isConnected === false)
      this.renderRoot.querySelector<HTMLElement>('.header [data-test="add-menu"]')?.focus();
    void this.#followStatus(true);
  }

  // ── Publishing ───────────────────────────────────────────────────────────────────────────────

  /**
   * Publishes the working state the preview showed, as `hash`; the server refuses it as
   * `menu.changed_since_preview` when the menu has changed since, and then the menu is previewed
   * again. A refusal that lands after the person left the menu is named beside the list.
   */
  async #publish(hash: string): Promise<void> {
    const menuId = this.menuId!;
    if (this.publishing.has(menuId)) return;
    const name = this.#menuName();
    const warnings = this.preview?.warnings ?? [];
    this.publishing = new Set([...this.publishing, menuId]);
    this.publishResult = null;
    let result: PublishResult;
    try {
      const { number, publishedAt } = await this.api.publishMenu(menuId, hash);
      result = { kind: "published", number, warnings };
      if (this.menuId === menuId)
        this.status = { state: "current", clashes: 0, version: number, publishedAt, hash };
    } catch (error) {
      const code = codeOf(error);
      result =
        code === "menu.changed_since_preview"
          ? { kind: "stale" }
          : { kind: "failed", reason: await this.#publishRefusal(menuId, code, error) };
    }
    this.publishing = new Set([...this.publishing].filter((id) => id !== menuId));
    if (this.menuId !== menuId) {
      if (result.kind !== "published")
        this.memberError = fill("menu_preview.failed_late", {
          menu: name,
          reason:
            result.kind === "stale" ? codeMessage("menu.changed_since_preview") : result.reason,
        });
      return;
    }
    this.publishResult = result;
    if (result.kind === "failed") return;
    // A publish that succeeded is never reported as a failed one: a failure here is a load failure.
    if (result.kind === "published") void this.#followStatus(true);
    else if (this.view === "preview") void this.#watchPreview(menuId);
  }

  async #publishRefusal(menuId: string, code: string, error: unknown): Promise<string> {
    if (code === "set_menu.not_publishable") {
      const params = (error as { params?: { menuId?: unknown; count?: unknown } }).params;
      const name = this.menus.find(({ id }) => id === params?.menuId)?.name;
      return codeMessage(code, undefined, { name, count: params?.count });
    }
    if (code !== "menu_publication.overtakes_queued") return codeMessage(code);
    const overtaken = (error as { params?: { overtaken?: unknown } }).params?.overtaken;
    if (!Array.isArray(overtaken)) return codeMessage(code);
    try {
      const answer = await this.api.getMenuPublications(menuId);
      return (
        overtakeSentence(overtaken as { versionId: string }[], "now", answer) ?? codeMessage(code)
      );
    } catch {
      return codeMessage(code);
    }
  }

  // ── The list being edited ────────────────────────────────────────────────────────────────────

  #move(path: string[], memberId: string, to: number): void {
    this.#moveInto(path, memberId, path, to);
  }

  #moveInto(from: string[], memberId: string, to: string[], position?: number): void {
    this.#stageMove([[...from, memberId].join("/")], to, position);
  }

  #stageMove(keys: readonly string[], to: string[], position?: number): boolean {
    if (this.busy || this.#structureSave.saving || keys.length === 0) return false;
    const members = this.#selectedMembers(keys);
    if (
      members.length !== keys.length ||
      !this.#moveDestinations(keys).some(({ path }) => path.join("/") === to.join("/"))
    )
      return false;
    if (!this.#structureSave.draft.move(members, this.#targetAt(to).listId, position)) {
      this.#structureRefusal.show(codeMessage("menu_section.member_duplicate"));
      return false;
    }
    this.#structureSave.changed();
    this.#edit(to);
    return true;
  }

  #dropSelected(keys: readonly string[], to: string[], position?: number): void {
    const canonical = this.#sentKeys(this.#inTreeOrder(keys));
    const kept = this.structureSelected.filter(
      (key) => !canonical.includes(key) && this.#sentKeys([...canonical, key]).includes(key),
    );
    if (this.#stageMove(canonical, to, position)) this.structureSelected = kept;
  }

  #edit(path: string[]): void {
    this.#structureRefusal.clear();
    this.path = path;
    this.memberError = null;
  }

  /** Opens an add's window on the list the tree row at `path` holds, which becomes current. */
  #openAdd(action: StructureAddAction, path: string[]): void {
    this.#edit(path);
    this.#returnFocusTo(path);
    const target = this.#targetAt(path);
    if (action === "new-section") {
      this.creatingSection = target;
      this.editingSection = null;
    } else if (action === "include-menu" || action === "add-set-menu") {
      this.includingMenu = target;
      this.placingSetMenu = action === "add-set-menu";
      this.includedRoot = "";
    } else {
      this.addingProducts = target;
    }
  }

  #returnFocusTo(path: string[], shut = false, swatch = false): void {
    this.#focusReturn = { menuId: this.menuId!, key: path.join("/"), swatch };
    this.#windowShut = shut;
  }

  #focusedElement(): Element | null {
    let focused = this.ownerDocument.activeElement;
    while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
    return focused;
  }

  /** A window's close is reported after the dialog has put focus back. */
  #windowClosed(focusWhenClosed?: Element | null): void {
    if (focusWhenClosed !== undefined && this.#focusReturn && "key" in this.#focusReturn)
      this.#focusReturn.focusWhenClosed = focusWhenClosed;
    this.#windowShut = true;
    this.requestUpdate();
  }

  /** Waits for the write out to be read back: the row whose ⋮ had focus may be gone after it. */
  #returnFocus(): void {
    const target = this.#focusReturn;
    if (!target || !this.#windowShut || this.busy || this.#productEditor.saving) return;
    if ("shortcuts" in target && this.#homeSave.saving) return;
    this.#focusReturn = null;
    if (target.menuId !== this.menuId) return;
    if ("key" in target) {
      if (target.focusWhenClosed !== undefined) {
        const focused = this.#focusedElement();
        if (focused !== target.focusWhenClosed && focused !== this.ownerDocument.body) return;
      }
      const table = this.renderRoot.querySelector("dashboard-menu-structure-table");
      if (target.swatch) void table?.focusRowSwatch(target.key);
      else table?.focusRowMenu(target.key);
      return;
    }
    const preview = this.renderRoot.querySelector("dashboard-device-home-preview");
    if (preview === null) return;
    void (async () => {
      for (const memberId of target.shortcuts) if (await preview.focusShortcut(memberId)) return;
      await preview.focusAdd();
    })();
  }

  #saveSection(input: SectionInput): void {
    if (this.busy || this.#structureSave.saving) return;
    const editing = this.editingSection;
    if (editing) {
      this.#structureSave.draft.editSection(editing.id, input);
      this.#sectionForm().closeSaved(input);
      void this.#closeSectionEditor();
      this.#structureSave.changed();
      return;
    }
    const target = this.creatingSection;
    if (!target || this.#closeLostList() || this.#structureSave.saving) return;
    this.#structureSave.draft.append(target.listId, [
      {
        ...input,
        memberId: crypto.randomUUID(),
        ref: { kind: "section", sectionId: crypto.randomUUID() },
        ownerMenuId: target.menuId,
        children: [],
      },
    ]);
    this.#sectionForm().closeSaved(input);
    this.creatingSection = null;
    this.#structureSave.changed();
  }

  #sectionForm(name = "section-form") {
    return this.shadowRoot!.querySelector<HTMLElementTagNameMap["dashboard-section-details-form"]>(
      `[data-test="${name}"]`,
    )!;
  }

  #saveInclude(input: IncludeFolderInput): void {
    const draft = this.#structureSave.draft;
    const placement = this.editingInclude && draft.includePlacement(this.editingInclude.memberId);
    if (this.busy || this.#structureSave.saving || !placement) return;
    draft.editFolder(placement.listId, placement.node.memberId, input);
    this.renderRoot.querySelector("dashboard-include-folder-form")!.closeSaved(input);
    void this.#closeIncludeEditor();
    this.#structureSave.changed();
  }

  #removeOneSection(path: string[]): void {
    if (!nodeAt(this.structure, path) || this.#structureSave.saving) return;
    if (
      this.#structureSave.draft.requiresDeleteConfirmation(this.#selectedMembers([path.join("/")]))
    ) {
      this.#returnFocusTo(path);
      this.deletingSection = path;
      return;
    }
    this.#returnFocusTo(path.slice(0, -1), true);
    this.#removeRows([path.join("/")]);
  }

  #includeMenu(): void {
    const target = this.includingMenu;
    if (this.busy || this.#structureSave.saving || !target || this.#closeLostList()) return;
    const memberId = crypto.randomUUID();
    if (this.placingSetMenu) {
      this.#structureSave.draft.append(target.listId, [
        {
          memberId,
          ref: { kind: "set_menu", menuId: this.includedRoot },
        },
      ]);
    } else {
      const included = this.structure?.includable.find(
        ({ rootSectionId }) => rootSectionId === this.includedRoot,
      );
      if (!included) return;
      this.#structureSave.draft.append(target.listId, [
        {
          memberId,
          ref: { kind: "section", sectionId: included.rootSectionId },
          internalName: included.name,
          includedMenuId: included.id,
          ownerMenuId: included.id,
          folder: FOLLOWING_FOLDER,
          children: [],
        },
      ]);
    }
    this.includingMenu = null;
    this.#structureSave.changed();
  }

  readonly #beforeProductsClose = async (reason: LeaveReason): Promise<boolean> => {
    if (this.busy) return false;
    const picker = this.shadowRoot!.querySelector("dashboard-section-add-products");
    return !picker || this.#beforeDraftClose(picker, reason);
  };

  #addProducts(productIds: string[]): void {
    if (
      this.addingProducts === null ||
      this.busy ||
      this.#structureSave.saving ||
      this.#closeLostList()
    )
      return;
    const picker = this.shadowRoot!.querySelector("dashboard-section-add-products");
    this.#structureSave.draft.append(
      this.addingProducts.listId,
      productIds.map((productId) => ({
        memberId: crypto.randomUUID(),
        ref: { kind: "product", productId },
      })),
    );
    picker?.commitSaved(productIds);
    this.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
      '[data-test="add-products"]',
    )!.closeAfter("saved");
    this.addingProducts = null;
    this.#structureSave.changed();
  }

  // ── The Device Home Page ─────────────────────────────────────────────────────────────────────

  #removeHomeShortcut(memberId: string): void {
    if (this.busy || this.#homeSave.saving) return;
    const order = this.#homeSave.home?.shortcuts.map((tile) => tile.memberId) ?? [];
    const at = order.indexOf(memberId);
    this.#focusReturn = {
      menuId: this.menuId!,
      shortcuts: [order[at + 1], order[at - 1]].filter((id) => id !== undefined),
    };
    this.#windowShut = true;
    this.#homeSave.remove(memberId);
  }

  #openShortcutPicker(): void {
    if (this.busy || this.#homeSave.saving) return;
    this.addingShortcut = true;
    this.#focusReturn = { menuId: this.menuId!, shortcuts: [] };
    this.#windowShut = false;
  }

  readonly #beforeShortcutsClose = async (reason: LeaveReason): Promise<boolean> => {
    const picker = this.renderRoot.querySelector("dashboard-home-shortcut-picker");
    return !picker || this.#beforeDraftClose(picker, reason);
  };

  #addShortcuts(values: string[]): void {
    if (!this.addingShortcut || !this.#homeSave.add(values)) return;
    this.renderRoot.querySelector("dashboard-home-shortcut-picker")?.commitAdded();
    this.renderRoot
      .querySelector<HTMLElementTagNameMap["wt-modal"]>('wt-modal[data-test="add-shortcut"]')!
      .closeAfter("saved");
    this.addingShortcut = false;
  }

  // ── Rendering ────────────────────────────────────────────────────────────────────────────────

  get #listContext(): MenuListContext {
    return {
      now: this.now,
      showShape: this.#cellRead.view !== "quiet",
      periodUses: this.periodUses,
      showsPeriods: this.menuPeriodUsage !== undefined,
      previewAddress: (menuId) => tabAddress(menuId, "preview"),
      openPreview: (event, menuId) => this.#openTab(event, menuId, "preview"),
      openClashes: (event, menuId) => this.#openTab(event, menuId, "structure", "clashes"),
    };
  }

  #openTab(
    event: MouseEvent,
    menuId: string,
    tab: Tab,
    priceFilter: "clashes" | null = null,
  ): void {
    if (leftToBrowser(event)) return;
    event.preventDefault();
    this.#open(menuId, tab, priceFilter);
  }

  #followUsage(retry = false): Promise<void> | undefined {
    const provider = this.isConnected && this.menuId === null ? this.menuPeriodUsage : undefined;
    if (!retry && provider === this.#followedUsage) return;
    this.#stopUsage?.();
    this.#followedUsage = provider;
    if (!retry) {
      this.periodUses = undefined;
      this.periodError = undefined;
    }
    if (!provider) return;
    return new Promise<void>((resolve) => {
      const stop = provider.watch((rows, error) => {
        resolve();
        this.periodError = rows === null ? { error } : undefined;
        if (rows === null) {
          this.periodUses ??= null;
          return;
        }
        const grouped = new Map<string, PeriodUses>();
        const add = (id: string, role: PeriodUse, row: MenuPeriodUsage) => {
          const uses = grouped.get(id) ?? { starts: [], staff: [], collection: [] };
          uses[role].push(row);
          grouped.set(id, uses);
        };
        for (const row of rows) {
          add(row.menuId, "starts", row);
          if (row.onlineMenuId) add(row.onlineMenuId, "collection", row);
          for (const id of row.staffMenuIds) add(id, "staff", row);
        }
        this.periodUses = grouped;
      });
      this.#stopUsage = () => {
        stop();
        resolve();
      };
    });
  }

  #listColumns(): DataTableColumn<MenuRow>[] {
    const columns = this.menuPeriodUsage ? this.#usageColumns : this.#columns;
    const fixed =
      this.periodUses && [...this.periodUses.values()].some((uses) => uses.collection.length);
    return columns.filter(
      ({ key }) =>
        (key !== "online" || this.menuCloud?.status === "ready") && (key !== "collection" || fixed),
    );
  }

  #buildColumns(withUsage = false): DataTableColumn<MenuRow>[] {
    return [
      {
        key: "name",
        label: t("menus.name"),
        sortValue: (menu) => menu.name,
        searchValue: (menu) => menu.name,
        cell: (menu) => html`<span part="name">${menu.name}</span>`,
      },
      {
        key: "status",
        label: t("menus.status"),
        sortValue: (menu) =>
          STATUS_ORDER.indexOf(typeof menu.status === "string" ? menu.status : menu.status.state),
        cell: (menu) => menuStatusCell(menu, this.#listContext),
        filter: {
          label: t("menus.status"),
          allLabel: t("menus.filter_all"),
          preserveOrder: true,
          value: (menu) => menuStatusChoices(menu.status),
          options: menuStatusOptions(),
        },
      },
      {
        key: "online",
        label: t("customer_menu.online"),
        choosable: "shown",
        cell: (menu) => customerMenuLink(menu.onlineUrl, true),
      },
      ...(withUsage
        ? PERIOD_ROLES.map((role) => ({
            key: role,
            label: t(PERIOD_LABELS[role]),
            choosable: "shown" as const,
            cell: (menu: MenuRow) => menuPeriodCell(menu, role, this.#listContext),
          }))
        : []),
      {
        key: "actions",
        label: t("menus.actions"),
        pinned: "end",
        cell: (menu) =>
          html`<wt-row-actions label=${`${t("menus.actions")}: ${menu.name}`}
            >${itemEditLink({
              test: `edit-${menu.id}`,
              href: tabAddress(menu.id, "structure"),
              disabled: false,
              icon: "menu-open",
              content: t("menus.open"),
              open: () => this.#open(menu.id),
            })}${itemEditLink({
              test: `rename-${menu.id}`,
              href: `/menus/rename/${encodePathSegment(menu.id)}`,
              disabled: false,
              icon: "menu-rename",
              content: t("menus.rename"),
              open: () => void this.#openMenuForm(menu),
            })}<wt-button
              icon="menu-copy"
              data-test=${`duplicate-${menu.id}`}
              ?disabled=${this.copyingMenu?.id === menu.id}
              @click=${() => {
                if (!this.copyingMenu) this.copyingMenu = menu;
              }}
              >${t("menus.copy")}</wt-button
            >${
              typeof menu.status !== "string" && menu.status.state !== "unpublished"
                ? renderPatchAction(menu.id, () => this.#patch.open(menu.id))
                : nothing
            }${rowActionTail(true, [
              html`<wt-button
                icon="menu-delete"
                variant="danger"
                data-test=${`delete-${menu.id}`}
                @click=${() => {
                  this.deletingMenu = menu;
                }}
                >${t("action.delete_dialog")}</wt-button
              >`,
            ])}</wt-row-actions
          >`,
      },
    ];
  }

  #guardEscape = (event: KeyboardEvent): void => {
    if (this.busy && event.key === "Escape") event.preventDefault();
  };

  #formModal(
    options: {
      test: string;
      open: boolean;
      heading: string;
      body: unknown;
      /** The message above Save, and whether a field the form finds wrong holds it. */
      errors?: { blocked: boolean; bottom: string };
      close: () => void;
      /** Told whenever the dialog has closed, however it was closed. */
      closed?: () => void;
    } & (
      | {
          save: string;
          saveLabel: string;
          saveVariant?: "primary" | "danger";
          submit: () => void;
        }
      | { save?: never; saveLabel?: never; saveVariant?: never; submit?: never }
    ),
  ) {
    // A shut dialog holds no message: a form's errors clear only when it next opens.
    const message = options.open ? (options.errors?.bottom ?? "") : "";
    return html`<wt-modal
      size="compact"
      data-test=${options.test}
      .open=${options.open}
      .dismissible=${!this.busy}
      heading=${options.heading}
      @keydown=${this.#guardEscape}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (!this.busy) options.close();
        options.closed?.();
      }}
    >
      ${options.open ? options.body : nothing}
      <wt-form-actions slot="footer" .error=${message}
        ><wt-button
          slot="cancel"
          variant="secondary"
          data-test=${`${options.test}-cancel`}
          .disabled=${this.busy}
          @click=${() => {
            if (!this.busy) options.close();
          }}
          >${t("action.cancel")}</wt-button
        >${
          options.save
            ? html`<wt-button
                variant=${options.saveVariant ?? "primary"}
                data-test=${options.save}
                .disabled=${this.busy || options.errors?.blocked === true}
                @click=${options.submit}
                >${options.saveLabel}</wt-button
              >`
            : nothing
        }</wt-form-actions
      >
    </wt-modal>`;
  }
  #renderMenuForm() {
    return html`<dashboard-section-details-form
      data-test="menu-form"
      kind="menu"
      .nameLabel=${t("menus.name")}
      .validateName=${(name: string) => {
        if (this.menuForm?.id && name === this.menuForm.name) return "";
        return this.menus.some(
          (menu) => menu.id !== this.menuForm?.id && foldName(menu.name) === foldName(name),
        )
          ? t("menus.name_taken")
          : "";
      }}
      .open=${this.menuForm !== null}
      .busy=${this.busy}
      .api=${this.api}
      .languages=${currentContentLanguages()}
      .value=${this.menuFormStructure?.root ?? null}
      .colourUsers=${menuSectionColourUsers(this.menuFormStructure, this.menuForm?.id ?? "", this.menuFormStructure?.root?.id)}
      .fieldErrors=${this.menuFormErrors}
      heading=${this.menuForm?.id ? fill("menus.rename_heading", { name: this.menuForm.name }) : t("menus.create")}
      @wt-submit=${(event: CustomEvent<SectionInput>) => {
        event.stopPropagation();
        void this.#saveMenu(event.detail);
      }}
      @wt-cancel=${(event: Event) => {
        event.stopPropagation();
        this.#closeMenuForm();
      }}
    ></dashboard-section-details-form>`;
  }

  #renderAddMenu(slot?: "empty-action") {
    return html`<wt-button
      data-test="add-menu"
      slot=${ifDefined(slot)}
      variant="primary"
      @click=${(event: Event) => {
        this.#menuLinkRefusals.clear();
        this.#addOpener = event.currentTarget as HTMLElement;
        void this.#openMenuForm(null);
      }}
      >${t("menus.add")}</wt-button
    >`;
  }

  #renderList() {
    const notice =
      this.unavailableMenu === "authorization.not_permitted"
        ? codeMessage(this.unavailableMenu)
        : this.unavailableMenu && t(this.unavailableMenu);
    const loaded = !this.loading && !this.loadError;
    const readingStatuses =
      loaded && this.statusFiltered && this.statuses === null && !this.statusesError;
    const retry = () =>
      Promise.all([
        this.periodError && this.#followUsage(true),
        this.loadError ? this.#retryLoad() : this.statusesError && this.#followStatus(true),
      ]);
    const readError = this.loadError
      ? {
          message: readFailureText(codeOf(this.loadError.error), t("menus.load_error"), ""),
          unreachable: isUnreachableReadError(this.loadError.error),
          retry,
        }
      : undefined;
    const checks = panelReadFailure(
      this.statusesError
        ? dashboardReadError(this.statusesError.error, t("menus.statuses_error"))
        : undefined,
      this.periodError && dashboardReadError(this.periodError.error, t("menus.period_load_error")),
    );
    return html`<div class="header">
        <h1>${t("menus.title")}</h1>
        ${loaded && (this.#rows.length || this.statusFiltered) ? this.#renderAddMenu() : nothing}
      </div>
      ${renderPatchDialog(this.api, this.patching, {
        closed: (id) => {
          this.patching = null;
          this.#patch.close(id);
        },
        patched: (message) => {
          this.patchNotice = message;
          if (this.menuId === null) void this.#watchListStatuses();
        },
      })}
      <div class="list">
        ${!readError && checks ? firstReadNotice(checks.unreachable ? "unreachable" : { failed: checks.message }, readStateCopy(currentLocale()), retry, true) : nothing}
        <wt-data-table
          .noMatchesMessage=${this.statusFiltered && this.statusesError ? "" : tableNoMatches()}
          searchable
          searchLabel=${t("menus.search")}
          data-test="menus"
          wrap-to-fit
          aria-label=${t("menus.title")}
          .loading=${this.loading || readingStatuses}
          .loadingMessage=${t(readingStatuses ? "menus.status_loading" : "menus.loading")}
          .readError=${readError}
          top-aligned
          viewKey="waitron.menus.list.table"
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
          sortKey="name"
          sortDirection="ascending"
          .rows=${this.#rows}
          .columns=${guard(
            [this.menuPeriodUsage, this.periodUses, this.menuCloud?.status === "ready"],
            () => this.#listColumns(),
          )}
          .phoneRow=${(menu: MenuRow) => menuPhoneRow(menu, this.#listContext)}
          .rowKey=${(menu: MenuRow) => menu.id}
          .rowHref=${(menu: MenuRow) => tabAddress(menu.id, "structure")}
          .rowClick=${(menu: MenuRow) => this.#open(menu.id)}
          .rowClickLabel=${(menu: MenuRow) => `${t("menus.open")}: ${menu.name}`}
          .emptyMessage=${t("menus.empty")}
          filtersLabel=${t("table.filters")}
          filteredColumnLabel=${t("table.filtered_column")}
          filtersClearAllLabel=${t("table.filters_clear_all")}
          filtersCloseLabel=${t("table.filters_close")}
          @wt-filter-change=${() => void this.#syncStatusFilter()}
          >${loaded && this.#rows.length === 0 && !this.statusFiltered ? this.#renderAddMenu("empty-action") : nothing}${this.#memberRefusals.render(this.memberError, t("action.close"), "row-refusal")}${this.#menuLinkRefusals.render(notice ?? (this.memberError ? null : (this.patchNotice?.() ?? null)), t("action.close"), "row-refusal", true, notice ? "error" : "warning")}</wt-data-table
        >
      </div>
      ${readingStatuses || readError || checks || this.#cellRead.view !== "waiting" ? nothing : firstReadNotice(this.#cellRead.view, readStateCopy(currentLocale()), undefined, true)}
      ${this.#renderMenuForm()}
      <dashboard-menu-copy-dialog
        .open=${this.copyingMenu !== null}
        .menu=${this.copyingMenu}
        .menus=${this.menus}
        .api=${this.api}
        @menu-copy-close=${(event: Event) => {
          event.stopPropagation();
          this.copyingMenu = null;
        }}
        @menu-copied=${async (event: Event) => {
          event.stopPropagation();
          this.copyingMenu = null;
          await this.#watchMenus().catch(() => undefined);
          void this.#followStatus(true);
        }}
      ></dashboard-menu-copy-dialog>
      ${
        this.deletingMenu
          ? html`<dashboard-menu-delete-dialog
              .menu=${this.deletingMenu}
              .api=${this.api}
              .permissionContinuation=${this.permissionContinuation}
              @menu-delete-close=${() => {
                this.deletingMenu = null;
              }}
              @menu-deleted=${async () => {
                this.menus = this.menus.filter(({ id }) => id !== this.deletingMenu?.id);
                this.deletingMenu = null;
                await this.#watchMenus().catch((error) => {
                  this.loadError = { error };
                });
                void this.#followStatus(true);
              }}
            ></dashboard-menu-delete-dialog>`
          : nothing
      }`;
  }

  #retryLoad(): Promise<unknown> {
    if (this.editFailure && this.#editOffline) this.editFailure.retry();
    if (this.menuId === null) {
      void this.#followStatus(true);
      return this.#load();
    }
    return this.#retryMenu();
  }

  get #editorConnection(): boolean {
    return this.retryingConnection || isUnreachableReadError(this.loadError?.error);
  }

  get #editOffline(): boolean {
    return isUnreachableReadError(this.editFailure?.error);
  }

  #renderLoadState() {
    const failure = this.retryingConnection
      ? { error: { code: "connection.failed" } }
      : this.loadError;
    const edit = this.editFailure;
    const retryEdit = () => {
      if (this.#editOffline && isUnreachableReadError(this.structureError?.error))
        void this.#retryMenu();
      edit?.retry();
    };
    return html`${edit && !(this.#editorConnection && this.#editOffline) ? dashboardReadNotice(edit.error, retryEdit, t("extras.new_product_load")) : nothing}
    ${
      failure
        ? html`<div data-test="load-error">
            ${dashboardReadNotice(failure.error, () => this.#retryLoad(), t("menus.load_error"))}
          </div>`
        : nothing
    }`;
  }

  readonly #memberRefusals = new ListRefusalActions(this, '[data-test="menus"], wt-tabs', () => {
    this.memberError = null;
  });

  #renderStructure() {
    const draft = this.#structureSave.draft;
    const savedProducts = draft.savedProductIds();
    const savedPhotoProducts = draft.savedProductIds(true);
    const structure = this.view === "structure" ? draft.structure : this.structure;
    const busy = this.busy || this.#structureSave.saving;
    const error =
      this.structureError &&
      !(
        (this.#editorConnection || this.#editOffline) &&
        isUnreachableReadError(this.structureError.error)
      )
        ? html`<div data-test="structure-error">
            ${dashboardReadNotice(
              codeOf(this.statusError?.error) === "menu.reset_required" &&
                !isUnreachableReadError(this.structureError.error)
                ? this.statusError?.error
                : this.structureError.error,
              () => this.#retryMenu(),
              t("menus.structure_error"),
            )}
          </div>`
        : nothing;
    if (structure === null)
      return html`${error}${
        this.structureError ? nothing : this.#structureRead.render("structure-loading")
      }`;
    return html`${error}
      ${(structure.includedBy ?? []).length ? html`<p data-test="included-by">${t("menus.included_in")}: ${structure.includedBy.map((menu, index) => html`${index ? ", " : ""}<a href=${`/menus/menu/${menu.id}/view/structure`}>${menu.name}${this.statuses?.[menu.id]?.clashes ? ` (${this.statuses[menu.id]!.clashes} ${t(this.statuses[menu.id]!.clashes === 1 ? "menus.clash" : "menus.clashes")})` : ""}</a>`)}</p>` : nothing}
      <dashboard-menu-structure-table
        .nodes=${structure.nodes}
        .sectionEditHref=${(id: string) => (draft.hasSavedSection(id) ? this.#structureAddress.href("edit-section", id) : null)}
        .placementEditHref=${(id: string) => (draft.hasSavedPlacement(id) ? this.#structureAddress.href("edit-placement", id) : null)}
        .productEditHref=${(id: string, field?: "image") => ((field ? savedPhotoProducts : savedProducts).has(id) ? this.#structureAddress.href("edit-product", id, field) : null)}
        .pricing=${
          this.view === "structure" && draft.structure
            ? {
                draft,
                offers: draft.offers(
                  this.products,
                  new Map(this.menus.map(({ id, name }) => [id, name])),
                ),
                errors: this.#structureSave.priceErrors,
                leavePrice: (key: string) => this.#structureSave.leavePrice(key),
              }
            : undefined
        }
        .rowErrors=${new Map(this.#structureSave.rowErrors)}
        .editProductsInPlace=${this.canEditProducts}
        .menus=${this.menus}
        .placeableSetMenus=${structure.placeableSetMenus ?? []}
        .products=${this.products}
        .categories=${this.categories}
        .defaultColor=${this.menuSettings?.defaultColor ?? null}
        .menuColor=${structure.root?.color ?? null}
        .current=${this.path}
        .busy=${busy}
        .reordering=${true}
        .search=${this.structureSearch}
        @keydown=${(event: KeyboardEvent) => {
          if (this.structureSelecting && !busy)
            selectionEscape(event, () => void this.#leaveSelecting());
        }}
        .selecting=${this.structureSelecting}
        .selected=${this.structureSelected}
        .dragSelection=${(key: string, visible: ReadonlySet<string>) =>
          this.structureSelected.includes(key)
            ? this.#sentKeys(
                this.#inTreeOrder(this.structureSelected.filter((each) => visible.has(each))),
              )
            : [key]}
        menuName=${this.#menuName()}
        .menuImage=${structure.root?.image ?? null}
        @wt-raise-prices=${() => this.#raise.open()}
        @wt-structure-price=${(
          event: CustomEvent<{ productId: string; variantId?: string; value: string }>,
        ) => {
          event.stopPropagation();
          if (this.#structureSave.saving) return;
          const { productId, variantId, value } = event.detail;
          this.#structureSave.typePrice(productId, variantId, value);
        }}
        @wt-selection-change=${(event: CustomEvent<{ selected: string[] }>) => {
          event.stopPropagation();
          this.structureSelected = event.detail.selected;
        }}
        @wt-filter-change=${(event: Event) => {
          event.stopPropagation();
          if (
            this.#clashAddress &&
            !this.#filterClashes &&
            !this.#structurePriceTable()?.filterValues("price").includes("clashes")
          )
            this.#rewriteStructureAddress(this.#url.read("section"), null);
        }}
        @wt-structure-edit=${(event: CustomEvent<{ path: string[] }>) => {
          event.stopPropagation();
          this.#edit(event.detail.path);
        }}
        @wt-structure-add=${(
          event: CustomEvent<{ action: StructureAddAction; path: string[] }>,
        ) => {
          event.stopPropagation();
          this.#openAdd(event.detail.action, event.detail.path);
        }}
        @wt-edit-product=${(event: CustomEvent<StructureProductEdit>) => {
          if (!this.canEditProducts) return;
          event.stopPropagation();
          if (this.#canOpenProduct && this.view === "structure" && !this.busy)
            this.#productEditor.open(event.detail);
        }}
        @wt-member-remove=${(event: CustomEvent<{ path: string[]; memberId: string }>) => {
          event.stopPropagation();
          const { path, memberId } = event.detail;
          this.#returnFocusTo(path, true);
          this.#removeRows([[...path, memberId].join("/")]);
        }}
        @wt-set-menu-open=${(event: CustomEvent<{ menuId: string }>) => {
          event.stopPropagation();
          void this.#url.write({
            dashboard: "set-menus",
            setMenu: event.detail.menuId,
            view: null,
          });
        }}
        @wt-set-menu-move=${(event: CustomEvent<{ key: string }>) => {
          event.stopPropagation();
          this.#openMove([event.detail.key]);
        }}
        @wt-include-edit=${(event: CustomEvent<{ path: string[]; memberId: string }>) => {
          event.stopPropagation();
          const { path, memberId } = event.detail;
          this.#structureRefusal.clear();
          const placement = draft.includePlacement(memberId);
          if (!placement) return;
          const clicked = [...path, memberId];
          if (draft.hasSavedPlacement(memberId))
            void this.#structureAddress.open("edit-placement", memberId).then(() => {
              this.#restoreStructureEditor();
              if (this.editingInclude?.memberId === memberId) this.#returnFocusTo(clicked);
            });
          else {
            this.#returnFocusTo(clicked);
            this.editingInclude = placement.node;
          }
        }}
        @wt-member-move=${(
          event: CustomEvent<{ path: string[]; memberId: string; to: number }>,
        ) => {
          event.stopPropagation();
          const { path, memberId, to } = event.detail;
          this.#move(path, memberId, to);
        }}
        @wt-members-drop=${(
          event: CustomEvent<{ keys: string[]; to: string[]; position?: number }>,
        ) => {
          event.stopPropagation();
          const { keys, to, position } = event.detail;
          this.#dropSelected(keys, to, position);
        }}
        @wt-member-move-into=${(
          event: CustomEvent<{
            from: string[];
            memberId: string;
            to: string[];
            position?: number;
          }>,
        ) => {
          event.stopPropagation();
          const { from, memberId, to, position } = event.detail;
          this.#moveInto(from, memberId, to, position);
        }}
        @wt-member-edit=${(
          event: CustomEvent<{ sectionId: string; path: string[]; swatch?: boolean }>,
        ) => {
          event.stopPropagation();
          this.#returnFocusTo(event.detail.path, false, event.detail.swatch === true);
          this.#structureRefusal.clear();
          const id = event.detail.sectionId;
          if (draft.hasSavedSection(id))
            void this.#structureAddress
              .open("edit-section", id)
              .then(() => this.#restoreStructureEditor());
          else this.editingSection = this.sections.find((section) => section.id === id) ?? null;
        }}
        @wt-member-delete=${(event: CustomEvent<{ sectionId: string; path: string[] }>) => {
          event.stopPropagation();
          this.#removeOneSection(event.detail.path);
        }}
        ><wt-icon-button
          slot="toolbar-start"
          data-test="select"
          label=${t("folders.select")}
          icon="select-rows"
          .pressed=${this.structureSelecting}
          ?disabled=${busy}
          @click=${() => {
            if (this.busy || this.#structureSave.saving) return;
            this.#structureRefusal.clear();
            this.structureSelected = [];
            this.structureSelecting = !this.structureSelecting;
          }}
        ></wt-icon-button>
        <wt-input
          slot="toolbar-search"
          name="structure-search"
          type="search"
          variant="outlined"
          clear-label=${t("search.clear")}
          label=${t("menus.search_structure")}
          placeholder=${t("menus.search_structure")}
          hide-label
          .value=${this.structureSearch}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            this.#structureRefusal.clear();
            this.structureSearch = event.detail.value;
          }}
        ></wt-input>
        ${this.#renderSelectionBar()} ${this.#structureRefusal.render()}
      </dashboard-menu-structure-table>`;
  }

  #renderSelectionBar() {
    const count = this.structureSelected.length;
    const { sent } = this.#sentSelection();
    const removable = sent.length > 0;
    const busy = this.busy || this.#structureSave.saving;
    return html`<wt-selecting-header
      slot="toolbar-bottom"
      data-test="selection-bar"
      layout="dashboard"
      .open=${this.structureSelecting}
      .label=${countOf("folders.selected", count)}
      .countWidthLabel=${countOf("folders.selected", Math.max(2, count))}
      .cancelLabel=${t("action.cancel")}
      .cancelAccessibleLabel=${t("menus.cancel_selection")}
      .moreLabel=${t("action.more_actions")}
      .cancelDisabled=${busy}
      .actions=${[
        { id: "selection-move", label: t("menus.move_selected"), disabled: count === 0 || busy },
        {
          id: "selection-remove",
          label: t("menus.remove_selected_confirm"),
          disabled: !removable || busy,
        },
      ]}
      @wt-selecting-cancel=${(event: Event) => {
        event.stopPropagation();
        if (!this.busy && !this.#structureSave.saving) void this.#leaveSelecting();
      }}
      @wt-selecting-action=${(event: CustomEvent<{ action: string }>) => {
        event.stopPropagation();
        if (this.busy || this.#structureSave.saving) return;
        if (event.detail.action === "selection-move") {
          this.#openMove(this.#sentKeys(this.#inTreeOrder(this.structureSelected)));
        } else if (event.detail.action === "selection-remove" && removable) {
          if (this.#structureSave.draft.requiresDeleteConfirmation(this.#selectedMembers(sent)))
            this.removingSelected = sent;
          else this.#removeRows(sent, true);
        }
      }}
    ></wt-selecting-header>`;
  }

  /** Keeps the selection, and an open Remove or Delete confirm or Move dialog, to the rows the menu
   * still owns. */
  #keepSelectionOwned(previous?: MenuStructure | null): void {
    // An empty menu's table draws no toolbar, so nothing could turn a mode off or clear the search.
    if (this.structure?.nodes.length === 0) {
      this.structureSelecting = false;
      this.structureSearch = "";
    }
    const owned = new Set(ownedKeys(this.structure?.nodes ?? []));
    const identity = (structure: MenuStructure | null | undefined, key: string) => {
      const path = key.split("/");
      return JSON.stringify([
        listIdOf(structure ?? null, trailOf(structure ?? null, path.slice(0, -1))),
        path.at(-1),
      ]);
    };
    const replacements = new Map([...owned].map((key) => [identity(this.structure, key), key]));
    const remap = (keys: string[]) =>
      keys.map((key) =>
        owned.has(key) ? key : (replacements.get(identity(previous, key)) ?? key),
      );
    this.structureSelected = remap(this.structureSelected);
    if (this.removingSelected) this.removingSelected = remap(this.removingSelected);
    if (this.movingSelected) this.movingSelected = remap(this.movingSelected);
    if (this.deletingSection && !owned.has(this.deletingSection.join("/")))
      this.deletingSection = null;
    this.#keepSelection((key) => owned.has(key));
  }

  #keepSelection(keep: (key: string) => boolean): void {
    const kept = this.structureSelecting ? this.structureSelected.filter(keep) : [];
    if (kept.length !== this.structureSelected.length) this.structureSelected = kept;
    const trim = (keys: string[] | null): string[] | null => {
      const left = keys?.filter(keep) ?? [];
      if (left.length === keys?.length) return keys;
      return left.length > 0 ? left : null;
    };
    this.removingSelected = trim(this.removingSelected);
    this.movingSelected = trim(this.movingSelected);
    if (
      this.movingSelected !== null &&
      !this.#moveDestinations(this.movingSelected).some(
        ({ value }) => value === this.moveDestination,
      )
    )
      this.moveDestination = "";
  }

  #sentKeys(selected: readonly string[]): string[] {
    const sections = new Set(selected.flatMap((key) => ownedSectionAt(this.structure, key) ?? []));
    const members = new Set<string>();
    return selected.filter((key) => {
      const path = key.split("/");
      const above = trailOf(this.structure, path.slice(0, -1));
      if (above.some(({ ref }) => ref.kind === "section" && sections.has(ref.sectionId)))
        return false;
      const member = JSON.stringify([this.#targetAt(path.slice(0, -1)).listId, path.at(-1)]);
      if (members.has(member)) return false;
      members.add(member);
      return true;
    });
  }

  #sentSelection(): { sent: string[] } {
    const { structure, structureSelected: selected } = this;
    const last = this.#lastSentSelection;
    if (last?.structure === structure && last.selected === selected) return last;
    const sections = new Set<string>();
    const sent = this.#sentKeys(selected).filter((key) => {
      const section = ownedSectionAt(structure, key);
      if (section === undefined) return true;
      if (sections.has(section)) return false;
      sections.add(section);
      return true;
    });
    this.#lastSentSelection = { structure, selected, sent };
    return this.#lastSentSelection;
  }

  /** Each selected row as the list holding it and its member id, with the names the confirm shows. */
  #selectedMembers(keys: readonly string[]) {
    const productNames = new Map(this.products.map(({ id, name }) => [id, name]));
    return keys.flatMap((key) => {
      const path = key.split("/");
      const node = nodeAt(this.structure, path);
      if (!node) return [];
      const target = this.#targetAt(path.slice(0, -1));
      const ref = node.ref;
      const name =
        ref.kind === "set_menu"
          ? (this.menus.find(({ id }) => id === ref.menuId)?.name ?? t("members.missing"))
          : memberName(ref, productNames, this.#sectionNames);
      return [
        {
          listId: target.listId,
          memberId: node.memberId,
          name: node.includedMenuId ? fill("menus.menu_prefix", { name }) : name,
          list: target.name,
        },
      ];
    });
  }

  #removeRows(keys: readonly string[], clearSelection = false): void {
    if (this.#structureSave.saving) return;
    const members = this.#selectedMembers(keys);
    if (members.length === 0) return;
    this.#productEditor.cancelRead();
    const undoable = this.deletingSection === null && this.removingSelected === null;
    this.#removalNotice = { key: keys[0]!, name: members[0]!.name, count: members.length };
    this.#structureSave.draft.remove(members, undoable);
    if (this.#structureSave.draft.structure?.nodes.length === 0 && this.#focusReturn === null)
      this.#returnFocusTo([], this.removingSelected === null);
    this.removingSelected = null;
    this.deletingSection = null;
    if (clearSelection) this.structureSelected = [];
    this.#structureSave.changed();
  }

  #inTreeOrder(keys: readonly string[]): string[] {
    return ownedKeys(this.structure?.nodes ?? []).filter((key) => keys.includes(key));
  }

  /** Top level first, then the sections the menu owns, less each moved section and all below it. */
  #moveDestinations(keys: readonly string[]): { value: string; label: string; path: string[] }[] {
    const nodes = this.structure?.nodes ?? [];
    const excluded = new Set(
      keys.flatMap((key) => {
        const node = nodeAt(this.structure, key.split("/"));
        return node && !node.includedMenuId ? sectionIdsWithin(node) : [];
      }),
    );
    return [
      { value: this.#targetAt([]).listId, label: t("menus.move_top_level"), path: [] },
      ...ownedSections(nodes)
        .filter(({ sectionId }) => !excluded.has(sectionId))
        .map(({ sectionId, trail }) => ({
          value: sectionId,
          label: trail.map((node) => this.#nodeName(node)).join(PATH_SEPARATOR),
          path: trail.map((node) => node.memberId),
        })),
    ];
  }

  #trackMoveDraft(): void {
    if (this.movingSelected === null || !this.isConnected) {
      this.#moveScope?.dispose();
      this.#moveScope = undefined;
      return;
    }
    if (this.#moveScope) return;
    this.#moveScope = draftScopeFor<string>(this, {
      id: this.#moveId,
      parent: this,
      current: () => this.moveDestination,
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: (value) => {
        this.moveDestination = value;
      },
    }).scope;
    this.#moveScope.commit("");
  }

  readonly #beforeMoveClose = async (reason: LeaveReason) =>
    !this.busy && this.#beforeDraftClose(this.#moveId, reason);

  async #beforeDraftClose(scope: object, reason: LeaveReason): Promise<boolean> {
    const leave = leaveCoordinatorFor(this);
    return (
      !leave || (await leave.request({ scopes: [scope], reason, proceed() {} })) === "proceeded"
    );
  }

  #openMove(keys: string[]): void {
    this.moveSelectedError = "";
    this.moveDestination = "";
    this.movingSelected = keys;
  }

  async #moveSelected(): Promise<void> {
    const keys = this.movingSelected;
    const destination = this.moveDestination;
    if (
      !keys ||
      this.busy ||
      this.#structureSave.saving ||
      !destination ||
      saveActionState(this.#moveScope).unchanged
    )
      return;
    const members = this.#selectedMembers(keys).map(({ listId, memberId }) => ({
      listId,
      memberId,
    }));
    if (!this.#structureSave.draft.move(members, destination)) {
      this.moveSelectedError = codeMessage("menu_section.member_duplicate");
      return;
    }
    this.#moveScope?.commit(destination);
    this.movingSelected = null;
    this.structureSelected = [];
    this.#structureSave.changed();
    const path = this.#moveDestinations([]).find(({ value }) => value === destination)?.path;
    if (path) this.#edit(path);
    await this.updateComplete;
    if (this.structureSelecting)
      this.renderRoot.querySelector<HTMLElement>('[data-test="select"]')?.focus();
    else if (path && members[0])
      this.renderRoot
        .querySelector("dashboard-menu-structure-table")
        ?.focusRowMenu([...path, members[0].memberId].join("/"));
  }

  async #leaveSelecting(): Promise<void> {
    this.structureSelected = [];
    this.structureSelecting = false;
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>('[data-test="select"]')?.focus();
  }

  readonly #lateScheduleRefusalFor = (name: string): (() => void) => {
    const reportLateSave = this.reportLateSave;
    return () => {
      if (this.isConnected) this.memberError = fill("menus.schedule_not_saved", { name });
      else reportLateSave?.(name);
    };
  };

  #renderPreview() {
    return html`<dashboard-menu-preview
      .active=${this.view === "preview"}
      .api=${this.api}
      .menuId=${this.menuId!}
      .lateRefusalFor=${this.#lateScheduleRefusalFor}
      .heading=${this.#publicationHeading}
      menuName=${this.#menuName()}
      .includedBy=${this.structure?.includedBy ?? []}
      .rootMedia=${this.structure?.root}
      .placeableSetMenus=${this.structure?.placeableSetMenus ?? []}
      .status=${this.status}
      .preview=${this.preview}
      .failed=${this.previewError !== null}
      .connectionShown=${this.#editorConnection}
      .previewUnreachable=${isUnreachableReadError(this.previewError?.error)}
      .failureReason=${this.previewResetRequired ? codeMessage("menu.reset_required") : ""}
      .publishing=${this.publishing.has(this.menuId!)}
      .result=${this.publishResult}
      @wt-preview-clashes=${(event: Event) => {
        event.stopPropagation();
        this.#open(this.menuId!, "structure", "clashes");
      }}
      @wt-menu-publish=${(event: CustomEvent<{ hash: string }>) => {
        event.stopPropagation();
        void this.#publish(event.detail.hash);
      }}
      .retryRead=${() => this.#retryMenu()}
      @wt-preview-retry=${(event: Event) => {
        event.stopPropagation();
        void this.#watchPreview(this.menuId!);
      }}
    ></dashboard-menu-preview>`;
  }

  #renderHome() {
    const loadError =
      this.homeLoadError &&
      !(this.#editorConnection && isUnreachableReadError(this.homeLoadError.error))
        ? html`<div data-test="home-load-error">
            ${dashboardReadNotice(this.homeLoadError.error, () => this.#retryMenu(), t("home.error"))}
          </div>`
        : nothing;
    const home = this.#homeSave.home;
    if (home === null)
      return html`${loadError}${
        this.homeLoadError ? nothing : this.#homeRead.render("home-loading")
      }`;
    return html`${loadError}
      <wt-segmented-control
        class="home-settings"
        data-test="home-settings"
        name="home-order"
        label=${t("home.order")}
        .value=${home.order}
        .options=${HOME_ORDERS.map((value) => ({
          value,
          label: t(value === "home_first" ? "home.block_shortcuts" : "home.block_menu"),
        }))}
        ?disabled=${this.busy || this.#homeSave.saving}
        equal-width
        @wt-change=${(event: CustomEvent<{ value: HomeOrder }>) => {
          event.stopPropagation();
          this.#homeSave.setOrder(event.detail.value);
        }}
      ></wt-segmented-control>
      ${this.#renderHomePreview(home)}`;
  }

  #renderHomePreview(home: MenuHome) {
    if (this.preview !== null)
      return html`<dashboard-device-home-preview
        .document=${this.preview.document}
        .order=${home.order}
        .shortcuts=${home.shortcuts}
        .busy=${this.busy || this.#homeSave.saving}
        @wt-shortcut-add=${(event: Event) => {
          event.stopPropagation();
          this.#openShortcutPicker();
        }}
        @wt-shortcut-remove=${(event: CustomEvent<{ memberId: string }>) => {
          event.stopPropagation();
          this.#removeHomeShortcut(event.detail.memberId);
        }}
        @wt-shortcut-move=${(event: CustomEvent<{ memberId: string; to: number }>) => {
          event.stopPropagation();
          if (!this.busy) this.#homeSave.move(event.detail.memberId, event.detail.to);
        }}
      ></dashboard-device-home-preview>`;
    if (!this.previewError) return this.#homePreviewRead.render("home-preview-loading");
    if (
      isUnreachableReadError(this.previewError.error) &&
      (this.#editorConnection || isUnreachableReadError(this.homeLoadError?.error))
    )
      return nothing;
    return html`<div data-test="home-preview-error">
      ${dashboardReadNotice(this.previewError.error, () => this.#retryMenu(), this.previewResetRequired ? undefined : t("home.preview_error"))}
    </div>`;
  }

  #renderShortcutPicker() {
    return html`<wt-modal
      size="compact"
      data-test="add-shortcut"
      .open=${this.addingShortcut}
      .beforeClose=${leaveCoordinatorFor(this) ? this.#beforeShortcutsClose : undefined}
      heading=${t("home.add_shortcuts")}
      @keydown=${this.#guardEscape}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (event.target !== event.currentTarget) return;
        this.addingShortcut = false;
        this.#windowClosed();
      }}
    >
      ${
        this.addingShortcut
          ? html`<dashboard-home-shortcut-picker
              .options=${this.#homeSave.options()}
              @wt-shortcuts-add=${(event: CustomEvent<{ values: string[] }>) => {
                event.stopPropagation();
                this.#addShortcuts(event.detail.values);
              }}
              ><wt-button
                slot="cancel"
                variant="secondary"
                data-test="add-shortcut-cancel"
                @click=${() =>
                  void this.renderRoot
                    .querySelector<HTMLElementTagNameMap["wt-modal"]>(
                      'wt-modal[data-test="add-shortcut"]',
                    )!
                    .requestClose("cancel")}
                >${t("action.cancel")}</wt-button
              ></dashboard-home-shortcut-picker
            >`
          : nothing
      }
    </wt-modal>`;
  }

  #renderLiveWords() {
    const words = this.statusError
      ? t("menus.status_error")
      : this.status === null
        ? this.#headingRead.view === "quiet"
          ? nothing
          : menuEditorNamePlaceholder
        : liveWords(this.status, this.now);
    return html`<span class="live" data-test="menu-status">${words}</span>${
        !this.statusError && this.status?.state === "changed"
          ? html`<span class="unpublished" data-test="unpublished-changes"
              ><dashboard-status-dot tone="warning"></dashboard-status-dot>${t(
                "menu_status.changed",
              )}</span
            >`
          : nothing
      }`;
  }

  #renderReviewAction() {
    const dirty = this.view === "structure" && this.#structureSave.draft.dirty;
    if (
      !dirty &&
      (this.statusError ||
        (this.status?.state !== "changed" && this.status?.state !== "unpublished"))
    )
      return nothing;
    return html`<wt-button
      class="review-publish"
      data-test="review-publish"
      variant=${dirty ? "secondary" : "primary"}
      .disabled=${this.#structureSave.saving}
      @click=${async () => {
        if (dirty) this.structureReview = true;
        else await this.#reviewSaved();
      }}
      >${t("menus.review_publish")}</wt-button
    >`;
  }

  async #saveStructure(review = false): Promise<void> {
    const menuId = this.menuId;
    if (menuId === null || this.busy || this.view !== "structure") return;
    this.structureReview = false;
    const nameDrop = this.#structureDropNames();
    if (await this.#structureSave.save(menuId, () => this.#refresh(), nameDrop))
      if (review && this.menuId === menuId && this.view === "structure") await this.#reviewSaved();
  }

  #structureDropNames(): (drop: MenuStructureSaveResult["dropped"][number]) => string {
    const members = new Map(
      this.#selectedMembers(ownedKeys(this.structure?.nodes ?? [])).map(({ memberId, name }) => [
        memberId,
        name,
      ]),
    );
    const products = new Map(this.products.map((product) => [product.id, product]));
    return (drop) => {
      if ("memberId" in drop) return members.get(drop.memberId) ?? t("members.missing");
      const product = products.get(drop.productId);
      const variant = product?.variants?.find(({ id }) => id === drop.variantId);
      if (variant && product) return [product.name, variant.name].join(PATH_SEPARATOR);
      return product?.name ?? t("members.missing");
    };
  }

  async #reviewSaved(): Promise<void> {
    const menuId = this.menuId;
    if (!navigationGuardFor(window)) this.#showView("preview");
    const outcome = await this.#url.write({ view: "preview", ...clearStructureAddress });
    if (outcome !== undefined && outcome !== "proceeded") return;
    await this.updateComplete;
    if (this.isConnected && this.menuId === menuId && this.view === "preview")
      this.renderRoot.querySelector<HTMLElement>(".heading h1")?.focus();
  }

  #renderPublicationActions(menuId: string, name: string) {
    const preview = this.preview;
    if (this.previewError || preview === null) return nothing;
    const panel = () =>
      this.view === "preview" &&
      this.menuId === menuId &&
      this.preview === preview &&
      !this.previewError
        ? this.renderRoot.querySelector("dashboard-menu-preview")
        : null;
    const schedule = this.scheduleAvailable
      ? scheduleAction(preview, (event) =>
          panel()
            ?.shadowRoot?.querySelector("dashboard-menu-publications")
            ?.openSchedule(event.currentTarget as HTMLElement, preview),
        )
      : nothing;
    const publish = publishAction(preview, this.publishing.has(menuId), name, (event) =>
      panel()?.requestPublish(event, preview),
    );
    return schedule === nothing && publish === nothing ? nothing : html`${schedule}${publish}`;
  }

  #renderClashes(menuId: string) {
    if (this.view === "preview" || this.statusError) return nothing;
    const clashes = this.status?.clashes ?? 0;
    if (!clashes) return nothing;
    const waits =
      clashes === 1
        ? t("menus.publish_waits_clash")
        : t("menus.publish_waits_clashes").replace("{count}", String(clashes));
    return html`<p class="status-line" data-test="menu-clashes">
      <a
        class="clashes"
        data-test="status-clashes"
        href=${menuClashesAddress(menuId)}
        @click=${(event: MouseEvent) => {
          if (this.view !== "structure") {
            this.#openTab(event, menuId, "structure", "clashes");
          } else if (!leftToBrowser(event)) {
            event.preventDefault();
            this.#rewriteStructureAddress(this.#url.read("section"), "clashes");
          }
        }}
        >${waits}</a
      >
    </p>`;
  }

  #newSectionColor(): CalendarColour | null {
    const structure = this.structure;
    if (!structure || this.creatingSection?.listId !== structure.rootSectionId) return null;
    return firstUnusedCalendarColour(
      structure.nodes.flatMap((node) =>
        node.ref.kind === "section" && node.ownerMenuId === this.menuId && node.color
          ? [{ colour: node.color }]
          : [],
      ),
    );
  }

  #includeOptions() {
    if (!this.placingSetMenu)
      return (this.structure?.includable ?? []).map(({ rootSectionId, name }) => ({
        value: rootSectionId,
        label: name,
      }));
    const placed = new Set(
      placesOf(this.structure, this.includingMenu?.listId ?? "")
        .at(0)
        ?.flatMap(({ ref }) => (ref.kind === "set_menu" ? [ref.menuId] : [])),
    );
    return (this.structure?.placeableSetMenus ?? []).flatMap(({ id, name }) =>
      placed.has(id) ? [] : [{ value: id, label: name }],
    );
  }

  #renderNewSection() {
    const includeLabel = t(this.placingSetMenu ? "menus.set_menu_kind" : "menus.include_menu");
    return html`<dashboard-section-details-form
        data-test="section-form"
        .open=${this.creatingSection !== null || this.editingSection !== null}
        .busy=${this.busy}
        .api=${this.api}
        .languages=${currentContentLanguages()}
        .unsaved=${this.editingSection !== null && !this.#structureSave.draft.hasSavedSection(this.editingSection.id)}
        .value=${this.editingSection}
        .startColor=${this.#newSectionColor()}
        .colourUsers=${this.creatingSection || this.editingSection ? menuSectionColourUsers(this.structure, this.menuId, this.editingSection?.id) : []}
        heading=${this.editingSection ? t("menus.edit_section") : fill("menus.new_section_heading", { list: this.creatingSection?.name ?? "" })}
        @wt-close=${{
          // The form stops its dialog's close, so it is caught on its way in.
          handleEvent: () => this.#windowClosed(),
          capture: true,
        }}
        @wt-submit=${(event: CustomEvent<SectionInput>) => {
          event.stopPropagation();
          this.#saveSection(event.detail);
        }}
        @wt-cancel=${(event: Event) => {
          event.stopPropagation();
          this.creatingSection = null;
          void this.#closeSectionEditor();
        }}
      ></dashboard-section-details-form>
      ${this.#formModal({
        test: "include",
        open: this.includingMenu !== null,
        heading: this.placingSetMenu ? t("menus.add_set_menu") : includeLabel,
        body: html`<wt-combobox
          name=${this.placingSetMenu ? "set-menu" : "included-menu"}
          required
          label=${includeLabel}
          search="auto"
          searchPlaceholder=${t("categories.combobox_search")}
          noResultsLabel=${t("categories.combobox_no_results")}
          placeholder=${t(this.placingSetMenu ? "menus.choose_set_menu" : "menus.choose_menu")}
          .options=${this.#includeOptions()}
          .value=${this.includedRoot}
          .disabled=${this.busy}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            this.includedRoot = event.detail.value;
            if (this.includedRoot) void this.#includeMenu();
          }}
        ></wt-combobox>`,
        close: () => {
          this.includingMenu = null;
        },
        closed: () => this.#windowClosed(),
      })}
      ${this.#renderStructureRemoval(false)} ${this.#renderStructureRemoval(true)}
      ${this.#renderMoveSelected()}`;
  }

  #renderMoveSelected() {
    const keys = this.movingSelected ?? [];
    const open = this.movingSelected !== null;
    const save = saveActionState(this.#moveScope);
    const blocked = save.unchanged || !this.moveDestination;
    const close = () => {
      this.movingSelected = null;
    };
    const message = open ? this.moveSelectedError : "";
    return html`<wt-modal
      size="compact"
      data-test="move-selected"
      .open=${open}
      .beforeClose=${leaveCoordinatorFor(this) ? this.#beforeMoveClose : undefined}
      heading=${countOf("folders.move_heading", keys.length)}
      @keydown=${this.#guardEscape}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (event.target !== event.currentTarget) return;
        if (!this.busy) close();
      }}
    >
      ${
        open
          ? html`<wt-combobox
              name="destination"
              required
              label=${t("folders.destination")}
              searchPlaceholder=${t("categories.combobox_search")}
              noResultsLabel=${t("categories.combobox_no_results")}
              .options=${this.#moveDestinations(keys).map(({ value, label }) => ({ value, label }))}
              .value=${this.moveDestination}
              .disabled=${this.busy}
              @wt-change=${(event: CustomEvent<{ value: string }>) => {
                event.stopPropagation();
                if (this.busy || this.movingSelected === null) return;
                this.moveDestination = event.detail.value;
                this.#moveScope?.changed();
              }}
            ></wt-combobox>`
          : nothing
      }
      <wt-form-actions slot="footer" .error=${message}
        ><wt-button
          slot="cancel"
          variant="secondary"
          data-test="move-selected-cancel"
          .disabled=${this.busy}
          @click=${() => {
            if (this.busy) return;
            if (leaveCoordinatorFor(this))
              void this.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
                '[data-test="move-selected"]',
              )!.requestClose("cancel");
            else close();
          }}
          >${t("action.cancel")}</wt-button
        ><wt-button
          variant=${save.variant}
          data-test="move-selected-save"
          .disabled=${this.busy || this.#structureSave.saving || blocked}
          @click=${() => void this.#moveSelected()}
          >${t("menus.move_selected_confirm")}</wt-button
        ></wt-form-actions
      >
    </wt-modal>`;
  }

  #renderStructureRemoval(bulk: boolean) {
    const section = this.deletingSection;
    const keys = bulk ? this.removingSelected : section && [section.join("/")];
    const members = this.#selectedMembers(keys ?? []);
    const name = members[0]?.name ?? "";
    const hasChildren = section && nodeAt(this.structure, section)?.children?.length;
    const count = members.length;
    const blocked = this.busy || this.#structureSave.saving;
    return html`<wt-delete-dialog
      data-test=${bulk ? "remove-selected" : "delete-section"}
      .open=${keys !== null}
      .impact=${keys && { target: { id: keys[0], name }, refusals: [], ends: [], removes: [] }}
      .copy=${{
        heading: bulk
          ? fill(
              count === 1 ? "menus.remove_selected_heading_one" : "menus.remove_selected_heading",
              {
                count: String(count),
              },
            )
          : fill("menus.delete_heading", { name }),
        summary: () => ({
          sentence: bulk
            ? t("menus.delete_sections_note")
            : t(hasChildren ? "menus.remove_section_contents" : "menus.empty_section"),
          ends: bulk
            ? members.map(({ name, list }) => fill("menus.remove_selected_from", { name, list }))
            : [],
          note: t(bulk && count > 1 ? "menus.removals_on_save" : "menus.section_removal_on_save"),
        }),
        ends: t("action.delete_changes"),
        refusals: "",
        cancel: t("action.cancel"),
        confirm: t("action.delete"),
        retry: t("menus.retry"),
        loading: t("menus.loading"),
        refusal: () => "",
      }}
      .confirmDisabled=${blocked}
      .dismissible=${!blocked}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (bulk) this.removingSelected = null;
        else this.deletingSection = null;
        this.#windowClosed();
      }}
      @wt-delete-confirm=${async (event: Event) => {
        event.stopPropagation();
        if (blocked || !keys) return;
        const dialog = event.currentTarget as HTMLElementTagNameMap["wt-delete-dialog"];
        this.#removeRows(keys, bulk);
        await this.updateComplete;
        await dialog.updateComplete;
        await dialog.shadowRoot!.querySelector("wt-modal")?.updateComplete;
        this.#windowClosed();
      }}
    ></wt-delete-dialog>`;
  }

  #keepTabStopAboveUndo(event: KeyboardEvent): void {
    if (event.key !== "Tab" || !this.#structureSave.draft.canUndoRemoval) return;
    // Native Tab moves focus after keydown, possibly below the sticky bar.
    requestAnimationFrame(() => {
      const footer = this.renderRoot.querySelector(".structure-actions");
      const focus = this.#focusedElement();
      if (!footer || footer.matches(":focus-within") || !(focus instanceof HTMLElement)) return;
      const bounds = footer.getBoundingClientRect();
      if (bounds.height && focus.getBoundingClientRect().bottom > bounds.top)
        focus.scrollIntoView({ block: "center", inline: "nearest" });
    });
  }

  #renderStructureUndo() {
    const draft = this.#structureSave.draft;
    const { key, name, count } = this.#removalNotice;
    return html`<wt-toast
      class="structure-undo"
      slot="above"
      variant="bar"
      .open=${draft.canUndoRemoval}
      .duration=${0}
      .message=${
        draft.raisedCount
          ? this.#raise.notice(draft.raisedCount)
          : count === 1
            ? fill("menus.removed_one", { name })
            : fill("menus.removed_many", { count: String(count) })
      }
    >
      <button
        slot="action"
        type="button"
        @click=${() => {
          const raised = draft.raisedCount;
          draft.undoRemoval();
          this.#returnFocusTo(raised ? [] : key.split("/"), true);
          this.#structureSave.changed();
        }}
      >
        ${t("menus.undo_removal")}
      </button>
    </wt-toast>`;
  }

  #renderAddProducts() {
    const target = this.addingProducts;
    return html`<wt-modal
      size="standard"
      data-test="add-products"
      .open=${target !== null}
      .beforeClose=${leaveCoordinatorFor(this) ? this.#beforeProductsClose : undefined}
      heading=${fill("sections.add_products_heading", { name: target?.name ?? "" })}
      @keydown=${this.#guardEscape}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (event.target !== event.currentTarget) return;
        if (!this.busy) this.addingProducts = null;
        this.#windowClosed();
      }}
    >
      ${
        target !== null
          ? html`<dashboard-section-add-products
              .products=${this.#addable}
              .categories=${this.categories}
              .inSection=${this.#pickerHeld}
              .onMenu=${target.menuId === this.menuId ? this.#onMenu : null}
              .busy=${this.busy}
              @wt-add-products=${(event: CustomEvent<{ productIds: string[] }>) => {
                event.stopPropagation();
                this.#addProducts(event.detail.productIds);
              }}
              ><wt-button
                slot="cancel"
                variant="secondary"
                data-test="add-products-cancel"
                .disabled=${this.busy}
                @click=${() => {
                  if (leaveCoordinatorFor(this))
                    void this.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
                      '[data-test="add-products"]',
                    )!.requestClose("cancel");
                  else this.addingProducts = null;
                }}
                >${t("action.cancel")}</wt-button
              ></dashboard-section-add-products
            >`
          : nothing
      }
    </wt-modal>`;
  }

  #renderEditor(menuId: string) {
    const menu = this.#selectedMenu();
    const name = menu?.name ?? "";
    const parent = t("menus.title");
    return html`${menuEditorHeading({
      href: "/menus",
      parent,
      title: html`<h1 tabindex="-1" aria-label=${name ? nothing : parent}>
        ${name || menuEditorNamePlaceholder}
      </h1>`,
      back: () => this.#backToList(),
      status: this.#renderLiveWords(),
      refusal:
        this.view === "preview"
          ? formMessage(
              this.publishResult?.kind === "stale"
                ? codeMessage("menu.changed_since_preview")
                : this.publishResult?.kind === "failed"
                  ? publishFailure(name, this.status, this.publishResult.reason)
                  : "",
            )
          : nothing,
      actions:
        this.view === "preview"
          ? this.#renderPublicationActions(menuId, name)
          : this.#renderReviewAction(),
    })}
    ${
      this.#headingRead.view === "waiting" &&
      this.#structureRead.view !== "waiting" &&
      this.#homeRead.view !== "waiting" &&
      this.#homePreviewRead.view !== "waiting"
        ? firstReadNotice(this.#headingRead.view, readStateCopy(currentLocale()), undefined, true)
        : nothing
    }
    ${this.#renderLoadState()} ${this.#structureSave.dropNotice()}
    ${this.#renderFullMenuEditor(menuId, name)}
    ${
      this.view === "structure" && this.#structureSave.draft.structure !== null
        ? this.#structureSave.actions(
            () => void this.#saveStructure(),
            this.busy,
            this.#renderStructureUndo(),
          )
        : nothing
    }
    ${
      this.view === "home" && this.#homeSave.home !== null
        ? this.#homeSave.actions(
            () => void this.#homeSave.save(menuId, () => this.#refresh()),
            this.busy,
          )
        : nothing
    }
    ${this.#structureSave.reviewDialog(
      this.structureReview,
      () => (this.structureReview = false),
      () => void this.#saveStructure(true),
    )}`;
  }

  #renderStatusFailure() {
    const selected = this.#menuReadParts().includes("status") ? this.statusError : null;
    const included = this.structure?.includedBy.length ? this.statusesError : null;
    const failure =
      codeOf(selected?.error) === "menu.reset_required" ? selected : (included ?? selected);
    if (
      !failure ||
      this.#tabStatusOutage ||
      this.#editorConnection ||
      (this.view === "structure" && this.structureError)
    )
      return nothing;
    return dashboardReadNotice(
      failure.error,
      () => (selected ? this.#retryMenu() : this.#watchListStatuses()),
      t(failure === included ? "menus.statuses_error" : "menus.publication_error"),
    );
  }

  #renderFullMenuEditor(menuId: string, name: string) {
    const refusal = this.#memberRefusals.render(this.memberError, t("action.close"));
    const previewHref = tabAddress(menuId, "preview");
    const openPreview = (event: MouseEvent) => this.#openTab(event, menuId, "preview");
    return html`${this.#renderClashes(menuId)} ${this.#renderStatusFailure()}
      <wt-tabs
        data-test="menu-tabs"
        label=${name || t("menus.title")}
        .value=${this.view}
        .items=${guard([currentLocale()], () => [
          { key: "structure", label: t("menus.tab_structure") },
          { key: "home", label: t("menus.tab_home") },
          { key: "preview", label: t("menus.tab_preview") },
          { key: "customer-menu", label: t("menus.tab_customer_menu") },
        ])}
        @wt-tab-change=${(event: CustomEvent<{ value: string }>) => {
          if (event.target !== event.currentTarget || !isTab(event.detail.value)) return;
          if (navigationGuardFor(window)) {
            (event.currentTarget as HTMLElementTagNameMap["wt-tabs"]).value = this.view;
          } else {
            this.#setClashAddress(false);
            this.#showView(event.detail.value);
          }
          void this.#url.write({ view: event.detail.value, ...clearStructureAddress });
        }}
      >
        <div slot="structure" @keydown=${this.#keepTabStopAboveUndo}>
          ${this.view === "structure" ? refusal : nothing} ${this.#renderStructure()}
        </div>
        <div slot="home" class="home">
          ${this.view === "home" ? refusal : nothing}${this.#renderHome()}
        </div>
        <div slot="preview">
          ${this.view === "preview" ? refusal : nothing}${this.#renderPreview()}
        </div>
        <div slot="customer-menu" class="online-editor">
          ${this.view === "customer-menu" ? refusal : nothing}
          ${
            this.view === "customer-menu"
              ? renderCustomerOnlineEditor({
                  api: this.api,
                  menuId,
                  menuName: name,
                  status: this.status,
                  defaultLanguage: this.contentLanguages?.defaultLanguage ?? "en",
                  previewHref,
                  openPreview,
                  online: this.#onlineSave,
                  busy: this.busy,
                  cloud: this.menuCloud,
                  cloudFailure: this.menuCloudError,
                  retryPublication: () => this.#tabStatusOutage && this.#retryMenu(),
                  retryCloud: () => this.#watchMenuCloud(),
                })
              : nothing
          }
        </div>
      </wt-tabs>
      ${this.#renderNewSection()}
      ${renderIncludeEditor({
        node: this.editingInclude ?? undefined,
        unsaved:
          this.editingInclude !== null &&
          !this.#structureSave.draft.hasSavedPlacement(this.editingInclude.memberId),
        structure: this.structure,
        menuId: this.menuId,
        menuName: this.editingInclude ? this.#nodeName(this.editingInclude) : "",
        busy: this.busy,
        api: this.api,
        closed: () => this.#windowClosed(),
        save: (input) => this.#saveInclude(input),
        cancel: () => void this.#closeIncludeEditor(),
      })}
      ${this.#raise.render(this.#structureSave, this.products, this.#menuName())}
      ${this.#renderAddProducts()} ${this.#renderShortcutPicker()}
      ${this.#productEditor.render(this.#canOpenProduct && this.view === "structure")}`;
  }

  override render() {
    return this.menuId === null ? this.#renderList() : this.#renderEditor(this.menuId);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-menus-screen": MenusScreen;
  }
}
