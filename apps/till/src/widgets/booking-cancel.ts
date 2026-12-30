import { decimal, sumDecimals, formatMoney } from "@waitron/shared";
import { failedReadPanel, fieldLoading, firstReadNotice } from "./first-read-notice.js";
import type { FirstReadView } from "@waitron/ui/src/first-read.js";
import type { LeaveReason } from "@waitron/ui";
import { trackDialog } from "./track-dialog.js";
import { bookingWords } from "@waitron/ui/src/i18n/booking-payment-strings.js";
import { wayLinesStyles } from "@waitron/ui/src/bill-money/way-lines.js";
import { RefundDrawer } from "./refund-payout.js";
import type { TillFoundBookingDialog } from "./found-booking-dialog.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import { html, nothing, type TemplateResult } from "lit";
import {
  needsSettlement,
  bookingRefundDefaults,
  bookingRefundMethods,
  bookingAdvance,
  type BookingRefundDraft,
} from "@waitron/ui/src/booking-refund.js";
import { rememberRefundDrawer } from "@waitron/ui/src/bill-money/cash-from.js";

import type { InvoiceCorrectionView } from "../api/invoice-correction-types.js";
import type { FoundBooking } from "../api/find-bill-types.js";
import { filingReceiptNote } from "../screens/receipt-printer-note.js";
import { receiptPrinterOf } from "./give-back-steps.js";
import { currentLocale, elsewhereText, fill, t } from "../i18n/t.js";
import {
  refundResult,
  resultTitle,
  refundResultStyles,
  refundedHeading,
  cashToHandOver,
} from "./give-back-result.js";
import { codeMessage } from "../i18n/codes.js";
import { refundCardDigits } from "./give-back-lines.js";
import { ignoreEarlyPress } from "./reason-steps.js";
import type { OverrideConfirmDetail } from "./supervisor-override-dialog.js";

const correctionRights = ["booking.manage", "sale.rectify"] as const;
const refundRights = [...correctionRights, "sale.refund"] as const;

function correctionOnly({ payments }: FoundBooking) {
  return payments.some((p) => p.correctionDue?.length) ? { payments } : undefined;
}

export { needsSettlement };

export function cancelButton(
  booking: FoundBooking,
  busy: boolean,
  choose: (
    refusal: string,
    close?: { settlement: ReturnType<typeof correctionOnly>; rights?: typeof correctionRights },
  ) => void,
) {
  const waiting = booking.pendingReaderPayment;
  return html`<wt-button
    data-booking-cancel
    variant="secondary"
    .unavailable=${!!waiting}
    ?disabled=${busy}
    ${ignoreEarlyPress()}
    @click=${() => {
      if (waiting)
        return choose(
          fill(t("bill_pay.earlier_pending"), {
            amount: formatMoney(waiting.amount, currentLocale()),
          }),
        );
      if (needsSettlement(booking)) return choose("");
      const settlement = correctionOnly(booking);
      choose("", { settlement, rights: settlement && correctionRights });
    }}
    >${t("found_booking.cancel")}</wt-button
  >`;
}

