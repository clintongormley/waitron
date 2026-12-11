import { html, nothing, type TemplateResult } from "lit";
import type { ActiveConflictView } from "../filing-overview-types.js";
import { minute } from "./dates.js";
import { t } from "./strings.js";

export function field(label: string, value: string | TemplateResult | null, test?: string) {
  return value === null || value === ""
    ? nothing
    : html`<div data-test=${test ?? nothing}>
        <dt>${label}</dt>
        <dd>${value}</dd>
      </div>`;
}

/** AEAT's own words, quoted and left in Spanish whatever the page's language. */
export function aeatWords(words: string | null): TemplateResult | null {
  return words === null || words === "" ? null : html`<q lang="es">${words}</q>`;
}

const LOOKUP_STATES = ["Correcto", "AceptadoConErrores", "Anulado"] as const;

export function conflictLine(
  conflict: ActiveConflictView,
  number: string | TemplateResult,
): TemplateResult {
  const evidence = conflict.evidence;
  let said: string;
  let theirs: string | null = null;
  let status: string | null = null;
  let reply: string | null = null;
  if (conflict.source === "series") {
    said = t("fiscal_filing.conflict.series");
    theirs = evidence !== null && "fingerprint" in evidence ? evidence.fingerprint : null;
  } else if (evidence === null) {
    said =
      conflict.cause === "fiscal.duplicado_anulado"
        ? t("fiscal_filing.conflict.cancelled")
        : t("fiscal_filing.conflict.no_evidence");
  } else if ("line" in evidence) {
    const line = evidence.line;
    said = t(`fiscal_filing.conflict.reply.${conflict.cause}`);
    reply = [line.EstadoRegistro, line.CodigoErrorRegistro, line.DescripcionErrorRegistro]
      .filter((part) => part !== null && part !== "")
      .join(" ");
    theirs = evidence.comparison.storedFingerprint;
  } else {
    const known = LOOKUP_STATES.find((state) => state === evidence.state);
    said =
      known === undefined
        ? t("fiscal_filing.conflict.lookup_unknown")
        : t("fiscal_filing.conflict.lookup", {
            state: t(`fiscal_filing.conflict.state.${known}`),
          });
    status = evidence.state;
    theirs = evidence.fingerprint;
  }
  return html`<li>
    <span data-test="said"
      >${said.split(/(\{number\})/).map((part) => (part === "{number}" ? number : part))}</span
    >
    <span class="muted" data-test="seen"
      >${t("fiscal_filing.conflict.seen", { time: minute(conflict.observedAt) })}</span
    >
    <wt-disclosure data-test="technical" heading=${t("fiscal_filing.technical")}>
      <dl>
        ${field(t("fiscal_filing.conflict.status"), aeatWords(status))}
        ${field(t("fiscal_filing.conflict.reply_words"), aeatWords(reply))}
        ${field(
          t("fiscal_filing.conflict.fingerprint"),
          theirs === null ? null : html`<span class="fingerprint">${theirs}</span>`,
        )}
        ${field(t("fiscal_filing.detail.installation"), conflict.installationName)}
      </dl>
    </wt-disclosure>
  </li>`;
}
