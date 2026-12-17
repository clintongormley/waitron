import { t } from "../i18n/t.js";
import type { PayRefusal } from "./pay-refusal.js";

/** Why Cash and Other card machine are greyed out while a reader card on the bill has no answer. */
export const UNCONFIRMED = "deferred_close.payment_unconfirmed";
const UNANSWERED_REFUSALS = new Set(["card_timeout", "sale.unconfirmed"]);

export const unavailableWhile = (barred: boolean): { unavailable?: string } =>
  barred ? { unavailable: t(UNCONFIRMED) } : {};

/** A refusal saying only that a card had no answer: a tap on greyed-out Cash or Other card machine
 * says {@link UNCONFIRMED} in its place. */
const unansweredRefusal = (refusal: PayRefusal | null): boolean =>
  UNANSWERED_REFUSALS.has(refusal?.code ?? "");

/** The foot says that the payment could not be confirmed: no refusal shows, or one was tapped over. */
export const saysUnconfirmed = (shown: PayRefusal | null, tappedOver: PayRefusal | null): boolean =>
  shown === null || shown === tappedOver;

/** The foot line while the two ways are greyed out. */
export function barredLine(
  line: string,
  shown: PayRefusal | null,
  tappedOver: PayRefusal | null,
): string {
  if (!saysUnconfirmed(shown, tappedOver)) return line;
  if (unansweredRefusal(shown)) return t(UNCONFIRMED);
  return [line, t(UNCONFIRMED)].filter(Boolean).join(" ");
}
