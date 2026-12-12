import { html, nothing } from "lit";
import type { AlertView } from "../api/servers-api.js";
import { alertMessage } from "../i18n/alerts.js";
import {
  filingCaseLink,
  openFilingCaseIds,
  renderAlertMessage,
  wholeTimes,
} from "../widgets/alert-format.js";
import type { PartRow } from "./box-status-rows.js";

function messageOf(alert: AlertView): string {
  return alertMessage(alert.code, alert.params);
}

export function renderBoxStatusAlertWords(row: PartRow, canOpen: (screen: string) => boolean) {
  const sentences = new Set(row.alerts.map(messageOf));
  sentences.delete(row.line);
  const summary = row.alerts.find((alert) => alert.code === "fiscal.filing_cases_open");
  const summarySentence = summary === undefined ? undefined : messageOf(summary);
  const words = (sentence: string) =>
    summary !== undefined && sentence === summarySentence
      ? renderAlertMessage(
          summary,
          filingCaseLink(summary, openFilingCaseIds(row.alerts), canOpen),
          (href, label) => html`<a href=${href}>${label}</a>`,
        )
      : wholeTimes(sentence);

  return html`<p class="line">${words(row.line)}</p>
    ${
      row.details.length === 0
        ? nothing
        : html`<p class="detail">${wholeTimes(row.details.join(" · "))}</p>`
    }
    ${[...sentences].map(
      (sentence) => html`<p class="alert" data-test="row-alert">${words(sentence)}</p>`,
    )}`;
}
