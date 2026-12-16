import {
  css,
  html,
  nothing,
  unsafeCSS,
  type ReactiveController,
  type ReactiveControllerHost,
} from "lit";
import {
  Gestures,
  pageDirection,
  visuallyHiddenStyles,
  type WtFloorMap,
  type ZoneTab,
} from "@waitron/ui";
import { pageArrowStyles, renderPageArrows } from "@waitron/ui/src/components/floor-map-paging.js";
import { t } from "../i18n/t.js";
import { PHONE_WIDTH } from "../widgets/chooser-styles.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import { seatsGuests } from "../state/floor-today.js";
import { mapTables } from "../state/floor-map.js";
import type { FloorView } from "../state/floor-view-memory.js";

export const floorZonePagingStyles = css`
  .floor-zone-dots {
    display: flex;
    justify-content: center;
    gap: var(--wt-space-2);
    padding-block: var(--wt-space-1);
  }
  [data-zone-dot] {
    inline-size: var(--wt-space-2);
    block-size: var(--wt-space-2);
    background: var(--wt-color-field-line);
    opacity: var(--wt-opacity-disabled);
    border-radius: var(--wt-radius-full);
  }
  [data-zone-dot][data-current] {
    background: var(--wt-color-text);
    opacity: 1;
  }
  .floor-zone-announcement {
    ${visuallyHiddenStyles}
  }
  ${pageArrowStyles}
  .screen[data-all-zones-paging] {
    touch-action: pan-y;
  }
  @media ${unsafeCSS(PHONE_WIDTH)} {
    .floor-paging-line {
      position: relative;
      display: grid;
      align-items: center;
      min-block-size: var(--wt-tap-min);
      margin: 0 max(var(--wt-space-3), env(safe-area-inset-right)) 0
        max(var(--wt-space-3), env(safe-area-inset-left));
    }
    .floor-paging-line > [part="page-hint"] {
      display: inline-flex;
    }
  }
`;

/** All zones' place in the zone cycle; zone ids never take this form. */
export const ALL_ZONES_KEY = "*all-zones";

/** A page of the zone cycle; a counter's opens its list rather than a plan. */
export interface ZonePage extends ZoneTab {
  counter?: true;
}

/** The zone cycle: All zones first where the zone sheet offers it and a zone of `tabs` seats guests,
 * then those zones, then `counters`. */
export function zoneCycle(
  tabs: readonly ZoneTab[],
  zones: readonly FloorZone[],
  offerAllZones: boolean,
  counters: readonly { id: string; name: string }[],
): ZonePage[] {
  const rooms = tabs.filter(({ key }) => seatsGuests(zones.find(({ id }) => id === key)));
  return [
    ...(offerAllZones && rooms.length > 0
      ? [{ key: ALL_ZONES_KEY, name: t("floor.all_zones") }]
      : []),
    ...rooms,
    ...counters.map(({ id, name }) => ({ key: id, name, counter: true as const })),
  ];
}

/** The page `direction` steps to from `key`'s; undefined for none. */
export function zoneStep(
  rooms: readonly ZonePage[],
  key: string | undefined,
  direction: -1 | 1,
): ZonePage | undefined {
  const at = rooms.findIndex((room) => room.key === key);
  return at < 0 ? undefined : wrappedRoom(rooms, at, direction);
}

/** Slides the plans as the zone cycle pages: a page the map draws only as a name opens once the plan
 * on screen has slid off, unless a page the other way brings that plan back first or one the same
 * way opens the page after it, and the plan any other page opens slides in from the side it comes
 * from. A counter's list opens only once its menu has loaded, and may be refused, so a page to a
 * counter brings the plan back to rest. */
export class ZonePageSlide implements ReactiveController {
  #enter: -1 | 0 | 1 = 0;
  /** What the last slide away opens; stale unless the map says one is under way. */
  #opening: string | undefined;

