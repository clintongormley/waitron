import type { ApiError } from "./api/client.js";
import type { StringKey } from "./i18n/strings.js";
import { currentLocale, t } from "./i18n/t.js";
import { initialOwnerWords } from "./screens/initial-owner-strings.js";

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
