import { html, nothing, type TemplateResult } from "lit";
import { orderSheetInsets, placeOrderPanels } from "./table-action-panel-placement.js";

type Content = TemplateResult | typeof nothing;

interface OrderColumn {
  wide: boolean;
  menuOpen: boolean;
  label: string;
  orderId?: string | undefined;
  heading?: Content;
  top: Content;
  notices?: HTMLElement | typeof nothing;
  menu?: ((hidden: boolean) => TemplateResult) | undefined;
  rows: TemplateResult;
  panel?: Content;
  docked?: boolean;
  foot: TemplateResult;
  dialogs?: Content;
}

export function orderTopBar(options: {
  inert: boolean;
  backLabel: string | null;
  backDisabled?: boolean;
  back: (() => void) | undefined;
  title: TemplateResult;
  actions: Content;
  notice?: Content;
}) {
  return html`<wt-top-bar
    data-order-top-bar
    part="top-bar"
    .backDisabled=${options.backDisabled ?? false}
    ?inert=${options.inert}
    back-icon="home"
    .backLabel=${options.backLabel}
    @wt-back=${options.back}
  >
    ${options.title} ${options.actions} ${options.notice}
  </wt-top-bar>`;
}

/** Keep the menu mounted between views so its open section and search survive. */
export function orderColumn(column: OrderColumn) {
  const columns = column.wide && column.menu !== undefined;
  const covered = !columns && column.menuOpen;
  const docked = column.docked ?? true;
  return html`
    <section
      class=${columns ? "screen columns" : "screen"}
      data-order-id=${column.orderId ?? nothing}
      aria-label=${column.label}
    >
      ${column.heading} ${column.top} ${column.notices}
      <div class="layout">
        ${
          column.menu === undefined
            ? html`<section class="draft-pane" data-draft-pane>${column.rows}</section>`
            : html`<div class=${columns ? "ordering side-by-side" : "ordering"}>
                ${column.menu(!columns && !covered)}
                <section
                  class="draft-pane"
                  data-draft-pane
                  aria-labelledby="draft-title"
                  ?hidden=${covered}
                >
                  ${column.rows}
                </section>
              </div>`
        }
        ${column.panel}
      </div>
      <div
        class=${docked ? "order-dock" : nothing}
        ?data-order-dock=${docked}
        ?hidden=${covered}
        ?inert=${covered}
      >
        ${column.foot}
      </div>
      ${column.dialogs}
    </section>
  `;
}

export function columnInsets(root: HTMLElement | DocumentFragment, wide: boolean) {
  return orderSheetInsets(wide ? root.querySelector("[data-draft-pane]") : null);
}

export function placeColumnPanels(root: HTMLElement | DocumentFragment, wide: boolean) {
  placeOrderPanels(root, () => columnInsets(root, wide));
}
