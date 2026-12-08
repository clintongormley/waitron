import {
  capitaliseFirst,
  decimal,
  formatMoney,
  formatPercent,
  negateDecimal,
} from "@waitron/shared";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";

/** One discount an `adjustment.no_longer_applies` refusal names. */
export interface NoLongerApplies {
  discountId: string;
  why: "set_menu_gone" | "cut_down";
  on: { kind: "dish" | "extra" | "set_menu" | "bill"; targetName: string | null };
  action: "comp" | "discount_percent" | "discount_amount";
  percentBp: number | null;
  amount: string | null;
}

/** One discount a refusal lists; those a `bill.received_exceeds_total` refusal lists carry no
 * `why`. */
export type ListedDiscount = Omit<NoLongerApplies, "why"> & { why?: NoLongerApplies["why"] };

/** The discounts `error` lists that say which discount they are, what it is on and what it does;
 * null when it carries no list. */
export function discountsOf(error: unknown): ListedDiscount[] | null {
  const listed = (error as { discounts?: unknown } | null | undefined)?.discounts;
  if (!Array.isArray(listed)) return null;
  return listed.filter(
    (one): one is ListedDiscount =>
      typeof one === "object" &&
      one !== null &&
      typeof one.discountId === "string" &&
      typeof one.on === "object" &&
      one.on !== null &&
      typeof one.action === "string",
  );
}

export interface CheckWords {
  /** The bill row's label, which heads its block when the sheet holds several. */
  label: string;
  sentence: string;
  removeName: string;
  replaceName: string;
  /** What the bar says once it has been removed. */
  removed: string;
}

const UNNAMED: Record<NoLongerApplies["on"]["kind"], StringKey> = {
  bill: "discount_check.target_bill",
  dish: "discount_check.target_dish",
  extra: "discount_check.target_extra",
  set_menu: "discount_check.target_set_menu",
};

const COSTS: Record<NoLongerApplies["on"]["kind"], StringKey> = {
  bill: "discount_check.cut_bill",
  dish: "discount_check.cut_dish",
  extra: "discount_check.cut_extra",
  set_menu: "discount_check.cut_set_menu",
};

export const money = (amount: string) => formatMoney(decimal(amount), currentLocale());

export function percentText(percentBp: number): string {
  return formatPercent(percentBp / 100, currentLocale());
}

type DiscountValue = Pick<NoLongerApplies, "action" | "percentBp" | "amount">;

/** What a discount takes off: "10%", "€10.00", or empty for a free item. */
function amountOff(discount: DiscountValue): string {
  return discount.action === "discount_percent"
    ? percentText(discount.percentBp ?? 0)
    : discount.action === "discount_amount"
      ? money(discount.amount ?? "0")
      : "";
}

/** A discount as its row on the bill labels it: "10%", "Discount €10.00" or "Free". */
export function discountValueText(discount: DiscountValue): string {
  return discount.action === "comp"
    ? t("comp.free")
    : discount.action === "discount_percent"
      ? amountOff(discount)
      : fill(t("bill_discount.amount"), { amount: amountOff(discount) });
}

/** The sentence saying which of its set menu's discounts a new one replaces; `amount` is what the
 * replaced one takes off. */
export function replacesSentence(replaced: DiscountValue & { amount: string }): string {
  const amount = money(
    replaced.action === "discount_amount"
      ? replaced.amount
      : negateDecimal(decimal(replaced.amount)),
  );
  return replaced.action === "discount_percent"
    ? fill(t("adjust.replaces_percent"), { value: discountValueText(replaced), amount })
    : fill(t(replaced.action === "comp" ? "adjust.replaces_free" : "adjust.replaces_amount"), {
        amount,
      });
}

/** A discount as a refusal names it: what it takes off ("€5.00", "10%"; empty for a comp taking
 * nothing), what it is ("€5.00 off the bill") and that with its article ("the €5.00 off the
 * bill"). A comp whose `compTakes` is above zero is named as that amount off; otherwise as
 * "Free on …". */
