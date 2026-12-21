import type { OriginalDiscounts, PartyBill } from "../api/floor-api.js";
import type { CounterError } from "./counter-error.js";
import type { BillQuestion } from "./till-app-types.js";

const CODE = "bill.original_discounts_choice_required";

/** What a move or merge refused `bill.original_discounts_choice_required` asks: dishes from `from`
 * carry discounts, and `into` already holds `percentBp` off the whole bill. */
export interface OriginalDiscountsQuestion {
  from: PartyBill;
  into: PartyBill;
  percentBp: number;
}

export interface OriginalDiscountsAsk {
  kind: "original-discounts";
  verb: "merge" | "move";
  question: OriginalDiscountsQuestion;
  answer: (answer: OriginalDiscounts) => Promise<void>;
  cancel: () => void;
}

/** The question a refusal asks over `bills`; null when it is another error, or when either bill is
 * not in `bills`. */
export function originalDiscountsQuestionOf(
  error: unknown,
  bills: readonly PartyBill[],
): OriginalDiscountsQuestion | null {
  if (typeof error !== "object" || error === null) return null;
  const { code, workingOrderId, intoWorkingOrderId, percentBp } = error as Record<string, unknown>;
  if (code !== CODE || typeof percentBp !== "number") return null;
  const from = bills.find((bill) => bill.workingOrderId === workingOrderId);
  const into = bills.find((bill) => bill.workingOrderId === intoWorkingOrderId);
  return from === undefined || into === undefined ? null : { from, into, percentBp };
}

interface AskHost {
  billQuestion: BillQuestion | null;
  errorKey: CounterError | undefined;
}

/**
 * On a `bill.original_discounts_choice_required` refusal, reads the bills again and opens the
 * question over them; an answer sends again with it, and sends nothing once the screen has moved
 * on or the party's revision is no longer the one the question was asked at. When the bills cannot
 * be read, says the request was unsuccessful; when they no longer hold both bills, says the code's
 * words. False for any other error.
 */
export async function askOriginalDiscounts(
  host: AskHost,
  error: unknown,
  ask: {
    verb: "merge" | "move";
    read: () => Promise<readonly PartyBill[] | null>;
    current: () => boolean;
    revision: () => number | undefined;
    resend: (answer: OriginalDiscounts) => Promise<void>;
    cancel?: () => void;
  },
): Promise<boolean> {
  if ((error as { code?: unknown } | undefined)?.code !== CODE) return false;
  const bills = await ask.read();
  if (!ask.current()) return true;
  if (bills === null) {
    host.errorKey = "table.error";
    return true;
  }
  const question = originalDiscountsQuestionOf(error, bills);
  if (question === null) {
    host.errorKey = { code: CODE };
    return true;
  }
  const asked = ask.revision();
  host.billQuestion = {
    kind: "original-discounts",
    verb: ask.verb,
    question,
    answer: async (answer) => {
      if (ask.current() && ask.revision() === asked) await ask.resend(answer);
    },
    cancel: ask.cancel ?? (() => {}),
  } satisfies OriginalDiscountsAsk;
  return true;
}
