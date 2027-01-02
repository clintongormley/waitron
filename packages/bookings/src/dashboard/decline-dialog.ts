import { html, nothing } from "lit";
import { currentLocale, codeOf, codeMessage } from "@waitron/dashboard-kit";
import { formatUpcomingDay } from "@waitron/shared";
import "@waitron/ui/src/components/wt-textarea.js";
import type { Booking } from "./client.js";
import { guestsText, t, tf } from "./strings.js";

export function answerError(error: unknown) {
  const code = codeOf(error);
  if (code === "booking.already_answered") {
    const { by, answer } = (
      error as { params: { by: { displayName: string }; answer: "accepted" | "declined" } }
    ).params;
    return tf(`booking.request_${answer}`, { name: by.displayName });
  }
  return codeMessage(code);
}

export function declineDialog(
  b: Booking,
  busy: boolean,
  error: string | null,
  close: () => void,
  send: (message?: string) => void,
) {
  const day = formatUpcomingDay(b.bookingDate, currentLocale(), { timeZone: b.diary!.timeZone });
  const delivery =
    b.email && !b.emailFailed ? tf("booking.decline_email", { email: b.email }) : null;
  return html`<wt-modal
    open
    size="compact"
    description-subtitle
    heading=${tf("booking.decline_title", { name: b.contactName })}
    description=${day + " " + b.bookingTime.slice(0, 5) + " · " + guestsText(b)}
    .dismissible=${!busy}
    @wt-close=${close}
  >
    ${
      delivery
        ? html`<wt-textarea
              label=${t("booking.decline_message")}
              maxlength="200"
              ?disabled=${busy}
            ></wt-textarea>
            <p class="delivery">${delivery}</p>`
        : b.contactPhone
          ? html`<a class="call-guest" href=${"tel:" + b.contactPhone}>${b.contactPhone}</a>`
          : nothing
    }
    <wt-form-actions slot="footer" .error=${error ?? ""}>
      <wt-button
        slot="cancel"
        variant="secondary"
        ?disabled=${busy}
        @click=${(e: Event) => void (e.currentTarget as HTMLElement).closest("wt-modal")!.requestClose("cancel")}
        >${t("action.cancel")}</wt-button
      >
      <wt-button
        variant="danger"
        data-test="confirm-decline"
        ?loading=${busy}
        @click=${(e: Event) => send((e.currentTarget as HTMLElement).closest("wt-modal")!.querySelector("wt-textarea")?.value.trim() || undefined)}
        >${t("booking.decline_confirm")}</wt-button
      >
    </wt-form-actions></wt-modal
  >`;
}
