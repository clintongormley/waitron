import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, focusFirstInvalid, type PrinterPaper, type WtDialog } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import type { DashboardApi } from "../api/client.js";
import type { PrintJobRow, Printer, PrintQueueMoveOffer } from "../api/printing-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { refusal } from "../i18n/form-message.js";
import { printerChoiceDetail } from "../i18n/domain.js";
import { fill, t } from "../i18n/t.js";

/** A receipt printer, or an office printer, which no device ever holds. */
type ReprintPrinter = Pick<Printer, "id" | "name" | "active"> & {
  paperWidth: PrinterPaper;
  portable?: boolean;
  holder?: Printer["holder"];
};

/** Asks which printer a print-queue job is reprinted on, from what its row already says. It holds
 * no draft (as the Orders screen's reprint dialog): its one input is a single choice. Sends a
 * bubbling, composed `reprinted` naming the printer once the server has it, and `reprint-close`
 * when the person closes it. */
@customElement("dashboard-print-job-reprint-dialog")
export class PrintJobReprintDialog extends LitElement {
  static override styles = [
    baseStyles,
    emptyReadMessageStyles,
    css`
      p {
        margin-block: var(--wt-space-3);
      }
      .rule {
        margin-block-end: 0;
        color: var(--wt-color-text-muted);
      }
    `,
  ];
  @property({ attribute: false }) api!: Pick<DashboardApi, "resendPrintJob" | "moveStuckPrintJobs">;
  @property({ attribute: false }) moveOffer: PrintQueueMoveOffer | null = null;
  @property({ type: Boolean }) elsewhereOnly = false;
  @property({ attribute: false }) job: PrintJobRow | null = null;
  @property({ attribute: false }) printers: ReprintPrinter[] = [];
  @state() private printerId = "";
  @state() private sending = false;
  @state() private errorKey: string | null = null;
  /** A refusal naming the chosen printer, shown under the field until another is chosen. */
  @state() private printerErrorKey: string | null = null;
  /** Counts openings, so an answer for an earlier job never updates this one. */
  #opening = 0;

  /** A new row for the same job is a refresh of what it offers, not a new opening. */
  override willUpdate(changed: PropertyValues<this>): void {
    if (
      (changed.has("job") && changed.get("job")?.id !== this.job?.id) ||
      changed.has("moveOffer") ||
      changed.has("elsewhereOnly")
    ) {
      this.#opening += 1;
      this.sending = false;
      this.errorKey = null;
      this.printerErrorKey = null;
      this.printerId = this.#original()?.id ?? "";
    } else if (
      (changed.has("printers") || changed.has("job")) &&
      this.printerId !== "" &&
      !this.#offers().some((printer) => printer.id === this.printerId)
    ) {
      this.printerId = this.#original()?.id ?? "";
      this.printerErrorKey = null;
    }
  }

