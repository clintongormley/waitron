import { html, nothing, type TemplateResult } from "lit";
import { alertMessage } from "../i18n/alerts.js";
import {
  filingCaseLink,
  type FilingCaseLink,
  openFilingCaseIds,
  renderAlertMessage,
  wholeTimes,
} from "../widgets/alert-format.js";
import type { PartRow } from "./box-status-rows.js";

export function renderBoxStatusAlertWords(row: PartRow, canOpen: (screen: string) => boolean) {
  const openIds = openFilingCaseIds(row.alerts);
  const bySentence = new Map<
    string,
    { alert: PartRow["alerts"][number]; caseLink: FilingCaseLink | undefined }
  >();
  for (const alert of row.alerts) {
    if (alert.code === "clock.sync_off") continue;
    const sentence = alertMessage(alert.code, alert.params);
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
