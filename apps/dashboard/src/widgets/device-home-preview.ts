import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import "@waitron/ui/src/components/wt-input.js";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import { unitPresentation } from "@waitron/menu/src/unit-presentation.js";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { styleMap } from "lit/directives/style-map.js";
import {
  ContentLanguageController,
  currentContentLanguages,
  baseStyles,
  menuDishFace,
  menuGrid,
  menuHome,
  menuHomeStyles,
  menuSectionTile,
  menuPath,
  menuPathStyles,
  menuTilePaint,
  menuTileStyles,
  reorder,
  visuallyHiddenStyles,
} from "@waitron/ui";
import { DragEdgeScroll } from "@waitron/ui/src/drag-edge-scroll.js";
import {
  holdPageCursor,
  pointerElementsAt,
  releasePageCursor,
} from "@waitron/ui/src/reorder-table.js";
import {
  dragCopyStyles,
  placeDragCopyBelowPointer,
} from "@waitron/ui/src/components/wt-drag-copy.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon.js";
import {
  foldForSearch,
  searchFor,
  indexDocument,
  openedSection,
  sectionTrail,
  shownMembers,
  tilePrice,
  tilePaths,
  type HomeIndex,
  type SectionStep,
} from "@waitron/shared";
import type { DocumentTile } from "@waitron/shared";
import type {
  DocumentMember,
  FrozenOffer,
  HomeOrder,
  HomeTile,
  MenuDocument,
} from "../api/client.js";
import { localizedName } from "../i18n/localized.js";
import { DRAG_THRESHOLD_PX, capturePointer, releasePointer } from "./pointer-drag.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";

type SectionNode = Extract<DocumentMember, { kind: "section" }>;

type PreviewIndex = HomeIndex<FrozenOffer>;

interface Placed {
  sections: Set<string>;
  products: Set<string>;
}

/** Every section and product the document places, whether or not a device would draw it. */
function placedIn(
  members: readonly DocumentMember[],
  into: Placed = { sections: new Set(), products: new Set() },
): Placed {
  for (const member of members)
    if (member.kind === "product") into.products.add(member.productId);
    else if (member.kind === "section") {
      into.sections.add(member.sectionId);
      placedIn(member.members, into);
    }
  return into;
}

const KEY_STEPS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowUp: -1,
  ArrowRight: 1,
  ArrowDown: 1,
};

/**
 * A menu's Device Home Page from a published-menu document:
 * search, then the shortcuts and the menu's own structure in the order the menu sets,
 * with the same columns and tile fill. Sections open behind a breadcrumb; products do nothing.
 * Search finds this document's products only, where a device may also find other menus' products.
 *
 * Given `shortcuts`, the home view's shortcut block is drawn from that list instead, each tile with
 * a grip and a button to remove it, followed by one tile to add more; it then sends
 * `wt-shortcut-move`, `wt-shortcut-remove` and `wt-shortcut-add` and saves nothing itself; a move
 * shows at once until the host hands it a new list.
 */
@customElement("dashboard-device-home-preview")
export class DeviceHomePreview extends LitElement {
  constructor() {
    super();
    new ContentLanguageController(this);
    new LocaleChangeController(this);
  }

