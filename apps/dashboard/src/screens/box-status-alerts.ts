import { html, nothing, type TemplateResult } from "lit";
import { alertMessage } from "../i18n/alerts.js";
import {
  filingCaseLink,
  openFilingCaseIds,
  renderAlertMessage,
  wholeTimes,
} from "../widgets/alert-format.js";
import type { PartRow } from "./box-status-rows.js";

export function renderBoxStatusAlertWords(row: PartRow, canOpen: (screen: string) => boolean) {
  const openIds = openFilingCaseIds(row.alerts);
  const seen = new Set<string>();
  let headline: ReturnType<typeof renderAlertMessage> | undefined;
  const paragraphs: TemplateResult[] = [];
  for (const alert of row.alerts) {
    const sentence = alertMessage(alert.code, alert.params);
    const caseLink = filingCaseLink(alert, openIds, canOpen);
    const key = JSON.stringify([sentence, caseLink?.href ?? null]);
    if (seen.has(key)) continue;
    seen.add(key);
    const words = renderAlertMessage(
      alert,
      caseLink,
      (href, label) => html`<a href=${href}>${label}</a>`,
    );
    if (headline === undefined && sentence === row.line) {
      headline = words;
    } else {
      paragraphs.push(html`<p class="alert" data-test="row-alert">${words}</p>`);
    }
  }

  return html`<p class="line">${headline ?? wholeTimes(row.line)}</p>
    ${
      row.details.length === 0
        ? nothing
        : html`<p class="detail">${wholeTimes(row.details.join(" · "))}</p>`
    }
    ${paragraphs}`;
}
