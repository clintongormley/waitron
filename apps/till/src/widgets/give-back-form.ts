import type { GiveBackSession } from "../state/give-back.js";
import type { Done, RefundDecision } from "./give-back-steps.js";
import { ref } from "lit/directives/ref.js";
import { EMPTY_REQUIRED, outsideNote, payerAmounts, wayLines } from "@waitron/ui";
import { html, nothing, type TemplateResult } from "lit";
import { compareDecimal, decimal, formatMoney, subtractDecimal } from "@waitron/shared";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import type {
  GiveBackPreview,
  GiveBackPurpose,
  GiveBackView,
  GiveBackWaitReason,
  GiveBackWay,
} from "../api/give-back-types.js";
import { currentLocale, elsewhereText, fill, t } from "../i18n/t.js";
import type { AdjustmentReason } from "../api/payments-api.js";
import type { ReceiptRefundStatus } from "./payment-taken.js";
import type { StringKey } from "../i18n/strings.js";
import { REASON_MAX, moneyPlus, typedMoney } from "../state/bill-payment.js";
import { money, sumOf, refusalLines, refundFoot, type RefundFoot } from "./give-back-result.js";
import { sentNow, recoveryLinkOf, recoveryText, type SendRefusal } from "./give-back-steps.js";
import {
  OUTSIDE_WAITRON,
  PURPOSES,
  positive,
  usable,
  type refundLimit,
  type Draft,
  type Field,
} from "./give-back-draft.js";
import {
  billExtraRow,
  choiceRow,
  dishLines,
  refundMaximum,
  refundMethodName,
  wayMethod,
  type DishLinesOptions,
} from "./give-back-lines.js";
import { helpBadge } from "./help-badge.js";
import { amountEntry } from "./till-amount-entry.js";
import { codeMessage } from "../i18n/codes.js";
import { noteWithWay } from "./bill-refund-ways.js";
import { cashPayoutRefusal, refundText } from "./refund-payout.js";
import { reasonPicker, type ReasonPicker } from "./reason-picker.js";
import { ignoreEarlyPress } from "./reason-steps.js";

export function refundPanel(
  heading: string,
  subtitle: string,
  backLabel: string,
  backName: string | null,
  body: TemplateResult,
  footer: TemplateResult | RefundFoot | undefined,
  busy: boolean,
  back: () => void,
  onKeyDown: (event: KeyboardEvent) => void,
  wrapBack: boolean,
  sideways: boolean,
) {
  const foot = footer !== undefined && "main" in footer ? footer : null;
  return html`<wt-full-screen-panel .bodyLabel=${heading} @keydown=${onKeyDown}>
    <wt-top-bar
      slot="header"
      .heading=${heading}
      .subtitle=${subtitle}
      wrap-heading
      keep-back
      ?data-wrap-back=${wrapBack}
      .backLabel=${backLabel}
      .backAccessibleLabel=${backName}
      .backDisabled=${busy}
      @wt-back=${(event: Event) => {
        event.stopPropagation();
        back();
      }}
    >
      <span slot="action" class="help-anchor">
        ${helpBadge("help.give_money_back", t("give_back.title"), {
          guide: "table-service.give-money-back",
        })}
      </span>
    </wt-top-bar>
    <div class="body">${body}</div>
    ${
      footer === undefined
        ? nothing
        : html`<wt-foot-button-bar
            slot="footer"
            layout=${foot !== null && sideways ? "row" : nothing}
            >${foot === null ? footer : refundFoot(foot, sideways)}</wt-foot-button-bar
          >`
    }
  </wt-full-screen-panel>`;
}

function tippedExtra(view: GiveBackView) {
  const tip = sumOf(view.ways.map((way) => way.tipLeft ?? "0.00"));
  if (!positive(tip)) return undefined;
  const overpaid = subtractDecimal(decimal(view.extraPaid), tip);
  const label = t("bill_pay.tip");
  const other = t("give_back.extra");
  const hint = money(tip);
  const first = [label, hint] as const;
  const detail = positive(overpaid) ? [first, [other, money(overpaid)] as const] : undefined;
  return { label, hint, detail, title: detail ? `${label} · ${other}` : label };
}

export type WaitingBill = (
  id: string | undefined,
  refresh: (result: RefundDecision | null) => Promise<unknown>,
  refundIds?: string[],
) => Promise<TemplateResult | undefined>;