  constructor(
    private readonly host: ReactiveControllerHost & HTMLElement,
    private readonly select: (key: string | null) => void,
    private readonly openCounter: (zoneId: string) => void,
    /** Runs as a page to anything but a counter is taken, before any slide that opens it ends. */
    private readonly chose: () => void,
  ) {
    host.addController(this);
  }

  /** Pages `direction` along `rooms` from `shown`, the key of the page on screen: true when a plan
   * pages, "counter" when a counter's list is asked for instead, and false when there is nowhere to
   * go. */
  page(
    rooms: readonly ZonePage[],
    shown: string | undefined,
    direction: -1 | 1,
  ): boolean | "counter" {
    const next = zoneStep(rooms, shown, direction);
    if (next === undefined) return false;
    const map = this.#map();
    if (map?.slideBack(direction)) {
      this.chose();
      return true;
    }
    const after =
      map?.slidingAway === direction ? zoneStep(rooms, this.#opening, direction) : undefined;
    // Of two pages, the one after the page being opened is the one on screen: its plan slides on off.
    const target = after !== undefined && after.key !== shown ? after : next;
    if (target.counter) {
      if (target === after) map?.slideBack(direction === 1 ? -1 : 1);
      this.openCounter(target.key);
      return "counter";
    }
    this.chose();
    const room = direction < 0 ? map?.swipeZones?.previous : map?.swipeZones?.next;
    if (target === after) this.#open(after.key, direction);
    else if (map && room?.tables.length === 0) {
      this.#opening = next.key;
      map.slideAway(direction, () => this.#select(next.key));
    } else this.#open(next.key, direction);
    return true;
  }

  #open(key: string, direction: -1 | 1): void {
    this.#enter = direction;
    this.#select(key);
  }

  #select(key: string): void {
    this.select(key === ALL_ZONES_KEY ? null : key);
  }

  hostUpdated(): void {
    if (this.#enter !== 0) this.#map()?.slideIn(this.#enter);
    this.#enter = 0;
  }

  #map(): WtFloorMap | null | undefined {
    return this.host.shadowRoot?.querySelector<WtFloorMap>("wt-floor-map[data-floor-map]");
  }
}

/** Pages by a pan that starts on the background of the element `watched` finds, not on a card or a
 * control. */
export class AllZonesPaging implements ReactiveController {
  #gestures?: Gestures;
  #on?: HTMLElement;

  constructor(
    host: ReactiveControllerHost,
    private readonly watched: () => HTMLElement | null | undefined,
    private readonly page: (direction: -1 | 1) => void,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    this.hostUpdated();
  }

  hostUpdated(): void {
    const screen = this.watched() ?? undefined;
    if (screen === this.#on) return;
    this.hostDisconnected();
    if (!screen) return;
    this.#on = screen;
    this.#gestures = new Gestures(screen, {
      panEnd: ({ target, travelX, travelY }) => {
        const direction = pageDirection(screen, travelX, travelY);
        const from = target as Element;
        // A component's own shadow holds a control, such as the Key, or an open sheet.
        if (direction === 0 || from.getRootNode() !== screen.getRootNode()) return;
        if (from.closest(PAN_STARTS_ELSEWHERE)) return;
        this.page(direction);
      },
    });
  }

  hostDisconnected(): void {
    this.#gestures?.disconnect();
    this.#gestures = undefined;
    this.#on = undefined;
  }
}

const PAN_STARTS_ELSEWHERE =
  'button, a, input, select, textarea, [role="button"], li, article, wt-choice-tile, wt-floor-map, wt-dialog, wt-step-sheet, [data-floor-table]';

/** The paging dots between arrows to the rooms either side of the one shown; All zones is first in
 * `rooms`. */
