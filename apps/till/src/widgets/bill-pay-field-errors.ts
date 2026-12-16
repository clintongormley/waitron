import { compareDecimal, decimal } from "@waitron/shared";
import { t } from "../i18n/t.js";
import { typedAmount, type PayChoice } from "../state/bill-payment.js";
import type { Field, Method } from "./bill-pay-refusal-field.js";
import { AmountFeedback } from "./till-amount-entry.js";
import { PEOPLE } from "./split-equally-pay.js";

export class PayFeedback extends AmountFeedback {
  editedTendered = false;

  visible(errors: Map<Field, string>) {
    if (!this.attempted)
      for (const field of errors.keys())
        if (field !== "tendered" || !this.editedTendered) errors.delete(field);
    return errors;
  }
}

/** What Pay's form holds, each amount as typed; `cardTip` is empty where no tip is taken. */
export interface PayFieldValues {
  way: PayChoice["kind"];
  picked: number;
  amount: string;
  people: string;
  tendered: string;
  cardTip: string;
}

/** The errors the form finds by itself, before the box is asked. */
export function payFieldErrors(method: Method, form: PayFieldValues): Map<Field, string> {
  const errors = new Map<Field, string>();
  const positive = (typed: string) => {
    const amount = typedAmount(typed);
    return amount !== null && compareDecimal(decimal(amount), decimal("0")) > 0;
  };
  if (form.way === "items" && form.picked === 0) errors.set("lines", t("bill_pay.items_required"));
  if (form.way === "contribution" && !positive(form.amount))
    errors.set("amount", t(form.amount.trim() ? "bill_pay.amount_invalid" : "amount.required"));
  if (form.way === "share" && !PEOPLE.test(form.people.trim()))
    errors.set("people", t("bill_pay.people_invalid"));
  if (method === "cash") {
    if (!positive(form.tendered)) errors.set("tendered", t("bill_pay.tendered_invalid"));
  } else if (form.cardTip.trim() !== "" && typedAmount(form.cardTip) === null) {
    errors.set("cardTip", t("bill_pay.tip_invalid"));
  }
  return errors;
}
