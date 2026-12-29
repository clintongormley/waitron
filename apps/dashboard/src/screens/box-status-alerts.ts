import { guideHref } from "../help-guide.js";
import { fill, t } from "../i18n/t.js";
import { TOLD_BY_STATUS, withoutStop } from "./backup-faults.js";
import { html, nothing, type TemplateResult } from "lit";
import { alertMessage } from "../i18n/alerts.js";
import {
  streamAlertSuggestsDiagnostics,
  filingCaseLink,
  type FilingCaseLink,
  openFilingCaseIds,
  renderAlertMessage,
  wholeTimes,
} from "../widgets/alert-format.js";
import { streamFailureAlert } from "./stream-status-guidance.js";
import type { BoxHealth } from "../api/servers-api.js";
import { cloudConnectionEnded, type PartRow } from "./box-status-rows.js";

export function renderBoxStatusAlertWords(row: PartRow, canOpen: (screen: string) => boolean) {
  const openIds = openFilingCaseIds(row.alerts);
  const bySentence = new Map<
    string,
    { alert: PartRow["alerts"][number]; caseLink: FilingCaseLink | undefined }
  >();
  for (const alert of row.alerts) {
    if (alert.code === "clock.sync_off" || alert.code === "fiscal.awaiting_certificate") continue;
    if (
      row.id === "bucket" &&
      row.backupRead &&
      TOLD_BY_STATUS.has(alert.code) &&
      !cloudConnectionEnded(alert)
    )
      continue;
    if (row.told?.includes(alert.code)) continue;
    const sentence = alertMessage(alert.code, alert.params);
    if (row.id === "bucket" && withoutStop(sentence) === row.line) continue;
    const caseLink = filingCaseLink(alert, openIds, canOpen);
    const group = bySentence.get(sentence);
    if (group === undefined) {
      bySentence.set(sentence, { alert, caseLink });
    } else if (group.caseLink?.href !== caseLink?.href) {
      group.caseLink = undefined;
    }
  }

  let headline: ReturnType<typeof renderAlertMessage> | undefined;
  const paragraphs: TemplateResult[] = [];
  for (const [sentence, { alert, caseLink }] of bySentence) {
    const words = renderAlertMessage(
      alert,
      caseLink,
      (href, label) => html`<a href=${href}>${label}</a>`,
    );
    if (sentence === row.line) {
      headline = words;
    } else {
      paragraphs.push(html`<p class="alert" data-test="row-alert">${words}</p>`);
    }
  }

  const obstacle = row.obstacle ? html`<p class="detail">${row.obstacle}</p>` : nothing;
  return html`<p class="line">${headline ?? wholeTimes(row.line)}</p>
    ${row.allowed ? nothing : obstacle}
    ${
      row.details.length === 0
        ? nothing
        : html`<p class="detail">${wholeTimes(row.details.join(" · "))}</p>`
    }
    ${paragraphs}
    ${
      row.allowed
        ? html`<p class="alert">${row.allowed}</p>
            ${obstacle}`
        : nothing
    }
    ${row.backupFacts ? html`<p class="detail">${wholeTimes(row.backupFacts)}</p>` : nothing}`;
}

export function screensOf(
  canOpen: (screen: string) => boolean,
  row: PartRow,
  health: BoxHealth,
  exhausted: boolean,
): string[] {
  if (row.state === "ok") return [];
  const ended = row.alerts.find(cloudConnectionEnded);
  if (health.stream.toCloud && ended?.screen) return canOpen(ended.screen) ? [ended.screen] : [];
  const screens = [row.screen, ...row.alerts.map((alert) => alert.screen ?? null)];
  if (exhausted && health.disk.backupsBytes) screens.push("backup");
  const failure =
    row.id === (health.stream.toSpare && health.spare ? "spare" : "bucket")
      ? streamFailureAlert(health.stream)
      : undefined;
  if (
    row.alerts.some(streamAlertSuggestsDiagnostics) ||
    (failure !== undefined && streamAlertSuggestsDiagnostics(failure))
  )
    screens.push("diagnostics");
  return [
    ...new Set(
      screens.filter(
        (screen): screen is string => screen !== null && screen !== "box-status" && canOpen(screen),
      ),
    ),
  ];
}

export function retriedWords(waiting: number): string {
  if (waiting === 0) return t("box_status.retried_none");
  if (waiting === 1) return t("box_status.retried_one");
  return fill("box_status.retried", { count: String(waiting) });
}

export function retryAction(can: boolean, retrying: boolean, retry: () => void) {
  return html`<span class="retry">
    <wt-button
      data-test="retry"
      variant=${can || retrying ? "primary" : "secondary"}
      ?disabled=${!can || retrying}
      ?loading=${retrying}
      @click=${retry}
      >${t("box_status.retry")}</wt-button
    ><wt-help-tooltip
      mode="help-mode"
      aria-label=${t("box_status.retry_help_label")}
      guide-href=${guideHref("box-status.retry-now")}
      guide-label=${t("box_status.retry_help_guide")}
      >${t("box_status.retry_help")}</wt-help-tooltip
    >
  </span>`;
}
