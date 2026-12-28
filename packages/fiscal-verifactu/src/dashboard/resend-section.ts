import { html, nothing, type TemplateResult } from "lit";
import type { FilingCaseView } from "../filing-overview-types.js";
import { calendarDay } from "./dates.js";
import { aeatWords } from "./filing-evidence-view.js";
import { t } from "./strings.js";

/** AEAT's message for a refused record, or nothing when it gave none. */
export function aeatMessage(found: FilingCaseView): TemplateResult | typeof nothing {
  const said = aeatWords(found.submission?.mensajeError ?? found.evidence.mensaje);
  return said === null
    ? nothing
    : html`<p data-test="aeat-message">
        <span class="muted">${t("fiscal_filing.put_right.aeat")}:</span> ${said}
      </p>`;
}

export function resendSection(found: FilingCaseView): TemplateResult {
  return html`<section class="put-right" aria-labelledby="fiscal-filing-put-right">
    <h3 id="fiscal-filing-put-right" data-test="put-right-heading">
      ${t("fiscal_filing.put_right.replace.heading")}
    </h3>
    ${aeatMessage(found)}
    <p data-test="resend">
      ${t("fiscal_filing.put_right.resend.confirm", {
        number: found.record.numSerieFactura,
        date: calendarDay(found.record.fechaExpedicionFactura),
      })}
    </p>
  </section>`;
}
