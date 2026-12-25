import { html, nothing, type TemplateResult } from "lit";
import { currentContentLanguages } from "@waitron/ui";
import { formatMoney, subtractDecimal } from "@waitron/shared";
import type { TabLine } from "../api/kitchen-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { dishGross, extraGross, lineGross, quantityLabel } from "../state/order-line.js";
import type { OrderLine, SelectedExtra } from "../state/working-order.js";
import { dishTotal, extraTotal } from "./basket-listed-lines.js";
import {
  discountsUnder,
  type BillDiscountsView,
  type dishAndExtraLineIds,
} from "./bill-discount-row.js";
import { extraNutrition } from "./diet-badges.js";
import { draftDishText } from "./dish-format.js";
import { lineMarks, notOfferedMarker, orderExtraLabel, type PickedExtra } from "./draft-row.js";
import { renderLineExtrasEditor } from "./line-extras-editor.js";
import type { StagedRemoval } from "./modifier-picker.js";
import { soldByTheUnit } from "./product-name.js";
import type { CoursePrice } from "../state/table-set-menu-bill.js";
import { coursePriceText, setMenuTag } from "./set-menu-presentation.js";

type Markup = TemplateResult | typeof nothing;

interface DishRow {
  line: OrderLine;
  index: number;
  heading: Markup;
  listed: TabLine | undefined;
  sent: boolean;
  counterSent: boolean;
  ended: boolean;
  coursePrice?: CoursePrice;
  setMenuPrice: string | undefined;
  ungroupedSetMenuPrice: () => string | undefined;
  name: string;
  nutrition: Markup;
  answers: string[];
  extraOwnNutrition: (extra: SelectedExtra) => Parameters<typeof extraNutrition>[0] | undefined;
  savedExtraLabel: (extra: PickedExtra) => string | undefined;
  listExtra: (extra: SelectedExtra) => TabLine | undefined;
  discounts: BillDiscountsView | null;
  discountIds: ReturnType<typeof dishAndExtraLineIds>;
  cancel?: TemplateResult;
  /** The Cancel sheet is open for this row's dish. */
  cancelling: boolean;
  lineActions?: () => Markup;
  extraActions?: (extra: SelectedExtra, place: string, listed: TabLine) => Markup;
  makeAtLabel: string | undefined;
  lineDetails: boolean;
  editing: boolean;
  readOnly: boolean;
  lineReadOnly: boolean;
  allowPickRemoval: boolean;
  editsLocked: boolean;
  rowBlocked: boolean;
  counterRound: boolean;
  quantityBlocked: boolean;
  canSelectProduct: () => boolean;
  onPointerDown: (event: PointerEvent) => void;
  onContextMenu: (event: PointerEvent) => void;
  onDoubleClick: (event: MouseEvent) => void;
  onOpenDetails: () => void;
  onToggleEditor: () => void;
  onStageRemoval: (removal: StagedRemoval) => void;
  onRemove: () => void;
  onMakeAt: () => void;
  onNoteChange: (note: string) => void;
  onSetQuantity: (quantity: string) => void;
}

export function removeDish(
  name: string,
  onRemove: () => void,
  disabled = false,
  cancel?: { line?: string; extra?: string; ids: string[] },
) {
  return html`<wt-button
    class="remove"
    ?disabled=${disabled}
    variant="ghost"
    size="md"
    data-cancel-line=${cancel?.line ?? nothing}
    data-cancel-extra=${cancel?.extra ?? nothing}
    data-cancel-dish=${cancel?.ids.join(" ") ?? nothing}
    aria-label=${cancel ? `${t("table.cancel_line")} · ${name}` : `${t("action.remove")} ${name}`}
    @click=${onRemove}
  >
    <span aria-hidden="true">×</span>
  </wt-button>`;
}

function menuDishTotal(line: OrderLine, price: CoursePrice) {
  const extras = subtractDecimal(lineGross(line), dishGross(line));
  const amount = subtractDecimal(price.amount, extras);
  return html`<span class="line-total" ?data-in-menu=${price.covered && Number(amount) === 0}
    >${coursePriceText({ ...price, amount })}</span
  >`;
}

