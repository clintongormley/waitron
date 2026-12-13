import { html, nothing, type TemplateResult } from "lit";
import { differentPeopleText, fill, t } from "../i18n/t.js";
import { billLabel, billLabelInText } from "../state/bill-state.js";
import { mergeInvoiceNames, type MergeInvoiceQuestion } from "../state/merge-invoice.js";
import { trackDialog } from "../widgets/track-dialog.js";

export function renderDifferentPeopleConfirmation(
  confirmation: { limit: string } | null,
  cancel: () => void,
  confirm: () => Promise<void>,
  phone: boolean,
): TemplateResult | typeof nothing {
  if (confirmation === null) return nothing;
  return html`<wt-dialog
    ${trackDialog()}
    data-confirm-different-people
    .open=${true}
    .heading=${t("table.confirm_different_people_title")}
    @wt-close=${() => cancel()}
  >
    <p>${differentPeopleText(confirmation.limit)}</p>
    <wt-form-actions slot="footer" ?stacked=${phone}>
      <wt-button slot="cancel" variant="secondary" data-cancel @click=${() => cancel()}
        >${t("action.cancel")}</wt-button
      >
      <wt-button variant="primary" data-confirm @click=${() => void confirm()}
        >${t("table.confirm_different_people_action")}</wt-button
      >
    </wt-form-actions>
  </wt-dialog>`;
}

export function renderMergeInvoiceQuestion(
  ask: { kind: "merge" | "move"; question: MergeInvoiceQuestion } | null,
  answer: (keep: "into" | "from" | null) => Promise<void>,
  phone: boolean,
): TemplateResult | typeof nothing {
  if (ask === null) return nothing;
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
  const cancel = html`<wt-button
    slot="cancel"
    variant="secondary"
    data-merge-cancel
    @click=${() => void answer(null)}
    >${t(move ? "table.move_invoice_cancel" : "table.merge_invoice_cancel")}</wt-button
  >`;
  const keep = (side: "into" | "from", text: string) =>
    html`<wt-button variant="primary" data-merge-keep=${side} @click=${() => void answer(side)}
      >${text}</wt-button
    >`;
  const simplified = intoName === null;
  // Three choices do not fit on one line even on a wide till.
  const stacked = phone || !simplified;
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
    <wt-form-actions slot="footer" ?stacked=${stacked}>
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
