import { EMPTY_REQUIRED, type FormFeedback } from "@waitron/ui";
import { html, nothing } from "lit";
import { t } from "../i18n/t.js";

export function dishPickMessage(id: string, error?: string) {
  if (error === EMPTY_REQUIRED) return html`<span hidden id=${id}>${t("form.required")}</span>`;
  return error ? html`<p class="error" id=${id}>${error}</p>` : nothing;
}

export async function focusPaymentError(feedback: FormFeedback, root: ShadowRoot) {
  const field = await feedback.focus(root);
  if (field) {
    const rows = field.querySelectorAll("wt-dish-pick-row");
    Array.from(rows)
      .find((row) => !row.disabled && !row.displayOnly)
      ?.focus();
  }
}
