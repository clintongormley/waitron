import type { PendingDiscountView } from "@waitron/shared";
import type { StringKey } from "../i18n/strings.js";
import { fill, t } from "../i18n/t.js";
import { money } from "./discount-check-words.js";

/** A reason whose held discounts a change would take past its limits, as the box names it. */
interface PastLimit {
  discountId: string;
  takes: string;
  over: string | null;
}

/** What the box says a change would take past its limits: reasons, and the bill's limit. */
export interface PastLimits {
  discounts?: PastLimit[];
  billLimit?: string;
}

/** What `named`, a refusal or a preview's `pastLimits`, says a change takes past its limits;
 * null when it names nothing. */
export function pastLimitsOf(named: unknown): PastLimits | null {
  const { discounts, billLimit } = (named ?? {}) as { discounts?: unknown; billLimit?: unknown };
  const listed = Array.isArray(discounts) && discounts.length > 0;
  if (!listed && typeof billLimit !== "string") return null;
  return {
    ...(listed ? { discounts: discounts as PastLimit[] } : {}),
    ...(typeof billLimit === "string" ? { billLimit } : {}),
  };
}

export const refusedPastLimits = (error: unknown) =>
  (error as { code?: unknown } | null | undefined)?.code === "adjustment.approval_required"
    ? pastLimitsOf(error)
    : null;

/** The sentences {@link pastLimitWords} says: a reason by how far over (`over`) or by no stated
 * amount (`past`), one the bill no longer shows (`unknown`), and the bill's limit. */
export interface PastLimitWording {
  over: StringKey;
  past: StringKey;
  unknown: StringKey;
  billLimit: StringKey;
}

/** What is said of `past`, each reason named as `held`, the bill read again, shows one of its
 * discounts. */
export function pastLimitWords(
  past: PastLimits,
  held: readonly PendingDiscountView[],
  wording: PastLimitWording,
): string {
  const reasons = (past.discounts ?? []).map(({ discountId, takes, over: by }) => {
    const reason = held.find(({ id }) => id === discountId)?.reasonName;
    if (reason === undefined) return t(wording.unknown);
    return by === null
      ? fill(t(wording.past), { reason })
      : fill(t(wording.over), { reason, takes: money(takes), over: money(by) });
  });
  const bill =
    past.billLimit === undefined
      ? []
      : [fill(t(wording.billLimit), { limit: money(past.billLimit) })];
  return [...reasons, ...bill].join(" ");
}
