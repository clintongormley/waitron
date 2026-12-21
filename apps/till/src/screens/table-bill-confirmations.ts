import { html, nothing, type TemplateResult } from "lit";
import { fill, t } from "../i18n/t.js";
import { billLabel, billLabelInText } from "../state/bill-state.js";
import type { OriginalDiscounts } from "../api/floor-api.js";
import { percentText } from "../state/discount-check-words.js";
import { mergeInvoiceNames, type MergeInvoiceQuestion } from "../state/merge-invoice.js";
import type { OriginalDiscountsAsk } from "../state/original-discounts.js";
import { trackDialog } from "../widgets/track-dialog.js";

export function renderMergeInvoiceQuestion(
  ask:
    | { kind: "merge" | "move"; question: MergeInvoiceQuestion }
    | Pick<OriginalDiscountsAsk, "kind" | "verb" | "question">
    | null,
  answer: (keep: "into" | "from" | OriginalDiscounts | null) => Promise<void>,
  phone: boolean,
  uprightPhone: boolean,
): TemplateResult | typeof nothing {
  if (ask === null) return nothing;
  if (ask.kind === "original-discounts")
    return originalDiscountsQuestion(ask, answer, uprightPhone);
  const { question } = ask;
  const { intoName, fromName } = mergeInvoiceNames(question);
  const into = question.into === null ? "" : billLabel(question.into);
  const from = billLabel(question.from);
  const move = ask.kind === "move";
  const bills = {
    into,
    from,
    intoInText: billLabelInText(into),
    fromInText: billLabelInText(from),
    intoName: intoName ?? "",
    fromName,
  };
  const simplified = intoName === null;
  const cancel = html`<wt-button
    slot=${simplified ? "cancel" : nothing}
    variant="secondary"
    data-merge-cancel
    @click=${() => void answer(null)}
    >${t(move ? "table.move_invoice_cancel" : "table.merge_invoice_cancel")}</wt-button
  >`;
  const keep = (side: "into" | "from", text: string) =>
    html`<wt-button variant="primary" data-merge-keep=${side} @click=${() => void answer(side)}
      >${text}</wt-button
    >`;
  const text = move
    ? simplified
      ? question.into === null
        ? "table.move_invoice_new_text"
        : "table.move_invoice_text"
      : "table.move_invoice_both_text"
    : simplified
      ? "table.merge_invoice_text"
      : "table.merge_invoice_both_text";
  return html`<wt-dialog
    ${trackDialog()}
    data-merge-invoice
    .open=${true}
    .heading=${fill(
      t(simplified ? "table.merge_invoice_title" : "table.merge_invoice_both_title"),
      bills,
    )}
    @wt-close=${() => void answer(null)}
  >
    <p>${fill(t(text), simplified ? { ...bills, name: fromName } : bills)}</p>
    <wt-form-actions slot="footer" ?stacked=${simplified ? phone : uprightPhone}>
      ${cancel}
      ${
        simplified
          ? keep(
              "from",
              fill(t(move ? "table.move_invoice_action" : "table.merge_invoice_action"), {
                name: fromName,
              }),
            )
          : html`${keep("into", fill(t("table.merge_invoice_keep"), { name: bills.intoName }))}
            ${keep("from", fill(t("table.merge_invoice_keep"), { name: fromName }))}`
      }
    </wt-form-actions>
  </wt-dialog>`;
}

function originalDiscountsQuestion(
  { verb, question }: Pick<OriginalDiscountsAsk, "verb" | "question">,
  answer: (choice: OriginalDiscounts | null) => Promise<void>,
  uprightPhone: boolean,
): TemplateResult {
  const from = billLabel(question.from);
  const into = billLabel(question.into);
  const choice = (value: OriginalDiscounts, variant: "primary" | "secondary") =>
    html`<wt-button
      variant=${variant}
      data-original-discounts-answer=${value}
      @click=${() => void answer(value)}
      >${t(`table.original_discounts_${value}`)}</wt-button
    >`;
  return html`<wt-dialog
    ${trackDialog()}
    data-original-discounts
    .open=${true}
    .heading=${t("table.original_discounts_title")}
    @wt-close=${() => void answer(null)}
  >
    <p>
      ${fill(t("table.original_discounts_text"), {
        from,
        into,
        fromInText: billLabelInText(from),
        intoInText: billLabelInText(into),
        percent: percentText(question.percentBp),
      })}
    </p>
    <p>${t("table.original_discounts_question")}</p>
    <wt-form-actions slot="footer" ?stacked=${uprightPhone}>
      <wt-button variant="secondary" data-merge-cancel @click=${() => void answer(null)}
        >${t(verb === "move" ? "table.move_invoice_cancel" : "table.merge_invoice_cancel")}</wt-button
      >
      ${choice("keep", "secondary")} ${choice("discard", "primary")}
    </wt-form-actions>
  </wt-dialog>`;
}