/** What the refund is for. Check again, while a card refund waits, is pinned with any refusal. */
export function refundChoices(
  view: GiveBackView,
  bill: GiveBackView["billExtra"],
  options: {
    tipOnly: boolean;
    choose: (purpose: GiveBackPurpose) => void;
    refundBill: (id: string, excess: string) => void;
    waitText: (reason: GiveBackWaitReason) => string;
    billStatus?: ReceiptRefundStatus;
    waiting?: TemplateResult | undefined;
    pending: string;
    sent: SendRefusal | null;
    message: string;
    check: () => void;
    sending: boolean;
  },
): { body: TemplateResult; footer?: RefundFoot } {
  const { billStatus, sending } = options;
  const extra = bill || positive(view.extraPaid);
  const shown = PURPOSES.filter((purpose) => (purpose === "extra" ? extra : !options.tipOnly));
  if (!shown.length)
    return {
      body: html`<wt-form-actions .error=${codeMessage("give_back.changed")}></wt-form-actions>`,
    };
  const reasons = shown.map((purpose) => view.choices[purpose].reason);
  const tip = tippedExtra(view);
  const rows = shown.map((purpose) => {
    if (purpose === "extra" && bill) return billExtraRow(bill, options.refundBill);
    const parts = purpose === "extra" ? tip : undefined;
    const hint = parts?.hint ?? (purpose === "extra" ? money(view.extraPaid) : "");
    const choose = () => options.choose(purpose);
    return choiceRow(purpose, hint, view.choices[purpose], choose, parts?.detail, parts?.label);
  });
  const errors = refusalLines(
    billStatus?.error,
    options.message,
    reasons.map((r) =>
      r && !(options.waiting && !bill?.pending && r.code === "tender.refund_in_progress")
        ? options.waitText(r)
        : "",
    ),
  );
  const recovery = recoveryLinkOf(
    options.sent ?? reasons.find((r) => recoveryText(r ?? null)) ?? null,
  );
  const status = options.pending || billStatus?.said;
  const payers = payerAmounts(billStatus?.repaid ?? [], currentLocale());
  const pendingWays = view.ways.filter((way) => way.pending).length;
  const checkAgain =
    pendingWays + Number(!!view.billExtra?.pending) > Number(!!options.waiting)
      ? options.check
      : null;
  const reason = bill?.destinations.find((offer) => offer.reason)?.reason;
  const refusal =
    !bill?.pending && reason && !bill?.destinations.some((offer) => offer.available)
      ? (cashPayoutRefusal(reason.code) ?? codeMessage(reason.code))
      : "";
  const error = refusalLines(errors, refusal);
  const finished =
    billStatus?.said &&
    !extra &&
    !options.pending &&
    checkAgain === null &&
    shown.every((purpose) => !view.choices[purpose].available && !view.choices[purpose].reason);
  return {
    body: html`${status ? html`<p data-pending-status role="status">${status}</p>` : nothing}
    ${payers ? html`<p role="status" data-refund-payers>${payers}</p>` : nothing}
    ${
      finished
        ? nothing
        : html`<p class="heading" data-what-for>${t("give_back.what_for")}</p>
            <div>${rows}</div>`
    }
    ${bill && tip ? html`<p data-held-tip>${tip.label} <span>${tip.hint}</span></p>` : nothing}
    ${options.waiting ?? (bill?.pending ? html`<p role="status">${codeMessage("bill.refund_in_progress")}</p>` : nothing)}
    ${
      checkAgain === null
        ? html`<wt-form-actions .error=${error}>${recovery}</wt-form-actions>`
        : nothing
    }`,
    footer:
      checkAgain === null
        ? undefined
        : {
            error,
            recovery,
            main: html`<wt-button
              variant="primary"
              data-check-pending
              .loading=${sending}
              .disabled=${sending}
              @click=${checkAgain}
              >${t("give_back.check_again")}</wt-button
            >`,
          },
  };
}

type Limit = ReturnType<typeof refundLimit>;
export const amountLimitError = ({ amount, forDishes }: Limit): string =>
  fill(t(forDishes ? "give_back.dish_limit" : "bill_refund.amount_invalid"), {
    amount: money(amount),
  });

