import type { LitElement } from "lit";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { currentLocale } from "../i18n/t.js";

export const readStyles = [firstReadNoticeStyles, emptyReadMessageStyles];

export function loadingRead(host: LitElement, pending: () => boolean) {
  return new FirstListRead(host, pending, { locale: currentLocale });
}

export function failedRead(message: string, retry: () => unknown) {
  return firstReadNotice({ failed: message }, readStateCopy(currentLocale()), retry, true);
}
