import { css, html, nothing, type TemplateResult } from "lit";
import "@waitron/ui-core/components/dashboard-status-dot";
import type { CertificateValidateView } from "./client.js";
import { calendarDay } from "./dates.js";
import { t, type AeatCertificateKey } from "./strings.js";

export interface CertificateAnswer {
  tone: "success" | "danger" | "warning";
  word: string;
  sentence?: string;
}

const WORDS = {
  success: "aeat_certificate.validate.valid",
  danger: "aeat_certificate.validate.not_valid",
  warning: "aeat_certificate.validate.not_checked",
} as const;

const ANSWERS: Record<
  Exclude<CertificateValidateView["reason"], "check_failed">,
  [CertificateAnswer["tone"], AeatCertificateKey?]
> = {
  valid: ["success"],
  expired: ["danger", "aeat_certificate.refused.expired"],
  not_yet_valid: ["danger", "aeat_certificate.refused.not_yet_valid"],
  other_taxpayer: ["danger", "aeat_certificate.validate.other_taxpayer"],
  not_accepted: ["danger", "aeat_certificate.refused.not_accepted"],
  aeat_refused: ["danger", "aeat_certificate.validate.cannot_submit"],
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
  return {
    tone,
    word: t(WORDS[tone]),
    sentence: sentence && t(sentence, date ? { date: calendarDay(date) } : {}),
  };
}

export const certificateAnswerStyles = css`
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

/** Keep it on the page with null before the answer: a live region added with its words already in
 * it may not be announced. */
export function certificateAnswerView(answer: CertificateAnswer | null): TemplateResult {
  return html`<div class="answer" role="status">
    ${
      answer
        ? html`<p class="word">
              <dashboard-status-dot tone=${answer.tone}></dashboard-status-dot>${answer.word}
            </p>
            ${answer.sentence ? html`<p>${answer.sentence}</p>` : nothing}`
        : nothing
    }
  </div>`;
}
