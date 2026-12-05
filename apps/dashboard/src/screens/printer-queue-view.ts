import { html, nothing } from "lit";
import type { DataTableColumn } from "@waitron/ui/src/components/wt-data-table.js";
import type { PrintJobRow } from "../api/printing-api.js";
import { printJobLabel } from "../widgets/print-job-label.js";
import { jobStatusName } from "../i18n/domain.js";
import { fill, t } from "../i18n/t.js";
import {
  jobErrorMessage,
  jobHasFailedSend,
  jobStatus,
  jobStatusTone,
  jobWaitMessage,
} from "../widgets/printer-job-status.js";
import "../widgets/status-dot.js";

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
      ><dashboard-status-dot tone=${jobStatusTone(status)}></dashboard-status-dot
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
