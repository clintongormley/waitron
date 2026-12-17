import { css, html, nothing, unsafeCSS, type CSSResult, type TemplateResult } from "lit";
import { LANDSCAPE_PHONE, PHONE_WIDTH } from "./chooser-styles.js";
import { MENU_WIDE_SCREEN, menuDishFace, menuTileClock, menuTilePaint } from "@waitron/ui";
import "@waitron/ui/src/components/wt-count-badge.js";
import type { TillProduct } from "../api/menu-api.js";
import { isRescuedClick } from "../cancelled-tap.js";
import type { DishMark } from "../state/last-orders.js";
import { countedName } from "./counted-name.js";
import type { StringKey } from "../i18n/strings.js";
import { countText, t } from "../i18n/t.js";
import { productName, productTilePrice } from "./product-name.js";
import { hasSomethingToSell } from "./product-pick.js";

export const tillTileSizes = css`
  .price {
    font-size: var(--wt-font-size-md);
  }
  @media not all and ${unsafeCSS(MENU_WIDE_SCREEN)} {
    .tile::part(button) {
      padding-inline: calc(var(--wt-space-1) / 2);
    }
    /* The ring must clear a centred one-line name even with a two-digit count. */
    .in-order::part(badge) {
      line-height: calc(var(--wt-space-5) - var(--wt-space-1));
    }
    [data-kind="set_menu"] .name {
      line-height: 1.2;
    }
    .grid,
    .breadcrumb {
      --menu-name-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
    }
    .breadcrumb {
      --wt-action-font-size: var(--menu-name-size);
    }
  }
`;

export interface DishTileHandlers {
  /** Opens the dish's information window. */
  info: (product: TillProduct) => void;
  /** Every press, before any hold is known. */
  press: (product: TillProduct, event: PointerEvent) => void;
  /** True when the press that ends in this click was a hold, or its gesture was cancelled. */
  held: () => boolean;
}

/** What a counted tile's hidden words call its count: `items` where the order may hold dishes
 * already sent, as a placed Counter order's basket does. */
export type CountWords = "unsent" | "items";

const COUNT_WORDS: Record<CountWords, readonly [StringKey, StringKey]> = {
  unsent: ["order_counts.unsent", "order_counts.unsent_one"],
  items: ["order_counts.items", "order_counts.items_one"],
};

/** A dish's tile. A tap on a sellable dish runs `onTap` with the tile and its click, which `onTap`
 * cancels to keep a refused tap from buzzing; on a sold-out one it opens the dish's information, as
 * holding it or Shift+F10 does. `count` is the dish's items in the order being taken (a table's New
 * order or the Counter's basket); undefined, or 0, draws none. A stopped dish is faded but still
 * taps as any sellable dish does; `stopWords` say its clock to a screen reader. */
export function dishTile(
  product: TillProduct,
  count: number | undefined,
  onTap: (tile: HTMLElement, event: MouseEvent) => void,
  handlers: DishTileHandlers,
  words: CountWords,
  mark: DishMark = "normal",
  stopWords?: string,
): TemplateResult {
  const sellable = hasSomethingToSell(product);
  const paint = menuTilePaint(product.color);
  const counted = count ?? 0;
  return html`<wt-button
    class="tile"
    data-kind="product"
    data-buzz-on-click
    style=${paint ?? nothing}
    ?data-painted=${paint !== undefined}
    ?data-sold-out=${!sellable}
    ?data-in-order=${counted > 0}
    data-last-orders=${mark === "normal" ? nothing : mark}
    @contextmenu=${(event: Event) => event.preventDefault()}
    @keydown=${(event: KeyboardEvent) => {
      if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
        event.preventDefault();
        handlers.info(product);
      }
    }}
    @pointerdown=${(event: PointerEvent) => handlers.press(product, event)}
    @click=${(event: MouseEvent) => {
      if (event.detail !== 0 && handlers.held() && !isRescuedClick(event)) event.preventDefault();
      else if (!sellable) handlers.info(product);
      else onTap(event.currentTarget as HTMLElement, event);
    }}
  >
    ${menuDishFace({
      name: productName(product),
      price: productTilePrice(product),
      before: html`${mark === "normal" ? nothing : menuTileClock()}${
        counted > 0
          ? html`<wt-count-badge
              class="in-order"
              data-in-order-count
              tone="notice"
              aria-hidden="true"
              .count=${counted}
            ></wt-count-badge>`
          : nothing
      }`,
      nameStart: counted > 0 ? html`<span class="name-start" ${countedName()}></span>` : nothing,
      after: html`${sellable ? nothing : html`<span class="sold-out">${t("menu.sold_out")}</span>`}
      ${stopWords === undefined ? nothing : html`<span class="last-orders-words">, ${stopWords}</span>`}
      ${
        counted > 0
          ? html`<span class="in-order-words">, ${countText(counted, ...COUNT_WORDS[words])}</span>`
          : nothing
      }`,
    })}
  </wt-button>`;
}

