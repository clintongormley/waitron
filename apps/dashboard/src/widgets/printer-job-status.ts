import type { PrintJobRow, PrintJobStatus } from "../api/printing-api.js";
import { holdReason } from "../i18n/a4-holds.js";
import { codeMessage } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import { pageFailureReason } from "./page-test-pages.js";
import type { StatusDotTone } from "./status-dot.js";

type DisplayStatus = PrintJobStatus | "held";

export const JOB_STATUSES: readonly DisplayStatus[] = [
  "queued",
  "printing",
  "held",
  "done",
  "failed",
  "unknown",
];

export function jobStatus(job: PrintJobRow): DisplayStatus {
  return job.printerHold == null ? job.status : "held";
}

export function jobStatusTone(status: DisplayStatus): StatusDotTone {
  switch (status) {
    case "done":
      return "success";
    case "failed":
      return "danger";
    case "held":
    case "unknown":
      return "warning";
    case "printing":
      return "primary";
    default:
      return "muted";
  }
}

/** The `last_error` codes of a job the server ended itself, setting its attempts to the cap. */
export const ENDED_BY_SERVER = new Set([
  "printer.deleted",
  "print_job.moved",
  "print_job.day_closed",
  "receipt.out_of_date",
]);

const LOCALIZED_JOB_REASONS = new Set([
  ...ENDED_BY_SERVER,
  "print_job.drawer_expired",
  "print_job.drawer_outcome_unknown",
]);

const SEND_FAILURES = new Set([
  "print_job.could_not_connect",
  "print_job.connection_refused",
  "print_job.stopped_answering",
  "print_job.delivery_failed",
]);

export function jobReason(lastError: string): string {
  if (lastError === "restart") return t("printers.job_result_restart");
  if (lastError === "timeout") return t("printers.job_result_timeout");
  if (LOCALIZED_JOB_REASONS.has(lastError) || SEND_FAILURES.has(lastError))
    return codeMessage(lastError);
  return pageFailureReason(lastError) ?? codeMessage("print_job.delivery_failed");
}

export function jobHasFailedSend(job: PrintJobRow): boolean {
  const reason = job.lastError;
  return (
    job.kind !== "a4" &&
    job.status === "failed" &&
    reason !== null &&
    !LOCALIZED_JOB_REASONS.has(reason) &&
    reason !== "switched" &&
    reason !== "restart" &&
    reason !== "timeout" &&
    pageFailureReason(reason) === undefined
  );
}

export function jobWaitMessage(job: PrintJobRow): string | undefined {
  if (job.waitReason !== undefined) return codeMessage(job.waitReason);
  if (job.printerHold == null) return undefined;
  if (job.printerHold === "paper_out")
    return fill("printers.job_paper_out", { printer: job.printerName });
  const reason = holdReason(job.printerHold);
  return reason === undefined
    ? undefined
    : fill("printers.job_held", { printer: job.printerName, reason });
}

export function jobErrorMessage(job: PrintJobRow): string | undefined {
  if (job.status === "done" || job.lastError === null) return undefined;
  if (job.lastError === "switched") return t("printers.job_switched_to_receipt");
  if (job.kind === "a4") return pageFailureReason(job.lastError) ?? jobReason(job.lastError);
  return jobReason(job.lastError);
}
