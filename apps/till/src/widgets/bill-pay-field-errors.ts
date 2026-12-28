import { EMPTY_REQUIRED } from "@waitron/ui";
import { compareDecimal, decimal } from "@waitron/shared";
import { t } from "../i18n/t.js";
import { typedAmount, type PayChoice } from "../state/bill-payment.js";
import type { Field, Method } from "./bill-pay-refusal-field.js";
import { amountError, AmountFeedback } from "./till-amount-entry.js";
import { PEOPLE } from "./split-equally-pay.js";

export class PayFeedback extends AmountFeedback {
  visible(errors: Map<Field, string>) {
    if (!this.attempted) errors.clear();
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
  if (form.way === "items" && form.picked === 0) errors.set("lines", EMPTY_REQUIRED);
  if (form.way === "contribution" && !positive(form.amount))
    errors.set("amount", amountError(form.amount));
  if (form.way === "share" && !PEOPLE.test(form.people.trim()))
    errors.set("people", form.people.trim() ? t("bill_pay.people_invalid") : EMPTY_REQUIRED);
  if (method === "cash") {
    if (!positive(form.tendered)) errors.set("tendered", amountError(form.tendered));
  } else if (form.cardTip.trim() !== "" && typedAmount(form.cardTip) === null) {
    errors.set("cardTip", t("bill_pay.tip_invalid"));
  }
  return errors;
}
