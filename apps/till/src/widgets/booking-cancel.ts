import { wayLinesStyles } from "@waitron/ui/src/bill-money/way-lines.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import { html, nothing } from "lit";
import {
  bookingRefundDefaults,
  bookingRefundMethods,
  namedPayments,
  type BookingRefundDraft,
} from "@waitron/ui/src/booking-refund.js";
import { rememberRefundDrawer } from "@waitron/ui/src/bill-money/cash-from.js";
import type { TillApi } from "../api/client.js";
import type { FoundBooking } from "../api/find-bill-types.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import {
  money,
  sumOf,
  refundResult,
  refundResultStyles,
  refundedHeading,
  cashToHandOver,
} from "./give-back-result.js";
import { ignoreEarlyPress } from "./reason-steps.js";
import type { OverrideConfirmDetail } from "./supervisor-override-dialog.js";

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
    return t(
      this.done
        ? "give_back.refunded"
        : this.step === "refund"
          ? "bill_pay.refund"
          : "found_booking.cancel",
    );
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
  render(
    busy: boolean,
    phone: boolean,
    error: string,
    back: () => void,
    refund: () => void,
    send: () => void,
  ) {
    const balance = sumOf(namedPayments(this.booking).map((p) => p.amount));
    const amount = money(balance);
    const draft = this.draft;
    if (this.done) {
      const way = draft!.method === "cash" ? "cash" : "outside_waitron";
      return html`<div class="body">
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
    }
    const asking = this.step === "ask";
    return html`<div class="body">
        <p>${fill(t("found_booking.has_advance"), { amount })}</p>
        ${
          asking
            ? nothing
            : bookingRefundMethods(currentLocale(), this.drawers, draft!, busy, (patch) => {
                Object.assign(draft!, patch);
                this.update();
              })
        }
      </div>
      <wt-form-actions slot="footer" stacked .error=${error}>
        ${
          asking
            ? html` <wt-button
                  data-booking-keep
                  variant="secondary"
                  ?disabled=${busy}
                  ${ignoreEarlyPress()}
                  @click=${send}
                  >${fill(t("found_booking.keep"), { amount })}</wt-button
                >
                <wt-button
                  data-booking-refund
                  variant="secondary"
                  ?disabled=${busy}
                  @click=${refund}
                  >${t("bill_pay.refund")}…</wt-button
                >`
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
                  send();
                }}
                >${t("bill_pay.refund")} ${amount}</wt-button
              >`
        }
        <wt-button data-booking-back variant="secondary" ?disabled=${busy} @click=${back}
          >${t("action.back")}</wt-button
        >
      </wt-form-actions>`;
  }
}