  static override styles = [
    baseStyles,
    emptyReadMessageStyles,
    menuTileStyles,
    menuHomeStyles,
    menuPathStyles,
    dragCopyStyles,
    css`
      :host {
        display: block;
        min-width: 0;
        container-type: inline-size;
      }

      .frame {
        display: grid;
        gap: var(--wt-space-4);
        align-content: start;
        inline-size: 100%;
        max-inline-size: 792px;
        padding: var(--wt-space-3) var(--wt-space-2);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-bg);
      }
      .frame:has(> [data-region="results"] > .empty-read-message) {
        row-gap: var(--wt-space-3);
      }
      /* At 360px wide, inside the dashboard's 12px phone gutters, three of HOME_GRID_COLUMNS' 100px
         columns fit only with this padding. */
      @media (max-width: 48rem) {
        .frame {
          padding-inline: var(--wt-space-1);
        }
      }
      @container (inline-size >= 792px) {
        .frame {
          padding-inline: var(--wt-space-4);
        }
      }

      section {
        display: grid;
        gap: var(--wt-space-2);
        min-width: 0;
      }

      p {
        margin: 0;
      }

      [data-region="results"] h2 {
        ${visuallyHiddenStyles}
      }

      .grid[data-editing] {
        row-gap: var(--wt-space-5);
      }

      .shortcut {
        display: grid;
        min-width: 0;
      }

      .shortcut-paint:not(.drag-copy) {
        position: relative;
        display: grid;
        min-width: 0;
        transition: none;
      }

      .shortcut-paint > .tile,
      .controls {
        grid-area: 1 / 1;
      }

      .shortcut-paint > div.tile,
      .shortcut-paint > wt-button.tile::part(button) {
        padding-block-start: var(--wt-tap-min);
      }

      .controls {
        display: flex;
        align-items: center;
        position: relative;
        align-self: start;
        justify-content: space-between;
        min-height: var(--wt-tap-min);
        pointer-events: none;
      }

      .controls > * {
        pointer-events: auto;
      }

      .shortcut-paint:has(> .tile[data-painted]) .controls {
        --wt-action-native-icon-color: var(--tile-ink);
      }

      .shortcut-paint:has(> .tile[data-painted]) .grip,
      .shortcut-paint:has(> .tile[data-painted]) .controls wt-button::part(button) {
        color: var(--tile-ink);
      }

      .grip {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--wt-tap-min);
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

      /* The fixed cells receive hits even while another tile is painted in their place. */
      [data-shortcut-drag] .shortcut-paint,
      [data-shortcut-drag] .controls > * {
        pointer-events: none;
      }

      [data-shortcut-drag] .shortcut-paint:not(.drag-copy) {
        transition: translate var(--wt-duration-move);
      }

      @media (prefers-reduced-motion: reduce) {
        [data-shortcut-drag] .shortcut-paint:not(.drag-copy) {
          transition: none;
        }
      }

      [data-drag-gap="tile"] > * {
        opacity: 0;
      }

      .grip:disabled {
        cursor: default;
        opacity: var(--wt-opacity-disabled);
      }

      div.tile[data-state] {
        border-style: dashed;
        background: var(--wt-color-bg);
        color: var(--wt-color-text-muted);
      }

      div.tile[data-state="missing"] wt-icon {
        color: var(--wt-color-warning);
      }

      wt-button.add {
        width: 100%;
        min-height: var(--menu-tile-height);
      }

      wt-button.add::part(button) {
        height: 100%;
        min-height: var(--menu-tile-height);
        padding: var(--wt-space-2);
        border-style: dashed;
        border-color: var(--wt-color-primary);
        background: transparent;
        color: var(--wt-color-primary-text);
      }

      wt-button.add::part(button):hover:not(:disabled) {
        border-style: solid;
      }

      wt-button.add wt-icon {
        color: var(--wt-color-primary);
      }

      .status {
        ${visuallyHiddenStyles}
      }
    `,
  ];

  /** The draft as a publish would make it live; nothing renders while it is null. */
  @property({ attribute: false }) document: MenuDocument | null = null;

  /** An editor can show its working order before publication. */
  @property({ attribute: false }) order?: HomeOrder;

  /** The working shortcuts, in order, to edit on the home view; null draws the document's own,
   * read-only. */
  @property({ attribute: false }) shortcuts: HomeTile[] | null = null;

  /** While set, nothing can be moved, removed or added. */
  @property({ type: Boolean }) busy = false;

  @state() private announcement = "";

  /** The shortcuts' member ids after moves the host has not answered with a new list yet. */
  #order: string[] | null = null;

  #refocus: string | null = null;

