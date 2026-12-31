import type { BillDiscountsController } from "./bill-discounts-controller.js";
import type { CopiedBillQuestion } from "./copied-bill-question.js";
import type { CounterError } from "./counter-error.js";
import { checkWording } from "./discount-check-words.js";
import { tipOnAdvance } from "./refusal-errors.js";

/** Says or asks what a refused Keep as tip calls for. False when the refusal is left to the screen. */
export function refusedTip(
  error: unknown,
  billId: string,
  surface: "table" | "counter",
  till: {
    copiedBills: CopiedBillQuestion;
    discounts: Pick<BillDiscountsController, "ask">;
    say(error: CounterError): void;
  },
): boolean {
  if (tipOnAdvance(error)) till.say("bill_refund.tip_on_advance");
  else if (!till.copiedBills.refused(error, billId, surface, "tip"))
    return !!till.discounts.ask(error, {
      counter: surface === "counter",
      wording: checkWording("tip"),
    });
  return true;
}
