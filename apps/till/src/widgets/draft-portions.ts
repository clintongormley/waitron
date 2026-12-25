import { draftSelectBox } from "./row-selection.js";
import { decimal, sumDecimals } from "@waitron/shared";
import { preventTouchContextMenu } from "@waitron/ui";
import { type TemplateResult, html, nothing } from "lit";
import { ifDefined } from "lit/directives/if-defined.js";
import { together, type CoursePrice } from "../state/table-set-menu-bill.js";
import { coursePriceText } from "./set-menu-presentation.js";
import { t } from "../i18n/t.js";
import { draftLinePrice } from "../state/draft-layout.js";
import { draftPortionKey } from "../state/draft-lines.js";
import { takesExtras } from "../state/order-line.js";
import { portionGroups } from "../state/portion-groups.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { dishQuantityText } from "./dish-format.js";
import {
  draftPortionMore,
  draftSplitChevron,
  offeredExtraNutrition,
  orderExtraLabel,
} from "./draft-row.js";
import { extraNutrition } from "./diet-badges.js";
import { rowAmount } from "./row-text.js";
import { lineProductName } from "./product-name.js";

/** A group's indexes are display-only. The first member gives the group its place in the section. */
export function groupDraftPortions(
  store: WorkingOrderStore,
  indexes: readonly number[],
  marked: (line: OrderLine) => boolean,
): number[][] {
  const candidates = indexes.map((index, position) => {
    const line = store.lines[index]!;
    const split = line.noMerge === true;
    const key =
      line.workingOrderLineId !== undefined ||
      line.placementReview?.before !== undefined ||
      marked(line) ||
      (split && Number(line.quantity) !== 1)
        ? null
        : draftPortionKey(line);
    return { index, position, split, key };
  });
  const splitKeys = new Set(candidates.filter(({ split }) => split).map(({ key }) => key));
  return portionGroups(
    candidates,
    ({ key }) => (splitKeys.has(key) ? key : null),
    ({ position }) => position,
  ).map((group) => group.map(({ index }) => index));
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

export function counterPortionIndexes(
  lines: readonly OrderLine[],
  keys: ReadonlyMap<number, string>,
) {
  const indexes = lines.map((_, index) => index);
  return keys.size === 0
    ? indexes
    : portionGroups(
        indexes,
        (index) => keys.get(index) ?? null,
        (index) => index,
      ).flat();
}

interface DraftFamilyView {
  coursePrices?: ReadonlyMap<OrderLine, CoursePrice>;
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
  sheet?: { open: () => void; wrap: (opener: TemplateResult) => TemplateResult };
}

/** A group's grip, tick and disclosure all name the same draft lines. */
export function familyLines(store: WorkingOrderStore, control: HTMLElement): OrderLine[] {
  return (control.dataset.draftFamilyMembers ?? "").split(",").flatMap((key) => {
    const line = key === "" ? undefined : store.lines[Number(key)];
    return line === undefined ? [] : [line];
  });
}

function portionSummary(line: OrderLine, index: number, labelNote: boolean) {
  const extras = (line.extras ?? []).map((extra, i) => {
    const own = offeredExtraNutrition(line, extra);
    const id = `family-${index}-${i}`;
    return html`<span
      >${orderExtraLabel(line, extra)}${own === undefined ? nothing : extraNutrition(own, `${id}-allergens`, `${id}-diet`)}</span
    >`;
  });
  return draftPortionMore(line, extras, labelNote);
}

export function draftFamilyHeader(view: DraftFamilyView): TemplateResult {
  const { family, indexes, expanded, selecting, sheet } = view;
  const index = indexes[0]!;
  const name = lineProductName(family[0]!.product);
  const price = together(
    family.map(
      (member) =>
        view.coursePrices?.get(member) ?? { amount: draftLinePrice(member), covered: false },
    ),
  );
  const label = dishQuantityText(
    name,
    sumDecimals(family.map(({ quantity }) => decimal(quantity))),
  );
  const control = html`<button
    type="button"
    class=${selecting === undefined ? "draft-family-row draft-family-toggle" : "draft-family-row"}
    slot=${ifDefined(sheet ? "opener" : selecting === undefined ? undefined : `before-${index}`)}
    ?data-fold-draft-family=${sheet === undefined}
    data-draft-family=${index}
    data-draft-family-members=${indexes.join(",")}
    role=${ifDefined(selecting === undefined ? undefined : "checkbox")}
    aria-expanded=${ifDefined(selecting === undefined && sheet === undefined ? String(expanded) : undefined)}
    aria-checked=${ifDefined(selecting === undefined ? undefined : String(selecting.ticked))}
    ?disabled=${selecting?.disabled ?? (view.keepsOpen === true || !view.canToggle())}
    @click=${() => {
      if (selecting !== undefined) selecting.toggle();
      else if (sheet !== undefined) sheet.open();
      else if (view.keepsOpen !== true && view.canToggle()) view.toggle();
    }}
    @contextmenu=${preventTouchContextMenu}
  >
    ${selecting === undefined ? nothing : html`<span class="draft-family-tick">${draftSelectBox(selecting.ticked)}</span>`}
    <span class="row-text"
      ><span class="row-name">${name}${rowAmount(name, label)}</span>
      ${
        selecting !== undefined && expanded
          ? html`<span class="draft-family-unfolded" data-draft-family-unfolded
              >${t("table.family_unfolded")}</span
            >`
          : portionSummary(family[0]!, index, view.plain === true)
      }
    </span>
    <span class="row-price" ?data-in-menu=${price.covered && Number(price.amount) === 0}
      >${coursePriceText(price)}</span
    >
    ${selecting === undefined && sheet === undefined && view.keepsOpen !== true ? html`<span class="draft-family-arrow" aria-hidden="true">${draftSplitChevron()}</span>` : nothing}
  </button>`;
  return selecting === undefined
    ? html`<div
        slot=${`before-${index}`}
        class="draft-family-controls"
        data-draft-family-latest=${view.lastAddedIndex ?? nothing}
        ?data-plain=${view.plain}
        ?data-draft-dragging=${view.dragging && !expanded}
      >
        ${view.lead ?? nothing}${sheet?.wrap(control) ?? control}
        ${
          sheet === undefined
            ? nothing
            : html`<button
                class="draft-row-split draft-family-toggle"
                type="button"
                data-fold-draft-family
                aria-expanded=${expanded}
                aria-label=${`${t("table.split_group_line")} · ${name}`}
                ?disabled=${view.keepsOpen === true || !view.canToggle()}
                @click=${() => {
                  if (view.keepsOpen !== true && view.canToggle()) view.toggle();
                }}
              >
                ${view.keepsOpen ? nothing : draftSplitChevron()}
              </button>`
        }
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
