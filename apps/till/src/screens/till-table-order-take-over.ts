import { html, type TemplateResult } from "lit";
import { named, t } from "../i18n/t.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { trackDialog } from "../widgets/track-dialog.js";
import type { TakeOverDraftDetail, TillTableOrderScreen } from "./till-table-order-screen.js";
import type { TableOrderSplitPanel, TakeOverAsked } from "./till-table-order-split-panel.js";

interface TakeOverOptions {
  host: Pick<
    TillTableOrderScreen,
    "otherDrafts" | "renderRoot" | "takeOversAnswered" | "updateComplete" | "wide"
  >;
  splitPanel: Pick<TableOrderSplitPanel, "focusTakeOverReply" | "prompt" | "takeOverReplied">;
  takeOverPending: TakeOverAsked | null;
  takeOverSent: number | null;
  orderShown(): boolean;
  showOrder(): Promise<void>;
  lineSummary(line: OrderLine, nameClass: string): TemplateResult;
  dispatch(type: "take-over-draft", detail: TakeOverDraftDetail): void;
}

export class TableOrderTakeOver {
  readonly #host: TakeOverOptions["host"];

  constructor(private readonly options: TakeOverOptions) {
    this.#host = options.host;
  }

  /** The draft whose take-over has just answered, until its dialog has closed. */
  #takeOverAnswered?: TakeOverAsked;
  watchReply(): void {
    if (
      this.options.takeOverSent !== null &&
      this.#host.takeOversAnswered !== this.options.takeOverSent
    ) {
      this.#takeOverAnswered = this.options.takeOverPending ?? undefined;
      if (this.#takeOverAnswered?.billId !== undefined) this.options.splitPanel.takeOverReplied();
      this.options.takeOverSent = null;
      this.options.takeOverPending = null;
    }
  }

  /** Read-only: nothing in a panel changes or sends another person's lines but taking them over. */
  panels(draft: WorkingOrderStore): TemplateResult[] {
    const busy = draft.sending || this.options.takeOverSent !== null;
    return this.#host.otherDrafts.map((other, index) => {
      const title = other.takenFromYou
        ? named(other.ownerName, t("table.draft_taken_by"), t("table.draft_taken_by_unnamed"))
        : named(other.ownerName, t("table.others_draft"), t("table.others_draft_unnamed"));
      return html`<section
        class="other-draft"
        data-other-draft=${other.id}
        aria-labelledby=${`other-draft-${index}`}
      >
        <h3 class="other-draft-title" id=${`other-draft-${index}`}>${title}</h3>
        <ul class="other-draft-lines">
          ${other.lines.map(
            (line) =>
              html`<li class="other-draft-line" data-other-draft-line>
                ${this.options.lineSummary(line, "other-draft-name")}
              </li>`,
          )}
        </ul>
        <wt-button
          variant="secondary"
          data-take-over=${other.id}
          aria-label=${`${t("table.take_over")} · ${title}`}
          ?disabled=${busy}
          @click=${() => (this.options.takeOverPending = other)}
        >
          ${t("table.take_over")}
        </wt-button>
      </section>`;
    });
  }

  dialog(): TemplateResult {
    const other = this.options.takeOverPending;
    const name = other?.ownerName ?? "";
    return html`<wt-dialog
      ${trackDialog()}
      class="take-over-dialog"
      data-take-over-dialog
      .open=${other !== null}
      .dismissible=${this.options.takeOverSent === null}
      .heading=${named(name, t("table.take_over_title"), t("table.take_over_title_unnamed"))}
      @wt-close=${() => void this.#takeOverClosed()}
    >
      <p data-take-over-body>
        ${named(name, t("table.take_over_body"), t("table.take_over_body_unnamed"))}
      </p>
      <wt-form-actions slot="footer">
        <wt-button
          slot="cancel"
          variant="secondary"
          data-take-over-cancel
          ?disabled=${this.options.takeOverSent !== null}
          @click=${() => (this.options.takeOverPending = null)}
        >
          ${t("action.cancel")}
        </wt-button>
        <wt-button
          variant="primary"
          data-take-over-confirm
          ?disabled=${this.options.takeOverSent !== null}
          @click=${() => this.#confirmTakeOver()}
        >
          ${t("table.take_over_confirm")}
        </wt-button>
      </wt-form-actions>
    </wt-dialog>`;
  }

  /** Once answered, focus goes to the draft's Take over when the draft is still there, and
   * otherwise to the person's own order, which now holds it. */
  async #takeOverClosed(): Promise<void> {
    this.options.takeOverPending = null;
    const taken = this.#takeOverAnswered;
    this.#takeOverAnswered = undefined;
    if (taken === undefined) return;
    await this.#host.updateComplete;
    if (taken.billId !== undefined) {
      await this.options.splitPanel.focusTakeOverReply(taken.billId);
      return;
    }
    const still = this.#host.otherDrafts.some((other) => other.id === taken.id);
    this.#host.renderRoot
      .querySelector<HTMLElement>(still ? `[data-take-over="${taken.id}"]` : "#draft-title")
      ?.focus();
  }

  /** One request per press: Confirm stays off until the app says this one has answered. */
  #confirmTakeOver(): void {
    const other = this.options.takeOverPending;
    if (other === null || this.options.takeOverSent !== null) return;
    this.options.takeOverSent = this.#host.takeOversAnswered;
    const detail: TakeOverDraftDetail = {
      draftId: other.id,
      revision: other.revision,
      ...(other.billId === undefined
        ? {}
        : {
            billId: other.billId,
            ...(this.options.splitPanel.prompt === undefined
              ? {}
              : { prompt: this.options.splitPanel.prompt }),
          }),
    };
    this.options.dispatch("take-over-draft", detail);
  }

  async reveal(): Promise<void> {
    if (!this.#host.wide && !this.options.orderShown()) await this.options.showOrder();
    await this.#host.updateComplete;
    this.#host.renderRoot
      .querySelector<HTMLElement>("[data-take-over]")
      ?.scrollIntoView({ block: "nearest" });
  }
}
