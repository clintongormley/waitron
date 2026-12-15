import { css, html, nothing, type TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import {
  MONEY_SCALE,
  decimal,
  formatMoney,
  multiplyDecimal,
  sumDecimals,
  toScale,
  type Decimal,
} from "@waitron/shared";
import "@waitron/ui/src/components/wt-dish-pick-row.js";
import "@waitron/ui/src/components/wt-stepper.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { payPortionGroups } from "../state/items-paid.js";
import type { AllocationPreview, BillBalance } from "../api/payments-api.js";
import { itemsChoiceOf, owesNothing, paysOnNewBill } from "../state/pay-for-items.js";
import { tableSetMenuBill } from "../state/table-set-menu-bill.js";
import { billDiscountsViews } from "./bill-discount-row.js";
import { dishSummaryLabel, quantityText, storedExtraLabel } from "./dish-format.js";
import { dotPartStyles, dotParts } from "./dot-parts.js";
import { rowQuantitiesText } from "./row-quantities.js";
import { dishPickQuantityStyles } from "./row-text.js";
import "./set-menu-bill-view.js";
import { coursePriceText } from "./set-menu-presentation.js";

export interface PayLine {
  lineNo: number;
  lineId: string;
  name: string;
  /** The dish's chosen options and extras, in order. */
  description?: readonly string[];
  quantity: string;
  unitName?: Record<string, string>;
  total: string;
  /** One unit's price when the dish can be paid for a unit at a time; null when only whole. */
  unitTotal: string | null;
  portionKey?: string;
  /** What is left to pay on the row once the line discounts held on it are taken off, when that
   * differs from `total`. */
  owed?: string;
  setMenu?: Pick<PayLine, "lineId" | "name" | "total" | "quantity">;
}

const money = (value: string): string => formatMoney(value, currentLocale());

export const itemsPayStyles = css`
  ${dotPartStyles}
  ${dishPickQuantityStyles}

  .items-question {
    margin: 0;
    padding-block-end: var(--wt-space-2);
    padding-inline: var(--wt-space-1);
    color: var(--wt-color-text-muted);
  }

  .choice[data-items-quiet] {
    margin-inline: calc(-1 * var(--wt-space-3));
  }

  .choice[data-items-quiet] legend {
    margin-inline: var(--wt-space-4);
  }

  [data-items-review] legend {
    color: var(--wt-color-text-muted);
  }

  [data-pay-item-field]:has(> [data-items-review]) ~ [data-pay-own-bill] {
    margin-block-start: var(--wt-space-3);
    padding-inline: calc(var(--wt-space-3) + var(--wt-space-1) / 2 + 1px);
    overflow-wrap: anywhere;
    text-wrap: balance;
  }

  wt-dish-pick-row[data-items-menu]::part(row) {
    font-weight: var(--wt-font-weight-bold);
  }

  wt-dish-pick-row[data-items-menu-dish] {
    --wt-dish-pick-row-surface: var(--wt-color-bg);
  }

  wt-dish-pick-row[data-items-menu-dish]::part(mark) {
    margin-inline-end: calc(var(--wt-space-5) - var(--wt-space-1) / 2);
  }

  [data-items-review] wt-dish-pick-row::part(row) {
    grid-template-columns: var(--dish-pick-quantity-track) minmax(0, 1fr) auto;
  }

  [data-items-review] wt-dish-pick-row::part(mark) {
    display: none;
  }
`;

export function itemsTitle(count: number): string {
  return fill(t(count === 1 ? "bill_pay.items_one" : "bill_pay.items_many"), {
    count: String(count),
  });
}

export function pickedDishCount(picks: ReadonlyMap<number, number>): number {
  return [...picks.values()].reduce((count, units) => count + units, 0);
}

/** What the review step lists: `picks`, and every free dish too when they pay the whole bill,
 * since the whole bill holds those as well. */
export function reviewedPicks(
  lines: readonly PayLine[],
  picks: ReadonlyMap<number, number>,
): ReadonlyMap<number, number> {
  if (itemsChoiceOf(lines, picks).kind !== "whole") return picks;
  const free = lines.filter(owesNothing).map((line) => [line.lineNo, pickableUnits(line)] as const);
  return new Map([...picks, ...free]);
}

export function reconcileItemPicks(
  before: readonly PayLine[],
  lines: readonly PayLine[],
  held: ReadonlyMap<number, number>,
): Map<number, number> {
  // A line moved back from a failed Pay for items keeps its id but takes a new line number.
  const known = new Set(before.map((line) => line.lineNo));
  const unitsById = new Map(
    before.flatMap((line) => {
      const units = held.get(line.lineNo);
      return units === undefined ? [] : [[line.lineId, units] as const];
    }),
  );
  const picks = new Map<number, number>();
  for (const line of lines) {
    const units = known.has(line.lineNo) ? held.get(line.lineNo) : unitsById.get(line.lineId);
    if (units !== undefined && !owesNothing(line))
      picks.set(line.lineNo, Math.min(units, pickableUnits(line)));
  }
  return picks;
}

export function pickedDishNames(picked: PayLine[], picks: ReadonlyMap<number, number>): string {
  return payPortionGroups(picked)
    .map((group) => {
      const line = group[0]!;
      const quantity =
        group.length > 1 ? String(group.length) : pickQuantity(line, picks.get(line.lineNo)!);
      return dishSummaryLabel(line.name, quantity, line.unitName);
    })
    .join(", ");
}

export function itemsContinue(
  count: number,
  amount: string | null,
  disabled: boolean,
  next: () => void,
): TemplateResult {
  return html`<wt-foot-button-bar>
    <wt-button data-items-continue variant="primary" .disabled=${disabled} @click=${next}>
      ${count === 0 ? t("bill_pay.items_select") : itemsTitle(count)}${amount === null ? "" : ` · ${money(amount)}`}
    </wt-button>
  </wt-foot-button-bar>`;
}

/** The units of `line` that can be picked: one when it is paid only whole. */
export function pickableUnits(line: PayLine): number {
  return line.unitTotal === null ? 1 : Number(line.quantity);
}

function pickAmount(line: PayLine, units: number): Decimal {
  return line.unitTotal === null
    ? decimal(line.total)
    : toScale(multiplyDecimal(decimal(line.unitTotal), decimal(String(units))), MONEY_SCALE);
}

const owedOf = (line: PayLine): Decimal => decimal(line.owed ?? line.total);

function pickQuantity(line: PayLine, units: number): string {
  return line.unitName !== undefined || line.unitTotal === null ? line.quantity : String(units);
}

export function shownPickQuantity(line: PayLine, units: number): string {
  return quantityText(pickQuantity(line, units), line.unitName);
}

export function itemsReceiptWarning(
  preview: AllocationPreview,
  {
    balance,
    sentWithoutReceipt,
    printedCustomer,
  }: {
    balance: BillBalance | null;
    sentWithoutReceipt: boolean;
    printedCustomer: string | null;
  },
): TemplateResult | typeof nothing {
  if (!paysOnNewBill(preview) || balance?.status !== "placed" || sentWithoutReceipt) return nothing;
  const said =
    printedCustomer === null
      ? t("bill_pay.items_own_bill_printed")
      : fill(t("bill_pay.items_own_bill_printed_full"), { customer: printedCustomer });
  return html`<p class="own-bill" data-pay-own-bill>${said}</p>`;
}

interface ItemsField {
  lines: readonly PayLine[];
  picks: ReadonlyMap<number, number>;
  error?: string;
  busy: boolean;
  unpriced?: boolean;
  wholeFirst: boolean;
  review?: boolean;
  quote?: AllocationPreview | undefined;
  courseNames?: Readonly<Record<string, string>>;
  change: (picks: Map<number, number>) => void;
}

const discountViews = billDiscountsViews();

export function itemsField(field: ItemsField): TemplateResult {
  const { error, unpriced, busy, lines, review, quote } = field;
  if (lines.length === 0)
    return html`<p class="muted" data-items-none>${t("bill_pay.items_none")}</p>`;
  const bill = review ? quote?.itemsBill : undefined;
  const rows = review ? { ...field, picks: reviewedPicks(lines, field.picks) } : field;
  const groups = payPortionGroups(lines);
  const menuDishes = new Map<string, PayLine[][]>();
  if (!review) {
    for (const group of groups) {
      const menu = group[0]!.setMenu;
      if (menu === undefined) continue;
      const dishes = menuDishes.get(menu.lineId) ?? [];
      dishes.push(group);
      menuDishes.set(menu.lineId, dishes);
    }
  }
  const counts = groups.flatMap((group) => {
    const line = group[0]!;
    if (!review) {
      const quantity = shownGroupQuantity(
        group,
        group.length > 1 ? group.length : pickableUnits(line),
      );
      const menu = line.setMenu;
      return menu === undefined
        ? [quantity]
        : [setMenuCount(quantity), setMenuCount(quantityText(menu.quantity))];
    }
    const units =
      group.length > 1
        ? group.filter(({ lineNo }) => rows.picks.has(lineNo)).length
        : (rows.picks.get(line.lineNo) ?? 0);
    return units === 0 ? [] : [shownGroupQuantity(group, units)];
  });
  const quantities = lines.some(({ unitName }) => unitName !== undefined)
    ? rowQuantitiesText(counts)
    : undefined;
  const keepCounts = counts.some((count) => count !== "");
  const choices = html`<fieldset
    class="choice"
    data-pay-lines
    ?data-items-quiet=${field.wholeFirst}
    ?data-items-review=${review}
    ?data-unpriced=${unpriced}
    ?disabled=${busy}
    aria-invalid=${error === undefined ? nothing : "true"}
    aria-describedby=${error === undefined ? nothing : "lines-error"}
    tabindex=${error === undefined ? nothing : "-1"}
    style=${styleMap({ "--row-quantities": quantities })}
  >
    <legend class=${field.wholeFirst && !review ? "quiet-pay-ways-label" : nothing}>
      ${t(review ? "bill_pay.items_review" : "bill_pay.items")}
    </legend>
    ${
      bill === undefined || quote?.total === undefined
        ? groups.map((group) => {
            const menu = group[0]!.setMenu;
            if (review || menu === undefined) return lineRow(group, rows);
            const dishes = menuDishes.get(menu.lineId);
            if (dishes === undefined) return nothing;
            menuDishes.delete(menu.lineId);
            return html`<wt-dish-pick-row
                data-items-menu
                .displayOnly=${true}
                .keepQuantityColumn=${keepCounts}
                .label=${menu.name}
                .quantity=${setMenuCount(quantityText(menu.quantity))}
                .amount=${money(menu.total)}
              ></wt-dish-pick-row>
              ${dishes.map((dish) => lineRow(dish, field, keepCounts))}`;
          })
        : html`<till-set-menu-bill-view
            .courseNames=${field.courseNames ?? {}}
            .bill=${tableSetMenuBill(
              { total: quote.total, setMenus: bill.setMenus },
              bill.lines,
              [],
              undefined,
              [],
              (line, dish) => {
                const name = line.name ?? "";
                return dish === undefined || name === ""
                  ? name
                  : storedExtraLabel({ ...line, name }, dish.quantity);
              },
            )}
            .discounts=${{ ...discountViews(bill.discounts, bill.lines, null), readOnly: true }}
          ></till-set-menu-bill-view>`
    }
  </fieldset>`;
  return html`<div data-pay-item-field>
    ${choices}
    ${error === undefined ? nothing : html`<p class="error" id="lines-error" data-error-for="lines">${error}</p>`}
  </div>`;
}

/**
 * On the Items list (not Paying for), a set menu and its dishes leave a count of one blank, as
 * frame sm-ab 3 draws them; any other count stays.
 */
const setMenuCount = (quantity: string): string => (quantity === "1" ? "" : quantity);

function shownGroupQuantity(group: PayLine[], units: number): string {
  return group.length > 1 ? String(units) : shownPickQuantity(group[0]!, units);
}

function lineRow(
  group: PayLine[],
  field: ItemsField,
  keepCount = false,
): TemplateResult | typeof nothing {
  const { picks, busy, review } = field;
  const line = group[0]!;
  const grouped = group.length > 1;
  const remaining = grouped ? group.length : pickableUnits(line);
  const selected = group.filter((member) => picks.has(member.lineNo));
  const units = grouped ? selected.length : (picks.get(line.lineNo) ?? 0);
  if (review && units === 0) return nothing;
  const quantity = shownGroupQuantity(group, review ? units : remaining);
  const total = review
    ? grouped
      ? sumDecimals(selected.map((member) => decimal(member.total)))
      : pickAmount(line, units)
    : grouped
      ? sumDecimals(group.map(owedOf))
      : line.owed === undefined
        ? pickAmount(line, remaining)
        : decimal(line.owed);
  const stepping = !review && units > 0 && remaining > 1;
  const covered = line.setMenu !== undefined && Number(total) === 0;
  const free =
    !covered && (review ? owesNothing(line) : line.owed !== undefined && Number(total) === 0);
  const discounted = group.some((member) => member.owed !== undefined);
  // The box can charge a part of a discounted row other than its share of what is left on it, so
  // such a part shows no amount.
  const portion =
    !stepping || covered || (discounted && units < remaining)
      ? ""
      : money(
          grouped
            ? sumDecimals(selected.map(owedOf))
            : line.owed === undefined
              ? pickAmount(line, units)
              : decimal(line.owed),
        );
  const details = line.description ?? [];
  const setCount = (count: number) => {
    const next = new Map(picks);
    if (grouped) {
      for (const member of group) next.delete(member.lineNo);
      const chosen = [...selected, ...group.filter((member) => !picks.has(member.lineNo))];
      for (const member of chosen.slice(0, count)) next.set(member.lineNo, 1);
    } else if (count === 0) {
      next.delete(line.lineNo);
    } else {
      next.set(line.lineNo, count);
    }
    field.change(next);
  };
  return html`<wt-dish-pick-row
    name="line"
    data-pay-line=${line.lineNo}
    ?data-items-menu-dish=${!review && line.setMenu !== undefined}
    .displayOnly=${(review ?? false) || free}
    .keepQuantityColumn=${keepCount}
    .label=${line.name}
    .quantity=${review || line.setMenu === undefined ? quantity : setMenuCount(quantity)}
    .amount=${
      (review && field.unpriced) || covered
        ? ""
        : free
          ? t("comp.free")
          : !review && line.setMenu !== undefined
            ? coursePriceText({ amount: total, covered: true })
            : money(total)
    }
    .checked=${units > 0}
    .indeterminate=${units > 0 && units < remaining}
    .disabled=${busy}
    .portionLabel=${stepping ? t("bill_pay.paying_portions") : ""}
    .portionAmount=${portion}
    @wt-change=${(event: Event) => {
      event.stopPropagation();
      setCount(units === 0 ? (field.wholeFirst ? remaining : 1) : 0);
    }}
  >
    ${details.length === 0 ? nothing : html`<span slot="details">${dotParts(details)}</span>`}
    ${
      stepping
        ? html`<wt-stepper
            slot="stepper"
            variant="portion"
            .label=${[line.name, ...(line.description ?? [])].join(" · ")}
            .value=${units}
            .min=${1}
            .max=${remaining}
            .disabled=${busy}
            .formatCount=${(value: number, max: number) =>
              fill(t("give_back.portion_count"), { count: String(value), total: String(max) })}
            .decreaseLabel=${(name: string) => fill(t("action.decrease"), { label: name })}
            .increaseLabel=${(name: string) => fill(t("action.increase"), { label: name })}
            @wt-change=${(event: CustomEvent<{ value: number }>) => {
              event.stopPropagation();
              setCount(event.detail.value);
            }}
          ></wt-stepper>`
        : nothing
    }
  </wt-dish-pick-row>`;
}
