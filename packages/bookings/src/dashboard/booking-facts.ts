import { baseStyles, detailListStyles, detailRow } from "@waitron/ui";
import { currentLocale, type DashboardModuleContext } from "@waitron/dashboard-kit";
import { formatAbsoluteDate } from "@waitron/shared";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { paymentLine, paymentStateLine } from "./booking-payment-row.js";
import { bookingStatusName, t } from "./strings.js";
import type { Booking } from "./client.js";

/** What a booking that can no longer be changed was, to read. Open while `booking` is set. */
@customElement("dashboard-booking-facts")
export class BookingFacts extends LitElement {
  static override styles = [
    baseStyles,
    detailListStyles,
    css`
      wt-dialog::part(dialog) {
        width: min(90vw, var(--wt-form-max-width));
      }
      dl.details {
        margin-block-end: var(--wt-space-4);
      }
      .payment-line {
        display: block;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .payment-line a {
        color: var(--wt-color-primary-text);
      }
      .whole {
        white-space: nowrap;
      }
    `,
  ];

  @property({ attribute: false }) booking: Booking | null = null;
  @property({ attribute: false }) invoicePreviewHref?: DashboardModuleContext["invoicePreviewHref"];
  /** Drawn while the dialog closes, after `booking` is cleared. */
  #shown: Booking | null = null;

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("booking") && this.booking) this.#shown = this.booking;
  }

  #facts(b: Booking): TemplateResult {
    return html`<dl class="details">
        ${detailRow(t("booking.contact_name"), b.contactName)}
        ${b.contactPhone ? detailRow(t("booking.contact_phone"), b.contactPhone) : nothing}
        ${detailRow(t("booking.date"), formatAbsoluteDate(b.bookingDate, currentLocale()))}
        ${detailRow(t("booking.time"), b.bookingTime.slice(0, 5))}
        ${detailRow(t("booking.party_size"), b.partySize)}
        ${b.tableName ? detailRow(t("booking.table"), b.tableName) : nothing}
        ${detailRow(t("booking.status"), bookingStatusName(b.status))}
      </dl>
      ${b.payments.map(
        (payment) =>
          html`<span class="payment-line">${paymentLine(payment, this.invoicePreviewHref)}</span
            >${paymentStateLine(payment, "panel")}`,
      )}`;
  }

  override render(): TemplateResult {
    return html`<wt-dialog heading=${t("booking.one")} .open=${this.booking !== null}>
      ${this.#shown ? this.#facts(this.#shown) : nothing}
      <wt-form-actions slot="footer">
        <wt-button
          slot="cancel"
          variant="secondary"
          @click=${(event: Event) =>
            void (event.currentTarget as HTMLElement).closest("wt-dialog")!.requestClose("cancel")}
          >${t("action.close")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-booking-facts": BookingFacts;
  }
}