export class BookingCancel {
  static readonly styles = [refundResultStyles, wayLinesStyles];
  private step: "ask" | "refund" | "done" = "ask";
  refusal = "";
  private submissionId = crypto.randomUUID();
  private checks: { id: string; amount: string; correction?: string | undefined }[];
  private failed = false;
  private returned: string[] = [];
  private initialChecks;
  private recorded = true;
  unanswered = false;
  private choices: { id: string; name: string }[] = [];
  private drawer: RefundDrawer;
  private draft?: BookingRefundDraft;
  constructor(
    private booking: FoundBooking,
    private host: TillFoundBookingDialog,
  ) {
    this.drawer = new RefundDrawer(host);
    this.initialChecks = this.checks = booking.payments.flatMap((p) =>
      p.pendingRefund ? [{ ...p.pendingRefund }] : [],
    );
  }
  finish() {
    this.step = "done";
    this.host.requestUpdate();
  }
  get done() {
    return this.step === "done";
  }
  get lostReply(): "bill_refund.unconfirmed" | undefined {
    return this.step === "refund" ? "bill_refund.unconfirmed" : undefined;
  }
  get hasRefund() {
    return this.draft || this.booking.payments.some((p) => p.pendingRefund);
  }
  private get waiting() {
    return this.pending && !this.checks.length ? this.initialChecks : this.checks;
  }
  private get ending() {
    return resultTitle({
      waiting: !!this.waiting.length,
      back: !this.failed || !!this.returned.length,
      left: this.failed,
      unrecorded: !this.recorded,
    });
  }
  get heading() {
    if (this.waiting.length || (this.done && this.hasRefund)) return t(this.ending.title);
    return this.done
      ? t("found_booking.cancelled")
      : fill(bookingWords(currentLocale())["payment.cancel_heading"], {
          name: this.booking.contactName,
        });
  }
  focus(selector: string) {
    void this.host.updateComplete.then(() =>
      this.host.shadowRoot?.querySelector<HTMLElement>(selector)?.focus(),
    );
  }
  back() {
    if (this.step !== "refund") return false;
    this.step = "ask";
    this.draft = undefined;
    void this.drawer.load();
    this.host.requestUpdate();
    this.focus("[data-booking-refund]");
    return true;
  }
  async refund(unavailable = false) {
    this.step = "refund";
    if (this.draft) this.draft.unavailable = unavailable;
    this.host.requestUpdate();
    await this.drawer.load(this.host.api, unavailable);
    const drawers = this.drawer.choices;
    if (this.step !== "refund") return;
    if (drawers === undefined) return this.focus("[data-booking-back]");
    const devices = this.host.devices;
    const assigned =
      devices?.capabilities.includes("take-cash") &&
      devices.capabilities.includes("open-cash-drawer") &&
      devices.equipment?.roles.find((r) => r.role === "cash_drawer")?.resolved;
    this.choices =
      drawers ??
      (assigned && assigned.id === devices?.equipment?.drawerPrinterId && !unavailable
        ? [assigned]
        : []);
    const waiting = this.booking.payments.filter((p) => p.waiting);
    const card =
      waiting.length === 1 && devices?.capabilities.includes("integrated-card-payment")
        ? waiting[0]!.originalCard
        : undefined;
    const defaults = bookingRefundDefaults(waiting, this.choices);
    this.draft = {
      ...defaults,
      ...(card && { card, method: "card" }),
      drawer: unavailable ? "" : drawers ? defaults.drawer : (this.choices[0]?.id ?? ""),
      note: "",
      attempted: unavailable,
      unavailable,
    };
    if (unavailable && this.choices.length) this.draft.method = "cash";
    this.host.requestUpdate();
    this.focus(
      this.draft.method === "cash" && unavailable
        ? "wt-combobox"
        : this.draft.method
          ? `[data-way="${this.draft.method}"]`
          : "wt-choice-tile",
    );
  }
  get pending() {
    return !this.done && this.booking.payments.some((p) => p.pendingRefund);
  }
  readonly send = async (override?: OverrideConfirmDetail) => {
    const { id, payments } = this.booking;
    const { api, devices } = this.host;
    const printer = receiptPrinterOf(
      !!devices?.capabilities.includes("print-receipt"),
      devices?.equipment ?? null,
    );
    const printNote = (filed?: Pick<InvoiceCorrectionView, "corrective" | "receiptPrint">) => {
      const delivery = filed?.corrective?.delivery;
      return delivery?.status === "failed" && delivery.medium !== "email"
        ? t("invoice.print_failed")
        : filingReceiptNote(filed?.receiptPrint, printer);
    };
    const reason = (why?: "provider_balance_unavailable") =>
      why ? " " + t("refund.provider_balance_unavailable") : "";
    if (this.checks.length || this.pending) {
      const open = this.checks.some((c) => !c.correction)
        ? await api.listInvoiceCorrections().catch(() => undefined)
        : undefined;
      for (const check of this.checks) {
        check.correction ??= open?.corrections?.find((c) =>
          c.legs.some((l) => l.id === check.id),
        )?.id;
        const answer = await api.retryTenderRefund(check.id, override);
        if (answer.state === "pending") continue;
        this.checks = this.checks.filter((c) => c !== check);
        if (answer.state === "failed") {
          this.failed = true;
          const message = answer.returned
            ? elsewhereText(answer.returned)
            : codeMessage("give_back.refund_failed") + reason(answer.refusalReason);
          const prefix =
            this.initialChecks.length > 1 ? formatMoney(check.amount, currentLocale()) + " · " : "";
          this.refusal = [this.refusal, prefix + message].filter(Boolean).join(" ");
          continue;
        }
        this.returned.push(check.amount);
        const filed = check.correction
          ? await api.getInvoiceCorrection(check.correction).catch(() => undefined)
          : undefined;
        this.recorded &&= !!answer.filedCorrection || filed?.state === "filed";
        const note = printNote(filed);
        if (note && !this.refusal.includes(note))
          this.refusal = [this.refusal, note].filter(Boolean).join(" ");
      }
      this.unanswered = !!this.checks.length;
      this.host.requestUpdate();
      return;
    }
    this.refusal = "";
    if (this.step === "ask")
      return this.host.api.cancelBooking(id, override, { payments, deposit: "keep" });
    const { method, drawer, note } = this.draft!;
    const result = await this.host.api.cancelBooking(id, override, {
      payments,
      deposit: "give_back",
      place: method === "cash" ? drawer : method,
      ...(method === "card" && {
        tenderId: payments.find((p) => p.waiting)!.originalCard!.tenderId,
        submissionId: this.submissionId,
      }),
      ...(method === "outside_waitron" && note.trim() ? { note: note.trim() } : {}),
    });
    if (method === "card") {
      if (!result?.parts || result.parts[0]?.state === "not_started") {
        this.refusal = t("bill_refund.unconfirmed");
        return;
      }
      if (result.refusal) {
        this.refusal =
          codeMessage(result.refusal.code, currentLocale(), result.refusal.params) +
          reason(result.refusalReason);
        this.submissionId = crypto.randomUUID();
        return result;
      }
      const part = result.parts[0]!;
      this.refusal = printNote(part);
      const leg = result.underWay?.legs.find((l) => l.state === "pending");
      this.recorded = part.state === "completed" || !!leg;
      if (leg)
        this.checks.push({
          id: leg.id,
          amount: payments.find((p) => p.waiting)!.left!,
          correction: result.underWay!.id,
        });
    }
    if (method === "cash") rememberRefundDrawer(drawer);
    this.step = "done";
    this.host.requestUpdate();
    return result;
  };
  get loading() {
    return this.drawer.loading;
  }
  dialog(
    stage: FirstReadView,
    busy: boolean,
    phone: boolean,
    error: string,
    back: () => void,
    mayLeave: (reason: LeaveReason) => Promise<boolean>,
    refund: () => void,
    send: (
      reason: string,
      rights: typeof correctionRights | typeof refundRights | readonly ["sale.refund"],
    ) => void,
  ) {
    const windowFor = (contents: TemplateResult) =>
      html`<wt-dialog
        ${trackDialog()}
        open
        .heading=${this.heading}
        .beforeClose=${mayLeave}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (event.target === event.currentTarget) back();
        }}
      >
        ${contents}
      </wt-dialog>`;
    const name = this.booking.contactName;
    const words = bookingWords(currentLocale());
    const { amount, balance, paidLine } = bookingAdvance(
      this.booking.payments.filter((p) => p.waiting),
      name,
      currentLocale(),
    );
    const draft = this.draft;
    if (this.done || this.pending) {
      const waiting = this.waiting.length;
      const sum = formatMoney(
        sumDecimals(this.waiting.map((c) => decimal(c.amount))),
        currentLocale(),
      );
      const way = draft?.method || "card";
      const check = t("give_back.check_again");
      const result = html`<div class="body">
          ${
            !this.hasRefund
              ? nothing
              : refundResult({
                  ...this.ending,
                  heading: waiting
                    ? fill(t("give_back.waiting_amount"), { amount: sum })
                    : this.failed && !this.returned.length
                      ? amount
                      : refundedHeading([
                          {
                            amount: this.returned.length
                              ? sumDecimals(this.returned.map((v) => decimal(v)))
                              : balance,
                            way,
                            card: refundCardDigits(draft?.card?.last4),
                          },
                        ]),
                  now: way === "cash" ? [cashToHandOver(balance)] : [],
                  details: [
                    waiting
                      ? this.unanswered
                        ? t("give_back.pending_unanswered")
                        : fill(t("give_back.pending"), { amount: sum })
                      : nothing,
                    this.done ? t("found_booking.cancelled") : nothing,
                  ],
                })
          }
        </div>
        <wt-form-actions slot="footer" .error=${error} ?stacked=${phone}
          ><wt-button
            slot="cancel"
            ?data-outcome=${!this.hasRefund}
            variant="secondary"
            ?data-booking-results=${this.done}
            ?data-booking-back=${!this.done}
            ?disabled=${busy}
            @click=${back}
            >${t(this.done ? "floor.bills" : "action.back")}</wt-button
          >
          ${
            waiting
              ? html`<wt-button
                  data-booking-check
                  variant="primary"
                  ?loading=${busy}
                  @click=${() => send(check, ["sale.refund"])}
                  >${check}</wt-button
                >`
              : nothing
          }
        </wt-form-actions>`;
      return windowFor(result);
    }
    const asking = this.step === "ask";
    const reading = !asking && (!draft || this.drawer.choices === undefined);
    const retry = () => this.refund(draft?.unavailable);
    const sentence = asking ? paidLine : fill(words["payment.refund_to"], { name, left: amount });
    if (reading)
      return windowFor(
        html`<div class="body">
            <p>${sentence}</p>
            ${
              this.loading || this.drawer.choices !== undefined
                ? fieldLoading(stage)
                : this.drawer.unreachable
                  ? firstReadNotice("box-unreachable", retry, true)
                  : failedReadPanel(words["payment.drawers_load_failed"], retry)
            }
          </div>
          <wt-form-actions slot="footer">
            <wt-button slot="cancel" variant="secondary" data-booking-back @click=${back}
              >${t("action.back")}</wt-button
            >
          </wt-form-actions>`,
      );
    const missing = !draft?.method || (draft.method === "cash" && !draft.drawer);
    const reason = fill(
      words[
        asking
          ? "payment.keep"
          : draft!.method === "outside_waitron"
            ? "payment.cancel_outside"
            : "payment.cancel_drawer"
      ],
      { amount },
    );
    const choices = html`<div class="body">
        <p>${sentence}</p>
        ${
          asking
            ? html`<div class="answers">
                <wt-button
                  data-booking-keep
                  variant="secondary"
                  ?loading=${busy}
                  ${ignoreEarlyPress()}
                  @click=${() => send(reason, correctionRights)}
                  >${reason}</wt-button
                >
                <wt-button
                  data-booking-refund
                  variant="secondary"
                  ?disabled=${busy}
                  @click=${refund}
                  >${fill(words["payment.refund_choice"], { amount })}</wt-button
                >
              </div>`
            : bookingRefundMethods(
                currentLocale(),
                this.choices,
                draft!,
                busy,
                (patch) => {
                  Object.assign(draft!, patch);
                  this.host.requestUpdate();
                },
                undefined,
                { assigned: this.drawer.choices === null, noDrawer: t("refund_payout.no_drawer") },
              )
        }
      </div>
      <wt-form-actions
        slot="footer"
        ?stacked=${phone && !asking}
        .error=${error || (asking ? "" : this.drawer.error)}
      >
        <wt-button
          slot="cancel"
          data-booking-back
          variant="secondary"
          ?disabled=${busy}
          @click=${back}
          >${t("action.back")}</wt-button
        >
        ${
          asking
            ? nothing
            : html`<wt-button
                data-booking-confirm
                variant="primary"
                ?loading=${busy}
                ?unavailable=${draft!.attempted && missing}
                ${ignoreEarlyPress()}
                @click=${() => {
                  if (missing) {
                    draft!.attempted = true;
                    this.host.requestUpdate();
                    this.focus(draft!.method ? "wt-combobox" : "wt-choice-tile");
                    return;
                  }
                  send(reason, refundRights);
                }}
                >${reason}</wt-button
              >`
        }
      </wt-form-actions>`;
    return windowFor(choices);
  }
}
