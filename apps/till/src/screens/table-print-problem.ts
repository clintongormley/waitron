import { html, nothing, type TemplateResult } from "lit";
import type { PrintProblem } from "../api/kitchen-api.js";
import { clockTime, fill, t } from "../i18n/t.js";

export function printProblem(
  host: HTMLElement & { readonly printProblems: readonly PrintProblem[] },
): TemplateResult | typeof nothing {
  const { printProblems } = host;
  if (printProblems.length === 0) return nothing;
  const waiting = printProblems.filter((problem) => !problem.reprinting);
  const oldest = waiting.reduce<string | undefined>(
    (since, problem) => (since === undefined || problem.since < since ? problem.since : since),
    undefined,
  );
  return html`<div
    class="print-problem"
    data-print-problem
    ?data-print-problem-sent=${oldest === undefined}
  >
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path
        d="M6 9V3h12v6M6 18H4.5A1.5 1.5 0 0 1 3 16.5v-6A1.5 1.5 0 0 1 4.5 9h15a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H18M6 14h12v7H6z"
      />
    </svg>
    <p class="print-problem-text" role="status">
      <span class="print-problem-title"
        >${t(oldest === undefined ? "table.print_problem_sent" : "table.print_problem")}</span
      >
      <span class="print-problem-line"
        >${
          oldest === undefined
            ? t("table.print_problem_sent_hint")
            : fill(t("table.print_problem_since"), { time: clockTime(Date.parse(oldest)) })
        }</span
      >
    </p>
    ${
      oldest === undefined
        ? nothing
        : html`<wt-button
            variant="secondary"
            data-print-problem-reprint
            @click=${() =>
              host.dispatchEvent(
                new CustomEvent("reprint-kitchen-tickets", {
                  detail: {
                    workingOrderIds: [...new Set(waiting.map((problem) => problem.workingOrderId))],
                  },
                  bubbles: true,
                  composed: true,
                }),
              )}
            >${t("table.print_problem_reprint")}</wt-button
          >`
    }
  </div>`;
}
