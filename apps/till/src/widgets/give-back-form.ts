import { html, nothing, type TemplateResult } from "lit";
import { formatMoney } from "@waitron/shared";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import type {
  GiveBackPurpose,
  GiveBackView,
  GiveBackWaitReason,
  GiveBackWay,
} from "../api/give-back-types.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { moneyPlus, typedMoney } from "../state/bill-payment.js";
import { refundFoot, type RefundFoot } from "./give-back-result.js";
import { payoutAvailable, positive, usable, type Draft, type Field } from "./give-back-draft.js";
import {
  dishLines,
  refundMaximum,
  refundMethodName,
  wayLines,
  type DishLinesOptions,
} from "./give-back-lines.js";
import { helpBadge } from "./help-badge.js";
import { amountEntry } from "./till-amount-entry.js";
import { refundPayout, refundText, type RefundPayout } from "./refund-payout.js";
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

/** What the refund is for. Check again, while a card refund waits, is pinned with any refusal. */
export function refundChoices(
  rows: TemplateResult[],
  status: string,
  error: readonly string[],
  recovery: TemplateResult | symbol,
  checkAgain: (() => void) | null,
  sending: boolean,
): { body: TemplateResult; footer?: RefundFoot } {
  return {
    body: html`<p class="heading" data-what-for>${t("give_back.what_for")}</p>
      <div>${rows}</div>
      ${status ? html`<p data-pending-status role="status">${status}</p>` : nothing}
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

export function detailErrors(purpose: GiveBackPurpose | null, draft: Draft) {
  const errors = new Map<Field, string>();
  if (purpose === "dishes" && draft.lineIds.length === 0)
    errors.set("dishes", t("bill_pay.items_required"));
  return errors;
}

export function refundDetails(
  options: {
    purpose: GiveBackPurpose;
    view: GiveBackView;
    draft: Draft;
    /** Whether the amount was typed on since it was filled in: until then the first key replaces it. */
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
  const label = t(purpose === "extra" ? "give_back.extra_amount" : "give_back.amount");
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
      ${amount.field} ${amount.pad}
      ${
        purpose === "dishes" || errors.has("amount")
          ? nothing
          : html`<p class="muted" data-up-to>
              ${fill(t("give_back.up_to"), { amount: options.limit })}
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
  return html`<wt-switch
    name="extra"
    .label=${fill(t("give_back.extra_too"), { amount: formatMoney(way.extraLeft, currentLocale()) })}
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

export function refundMethodActions(
  error: readonly string[],
  recovery: TemplateResult | typeof nothing,
  amount: string | null,
  ready: boolean,
  busy: boolean,
  disabled: boolean,
  submit: () => void,
  payout: RefundPayout | undefined,
  left: string | null,
) {
  return html`<wt-form-actions .error=${error}>
      ${
        left
          ? html`<p slot="above" class="muted" data-left>
              ${fill(t("give_back.uw_left"), { amount: formatMoney(left, currentLocale()) })}
            </p>`
          : nothing
      }
      ${recovery}
    </wt-form-actions>
    <wt-button
      data-submit
      ${ignoreEarlyPress()}
      .variant=${ready ? "primary" : "secondary"}
      .loading=${busy}
      .disabled=${busy || disabled}
      @click=${submit}
      >${amount === null ? t("give_back.submit_any") : refundText(amount, payout, "give_back.submit")}</wt-button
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
  ticket: { receipt: string; place: string; amount: string; extra: string },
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
  const details = t(`give_back.${purpose}`);
  if (!choosingWay)
    return {
      heading: details,
      backLabel: refund,
      backName: null,
      subtitle: withContext(refund, receipt),
      wrapBack: false,
    };
  const amount = typedMoney(ticket.amount);
  return {
    heading: t("give_back.how"),
    backLabel: details,
    backName: null,
    wrapBack: true,
    subtitle: withContext(
      refund,
      amount === null ? "" : formatMoney(moneyPlus(amount, ticket.extra), currentLocale()),
    ),
  };
}

export function refundWays(
  ways: readonly GiveBackWay[],
  options: {
    purpose: GiveBackPurpose;
    requested: string | null;
    chosen: string;
    onChoose: (way: GiveBackWay) => void;
    reasonText: (reason: GiveBackWaitReason) => string;
    takesCash: boolean;
  },
  cashInstead: boolean,
  change: (cash: boolean) => void,
  disabled: boolean,
  pinNeeded: boolean,
) {
  const way = ways.find((row) => row.way === options.chosen);
  const cash = options.takesCash ? way?.cashInstead : undefined;
  const underChosen =
    way === undefined || cash === undefined
      ? undefined
      : html`<div class="payout-method">
          ${refundPayout(cashInstead, change, {
            disabled,
            cardAllowed: usable(way),
            cashAllowed: cash.available,
            legend: t("refund_payout.for_card"),
          })}
          ${cash.reason === null ? nothing : html`<p class="reason">${options.reasonText(cash.reason)}</p>`}
        </div>`;
  const rows = ways.map((payment) => ({
    id: payment.way,
    name: refundMethodName(payment.way === "cash", payment.last4),
    detail: t(
      payment.way === "cash"
        ? "give_back.way_cash"
        : payment.manual
          ? "give_back.way_terminal"
          : "give_back.way_reader",
    ),
    most: refundMaximum(
      options.purpose === "extra" ? payment.extraLeft : payment.moneyLeft,
      options.requested,
    ),
    reason: payoutAvailable(payment)
      ? ""
      : payment.reason === null
        ? t("give_back.way_not_here")
        : options.reasonText(payment.reason),
    choose: () => options.onChoose(payment),
  }));
  return html`${wayLines(rows, options.chosen, { heading: t("give_back.back_to"), underChosen })}
  ${cashInstead && pinNeeded ? html`<p class="muted">${t("refund_payout.pin")}</p>` : nothing}`;
}