  /** The job's own printer, offered while it is active and the job is not stuck on it. */
  #original(): ReprintPrinter | undefined {
    const job = this.job;
    if (job === null || job.stuck || this.elsewhereOnly) return undefined;
    return this.printers.find((printer) => printer.id === job.printerId && printer.active);
  }

  #offers(): ReprintPrinter[] {
    const ids = new Set(this.moveOffer?.targetPrinterIds ?? this.job?.reprintPrinterIds ?? []);
    const others = this.printers
      .filter(
        (printer) => printer.active && ids.has(printer.id) && printer.id !== this.job?.printerId,
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    const original = this.#original();
    return original ? [original, ...others] : others;
  }

  async #send(offers: ReprintPrinter[]): Promise<void> {
    const { job, moveOffer } = this;
    if ((!job && !moveOffer) || this.printerId === "" || this.sending) return;
    const opening = this.#opening;
    const printerId = this.printerId;
    const printerName = offers.find((printer) => printer.id === printerId)?.name ?? "";
    this.sending = true;
    this.errorKey = null;
    this.printerErrorKey = null;
    try {
      let moved: { moved: number; skipped: number } | undefined;
      if (moveOffer) {
        moved = await this.api.moveStuckPrintJobs(
          moveOffer.sourcePrinterId,
          printerId,
          moveOffer.jobIds,
        );
      } else if (job) {
        await this.api.resendPrintJob(job.id, printerId);
      }
      if (opening !== this.#opening) return;
      this.dispatchEvent(
        new CustomEvent("reprinted", {
          detail: { printerName, moved },
          bubbles: true,
          composed: true,
        }),
      );
    } catch (error) {
      if (opening !== this.#opening) return;
      const code = codeOf(error);
      if (code === "print_job.printer_unsuitable") this.printerErrorKey = code;
      else this.errorKey = code;
    } finally {
      if (opening === this.#opening) this.sending = false;
    }
    if (this.printerErrorKey !== null) {
      await this.updateComplete;
      if (opening === this.#opening && this.printerErrorKey !== null)
        await focusFirstInvalid(this.renderRoot);
    }
  }

  #renderChoice(job: PrintJobRow | null, offers: ReprintPrinter[]) {
    if (offers.length === 0)
      return html`<div data-test="reprint-nowhere">
        ${emptyReadMessage(
          // A job stuck on an active printer no agent sees is not offered it either.
          job === null ||
            this.printers.some((printer) => printer.id === job.printerId && printer.active)
            ? t("printers.reprint_none_elsewhere")
            : fill(
                job.reprintRule === "own"
                  ? "printers.reprint_original_off"
                  : "printers.reprint_none",
                { printer: job.printerName },
              ),
        )}
      </div>`;
    const rule =
      job?.reprintRule === "wide_enough"
        ? t("printers.reprint_wide_enough")
        : job?.reprintRule === "own"
          ? t("printers.reprint_own_only")
          : "";
    return html`${
        job?.stuck && !this.elsewhereOnly
          ? html`<p data-test="reprint-stuck">
              ${fill("printers.reprint_stuck", { printer: job.printerName })}
            </p>`
          : nothing
      }<wt-combobox
        name="printerId"
        search="auto"
        required
        label=${t("printers.reprint_printer")}
        .options=${offers.map((printer) => ({
          value: printer.id,
          label: printer.name,
          trailing: printerChoiceDetail(printer, {
            busy: printer.portable === true && printer.holder != null,
          }),
        }))}
        .value=${this.printerId}
        .error=${
          this.printerErrorKey === null
            ? ""
            : job?.kind === "a4"
              ? t("printers.reprint_destination_unavailable")
              : codeMessage(this.printerErrorKey)
        }
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          this.printerId = event.detail.value;
          this.errorKey = null;
          this.printerErrorKey = null;
        }}
      ></wt-combobox
      >${rule === "" ? nothing : html`<p class="rule" data-test="reprint-rule">${rule}</p>`}`;
  }

  override render() {
    const job = this.job;
    const offers = this.#offers();
    const chosen = this.printerId !== "";
    const open = job !== null || this.moveOffer !== null;
    const moving = this.moveOffer !== null || this.elsewhereOnly;
    const heading = t(moving ? "printers.move_one" : "printers.resend_job");
    return html`<wt-dialog
      .open=${open}
      heading=${heading}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget)
          this.dispatchEvent(new CustomEvent("reprint-close", { bubbles: true, composed: true }));
      }}
    >
      ${open ? this.#renderChoice(job, offers) : nothing}
      <wt-form-actions slot="footer" .error=${refusal(this.errorKey) ?? ""}>
        <wt-button
          slot="cancel"
          variant="secondary"
          data-test="reprint-cancel"
          @click=${() =>
            void this.renderRoot.querySelector<WtDialog>("wt-dialog")?.requestClose("cancel")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-test="reprint-send"
          variant=${chosen || this.sending ? "primary" : "secondary"}
          ?disabled=${!chosen}
          ?loading=${this.sending}
          @click=${() => void this.#send(offers)}
          >${t(moving ? "printers.move_print" : "printers.resend_job")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-print-job-reprint-dialog": PrintJobReprintDialog;
  }
}
