import { type TemplateResult, css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-menu-row.js";
import { t } from "../i18n/t.js";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import type { StringKey } from "../i18n/strings.js";
import { tableActionIcon } from "../widgets/table-party-actions.js";

export function billActionRow(
  key: StringKey,
  choose: (event: Event) => void,
  {
    label = t(key),
    action,
    hook,
    disabled = false,
    description = "",
    direct = false,
    value = "",
  }: {
    label?: string;
    action?: string;
    hook?: "discount" | "invoice" | "receipt" | "reopen";
    disabled?: boolean;
    description?: string;
    direct?: boolean;
    value?: string;
  },
): TemplateResult {
  return html`<button
    type="button"
    data-row-choice
    data-action=${action ?? nothing}
    ?data-discount-bill=${hook === "discount"}
    ?data-choose-bill-invoice=${hook === "invoice"}
    ?data-bill-receipt=${hook === "receipt"}
    ?data-split-after-print=${hook === "reopen"}
    ?disabled=${disabled}
    @click=${choose}
  >
    <wt-menu-row label=${label} .description=${description} .value=${value} ?chevron=${!direct}
      >${tableActionIcon(key)}</wt-menu-row
    >
  </button>`;
}

export function orderBillSheet({
  heading,
  before,
  items,
  place,
}: {
  heading: string;
  before?: TemplateResult;
  items: readonly (TemplateResult | typeof nothing)[];
  place: () => void;
}): TemplateResult {
  return html`<wt-row-actions
    slot="action"
    class="bill-menu table-action-sheet"
    data-table-menu
    bottom-sheet
    panel
    iconSize="lg"
    label=${t("table.bill_actions")}
    sheet-heading=${heading}
    @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
      if (event.target !== event.currentTarget) return;
      (event.currentTarget as HTMLElement).toggleAttribute("data-open", event.detail.open);
      if (event.detail.open) place();
    }}
  >
    ${before}
    <div data-table-menu-bill>${items}</div>
  </wt-row-actions>`;
}

export const billMenuStyles = css`
  .table-action-sheet::part(heading),
  .bill-menu::part(heading) {
    color: var(--wt-color-text);
    font-size: var(--wt-font-size-lg);
    letter-spacing: normal;
    text-transform: none;
    overflow-wrap: anywhere;
  }
  .bill-menu {
    flex: none;
  }
  .party-menu::part(trigger),
  .bill-menu::part(trigger) {
    box-sizing: border-box;
    width: var(--wt-tap-min);
    height: var(--wt-tap-min);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
  }
`;

export const orderBillSheetStyles = css`
  ${actionChoiceStyles}
  .table-action-sheet {
    --wt-menu-sheet-panel-breakpoint: Infinity;
  }
  ${billMenuStyles}
  .bill-menu [data-table-menu-bill] {
    display: flex;
    flex-direction: column;
  }
  .bill-menu [data-table-menu-bill] > [data-row-choice]:last-child {
    border-block-end-color: transparent;
  }
  .bill-menu [data-action="discard"]:enabled,
  .bill-menu [data-action="discard"]:enabled :is(wt-menu-row, wt-icon) {
    color: var(--wt-color-danger);
  }
  .bill-menu [data-row-choice]:disabled {
    color: var(--wt-color-text-muted);
    background: transparent;
    cursor: not-allowed;
  }
`;
