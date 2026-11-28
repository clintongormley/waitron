import { css, html, nothing, type TemplateResult } from "lit";
import { t } from "../i18n/t.js";
import type { TableSetMenuBill } from "../state/table-set-menu-bill.js";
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
  courseNames: Readonly<Record<string, string>>,
  compMenu: ((id: string, name: string) => void) | undefined,
  busy: boolean,
) {
  if (!onBill && (bill === undefined || bill.menus.length === 0)) {
    return bill?.exact === false
      ? html`<p data-not-cheapest>${t("set_menu.none_maybe_cheaper")}</p>`
      : nothing;
  }
  if (!onBill && compMenu === undefined) return nothing;
  return html`<till-set-menu-bill-view
    .bill=${bill}
    .coursesOnly=${!onBill}
    .courseNames=${courseNames}
    .compMenu=${compMenu}
    .busy=${busy}
  ></till-set-menu-bill-view>`;
}

export function setMenuSend(count: number, disabled: boolean, send: () => void) {
  return count === 0
    ? nothing
    : html`<wt-button
        variant=${disabled ? "secondary" : "primary"}
        size="lg"
        data-draft-action="send-all"
        ?disabled=${disabled}
        @click=${send}
        >${t("action.send")} ${count}</wt-button
      >`;
}

/** The count's " · " is hidden from screen readers, so Order's name reads "Order 3". */
export function tableOrderViewSwitch(
  items: number,
  onOrder: boolean,
  showMenu: () => void,
  showOrder: () => void,
): TemplateResult {
  return html`<div
    class="view-switch"
    data-view-switch
    role="group"
    aria-label=${t("table.view_switch")}
  >
    <button
      type="button"
      class="option"
      data-view="menu"
      aria-pressed=${String(!onOrder)}
      @click=${showMenu}
    >
      ${t("table.view_menu")}
    </button>
    <button
      type="button"
      class="option"
      data-view="order"
      aria-pressed=${String(onOrder)}
      @click=${showOrder}
    >
      ${t("table.view_order")}${
        items > 0 ? html`<span aria-hidden="true"> ·</span> ${items}` : nothing
      }
    </button>
  </div>`;
}
