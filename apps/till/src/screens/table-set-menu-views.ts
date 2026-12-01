import { css, html, nothing } from "lit";
import { t } from "../i18n/t.js";
import type { TableSetMenuBill } from "../state/table-set-menu-bill.js";
import type { BillDiscountsView } from "../widgets/bill-discount-row.js";
import "../widgets/set-menu-bill-view.js";

export const tableSetMenuViewStyles = css`
  .set-menu-courses:not([hidden]) {
    display: contents;
  }

  .set-menu-views {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    margin: var(--wt-space-2) var(--wt-space-3) var(--wt-space-1);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
  }
  .set-menu-views button {
    min-height: var(--wt-tap-min);
    padding: 0 var(--wt-space-1);
    border: 0;
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    font: inherit;
    font-weight: var(--wt-font-weight-bold);
    cursor: pointer;
  }
  .set-menu-views button:first-child {
    border-start-start-radius: inherit;
    border-end-start-radius: inherit;
  }
  .set-menu-views button:last-child {
    border-start-end-radius: inherit;
    border-end-end-radius: inherit;
  }
  .set-menu-views button:focus-visible {
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }
  .set-menu-views button[aria-pressed="true"] {
    color: var(--wt-color-surface);
    background: var(--wt-color-text);
  }
`;

export function tableSetMenuSwitch(onBill: boolean, choose: (bill: boolean) => void) {
  return html`<div class="set-menu-views" role="group" aria-label=${t("set_menu.view_switch")}>
    <button type="button" aria-pressed=${String(!onBill)} @click=${() => choose(false)}>
      ${t("set_menu.view_courses")}
    </button>
    <button type="button" aria-pressed=${String(onBill)} @click=${() => choose(true)}>
      ${t("set_menu.view_bill")}
    </button>
  </div>`;
}

export function tableSetMenuRows(
  bill: TableSetMenuBill | undefined,
  onBill: boolean,
  priceUnavailable: boolean,
  courseNames: Readonly<Record<string, string>>,
  compMenu: ((id: string, name: string) => void) | undefined,
  busy: boolean,
  discounts: BillDiscountsView,
) {
  if (!onBill) {
    return bill?.menus.length === 0 && !bill.exact
      ? html`<p data-not-cheapest>${t("set_menu.none_maybe_cheaper")}</p>`
      : nothing;
  }
  const priceStatus = priceUnavailable ? "unavailable" : "pending";
  return html`<till-set-menu-bill-view
    .bill=${bill}
    .priceStatus=${bill?.menus.length ? undefined : priceStatus}
    .courseNames=${courseNames}
    .compMenu=${compMenu}
    .busy=${busy}
    .discounts=${discounts}
  ></till-set-menu-bill-view>`;
}