/** What is wrong with the form; no dish ticked is named only among its `details`. */
export function formErrors(
  purpose: GiveBackPurpose | null,
  draft: Draft,
  limit: Limit,
  reasons: readonly AdjustmentReason[] | null,
  details: boolean,
): Map<Field, string> {
  const errors = new Map<Field, string>();
  if (details && purpose === "dishes" && draft.lineIds.length === 0)
    errors.set("dishes", EMPTY_REQUIRED);
  const amount = typedMoney(draft.amount);
  if (
    amount === null ||
    !positive(amount) ||
    compareDecimal(decimal(amount), decimal(limit.amount)) > 0
  )
    errors.set(
      "amount",
      details && !draft.amount.trim() ? EMPTY_REQUIRED : amountLimitError(limit),
    );
  const reason = reasons?.find((row) => row.id === draft.reasonId);
  if (!reason) errors.set("reason", EMPTY_REQUIRED);
  else if (reason.noteRequired && draft.note.trim() === "") errors.set("note", EMPTY_REQUIRED);
  else if (reason.noteRequired && draft.note.trim().length > REASON_MAX)
    errors.set("note", t("bill_refund.reason_long"));
  return errors;
}

export function refundDetails(
  options: {
    purpose: GiveBackPurpose;
    view: GiveBackView;
    draft: Draft;
    /** Whether the amount was typed on since it was filled in: until then the first key replaces it. */
    fixed?: boolean;
    amountTyped: boolean;
    limit: string;
    reserveError: string;
    errors: ReadonlyMap<Field, string>;
    onAmount: (amount: string) => void;
    onEnter: () => void;
  } & Omit<DishLinesOptions, "ticked" | "portionCounts"> &
    Pick<
      ReasonPicker,
      "reasons" | "reasonsLoading" | "reasonsFailure" | "onReason" | "onNote" | "onRetry"
    >,
) {
  const { purpose, view, draft, errors } = options;
  const label = t(
    purpose === "extra" && !tippedExtra(view) ? "give_back.extra_amount" : "give_back.amount",
  );
  const amount = amountEntry({
    name: "amount",
    label,
    required: true,
    compact: true,
    value: draft.amount,
    reserveError: options.reserveError,
    padValue: options.amountTyped ? draft.amount : "",
    error: errors.get("amount") ?? "",
    change: (event) => {
      event.stopPropagation();
      options.onAmount(event.detail.value);
    },
    enter: options.onEnter,
  });
  return html`${
      purpose === "dishes"
        ? dishLines(view, {
            ...options,
            dishError: errors.get("dishes"),
            ticked: draft.lineIds,
            portionCounts: draft.portionCounts,
          })
        : nothing
    }
    <div class="amount-column">
      ${reasonPicker({
        ...options,
        every: true,
        boxed: true,
        reasonId: draft.reasonId,
        note: draft.note,
        disabled: false,
        reasonError: errors.get("reason") ?? "",
        noteError: errors.get("note") ?? "",
      })}
      ${options.fixed ? nothing : html`${amount.field} ${amount.pad}`}
      ${
        options.fixed || purpose === "dishes" || errors.has("amount")
          ? nothing
          : html`<p class="muted" data-up-to>
              ${fill(t(view.returned && purpose === "goodwill" ? "receipt_screen.refund_up_to" : "give_back.up_to"), { amount: options.limit })}
            </p>`
      }
    </div>`;
}

export function refundTip(
  purpose: GiveBackPurpose,
  way: GiveBackWay | undefined,
  checked: boolean,
  change: (checked: boolean) => void,
) {
  if (purpose === "extra" || way === undefined || !positive(way.extraLeft)) return nothing;
  const tip = way.tipLeft;
  const overpaid = subtractDecimal(decimal(way.extraLeft), decimal(tip ?? "0.00"));
  const label = !tip
    ? fill(t("give_back.extra_too"), { amount: money(overpaid) })
    : positive(overpaid)
      ? fill(t("give_back.both_too"), { tip: money(tip), amount: money(overpaid) })
      : fill(t("give_back.tip_too"), { amount: money(tip) });
  return html`<wt-switch
    name="extra"
    .label=${label}
    .checked=${checked}
    @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
      event.stopPropagation();
      change(event.detail.checked);
    }}
  ></wt-switch>`;
}

