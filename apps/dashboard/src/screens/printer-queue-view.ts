import { html, nothing } from "lit";
import type { DataTableColumn } from "@waitron/ui/src/components/wt-data-table.js";
import type { PrintJobRow, PrintQueueMoveOffer } from "../api/printing-api.js";
import { printJobLabel } from "../widgets/print-job-label.js";
import { jobStatusName } from "../i18n/domain.js";
import { fill, t } from "../i18n/t.js";
import {
  ENDED_BY_SERVER,
  jobErrorMessage,
  jobHasFailedSend,
  jobStatus,
  jobStatusTone,
  jobWaitMessage,
} from "../widgets/printer-job-status.js";
import "../widgets/status-dot.js";

export function movePrintoutColumn(open: (job: PrintJobRow) => void): DataTableColumn<PrintJobRow> {
  return {
    key: "move",
    label: t("printers.move_one"),
    cell: (job) =>
      job.canResend &&
      (job.stuck ||
        (job.status === "failed" &&
          (job.lastError === null || !ENDED_BY_SERVER.has(job.lastError)))) &&
      job.reprintPrinterIds.length > 0
        ? html`<wt-button
            variant="secondary"
            data-test=${`move-printout-${job.id}`}
            @click=${() => open(job)}
            >${t("printers.move_one")}</wt-button
          >`
        : nothing,
  };
}

export function renderQueueMoves(
  offers: PrintQueueMoveOffer[],
  open: (offer: PrintQueueMoveOffer) => void,
) {
  return offers.map((offer) => {
    const count = String(offer.jobIds.length);
    const other = String(offer.ownOnlyCount);
    return html`<wt-banner
      class="printer-attention queue-move-attention"
      data-test=${`move-stuck-${offer.sourcePrinterId}`}
      action-label=${offer.targetPrinterIds.length ? fill("printers.move_stuck_all", { count }) : ""}
      action-variant="secondary"
      @wt-banner-action=${() => open(offer)}
    >
      <wt-icon slot="icon" name="error" aria-hidden="true"></wt-icon>
      <span slot="message" data-test="move-stuck-summary"
        ><strong
          >${fill(offer.jobIds.length === 1 ? "printers.move_stuck_one" : "printers.move_stuck_many", { count, printer: offer.printerName })}</strong
        >
        ${offer.ownOnlyCount ? fill(offer.ownOnlyCount === 1 ? "printers.move_own_one" : "printers.move_own_many", { count: other }) : nothing}
        ${offer.targetPrinterIds.length === 0 ? t("printers.move_stuck_no_target") : nothing}
      </span>
    </wt-banner>`;
  });
}

export function renderMoveResult(result: { moved: number; skipped: number } | null) {
  return result === null
    ? nothing
    : html`<p role="status" data-test="move-stuck-result">
        ${fill("printers.move_stuck_result", {
          moved: String(result.moved),
          skipped: String(result.skipped),
        })}
      </p>`;
}

export function printoutColumn(): DataTableColumn<PrintJobRow> {
  return {
    key: "printout",
    label: t("printers.job_printout"),
    searchValue: printJobLabel,
    cell: printJobLabel,
  };
}

export function renderQueueJobStatus(job: PrintJobRow) {
  const status = jobStatus(job);
  const waiting = jobWaitMessage(job);
  const error = jobErrorMessage(job);
  const failedSend = jobHasFailedSend(job);
  const details =
    job.lastError === "print_job.could_not_connect"
      ? fill("printers.job_connect_details", { printer: job.printerName })
      : `${job.printerName}.`;
  const tries =
    job.attempts === 1
      ? t("printers.job_one_try")
      : fill("printers.job_tries", { count: String(job.attempts) });
  return html`<span part=${`job-${status}`} data-test=${`job-status-${job.id}`}
      ><dashboard-status-dot
        tone=${job.stuck && status === "queued" ? "warning" : jobStatusTone(status)}
      ></dashboard-status-dot
      >${failedSend ? html`<span data-test=${`job-error-${job.id}`}>${error}</span>` : jobStatusName(status)}</span
    >${
      failedSend && job.attempts > 0
        ? html`<p part="job-reason job-send-details" data-test=${`job-send-attempts-${job.id}`}>
            ${details} ${tries}
          </p>`
        : nothing
    }${
      !failedSend && error !== undefined
        ? html`<p part="job-reason" data-test=${`job-error-${job.id}`}>${error}</p>`
        : nothing
    }${
      waiting === undefined
        ? nothing
        : html`<p part="job-reason" data-test=${`job-wait-${job.id}`}>${waiting}</p>`
    }`;
}
