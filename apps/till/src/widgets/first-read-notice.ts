import { css, html, nothing, type TemplateResult } from "lit";
import {
  firstReadNotice as renderFirstReadNotice,
  firstReadNoticeStyles as noticeStyles,
} from "@waitron/ui/src/first-read-notice.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { clockTime, currentLocale, fill, t } from "../i18n/t.js";
import type { FirstReadStage, FirstReadView } from "../state/first-read.js";
import { serverConnectionNotice } from "./server-connection-notice.js";

const tillReadStyles = css`
  .field-loading.first-content-read {
    min-block-size: var(--wt-field-height);
  }

  .field-loading wt-placeholder {
    block-size: var(--wt-field-height);
  }

  .first-floor-read {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-block-size: calc(var(--wt-tap-min) * 4);
    margin-inline: var(--wt-space-3);
  }

  .screen[data-floor-footer] .first-floor-read {
    margin-inline: 0;
  }

  .first-floor-read[data-starting] {
    box-sizing: border-box;
    min-block-size: 100%;
  }

  .first-floor-read.map {
    flex: none;
    min-block-size: 0;
    margin-inline: 0;
  }

  .first-floor-read:has(> .first-floor-read-tables),
  [data-floor-no-tables] {
    background: var(--wt-color-surface);
    border: 1px solid var(--wt-color-border);
    border-radius: calc((var(--wt-radius-md) + var(--wt-radius-lg)) / 2);
  }

  .first-floor-read-tables {
    box-sizing: border-box;
    display: grid;
    flex: 1;
    grid-template-columns: repeat(2, minmax(0, calc(var(--wt-tap-min) * 2.5)));
    grid-template-rows: repeat(4, minmax(0, 1fr));
    justify-content: space-between;
    gap: var(--wt-space-3);
    inline-size: min(100%, calc(var(--wt-tap-min) * 12));
    margin-inline: auto;
    padding: var(--wt-space-4);
  }

  .first-floor-read-tables > wt-placeholder {
    --wt-color-border: var(--wt-color-surface-sunken);
    max-block-size: calc(var(--wt-tap-min) * 2.5);
  }

  .screen[data-floor-footer] .first-floor-read:has(> .first-floor-read-tables) {
    flex: 0 1 auto;
    block-size: calc(var(--wt-tap-min) * 12 + var(--wt-space-6) * 2 + var(--wt-space-2));
    min-block-size: 0;
  }

  .screen[data-floor-footer] .first-floor-read-tables {
    flex: 0 1 auto;
    min-block-size: 0;
    grid-template-columns: repeat(2, calc(var(--wt-tap-min) * 2 + var(--wt-space-5)));
    grid-template-rows:
      minmax(0, calc(var(--wt-tap-min) * 2 + var(--wt-space-4)))
      repeat(2, minmax(0, calc(var(--wt-tap-min) * 2 + var(--wt-space-1))))
      minmax(0, calc(var(--wt-tap-min) * 2.5));
    row-gap: var(--wt-space-5);
    inline-size: 100%;
    padding: var(--wt-space-5) calc(var(--wt-space-4) + var(--wt-space-1));
  }

  .screen[data-floor-footer] .first-floor-read-tables > wt-placeholder {
    max-block-size: none;
  }

  .first-floor-read .first-read-notice {
    inset-inline: var(--wt-space-2);
  }

  /* Over the white card's top edge, edge to edge, its 1px border included. */
  .first-read-banner {
    position: absolute;
    inset-block-start: -1px;
    inset-inline: -1px;
    z-index: 1;
  }

  .first-floor-read.map .first-read-banner {
    inset-block-start: 0;
    inset-inline: 0;
  }

  .first-menu-read {
    box-sizing: border-box;
    max-block-size: calc(100dvh - var(--wt-tap-min) * 3);
    overflow: clip;
    grid-template-columns: repeat(
      auto-fill,
      minmax(max(calc(var(--wt-tap-min) * 2), calc((100% - var(--wt-space-2) * 5) / 6)), 1fr)
    );
    padding: var(--wt-space-3);
  }

  .first-menu-read:has(wt-placeholder) {
    background: var(--wt-color-surface);
  }

  .first-menu-read wt-placeholder {
    min-block-size: calc(var(--wt-tap-min) * 2);
  }

  .first-menu-read .first-read-notice {
    inset-inline: var(--wt-space-3);
  }

  .first-order-read {
    gap: 0;
  }

  .loading-order-heading,
  .loading-order-row {
    background: var(--wt-color-surface);
    padding-inline: var(--wt-space-4);
  }

  .loading-order-heading {
    padding-block: calc(var(--wt-space-3) + var(--wt-space-1) / 2)
      calc(var(--wt-space-2) - var(--wt-space-1) / 2);
  }

  .loading-order-heading wt-placeholder {
    inline-size: calc(var(--wt-tap-min) * 2 + var(--wt-space-1) / 2);
    min-block-size: var(--wt-space-3);
  }

  .loading-order-row {
    display: grid;
    grid-template-columns:
      calc(var(--wt-space-6) - var(--wt-space-1)) minmax(0, 1fr)
      calc(var(--wt-space-6) + var(--wt-space-5) - var(--wt-space-1));
    align-items: center;
    gap: var(--wt-space-3);
    padding-block: calc(var(--wt-space-3) + var(--wt-space-1) / 2);
    border-block-start: 1px solid var(--wt-color-border);
  }

  .loading-order-row:nth-of-type(2) {
    --name-bar-width: calc(var(--wt-space-5) * 7 + var(--wt-space-1) / 2);
  }

  .loading-order-row:nth-of-type(3) {
    --name-bar-width: calc(var(--wt-space-5) * 5);
  }

  .loading-order-row:nth-of-type(4) {
    --name-bar-width: calc(var(--wt-space-5) * 8 + var(--wt-space-2));
  }

  .loading-order-row:nth-of-type(5) {
    --name-bar-width: calc(var(--wt-space-5) * 6 - var(--wt-space-1));
  }

  .loading-order-row wt-placeholder:nth-child(2) {
    max-inline-size: var(--name-bar-width);
  }

  .loading-order-row wt-placeholder {
    min-block-size: var(--wt-space-4);
  }

  .loading-order-row wt-placeholder:first-child {
    min-block-size: calc(var(--wt-space-4) + var(--wt-space-1) / 2);
  }
`;

