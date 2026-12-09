import { html, nothing } from "lit";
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