export function discountNames(
  given: Omit<NoLongerApplies, "why">,
  compTakes: string | null,
): {
  value: string;
  what: string;
  the: string;
} {
  const asked: Omit<NoLongerApplies, "why"> =
    given.action === "comp" && compTakes !== null && Number(compTakes) > 0
      ? { ...given, action: "discount_amount", amount: compTakes }
      : given;
  const { kind, targetName } = asked.on;
  const target =
    kind === "bill" || targetName === null
      ? t(UNNAMED[kind])
      : fill(t("discount_check.target_named"), { name: targetName });
  const value = amountOff(asked);
  const action =
    asked.action === "comp" ? "comp" : asked.action === "discount_percent" ? "percent" : "amount";
  const what = fill(t(`discount_check.what_${action}`), { value, target });
  // A free item is named bare ("Free on the Burger"); a discount takes an article.
  const the = action === "comp" ? what : fill(t("discount_check.the_discount"), { what });
  return { value, what, the };
}

/** How the request the sheet answers words its heading and Back. */
export interface CheckWording {
  heading: (count: number) => string;
  back: string;
}

/** Each request's heading for one discount and for several; "check" is the sheet's own heading;
 * the others first say what was not done. */
const HEADINGS = {
  check: ["discount_check.heading", "discount_check.heading_many"],
  move: ["discount_check.not_moved", "discount_check.not_moved_many"],
  cancel: ["discount_check.not_cancelled", "discount_check.not_cancelled_many"],
  give: ["discount_check.not_given", "discount_check.not_given_many"],
  change: ["discount_check.not_changed", "discount_check.not_changed_many"],
  split: ["discount_check.not_split", "discount_check.not_split_many"],
  move_bill: ["discount_check.not_moved", "discount_check.not_moved_many"],
  tip: ["discount_check.tip_not_kept", "discount_check.tip_not_kept_many"],
  save: ["discount_check.not_saved", "discount_check.not_saved_many"],
  pay: ["discount_check.not_paid", "discount_check.not_paid_many"],
} as const satisfies Record<string, readonly [StringKey, StringKey]>;

/** Back's words where it returns to the request's own panel; Back to the bill elsewhere. */
const BACKS: Partial<Record<keyof typeof HEADINGS, StringKey>> = {
  move: "discount_check.back_move",
  split: "discount_check.back_split",
};

export function checkWording(request: keyof typeof HEADINGS): CheckWording {
  const [one, many] = HEADINGS[request];
  return {
    heading: (count) => (count === 1 ? t(one) : fill(t(many), { n: String(count) })),
    back: t(BACKS[request] ?? "discount_check.back"),
  };
}

/** `asked`'s words on the sheet. `costs` is what its target costs now, when the bill held gives it;
 * `compTakes` is what the held discount takes off, which names a comp. */
export function checkWords(
  asked: NoLongerApplies,
  costs: string | null,
  compTakes: string | null,
): CheckWords {
  const { kind, targetName } = asked.on;
  const { what, the } = discountNames(asked, compTakes);
  const sentence =
    asked.why === "set_menu_gone"
      ? fill(t("discount_check.gone"), {
          name: the,
          reason: t(
            kind === "set_menu" ? "discount_check.gone_set_menu" : "discount_check.gone_other",
          ),
        })
      : fill(t(COSTS[kind]), { name: the }) + (costs === null ? "." : ` (${money(costs)}).`);
  const shown = discountValueText(asked);
  return {
    label: kind === "bill" || targetName === null ? shown : `${shown} · ${targetName}`,
    sentence: capitaliseFirst(sentence, currentLocale()),
    removeName: fill(t("discount_check.remove_named"), { name: the }),
    replaceName: fill(t("discount_check.replace_named"), { name: the }),
    removed: capitaliseFirst(fill(t("bill_discount.removed"), { name: what }), currentLocale()),
  };
}
