import { css, html, nothing } from "lit";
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

export const printerQueueStyles = css`
  wt-data-table::part(job-reason) {
    max-width: calc(var(--wt-space-6) * 8);
    overflow-wrap: anywhere;
  }
  wt-data-table::part(job-failed),
  wt-data-table::part(job-held),
  wt-data-table::part(job-unknown),
  wt-data-table::part(job-stuck) {
    font-weight: var(--wt-font-weight-bold);
  }
  wt-data-table::part(job-send-details) {
    max-width: calc(var(--wt-space-6) * 10);
    margin-block: var(--wt-space-1) 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .queue-move-hint {
    color: var(--wt-color-text-muted);
  }
  .queue-move-attention::part(action) {
    --wt-action-padding: var(--wt-space-2) var(--wt-space-3);
    margin-block-end: 0;
  }
`;

const movablePrintouts = [
  "kitchen_ticket",
  "receipt",
  "full_invoice",
  "corrective_invoice",
  "corrective_receipt",
  "refund_receipt",
] as const;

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
  jobs: PrintJobRow[],
  open: (offer: PrintQueueMoveOffer) => void,
) {
  if (offers.length === 0) return nothing;
  const kindById = new Map(jobs.map(({ id, printout }) => [id, printout?.kind]));
  return offers.map((offer) => {
    const kinds = new Set(offer.jobIds.map((id) => kindById.get(id)));
    const kind =
      (kinds.size === 1 && movablePrintouts.find((kind) => kinds.has(kind))) || "printout";
    const count = String(offer.jobIds.length);
    const amount = offer.jobIds.length === 1 ? "one" : "many";
    const title = fill(`printers.move_stuck_${amount}`, {
      count,
      printer: offer.printerName,
      printouts: t(`printers.move_${kind}_${amount}`),
    });
    const hint = t(
      kind === "kitchen_ticket"
        ? `printers.move_kitchen_hint_${amount}`
        : `printers.move_hint_${amount}`,
    );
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
        ><strong>${title}</strong>
        ${offer.targetPrinterIds.length ? html`<span class="queue-move-hint">${hint}</span>` : nothing}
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

function connectionDetails(reason: string | null | undefined, printer: string): string | undefined {
  switch (reason) {
    case "print_job.could_not_connect":
      return fill("printers.job_connect_details", { printer });
    case "print_job.connection_refused":
      return fill("printers.job_connection_refused_details", { printer });
    default:
      return undefined;
  }
}

function queueWaitMessage(job: PrintJobRow): string | undefined {
  if (job.waitReason === "print_job.stopped_answering")
    return fill("printers.job_stopped_answering_details", { printer: job.printerName });
  return connectionDetails(job.waitReason, job.printerName) ?? jobWaitMessage(job);
}

export function queueJobStatusSearch(job: PrintJobRow): string {
  return [jobStatusName(jobStatus(job)), jobErrorMessage(job), queueWaitMessage(job)].join(" ");
}

export function renderQueueJobStatus(job: PrintJobRow) {
  const status = jobStatus(job);
  const stuck = job.stuck && status === "queued";
  const waiting = queueWaitMessage(job);
  const error = jobErrorMessage(job);
  const failedSend = jobHasFailedSend(job);
  const details = connectionDetails(job.lastError, job.printerName) ?? `${job.printerName}.`;
  const tries =
    job.attempts === 1
      ? t("printers.job_one_try")
      : fill("printers.job_tries", { count: String(job.attempts) });
  return html`<span
      part=${stuck ? "job-stuck" : `job-${status}`}
      data-test=${`job-status-${job.id}`}
      ><dashboard-status-dot
        tone=${stuck ? "warning" : jobStatusTone(status)}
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
        : html`<p part="job-reason job-send-details" data-test=${`job-wait-${job.id}`}>
            ${waiting}
          </p>`
    }`;
}
