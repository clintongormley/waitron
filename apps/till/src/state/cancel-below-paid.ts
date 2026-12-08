import {
  capitaliseFirst,
  compareDecimal,
  decimal,
  type PendingDiscountView,
} from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";
import { receivedOf } from "./bill-state.js";
import { discountNames, discountsOf, money, type ListedDiscount } from "./discount-check-words.js";

export type { ListedDiscount };

/** What the Cancel sheet says when a cancel would leave the bill below what was paid, and
 * one Remove for each listed discount the bill still holds. */
export interface CancelBelowPaidView {
  sentence: string;
  removals: readonly {
    discountId: string;
    label: string;
    name: string;
    /** What the bar says once it has been removed. */
    removed: string;
  }[];
  /** The discount whose Remove is out, if any. */
  removing: string | null;
}

/** The discounts `error` lists when it refuses a cancel for leaving the bill below what was paid;
 * null for any other refusal, or one with no list. */
export function listedDiscountsOf(error: unknown): ListedDiscount[] | null {
  if ((error as { code?: unknown } | null | undefined)?.code !== "bill.received_exceeds_total")
    return null;
  const listed = discountsOf(error);
  return listed === null || listed.length === 0 ? null : listed;
}

/** What the bill has been paid, from its total and what it still owes; null when nothing shows. */
export function paidOn(bill: { total: string; outstanding: string } | undefined): string | null {
  if (bill === undefined) return null;
  const paid = receivedOf(bill);
  return compareDecimal(paid, decimal("0")) > 0 ? paid : null;
}

/** The window's words while any of `listed` is still `held`; null once none is. */
export function cancelBelowPaidView(
  listed: readonly ListedDiscount[],
  held: readonly PendingDiscountView[],
  paid: string | null,
  removing: string | null,
): CancelBelowPaidView | null {
  const standing = listed.filter((one) => held.some((each) => each.id === one.discountId));
  if (standing.length === 0) return null;
  return {
    sentence:
      paid === null
        ? t("cancel_below_paid.unknown")
        : fill(t("cancel_below_paid.paid"), { amount: money(paid) }),
    removals: standing.map((one) => {
      const takes = held.find(({ id }) => id === one.discountId)?.takes ?? null;
      const { value, what, the } = discountNames(one, takes);
      const name = fill(t("bill_discount.remove_named"), { name: the });
      return {
        discountId: one.discountId,
        label:
          value === ""
            ? name
            : fill(
                t(
                  one.action === "discount_percent"
                    ? "cancel_below_paid.remove_percent"
                    : "cancel_below_paid.remove_amount",
                ),
                { value },
              ),
        name,
        removed: capitaliseFirst(fill(t("bill_discount.removed"), { name: what }), currentLocale()),
      };
    }),
    removing,
  };
}
