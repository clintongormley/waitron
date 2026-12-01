import { css, html, nothing } from "lit";
import { visuallyHiddenStyles, type ZoneTab } from "@waitron/ui";

export const floorZonePagingStyles = css`
  .floor-zone-dots {
    display: flex;
    justify-content: center;
    gap: var(--wt-space-2);
  }
  [data-zone-dot] {
    inline-size: var(--wt-space-2);
    block-size: var(--wt-space-2);
    border: 1px solid var(--wt-color-text-muted);
    border-radius: var(--wt-radius-full);
  }
  [data-zone-dot][data-current] {
    border-color: var(--wt-color-primary);
    background: var(--wt-color-primary);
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
