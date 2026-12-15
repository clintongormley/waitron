import { css, html, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-dish-pick-row.js";
import type { PayLine } from "./items-pay.js";

type SetMenuOfLine = NonNullable<PayLine["setMenu"]>;

export type SetMenuPayEntry =
  { kind: "line"; group: PayLine[] } | { kind: "menu"; menu: SetMenuOfLine; dishes: PayLine[][] };

export const setMenuPayRowStyles = css`
  wt-dish-pick-row[data-items-menu]::part(row) {
    font-weight: var(--wt-font-weight-bold);
  }

  wt-dish-pick-row[data-items-menu-dish] {
    --set-menu-dish-step: calc(var(--wt-space-5) - var(--wt-space-1) / 2);
    --wt-dish-pick-row-surface: var(--wt-color-bg);
  }

  wt-dish-pick-row[data-items-menu-dish]::part(mark) {
    margin-inline-end: var(--set-menu-dish-step);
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

export function setMenuHeadingRow(row: {
  label: string;
  quantity: string;
  amount: string;
  keepQuantityColumn: boolean;
  highlighted?: boolean;
}): TemplateResult {
  return html`<wt-dish-pick-row
    data-items-menu
    .displayOnly=${true}
    ?highlighted=${row.highlighted ?? false}
    .keepQuantityColumn=${row.keepQuantityColumn}
    .label=${row.label}
    .quantity=${row.quantity}
    .amount=${row.amount}
  ></wt-dish-pick-row>`;
}
