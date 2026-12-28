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
  if (!("reason" in status) || status.reason === null) return false;
  return status.state === "refused"
    ? status.reason === "pointer_missing"
    : status.state === "off" && RETRYABLE_STOPS.has(status.reason);
}

export function streamFailureAlert(status: StreamStatusView) {
  if (!("reason" in status) || status.reason === null) return undefined;
  const { reason, toSpare, toCloud } = status;
  const params = {
    reason,
    toSpare,
    toCloud,
    numberedKeyRequired: reason === "numbered_key_required",
  };

  if (status.state === "refused") {
    if (reason === "pointer_changed" || reason === "pointer_newer_term")
      return { code: "backup.stream_refused", params };
    if (reason === "config_unsafe" || reason === "folder_in_use")
      return { code: "backup.stream_settings_unusable", params };
    return { code: "backup.stream_stopped", params };
  }
  if (
    status.state === "off" &&
    (RETRYABLE_STOPS.has(reason) || reason === "no_membership" || params.numberedKeyRequired)
  )
    return { code: "backup.stream_stopped", params };
  return undefined;
}

export function streamFailureMessage(status: StreamStatusView): string | undefined {
  const alert = streamFailureAlert(status);
  return alert && alertMessage(alert.code, alert.params, currentLocale());
}
