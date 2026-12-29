import { html, type TemplateResult } from "lit";
import type { FilingCaseView } from "../filing-overview-types.js";
import { calendarDay } from "./dates.js";
import type { DescriptionCorrection } from "./fiscal-filing-client.js";
import { t } from "./strings.js";

/** The request that files a refused invoice again, unchanged. */
export function resendOf(found: FilingCaseView, actionKey: string): DescriptionCorrection {
  return {
    kind: "record-correction",
    registroId: found.registroId,
    actionKey,
    reason: `AEAT refused the record with code ${found.evidence.codigo}; Waitron sends it again unchanged.`,
    facts: { description: found.record.descripcionOperacion ?? "" },
  };
}

export function resendSection({ record }: FilingCaseView): TemplateResult {
  return html`<section class="put-right" aria-labelledby="fiscal-filing-put-right">
    <h3 id="fiscal-filing-put-right" data-test="put-right-heading">
      ${t("fiscal_filing.put_right.replace.heading")}
    </h3>
    <p data-test="resend">
      ${t("fiscal_filing.put_right.resend.confirm", {
        number: record.numSerieFactura,
        date: calendarDay(record.fechaExpedicionFactura),
      })}
    </p>
  </section>`;
}
