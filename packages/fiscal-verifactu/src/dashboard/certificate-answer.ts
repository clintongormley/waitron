import { css, html, nothing, type TemplateResult } from "lit";
import "@waitron/ui-core/components/dashboard-status-dot";
import type { CertificateValidation } from "../certificate-validate-types.js";
import { calendarDay } from "./dates.js";
import { t, type AeatCertificateKey } from "./strings.js";

const WORDS = {
  success: "aeat_certificate.validate.valid",
  danger: "aeat_certificate.validate.not_valid",
  warning: "aeat_certificate.validate.not_checked",
} as const;
type Tone = keyof typeof WORDS;
export type CertificateAnswer = { tone: Tone; word: string; sentence?: string };

const ANSWERS: Record<
  Exclude<CertificateValidation["reason"], "check_failed">,
  [Tone, AeatCertificateKey?]
> = {
  valid: ["success"],
  expired: ["danger", "aeat_certificate.refused.expired"],
  not_yet_valid: ["danger", "aeat_certificate.refused.not_yet_valid"],
  other_taxpayer: ["danger", "aeat_certificate.validate.other_taxpayer"],
  not_accepted: ["danger", "aeat_certificate.refused.not_accepted"],
  aeat_refused: ["danger", "aeat_certificate.refused.aeat_refused"],
  unreadable: ["warning", "aeat_certificate.refused.unreadable"],
  unreachable: ["warning", "aeat_certificate.refused.unreachable"],
  closed: ["warning", "aeat_certificate.refused.closed"],
  aeat_fault: ["warning", "aeat_certificate.refused.aeat_fault"],
  aeat_http: ["warning", "aeat_certificate.refused.aeat_fault"],
};

/** Null when there is no answer to draw: the caller shows its own request failure. */
export function certificateAnswer(
  { reason, date }: { reason: string; date?: string },
  practice: boolean,
): CertificateAnswer | null {
  if (!Object.hasOwn(ANSWERS, reason)) return null;
  if ((reason === "expired" || reason === "not_yet_valid") && !date) return null;
  const [tone, key] = ANSWERS[reason as keyof typeof ANSWERS];
  const sentence =
    practice && reason === "unreachable" ? "aeat_certificate.validate.test_unreachable" : key;
  const at = { date: date ? calendarDay(date) : "" };
  return { tone, word: t(WORDS[tone]), sentence: sentence && t(sentence, at) };
}

export const answerStyles = css`
  .answer {
    display: grid;
    gap: var(--wt-space-1);
  }
  .answer p {
    margin: 0;
    color: var(--wt-color-text);
  }
  .answer .word {
    font-weight: var(--wt-font-weight-bold);
  }
`;

/** Draw it with null before the answer: a live region added with its words may not be announced. */
export function answerView(answer: CertificateAnswer | null, checking = false): TemplateResult {
  return html`<div class="answer" role="status">
    ${
      checking
        ? html`<p class="word">
            <dashboard-status-dot tone="busy"></dashboard-status-dot
            >${t("aeat_certificate.dialog.busy")}
          </p>`
        : answer
          ? html`<p class="word">
                <dashboard-status-dot tone=${answer.tone}></dashboard-status-dot>${answer.word}
              </p>
              ${answer.sentence ? html`<p>${answer.sentence}</p>` : nothing}`
          : nothing
    }
  </div>`;
}