export const firstReadNoticeStyles = [noticeStyles, tillReadStyles, emptyReadMessageStyles];

export const fieldLoading = (view: FirstReadStage | "quiet") =>
  html`<div class="first-content-read field-loading" role="status" aria-label=${t("login.loading")}>
    ${view === "quiet" ? nothing : html`<wt-placeholder></wt-placeholder>`}
    ${renderFirstReadNotice(view, readStateCopy(currentLocale()))}
  </div>`;

export function firstReadNotice(
  view: FirstReadView,
  retry?: () => unknown,
  inline = false,
  retrying = false,
) {
  const stage =
    view === "box-unreachable" ? "unreachable" : view === "unreachable" ? "waiting" : view;
  const action = view === "unreachable" && retry ? { whileWaiting: retry } : retry;
  return renderFirstReadNotice(
    typeof stage === "object" ? { failed: t(stage.failed) } : stage,
    readStateCopy(currentLocale()),
    action,
    inline,
    retrying,
  );
}

export function failedReadPanel(message: string, retry: () => unknown, language = currentLocale()) {
  return renderFirstReadNotice({ failed: message }, readStateCopy(language), retry, true);
}

export function offlineFloorNotice(
  at: number | undefined,
  retry: () => void,
  retrying: boolean,
  overList = false,
) {
  if (at === undefined) return nothing;
  const notice = renderFirstReadNotice(
    "unreachable",
    {
      ...readStateCopy(currentLocale()),
      unreachable: t("server.none_answering"),
      connectionDetail: fill(t("floor.last_read"), { time: clockTime(at) }),
    },
    retry,
    false,
    retrying,
  );
  return overList ? html`<div class="offline-notice-anchor">${notice}</div>` : notice;
}

export function firstMenuRead(stage: FirstReadView, retry?: () => void) {
  return html`<div class="first-content-read first-menu-read">
    ${stage === "quiet" ? nothing : Array.from({ length: 72 }, () => html`<wt-placeholder></wt-placeholder>`)}
    ${firstReadNotice(stage, retry)}
  </div>`;
}

export function firstOrderRead(stage: FirstReadView) {
  return html`<div class="first-content-read first-order-read" data-loading>
    ${
      stage === "quiet"
        ? nothing
        : html`
            <div class="loading-order-heading" aria-hidden="true">
              <wt-placeholder></wt-placeholder>
            </div>
            ${Array.from(
              { length: 4 },
              () =>
                html`<div class="loading-order-row" aria-hidden="true">
                  <wt-placeholder></wt-placeholder>
                  <wt-placeholder></wt-placeholder>
                  <wt-placeholder></wt-placeholder>
                </div>`,
            )}
          `
    }
    ${firstReadNotice(stage)}
  </div>`;
}

export function firstFloorRead(
  stage: FirstReadView,
  retry: () => void,
  map?: TemplateResult,
  starting = false,
) {
  return html`<div
    class=${map === undefined ? "first-floor-read" : "first-floor-read map"}
    ?data-starting=${starting}
  >
    ${
      stage === "quiet"
        ? nothing
        : (map ??
          html`<div class="first-floor-read-tables" inert aria-hidden="true">
            ${Array.from({ length: 8 }, () => html`<wt-placeholder></wt-placeholder>`)}
          </div>`)
    }
    ${
      stage === "box-unreachable"
        ? html`<div class="first-read-banner">
            ${serverConnectionNotice(true, undefined, { label: "server.try_again", run: retry })}
          </div>`
        : firstReadNotice(stage, retry)
    }
  </div>`;
}

export function floorEmptyState(
  answered: boolean,
  hasTables: boolean,
  failed: boolean,
  retry: () => void,
) {
  if (answered)
    return html`<div data-floor-no-tables>
      ${emptyReadMessage(t(hasTables ? "floor.no_tables_today" : "floor.no_tables"))}
    </div>`;
  if (!failed) return nothing;
  return failedReadPanel(t("floor.read_failed"), retry);
}
