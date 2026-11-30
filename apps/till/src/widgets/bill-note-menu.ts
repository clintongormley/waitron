import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import { css, html } from "lit";
import { t } from "../i18n/t.js";

export const billNoteMenuStyles = css`
  .bill-actions {
    display: block;
    width: max-content;
    margin-inline-start: auto;
  }
  .bill-actions button {
    --wt-action-padding: 0;
  }
  .bill-note-end {
    display: flex;
    align-items: center;
    gap: var(--wt-menu-row-value-gap);
    max-inline-size: min(35vw, calc(var(--wt-tap-min) * 4));
    color: var(--wt-color-text-muted);
  }
  .bill-note-preview {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

export function billNoteMenu(note: string | null, busy: boolean, edit: () => void) {
  return html`<wt-row-actions class="bill-actions" align="end" label=${t("table.bill_actions")}>
    <button type="button" data-action="kitchen-note" ?disabled=${busy} @click=${edit}>
      <wt-menu-row label=${t("kitchen_note.table_title")}>
        <span class="bill-note-end">
          <span class="bill-note-preview">${note}</span>
          <wt-icon name="chevron-right" size="lg"></wt-icon>
        </span>
      </wt-menu-row>
    </button>
  </wt-row-actions>`;
}
