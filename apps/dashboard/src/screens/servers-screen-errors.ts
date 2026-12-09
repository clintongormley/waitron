import { codeMessage, codeOf } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import { dashboardReadError } from "../widgets/dashboard-read-notice.js";

/** Codes whose shared words serve other screens too, so a join refusal words them here. */
const JOIN_WORDS: Partial<Record<string, StringKey>> = {
  "backup.recovery_key_missing": "servers.join_recovery_key_missing",
  "module.config_invalid": "servers.join_module_config_invalid",
};

export function joinRefusal(error: unknown): string {
  const code = codeOf(error);
  const key = JOIN_WORDS[code];
  if (key !== undefined) return t(key);
  return codeMessage(
    code,
    undefined,
    (error as { params?: Record<string, unknown> } | null)?.params,
  );
}

export function serverListError(error: unknown) {
  return dashboardReadError(error, t("servers.load_failed"));
}
