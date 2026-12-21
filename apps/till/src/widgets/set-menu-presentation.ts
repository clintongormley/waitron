import {
  conjunctionList,
  disjunctionList,
  formatMoney,
  type BillSetMenuState,
} from "@waitron/shared";
import { css, html, nothing } from "lit";
import type { CoursePrice } from "../state/table-set-menu-bill.js";
import { currentLocale, fill, t } from "../i18n/t.js";

export function setMenuPrice(price: string, zero: "set_menu.included" | "set_menu.tag"): string {
  return Number(price) === 0 ? t(zero) : `+${formatMoney(price, currentLocale())}`;
}

export function setMenuCourseName(
  courseIds: readonly string[],
  courseNames: Readonly<Record<string, string>>,
): string {
  return disjunctionList(
    courseIds.map((id) => courseNames[id] ?? t("table.course_none")),
    currentLocale(),
  );
}

export const setMenuTagStyles = css`
  .set-menu-tag {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    white-space: nowrap;
  }
`;

export function setMenuTag(price: string | undefined) {
  return price === undefined
    ? nothing
    : html` <span class="set-menu-tag">${setMenuPrice(price, "set_menu.tag")}</span>`;
}

/** The note for a bill whose server search stopped before proving its set menus the cheapest. */
export function notCheapestText(bill: BillSetMenuState): string | undefined {
  if (bill.exact) return undefined;
  return t(bill.setMenus.length === 0 ? "set_menu.none_maybe_cheaper" : "set_menu.not_cheapest");
}

export function coursePriceText({ amount, covered, names }: CoursePrice): string {
  if (!covered) return formatMoney(amount, currentLocale());
  if (Number(amount) === 0 && names?.length)
    return fill(t("set_menu.in_named_menu"), { name: conjunctionList(names, currentLocale()) });
  return Number(amount) === 0 ? t("set_menu.in_menu") : "+" + formatMoney(amount, currentLocale());
}
