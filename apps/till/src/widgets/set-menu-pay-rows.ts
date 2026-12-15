import { css, html, type TemplateResult } from "lit";
import { formatMoney, type Decimal } from "@waitron/shared";
import "@waitron/ui/src/components/wt-dish-pick-row.js";
import { currentLocale } from "../i18n/t.js";
import type { PayLine } from "./bill-pay-dialog.js";
import { quantityText } from "./dish-format.js";
import { setMenuCount } from "./row-text.js";
import { coursePriceText } from "./set-menu-presentation.js";

type SetMenuOfLine = NonNullable<PayLine["setMenu"]>;

export type SetMenuPayEntry =
  { kind: "line"; group: PayLine[] } | { kind: "menu"; menu: SetMenuOfLine; dishes: PayLine[][] };

/** A list that hides the rows' tick mark carries `data-set-menu-unmarked`: with no mark to push a
 * dish's name along, the dish row's whole content steps in. */
export const setMenuPayRowStyles = css`
  wt-dish-pick-row[data-set-menu]::part(row) {
    font-weight: var(--wt-font-weight-bold);
  }

  wt-dish-pick-row[data-set-menu-dish] {
    --set-menu-dish-step: calc(var(--wt-space-5) - var(--wt-space-1) / 2);
    --wt-dish-pick-row-surface: var(--wt-color-bg);
  }

  wt-dish-pick-row[data-set-menu-dish]::part(mark) {
    margin-inline-end: var(--set-menu-dish-step);
  }

  [data-set-menu-unmarked] wt-dish-pick-row[data-set-menu-dish] {
    --wt-dish-pick-row-indent: var(--set-menu-dish-step);
  }
`;

/** `groups` with each set menu's dish groups gathered under one menu entry, placed where its
 * first dish is. */
export function underSetMenus(groups: readonly PayLine[][]): SetMenuPayEntry[] {
  const entries: SetMenuPayEntry[] = [];
  const menus = new Map<string, PayLine[][]>();
  for (const group of groups) {
    const menu = group[0]!.setMenu;
    if (menu === undefined) {
      entries.push({ kind: "line", group });
      continue;
    }
    const dishes = menus.get(menu.lineId);
    if (dishes !== undefined) {
      dishes.push(group);
      continue;
    }
    const entry = { kind: "menu" as const, menu, dishes: [group] };
    menus.set(menu.lineId, entry.dishes);
    entries.push(entry);
  }
  return entries;
}

/** A set menu's count as its heading row shows it: none for one. */
export const setMenuHeadingCount = (menu: SetMenuOfLine): string =>
  setMenuCount(quantityText(menu.quantity));

export function setMenuHeadingRow(
  menu: SetMenuOfLine,
  {
    keepQuantityColumn,
    highlighted = false,
  }: { keepQuantityColumn: boolean; highlighted?: boolean },
): TemplateResult {
  return html`<wt-dish-pick-row
    data-set-menu
    .displayOnly=${true}
    ?highlighted=${highlighted}
    .keepQuantityColumn=${keepQuantityColumn}
    .label=${menu.name}
    .quantity=${setMenuHeadingCount(menu)}
    .amount=${formatMoney(menu.total, currentLocale())}
  ></wt-dish-pick-row>`;
}

/** A set-menu dish's amount: none when the menu covers it, else what it adds with a leading +. */
export const setMenuDishAmount = (total: Decimal): string =>
  Number(total) === 0 ? "" : coursePriceText({ amount: total, covered: true });
