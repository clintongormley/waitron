import { numberFormat } from "@waitron/shared";
import { currentLocale } from "@waitron/dashboard-kit";
import { html, type TemplateResult } from "lit";
import type { FilingProgress } from "../filing-overview-types.js";
import type { EnvioState } from "../filing-states.js";
import { minute } from "./dates.js";
import { t } from "./strings.js";

const STATES: readonly Exclude<EnvioState, "detenido">[] = [
  "pendiente",
  "enviando",
  "aceptado",
  "aceptado_con_errores",
  "rechazado",
  "retenido",
];

export const count = (value: number): string => numberFormat(currentLocale(), {}).format(value);
const when = (iso: string | null): string => (iso === null ? t("fiscal_filing.none") : minute(iso));

export function recordState(
  submission: { estado: string } | null,
  practice = false,
): string | null {
  const state = STATES.find((known) => known === submission?.estado);
  if (practice && (state === "pendiente" || state === "enviando"))
    return t("fiscal_filing.practice_accepted");
  return state === undefined ? null : t(`fiscal_filing.record_state.${state}`);
}

export function filingProgress(progress: FilingProgress): TemplateResult {
  return html`<section aria-labelledby="fiscal-filing-progress" data-test="progress">
    <h2 id="fiscal-filing-progress">${t("fiscal_filing.progress")}</h2>
    <dl class="counts">
      ${STATES.map(
        (key) =>
          html`<div>
            <dt>${t(`fiscal_filing.state.${key}`)}</dt>
            <dd data-count=${key}>${count(progress.counts[key])}</dd>
          </div>`,
      )}
    </dl>
    <p data-test="oldest-waiting">
      <span class="muted">${t("fiscal_filing.oldest_waiting")}:</span>
      ${when(progress.oldestWaitingGeneratedAt)}
    </p>
    <p data-test="last-accepted">
      <span class="muted">${t("fiscal_filing.last_accepted")}:</span>
      ${when(progress.lastConfirmedAt)}
    </p>
  </section>`;
}