export function renderBasketDishRow(row: DishRow) {
  const {
    line,
    index,
    heading,
    listed,
    sent,
    counterSent,
    ended,
    setMenuPrice,
    ungroupedSetMenuPrice,
    name,
    nutrition,
    answers,
    extraOwnNutrition,
    savedExtraLabel,
    listExtra,
    discounts,
    discountIds,
    cancel,
    lineActions,
    extraActions,
    makeAtLabel,
    lineDetails,
    editing,
    readOnly,
    lineReadOnly,
    allowPickRemoval,
    editsLocked,
    rowBlocked,
    onPointerDown,
    onContextMenu,
    onDoubleClick,
    onOpenDetails,
    onToggleEditor,
    onStageRemoval,
    onRemove,
    onMakeAt,
  } = row;
  const fixed =
    readOnly ||
    (row.counterRound && (sent || counterSent)) ||
    line.setMenuId !== undefined ||
    (!soldByTheUnit(line.product) && (!lineDetails || sent || counterSent));
  return html`
    ${heading}<slot name=${`before-${index}`}></slot>
    <div
      class=${ended ? "entry period-ended-entry" : "entry"}
      part=${counterSent ? "entry sent-entry" : "entry"}
      ?data-cancelling=${row.cancelling}
    >
      <div class="entry-body">
        <div
          class="line"
          @pointerdown=${onPointerDown}
          @contextmenu=${onContextMenu}
          @dblclick=${onDoubleClick}
        >
          <span class="name" part="name"
            ><slot name=${`lead-${index}`}
              ><span class="product-name" lang=${currentContentLanguages().defaultLanguage}
                >${fixed ? draftDishText(name, line) : name}</span
              ></slot
            >${row.coursePrice ? nothing : setMenuTag(setMenuPrice)}${nutrition}${lineMarks(line)}</span
          >
          ${fixed ? nothing : quantityCell(row)}
          ${row.coursePrice ? menuDishTotal(line, row.coursePrice) : dishTotal(line, listed, line.setMenuId === undefined ? undefined : (setMenuPrice ?? ungroupedSetMenuPrice() ?? "0.00"))}
          ${
            lineDetails
              ? html`<wt-button
                  variant="ghost"
                  size="md"
                  data-line-detail=${index}
                  aria-label=${`${t("line.options.button")} · ${name}`}
                  ?disabled=${rowBlocked}
                  @click=${onOpenDetails}
                  ><span aria-hidden="true">ⓘ</span></wt-button
                >`
              : html`<wt-button
                  class="note-toggle"
                  variant="ghost"
                  size="md"
                  data-test=${`line-note-button-${index}`}
                  aria-expanded=${editing}
                  aria-label=${`${t("line.note.button")} ${name}`}
                  @click=${onToggleEditor}
                >
                  ${t("line.note.button")}
                </wt-button>`
          }
          ${
            cancel ??
            (sent || readOnly || editsLocked
              ? html`<wt-button class="remove-gap" variant="ghost" size="md" inert
                  ><span aria-hidden="true">×</span></wt-button
                >`
              : removeDish(name, onRemove, row.counterRound && rowBlocked))
          }
        </div>
        ${discountsUnder(discounts, discountIds.dish, sent, discountIds.unclaimed)}
        ${
          makeAtLabel !== undefined
            ? html`<div class="line-actions">
                <wt-button size="sm" variant="ghost" data-make-at=${index} @click=${onMakeAt}
                  >${makeAtLabel}</wt-button
                >
              </div>`
            : nothing
        }
        ${
          // Each row's actions sit straight under it, so a dish's are not read as its extra's.
          lineActions?.() ?? nothing
        }
        ${extrasRow(row)} ${extrasEditor(row)}
        ${(line.extras ?? []).map(
          // A pick's allergens and diet sit beside the dish's rows, never folded into them.
          (extra, i) => {
            const own = extraOwnNutrition(extra);
            const listedExtra = listExtra(extra);
            return html`
              <div class="option">
                <span class="name">${savedExtraLabel(extra) ?? orderExtraLabel(line, extra)}</span>
                ${extraTotal(line, extra, listedExtra)}
                ${
                  lineDetails && allowPickRemoval && !lineReadOnly
                    ? html`<wt-button
                        data-remove-extra=${`${extra.listId}/${extra.productId}`}
                        variant="ghost"
                        aria-label=${`${t("action.remove")} ${extra.name}`}
                        @click=${() => onStageRemoval({ listId: extra.listId, productId: extra.productId })}
                        >×</wt-button
                      >`
                    : nothing
                }
                ${
                  listedExtra === undefined
                    ? nothing
                    : (extraActions?.(extra, `${index}-${i}`, listedExtra) ?? nothing)
                }
              </div>
              ${own ? extraNutrition(own, `option-allergens-${index}-${i}`, `option-diet-${index}-${i}`) : nothing}
              ${discountsUnder(discounts, discountIds.extras[i] ?? [], sent)}
            `;
          },
        )}
        ${(line.notOfferedExtras ?? []).map(
          (extra, i) => html`
            <div class="option">
              <span class="name"
                >${savedExtraLabel(extra) ?? orderExtraLabel(line, extra)}${notOfferedMarker()}</span
              >
              <span class="option-total"
                >${formatMoney(extraGross(line, extra), currentLocale())}</span
              >
            </div>
            ${discountsUnder(discounts, discountIds.extras[(line.extras?.length ?? 0) + i] ?? [], sent)}
          `,
        )}
        ${answers.map((answer) => html`<div class="option modifier-answer"><span class="name">${answer}</span></div>`)}
        <div class="line-after"><slot name=${`after-${index}`}></slot></div>
      </div>
      <slot class="entry-end" name=${`end-${index}`}></slot>
    </div>
  `;
}