export function refundDetailsActions(
  typed: string,
  refused: boolean,
  ready: boolean,
  disabled: boolean,
  next: () => void,
) {
  const amount = refused ? null : typedMoney(typed);
  return html`<wt-form-actions></wt-form-actions>
    <wt-button
      data-next
      .disabled=${disabled}
      .variant=${ready ? "primary" : "secondary"}
      @click=${next}
      >${amount === null ? t("give_back.next") : fill(t("give_back.next_amount"), { amount: formatMoney(amount, currentLocale()) })}</wt-button
    >`;
}

export function methodAmounts(
  answer: GiveBackPreview | null,
  amount: string | null,
  paid: string | undefined,
  extra: string,
  split: boolean,
) {
  const remainder =
    paid && amount && !answer?.returned
      ? subtractDecimal(decimal(amount), decimal(paid))
      : answer?.leftUnderWay;
  const left = remainder && positive(remainder) ? remainder : null;
  const total =
    answer && (answer.returned || (left && !paid))
      ? sentNow({
          expected: answer.parts,
          leftUnderWay: moneyPlus(answer.leftUnderWay, answer.returned ?? "0.00"),
        })
      : amount === null || (split && !answer)
        ? null
        : moneyPlus(paid ?? amount, extra);
  return { left, total, correct: !!answer?.returned && total === "0.00" && !left };
}

export function refundMethodActions(
  error: readonly string[],
  recovery: TemplateResult | typeof nothing,
  amount: string | null,
  ready: boolean,
  busy: boolean,
  disabled: boolean,
  submit: () => void,
  left: string | null,
  {
    cancelling,
    way,
    returned,
    correct,
    fullInvoice,
  }: {
    cancelling: boolean;
    way: string;
    returned: string | undefined;
    correct: boolean;
    fullInvoice: boolean;
  },
) {
  return html`<wt-form-actions .error=${error}>
      ${
        returned || left
          ? html`<p slot="above" data-left>
              ${returned ? elsewhereText(returned) : nothing}${returned && left ? html`<br />` : nothing}
              ${left ? fill(t("give_back.uw_left"), { amount: formatMoney(left, currentLocale()) }) : nothing}
            </p>`
          : nothing
      }
      ${recovery}
    </wt-form-actions>
    <wt-button
      data-submit
      ${ignoreEarlyPress()}
      .variant=${ready ? (cancelling ? "danger" : "primary") : "secondary"}
      .loading=${busy}
      .disabled=${busy || disabled}
      @click=${submit}
      >${correct ? t(fullInvoice ? "give_back.correct_invoice" : "give_back.correct_receipt") : amount === null ? t("give_back.submit_any") : cancelling ? fill(t("cancel_item.refund"), { amount }) : refundText(amount, wayMethod(way))}</wt-button
    >`;
}

/** Lets the number wrap after its series' "/" (U+200B), where Chromium offers no break. */
function breakAfterSeries(number: string): string {
  const series = number.lastIndexOf("/") + 1;
  return series === 0 ? number : `${number.slice(0, series)}\u200b${number.slice(series)}`;
}

export function refundPanelHeadings(
  purpose: GiveBackPurpose | null,
  choosingWay: boolean,
  underWay: boolean,
  ticket: {
    view?: GiveBackView | null;
    tipOnly?: boolean;
    collection?: string;
    correction?: "invoice" | "receipt" | false | undefined;
    receipt: string;
    place: string;
    amount: string;
    extra: string;
  },
  result: StringKey | undefined,
) {
  const refund = t("give_back.title");
  const { receipt, place } = ticket;
  const withContext = (first: string, second: string) =>
    [first, second].filter(Boolean).join(" · ");
  if (purpose === null)
    return {
      heading: result ? t(result) : underWay ? t("give_back.under_way") : refund,
      backLabel: receipt ? breakAfterSeries(receipt) : t("action.back"),
      backName: receipt || null,
      subtitle: withContext(receipt, place),
      wrapBack: true,
    };
  const { collection } = ticket;
  const title = purpose === "extra" && ticket.view ? tippedExtra(ticket.view)?.title : undefined;
  const details =
    collection !== undefined
      ? t("counter.cancel_collection")
      : (title ?? t(`give_back.${purpose}`));
  if (!choosingWay)
    return {
      heading: details,
      backLabel: ticket.tipOnly ? breakAfterSeries(receipt) : ticket.collection || refund,
      backName: ticket.tipOnly ? receipt : null,
      subtitle:
        collection !== undefined ? withContext(collection, place) : withContext(refund, receipt),
      wrapBack: !!ticket.tipOnly,
    };
  const amount = typedMoney(ticket.amount);
  return {
    heading: t(
      ticket.correction === "invoice"
        ? "give_back.corrective_heading"
        : ticket.correction
          ? "find_page.correction"
          : "give_back.how",
    ),
    backLabel: details,
    backName: null,
    wrapBack: true,
    subtitle: withContext(
      ticket.correction ? "" : refund,
      amount === null ? "" : formatMoney(moneyPlus(amount, ticket.extra), currentLocale()),
    ),
  };
}

