import { formatClockTime, formatMoney, type guestMenuWords } from "@waitron/shared";
import { html, nothing } from "lit";

export interface OrderView {
  language: string;
  progress?: "received" | "preparing" | "ready";
  state: string;
  at: string;
  cancelUntil: string | null;
  refunded: string | null;
  refundDeclined: { phone: string | null } | null;
  payBy: string | null;
  number: number;
  readyAt: string;
  venue: { name: string; address: string };
  dishes: { quantity: number }[];
  paid: string;
}

export function receivedOrder(
  order: OrderView,
  zone: string,
  language: string,
  text: ReturnType<typeof guestMenuWords>["text"],
) {
  const count = order.dishes.reduce((sum, dish) => sum + dish.quantity, 0);
  const steps = ["received", "preparing", "ready"];
  const current = order.progress ?? "received";
  const address = order.venue.address;
  return html` <h2 aria-live="polite" tabindex="-1" aria-describedby="collection-number">
      ${current === "ready" ? text.orderReady : text.readyAt!.replace("{time}", formatClockTime(order.readyAt, zone, language))}
    </h2>
    <span id="collection-number">${text.yourNumber} <strong>${order.number}</strong></span>
    <span class="collection-progress" role="status"
      >${current === "preparing" ? text.preparing : ""}</span
    >
    <ol>
      ${steps.map((step, index) => html`<li ?data-complete=${index < steps.indexOf(current)} aria-current=${step === current ? "step" : nothing}>${text[step]}</li>`)}
    </ol>
    ${address ? html`<div>${address}<a href=${"https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(address)} rel="noreferrer" target="_blank">${text.map}</a></div>` : ""}
    <div>
      ${count === 1 ? text.oneDish : text.dishes!.replace("{count}", String(count))}
      <span>${text.paidTotal!.replace("{price}", formatMoney(order.paid, language))}</span>
    </div>`;
}

export function cancelledOrder(
  order: OrderView,
  language: string,
  text: Record<string, string>,
  back: () => void,
) {
  const phone = order.refundDeclined?.phone;
  return html`<section role="status">
      <p>${text.orderCancelled}</p>
      ${order.refunded ? html`<p>${text.cardReturn!.replace("{price}", formatMoney(order.refunded, language))}</p>` : nothing}
      ${order.refundDeclined ? html`<p>${text.restaurantReturn} ${phone ? html`<a href=${"tel:" + phone}>${phone}</a>` : nothing}</p>` : nothing}
    </section>
    <wt-button @click=${back}>${text.backToMenu}</wt-button>`;
}

export async function cancelCollection(key: string, submissionId: string) {
  const response = await fetch("/_order/api/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({ submissionId }),
    signal: AbortSignal.timeout(10000),
  });
  const reply = (await response.json()) as OrderView & { error?: { code: string } };
  if (response.ok && reply.state === "cancelled") return reply;
  return reply.error?.code === "order.cannot_cancel" ? "cannotCancel" : "checkFailed";
}
