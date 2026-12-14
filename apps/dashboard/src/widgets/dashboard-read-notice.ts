import { isUnreachableReadError, readFailureText } from "@waitron/dashboard-kit";
import { css } from "lit";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";

export const dashboardReadNoticeStyles = css`
  ${firstReadNoticeStyles}

  [slot="toolbar-bottom"] > .first-read-notice.inline[data-first-read-failed] {
    margin-block-end: var(--wt-space-3);
  }
`;

export function dashboardReadError(error: unknown, subject?: string) {
  const code = codeOf(error);
  const reason = codeMessage(code, currentLocale(), paramsOf(error));
  return {
    message: readFailureText(code, subject, reason),
    unreachable: isUnreachableReadError(error),
  };
}

export function deletePreviewReadError(error: unknown) {
  const { message, unreachable } = dashboardReadError(error, t("action.delete_preview_error"));
  return {
    readError: unreachable ? readStateCopy(currentLocale()).unreachable : message,
    readUnreachable: unreachable,
  };
}

export function dashboardReadNotice(
  error: unknown,
  retry?: (event: Event) => unknown,
  subject?: string,
  retrying = false,
  inline = true,
) {
  const { message, unreachable } = dashboardReadError(error, subject);
  return firstReadNotice(
    unreachable ? "unreachable" : { failed: message },
    readStateCopy(currentLocale()),
    retry,
    inline,
    retrying,
  );
}
