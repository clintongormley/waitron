import { css, html, nothing, type TemplateResult } from "lit";
import "./wt-icon.js";

export interface PageArrowCopy {
  /** The previous room's arrow name, with `{zone}` for the room. */
  pagePrevious?: string;
  /** The next room's arrow name, with `{zone}` for the room. */
  pageNext?: string;
}

/** One button for each side that has a room, paging by `page` towards it. */
export function renderPageArrows(
  rooms: { previous?: { name: string }; next?: { name: string } } | null,
  copy: PageArrowCopy,
  page: (direction: -1 | 1) => void,
) {
  return ([-1, 1] as const).map((direction) => {
    const room = direction < 0 ? rooms?.previous : rooms?.next;
    if (!room) return nothing;
    const name =
      direction < 0 ? (copy.pagePrevious ?? "Previous: {zone}") : (copy.pageNext ?? "Next: {zone}");
    return html`<button
      type="button"
      part="page-hint"
      ?data-page-previous=${direction < 0}
      ?data-page-next=${direction > 0}
      aria-label=${name.replace("{zone}", () => room.name)}
      @click=${() => page(direction)}
    >
      <wt-icon
        name=${direction < 0 ? "chevron-left" : "chevron-right"}
        aria-hidden="true"
      ></wt-icon>
    </button>`;
  });
}

/** Sends `wt-floor-map-page` for the room on `direction`'s side; true when a listener took the page. */
export function askToPage(map: HTMLElement, direction: -1 | 1): boolean {
  return !map.dispatchEvent(
    new CustomEvent("wt-floor-map-page", {
      detail: { direction },
      bubbles: true,
      composed: true,
      cancelable: true,
    }),
  );
}

interface PreviewRoom {
  name: string;
  tables: readonly unknown[];
}

/** The room on `direction`'s side under the map, moving with it: its plan drawn still, or its name
 * when it has no tables to draw. */
export function renderSwipePreview(
  direction: number,
  rooms: { previous?: PreviewRoom; next?: PreviewRoom } | null,
  look: { copy: unknown; compact: boolean; fitRoundCaptions: boolean; corner: HTMLElement | null },
): TemplateResult | typeof nothing {
  const room = direction < 0 ? rooms?.previous : direction > 0 ? rooms?.next : undefined;
  if (!room) return nothing;
  return html`<div
    data-swipe-preview
    ?data-preview-previous=${direction < 0}
    inert
    aria-hidden="true"
  >
    ${
      room.tables.length === 0
        ? html`<p>${room.name}</p>`
        : html`<wt-floor-map
            .tables=${room.tables}
            .copy=${look.copy}
            .compact=${look.compact}
            .fitRoundCaptions=${look.fitRoundCaptions}
            .reducedMotion=${true}
            .corner=${look.corner}
            exportparts="name,name-probe,job"
          ></wt-floor-map>`
    }
  </div>`;
}

/** The arrows' look; hidden until a page shows them with `display`. */
export const pageArrowStyles = css`
  [part="page-hint"] {
    display: none;
    position: absolute;
    align-items: center;
    justify-content: center;
    inline-size: var(--wt-tap-min);
    block-size: var(--wt-tap-min);
    inset-block-start: 50%;
    translate: 0 -50%;
    padding: 0 var(--wt-space-2);
    border: none;
    border-radius: var(--wt-radius-full);
    background: none;
    color: var(--wt-color-text-muted);
    cursor: pointer;
  }
  [part="page-hint"]:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
  [part="page-hint"] wt-icon {
    color: inherit;
    inline-size: var(--wt-space-4);
    block-size: var(--wt-space-4);
  }
  [data-page-previous] {
    inset-inline-start: 0;
    justify-content: start;
  }
  [data-page-next] {
    inset-inline-end: 0;
    justify-content: end;
  }
`;
