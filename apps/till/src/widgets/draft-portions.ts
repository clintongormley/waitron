import { decimal, formatMoney, sumDecimals } from "@waitron/shared";
import { preventTouchContextMenu } from "@waitron/ui";
import { type TemplateResult, html, nothing } from "lit";
import { ifDefined } from "lit/directives/if-defined.js";
import { currentLocale, t } from "../i18n/t.js";
import { draftLinePrice } from "../state/draft-layout.js";
import { orderLineMergeKey } from "../state/draft-lines.js";
import { lineCourseId } from "../state/draft-place.js";
import { lineGross, takesExtras } from "../state/order-line.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { dishQuantityText, kitchenExtraLabel, quantityText } from "./dish-format.js";
import { draftSelectBox, draftSplitChevron, offeredExtraNutrition } from "./draft-row.js";
import { extraNutrition } from "./diet-badges.js";
import { optionAnswers, optionNames } from "./option-snapshot.js";
import { rowMore, rowQuantity } from "./row-text.js";
import { lineProductName } from "./product-name.js";

function portionKey(line: OrderLine, marked: boolean): string | null {
  if (
    line.workingOrderLineId !== undefined ||
    marked ||
    (line.noMerge && Number(line.quantity) !== 1)
  )
    return null;
  const mergeable = { ...line };
  delete mergeable.noMerge;
  const key = orderLineMergeKey(mergeable);
  return key === null ? null : JSON.stringify([key, lineGross({ ...line, quantity: "1" })]);
}

function familyDishKey(line: OrderLine): string | null {
  const { product } = line;
  if (Number(line.quantity) !== 1 || line.workingOrderLineId !== undefined) return null;
  const key = orderLineMergeKey({
    ...line,
    extras: undefined,
    options: undefined,
    note: undefined,
    noMerge: undefined,
  });
  return key === null ? null : JSON.stringify([key, product.unitPrice, lineCourseId(line)]);
}

/** A group's indexes are display-only. The first member gives the group its place in the section. */
export function groupDraftPortions(
  store: WorkingOrderStore,
  indexes: readonly number[],
  marked: (line: OrderLine) => boolean,
): number[][] {
  const dishKeys = new Map(
    indexes.map((index) => {
      const line = store.lines[index]!;
      return [line, familyDishKey(line)] as const;
    }),
  );
  const candidates = indexes.map((index) => {
    const line = store.lines[index]!;
    const family = store.portionsOf(line);
    const dish = dishKeys.get(line)!;
    return {
      index,
      split: line.noMerge === true,
      key: portionKey(line, marked(line)),
      family:
        dish !== null &&
        family?.every((member) => dishKeys.get(member) === dish) &&
        (store.splitFamily(line) === undefined || family.some(marked))
          ? family
          : undefined,
    };
  });
  const splitKeys = new Map<string, string | readonly OrderLine[]>();
  for (const { key, family, split } of candidates) {
    if (
      split &&
      key !== null &&
      (!splitKeys.has(key) || (family !== undefined && splitKeys.get(key) === key))
    )
      splitKeys.set(key, family ?? key);
  }
  const groups = new Map<number | string | readonly OrderLine[], number[]>();
  for (const { index, key, family } of candidates) {
    const group = family ?? (key === null ? index : (splitKeys.get(key) ?? index));
    const members = groups.get(group) ?? [];
    members.push(index);
    groups.set(group, members);
  }
  return [...groups.values()];
}

/** A dish taking extras, in a whole count above one, can be split into portions of one. */
export function splitsIntoPortions(line: OrderLine): boolean {
  return (
    takesExtras(line.product) &&
    Number.isInteger(Number(line.quantity)) &&
    Number(line.quantity) > 1
  );
}

export function portionNeedsOwnRow(line: OrderLine): boolean {
  return (
    line.blocked !== undefined ||
    line.notOffered === true ||
    line.endedPeriod !== undefined ||
    line.unavailableOnServer === true ||
    line.notOfferedExtras !== undefined ||
    line.earlierPriceUnknown === true
  );
}

interface DraftFamilyView {
  family: readonly OrderLine[];
  indexes: readonly number[];
  expanded: boolean;
  keepsOpen?: boolean;
  lastAddedIndex?: number;
  canToggle: () => boolean;
  toggle: () => void;
  plain?: boolean;
  dragging?: boolean;
  lead?: TemplateResult | typeof nothing;
  selecting?: { ticked: boolean; disabled: boolean; toggle: () => void };
}

/** A group's grip, tick and disclosure all name the same draft lines. */
export function familyLines(store: WorkingOrderStore, control: HTMLElement): OrderLine[] {
  return (control.dataset.draftFamilyMembers ?? "").split(",").flatMap((key) => {
    const line = key === "" ? undefined : store.lines[Number(key)];
    return line === undefined ? [] : [line];
  });
}

