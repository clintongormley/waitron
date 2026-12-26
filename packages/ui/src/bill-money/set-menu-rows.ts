import { css } from "lit";
import { formatMoney } from "@waitron/shared";
export type SetMenuPayEntry<Row, Menu> =
  { kind: "line"; group: Row } | { kind: "menu"; menu: Menu; dishes: Row[] };

/** `groups` with each set menu's dish groups gathered under one menu entry, placed where its
 * first dish is. */
export function underSetMenus<Row, Menu>(
  groups: readonly Row[],
  menuOf: (row: Row) => Menu | undefined,
  idOf: (menu: Menu) => string,
): SetMenuPayEntry<Row, Menu>[] {
  const entries: SetMenuPayEntry<Row, Menu>[] = [];
  const menus = new Map<string, Row[]>();
  for (const group of groups) {
    const menu = menuOf(group);
    if (menu === undefined) {
      entries.push({ kind: "line", group });
      continue;
    }
    const dishes = menus.get(idOf(menu));
    if (dishes !== undefined) {
      dishes.push(group);
      continue;
    }
    const entry = { kind: "menu" as const, menu, dishes: [group] };
    menus.set(idOf(menu), entry.dishes);
    entries.push(entry);
  }
  return entries;
}

/** A list that hides the rows' tick mark carries `data-set-menu-unmarked`: with no mark to push a
 * dish's name along, the dish row's whole content steps in. */
export const setMenuPayRowStyles = css`
  wt-dish-pick-row[data-set-menu] {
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

export const supplementAmount = (price: string, language: string) =>
  Number(price) === 0 ? "" : "+" + formatMoney(price, language);
