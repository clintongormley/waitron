import "@waitron/ui/src/components/wt-menu-row.js";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import { css, html } from "lit";
import { t } from "../i18n/t.js";
import { orderSheetInsetStyles } from "../screens/table-action-panel-placement.js";

export const billNoteMenuStyles = css`
  ${actionChoiceStyles}
  ${orderSheetInsetStyles}
  .bill-actions {
    display: block;
    width: max-content;
    margin-inline-start: auto;
  }
  .bill-actions::part(trigger) {
    width: var(--wt-tap-min);
    height: var(--wt-tap-min);
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    background: var(--wt-color-surface);
  }
  .bill-actions [data-row-choice]:disabled {
    background: transparent;
    cursor: not-allowed;
  }
  .bill-note-end {
    display: flex;
    align-items: center;
    gap: var(--wt-menu-row-value-gap);
    max-inline-size: 50%;
    color: var(--wt-color-text-muted);
    font-size: calc((var(--wt-font-size-md) + var(--wt-menu-row-label-size)) / 2);
  }
  .bill-note-preview {
    overflow: hidden;
    max-inline-size: calc(var(--wt-tap-min) * 4 - var(--wt-space-1));
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

export function billNoteMenu(
  label: string,
  note: string | null,
  busy: boolean,
  place: () => void,
  edit: () => void,
) {
  return html`<wt-row-actions
    class="bill-actions table-action-sheet"
    bottom-sheet
    sheet-variant="menu"
    sheet-heading=${label}
    label=${t("table.bill_actions")}
    @wt-row-actions-toggle=${place}
  >
    <button
      type="button"
      data-row-choice
      data-action="kitchen-note"
      ?disabled=${busy}
      @click=${edit}
    >
      <wt-menu-row label=${t("kitchen_note.table_title")} divider>
        <span class="bill-note-end">
          <span class="bill-note-preview">${note}</span>
          <wt-icon name="chevron-right" size="lg"></wt-icon>
        </span>
      </wt-menu-row>
    </button>
  </wt-row-actions>`;
}
