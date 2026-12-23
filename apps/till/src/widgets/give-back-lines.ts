import type { BillPaymentView, RefundDestination } from "../api/payments-api.js";
import { codeMessage } from "../i18n/codes.js";
import { html, nothing, type TemplateResult } from "lit";
import {
  centsToDecimal,
  compareDecimal,
  decimal,
  formatMoney,
  subtractDecimal,
} from "@waitron/shared";
import { groupError, type WtDialog } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dish-pick-row.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-stepper.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type {
  GiveBackAllocation,
  GiveBackAvailability,
  GiveBackLine,
  GiveBackPurpose,
  GiveBackView,
} from "../api/give-back-types.js";
import { refundsCancellationFirst, startOf } from "./give-back-draft.js";
import { lineName } from "../screens/till-ticket-view.js";
import { dishQuantityText, unservedDishText } from "./dish-format.js";

const positive = (value: string) => compareDecimal(decimal(value), decimal("0")) > 0;

/** A cancelled dish's state: money still owed, money a card refund still waits on, or all back. */
function cancelledLabel(line: GiveBackLine): string {
  if (line.cancelled === null) return "";
  if (positive(line.cancelled.owed)) return t("give_back.cancelled_owed");
  return t(
    positive(line.cancelled.waiting) ? "give_back.cancelled_waiting" : "give_back.cancelled_back",
  );
}

export interface DishLinesOptions {
  dishError?: string;
  namesLocale: string;
  ticked: readonly string[];
  portionCounts: Readonly<Record<string, number>>;
  allocation?: GiveBackAllocation;
  onPortions: (line: GiveBackLine, count: number) => void;
  onTick: (line: GiveBackLine, checked: boolean) => void;
  reasonText: (reason: NonNullable<GiveBackLine["reason"]>) => string;
}

/** A dish's "Which dishes?": each dish to tick, its priced extras under it, a dish given free
 * shown but never ticked. */
export function dishLines(view: GiveBackView, options: DishLinesOptions) {
  const dishText = (line: GiveBackLine) =>
    `${unservedDishText({
      dishName: lineName(line.descriptions, options.namesLocale),
      quantity: line.quantity,
    })} · ${formatMoney(line.gross, currentLocale())}`;
  const extrasOf = (dish: GiveBackLine) =>
    view.lines
      .filter((extra) => extra.partOf === dish.id)
      .map((extra) => html`<p slot="details" data-extra-of=${dish.id}>${dishText(extra)}</p>`);
  const cancelFirst = refundsCancellationFirst(view.lines, options.ticked);
  return html`<fieldset ${groupError(options.dishError ? "dishes-error" : undefined)}>
    <legend>
      <span data-which>${t("give_back.which")}</span
      ><span class="required" aria-hidden="true">*</span>
    </legend>
    <p class="muted">${t(cancelFirst ? "give_back.cancel_first" : "give_back.use_cancel")}</p>
    <div class="lines">
      ${view.lines
        .filter(
          (line) => line.partOf === null && (line.credited === undefined || positive(line.left)),
        )
        .map((line) => {
          const label = lineName(line.descriptions, options.namesLocale);
          const credited = line.credited;
          const cancellation = cancelledLabel(line);
          const discount =
            credited === undefined
              ? ""
              : fill(t("give_back.credited"), { amount: formatMoney(credited, currentLocale()) });
          const description = line.givenFree ? t("give_back.given_free") : cancellation || discount;
          const checked = options.ticked.includes(line.id);
          const count = cancelFirst ? undefined : options.portionCounts[line.id];
          const amounts = line.portionAmounts;
          const partial =
            checked && count !== undefined && amounts !== undefined && count < amounts.length;
          const quoted = options.allocation?.[line.id]?.cents;
          const refund = !checked
            ? undefined
            : quoted !== undefined
              ? centsToDecimal(quoted)
              : count === undefined
                ? undefined
                : startOf(line, count);
          const shown =
            amounts === undefined
              ? credited === undefined
                ? line.gross
                : line.left
              : startOf(line, amounts.length);
          const showRefund =
            refund !== undefined && (refund !== shown || (amounts?.length ?? 0) > 1);
          return html`<wt-dish-pick-row
            name="dish"
            data-line=${line.givenFree ? nothing : line.id}
            data-free=${line.givenFree ? line.id : nothing}
            .label=${dishQuantityText(label, line.quantity)}
            .amount=${formatMoney(shown, currentLocale())}
            .description=${description}
            .displayOnly=${line.givenFree}
            .checked=${checked}
            .indeterminate=${partial}
            .disabled=${line.givenFree || !line.available}
            .portionLabel=${
              showRefund
                ? t(
                    positive(line.cancelled?.owed ?? "0.00")
                      ? "give_back.refunding_portions"
                      : "give_back.discount",
                  )
                : ""
            }
            .portionAmount=${showRefund ? formatMoney(refund, currentLocale()) : ""}
            @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
              event.stopPropagation();
              options.onTick(line, !partial && event.detail.checked);
            }}
          >
            ${
              line.optionLabels?.length
                ? html`<p slot="details" class="muted">${line.optionLabels.join(" · ")}</p>`
                : nothing
            }
            ${cancellation && discount ? html`<p slot="details" class="muted">${discount}</p>` : nothing}
            ${extrasOf(line)}
            ${
              !checked || count === undefined || amounts === undefined || amounts.length < 2
                ? nothing
                : html`<wt-stepper
                    slot="stepper"
                    variant="portion"
                    .label=${label}
                    .value=${count}
                    .min=${1}
                    .max=${amounts.length}
                    .formatCount=${(value: number, max: number) => fill(t("give_back.portion_count"), { count: String(value), total: String(max) })}
                    .decreaseLabel=${(name: string) => fill(t("action.decrease"), { label: name })}
                    .increaseLabel=${(name: string) => fill(t("action.increase"), { label: name })}
                    @wt-change=${(event: CustomEvent<{ value: number }>) => {
                      event.stopPropagation();
                      options.onPortions(line, event.detail.value);
                    }}
                  ></wt-stepper>`
            }
            ${
              !line.givenFree && !line.available && line.reason !== null
                ? html`<p slot="details" data-line-reason=${line.id}>
                    ${options.reasonText(line.reason)}
                  </p>`
                : nothing
            }
          </wt-dish-pick-row>`;
        })}
    </div>
    ${options.dishError ? html`<p class="error" id="dishes-error">${options.dishError}</p>` : nothing}
  </fieldset>`;
}

