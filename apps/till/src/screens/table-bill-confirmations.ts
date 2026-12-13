import { html, nothing, type ReactiveControllerHost, type TemplateResult } from "lit";
import { compareDecimal, decimal } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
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

export interface DifferentPeopleHostReads {
  /** The simplified invoice limit; null when the venue sets none. */
  limit: () => string | null;
  shownBill: () => string | undefined;
  partyBills: () => readonly PartyBill[];
  billTotal: (billId: string) => Promise<string>;
  /** Called when a bill's total could not be read. */
  rereadFailed: () => void;
  partyId: () => string | undefined;
  visit: () => number;
}

/**
 * Asks staff to confirm that the bills a split or payment leaves over the simplified invoice limit
 * go to different people, and runs the step only on Confirm.
 */
export class DifferentPeopleAsk {
  confirmation: { limit: string; proceed: () => Promise<void>; cancel: () => void } | null = null;

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly reads: DifferentPeopleHostReads,
  ) {}

  #set(confirmation: DifferentPeopleAsk["confirmation"]): void {
    this.confirmation = confirmation;
    this.host.requestUpdate();
  }

  forget(): void {
    this.#set(null);
  }

  async ask(
    proceed: () => Promise<void>,
    billIds: readonly (string | undefined)[] = [this.reads.shownBill()],
    cancelled?: () => void,
  ): Promise<boolean> {
    if (this.confirmation !== null) return true;
    const limit = this.reads.limit();
    if (limit === null) return false;
    const shown = this.reads.shownBill();
    let over = false;
    for (const billId of billIds) {
      if (billId === undefined) return true;
      const bill = this.reads.partyBills().find((row) => row.workingOrderId === billId);
      let total = bill?.total;
      if (total === undefined) {
        try {
          const read = await this.reads.billTotal(billId);
          if (this.reads.shownBill() !== shown) return true;
          total = read;
        } catch {
          this.reads.rereadFailed();
          return true;
        }
      }
      if (compareDecimal(decimal(total), decimal(limit)) > 0) {
        over = true;
        break;
      }
    }
    if (!over) return false;
    const partyId = this.reads.partyId();
    const visit = this.reads.visit();
    // A split asked with no bill on screen still stands once the party's first bill arrives.
    const still = () =>
      (shown === undefined || this.reads.shownBill() === shown) &&
      this.reads.partyId() === partyId &&
      this.reads.visit() === visit;
    this.#set({
      limit,
      proceed: async () => {
        if (still()) await proceed();
      },
      cancel: () => {
        if (still()) cancelled?.();
      },
    });
    return true;
  }

  #cancel(): void {
    const pending = this.confirmation;
    this.#set(null);
    pending?.cancel();
  }

  async #confirm(): Promise<void> {
    const pending = this.confirmation;
    if (pending === null) return;
    this.#set(null);
    await pending.proceed();
  }

  render(phone: boolean): TemplateResult | typeof nothing {
    return renderDifferentPeopleConfirmation(
      this.confirmation,
      () => this.#cancel(),
      () => this.#confirm(),
      phone,
    );
  }
}

export function renderMergeInvoiceQuestion(
  ask: { kind: "merge" | "move"; question: MergeInvoiceQuestion } | null,
  answer: (keep: "into" | "from" | null) => Promise<void>,
  phone: boolean,
  uprightPhone: boolean,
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
