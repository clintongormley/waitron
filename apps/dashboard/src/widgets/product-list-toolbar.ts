import { css, html, nothing, type LitElement } from "lit";
import { visuallyHiddenStyles } from "@waitron/ui";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { type SelectingAction } from "@waitron/ui/src/components/wt-selecting-header.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { countOf } from "./count-text.js";
import type { ProductsView } from "./product-list.js";
import { PRODUCTS_PHONE_WIDTH } from "./product-list-category.js";

const VIEW_KEY = "waitron.products.view";

export function rememberedProductsView(): ProductsView {
  try {
    return localStorage.getItem(VIEW_KEY) === "tree" ? "tree" : "list";
  } catch {
    return "list";
  }
}

export function rememberProductsView(view: ProductsView): void {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // The view still changes for this visit if storage is disabled.
  }
}

export function observeProductsWidth(host: LitElement, update: (phone: boolean) => void): void {
  let frame = 0;
  const resize = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => update(host.clientWidth <= PRODUCTS_PHONE_WIDTH));
  });
  host.addController({
    hostConnected: () => resize.observe(host),
    hostDisconnected: () => {
      resize.disconnect();
      cancelAnimationFrame(frame);
    },
  });
}

export const productsToolbarStyles = css`
  [data-folder-loading] > [role="status"] {
    ${visuallyHiddenStyles}
  }
  wt-input[name="menu-search"] {
    flex: 1 1 calc(var(--wt-tap-min) * 7);
    min-width: 0;
  }
  wt-segmented-control {
    flex: none;
    inline-size: max-content;
    max-inline-size: 100%;
  }
  wt-segmented-control[slot="above-table"] {
    inline-size: 100%;
    margin-block-end: var(--wt-space-3);
  }
`;

export function productViewSwitch(
  view: ProductsView,
  above: boolean,
  change: (view: ProductsView) => void,
) {
  return html`<wt-segmented-control
    slot=${above ? "above-table" : "toolbar-search"}
    name="products-view"
    hide-label
    ?equal-width=${above}
    label=${t("products.view")}
    .value=${view}
    .options=${[
      { value: "list", label: t("products.view_list") },
      { value: "tree", label: t("products.view_tree") },
    ]}
    @wt-change=${(event: CustomEvent<{ value: ProductsView }>) => {
      event.stopPropagation();
      change(event.detail.value);
    }}
  ></wt-segmented-control>`;
}

export function productSearchAndSelect(
  search: string,
  setSearch: (search: string) => void,
  selecting: boolean,
  select: () => void,
  view: ProductsView,
  noRows: boolean,
  phone: boolean,
) {
  const searchLabel = t(
    phone ? "products.search_short" : view === "list" ? "product.search" : "folders.search",
  );
  return html`<wt-icon-button
      slot="toolbar-start"
      data-test="select"
      label=${t("folders.select")}
      icon="select-rows"
      .pressed=${selecting}
      .disabled=${noRows}
      @click=${select}
    ></wt-icon-button>
    <wt-input
      slot="toolbar-search"
      name="menu-search"
      type="search"
      variant="outlined"
      clear-label=${t("search.clear")}
      hide-label
      placeholder=${searchLabel}
      label=${searchLabel}
      .disabled=${noRows && search === ""}
      .value=${search}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        setSearch(event.detail.value);
      }}
    ></wt-input>`;
}

export function productSelectionBar(options: {
  selecting: boolean;
  busy: boolean;
  readingFolders: boolean;
  slowFolders: boolean;
  count: number;
  hidden: number;
  deleteWaiting: boolean;
  deleting: boolean;
  availabilityCount: number;
  availabilityWaiting: boolean;
  availabilityWriting: boolean | null;
  showAvailabilityProgress: boolean;
  markAvailability: (available: boolean) => void;
  takeawayVat: boolean;
  changeTakeawayVat: () => void;
  move: () => void;
  remove: () => void;
  done: () => void;
}) {
  const selected = countOf("folders.selected", options.count);
  const label = options.hidden
    ? fill(options.hidden === 1 ? "folders.selected_hidden_one" : "folders.selected_hidden", {
        selected,
        hidden: String(options.hidden),
      })
    : selected;
  const batchBlocked =
    !options.availabilityCount ||
    options.busy ||
    options.availabilityWaiting ||
    options.availabilityWriting !== null;
  const actions: SelectingAction[] = [
    { id: "move", label: t("folders.move"), disabled: !options.count || options.busy },
    ...[true, false].map((available) => ({
      id: available ? "mark-available" : "mark-unavailable",
      label: t(available ? "product.mark_available" : "product.mark_unavailable"),
      loading: options.showAvailabilityProgress && options.availabilityWriting === available,
      disabled: batchBlocked,
    })),
  ];
  if (options.takeawayVat)
    actions.push({
      id: "change-takeaway-vat",
      label: t("product.change_takeaway_vat"),
      disabled: batchBlocked,
    });
  actions.push({
    id: "delete",
    label: t("action.delete"),
    destructive: true,
    disabled: options.deleteWaiting || options.busy,
    loading: options.deleting,
  });
  const commands = {
    move: options.move,
    "mark-available": () => options.markAvailability(true),
    "mark-unavailable": () => options.markAvailability(false),
    "change-takeaway-vat": options.changeTakeawayVat,
    delete: options.remove,
  };
  return html`<wt-selecting-header
      slot="toolbar-bottom"
      data-test="selection-bar"
      layout="dashboard"
      .open=${options.selecting}
      .label=${label}
      .emptySelection=${options.count === 0}
      .countWidthLabel=${countOf("folders.selected", Math.max(2, options.count))}
      .cancelLabel=${t("action.cancel")}
      .moreLabel=${t("action.more_actions")}
      .actions=${actions}
      @wt-selecting-cancel=${(event: Event) => {
        event.stopPropagation();
        options.done();
      }}
      @wt-selecting-action=${(event: CustomEvent<{ action: keyof typeof commands }>) => {
        event.stopPropagation();
        commands[event.detail.action]();
      }}
    ></wt-selecting-header
    >${
      options.readingFolders
        ? html`<div data-folder-loading slot="toolbar-bottom">
            ${options.slowFolders ? firstReadNotice("waiting", readStateCopy(currentLocale()), undefined, true) : html`<span role="status">${t("folders.summary_loading")}</span>`}
          </div>`
        : nothing
    }`;
}
