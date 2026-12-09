import { css, html, nothing } from "lit";
import { visuallyHiddenStyles, type ZoneTab } from "@waitron/ui";
import type { TableState } from "../api/floor-api.js";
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
`;

export function floorZoneDots(rooms: readonly ZoneTab[], activeKey: string | undefined) {
  return html`<span class="floor-zone-announcement" aria-live="polite" aria-atomic="true"
      >${rooms.length > 1 ? rooms.find(({ key }) => key === activeKey)?.name : nothing}</span
    >${
      rooms.length > 1
        ? html`<div class="floor-zone-dots" aria-hidden="true">
            ${rooms.map(
              ({ key }) => html` <span data-zone-dot ?data-current=${key === activeKey}></span>`,
            )}
          </div>`
        : nothing
    }`;
}

export function floorPagingDirection(event: KeyboardEvent): -1 | 0 | 1 {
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

export function floorAcceptsPaging(host: HTMLElement): boolean {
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
export function wrappedRoom<Room>(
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
