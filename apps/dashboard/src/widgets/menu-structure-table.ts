import { DragEdgeScroll } from "@waitron/ui/src/drag-edge-scroll.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { tableNoMatches } from "@waitron/dashboard-kit";
import {
  foldForSearch,
  textSearch,
  type TextSearch,
  categoryColor,
  formatMoney,
} from "@waitron/shared";
import {
  itemEditLink,
  rowActionTail,
  baseStyles,
  reorder,
  visuallyHiddenStyles,
  type DataTableColumn,
  type WtDataTable,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import { memberName } from "./member-names.js";
import {
  blockClickAfterDrag,
  TreePointerDrag,
  clearDragMarks,
  treeDragCopy,
  treeDragDetails,
  lastShownRow,
  markDragging,
  markGap,
  markInto,
  placeTreeDragCopy,
  shownRow,
  treeDragStyles,
  type TreeDragCopy,
  type DropGap,
} from "./tree-drag.js";
import { productMedia, productMediaFrame, productMediaStyles } from "./product-media.js";
import { countOf } from "./count-text.js";
import { PATH_SEPARATOR } from "./category-form.js";
import { swatchPartStyles } from "./swatch-styles.js";
import { folderFrame, menuTreeCell, menuTreeStyles } from "./menu-tree-presentation.js";
import {
  FOLLOWING_FOLDER,
  folderPresentation,
} from "@waitron/menu/src/include-folder-presentation.js";
import type { CalendarColour, MemberRef, Presentation } from "@waitron/shared";
import { structureRowStyles, sectionCountNote } from "./menu-structure-row-presentation.js";
import {
  structurePriceCell,
  narrowUsualPriceNote,
  type StructurePricing,
} from "./menu-structure-price-cell.js";
import { structurePriceKey } from "./menu-structure-draft.js";
import { structureFilters, structurePriceFilter } from "./menu-structure-filters.js";
import type { Product } from "../api/client.js";
import type { CategorySummary } from "../api/catalog-api.js";
import type { MenuStructureNode, MenuSummary } from "../api/menu-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { setMenuAddress } from "../navigation.js";
import { structureProductEditLink, structureSourceLink } from "./menu-structure-edit-link.js";

/** A section node's own customer-facing presentation, before any include's folder applies. */
export function ownPresentation(node: MenuStructureNode): Presentation {
  return { names: node.names ?? {}, image: node.image ?? null, color: node.color ?? null };
}

const gripSpace = html`<span part="grip-space" aria-hidden="true"
  ><wt-icon name="grip"></wt-icon
></span>`;
const TOP_LIST = "";
/** The menu's own row. It stays out of the map of member rows, so every sibling, drag and move
 * helper sees members only. */
export const ROOT_KEY = "root";

const sameRef = (a: MemberRef, b: MemberRef): boolean => {
  if (a.kind === "set_menu") return b.kind === "set_menu" && a.menuId === b.menuId;
  if (a.kind === "product") return b.kind === "product" && a.productId === b.productId;
  return b.kind === "section" && a.sectionId === b.sectionId;
};

const holds = (members: MenuStructureNode[], ref: MemberRef): boolean =>
  members.some((member) => sameRef(member.ref, ref));

/** A section can be drawn in several places, so what lies inside a member is told by section id. */
export function sectionIdsWithin(node: MenuStructureNode): string[] {
  return node.ref.kind === "section"
    ? [node.ref.sectionId, ...(node.children ?? []).flatMap(sectionIdsWithin)]
    : [];
}

/** Where a release would put the dragged member: beside a sibling (a reorder), at the end of a
 * closed section's list, or beside a row of another list. */
type Drop =
  | { kind: "sibling"; key: string }
  | { kind: "into"; key: string }
  | { kind: "beside"; key: string; side: "before" | "after" };

const sameDrop = (a: Drop | undefined, b: Drop | undefined): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

interface Row {
  kind: "member";
  /** The member ids from the menu's top level to this member, joined with `/`. */
  key: string;
  /** ROOT_KEY for a member of the menu's own top level. */
  parentKey: string;
  path: string[];
  node: MenuStructureNode;
  name: string;
  /** The name of the list holding this member: the menu's, or its section's. */
  holder: string;
  /** Which list holds this member: TOP_LIST, or its section's id. */
  list: string;
  /** Inside an included menu, which is edited only from its own page. */
  readOnly: boolean;
  variant?: Product["variants"][number];
}

/** The menu itself, above its members. It holds the top level's adds and is never a member. */
type RootRow = {
  kind: "root";
  key: typeof ROOT_KEY;
  parentKey: null;
  name: string;
  counts: string;
  image: string | null;
  color: string | null;
};

type TableRow = RootRow | Row;

const rowKey = (row: TableRow) => row.key;
const rowParent = (row: TableRow) => row.parentKey;

export type StructureAddAction = "new-section" | "include-menu" | "add-products" | "add-set-menu";

const ADDS: { action: StructureAddAction; test: string; label: () => string }[] = [
  { action: "new-section", test: "new-section", label: () => `${t("menus.new_section")}…` },
  { action: "include-menu", test: "include-menu", label: () => `${t("menus.include_menu")}…` },
  { action: "add-set-menu", test: "add-set-menu", label: () => t("menus.place_set_menu") },
  {
    action: "add-products",
    test: "open-add-products",
    label: () => `${t("sections.add_products")}…`,
  },
];

const samePath = (next: string[], previous: string[] | undefined): boolean =>
  previous !== undefined && next.join("/") === previous.join("/");

/**
 * A menu's structure as one tree table: every member in menu order, each place a section is shown keyed by its own path. The
 * widget only reports what the person asked for; the host owns every write.
 */
@customElement("dashboard-menu-structure-table")
export class MenuStructureTable extends LitElement {
  static override styles = [
    baseStyles,
    swatchPartStyles,
    menuTreeStyles,
    css`
      :host {
        display: block;
      }
      wt-data-table::part(drag-grip) {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        vertical-align: middle;
        width: var(--structure-grip-width);
        min-height: var(--wt-tap-min);
        padding: 0;
        border: 0;
        border-radius: var(--wt-radius-md);
        background: transparent;
        color: var(--wt-color-text);
        touch-action: none;
        user-select: none;
        cursor: var(--reorder-drag-cursor, grab);
      }
      wt-data-table::part(drag-grip):disabled {
        cursor: default;
        opacity: var(--wt-opacity-disabled);
      }
      /* The grip's own box and icon, unseen, so the row lines up by the same baseline as one with a
         grip. */
      wt-data-table::part(grip-space) {
        display: inline-flex;
        flex: none;
        align-items: center;
        justify-content: center;
        vertical-align: middle;
        width: var(--structure-grip-width);
        min-height: var(--wt-tap-min);
        visibility: hidden;
      }
      wt-data-table::part(search-name-line) {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: baseline;
        column-gap: var(--wt-space-2);
        max-inline-size: var(--search-name-room);
        overflow-wrap: anywhere;
      }
      wt-data-table::part(search-path) {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        min-inline-size: 0;
      }
      wt-data-table::part(note) {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      wt-data-table::part(count) {
        margin-inline-start: var(--wt-space-2);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      wt-data-table[narrow]::part(count) {
        display: block;
        margin-inline-start: 0;
      }
      wt-data-table[wrap-to-fit]::part(root-label) {
        min-inline-size: var(--wt-tap-min);
      }
      wt-data-table[wrap-to-fit]::part(tree-cell) {
        display: grid;
        grid-template-columns: var(--structure-arrow-slot) minmax(0, 1fr);
      }
      wt-data-table[wrap-to-fit]::part(folder-cell),
      wt-data-table[wrap-to-fit]::part(product-cell),
      wt-data-table[wrap-to-fit]::part(name-stack) {
        min-inline-size: 0;
        overflow-wrap: anywhere;
      }
      .empty-adds {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: var(--wt-space-2);
      }
      .reorder-status {
        ${visuallyHiddenStyles}
      }
    `,
    productMediaStyles,
    structureRowStyles,
    treeDragStyles,
  ];

  @property({ attribute: false }) nodes: MenuStructureNode[] = [];
  /** Where members' staff names and images come from. */
  @property({ attribute: false }) products: Product[] = [];
  /** With `defaultColor`, where a product without its own colour takes one from. */
  @property({ attribute: false }) menus: MenuSummary[] = [];
  @property({ attribute: false }) placeableSetMenus: readonly { id: string }[] = [];
  @property({ attribute: false }) categories: CategorySummary[] = [];
  @property({ attribute: false }) defaultColor: CalendarColour | null = null;
  @property({ attribute: false }) pricing?: StructurePricing;
  @property({ attribute: false }) sectionEditHref?: (id: string) => string | null;
  @property({ attribute: false }) placementEditHref?: (id: string) => string | null;
  @property({ attribute: false }) productEditHref?: (id: string, field?: "image") => string | null;
  @property({ attribute: false }) rowErrors: ReadonlyMap<string, string> = new Map();
  @property({ attribute: false }) menuImage: string | null = null;
  @property({ attribute: false }) menuColor: string | null = null;
  @property() menuName = "";
  /** The path of the current section; empty for the menu's own top level. */
  @property({
    attribute: false,
    hasChanged: (next: string[], previous?: string[]) => !samePath(next, previous),
  })
  current: string[] = [];
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) editProductsInPlace = false;
  /** Whether rows carry grips and can be moved. On by default, so a mount that wants a tree
   * without them passes `.reordering=${false}`. */
  @property({ type: Boolean, reflect: true }) reordering = true;
  @property() search = "";
  /** Whether rows the menu owns carry a box; the host owns which are ticked. */
  @property({ type: Boolean }) selecting = false;
  /** The ticked rows' keys. */
  @property({ attribute: false }) selected: string[] = [];
  @property({ attribute: false }) dragSelection?: (
    pressedKey: string,
    visibleKeys: ReadonlySet<string>,
  ) => readonly string[];

  #rowByKey = new Map<string, Row>();
  #productById = new Map<string, Product>();
  #setMenuById = new Map<string, MenuSummary>();
  #productNames = new Map<string, string>();
  #categoryById: ReadonlyMap<string, CategorySummary> = new Map();
  #sectionNames = new Map<string, string>();
  /** While the way to the current section is being opened, a closed row on it is not the person's. */
  #revealing = 0;
  /** Set once the current section was reported hidden, until the host names another. */
  #lostReported = false;
  /** Each list's order after moves the host has not answered yet, keyed by list, so every place a
   * section is shown agrees. */
  #order = new Map<string, string[]>();
  #refocus: { key: string; copy: number } | null = null;
  /** A move into another list, answered by the host reading the menu again: the grip to focus
   * then, the one it left if the move did not happen, and whether new nodes have arrived. */
  #movedFocus: { key: string; fallback: string; read: boolean } | null = null;
  @state() private announcement = "";
  get #drag() {
    const state = this.#pointerDrag.state;
    return state ? { ...state, ...state.data } : null;
  }
  get #target() {
    return this.#pointerDrag.target;
  }
  get #pointer() {
    return this.#pointerDrag.point;
  }
  readonly #pointerDrag = new TreePointerDrag<{ key: string; keys?: string[] }, Drop>({
    activate: (key) => this.#activateDrag(key),
    targetFor: (data, over) => this.#dropFor(data, over),
    sameTarget: sameDrop,
    moved: ({ data, starting }) => {
      if (starting) {
        const origin = shownRow(this.#table()!.shadowRoot!, data.key);
        if (origin)
          this.#edgeScroll.start(origin, this.#pointer, () => this.#pointerDrag.repaint());
      }
      this.#edgeScroll.update(this.#pointer);
      this.#placeCopy();
      this.#paint();
    },
    ended: () => {
      this.#edgeScroll.stop();
      this.dragCopy = null;
      this.#paint();
    },
    drop: (data, target) => this.#drop(data, target),
  });
  @state() private dragCopy: TreeDragCopy | null = null;

  #fitFrame = 0;
  readonly #pathResize = new ResizeObserver(() => this.#schedulePathFit());
  readonly #pathNarrow = new MutationObserver(() => this.#schedulePathFit());

  #watchPathWidth(): void {
    const table = this.#table()!;
    this.#pathResize.observe(table);
    this.#pathNarrow.observe(table, { attributes: true, attributeFilter: ["narrow"] });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.#watchPathWidth();
  }

  #schedulePathFit(): void {
    if (this.#fitFrame) return;
    this.#fitFrame = requestAnimationFrame(() => {
      this.#fitFrame = 0;
      const table = this.#table()!;
      table.wrapToFit = table.getBoundingClientRect().width < 800;
      const root = table.shadowRoot!;
      const scroll = root.querySelector<HTMLElement>(".scroll")!;
      const lines = [...root.querySelectorAll<HTMLElement>('[part~="search-name-line"]')];
      const rooms = lines.map((line) => {
        const cell = line.closest("td")!;
        const end = cell
          .closest("tr")!
          .querySelector('td[data-pinned="end"]')!
          .getBoundingClientRect().left;
        return Math.max(
          0,
          end -
            line.getBoundingClientRect().left -
            scroll.scrollLeft -
            parseFloat(getComputedStyle(cell).paddingInlineEnd),
        );
      });
      lines.forEach((line, index) =>
        line.style.setProperty("--search-name-room", `${rooms[index]}px`),
      );
    });
  }

  override disconnectedCallback(): void {
    this.#pathResize.disconnect();
    this.#pathNarrow.disconnect();
    cancelAnimationFrame(this.#fitFrame);
    this.#fitFrame = 0;
    if (this.#drag) this.#finishDrag();
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (
      (((changed.has("reordering") || changed.has("selecting")) && !this.#reorderable) ||
        changed.has("search")) &&
      this.#drag
    ) {
      const active = this.#drag.active;
      this.#finishDrag();
      if (active) blockClickAfterDrag(true);
    }
    if (changed.has("products")) {
      this.#productById = new Map(this.products.map((product) => [product.id, product]));
      this.#productNames = new Map(this.products.map(({ id, name }) => [id, name]));
    }
    if (changed.has("menus"))
      this.#setMenuById = new Map(
        this.menus.filter(({ kind }) => kind === "set_menu").map((menu) => [menu.id, menu]),
      );
    if (changed.has("categories"))
      this.#categoryById = new Map(this.categories.map((category) => [category.id, category]));
    if (changed.has("nodes")) {
      const names = new Map<string, string>();
      const walk = (nodes: MenuStructureNode[]) => {
        for (const node of nodes)
          if (node.ref.kind === "section") {
            names.set(node.ref.sectionId, node.internalName ?? t("members.missing"));
            walk(node.children ?? []);
          }
      };
      walk(this.nodes);
      this.#sectionNames = names;
      this.#order = new Map();
      if (this.#movedFocus) this.#movedFocus.read = true;
    }
    if (changed.has("current")) this.#lostReported = false;
  }

  protected override firstUpdated(): void {
    this.#watchPathWidth();
    this.#table()!.addController({
      hostUpdated: () => {
        this.#schedulePathFit();
        this.#checkCurrentShown();
        this.#restoreFocus();
        this.#restoreMovedFocus();
        if (this.#drag?.active) this.#paint();
      },
    });
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has("current") && this.current.length > 0) void this.#revealCurrent();
  }

  async #revealCurrent(): Promise<void> {
    const table = this.#table()!;
    this.#revealing++;
    try {
      await table.updateComplete;
      for (const key of ["root", ...this.#currentKeys()]) table.setExpanded(key, true);
    } finally {
      this.#revealing--;
    }
  }

  #currentKeys(): string[] {
    return this.current.map((_, index) => this.current.slice(0, index + 1).join("/"));
  }

  #checkCurrentShown(): void {
    if (this.isUpdatePending || this.search.trim() !== "") return;
    const table = this.#table()!;
    const keys = this.#currentKeys();
    if (this.#revealing > 0 || this.#lostReported || keys.length === 0) return;
    // A current section no longer in the menu is the host's to resolve.
    if (!this.#rowByKey.has(keys.at(-1)!)) return;
    const closed = table.isExpanded("root") ? keys.findIndex((key) => !table.isExpanded(key)) : 0;
    if (closed === -1) return;
    this.#lostReported = true;
    this.#send("wt-structure-edit", { path: this.current.slice(0, closed) });
  }

  readonly #expandChange = (event: CustomEvent<{ key: string; expanded: boolean }>): void => {
    event.stopPropagation();
    if (this.search.trim() !== "") return;
    const { key, expanded } = event.detail;
    if (key === "root") {
      if (!expanded && this.current.length > 0 && !this.#lostReported) {
        this.#lostReported = true;
        this.#send("wt-structure-edit", { path: [] });
      }
      return;
    }
    const row = this.#rowByKey.get(key);
    if (row === undefined || !this.#ownedSection(row)) return;
    if (expanded) {
      this.#send("wt-structure-edit", { path: row.path });
      return;
    }
    const current = this.current.join("/");
    if (current !== key && !current.startsWith(`${key}/`)) return;
    this.#lostReported = true;
    this.#send("wt-structure-edit", { path: row.path.slice(0, -1) });
  };

  #restoreFocus(): void {
    const pending = this.#refocus;
    if (pending === null) return;
    this.#refocus = null;
    this.#table()
      ?.shadowRoot?.querySelectorAll<HTMLElement>(`[data-test="drag-${CSS.escape(pending.key)}"]`)
      [pending.copy]?.focus();
  }

  /** Waits for the menu read again and for the host to stop being busy, which disables every grip,
   * and for the way to the current section to be opened, which draws the moved row. */
  #restoreMovedFocus(): void {
    const pending = this.#movedFocus;
    if (!pending?.read || this.busy || this.#revealing > 0) return;
    const table = this.#table()!;
    const key = this.#rowByKey.has(pending.key) ? pending.key : pending.fallback;
    if (this.#rowByKey.has(key)) {
      const path = key.split("/");
      let opening = false;
      for (let index = 1; index < path.length; index++) {
        const parent = path.slice(0, index).join("/");
        if (!table.isExpanded(parent)) {
          table.setExpanded(parent, true);
          opening = true;
        }
      }
      if (opening) return;
    }
    this.#movedFocus = null;
    table.shadowRoot!.querySelector<HTMLElement>(`[data-test="drag-${CSS.escape(key)}"]`)?.focus();
  }

  #siblingRows(row: Row): Row[] {
    return [...this.#rowByKey.values()].filter((other) => other.parentKey === row.parentKey);
  }

  /** While a search or filter hides rows, a grip moves only past the siblings the person can see. */
  #shownSiblingRows(row: Row): Row[] {
    const root = this.#table()!.shadowRoot!;
    return this.#siblingRows(row).filter((sibling) => shownRow(root, sibling.key) !== null);
  }

  /** Whether the list holding `row` already holds `ref`. */
  #listHolds(row: Row, ref: MemberRef): boolean {
    return holds(
      this.#siblingRows(row).map((other) => other.node),
      ref,
    );
  }

  #siblings(row: Row): string[] {
    return this.#siblingRows(row).map((other) => other.node.memberId);
  }

  #movable(key: string): Row | undefined {
    return this.#rowByKey.get(key);
  }

  #gripDown(event: PointerEvent, row: Row): void {
    if (this.busy || !this.#reorderable) return;
    // Keep the press from selecting text or starting the browser's own drag.
    if (this.#pointerDrag.start(event, row.key)) event.preventDefault();
  }

  readonly #edgeScroll = new DragEdgeScroll();

  #activateDrag(key: string): { key: string; keys?: string[] } | undefined {
    const drag: { key: string; keys?: string[] } = { key };
    const row = this.#movable(drag.key);
    if (!row) return undefined;
    if (this.selected.includes(this.#selectionKey(drag.key)) && this.dragSelection) {
      const visible = new Set(
        [...this.#table()!.shadowRoot!.querySelectorAll<HTMLElement>("tr[data-row-key]")].map(
          (row) => row.dataset.rowKey!,
        ),
      );
      const visibleBySelection = new Map<string, string>();
      for (const key of visible)
        if (!visibleBySelection.has(this.#selectionKey(key)))
          visibleBySelection.set(this.#selectionKey(key), key);
      visibleBySelection.set(this.#selectionKey(drag.key), drag.key);
      drag.keys = [
        ...new Set(
          this.dragSelection(this.#selectionKey(drag.key), new Set(visibleBySelection.keys())),
        ),
      ].flatMap((key) => {
        const shown = visibleBySelection.get(key);
        return shown ? [shown] : [];
      });
      if (!this.#dragRows(drag.keys)) return undefined;
    }
    const grouped = (drag.keys?.length ?? 0) > 1;
    const first = grouped ? (this.#rowByKey.get(drag.keys![0]!) ?? row) : row;
    const ref = first.node.ref;
    const image =
      ref.kind === "product"
        ? (this.#productById.get(ref.productId)?.image ?? null)
        : ref.kind === "section"
          ? folderPresentation(ownPresentation(first.node), first.node.folder ?? FOLLOWING_FOLDER)
              .image
          : null;
    this.dragCopy = {
      label: grouped ? fill("folders.drag_count", { count: String(drag.keys!.length) }) : row.name,
      image,
      folder: ref.kind === "section",
      ...treeDragDetails(shownRow(this.#table()!.shadowRoot!, first.key), grouped),
    };
    void this.updateComplete.then(() => this.#placeCopy());
    return drag;
  }

  #placeCopy(): void {
    const key = this.#drag?.key;
    if (key !== undefined)
      placeTreeDragCopy(
        this.renderRoot,
        shownRow(this.#table()!.shadowRoot!, key),
        this.#pointer.y,
      );
  }

  #drop(drag: { key: string; keys?: string[] }, target: Drop): void {
    const row = this.#movable(drag.key);
    const at = target && this.#rowByKey.get(target.key);
    if (row === undefined || this.busy || !target || !at) return;
    if (drag.keys) {
      const to = target.kind === "into" ? at.path : at.path.slice(0, -1);
      let position: number | undefined;
      if (target.kind !== "into") {
        const siblings = this.#siblingRows(at).filter((other) => !drag.keys!.includes(other.key));
        const after =
          target.kind === "beside"
            ? target.side === "after"
            : this.#siblingRows(at).findIndex((other) => other.key === at.key) >
              this.#siblingRows(at).findIndex((other) => other.key === row.key);
        position = siblings.findIndex((other) => other.key === at.key) + (after ? 1 : 0);
      }
      let movedPath = [row.node.memberId];
      for (const key of drag.keys) {
        const moved = this.#movable(key)!;
        if (moved.node.ref.kind !== "section") continue;
        const sectionId = moved.node.ref.sectionId;
        const ancestor = row.path.findIndex((_, index) => {
          const ref = this.#rowByKey.get(row.path.slice(0, index + 1).join("/"))?.node.ref;
          return ref?.kind === "section" && ref.sectionId === sectionId;
        });
        if (ancestor >= 0) {
          movedPath = [moved.node.memberId, ...row.path.slice(ancestor + 1)];
          break;
        }
      }
      this.#movedFocus = { key: [...to, ...movedPath].join("/"), fallback: row.key, read: false };
      this.#send(
        "wt-members-drop",
        position === undefined ? { keys: drag.keys, to } : { keys: drag.keys, to, position },
      );
      return;
    }
    if (target.kind === "sibling") {
      const to = this.#siblingRows(row).findIndex((sibling) => sibling.key === target.key);
      if (to >= 0) this.#move(row, to);
      return;
    }
    const from = row.path.slice(0, -1);
    const memberId = row.node.memberId;
    if (target.kind === "into") {
      this.#send("wt-member-move-into", { from, memberId, to: at.path });
      return;
    }
    const position =
      this.#siblings(at).indexOf(at.node.memberId) + (target.side === "after" ? 1 : 0);
    this.#send("wt-member-move-into", { from, memberId, to: at.path.slice(0, -1), position });
  }

  #finishDrag(): void {
    this.#pointerDrag.finish();
  }

  #dragRows(keys: readonly string[]): Row[] | undefined {
    if (keys.length === 0) return undefined;
    const rows = keys.map((key) => this.#movable(key));
    return rows.every((row): row is Row => row !== undefined && !row.readOnly) ? rows : undefined;
  }

  #dropFor(drag: { key: string; keys?: string[] }, over: string): Drop | undefined {
    if (!shownRow(this.#table()!.shadowRoot!, over, this.#pointer)) return undefined;
    if (!drag.keys) return this.#targetFor(drag.key, over);
    const rows = this.#dragRows(drag.keys);
    const at = this.#rowByKey.get(over);
    if (
      !rows ||
      !at ||
      at.readOnly ||
      rows.some(
        (row) =>
          over === row.key ||
          over.startsWith(`${row.key}/`) ||
          sectionIdsWithin(row.node).includes(at.list),
      )
    )
      return undefined;
    const height = this.#heightIn(over);
    const into =
      this.#ownedSection(at) &&
      shownRow(this.#table()!.shadowRoot!, over, this.#pointer)?.getAttribute("aria-expanded") !==
        "true" &&
      height >= 0.25 &&
      height < 0.75;
    const destination = into && at.node.ref.kind === "section" ? at.node.ref.sectionId : at.list;
    const children = into ? (at.node.children ?? []) : this.#siblingRows(at).map((row) => row.node);
    const remaining = children.filter(
      (node) =>
        !rows.some((row) => row.list === destination && row.node.memberId === node.memberId),
    );
    const refs: MenuStructureNode[] = [];
    for (const row of rows) {
      if (
        sectionIdsWithin(row.node).includes(destination) ||
        (!this.#known(row.node.ref) && row.list !== destination) ||
        holds(remaining, row.node.ref) ||
        holds(refs, row.node.ref)
      )
        return undefined;
      refs.push(row.node);
    }
    if (into) return { kind: "into", key: over };
    const pressed = this.#movable(drag.key);
    return pressed?.parentKey === at.parentKey
      ? { kind: "sibling", key: over }
      : { kind: "beside", key: over, side: height < 0.5 ? "before" : "after" };
  }

  #targetFor(dragged: string, over: string): Drop | undefined {
    const row = this.#movable(dragged);
    const at = this.#rowByKey.get(over);
    if (!row || !at || over === dragged || over.startsWith(`${dragged}/`)) return undefined;
    const inside = new Set(sectionIdsWithin(row.node));
    if (inside.has(at.list) || at.readOnly) return undefined;
    const ref = row.node.ref;
    const sibling = at.parentKey === row.parentKey;
    if (!this.#known(ref) && !sibling) return undefined;
    const height = this.#heightIn(over);
    if (
      this.#canHold(at, row) &&
      shownRow(this.#table()!.shadowRoot!, over, this.#pointer)!.getAttribute("aria-expanded") !==
        "true" &&
      height >= 0.25 &&
      height < 0.75
    )
      return holds(at.node.children ?? [], ref) ? undefined : { kind: "into", key: over };
    if (sibling) return { kind: "sibling", key: over };
    // This also refuses the dragged member's own list drawn in another place, which holds it.
    if (this.#listHolds(at, ref)) return undefined;
    return { kind: "beside", key: over, side: height < 0.5 ? "before" : "after" };
  }

  #known(ref: MemberRef): boolean {
    if (ref.kind === "set_menu") return this.#setMenuById.has(ref.menuId);
    return ref.kind === "section" || this.#productById.has(ref.productId);
  }

  /** Whether `section` is a section the menu owns that could take `row` without holding itself. */
  #canHold(section: Row, row: Row): boolean {
    return (
      this.#known(row.node.ref) &&
      section.node.ref.kind === "section" &&
      this.#ownedSection(section) &&
      !sectionIdsWithin(row.node).includes(section.node.ref.sectionId)
    );
  }

  /** How far down the row's content the pointer is, from 0 to 1. A drawn gap pads the row's cells,
   * so the content box, not the row, keeps a pointer in the same band once the gap appears. */
  #heightIn(key: string): number {
    const cell = shownRow(this.#table()!.shadowRoot!, key, this.#pointer)!.querySelector("td")!;
    const box = cell.getBoundingClientRect();
    const style = getComputedStyle(cell);
    const top = box.top + parseFloat(style.paddingTop);
    const bottom = box.bottom - parseFloat(style.paddingBottom);
    return (this.#pointer.y - top) / (bottom - top);
  }

  #paint(): void {
    const root = this.#table()!.shadowRoot!;
    clearDragMarks(root);
    const drag = this.#drag;
    if (!drag?.active) return;
    for (const key of drag.keys ?? [drag.key]) markDragging(shownRow(root, key));
    if (this.#target?.kind === "into") markInto(shownRow(root, this.#target.key, this.#pointer));
    const gap = this.#gap(drag.key);
    if (gap) markGap(root, gap);
  }

  #gap(dragged: string): DropGap | undefined {
    const row = this.#movable(dragged);
    const target = this.#target;
    if (target === undefined || target.kind === "into" || !row) return undefined;
    const root = this.#table()!.shadowRoot!;
    const before = () => ({
      key: target.key,
      side: "before" as const,
      row: shownRow(root, target.key, this.#pointer),
    });
    const after = () => {
      const row = lastShownRow(root, target.key, this.#pointer);
      return { key: row?.dataset.rowKey ?? target.key, side: "after" as const, row };
    };
    if (target.kind === "beside") return target.side === "before" ? before() : after();
    const keys = this.#siblingRows(row).map((sibling) => sibling.key);
    return keys.indexOf(target.key) < keys.indexOf(dragged) ? before() : after();
  }

  #move(row: Row, to: number): void {
    const siblings = this.#siblings(row);
    const memberId = row.node.memberId;
    // A new map, so the rows built from the old order are built again.
    this.#order = new Map(this.#order).set(
      row.list,
      reorder(siblings, siblings.indexOf(memberId), to),
    );
    this.#send("wt-member-move", { path: row.path.slice(0, -1), memberId, to });
    this.requestUpdate();
  }

  #gripKey(event: KeyboardEvent, row: Row): void {
    if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && !this.busy) {
      event.preventDefault();
      if (event.key === "ArrowRight") this.#moveIntoAbove(row);
      else this.#moveOut(row);
      return;
    }
    const delta = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (delta === 0 || this.busy) return;
    // Without this the arrow scrolls the page, carrying the row out from under the grip.
    event.preventDefault();
    const shown = this.#shownSiblingRows(row);
    const at = shown.indexOf(row) + delta;
    const target = shown[at];
    if (target === undefined) return;
    this.#move(row, this.#siblings(row).indexOf(target.node.memberId));
    const grips = [
      ...this.#table()!.shadowRoot!.querySelectorAll<HTMLElement>(
        `[data-test="drag-${CSS.escape(row.key)}"]`,
      ),
    ];
    this.#refocus = { key: row.key, copy: grips.indexOf(event.currentTarget as HTMLElement) };
    this.announcement = fill("action.reordered", {
      item: row.name,
      index: String(at + 1),
      total: String(shown.length),
    });
  }

  /** Like indenting in an outline: into the section drawn directly above, at its end. */
  #moveIntoAbove(row: Row): void {
    const shown = this.#shownSiblingRows(row);
    const above = shown[shown.indexOf(row) - 1];
    if (!above || !this.#canHold(above, row) || holds(above.node.children ?? [], row.node.ref))
      return;
    this.#moveAcross(
      row,
      above.path,
      undefined,
      fill("action.moved_into", { item: row.name, section: above.name }),
    );
  }

  /** Out of its section, to the place directly after that section in the section's own list. */
  #moveOut(row: Row): void {
    const section = this.#rowByKey.get(row.parentKey);
    if (!section || !this.#known(row.node.ref) || this.#listHolds(section, row.node.ref)) return;
    const position = this.#siblings(section).indexOf(section.node.memberId) + 1;
    this.#moveAcross(
      row,
      section.path.slice(0, -1),
      position,
      fill("action.moved_out", { item: row.name, list: section.holder }),
    );
  }

  #moveAcross(row: Row, to: string[], position: number | undefined, announcement: string): void {
    const memberId = row.node.memberId;
    const from = row.path.slice(0, -1);
    this.#send(
      "wt-member-move-into",
      position === undefined ? { from, memberId, to } : { from, memberId, to, position },
    );
    this.#movedFocus = { key: [...to, memberId].join("/"), fallback: row.key, read: false };
    this.announcement = announcement;
  }

  /** While a search or filter narrows the rows, a section the table keeps only on the way to a
   * match would carry everything the search hides when acted on, so only one that matches itself
   * takes a box. No section answers the Available filter, so none matches while it is on. */
  #rowSelectable(row: TableRow): boolean {
    if (row.kind === "root" || row.readOnly) return false;
    if (row.node.ref.kind !== "section") return true;
    if (this.#table()?.filterValues("available").length) return false;
    const { search, names } = this.#compiledSearch();
    if (search === undefined) return true;
    let matches = names.get(row.name);
    if (matches === undefined) {
      matches = search.rank(foldForSearch(row.name)) !== undefined;
      names.set(row.name, matches);
    }
    return matches;
  }

  /** Asked once per row on every draw, so the query is compiled, and each name judged, once per
   * search typed. */
  #searchCache?: { query: string; search: TextSearch | undefined; names: Map<string, boolean> };

  #compiledSearch(): { search: TextSearch | undefined; names: Map<string, boolean> } {
    if (this.#searchCache?.query !== this.search)
      this.#searchCache = { query: this.search, search: textSearch(this.search), names: new Map() };
    return this.#searchCache;
  }

  #ownedSection(row: Row): boolean {
    return row.node.ref.kind === "section" && !row.readOnly && !row.node.includedMenuId;
  }

  #table(): WtDataTable<TableRow> | null {
    return this.shadowRoot?.querySelector<WtDataTable<TableRow>>("wt-data-table") ?? null;
  }

  #send(name: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  /** The keys of the rows that take a box and that the search and the Available filter show,
   * including rows inside a closed section. */
  shownSelectableKeys(): Set<string> {
    const shown = this.#table()?.shownKeys() ?? [];
    return new Set(
      shown.filter((key) => {
        const row = this.#rowByKey.get(key);
        return row !== undefined && this.#rowSelectable(row);
      }),
    );
  }

  /** Opens or closes the row `key` once the rows last given are drawn, without reporting it as a
   * person's change. */
  async setExpanded(key: string, expanded: boolean): Promise<void> {
    await this.updateComplete;
    const table = this.#table();
    await table?.updateComplete;
    table?.setExpanded(key, expanded);
  }

  async focusRowSwatch(key: string): Promise<void> {
    await this.updateComplete;
    const table = this.#table();
    await table?.updateComplete;
    const selector = `[data-test="color-${CSS.escape(key)}"]`;
    const swatch = table?.shadowRoot?.querySelector<HTMLElement>(`button${selector}, a${selector}`);
    if (swatch) swatch.focus();
    else this.focusRowMenu(key);
  }

  async focusPrice(key: string): Promise<boolean> {
    await this.updateComplete;
    const table = this.#table();
    if (!table) return false;
    await table.updateComplete;
    const shown = new Set(table.shownKeys({ includeCollapsedSearchMatches: true }));
    const row = [...this.#rowByKey.values()].find(
      ({ node, variant, key: rowKey }) =>
        node.ref.kind === "product" &&
        structurePriceKey(node.ref.productId, variant?.id) === key &&
        shown.has(rowKey),
    );
    if (row) await table.revealRow(row.key);
    const field = table.shadowRoot?.querySelector<HTMLElement>(
      `[data-price-key="${CSS.escape(key)}"]`,
    );
    field?.focus();
    return field !== null && field !== undefined;
  }

  async focusRefusedRow(id: string): Promise<boolean> {
    await this.updateComplete;
    const table = this.#table();
    if (!table) return false;
    await table.updateComplete;
    const row = [...this.#rowByKey.values()].find(
      (candidate) =>
        !candidate.readOnly &&
        this.#rowRefusal(candidate) !== undefined &&
        (candidate.node.memberId === id ||
          (candidate.node.ref.kind === "section" && candidate.node.ref.sectionId === id)),
    );
    if (!row || !table.shownKeys({ includeCollapsedSearchMatches: true }).includes(row.key))
      return false;
    await table.revealRow(row.key);
    this.focusRowMenu(row.key);
    return true;
  }

  /** Focuses the row's ⋮, or the nearest drawn ancestor's; for the top level (`""`), or when no
   * ancestor is drawn, the root row's ⋮; in an empty menu, which draws no rows, the empty box's
   * first add. */
  focusRowMenu(key: string): void {
    const table = this.#table();
    const root = table?.shadowRoot;
    if (!table || !root) return;
    // A host asks from its own `updated`, before the rows it just handed over are drawn: emptying
    // the menu swaps the root row's ⋮ for the empty box's adds.
    if (this.isUpdatePending || table.isUpdatePending) {
      void (async () => {
        await this.updateComplete;
        await table.updateComplete;
        this.focusRowMenu(key);
      })();
      return;
    }
    const segments = key === "" ? [] : key.split("/");
    for (let depth = segments.length; depth > 0; depth--) {
      const candidate = segments.slice(0, depth).join("/");
      const menu = root.querySelector<HTMLElement>(
        `tr[data-row-key="${CSS.escape(candidate)}"] wt-row-actions[data-test^="actions-"]`,
      );
      if (menu) {
        menu.focus();
        return;
      }
    }
    (
      root.querySelector<HTMLElement>(
        `tr[data-row-key="${ROOT_KEY}"] [data-test="actions-root"]`,
      ) ??
      this.renderRoot.querySelector<HTMLElement>('[data-test$="-empty"]') ??
      this.querySelector<HTMLElement>('[slot="toolbar-search"]')
    )?.focus();
  }

  #rowsMemo?: { inputs: readonly unknown[]; rows: TableRow[] };
  #selectionKeys = new Map<string, string>();

  #selectionKey(key: string): string {
    const identity = this.#selectionKeys.get(key);
    if (identity === undefined) return key;
    return (
      this.selected.find((selected) => this.#selectionKeys.get(selected) === identity) ?? identity
    );
  }

  /** The same array while what the rows are built from is unchanged, so a typed search does not
   * make the table fold every row again. An empty menu draws no row, so the table shows its empty
   * box. */
  #rows(): TableRow[] {
    const inputs = [
      currentLocale(),
      this.nodes,
      this.menuName,
      this.menuColor,
      this.menuImage,
      this.#productById,
      this.#order,
      this.#productNames,
      this.#sectionNames,
      this.#setMenuById,
    ];
    if (this.#rowsMemo?.inputs.every((input, index) => input === inputs[index]))
      return this.#rowsMemo.rows;
    const members = this.#buildRows();
    const root: RootRow = {
      kind: "root",
      key: ROOT_KEY,
      parentKey: null,
      name: this.menuName,
      counts: this.#counts(),
      color: this.menuColor,
      image: this.menuImage,
    };
    const rows = members.length === 0 ? [] : [root, ...members];
    this.#rowsMemo = { inputs, rows };
    const previousSelections = this.selected.flatMap((key) => {
      const prior =
        this.#rowByKey.get(key) ?? this.#rowByKey.get(this.#selectionKeys.get(key) ?? "");
      return prior ? [[key, JSON.stringify([prior.list, prior.node.memberId])] as const] : [];
    });
    this.#rowByKey = new Map(members.map((row) => [row.key, row]));
    const identities = new Map<string, string>();
    this.#selectionKeys = new Map(
      members
        .filter((row) => !row.readOnly)
        .map((row) => {
          const identity = JSON.stringify([row.list, row.node.memberId]);
          const key = identities.get(identity) ?? row.key;
          identities.set(identity, key);
          return [row.key, key];
        }),
    );
    for (const [key, identity] of previousSelections) {
      const current = identities.get(identity);
      if (current && !this.#selectionKeys.has(key)) this.#selectionKeys.set(key, current);
    }
    return rows;
  }

  /** Each section and product once, those inside included menus too; an included menu itself is no
   * section. */
  #counts(): string {
    const sections = new Set<string>();
    const products = new Set<string>();
    const walk = (nodes: MenuStructureNode[]) => {
      for (const node of nodes) {
        if (node.ref.kind === "product") products.add(node.ref.productId);
        else if (node.ref.kind === "section" && !node.includedMenuId)
          sections.add(node.ref.sectionId);
        walk(node.children ?? []);
      }
    };
    walk(this.nodes);
    const parts = sections.size > 0 ? [countOf("menus.section_count", sections.size)] : [];
    if (products.size > 0 || sections.size === 0)
      parts.push(countOf("folders.product_count", products.size));
    return parts.join(", ");
  }

  #buildRows(): Row[] {
    const rows: Row[] = [];
    const walk = (
      nodes: MenuStructureNode[],
      parentPath: string[],
      parentKey: string,
      holder: string,
      list: string,
      readOnly: boolean,
    ) => {
      for (const { ref, ...node } of this.#ordered(nodes, list)) {
        const path = [...parentPath, node.memberId];
        const key = path.join("/");
        const staffName =
          ref.kind === "set_menu"
            ? (this.#setMenuById.get(ref.menuId)?.name ?? t("members.missing"))
            : memberName(ref, this.#productNames, this.#sectionNames);
        const name = node.includedMenuId
          ? fill("menus.menu_prefix", { name: staffName })
          : staffName;
        rows.push({
          kind: "member",
          key,
          parentKey,
          path,
          node: { ...node, ref },
          name,
          holder,
          list,
          readOnly,
        });
        if (ref.kind === "product") {
          for (const variant of this.#activeVariants(ref.productId))
            rows.push({
              kind: "member",
              key: key + "/" + variant.id,
              parentKey: key,
              path,
              node: { ...node, ref },
              name: variant.name,
              holder: staffName,
              list,
              readOnly: true,
              variant,
            });
        }
        walk(
          node.children ?? [],
          path,
          key,
          staffName,
          ref.kind === "section" ? ref.sectionId : list,
          readOnly || Boolean(node.includedMenuId),
        );
      }
    };
    walk(this.nodes, [], ROOT_KEY, this.menuName, TOP_LIST, false);
    return rows;
  }

  #activeVariants(productId: string) {
    return (this.#productById.get(productId)?.variants ?? []).filter(
      ({ active }) => active !== false,
    );
  }

  #ordered<T extends { memberId: string }>(items: T[], list: string): T[] {
    const order = this.#order.get(list);
    if (!order) return items;
    return order.flatMap((memberId) => items.filter((item) => item.memberId === memberId));
  }

  #isCurrent(row: Row): boolean {
    return row.path.join("/") === this.current.join("/");
  }

  #nameSpan(row: Row) {
    const parts = ["name"];
    if (row.node.ref.kind === "section") parts.push("section-name");
    if (row.readOnly) parts.push("read-only");
    if (row.node.ref.kind === "product") parts.push("structure-product-name");
    return html`<span
      part=${parts.join(" ")}
      data-test="name"
      aria-current=${this.#isCurrent(row) ? "true" : nothing}
      >${row.name}</span
    >`;
  }

  get #reorderable(): boolean {
    return this.reordering || this.selecting;
  }

  #grip(row: Row) {
    if (row.readOnly) return gripSpace;
    return html`<button
      part="drag-grip"
      type="button"
      data-test=${`drag-${row.key}`}
      aria-label=${`${t("members.reorder")}: ${row.name}`}
      aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
      ?disabled=${this.busy}
      @keydown=${(event: KeyboardEvent) => this.#gripKey(event, row)}
      @pointerdown=${(event: PointerEvent) => this.#gripDown(event, row)}
    >
      <wt-icon name="grip"></wt-icon>
    </button>`;
  }

  #sectionPath(row: Row): string {
    const names: string[] = [];
    const seen = new Set([row.key]);
    let key = row.parentKey;
    while (key !== ROOT_KEY && !seen.has(key)) {
      seen.add(key);
      const parent = this.#rowByKey.get(key);
      if (!parent) break;
      names.unshift(parent.name);
      key = parent.parentKey;
    }
    return names.join(PATH_SEPARATOR);
  }

  #nameCell(row: Row, searchRoot: boolean) {
    const error = this.#rowRefusal(row);
    const refusal = error
      ? html`<span part="structure-clash" role="alert">${error}</span>`
      : nothing;
    const { node, key } = row;
    if (node.ref.kind === "set_menu") {
      return menuTreeCell(
        "section",
        productMediaFrame(null, null, false, false, "prep-station"),
        html`<span part="name-stack folder-stack">
          ${this.#nameSpan(row)}
          <span part="note">${t("menus.set_menu_kind")}</span>
          ${refusal}
        </span>`,
      );
    }
    const path = searchRoot ? this.#sectionPath(row) : "";
    const stack = html`<span
      part=${node.ref.kind === "section" ? "name-stack folder-stack" : "name-stack"}
      ><span part="structure-row-label"
        >${
          searchRoot
            ? html`<span part="search-name-line"
                >${this.#nameSpan(row)}${path === "" ? nothing : html`<span part="search-path">${path}</span>`}</span
              >`
            : this.#nameSpan(row)
        }${
          node.includedMenuId && !row.readOnly
            ? html`<span part="note structure-folder-setting" data-test=${`folder-setting-${key}`}
                >${t(
                  (node.folder ?? FOLLOWING_FOLDER).showAsFolder
                    ? "menus.include_as_folder"
                    : "menus.include_direct",
                )}</span
              >`
            : nothing
        }${this.#nameNotes(row)}</span
      >${refusal}</span
    >`;
    return menuTreeCell(node.ref.kind, this.#swatch(row), stack);
  }

  #nameNotes(row: Row) {
    const { node, variant } = row;
    if (node.ref.kind === "product") {
      const product = this.#productById.get(node.ref.productId);
      const variants = variant ? [] : this.#activeVariants(node.ref.productId);
      const productId = node.ref.productId;
      const variantId = variant?.id;
      const pricing = this.pricing;
      const more = pricing?.draft.priceChanged(productId, variantId)
        ? [
            ...new Set(
              [...this.#rowByKey.values()].flatMap((other) =>
                other.key !== row.key &&
                other.node.ref.kind === "product" &&
                other.node.ref.productId === productId &&
                other.variant?.id === variantId
                  ? [this.#sectionPath(other) || this.menuName]
                  : [],
              ),
            ),
          ]
        : [];
      return html`${pricing ? narrowUsualPriceNote(pricing, productId, variantId) : nothing}${
        (variant ?? product)?.available === false
          ? html`<span part="structure-unavailable">${t("product.unavailable_badge")}</span>`
          : nothing
      }${
        variants.length
          ? sectionCountNote(
              "product.variant_count",
              variants.length,
              variants.filter(({ available }) => !available).length,
            )
          : nothing
      }
      ${more.length ? html`<span part="note">${fill("menus.price_also_in", { places: more.join(", ") })}</span>` : nothing}`;
    }
    if (node.ref.kind !== "section") return nothing;
    const products = new Set<string>();
    const visit = (children: MenuStructureNode[]) => {
      for (const child of children) {
        if (child.ref.kind === "product") products.add(child.ref.productId);
        if (child.children) visit(child.children);
      }
    };
    visit(node.children ?? []);
    return sectionCountNote(
      "folders.product_count",
      products.size,
      [...products].filter((id) => this.#productById.get(id)?.available === false).length,
    );
  }

  #rowRefusal(row: Row): string | undefined {
    const { memberId, ref } = row.node;
    return (
      this.rowErrors.get(memberId) ??
      (ref.kind === "section" ? this.rowErrors.get(ref.sectionId) : undefined)
    );
  }

  #swatch(row: Row) {
    const { node, key, name } = row;
    if (node.ref.kind === "product") {
      const productId = node.ref.productId;
      const product = this.#productById.get(productId);
      return productMedia({
        key,
        productId,
        name,
        image: row.variant?.image ?? product?.image ?? null,
        fallbackIcon: "cutlery",
        color:
          product === undefined
            ? null
            : (product.color ??
              categoryColor(product.categoryId, this.#categoryById, this.defaultColor)),
        editable: !row.readOnly && product !== undefined,
        busy: this.busy,
        href: this.productEditHref?.(productId, "image") ?? undefined,
        draggable: false,
        open: this.editProductsInPlace
          ? () => this.#send("wt-edit-product", { productId, path: row.path, field: "image" })
          : undefined,
      });
    }
    if (node.ref.kind === "set_menu") return nothing;
    const sectionId = node.ref.sectionId;
    const { image, color } = folderPresentation(
      ownPresentation(node),
      node.folder ?? FOLLOWING_FOLDER,
    );
    const media = productMediaFrame(
      image,
      color,
      false,
      false,
      node.includedMenuId ? "section-menu" : "folder-outline",
    );
    if (!this.#ownedSection(row))
      return html`<span part="swatch-box" data-test=${`color-${key}`} aria-hidden="true"
        >${media}</span
      >`;
    const open = () => this.#send("wt-member-edit", { sectionId, path: row.path, swatch: true });
    const label = fill(image ? "folders.edit_named" : "folders.edit_color", { name });
    const href = this.sectionEditHref?.(sectionId);
    if (href)
      return itemEditLink({
        test: `color-${key}`,
        href,
        disabled: this.busy,
        swatchLabel: label,
        draggable: false,
        content: media,
        open,
      });
    return html`<button
      part="swatch-button"
      type="button"
      data-test=${`color-${key}`}
      aria-label=${label}
      ?disabled=${this.busy}
      @click=${open}
    >
      ${media}
    </button>`;
  }

  #button(
    test: string,
    label: string,
    variant: "secondary" | "danger",
    act: () => void,
    icon: string,
    align?: "center",
  ) {
    return html`<wt-button
      align=${align ?? nothing}
      icon=${align === "center" ? nothing : icon}
      variant=${variant}
      data-test=${test}
      .disabled=${this.busy}
      @click=${() => {
        if (!this.busy) act();
      }}
      >${label}</wt-button
    >`;
  }

  #adds(path: string[], suffix: string, align?: "center") {
    const siblings =
      path.length === 0 ? this.nodes : (this.#rowByKey.get(path.join("/"))?.node.children ?? []);
    const canPlace = this.placeableSetMenus.some(
      ({ id }) => !holds(siblings, { kind: "set_menu", menuId: id }),
    );
    return ADDS.filter(({ action }) => action !== "add-set-menu" || canPlace).map(
      ({ action, test, label }) =>
        this.#button(
          `${test}-${suffix}`,
          label(),
          "secondary",
          () => this.#send("wt-structure-add", { action, path }),
          "menu-add",
          align,
        ),
    );
  }

  #remove(row: Row) {
    return this.#button(
      `remove-${row.key}`,
      t("menus.remove_selected_confirm"),
      "secondary",
      () =>
        this.#send("wt-member-remove", {
          path: row.path.slice(0, -1),
          memberId: row.node.memberId,
        }),
      "menu-remove",
    );
  }

  #edit(key: string, href: string | null | undefined, open: () => void) {
    const test = `edit-${key}`;
    const content = t("action.edit_dialog");
    return href
      ? itemEditLink({ test, href, disabled: this.busy, draggable: false, content, open })
      : this.#button(test, content, "secondary", open, "menu-edit");
  }

  #menuItems(row: Row) {
    const { node, key } = row;
    if (node.ref.kind === "set_menu")
      return html`${this.#button(
        `move-${key}`,
        t("menus.move_selected"),
        "secondary",
        () => this.#send("wt-set-menu-move", { key }),
        "menu-move",
      )}${rowActionTail(true, [this.#remove(row)])}`;
    if (node.includedMenuId) {
      const { memberId } = node;
      const name = memberName(node.ref, this.#productNames, this.#sectionNames);
      return html`${structureSourceLink(`source-${key}`, `/menus/menu/${node.includedMenuId}/view/structure`, this.busy, fill("menus.open_included", { name }))}
      ${this.#edit(key, this.placementEditHref?.(memberId), () =>
        this.#send("wt-include-edit", { path: row.path.slice(0, -1), memberId }),
      )}${rowActionTail(true, [this.#remove(row)])}`;
    }
    if (node.ref.kind === "section") {
      const detail = { sectionId: node.ref.sectionId, path: row.path };
      return html`${this.#adds(row.path, row.key)}
      ${this.#edit(key, this.sectionEditHref?.(detail.sectionId), () =>
        this.#send("wt-member-edit", detail),
      )}${rowActionTail(true, [
        this.#button(
          `delete-${key}`,
          t("menus.remove_selected_confirm"),
          "danger",
          () => this.#send("wt-member-delete", detail),
          "menu-delete",
        ),
      ])}`;
    }
    const productId = node.ref.productId;
    const editable = this.#productById.has(productId);
    const edit = editable
      ? structureProductEditLink({
          key,
          id: productId,
          href: this.productEditHref?.(productId),
          inPlace: this.editProductsInPlace,
          draggable: row.readOnly,
          busy: this.busy,
          label: t("product.edit"),
          open: () => this.#send("wt-edit-product", { productId, path: row.path }),
        })
      : nothing;
    return row.readOnly ? edit : html`${edit}${rowActionTail(editable, [this.#remove(row)])}`;
  }

  /** Never marked current: the top level is the current place when no row is marked. */
  #rootNameCell(row: RootRow) {
    const swatch = productMediaFrame(row.image, row.color, false, false, "section-menu");
    return html`<span part="folder-cell structure-root-label"
      >${folderFrame(swatch)}<span part="name-stack folder-stack"
        ><span part="root-label"
          ><strong part="root-name" data-test="root-name">${row.name}</strong
          ><span part="count" data-test="count-root">${row.counts}</span></span
        ></span
      ></span
    >`;
  }

  #actionsCell(row: TableRow) {
    if (row.kind === "root") {
      const raise = () => this.#send("wt-raise-prices", {});
      return html`<wt-row-actions
        data-test="actions-root"
        label=${`${t("members.actions")}: ${row.name}`}
        >${this.#adds([], "top")}${
          this.pricing?.draft.directIncludes.length
            ? this.#button("raise-top", `${t("menus.raise")}…`, "secondary", raise, "menu-up")
            : nothing
        }</wt-row-actions
      >`;
    }
    if (row.readOnly && row.node.ref.kind !== "product") return nothing;
    return html`<wt-row-actions
      data-test=${`actions-${row.key}`}
      label=${`${t("members.actions")}: ${row.name}`}
      >${this.#menuItems(row)}</wt-row-actions
    >`;
  }

  #columnsMemo?: { inputs: readonly unknown[]; columns: DataTableColumn<TableRow>[] };

  /** The same array while everything a cell reads is unchanged, so a typed search does not make
   * the table fold every row again. */
  #columns(): DataTableColumn<TableRow>[] {
    const inputs = [
      currentLocale(),
      this.busy,
      this.editProductsInPlace,
      this.productEditHref,
      this.current,
      this.defaultColor,
      this.#productById,
      this.#productNames,
      this.#categoryById,
      this.#sectionNames,
      this.#setMenuById,
      this.placeableSetMenus,
      this.categories,
      this.pricing,
      this.rowErrors,
      this.selecting,
      this.nodes,
    ];
    if (this.#columnsMemo?.inputs.every((input, index) => input === inputs[index]))
      return this.#columnsMemo.columns;
    const columns = this.#buildColumns();
    this.#columnsMemo = { inputs, columns };
    return columns;
  }

  #buildColumns(): DataTableColumn<TableRow>[] {
    return [
      {
        key: "name",
        label: t("members.name"),
        cell: (row, context) =>
          row.kind === "root"
            ? this.#rootNameCell(row)
            : this.#nameCell(row, context.searchRoot === true),
        searchValue: (row) => (row.kind === "root" ? "" : row.name),
      },
      {
        key: "price",
        label: t("set_menus.price"),
        numeric: true,
        cell: (row) => this.#priceCell(row),
        filter: structurePriceFilter<TableRow>(this.pricing),
      },
      ...structureFilters<TableRow>(this.#productById, this.categories),
      {
        key: "actions",
        label: t("members.actions"),
        align: "end",
        pinned: "end",
        cell: (row) => this.#actionsCell(row),
      },
    ];
  }

  #priceCell(row: TableRow) {
    if (row.kind === "root") return nothing;
    const { ref } = row.node;
    if (ref.kind === "set_menu") {
      const price = this.#setMenuById.get(ref.menuId)?.setPrice;
      return price == null ? nothing : formatMoney(price, currentLocale());
    }
    if (ref.kind !== "product" || !this.pricing) return nothing;
    const { productId } = ref;
    const variantId = row.variant?.id;
    return structurePriceCell(
      this.pricing,
      productId,
      variantId,
      row.name,
      this.busy,
      (value) => this.#send("wt-structure-price", { productId, variantId, value }),
      this.#productById.get(productId)?.variants,
    );
  }

  override render() {
    const rows = this.#rows();
    const empty = this.nodes.length === 0;
    return html`<wt-data-table
        aria-label=${t("menus.tree_heading")}
        viewKey="waitron.menu-structure.table"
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
        emptyMessage=${t("menus.structure_empty")}
        noMatchesMessage=${tableNoMatches()}
        filterSearchPlaceholder=${t("categories.combobox_search")}
        filterNoResultsLabel=${t("categories.combobox_no_results")}
        filtersLabel=${t("table.filters")}
        filteredColumnLabel=${t("table.filtered_column")}
        filtersClearAllLabel=${t("table.filters_clear_all")}
        filtersCloseLabel=${t("table.filters_close")}
        flatTreeSearch
        .searchTerm=${this.search}
        initiallyCollapsed
        collapseDescendants
        .rowInitiallyExpanded=${(row: TableRow) => row.kind === "root"}
        .rowControls=${
          this.#reorderable
            ? (row: TableRow) => (row.kind === "root" ? gripSpace : this.#grip(row))
            : undefined
        }
        rowControlsLabel=${t("folders.drag")}
        rowControlsAlign="center"
        .rowActivation=${(row: TableRow) => {
          if (row.kind === "root") return "none";
          if (
            row.node.ref.kind === "section" ||
            (row.node.ref.kind === "product" &&
              !row.variant &&
              this.#activeVariants(row.node.ref.productId).length)
          )
            return "toggle";
          return row.node.ref.kind === "set_menu" && !this.selecting ? "click" : "none";
        }}
        .rowClick=${(row: TableRow) => {
          if (row.kind === "member" && row.node.ref.kind === "set_menu")
            this.#send("wt-set-menu-open", { menuId: row.node.ref.menuId });
        }}
        .rowHref=${(row: TableRow) =>
          row.kind === "member" && row.node.ref.kind === "set_menu"
            ? setMenuAddress(row.node.ref.menuId)
            : null}
        .rowLinkDraggable=${(row: TableRow) => row.kind === "member" && row.readOnly}
        .rowClickLabel=${(row: TableRow) => `${t("menus.open")}: ${row.name}`}
        .rowToggleParts=${(row: TableRow) => (row.kind === "root" ? "structure-root-toggle" : "")}
        .rowToggleLabel=${(row: TableRow, expanded: boolean) =>
          fill(expanded ? "menus.collapse" : "menus.expand", { name: row.name })}
        .rows=${rows}
        .columns=${this.#columns()}
        .layoutHiddenColumns=${["available", "category", "modifiers", "variants"]}
        ?data-selecting=${this.selecting}
        .rowKey=${rowKey}
        .rowParent=${rowParent}
        .rowCellParts=${(row: TableRow) => (row.kind === "root" ? "structure-cell" : "structure-cell structure-member-cell")}
        .rowSpansUnpinnedColumns=${(row: TableRow) => row.kind === "root" || row.node.ref.kind === "section"}
        .selectable=${this.selecting}
        selectAllLabel=${t("menus.select_all")}
        .selected=${this.selected}
        .rowSelectionKey=${(row: TableRow) => this.#selectionKey(row.key)}
        .rowSelectable=${(row: TableRow) => this.#rowSelectable(row)}
        .rowSelectionAllowed=${(row: TableRow) => row.kind !== "root" && !row.readOnly}
        .selectionLabel=${(row: TableRow) =>
          row.kind === "root"
            ? row.name
            : fill("menus.selection_label", { name: row.name, list: row.holder })}
        @wt-selection-change=${(event: CustomEvent<{ selected: string[] }>) => {
          event.stopPropagation();
          this.#send("wt-selection-change", { selected: event.detail.selected });
        }}
        @wt-expand-change=${this.#expandChange}
        ><slot name="row-refusal" slot="row-refusal"></slot
        ><slot name="toolbar-start" slot="toolbar-start"></slot
        ><slot name="toolbar-search" slot="toolbar-search"></slot>${
          empty
            ? html`<div slot="empty-action" class="empty-adds">
                ${this.#adds([], "empty", "center")}
              </div>`
            : nothing
        }<slot name="toolbar-end" slot="toolbar-end"></slot
        ><slot name="toolbar-bottom" slot="toolbar-bottom"></slot
      ></wt-data-table>
      <div role="status" aria-live="polite" class="reorder-status">${this.announcement}</div>
      ${treeDragCopy(this.dragCopy)}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-menu-structure-table": MenuStructureTable;
  }
}