export function floorZoneDots(
  rooms: readonly ZonePage[],
  activeKey: string | undefined,
  allZones: boolean,
  page: (direction: -1 | 1) => void,
) {
  const current = allZones ? ALL_ZONES_KEY : activeKey;
  const dots = html`<div class="floor-zone-dots" aria-hidden="true">
    ${rooms.map(({ key }) => html` <span data-zone-dot ?data-current=${key === current}></span>`)}
  </div>`;
  const at = rooms.findIndex(({ key }) => key === current);
  const [previous, next] = renderPageArrows(
    at < 0 ? null : { previous: wrappedRoom(rooms, at, -1), next: wrappedRoom(rooms, at, 1) },
    { pagePrevious: t("floor.zone_previous"), pageNext: t("floor.zone_next") },
    page,
  );
  return html`<span class="floor-zone-announcement" aria-live="polite" aria-atomic="true"
      >${rooms.length > 1 ? rooms.find(({ key }) => key === current)?.name : nothing}</span
    >${
      rooms.length < 2
        ? nothing
        : html`<div class="floor-paging-line">${previous}${dots}${next}</div>`
    }`;
}

/** Pages on Left and Right while `host` is shown and the key is not someone else's. */
export class ZonePageKeys implements ReactiveController {
  constructor(
    private readonly host: ReactiveControllerHost & HTMLElement,
    private readonly page: (direction: -1 | 1) => unknown,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    this.host.ownerDocument.addEventListener("keydown", this.#onKey);
  }

  hostDisconnected(): void {
    this.host.ownerDocument.removeEventListener("keydown", this.#onKey);
  }

  readonly #onKey = (event: KeyboardEvent): void => {
    const direction = floorPagingDirection(event);
    if (direction && floorAcceptsPaging(this.host) && this.page(direction)) event.preventDefault();
  };
}

function floorPagingDirection(event: KeyboardEvent): -1 | 0 | 1 {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
    return 0;
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return 0;
  if (
    event
      .composedPath()
      .some(
        (node) =>
          node instanceof HTMLElement &&
          (node.isContentEditable ||
            node.matches(
              'input, textarea, select, [role="combobox"], [role="menu"], [role="listbox"], [role="dialog"], dialog, [data-floor-table], [part="table"]',
            )),
      )
  )
    return 0;
  return event.key === "ArrowLeft" ? -1 : 1;
}

function floorAcceptsPaging(host: HTMLElement): boolean {
  if (!host.checkVisibility()) return false;
  let node: Node | null = host;
  while (node !== null) {
    if (node instanceof HTMLElement && node.inert) return false;
    node =
      node instanceof ShadowRoot
        ? node.host
        : ((node instanceof Element ? node.assignedSlot : null) ?? node.parentNode);
  }
  return true;
}

export function swipeRooms(
  rooms: readonly ZoneTab[],
  activeKey: string | undefined,
  tables: readonly TableState[],
  view: (id: string) => FloorView | undefined,
  drawnAt: number,
) {
  const at = rooms.findIndex(({ key }) => key === activeKey);
  return at < 0
    ? null
    : {
        previous: swipeRoom(wrappedRoom(rooms, at, -1), tables, view, drawnAt),
        next: swipeRoom(wrappedRoom(rooms, at, 1), tables, view, drawnAt),
      };
}

/** The room `direction` steps from the one at `at`, the last before the first and the first after
 * the last; none when there is only that room. */
function wrappedRoom<Room>(
  rooms: readonly Room[],
  at: number,
  direction: -1 | 1,
): Room | undefined {
  return rooms.length < 2 ? undefined : rooms[(at + direction + rooms.length) % rooms.length];
}

function swipeRoom(
  room: ZoneTab | undefined,
  tables: readonly TableState[],
  view: (id: string) => FloorView | undefined,
  drawnAt: number,
) {
  if (!room) return undefined;
  return {
    name: room.name,
    tables:
      view(room.key) === "list"
        ? []
        : mapTables(
            tables.filter(({ zoneId }) => zoneId === room.key),
            drawnAt,
          ),
  };
}
