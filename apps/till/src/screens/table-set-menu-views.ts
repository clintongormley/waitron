import { css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { t } from "../i18n/t.js";
import type { TableSetMenuBill } from "../state/table-set-menu-bill.js";
import type { BillDiscountsView } from "../widgets/bill-discount-row.js";
import "../widgets/set-menu-bill-view.js";

export const tableSetMenuViewStyles = css`
  .set-menu-courses:not([hidden]) {
    display: contents;
  }

  .set-menu-views {
    margin: var(--wt-space-2) var(--wt-space-3) var(--wt-space-1);
  }
`;

export function tableSetMenuSwitch(onBill: boolean, choose: (bill: boolean) => void) {
  return html`<wt-segmented-control
    class="set-menu-views"
    label=${t("set_menu.view_switch")}
    hide-label
    equal-width
    .value=${onBill ? "bill" : "courses"}
    .options=${[
      { value: "courses", label: t("set_menu.view_courses") },
      { value: "bill", label: t("set_menu.view_bill") },
    ]}
    @wt-change=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      choose(event.detail.value === "bill");
    }}
  ></wt-segmented-control>`;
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
