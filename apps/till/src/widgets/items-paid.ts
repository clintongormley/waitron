import { css, html, nothing, type TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { decimal, formatMoney, sumDecimals, type BillSetMenuState } from "@waitron/shared";
import "@waitron/ui/src/components/wt-dish-pick-row.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { billLabel } from "../state/bill-state.js";
import { setMenuOfRow, setMenuPayLines } from "../state/bill-payment.js";
import { payPortionGroups, type PaidDishes, type PaidItems } from "../state/items-paid.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { HandOverRefusal } from "../state/counter-hand-over.js";
import { orderLabelFor, type CounterPaidView } from "../state/counter-paid-settlement.js";
import { counterHandOverButton } from "./counter-waiting.js";
import { dishQuantityText, dishSummaryLabel, quantityText } from "./dish-format.js";
import { dotPartStyles, dotParts } from "@waitron/ui/src/dot-parts.js";
import type { PayLine } from "./bill-pay-dialog.js";
import { rowQuantitiesText } from "./row-quantities.js";
import { sentCells } from "./sent-row.js";
import { dishPickQuantityStyles, setMenuCount } from "./row-text.js";
import {
  setMenuDishAmount,
  setMenuHeadingCount,
  setMenuHeadingRow,
  setMenuPayRowStyles,
  underSetMenus,
  type SetMenuPayEntry,
} from "./set-menu-pay-rows.js";
import type { PaidTable } from "../state/paid-settlement.js";

export const itemsPaidStyles = css`
  ${dotPartStyles}
  ${dishPickQuantityStyles}
  ${setMenuPayRowStyles}

  .items-paid-card,
  .items-paid-remaining {
    margin-inline: var(--wt-space-3);
  }
  .items-paid-card {
    padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2)
      calc(var(--wt-space-3) + var(--wt-space-1) / 2);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
  }
  .items-paid-card[data-counter-paid-card] {
    padding: 0;
  }
  .items-paid-card[data-counter-paid-card] > :is(div, p) {
    padding-inline: calc(var(--wt-space-3) + var(--wt-space-1) / 2);
    line-height: 1.4;
  }
  .items-paid-card[data-counter-paid-card] > div:first-child {
    padding-block-start: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
  }
  .items-paid-card[data-counter-paid-card] > p {
    padding-block-end: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
  }
  .items-paid-card [data-paid-hand-over] {
    align-items: center;
    min-block-size: calc(var(--wt-tap-min) + var(--wt-space-2));
    margin: 0;
    padding-inline-end: var(--wt-space-1);
    border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-normal);
    color: var(--wt-color-text-muted);
  }
  .items-paid-card [data-paid-hand-over][data-collected] {
    justify-content: flex-start;
    min-block-size: var(--wt-tap-min);
  }
  [data-paid-hand-over] wt-button {
    --wt-action-font-size: calc(var(--wt-font-size-md) + var(--wt-field-line-width));
  }
  [data-paid-hand-over] wt-icon {
    color: var(--wt-color-success);
  }
  .items-paid-card > div {
    display: flex;
    justify-content: space-between;
    gap: var(--wt-space-2);
    margin-block-end: var(--wt-space-1);
    font-size: calc(var(--wt-font-size-md) + var(--wt-field-line-width));
    font-weight: var(--wt-font-weight-bold);
  }
  .items-paid-card p,
  .items-paid-remaining h2 {
    margin: 0;
    color: var(--wt-color-text-muted);
  }
  .items-paid-card p {
    font-size: var(--wt-font-size-md);
  }
  .items-paid-remaining h2 {
    padding: calc(var(--wt-space-3) + var(--wt-space-1) / 2) var(--wt-space-4)
      calc(var(--wt-space-2) - var(--wt-space-1) / 2);
    font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
  }
  .items-paid-remaining wt-dish-pick-row::part(row) {
    grid-template-columns: var(--dish-pick-quantity-track) minmax(0, 1fr) auto;
  }
  .items-paid-remaining wt-dish-pick-row::part(mark) {
    display: none;
  }
  [data-counter-paid] .items-paid-remaining h2 {
    font-size: var(--wt-font-size-md);
  }
  [data-counter-paid] .items-paid-remaining wt-dish-pick-row::part(row) {
    font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
  }
`;

const money = (amount: Parameters<typeof formatMoney>[0]) => formatMoney(amount, currentLocale());

function paidDishNames(dishes: PaidDishes): string {
  return payPortionGroups(dishes)
    .map((group) => {
      const { name, quantity, unitName } = group[0]!;
      return dishSummaryLabel(name, group.length > 1 ? String(group.length) : quantity, unitName);
    })
    .join(", ");
}

function paidCard(label: string, { amount, dishes, tip }: PaidItems, handOver?: TemplateResult) {
  return html`<section
    class="items-paid-card"
    data-items-paid-bill
    ?data-counter-paid-card=${handOver !== undefined}
  >
    <div><span>${label}</span><span>${money(amount)}</span></div>
    <p>
      ${paidDishNames(dishes)}${tip === "0.00" ? nothing : ` · ${fill(t("paid.items_tip"), { amount: money(tip) })}`}
    </p>
    ${handOver}
  </section>`;
}

export function remainingDishes(
  label: string | undefined,
  lines: readonly TabLine[],
  setMenus: BillSetMenuState | undefined,
  addedLines?: ReadonlySet<string>,
) {
  const sent = label === undefined;
  const tagged = setMenuPayLines(lines, (line) => line.name ?? "", setMenus);
  const withDishes = new Set(tagged.flatMap(({ setMenu }) => (setMenu ? [setMenu.lineId] : [])));
  const menuIds = new Set(setMenus?.setMenus.map(({ lineId }) => lineId));
  const entries = underSetMenus(
    payPortionGroups(tagged.filter(({ lineId }) => !withDishes.has(lineId))),
  ).map((entry): SetMenuPayEntry => {
    const line = entry.kind === "line" ? entry.group[0]! : undefined;
    return line !== undefined && menuIds.has(line.lineId)
      ? { kind: "menu", menu: setMenuOfRow(line), dishes: [] }
      : entry;
  });
  const groupQuantity = (group: PayLine[]) =>
    group.length > 1 ? String(group.length) : group[0]!.quantity;
  const shownQuantity = (group: PayLine[]) => {
    const { unitName, setMenu } = group[0]!;
    const shown = quantityText(groupQuantity(group), unitName);
    return setMenu === undefined ? shown : setMenuCount(shown);
  };
  const added = (group: readonly { lineId: string }[]) =>
    group.some(({ lineId }) => addedLines?.has(lineId) === true);
  const row = (group: PayLine[]) => {
    const { name, description = [], setMenu } = group[0]!;
    const total =
      group.length > 1
        ? sumDecimals(group.map((line) => decimal(line.total)))
        : decimal(group[0]!.total);
    const amount = setMenu === undefined ? money(total) : setMenuDishAmount(total);
    if (sent)
      return html`<div class="sent-row" ?data-set-menu-dish=${setMenu !== undefined}>
        <div class="sent-row-open">
          ${sentCells(
            name,
            dishQuantityText(name, groupQuantity(group), group[0]!.unitName),
            description,
            lines.find((line) => line.id === group[0]!.lineId)?.note,
          )}
          <span class="row-price">${amount}</span>
        </div>
      </div>`;
    return html`<wt-dish-pick-row
      ?data-set-menu-dish=${setMenu !== undefined}
      .displayOnly=${true}
      ?highlighted=${added(group)}
      .keepQuantityColumn=${keepCounts}
      .label=${name}
      .quantity=${shownQuantity(group)}
      .amount=${amount}
      >${
        description.length === 0
          ? nothing
          : html`<span slot="details">${dotParts(description)}</span>`
      }</wt-dish-pick-row
    >`;
  };
  if (sent)
    return html`<div class="sent-list">
      ${entries.map((entry) =>
        entry.kind === "line"
          ? row(entry.group)
          : html` <div class="sent-row" data-set-menu>
                <div class="sent-row-open">
                  ${sentCells(entry.menu.name, dishQuantityText(entry.menu.name, entry.menu.quantity), [])}
                  <span class="row-price">${money(entry.menu.total)}</span>
                </div>
              </div>
              ${entry.dishes.map(row)}`,
      )}
    </div>`;
  const counts = entries.flatMap((entry) =>
    entry.kind === "line"
      ? [shownQuantity(entry.group)]
      : [setMenuHeadingCount(entry.menu), ...entry.dishes.map(shownQuantity)],
  );
  const keepCounts = counts.some((count) => count !== "");
  const quantities = tagged.some(({ unitName }) => unitName !== undefined)
    ? rowQuantitiesText(counts)
    : undefined;
  return html`<section
    class="items-paid-remaining"
    data-set-menu-unmarked
    style=${styleMap({ "--row-quantities": quantities })}
  >
    <h2>${label}</h2>
    ${entries.map((entry) =>
      entry.kind === "line"
        ? row(entry.group)
        : html`${setMenuHeadingRow(entry.menu, {
            keepQuantityColumn: keepCounts,
            highlighted: added([entry.menu]),
          })}
          ${entry.dishes.map(row)}`,
    )}
  </section>`;
}

export interface CounterPaidCard {
  number: number;
  sourceNumber: number | undefined;
  collected: boolean;
  addedLines?: ReadonlySet<string>;
  waitingForHandOver: boolean;
  handOverError?: HandOverRefusal;
  handOver?: () => void;
}

export function counterItemsPaid(counter: CounterPaidView) {
  const { items, remaining } = counter;
  const order = orderLabelFor(counter.number);
  const former =
    counter.sourceNumber === undefined || counter.sourceNumber === counter.number
      ? ""
      : ` ${fill(t("order.was_numbers"), { numbers: String(counter.sourceNumber) })}`;
  const error = counter.handOverError;
  const refusal = typeof error === "string" ? t(error) : error && codeMessage(error.code);
  const handOver =
    counter.collected || counter.waitingForHandOver || refusal !== undefined
      ? html`<div data-paid-hand-over ?data-collected=${counter.collected}>
          ${
            counter.collected
              ? html`<wt-icon name="check" size="lg" aria-hidden="true"></wt-icon
                  >${t("waiting.hand_over")}`
              : html`<span role=${refusal === undefined ? nothing : "alert"}>
                    ${refusal ?? t("paid.not_handed_over")}
                  </span>
                  ${counter.handOver === undefined ? nothing : counterHandOverButton(order, "secondary", counter.handOver)}`
          }
        </div>`
      : undefined;
  return html`
    ${paidCard(fill(t("paid.counter_paid_order"), { order: order + former }), items, handOver)}
    ${
      remaining?.due == null
        ? nothing
        : remainingDishes(
            fill(t("paid.items_still_on"), {
              bill: orderLabelFor(counter.sourceNumber ?? counter.number),
              amount: money(remaining.due),
            }),
            remaining.lines,
            remaining.setMenus,
            counter.addedLines,
          )
    }
  `;
}

export function itemsPaid(items: NonNullable<PaidTable["items"]>, bill: string) {
  const { source, remaining } = items;
  const due = remaining?.due == null ? null : money(remaining.due);
  const sourceLabel = source === undefined ? "" : billLabel(source);
  const labels = { bill: sourceLabel, amount: due ?? "" };
  return {
    subtitle: due === null || sourceLabel === "" ? bill : fill(t("paid.items_left"), labels),
    rest: due === null ? null : fill(t("paid.pay_the_rest"), labels),
    content: html`
      ${paidCard(bill === "" ? t("paid.title") : fill(t("paid.items_paid_bill"), { bill }), items)}
      ${
        due === null || remaining === undefined
          ? nothing
          : remainingDishes(
              fill(t("paid.items_still_on"), labels),
              remaining.lines,
              source?.setMenus,
            )
      }
    `,
  };
}