export function refundWays(
  ways: readonly GiveBackWay[],
  options: {
    purpose: GiveBackPurpose;
    requested: string | null;
    correct: boolean;
    returned: string | undefined;
    includeExtra: boolean;
    drawer?: TemplateResult;
    busy: boolean;
    draft: Draft;
    set: (change: Partial<Draft>) => void;
    reasonText: (reason: GiveBackWaitReason) => string;
  },
) {
  const locale = currentLocale();
  if (options.correct) return nothing;
  const { busy, draft, set, returned, requested } = options;
  const payout =
    returned && requested ? subtractDecimal(decimal(requested), decimal(returned)) : requested;
  const noted = draft.way === OUTSIDE_WAITRON;
  const rows = ways.map((payment) => ({
    id: payment.way,
    name: refundMethodName(wayMethod(payment.way), payment.last4),
    most:
      options.purpose === "extra"
        ? refundMaximum(payment.extraLeft, options.requested)
        : moneyPlus(
            refundMaximum(payment.moneyLeft, payout),
            options.includeExtra ? payment.extraLeft : "0.00",
          ),
    reason: usable(payment)
      ? ""
      : payment.reason === null
        ? t("give_back.way_not_here")
        : options.reasonText(payment.reason),
    choose: () => {
      if (payment.way === draft.way) return;
      set({ way: payment.way, ...(!positive(payment.extraLeft) && { extraOn: false }) });
    },
    field:
      noted && payment.way === OUTSIDE_WAITRON
        ? outsideNote({
            locale,
            busy,
            value: draft.outsideNote,
            change: (outsideNote) => set({ outsideNote }),
          })
        : undefined,
  }));
  const lines = wayLines(rows, draft.way, locale, {
    label: t("give_back.back_to"),
    afterCash: draft.way === "cash" ? options.drawer : undefined,
  });
  return noteWithWay(lines, noted && rows.length === 1);
}

export function refundMessage(
  view: GiveBackView,
  waiting: WaitingBill | undefined,
  refresh: Parameters<WaitingBill>[1],
  result: TemplateResult | null | undefined,
) {
  if (view.billExtra?.pending) return waiting?.(view.billExtra.workingOrderId, refresh);
  if (view.ways.some((way) => way.pending) && view.refundIds.length)
    return waiting?.(undefined, refresh, view.refundIds);
  return result ? focusedDecision(result) : undefined;
}
function focusedDecision(result: TemplateResult) {
  return html`<div
    role="status"
    tabindex="-1"
    ${ref((node) => {
      if (node instanceof HTMLElement) queueMicrotask(() => node.focus());
    })}
  >
    ${result}
  </div>`;
}

export function readSaved(
  { session, saleId }: { session: GiveBackSession; saleId: string },
  abandon = false,
) {
  try {
    if (abandon) session.abandon(saleId);
    return session.read(saleId);
  } catch {
    return null;
  }
}

export async function watchReceipt(
  step: Done,
  waiting: WaitingBill | undefined,
  open: () => boolean,
  update: () => void,
  settle: (result: RefundDecision) => Promise<void>,
) {
  const id = step.outcome.parts.find(
    (p) => p.state === "pending" && p.kind !== "correction" && p.refundId,
  )?.refundId;
  if (!id || !waiting || step.outcome.refusal) return;
  const refresh = async (result: RefundDecision | null): Promise<void> => {
    if (!open()) return;
    if (result) return settle({ ...result, line: focusedDecision(result.line) });
    const actions = await waiting(undefined, refresh, [id]);
    if (open()) {
      step.waiting = actions;
      update();
    }
  };
  await refresh(null);
}