function portionSummary(family: readonly OrderLine[], index: number) {
  const summaries = new Map<string, { line: OrderLine; count: number }>();
  for (const line of family) {
    const answers = optionAnswers(line.optionSnapshots, { reads: "staff" });
    const picks = line.extras ?? [];
    if (picks.length === 0 && answers.length === 0 && line.note === undefined) continue;
    const key = JSON.stringify([
      picks.map(({ listId, productId, quantity }) => [listId, productId, quantity]).sort(),
      answers,
      line.note,
    ]);
    const entry = summaries.get(key) ?? { line, count: 0 };
    entry.count += Number(line.quantity);
    summaries.set(key, entry);
  }
  const total = family.reduce((sum, line) => sum + Number(line.quantity), 0);
  return rowMore(
    [...summaries.values()].map(({ line, count }, part) => {
      const picks = (line.extras ?? []).map((extra, i) => {
        const own = offeredExtraNutrition(line, extra);
        const id = `family-${index}-${part}-${i}`;
        return html`<span
          >${kitchenExtraLabel({ name: extra.name, perDish: extra.quantity })}${own === undefined ? nothing : extraNutrition(own, `${id}-allergens`, `${id}-diet`)}</span
        >`;
      });
      const details = [
        ...picks,
        ...optionNames(line.optionSnapshots),
        ...(line.note === undefined ? [] : [line.note]),
      ];
      const mixed = count !== total;
      const dish = mixed
        ? html`<span class="draft-family-word-group"
              >${dishQuantityText(lineProductName(line.product), String(count))}</span
            >${" "}`
        : nothing;
      const end = mixed ? ")" : "";
      const choices = details.map((detail, i) => {
        const last = i === details.length - 1;
        return html`<span class="draft-family-word-group"
            >${mixed && i === 0 ? "(" : nothing}${detail}${last ? end : ","}</span
          >${last ? nothing : " "}`;
      });
      return html`<span>${dish}${choices}</span>`;
    }),
  );
}

export function draftFamilyHeader(view: DraftFamilyView): TemplateResult {
  const { family, indexes, expanded, selecting } = view;
  const index = indexes[0]!;
  const count = quantityText(sumDecimals(family.map(({ quantity }) => decimal(quantity))));
  const control = html`<button
    type="button"
    class=${selecting === undefined ? "draft-family-row draft-family-toggle" : "draft-family-row"}
    slot=${ifDefined(selecting === undefined ? undefined : `before-${index}`)}
    data-fold-draft-family
    data-draft-family=${index}
    data-draft-family-members=${indexes.join(",")}
    role=${ifDefined(selecting === undefined ? undefined : "checkbox")}
    aria-expanded=${ifDefined(selecting === undefined ? String(expanded) : undefined)}
    aria-checked=${ifDefined(selecting === undefined ? undefined : String(selecting.ticked))}
    ?disabled=${selecting?.disabled ?? (view.keepsOpen === true || !view.canToggle())}
    @click=${() => {
      if (selecting !== undefined) selecting.toggle();
      else if (view.keepsOpen !== true && view.canToggle()) view.toggle();
    }}
    @contextmenu=${preventTouchContextMenu}
  >
    ${selecting === undefined ? nothing : html`<span class="draft-family-tick">${draftSelectBox(selecting.ticked)}</span>`}
    ${rowQuantity(count, false)}
    <span class="row-text"
      ><span class="row-name">${lineProductName(family[0]!.product)}</span>
      ${
        selecting !== undefined && expanded
          ? html`<span class="draft-family-unfolded" data-draft-family-unfolded
              >${t("table.family_unfolded")}</span
            >`
          : portionSummary(family, index)
      }
    </span>
    <span class="row-price"
      >${formatMoney(sumDecimals(family.map((member) => draftLinePrice(member))), currentLocale())}</span
    >
    ${selecting === undefined && view.keepsOpen !== true ? html`<span class="draft-family-arrow" aria-hidden="true">${draftSplitChevron()}</span>` : nothing}
  </button>`;
  return selecting === undefined
    ? html`<div
        slot=${`before-${index}`}
        class="draft-family-controls"
        data-draft-family-latest=${view.lastAddedIndex ?? nothing}
        ?data-plain=${view.plain}
        ?data-draft-dragging=${view.dragging && !expanded}
      >
        ${view.lead ?? nothing}${control}
      </div>`
    : control;
}

/** The arrow on a row of several, in `end-<n>`, that splits it into portions of one. */
export function draftSplitArrow(
  line: OrderLine,
  index: number,
  current: () => boolean,
  onSplit: () => void,
): TemplateResult | typeof nothing {
  if (!splitsIntoPortions(line)) return nothing;
  return html`<button
    type="button"
    slot=${`end-${index}`}
    class="draft-row-split"
    data-split-draft-line=${index}
    aria-label=${`${t("table.split_group_line")} · ${lineProductName(line.product)}`}
    ?disabled=${!current()}
    @click=${() => {
      if (current()) onSplit();
    }}
  >
    ${draftSplitChevron()}
  </button>`;
}

/** Splits the line into portions of one, unless the store refuses changes or it cannot split. */
export function splitDraftLine(store: WorkingOrderStore, line: OrderLine): void {
  const index = store.lines.indexOf(line);
  if (index < 0 || store.sending || store.editsLocked || !splitsIntoPortions(line)) return;
  store.splitLine(index);
}
