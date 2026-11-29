import type { StreamStatusView } from "../api/backup-api.js";
import { alertMessage } from "../i18n/alerts.js";
import { currentLocale } from "../i18n/t.js";

const RETRYABLE_STOPS = new Set([
  "start_failed",
  "supervisor_failed",
  "litestream_unavailable",
  "reseal_required",
]);

export function canRetryStream(status: StreamStatusView): boolean {
  if (!("reason" in status) || status.reason === null || status.toSpare === true) return false;
  return status.state === "refused"
    ? status.reason === "pointer_missing"
    : status.state === "off" && RETRYABLE_STOPS.has(status.reason);
}

export function streamFailureMessage(status: StreamStatusView): string | undefined {
  if (!("reason" in status) || status.reason === null) return undefined;
  const { reason, toSpare } = status;
  const message = (code: string) => alertMessage(code, { reason, toSpare }, currentLocale());

  if (status.state === "refused") {
    if (reason === "pointer_changed" || reason === "pointer_newer_term")
      return message("backup.stream_refused");
    if (reason === "config_unsafe" || reason === "folder_in_use")
      return message("backup.stream_settings_unusable");
    return message("backup.stream_stopped");
  }
  if (status.state !== "off") return undefined;
  if (reason === "numbered_key_required")
    return alertMessage("backup.stream_stopped", { numberedKeyRequired: true }, currentLocale());
  if (RETRYABLE_STOPS.has(reason) || reason === "no_membership")
    return message("backup.stream_stopped");
  return undefined;
}
