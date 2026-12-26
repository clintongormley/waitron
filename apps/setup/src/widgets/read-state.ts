import { css, type LitElement } from "lit";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { currentLocale } from "../i18n/t.js";

export const insideCardStyles = [
  FirstListRead.insideCardStyles,
  css`
    .first-content-read > .read-list-shapes {
      background: transparent;
    }
  `,
];
export const unreachableWords = () => readStateCopy(currentLocale()).unreachable;
export const readStyles = [
  firstReadNoticeStyles,
  emptyReadMessageStyles,
  css`
    .first-read-notice.inline[data-first-read-failed],
    .first-content-read {
      margin-block: var(--wt-space-3);
    }
  `,
];

export function loadingRead(host: LitElement, pending: () => boolean) {
  return new FirstListRead(host, pending, { locale: currentLocale });
}

export function waitingRead(read: FirstListRead, waiting?: string) {
  const copy = readStateCopy(currentLocale());
  return firstReadNotice(read.view, { ...copy, waiting: waiting ?? copy.waiting }, undefined, true);
}

export function failedRead(message: string, retry?: () => unknown, unreachable = false) {
  return firstReadNotice(
    unreachable ? "unreachable" : { failed: message },
    readStateCopy(currentLocale()),
    retry,
    true,
  );
}
