import type { ApiError, SetupApi } from "./api/client.js";
import type { StringKey } from "./i18n/strings.js";
import { currentLocale, t } from "./i18n/t.js";
import { initialOwnerWords } from "./i18n/initial-owner-strings.js";

export const FIRST_SETUP_ERROR_MESSAGES: Record<string, StringKey> = {
  "setup.owner_required": "shell.first_setup.owner_required",
  "setup.attempt_conflict": "shell.first_setup.attempt_conflict",
  "setup.attempt_uncertain": "shell.first_setup.attempt_uncertain",
  "setup.attempt_invalid": "shell.first_setup.attempt_invalid",
  "setup.start_again_incomplete": "shell.first_setup.start_again_incomplete",
  "setup.configuration_unreadable": "shell.first_setup.configuration_unreadable",
};

export function recoveryStatus(api: SetupApi) {
  return api.firstSetupStatus(undefined, AbortSignal.timeout(3000)).catch(() => undefined);
}

export function unreadableSetupReply(error: unknown): boolean {
  const reply = error as Partial<ApiError> | null | undefined;
  return (
    reply?.unreadableReply === true || error instanceof TypeError || error instanceof SyntaxError
  );
}

export type FirstSetupNoReply = "carryOnFailed" | "statusUnreadable" | "requestUnconfirmed";

export function firstSetupReplyWords(
  error: unknown,
  key: StringKey | undefined,
  noReply: FirstSetupNoReply,
): () => string {
  if (key !== undefined) return () => t(key);
  if (unreadableSetupReply(error)) return () => initialOwnerWords(currentLocale())[noReply];
  return () => t("shell.provision.failed");
}
