import { css, unsafeCSS, type CSSResult } from "lit";
import { HOME_GRID_COLUMNS, tileFill } from "@waitron/shared";
import { visuallyHiddenStyles } from "./base-styles.js";
import { CALENDAR_COLOUR_TOKENS } from "./calendar-colour-choices.js";

export function menuTilePaint(color: string | null | undefined): string | undefined {
  const fill = tileFill(color);
  if (fill.kind !== "color") return undefined;
  const { fill: background, onFill } = CALENDAR_COLOUR_TOKENS[fill.color];
  return `--tile-fill:${background};--tile-ink:${onFill}`;
}

/** A dish name's size on a phone, 15 px as drawn: no font-size token holds it. The till's menu path
 * reads it too, so the path and the tiles change together. */
export const menuNamePhoneSize: CSSResult = css`calc((3 * var(--wt-font-size-md) + var(--wt-font-size-lg)) / 4)`;

/** Where the menu stops being drawn for a phone: a viewport query, not a size container, since
 * containment would stop the browser's content counting toward the width a screen's layout gives
 * it. A media condition cannot read a custom property. */
export const MENU_WIDE_SCREEN = "(width >= 720px)";

export const menuTileHeight = css`calc(var(--wt-tap-min) + var(--wt-space-6))`;
export const menuWideTileHeight = css`calc(2 * var(--wt-tap-min) - var(--wt-space-1))`;

/**
 * The last-orders look of a dish's tile, or of a set menu's choice, on `owner`: a selector for the
 * element that carries `data-last-orders` and draws its face in a `button` part. The clock is in
 * full ink while counting and muted once stopped; a stopped dish can still be added, so it fades on
 * the surface. Its spoken words beside the clock are hidden from sight.
 */
export function lastOrdersStyles(owner: string): CSSResult {
  const at = unsafeCSS(owner);
  return css`
    ${at}[data-last-orders] wt-icon.last-orders {
      width: var(--wt-font-size-md);
      height: var(--wt-font-size-md);
      color: var(--wt-color-text);
    }

    ${at}[data-last-orders="stopped"] wt-icon.last-orders {
      color: var(--wt-color-text-muted);
    }

    ${at}[data-last-orders="stopped"]::part(button) {
      background: var(--wt-color-surface);
      color: var(--wt-color-text-muted);
    }

    ${at} .last-orders-words {
      ${visuallyHiddenStyles}
    }
  `;
}

/**
 * The menu's tiles as the till draws them, shared with the dashboard's Device home preview. A tile is a `.tile` (a `wt-button`, or a `div` where it is not a
 * control) holding a `.label`; `[data-painted]` fills it from `--tile-fill` and `--tile-ink`. The
 * till's counted dish tiles add their own styles for the count and the room their name keeps for it.
 */
