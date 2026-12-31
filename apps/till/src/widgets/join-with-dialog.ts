import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import type { TableState } from "../api/floor-api.js";
import { t } from "../i18n/t.js";
import { tablePicker, tablePickerStyles } from "./table-picker.js";
import { trackDialog } from "./track-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";

export interface JoinWithPickDetail {
  tableId: string;
  targetId: string;
}

/**
 * Join with…: the tables `table` may be joined to, each acting at once. A pick sends
 * `join-with-pick` then `join-with-close`; Cancel and Escape send `join-with-close`.
 */
@customElement("till-join-with-dialog")
export class TillJoinWithDialog extends LitElement {
  static override styles = [
    baseStyles,
    tablePickerStyles,
    css`
      /* A window sized to its tiles leaves a short name's tile too narrow for its hint. */
      .body {
        inline-size: min(
          var(--wt-modal-compact-width),
          calc(var(--wt-dialog-max-width) - 2 * var(--wt-space-5))
        );
        max-inline-size: 100%;
      }
    `,
  ];

  /** `null` keeps the dialog closed. */
  @property({ attribute: false }) table: TableState | null = null;
  /** Each group's first member, labelled with its linked party's name, else its merge's, else its own, and carrying the group's soonest booking. */
  @property({ attribute: false }) targets: TableState[] = [];
  @property() heading = "";

  #emit(type: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #pick(table: TableState, target: TableState): void {
    this.#emit("join-with-pick", {
      tableId: table.id,
      targetId: target.id,
    } satisfies JoinWithPickDetail);
    this.#emit("join-with-close");
  }

  #body(table: TableState) {
    return html`<div class="body">
        ${tablePicker(this.targets, (target) => this.#pick(table, target), {
          empty: t("table.no_other_tables"),
          ownPartyId: table.party?.id,
        })}
      </div>
      <wt-form-actions slot="footer">
        <wt-button
          slot="cancel"
          data-join-with-cancel
          variant="secondary"
          @click=${() => this.#emit("join-with-close")}
        >
          ${t("action.cancel")}
        </wt-button>
      </wt-form-actions>`;
  }

  override render() {
    const table = this.table;
    return html`<wt-dialog
      ${trackDialog()}
      .open=${table !== null}
      .heading=${this.heading}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (this.table !== null) this.#emit("join-with-close");
      }}
    >
      ${table === null ? nothing : this.#body(table)}
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-join-with-dialog": TillJoinWithDialog;
  }
}
