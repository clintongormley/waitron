import { hasCodeMessage, isUnreachableReadError } from "@waitron/dashboard-kit";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { currentLocale } from "../i18n/t.js";

export { firstReadNoticeStyles as dashboardReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";

export function dashboardReadError(error: unknown, subject?: string) {
  const code = codeOf(error);
  const reason = codeMessage(code, currentLocale(), paramsOf(error));
  const known = code !== "server.internal" && hasCodeMessage(code);
  return {
    message: subject === undefined ? reason : known ? `${subject} ${reason}` : subject,
    unreachable: isUnreachableReadError(error),
  };
}

export function dashboardReadNotice(error: unknown, retry: () => void, subject?: string) {
  const { message, unreachable } = dashboardReadError(error, subject);
  return firstReadNotice(
    unreachable ? "unreachable" : { failed: message },
    readStateCopy(currentLocale()),
    retry,
    true,
  );
}