function extrasRow({
  line,
  index,
  lineDetails,
  lineReadOnly,
  onOpenDetails,
  onStageRemoval,
}: DishRow) {
  if (line.note === undefined) return nothing;
  return html`
    <div class="line-extras" data-test=${`line-extras-${index}`}>
      ${
        lineDetails
          ? html`<wt-button class="line-extras-note" variant="ghost" @click=${onOpenDetails}
                >${line.note}</wt-button
              >
              ${
                !lineReadOnly
                  ? html`<wt-button
                      data-remove-note
                      variant="ghost"
                      aria-label=${`${t("action.remove")} ${t("line.note.kitchen")}`}
                      @click=${() => onStageRemoval("note")}
                      >×</wt-button
                    >`
                  : nothing
              } `
          : html`<span class="line-extras-note"
              ><span class="line-extras-label">${t("line.note.kitchen")}:</span> ${line.note}</span
            >`
      }
    </div>
  `;
}

function extrasEditor({ line, editing, onNoteChange }: DishRow) {
  if (!editing) return nothing;
  return html`
    <div class="line-extras-editor">
      ${renderLineExtrasEditor({
        note: line.note ?? "",
        onNoteChange: onNoteChange,
      })}
    </div>
  `;
}

/** `−` is disabled at 1: removing a line is the × control's job, never the stepper's. A dish the
 * kitchen has has no `−`: less of it leaves only through Cancel. */
function quantityCell({
  line,
  sent,
  counterSent,
  rowBlocked,
  quantityBlocked,
  canSelectProduct,
  name,
  onOpenDetails,
  onSetQuantity,
}: DishRow) {
  if (!soldByTheUnit(line.product)) {
    const amount = quantityLabel(line);
    return html`<wt-button
      class="qty"
      data-edit-amount
      variant="ghost"
      size="sm"
      aria-label=${`${amount} · ${t("line.options.button")} · ${name}`}
      ?disabled=${rowBlocked}
      @click=${onOpenDetails}
      >${amount}</wt-button
    >`;
  }
  const count = Number(line.quantity);
  return html`
    <span class="qty stepper">
      ${
        sent || counterSent
          ? html`<wt-button class="step-gap" variant="ghost" size="sm" inert
              ><span aria-hidden="true">−</span></wt-button
            >`
          : html`<wt-button
              class="step step-dec"
              variant="ghost"
              size="sm"
              aria-label=${`${t("basket.decrease")} ${name}`}
              ?disabled=${count <= 1 || quantityBlocked}
              @click=${() => onSetQuantity(String(count - 1))}
            >
              <span aria-hidden="true">−</span>
            </wt-button>`
      }
      <span class="count">${line.quantity}</span>
      <wt-button
        class="step step-inc"
        ?disabled=${quantityBlocked || !canSelectProduct()}
        variant="ghost"
        size="sm"
        aria-label=${`${t("basket.increase")} ${name}`}
        @click=${() => onSetQuantity(String(count + 1))}
      >
        <span aria-hidden="true">+</span>
      </wt-button>
    </span>
  `;
}