  /** A pressed grip; `dragging` once the pointer has travelled far enough to be a drag. */
  #press: {
    memberId: string;
    name: string;
    grip: HTMLElement;
    grid: HTMLElement;
    pointerId: number;
    x: number;
    y: number;
    dragging: boolean;
  } | null = null;

  readonly #edgeScroll = new DragEdgeScroll();

  /** Where the pointer was last seen during a drag. */
  #pointer = { x: 0, y: 0 };

  /** The shortcut the dragged one would take the place of, if released now. */
  @state() private dropOn: string | null = null;

  /** The open section's path, as {@link sectionTrail} reads it. Empty is home. */
  @state() private path: SectionStep[] = [];

  @state() private query = "";

  #indexed?: {
    document: MenuDocument;
    index: PreviewIndex;
    names: [FrozenOffer, string][];
    placed: Placed;
  };

  #trailShown: SectionNode[] = [];

  /** Products not sold separately are left out, as the till leaves them out: they are ordered
   * only as an extra on another dish. */
  #index(document: MenuDocument): {
    index: PreviewIndex;
    names: [FrozenOffer, string][];
    placed: Placed;
  } {
    if (this.#indexed?.document === document) return this.#indexed;
    const index = indexDocument(document.root.members, (id) => {
      const offer = document.offers[id];
      return offer?.ordering === "not_sold_separately" ? undefined : offer;
    });
    const names = [...index.products.values()].map((offer): [FrozenOffer, string] => [
      offer,
      foldForSearch(offer.name),
    ]);
    this.#indexed = { document, index, names, placed: placedIn(document.root.members) };
    return this.#indexed;
  }

  /** A new document that no longer holds the open section shows home instead. */
  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("shortcuts")) this.#order = null;
    if (this.document === null) return;
    const trail = sectionTrail(this.path, this.#index(this.document).index);
    if (trail === null) this.path = [];
    this.#trailShown = trail ?? [];
  }

  /** `repeat` moves a tile by moving its node, and a focused node that is moved loses focus. */
  protected override updated(): void {
    this.#placeCopy();
    const memberId = this.#refocus;
    this.#refocus = null;
    if (memberId === null) return;
    const grip = this.#control<HTMLButtonElement>("grip", memberId);
    if (grip && this.shadowRoot!.activeElement !== grip) grip.focus();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#endPress();
  }

  #control<T extends HTMLElement>(part: string, id: string): T | null {
    return this.shadowRoot?.querySelector<T>(`[data-test="${part}-${CSS.escape(id)}"]`) ?? null;
  }

  /** Focuses the shortcut's Remove button once drawn; false when it is not drawn. */
  async focusShortcut(memberId: string): Promise<boolean> {
    await this.updateComplete;
    const remove = this.#control("remove", memberId);
    remove?.focus();
    return remove !== null;
  }

  async focusAdd(): Promise<boolean> {
    await this.updateComplete;
    const tile = this.shadowRoot?.querySelector<HTMLElement>('[data-test="add-shortcuts"]');
    tile?.focus();
    return tile != null;
  }

  #send(name: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  #editable(list: HomeTile[]): HomeTile[] {
    const order = this.#order;
    if (order === null) return list;
    return order.flatMap((memberId) => list.filter((tile) => tile.memberId === memberId));
  }

  #shortcutIds(): string[] {
    return this.#editable(this.shortcuts ?? []).map((tile) => tile.memberId);
  }

  #move(memberId: string, name: string, to: number): void {
    const ids = this.#shortcutIds();
    this.#order = reorder(ids, ids.indexOf(memberId), to);
    this.#refocus = memberId;
    this.announcement = fill("action.reordered", {
      item: name,
      index: String(to + 1),
      total: String(ids.length),
    });
    this.#send("wt-shortcut-move", { memberId, to });
  }

  #gripKey(event: KeyboardEvent, memberId: string, name: string): void {
    const step = KEY_STEPS[event.key];
    if (step === undefined || this.busy || this.shortcuts === null) return;
    // Without this the arrow scrolls the page, carrying the tile out from under the grip.
    event.preventDefault();
    const ids = this.#shortcutIds();
    const to = ids.indexOf(memberId) + step;
    if (to < 0 || to >= ids.length) return;
    this.#move(memberId, name, to);
  }

  #gripDown(event: PointerEvent, memberId: string, name: string): void {
    if (event.button !== 0 || this.busy || this.#press !== null) return;
    const grip = event.currentTarget as HTMLElement;
    capturePointer(grip, event.pointerId);
    this.#press = {
      memberId,
      name,
      grip,
      grid: grip.closest<HTMLElement>(".grid")!,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      dragging: false,
    };
    document.addEventListener("pointermove", this.#onPointerMove);
    document.addEventListener("pointerup", this.#onPointerUp);
    document.addEventListener("pointercancel", this.#onPointerCancel);
    document.addEventListener("keydown", this.#onDragKey, true);
  }

  /** The shortcut cell under the pointer, other than the dragged one; never an add tile or the
   * menu block, so those are never a place to drop. */
  #shortcutAt(x: number, y: number, dragged: string): string | null {
    for (const element of pointerElementsAt(x, y)) {
      if (element.getRootNode() !== this.shadowRoot) continue;
      if (!(element instanceof HTMLElement) || !element.classList.contains("shortcut")) continue;
      const over = element.dataset.memberId!;
      return over === dragged ? null : over;
    }
    return null;
  }

  readonly #onPointerMove = (event: PointerEvent): void => {
    const press = this.#press!;
    if (event.pointerId !== press.pointerId) return;
    this.#pointer = { x: event.clientX, y: event.clientY };
    if (!press.dragging) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_THRESHOLD_PX) return;
      press.dragging = true;
      // Fix the hit areas while the moving faces take the heights of their destination rows.
      press.grid.style.gridTemplateRows = getComputedStyle(press.grid).gridTemplateRows;
      holdPageCursor();
      this.requestUpdate();
      this.#edgeScroll.start(press.grip, this.#pointer, () => this.#trackDrop());
    }
    this.#edgeScroll.update(this.#pointer);
    this.#trackDrop();
  };

  #trackDrop(): void {
    this.dropOn = this.#shortcutAt(this.#pointer.x, this.#pointer.y, this.#press!.memberId);
    this.#placeCopy();
  }

  #placeCopy(): void {
    const copy = this.shadowRoot?.querySelector<HTMLElement>(".drag-copy");
    if (!copy) return;
    const cell = copy.parentElement!.getBoundingClientRect();
    const grid = copy.parentElement!.parentElement!.getBoundingClientRect();
    const { x, y } = this.#pointer;
    const left = Math.max(grid.left, Math.min(x - cell.width / 2, grid.right - cell.width));
    copy.style.width = `${cell.width}px`;
    copy.style.height = `${cell.height}px`;
    placeDragCopyBelowPointer(copy, y, left, grid.width);
  }

  readonly #onPointerUp = (event: PointerEvent): void => {
    const press = this.#press!;
    if (event.pointerId !== press.pointerId) return;
    const over = this.dropOn;
    this.#endPress();
    if (over === null || this.busy) return;
    // A new list from the host while the pointer was held may have dropped either shortcut.
    const ids = this.#shortcutIds();
    const to = ids.indexOf(over);
    if (to >= 0 && ids.includes(press.memberId)) this.#move(press.memberId, press.name, to);
  };

  readonly #onPointerCancel = (event: PointerEvent): void => {
    if (event.pointerId === this.#press!.pointerId) this.#endPress();
  };

  readonly #onDragKey = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    // Escape here ends the drag only, not a dialog the preview sits in.
    event.preventDefault();
    event.stopPropagation();
    this.#endPress();
  };

  #endPress(): void {
    const press = this.#press;
    if (press === null) return;
    this.#edgeScroll.stop();
    this.#press = null;
    releasePointer(press.grip, press.pointerId);
    if (press.dragging) {
      press.grid.style.removeProperty("grid-template-rows");
      releasePageCursor();
    }
    this.dropOn = null;
    this.requestUpdate();
    document.removeEventListener("pointermove", this.#onPointerMove);
    document.removeEventListener("pointerup", this.#onPointerUp);
    document.removeEventListener("pointercancel", this.#onPointerCancel);
    document.removeEventListener("keydown", this.#onDragKey, true);
  }

  #slideStyles(ids: string[]): Map<string, { translate: string; blockSize: string }> {
    const styles = new Map<string, { translate: string; blockSize: string }>();
    if (this.dropOn === null || this.#press === null) return styles;
    const preview = reorder(ids, ids.indexOf(this.#press.memberId), ids.indexOf(this.dropOn));
    const cells = new Map(
      [...this.shadowRoot!.querySelectorAll<HTMLElement>(".shortcut")].map((cell) => [
        cell.dataset.memberId,
        cell,
      ]),
    );
    for (const [slot, id] of preview.entries()) {
      if (id === ids[slot]) continue;
      const from = cells.get(id);
      const to = cells.get(ids[slot]);
      if (from && to) {
        styles.set(id, {
          translate: `${to.offsetLeft - from.offsetLeft}px ${to.offsetTop - from.offsetTop}px`,
          blockSize: `${to.getBoundingClientRect().height}px`,
        });
      }
    }
    return styles;
  }

  #hiddenReason(ref: DocumentTile, placed: Placed): string {
    if (ref.kind === "section")
      return t(
        placed.sections.has(ref.sectionId)
          ? "home.not_shown_nothing_to_order"
          : "home.not_shown_disabled_menu",
      );
    if (ref.kind === "product" && placed.products.has(ref.productId))
      return t("home.not_shown_extra_only");
    return t("home.not_shown_not_on_sale");
  }

  /** A shortcut's face and the name it is known by: the device's tile, or a dashed, muted
   * one when the menu no longer reaches its target or a device would draw nothing. */
  #shortcutFace(
    tile: HomeTile,
    index: PreviewIndex,
    placed: Placed,
  ): { face: TemplateResult; name: string; paint?: string } {
    const { ref } = tile;
    if (!tile.reachable || ref.kind === "missing") {
      const name = fill("home.missing", { name: tile.missingName ?? tile.name });
      return {
        name,
        face: html`<div class="tile" data-state="missing">
          <span class="label"
            ><wt-icon name="warning"></wt-icon><span class="name">${name}</span></span
          >
        </div>`,
      };
    }
    const opens = ref.kind === "section" ? [{ sectionId: ref.sectionId, copy: 0 }] : [];
    const face = this.#tile(ref, opens, index);
    if (face === nothing)
      return {
        name: tile.name,
        face: html`<div class="tile" data-state="hidden">
          <span class="label">
            <span class="name">${tile.name}</span>
            <span class="kind">${this.#hiddenReason(ref, placed)}</span>
          </span>
        </div>`,
      };
    const section = ref.kind === "section" ? openedSection(ref.sectionId, index) : undefined;
    const product = ref.kind === "product" ? index.products.get(ref.productId) : undefined;
    const paint = menuTilePaint(product?.color);
    return {
      name: section ? this.#sectionName(section) : product!.name,
      face,
      ...(paint === undefined ? {} : { paint }),
    };
  }

  #editCell(
    tile: HomeTile,
    index: PreviewIndex,
    placed: Placed,
    slide?: { translate: string; blockSize: string },
  ): TemplateResult {
    const { memberId } = tile;
    const { face, name, paint } = this.#shortcutFace(tile, index, placed);
    const dragging = this.#press?.dragging === true && this.#press.memberId === memberId;
    return html`<div
      class="shortcut"
      style=${paint ?? nothing}
      data-member-id=${memberId}
      ?data-dragging=${dragging}
    >
      <div
        class="shortcut-paint"
        style=${styleMap(slide ?? {})}
        data-drag-gap=${dragging ? "tile" : nothing}
      >
        ${face}${this.#shortcutControls(name, memberId)}
      </div>
      ${
        dragging
          ? html`<div class="drag-copy shortcut-paint" data-whole-tile inert aria-hidden="true">
              ${face}${this.#shortcutControls(name)}
            </div>`
          : nothing
      }
    </div>`;
  }

  #shortcutControls(name: string, memberId?: string): TemplateResult {
    return html` <div class="controls">
      <button
        type="button"
        class="grip"
        data-test=${memberId === undefined ? nothing : `grip-${memberId}`}
        aria-label=${`${t("members.reorder")}: ${name}`}
        ?disabled=${this.busy}
        @keydown=${memberId === undefined ? nothing : (event: KeyboardEvent) => this.#gripKey(event, memberId, name)}
        @pointerdown=${memberId === undefined ? nothing : (event: PointerEvent) => this.#gripDown(event, memberId, name)}
      >
        <wt-icon name="grip"></wt-icon>
      </button>
      <wt-button
        variant="ghost"
        data-test=${memberId === undefined ? nothing : `remove-${memberId}`}
        aria-label=${`${t("home.remove")}: ${name}`}
        .disabled=${this.busy}
        @click=${() => {
          if (memberId !== undefined && !this.busy) this.#send("wt-shortcut-remove", { memberId });
        }}
        ><wt-icon name="bin"></wt-icon
      ></wt-button>
    </div>`;
  }

  #editCells(list: HomeTile[], index: PreviewIndex, placed: Placed): TemplateResult {
    const tiles = this.#editable(list);
    const slides = this.#slideStyles(tiles.map((tile) => tile.memberId));
    return html`${repeat(
        tiles,
        (tile) => tile.memberId,
        (tile) => this.#editCell(tile, index, placed, slides.get(tile.memberId)),
      )}<wt-button
        class="add"
        variant="secondary"
        data-test="add-shortcuts"
        .disabled=${this.busy}
        @click=${(event: Event) => {
          event.stopPropagation();
          if (!this.busy) this.#send("wt-shortcut-add", {});
        }}
      >
        <span class="label"
          ><wt-icon name="plus"></wt-icon><span>${t("home.add_shortcuts")}</span></span
        >
      </wt-button>`;
  }

  #sectionName(section: SectionNode): string {
    return localizedName(section.names) || section.internalName;
  }

  #productTile(offer: FrozenOffer): TemplateResult {
    const locale = currentLocale();
    const unit =
      offer.unit.id === EACH_UNIT_ID
        ? ""
        : unitPresentation(offer.unit, locale, currentContentLanguages()).abbreviation;
    const price = tilePrice(offer.unitPrice, offer.variants, unit, locale);
    const paint = menuTilePaint(offer.color);
    return html`<div
      class="tile"
      data-kind="product"
      style=${paint ?? nothing}
      ?data-painted=${paint !== undefined}
    >
      ${menuDishFace({ name: offer.name, price })}
    </div>`;
  }

  #sectionTile(section: SectionNode, opens: SectionStep[]): TemplateResult {
    return menuSectionTile(this.#sectionName(section), t("home.tile_section"), () => {
      this.path = opens;
    });
  }

  /** The tile for a section or product the index holds, else nothing; `opens` is the path a
   * section tile opens. A structural member is drawn from itself, a shortcut from the copy it
   * opens. */
  #tile(
    ref: DocumentTile | ReturnType<typeof shownMembers>[number],
    opens: SectionStep[],
    index: PreviewIndex,
  ): TemplateResult | typeof nothing {
    if (ref.kind === "empty") return nothing;
    if (ref.kind === "section") {
      if (!index.sections.has(ref.sectionId)) return nothing;
      const section = "members" in ref ? ref : openedSection(ref.sectionId, index)!;
      return this.#sectionTile(section, opens);
    }
    const offer = index.products.get(ref.productId);
    return offer === undefined ? nothing : this.#productTile(offer);
  }

  #listTiles(
    list: ReturnType<typeof shownMembers>,
    path: SectionStep[],
    index: PreviewIndex,
  ): (TemplateResult | typeof nothing)[] {
    const opens = tilePaths(list, path);
    return list.map((member, place) => this.#tile(member, opens[place]!, index));
  }

  #home(document: MenuDocument, index: PreviewIndex, placed: Placed): TemplateResult {
    const shortcuts = document.home.shortcuts.map((tile) =>
      this.#tile(
        tile,
        tile.kind === "section" ? [{ sectionId: tile.sectionId, copy: 0 }] : [],
        index,
      ),
    );
    const members = this.#listTiles(index.home, [], index);
    const editing = this.shortcuts;
    return menuHome(
      this.order ?? document.home.order,
      { shortcuts: t("home.block_shortcuts"), menu: t("home.block_menu") },
      shortcuts,
      members,
      editing === null ? undefined : this.#editCells(editing, index, placed),
    );
  }

  #sectionView(trail: SectionNode[], index: PreviewIndex): TemplateResult {
    const current = trail.at(-1)!;
    return html`<section data-region="section">
      ${menuGrid(this.#listTiles(shownMembers(current.members), this.path, index))}
    </section>`;
  }

  #path(trail: SectionNode[]): TemplateResult {
    return menuPath(
      () => {
        this.path = [];
      },
      trail.slice(0, -1).map((section, position) => ({
        name: this.#sectionName(section),
        open: () => {
          this.path = this.path.slice(0, position + 1);
        },
      })),
      this.#sectionName(trail.at(-1)!),
      { landmark: t("home.breadcrumb"), home: t("home.breadcrumb_home") },
    );
  }

  #results(names: [FrozenOffer, string][]): TemplateResult {
    const found = searchFor(this.query)(names);
    return html`<section data-region="results" aria-labelledby="results-heading">
      <h2 id="results-heading">${t("home.results")}</h2>
      ${
        found.length === 0
          ? emptyReadMessage(t("home.no_results"))
          : menuGrid(found.map((offer) => this.#productTile(offer)))
      }
    </section>`;
  }

  override render() {
    const document = this.document;
    if (document === null) return nothing;
    const { index, names, placed } = this.#index(document);
    const trail = this.#trailShown;
    let view: TemplateResult;
    let path: TemplateResult | typeof nothing = nothing;
    if (this.query.trim() !== "") view = this.#results(names);
    else if (trail.length > 0) {
      view = this.#sectionView(trail, index);
      path = this.#path(trail);
    } else view = this.#home(document, index, placed);
    return html`<div class="frame" ?data-shortcut-drag=${this.#press?.dragging === true}>
      <div data-menu-head>
        <div data-region="search">
          <wt-input
            type="search"
            variant="outlined"
            name="home-preview-search"
            placeholder=${t("home.search_placeholder")}
            clear-label=${t("search.clear")}
            .value=${this.query}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              this.query = event.detail.value;
            }}
          ></wt-input>
        </div>
        ${path}
      </div>
      ${view}
      ${
        this.shortcuts === null
          ? nothing
          : html`<div role="status" aria-live="polite" class="status">${this.announcement}</div>`
      }
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-device-home-preview": DeviceHomePreview;
  }
}