export const menuTileStyles: CSSResult = css`
  /* Room at the top and end for a count drawn outside a tile's corner, so a scroller never clips it.
     No automatic minimum: a word too wide for a tile, which ends in "…", would otherwise widen the
     grid past the region holding it. */
  .grid {
    display: grid;
    min-width: 0;
    gap: var(--wt-space-2);
    grid-template-columns: ${unsafeCSS(HOME_GRID_COLUMNS)};
    --count-outside: calc(var(--wt-space-3) / 2);
    --count-ring: var(--wt-menu-count-ring-width);
    padding-block-start: calc(var(--count-outside) + var(--count-ring));
    padding-inline-end: calc(var(--count-outside) + var(--count-ring));
    --menu-tile-height: ${menuTileHeight};
    /* The till's side-by-side tiles are narrower than drawn, where 15 px would cut a name a tile
       showing a count holds whole. */
    --menu-name-size: ${menuNamePhoneSize};
  }

  .breadcrumb {
    --wt-action-font-size: ${menuNamePhoneSize};
  }

  @media ${unsafeCSS(MENU_WIDE_SCREEN)} {
    .grid {
      --menu-tile-height: ${menuWideTileHeight};
      --menu-name-size: var(--wt-font-size-md);
    }

    .breadcrumb {
      /* 16 px: no font-size token holds it. */
      --wt-action-font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
    }
  }

  .section-kind {
    ${visuallyHiddenStyles}
  }

  .tile,
  .slot {
    width: 100%;
    min-height: var(--menu-tile-height);
  }

  .tile {
    position: relative;
  }

  .tile::part(button),
  div.tile {
    height: 100%;
    min-height: var(--menu-tile-height);
    padding: var(--wt-space-1);
  }

  div.tile {
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
  }

  .label {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 0;
    text-align: center;
  }

  /* A centred column item is as wide as its longest word, so without this a word wider than the
     tile would widen the name past the tile instead of ending in "…". */
  .label > * {
    max-width: 100%;
  }

  /* Two lines at most, so a tile never grows; the whole name stays in the text that screen readers
     and the information window read. A word is never broken: one too wide for a line ends in "…". */
  .name {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    text-overflow: ellipsis;
    /* Chromium centres a cut line without its "…", which then reaches up to half its width past
       the line; even room on both sides keeps it inside and the name centred. */
    --name-ellipsis-room: calc(var(--menu-name-size, var(--wt-font-size-md)) / 2);
    padding-inline: var(--name-ellipsis-room);
    font-size: var(--menu-name-size, var(--wt-font-size-md));
    font-weight: var(--wt-font-weight-bold);
  }

  /* A set leading, not the font's own, which is taller in some fonts (Noto Sans's is 1.36 of the
     size): a section the menu filter emptied stacks its icon, name and a two-line notice in the
     fixed tile height. */
  .price,
  .kind,
  .sold-out {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    line-height: 1.2;
  }

  /* 13 px: no font-size token holds it. */
  .price {
    font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
    font-weight: var(--wt-font-weight-medium);
  }

  .tile[data-kind="section"] wt-icon,
  .tile[data-kind="set_menu"] wt-icon {
    width: var(--wt-font-size-xl);
    height: var(--wt-font-size-xl);
    margin-block-end: var(--wt-space-1);
    color: var(--wt-color-text-muted);
  }

  /* A filtered-out tile also stacks a notice, which leaves no room in the tile's fixed height for
     the full-size folder. */
  .tile[data-filtered] wt-icon {
    width: var(--wt-font-size-md);
    height: var(--wt-font-size-md);
    margin-block-end: 0;
  }

  div.tile[data-painted],
  .tile[data-painted]::part(button) {
    background: var(--tile-fill);
    border-color: var(--tile-fill);
    color: var(--tile-ink);
  }

  .tile[data-painted]:not([data-sold-out])::part(button):hover:not(:disabled) {
    border-color: var(--tile-ink);
  }

  /* wt-icon sets its own text colour on its host, so it is named here as the labels are. */
  .tile[data-painted] .price,
  .tile[data-painted] .kind,
  .tile[data-painted] .sold-out,
  .tile[data-painted] wt-icon {
    color: inherit;
  }

  .tile[data-last-orders] wt-icon.last-orders {
    position: absolute;
    inset-block-start: var(--wt-space-1);
    inset-inline-start: var(--wt-space-1);
    margin: 0;
  }

  /* After the painted fill, so a stopped dish fades from it; before the sold-out look, which wins
     when both apply. */
  ${lastOrdersStyles(".tile")}

  .tile[data-painted][data-last-orders] wt-icon.last-orders {
    color: inherit;
  }

  .tile[data-last-orders="stopped"] .price {
    color: inherit;
  }

  /* Sold-out dishes still open information. */
  .tile[data-sold-out]::part(button) {
    opacity: 1;
    background: var(--wt-color-surface-sunken);
    border-color: var(--wt-color-border);
    color: var(--wt-color-text);
  }

  /* Inset shadows take no layout width, so the labels stay centred. The text-coloured line under
     the stripe keeps a stripe close to the tile's own fill visible. */
  .tile[data-sold-out][data-painted]::part(button) {
    box-shadow:
      inset var(--wt-space-1) 0 0 var(--tile-fill),
      inset calc(var(--wt-space-1) + 1px) 0 0 var(--wt-color-text);
  }

  .tile[data-sold-out] .price,
  .tile[data-sold-out] .sold-out {
    color: inherit;
  }
`;
