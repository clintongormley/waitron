import { bottomMessage } from "@waitron/ui";
import { invalidFieldsMessage, t } from "../i18n/t.js";
import type { PayWay } from "./bill-pay-dialog.js";
import { refusalField, type Field, type Method } from "./bill-pay-refusal-field.js";
import { refusalText, type PayRefusal } from "./pay-refusal.js";
import { orManagerFinalises } from "./recovery-refusal.js";

export interface PayMessageFacts {
  /** The refusal the window shows, null when none is shown. */
  refusal: PayRefusal | null;
  method: Method;
  /** The payment on the confirmation is a card. */
  cardSent: boolean;
  way: PayWay;
  amountStep: boolean;
  splitsOnScreen: boolean;
  checkTime: boolean;
}

const wayFields: Partial<Record<PayWay, Field>> = {
  contribution: "amount",
  items: "lines",
  share: "people",
};

/** Where the Pay window puts a refusal: beside the field it names, or at the foot. */
export class PayMessages {
  readonly #facts: () => PayMessageFacts;

  constructor(facts: () => PayMessageFacts) {
    this.#facts = facts;
  }

  field(): Field | null {
    const { refusal, method, way, amountStep, splitsOnScreen } = this.#facts();
    const field = refusal === null ? null : refusalField(refusal, method, way);
    if (field === "amount" && amountStep) return null;
    return field === "people" && splitsOnScreen ? null : field;
  }

  fieldErrors(own: ReadonlyMap<Field, string>): Map<Field, string> {
    const errors = new Map(own);
    const field = this.field();
    if (field !== null) errors.set(field, this.#message(field));
    return errors;
  }

  bottom(refusalHasVisibleField = this.field() !== null): string {
    const { refusal } = this.#facts();
    if (refusal === null || refusalHasVisibleField) return "";
    const field = this.field();
    return field === null ? this.#text(refusal) : this.#message(field);
  }

  entryFeedback(entryFields: boolean, tipsEnabled: boolean): string {
    const field = this.field();
    if (field === "tendered") return this.bottom(entryFields);
    if (field === "cardTip") return this.bottom(entryFields && tipsEnabled);
    return this.bottom();
  }

  fullScreenFeedback(
    errors: ReadonlyMap<Field, string>,
    lateRefusal: string,
    shown: { way: boolean; tip: boolean },
  ) {
    const { way, splitsOnScreen } = this.#facts();
    const wayField = wayFields[way];
    const fields: Field[] = [];
    if (shown.way && wayField !== undefined && (wayField !== "people" || !splitsOnScreen))
      fields.push(wayField);
    if (shown.tip) fields.push("cardTip");

    const summary = invalidFieldsMessage(fields.filter((field) => errors.has(field)).length);
    const refused = this.field();
    const message = this.bottom(refused !== null && fields.includes(refused)) || lateRefusal;
    return { error: bottomMessage(summary, message), line: summary !== "" };
  }

  /** The confirmation's foot line, with the owner's words for a manager once Check again has left
   * the card payment unsettled. */
  confirmation(): string {
    const pressed = this.#facts().refusal?.checkedAgain === true;
    return orManagerFinalises(this.bottom(false), pressed ? "pressed" : null);
  }

  /** Cash shows only its own field, so any other refusal stays above the foot, in Cash's words for
   * a changed bill. */
  cash(): string {
    const { refusal } = this.#facts();
    if (refusal === null || this.field() === "tendered") return "";
    return refusal.code === "bill.allocation_changed"
      ? t("bill_pay.cash_bill_changed")
      : this.#text(refusal);
  }

  #message(field: Field): string {
    return field === "tendered" ? t("bill_pay.tendered_short") : this.#text(this.#facts().refusal!);
  }

  #text(refusal: PayRefusal): string {
    if (refusal.code === "network" && refusal.checkedAgain && this.#facts().cardSent)
      return t("card.payment_unconfirmed");
    return refusalText(refusal, { checkTime: this.#facts().checkTime, billPayment: true });
  }
}