export interface RefundWayRow {
  id: string;
  name: string;
  detail: string;
  most: string;
  reason?: string;
  choose: () => void;
}

export function wayLines(
  rows: readonly RefundWayRow[],
  chosen: string,
  { label = t("give_back.how"), busy = false }: { label?: string; busy?: boolean } = {},
) {
  if (rows.length === 1 && !rows[0]!.reason)
    return html`<p data-way=${rows[0]!.id}>${rows[0]!.name}</p>`;
  return html`<fieldset class="choice" data-how aria-label=${label}>
    ${rows.map(
      (row) =>
        html`<wt-choice-tile
            check-position="hidden"
            data-way=${row.id}
            .label=${row.name}
            .hint=${fill(t("give_back.method_limit"), { amount: formatMoney(row.most, currentLocale()) })}
            .selected=${row.id === chosen}
            ?disabled=${busy || !!row.reason}
            @click=${() => {
              if (!busy && !row.reason) row.choose();
            }}
            ><span slot="detail">${row.detail}</span></wt-choice-tile
          >
          ${row.reason ? html`<p class="reason" data-way-reason=${row.id}>${row.reason}</p>` : nothing}`,
    )}
  </fieldset>`;
}

/** One answer to "What is it for?"; why it must wait is the step's red line. */
export function billExtraRow(
  bill: NonNullable<GiveBackView["billExtra"]>,
  refund: (id: string, excess: string) => void,
) {
  const total = formatMoney(bill.overpaid, currentLocale());
  const extra = subtractDecimal(decimal(bill.overpaid), decimal(bill.held));
  const hint =
    positive(bill.held) && positive(extra)
      ? fill(t("give_back.day_close"), {
          total,
          held: formatMoney(bill.held, currentLocale()),
          extra: formatMoney(extra, currentLocale()),
        })
      : fill(t("give_back.extra_hint"), { amount: total });
  return choiceRow(
    "extra",
    hint,
    { available: bill.destinations.some((d) => d.available), reason: null },
    () => refund(bill.workingOrderId, bill.overpaid),
  );
}

export function choiceRow(
  purpose: GiveBackPurpose,
  hint: string,
  { available }: GiveBackAvailability,
  onChoose: () => void,
) {
  return html`<wt-choice-tile
    data-choice=${purpose}
    check-position="none"
    .label=${t(`give_back.${purpose}`)}
    ?disabled=${!available}
    @click=${() => {
      if (available) onChoose();
    }}
    ><p slot="detail">${hint}</p>
  </wt-choice-tile>`;
}

/** A step replaces the control that was pressed, so the new step's first control takes focus;
 * a press whose answer was lost, its Send again. */
export async function focusFirstControl(root: ShadowRoot): Promise<void> {
  await root.querySelector<WtDialog>("wt-dialog")?.updateComplete;
  const control =
    root.querySelector<HTMLElement>("[data-send-again]:not([disabled]), [data-outcome]") ??
    root.querySelector<HTMLElement>(
      ".body :is(wt-choice-tile, wt-dish-pick-row, wt-switch, wt-price-input, wt-button):not([disabled]), [data-next]:not([disabled]), [data-check-pending]:not([disabled])",
    );
  if (control?.localName === "wt-choice-tile") {
    await (control as HTMLElementTagNameMap["wt-choice-tile"]).updateComplete;
    control.shadowRoot?.querySelector("button")?.focus();
  } else control?.focus();
}

/** A direct footer row hands its refusal to the dialog, above the refund notes. */
export function refundFooter(actions: TemplateResult): TemplateResult {
  return html`<div
    slot="footer"
    style="width: 100%; --wt-form-message-margin: 0 0 var(--wt-space-3)"
  >
    ${actions}
  </div>`;
}

export function refundMethodName(cash: boolean, last4?: string | null) {
  if (cash) return t("tender.cash");
  return last4 ? fill(t("bill_refund.card_digits"), { last4 }) : t("tender.card");
}

export function refundMaximum(maximum: string, requested?: string | null) {
  return requested && compareDecimal(decimal(requested), decimal(maximum)) < 0
    ? requested
    : maximum;
}

export function refundChoices(
  offers: readonly RefundDestination[],
  payments: readonly BillPaymentView[],
  chosen: string,
  busy: boolean,
  choose: (offer: RefundDestination) => void,
  requested?: string | null,
) {
  const rows = offers.map((offer) => {
    const cash = offer.method === "cash";
    const payment = payments.find((p) => p.id === offer.paymentId);
    return {
      id: cash ? "cash" : offer.paymentId!,
      name: refundMethodName(cash, payment?.cardLast4),
      detail: t(
        cash
          ? "give_back.way_cash"
          : payment?.entry === "manual"
            ? "give_back.way_terminal"
            : "give_back.way_reader",
      ),
      most: refundMaximum(offer.maximum, requested),
      reason: offer.available ? undefined : codeMessage(offer.reason?.code ?? ""),
      choose: () => choose(offer),
    };
  });
  return wayLines(rows, chosen, { busy });
}
