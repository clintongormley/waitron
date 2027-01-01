import { css, html, nothing } from "lit";
import {
  phoneRowJoined,
  phoneRowLabelled,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import type { DataTableColumn } from "@waitron/ui/src/components/wt-data-table.js";
import type { PrintJobRow, PrintQueueMoveOffer } from "../api/printing-api.js";
import { printJobLabel } from "../widgets/print-job-label.js";
import { guideHref } from "../help-guide.js";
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
import { printerTime } from "./printer-list-presentation.js";
import "../widgets/status-dot.js";

export function printQueueHelp() {
  return html`<wt-help-tooltip
    mode="help-mode"
    slot="toolbar-start"
    placement="inline"
    data-test="queue-help"
    aria-label=${fill("help.badge_label", { part: t("printers.jobs_title") })}
    guide-href=${guideHref("printers.print-queue")}
    guide-label=${t("help.guide_link")}
    >${t("printers.queue_help")}</wt-help-tooltip
  >`;
}

export function printQueuePagination(
  jobs: readonly PrintJobRow[],
  page: number,
  change: (page: number) => void,
) {
  const hasOlder =
    jobs.filter(({ status }) => status === "done" || status === "unknown").length >= 100;
  return hasOlder || page > 0
    ? html`<wt-button
          data-test="newer-print-jobs"
          data-history-page
          ?disabled=${page === 0}
          @click=${() => change(page - 1)}
          >${t("printers.newer_jobs")}</wt-button
        >
        <wt-button
          data-test="older-print-jobs"
          data-history-page
          ?disabled=${!hasOlder}
          @click=${() => change(page + 1)}
          >${t("printers.older_jobs")}</wt-button
        >`
    : nothing;
}

export const printerQueueStyles = css`
  wt-data-table::part(job-reason) {
    overflow-wrap: anywhere;
  }
  wt-data-table:not([phone-rows])::part(job-reason) {
    max-width: calc(var(--wt-space-6) * 8);
  }
  wt-data-table::part(job-date) {
    white-space: nowrap;
  }
  wt-data-table::part(job-printout) {
    display: block;
    text-wrap: balance;
  }
  wt-data-table[phone-rows]::part(job-reason) {
    margin-block: 0;
  }
  wt-data-table::part(job-failed),
  wt-data-table::part(job-held),
  wt-data-table::part(job-unknown),
  wt-data-table::part(job-stuck) {
    font-weight: var(--wt-font-weight-bold);
  }
  wt-data-table::part(job-send-details) {
    margin-block: var(--wt-space-1) 0;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  wt-data-table::part(job-phone-move) {
    display: block;
    margin-block-start: var(--wt-space-2);
  }
  wt-data-table::part(job-attempts-sentence) {
    display: inline-block;
    max-inline-size: 100%;
  }
  .queue-move-attention::part(action) {
    --wt-action-padding: var(--wt-space-2) var(--wt-space-3);
    margin-block-end: 0;
  }
`;

const namedMoveKinds = [
  "kitchen_ticket",
  "receipt",
  "full_invoice",
  "corrective_invoice",
  "corrective_receipt",
  "cancellation_invoice",
  "cancellation_receipt",
  "replacement_invoice",
  "replacement_receipt",
  "receipt_credit",
  "refund_receipt",
] as const;

function movePrintout(job: PrintJobRow, open: (job: PrintJobRow) => void) {
  return job.canResend &&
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
    : nothing;
}

export function movePrintoutColumn(open: (job: PrintJobRow) => void): DataTableColumn<PrintJobRow> {
  return {
    key: "move",
    label: t("printers.move_one"),
    hideHeadingLabel: true,
    cell: (job) => movePrintout(job, open),
  };
}

export function queueJobDate(at: string | null, label?: string) {
  const time = printerTime(at);
  return html`<span part="job-date">${label ? phoneRowLabelled(label, time) : time}</span>`;
}

export function printJobPhoneRow(
  job: PrintJobRow,
  printer: ReturnType<typeof html>,
  openMove?: (job: PrintJobRow) => void,
) {
  const move = openMove ? movePrintout(job, openMove) : nothing;
  return {
    title: printJobLabel(job),
    end: queueJobBadge(job, true),
    detail: html`${queueJobDetails(job, true)}
    ${phoneRowJoined(
      [
        phoneRowLabelled(t("printers.job_printer"), printer),
        queueJobDate(job.createdAt, t("printers.queued_label")),
        job.deliveredAt ? queueJobDate(job.deliveredAt, t("printers.delivered_label")) : nothing,
      ],
      " · ",
    )}
    ${move === nothing ? nothing : html`<span part="job-phone-move">${move}</span>`}`,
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
    const kind = (kinds.size === 1 && namedMoveKinds.find((kind) => kinds.has(kind))) || "printout";
    const count = String(offer.jobIds.length);
    const amount = offer.jobIds.length === 1 ? "one" : "many";
    const title = fill(`printers.move_stuck_${amount}`, {
      count,
      printer: offer.printerName,
      printouts: t(`printers.move_${kind}_${amount}`),
    });
    const other = String(offer.ownOnlyCount);
    const action =
      amount === "one" ? t("printers.move_stuck_it") : fill("printers.move_stuck_all", { count });
    return html`<wt-banner
      class="printer-attention queue-move-attention"
      data-test=${`move-stuck-${offer.sourcePrinterId}`}
      action-label=${offer.targetPrinterIds.length ? action : ""}
      action-variant="secondary"
      @wt-banner-action=${() => open(offer)}
    >
      <wt-icon slot="icon" name="error" aria-hidden="true"></wt-icon>
      <span slot="message" data-test="move-stuck-summary"
        ><strong>${title}</strong>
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
    cell: (job) => html`<span part="job-printout">${printJobLabel(job)}</span>`,
  };
}

function connectionDetails(reason: string | null | undefined, printer: string): string | undefined {
  switch (reason) {
    case "print_job.could_not_connect":
      return fill("printers.job_connect_details", { printer });
    case "print_job.connection_refused":
      return fill("printers.job_connection_refused_details", { printer });
    case "print_job.stopped_answering":
      return fill("printers.job_stopped_answering_details", { printer });
    default:
      return undefined;
  }
}

function queueWaitMessage(job: PrintJobRow): string | undefined {
  return connectionDetails(job.waitReason, job.printerName) ?? jobWaitMessage(job);
}

export function queueJobStatusSearch(job: PrintJobRow): string {
  return [jobStatusName(jobStatus(job)), jobErrorMessage(job), queueWaitMessage(job)].join(" ");
}

export function renderQueueJobStatus(job: PrintJobRow) {
  return html`${queueJobBadge(job)}${queueJobDetails(job)}`;
}

function queueJobBadge(job: PrintJobRow, phone = false) {
  const status = jobStatus(job);
  const stuck = job.stuck && status === "queued";
  return html`<span
    part=${stuck ? "job-stuck" : `job-${status}`}
    data-test=${`job-status-${job.id}`}
    ><dashboard-status-dot tone=${stuck ? "warning" : jobStatusTone(status)}></dashboard-status-dot
    >${!phone && jobHasFailedSend(job) ? html`<span data-test=${`job-error-${job.id}`}>${jobErrorMessage(job)}</span>` : jobStatusName(status)}</span
  >`;
}

function queueJobDetails(job: PrintJobRow, phone = false) {
  const retrying =
    job.status === "queued" &&
    job.attempts > 0 &&
    (job.lastError === "print_job.could_not_connect" ||
      job.lastError === "print_job.connection_refused");
  const error = jobErrorMessage(job);
  const failedSend = retrying || jobHasFailedSend(job);
  const showsTries = failedSend && job.attempts > 0;
  const waiting =
    showsTries && job.waitReason === job.lastError ? undefined : queueWaitMessage(job);
  const details =
    connectionDetails(job.lastError, job.printerName) ??
    fill("printers.job_failed_details", { printer: job.printerName });
  const tries =
    job.attempts === 1
      ? t("printers.job_one_try")
      : fill("printers.job_tries", { count: String(job.attempts) });
  return html`${
    showsTries
      ? html`<p part="job-reason job-send-details" data-test=${`job-send-attempts-${job.id}`}>
          ${details} <span part="job-attempts-sentence">${tries}</span>
        </p>`
      : nothing
  }${
    (!failedSend || (phone && job.attempts === 0)) && error !== undefined
      ? html`<p part="job-reason job-send-details" data-test=${`job-error-${job.id}`}>${error}</p>`
      : nothing
  }${
    waiting === undefined
      ? nothing
      : html`<p part="job-reason job-send-details" data-test=${`job-wait-${job.id}`}>${waiting}</p>`
  }`;
}
