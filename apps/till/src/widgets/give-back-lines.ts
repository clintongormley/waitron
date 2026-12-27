import type { BillPaymentView, RefundDestination } from "../api/payments-api.js";
import { codeMessage } from "../i18n/codes.js";
import { html, nothing, type TemplateResult } from "lit";
import { centsToDecimal, decimal, formatMoney, subtractDecimal } from "@waitron/shared";
import {
  refundChoices as sharedChoices,
  refundMethodName as methodName,
  groupError,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-dish-pick-row.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-stepper.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type {
  GiveBackAllocation,
  GiveBackAvailability,
  GiveBackLine,
  GiveBackOutcome,
  GiveBackPurpose,
  GiveBackView,
  GiveBackWay,
} from "../api/give-back-types.js";
import { OUTSIDE_WAITRON, positive, refundsCancellationFirst, startOf } from "./give-back-draft.js";
import { sumOf, type GivenBack } from "./give-back-result.js";
import type { Done } from "./give-back-steps.js";
import { lineName } from "../screens/till-ticket-view.js";
import { dishQuantityText } from "./dish-format.js";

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
    `${dishQuantityText(
      lineName(line.descriptions, options.namesLocale),
      line.quantity,
      line,
    )} · ${formatMoney(line.gross, currentLocale())}`;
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
            .label=${dishQuantityText(label, line.quantity, line)}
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

export function billExtraRow(
  bill: NonNullable<GiveBackView["billExtra"]>,
  refund: (id: string, excess: string) => void,
) {
  const total = formatMoney(bill.overpaid, currentLocale());
  const extra = subtractDecimal(decimal(bill.overpaid), decimal(bill.held));
  const detail =
    positive(bill.held) && positive(extra)
      ? fill(t("give_back.day_close"), {
          total,
          held: formatMoney(bill.held, currentLocale()),
          extra: formatMoney(extra, currentLocale()),
        })
      : "";
  return choiceRow(
    "extra",
    detail ? "" : total,
    { available: bill.destinations.some((d) => d.available), reason: null },
    () => refund(bill.workingOrderId, bill.overpaid),
    detail,
  );
}

export function choiceRow(
  purpose: GiveBackPurpose,
  hint: string,
  { available }: GiveBackAvailability,
  onChoose: () => void,
  detail = "",
) {
  return html`<wt-choice-tile
    data-choice=${purpose}
    check-position="none"
    .label=${t(`give_back.${purpose}`)}
    .hint=${hint}
    ?disabled=${!available}
    @click=${() => {
      if (available) onChoose();
    }}
    >${detail ? html`<p slot="detail">${detail}</p>` : nothing}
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

/** How `way` gives money back; any way but the two named is a card's tender id. */
export const wayMethod = (way: string): RefundDestination["method"] =>
  way === "cash" || way === OUTSIDE_WAITRON ? way : "card";

export function refundMethodName(method: RefundDestination["method"], last4?: string | null) {
  return methodName(currentLocale(), method, last4);
}

export { refundMaximum } from "@waitron/ui";

export function refundChoices(
  offers: readonly RefundDestination[],
  payments: readonly BillPaymentView[],
  chosen: string,
  busy: boolean,
  choose: (offer: RefundDestination) => void,
  requested?: string | null,
  afterCash?: TemplateResult,
) {
  return sharedChoices(offers, payments, {
    locale: currentLocale(),
    chosen,
    busy,
    choose,
    requested,
    afterCash: chosen === "cash" ? afterCash : undefined,
    reason: codeMessage,
  });
}

export const refundCardDigits = (last4: string | null | undefined): string =>
  last4 ? `··${last4}` : "";

/** A payment as "Payment to refund" names it. */
export const wayName = (way: Pick<GiveBackWay, "way" | "manual" | "last4">): string =>
  way.way === OUTSIDE_WAITRON
    ? refundMethodName(OUTSIDE_WAITRON)
    : way.way === "cash"
      ? t("give_back.method_cash")
      : way.manual
        ? t("give_back.method_terminal")
        : [t("give_back.method_card"), refundCardDigits(way.last4)].filter(Boolean).join(" ");

export const endedUnfiled = (part: GiveBackOutcome["parts"][number]) =>
  part.kind === "correction" && part.state === "failed";

/** The parts whose `amount` is what went back. */
export const partsDone = ({ parts }: GiveBackOutcome) =>
  parts.filter((part) => part.state === "completed" || endedUnfiled(part));

export const partsBack = (outcome: GiveBackOutcome) =>
  sumOf(partsDone(outcome).map((part) => part.amount));

export const givenSoFar = ({ outcome, before = "0.00" }: Done) =>
  sumOf([before, partsBack(outcome)]);

/** What a press gave back and how, with what earlier sends of the same refund gave: a rest goes to
 * the payment its first part went to. */
export function givenBack(step: Done, way: GiveBackWay | undefined): GivenBack[] {
  const method = wayMethod(step.way);
  const cash = method === "cash";
  // Another press may have finished a cash press's correction, and the answer does not say how.
  const elsewhere = partsDone(step.outcome)
    .filter((part) => cash && part.kind === "correction")
    .map((part) => subtractDecimal(decimal(part.amount), decimal(part.cashGiven ?? "0.00")));
  const given: GivenBack[] = [
    {
      amount: subtractDecimal(decimal(givenSoFar(step)), decimal(sumOf(elsewhere))),
      way: method === "card" && way?.manual ? "terminal" : method,
      card: method !== "card" || way?.manual ? "" : refundCardDigits(way?.last4),
    },
    { amount: sumOf(elsewhere), way: null },
  ];
  return given.filter(({ amount }) => positive(amount));
}
