import { html, nothing } from "lit";
import { currentLocale, codeOf, codeMessage } from "@waitron/dashboard-kit";
import { formatUpcomingDay } from "@waitron/shared";
import type { DeclineDialog } from "@waitron/ui/src/decline-dialog.js";
import type { Booking } from "./client.js";
import { guestsText, t, tf } from "./strings.js";

export function answerError(error: unknown, guest: string) {
  const code = codeOf(error);
  if (code === "booking.already_answered") {
    const { by, answer } = (
      error as { params: { by: { displayName: string }; answer: "accepted" | "declined" } }
    ).params;
    return tf(`booking.request_${answer}`, { name: by.displayName, guest });
  }
  return codeMessage(code);
}

export function declineDialog(
  dialog: DeclineDialog,
  b: Booking,
  send: (message?: string) => Promise<void>,
) {
  const day = formatUpcomingDay(b.bookingDate, currentLocale(), { timeZone: b.diary!.timeZone });
  const delivery = tf(b.emailFailed ? "booking.decline_failed" : "booking.decline_email", {
    email: b.email!,
  });
  dialog.ask(
    b.id,
    tf("booking.decline_title", { name: b.contactName }),
    day + " " + b.bookingTime.slice(0, 5) + " · " + guestsText(b),
    b.emailFailed ? "" : t("booking.decline_message"),
    send,
    html`<p class="delivery">${delivery}</p>
      ${
        b.emailFailed
          ? html`<a class="call-guest" href=${"tel:" + b.contactPhone}>${b.contactPhone}</a>`
          : nothing
      }`,
  );
}
