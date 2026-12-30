import type { LeaveReason } from "@waitron/ui";
import { trackDialog } from "./track-dialog.js";
import { bookingWords } from "@waitron/ui/src/i18n/booking-payment-strings.js";
import { wayLinesStyles } from "@waitron/ui/src/bill-money/way-lines.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import { html, nothing, type TemplateResult } from "lit";
import {
  bookingRefundDefaults,
  bookingRefundMethods,
  bookingAdvance,
  type BookingRefundDraft,
} from "@waitron/ui/src/booking-refund.js";
import { rememberRefundDrawer } from "@waitron/ui/src/bill-money/cash-from.js";
import type { TillApi } from "../api/client.js";
import type { FoundBooking } from "../api/find-bill-types.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import {
  refundResult,
  refundResultStyles,
  refundedHeading,
  cashToHandOver,
} from "./give-back-result.js";
import { ignoreEarlyPress } from "./reason-steps.js";
import type { OverrideConfirmDetail } from "./supervisor-override-dialog.js";

export const correctionRights = ["booking.manage", "sale.rectify"] as const;
const refundRights = [...correctionRights, "sale.refund"] as const;

export function correctionOnly({ payments }: FoundBooking) {
  return payments.some((p) => p.correctionDue?.length) ? { payments } : undefined;
}

export class BookingCancel {
  static readonly styles = [refundResultStyles, wayLinesStyles];
  private step: "ask" | "refund" | "done" = "ask";
  private drawers: { id: string; name: string }[] = [];
  private draft?: BookingRefundDraft;
  constructor(
    private booking: FoundBooking,
    private api: TillApi,
    private update: () => void,
  ) {}
  get done() {
    return this.step === "done";
  }
  get lostReply(): "bill_refund.unconfirmed" | undefined {
    return this.step === "refund" ? "bill_refund.unconfirmed" : undefined;
  }
  get heading() {
    return this.done
      ? t("give_back.refunded")
      : fill(bookingWords(currentLocale())["payment.cancel_heading"], {
          name: this.booking.contactName,
        });
  }
  back() {
    if (this.step !== "refund") return false;
    this.step = "ask";
    this.update();
    return true;
  }
  async refund(equipment?: DeviceEquipment | null) {
    const drawers = await this.api.refundDrawers();
    const assigned = equipment?.roles.find((role) => role.role === "cash_drawer")?.resolved;
    this.drawers =
      drawers ?? (assigned && assigned.id === equipment?.drawerPrinterId ? [assigned] : []);
    const defaults = bookingRefundDefaults(
      this.booking.payments.filter((p) => p.waiting),
      this.drawers,
    );
    this.draft = { ...defaults, note: "", attempted: false, unavailable: false };
    this.step = "refund";
    this.update();
  }
  readonly send = async (override?: OverrideConfirmDetail) => {
    const { id, payments } = this.booking;
    if (this.step === "ask")
      return this.api.cancelBooking(id, override, { payments, deposit: "keep" });
    const { method, drawer, note } = this.draft!;
    await this.api.cancelBooking(id, override, {
      payments,
      deposit: "give_back",
      place: method === "cash" ? drawer : "outside_waitron",
      ...(method === "outside_waitron" && note.trim() ? { note: note.trim() } : {}),
    });
    if (method === "cash") rememberRefundDrawer(drawer);
    this.step = "done";
    this.update();
  };
  dialog(
    busy: boolean,
    phone: boolean,
    error: string,
    back: () => void,
    mayLeave: (reason: LeaveReason) => Promise<boolean>,
    refund: () => void,
    send: (reason: string, rights: typeof correctionRights | typeof refundRights) => void,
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
    if (this.done) {
      const way = draft!.method === "cash" ? "cash" : "outside_waitron";
      const result = html`<div class="body">
          ${refundResult({
            title: "give_back.refunded",
            heading: refundedHeading([{ amount: balance, way }]),
            mark: true,
            now: way === "cash" ? [cashToHandOver(balance)] : [],
            details: [t("found_booking.cancelled")],
          })}
        </div>
        <wt-form-actions slot="footer" ?stacked=${phone}
          ><wt-button slot="cancel" variant="secondary" data-booking-results @click=${back}
            >${t("floor.bills")}</wt-button
          ></wt-form-actions
        >`;
      return windowFor(result);
    }
    const asking = this.step === "ask";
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
        <p>${asking ? paidLine : fill(words["payment.refund_to"], { name, left: amount })}</p>
        ${
          asking
            ? html`<div class="answers">
                <wt-button
                  data-booking-keep
                  variant="secondary"
                  ?disabled=${busy}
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
            : bookingRefundMethods(currentLocale(), this.drawers, draft!, busy, (patch) => {
                Object.assign(draft!, patch);
                this.update();
              })
        }
      </div>
      <wt-form-actions slot="footer" ?stacked=${phone && !asking} .error=${error}>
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
                ?disabled=${busy}
                ${ignoreEarlyPress()}
                @click=${() => {
                  if (!draft!.method || (draft!.method === "cash" && !draft!.drawer)) {
                    draft!.attempted = true;
                    this.update();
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