/** A set menu's tile, or with no `price` the tile of the set-menu folders held on this bill. With
 * no `onTap` it is greyed as one the menu filter rules out. */
export function setMenuTile(
  name: string,
  price: string | undefined,
  onTap: (() => void) | undefined,
): TemplateResult {
  const filtered = onTap === undefined;
  return html`<wt-button
    class="tile"
    data-kind=${price === undefined ? "section" : "set_menu"}
    ?data-filtered=${filtered}
    ?disabled=${filtered}
    @click=${onTap ?? nothing}
    ><span class="label">
      <wt-icon name="menu-section" aria-hidden="true"></wt-icon>
      <span class="name">${name}</span>
      ${price === undefined ? nothing : html`<span class="price">${price}</span>`}
      ${filtered ? html`<span class="kind">${t("menu.filtered_out")}</span>` : nothing}
    </span></wt-button
  >`;
}

/** The Counter's tile for an item not on the menu: dashed, so it does not read as a dish. A tap
 * emits `custom-item-open` from `host`. */
export function customItemTile(host: EventTarget): TemplateResult {
  const onTap = () =>
    host.dispatchEvent(new CustomEvent("custom-item-open", { bubbles: true, composed: true }));
  return html`<wt-button class="tile" data-kind="custom_item" @click=${onTap}
    ><span class="label">
      <wt-icon name="plus" aria-hidden="true"></wt-icon>
      <span class="name">${t("custom_item.title")}</span>
    </span></wt-button
  >`;
}

export const compactDishNameStyles: CSSResult = css`
  @media ${unsafeCSS(PHONE_WIDTH)},
    ${unsafeCSS(LANDSCAPE_PHONE)},
    (orientation: portrait) and (width <= 900px) {
    /* A name drawn whole spills from a tile too narrow for its longest word, so the 100 px a
       column may shrink to at 14 px text grows with the text. */
    :host([wrap-dish-names]) .grid {
      --menu-tile-min-width: calc(var(--wt-font-size-md) * 100 / 14);
    }

    :host([wrap-dish-names]) [data-kind="product"] .name {
      --name-ellipsis-room: 0px;
      display: flow-root;
      overflow: visible;
      overflow-wrap: normal;
      text-overflow: clip;
      font-size: var(--wt-font-size-md);
    }

    :host([wrap-dish-names]:not([beside-order])) [data-kind="product"][data-in-order] .name {
      font-size: var(--wt-font-size-sm);
    }
    :host([wrap-dish-names]) [data-kind="product"]::part(button) {
      padding-inline: calc(var(--wt-space-1) / 2);
    }
  }
`;

export const customItemTileStyles: CSSResult = css`
  .tile[data-kind="custom_item"]::part(button) {
    border-style: dashed;
    background: transparent;
  }

  .tile[data-kind="custom_item"] wt-icon {
    width: var(--wt-font-size-xl);
    height: var(--wt-font-size-xl);
    margin-block-end: var(--wt-space-1);
    color: var(--wt-color-text-muted);
  }
`;
