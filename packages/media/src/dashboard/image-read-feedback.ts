import { css, html, nothing } from "lit";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import {
  firstReadNotice,
  firstReadNoticeStyles,
  listReadShapes,
} from "@waitron/ui/src/first-read-notice.js";
import type { FirstReadView } from "@waitron/ui/src/first-read.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { currentLocale, readFailure } from "@waitron/dashboard-kit";
import "@waitron/ui/src/components/wt-card.js";
import { t } from "./strings.js";

export type ImageShow = "all" | "unused" | "low_resolution";

export const imageReadFeedbackStyles = css`
  ${firstReadNoticeStyles}
  ${emptyReadMessageStyles}
  .empty-results {
    text-align: center;
  }
  .empty-results wt-button {
    margin-block-end: var(--wt-space-4);
  }
`;

export function imageReadFeedback(
  stage: FirstReadView,
  confirmedEmpty: boolean,
  picker: boolean,
  search: string,
  show: ImageShow,
  clear: () => void,
) {
  if (stage !== "quiet")
    return html`<div class="first-content-read" aria-busy="true">
      ${listReadShapes()} ${firstReadNotice(stage, readStateCopy(currentLocale()))}
    </div>`;
  if (!confirmedEmpty) return nothing;
  if (picker) return html`<wt-card>${emptyReadMessage(t("image.empty"))}</wt-card>`;
  const searching = Boolean(search.trim());
  const filtered = show !== "all";
  if (!searching && !filtered) return nothing;
  const message = searching
    ? (`image.no_match_${show}` as const)
    : show === "unused"
      ? "image.no_unused"
      : "image.no_low_resolution";
  const label =
    searching && filtered
      ? "image.clear_search_filter"
      : searching
        ? "image.clear_search"
        : "image.clear_filter";
  return html`<wt-card class="empty-results">
    ${emptyReadMessage(t(message).replace("{search}", () => search))}
    <wt-button variant="secondary" data-test="clear-image-filters" @click=${clear}
      >${t(label)}</wt-button
    >
  </wt-card>`;
}

export function imageReadFailure(error: unknown, subject: string, retry: () => Promise<unknown>) {
  const failure = readFailure(error, subject);
  return firstReadNotice(
    failure.unreachable ? "unreachable" : { failed: failure.message },
    readStateCopy(currentLocale()),
    retry,
    true,
  );
}
