import { formatClockTime, formatMoney, type guestMenuWords } from "@waitron/shared";
import { html, nothing } from "lit";

export interface OrderView {
  language: string;
  progress?: "received" | "preparing" | "ready" | "collected";
  state: string;
  at: string;
  cancelUntil: string | null;
  refunded: string | null;
  refundedCash: string | null;
  refundDeclined: { phone: string | null } | null;
  payBy: string | null;
  number: number | null;
  readyAt: string;
  venue: { name: string; address: string };
  dishes: { quantity: number; unit?: string }[];
  paid: string;
}

function orderHeading(title: string, label: string, number: number | null) {
  return html`<h2
      aria-live="polite"
      tabindex="-1"
      aria-describedby=${number == null ? nothing : "collection-number"}
    >
      ${title}
    </h2>
    ${number == null ? nothing : html`<span id="collection-number">${label} <strong>${number}</strong></span>`}`;
}

export function receivedOrder(
  order: OrderView,
  zone: string,
  language: string,
  text: ReturnType<typeof guestMenuWords>["text"],
) {
  const count = order.dishes.reduce(
    (sum, dish) => sum + (dish.unit === undefined ? dish.quantity : 1),
    0,
  );
  const steps = ["received", "preparing", "ready"];
  const current = order.progress ?? "received";
  const completed = current === "collected" ? steps.length : steps.indexOf(current);
  const address = order.venue.address;
  const title =
    current === "collected"
      ? text.orderCollected!
      : current === "ready"
        ? text.orderReady!
        : text.readyAt!.replace("{time}", formatClockTime(order.readyAt, zone, language));
  return html`${orderHeading(title, text.yourNumber!, order.number)}
    <span class="collection-progress" role="status"
      >${current === "preparing" ? text.preparing : ""}</span
    >
    <ol>
      ${steps.map((step, index) => html`<li ?data-complete=${index < completed} aria-current=${step === current ? "step" : nothing}>${text[step]}</li>`)}
    </ol>
    ${address ? html`<div>${address}<a href=${"https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(address)} rel="noreferrer" target="_blank">${text.map}</a></div>` : ""}
    <div>
      ${count === 1 ? text.oneDish : text.dishes!.replace("{count}", String(count))}
      <span>${text.paidTotal!.replace("{price}", formatMoney(order.paid, language))}</span>
    </div>`;
}

export async function focusCancel(panel: HTMLElement) {
  const button = panel.querySelector("wt-foot-button-bar")?.querySelector("wt-button");
  await button?.updateComplete;
  (button ?? panel.querySelector("h2"))?.focus();
}

export function callRestaurant(phone: string | null | undefined, label: string) {
  return phone
    ? html`<wt-button variant="primary" href=${"tel:" + phone}
        >${label.replace("{phone}", phone)}</wt-button
      >`
    : nothing;
}

export function cancelledOrder(
  order: OrderView,
  language: string,
  text: Record<string, string>,
  back: () => void,
) {
  const phone = order.refundDeclined?.phone;
  const returned = (amount: string | null, message: string) =>
    amount ? html`<p>${message.replace("{price}", formatMoney(amount, language))}</p>` : nothing;
  return html`${orderHeading(text.orderCancelled!, text.yourNumber!, order.number)}
    <section role="status">
      ${returned(order.refunded, text.cardReturn!)}
      ${returned(order.refundedCash, text.restaurantReturned!)}
      ${order.refundDeclined ? html`<p>${order.refunded || order.refundedCash ? text.restaurantReturnRest : text.restaurantReturn}</p>` : nothing}
    </section>
    <wt-foot-button-bar class="cancel-actions">
      ${callRestaurant(phone, text.callRestaurant!)}
      <wt-button @click=${back}>${text.backToMenu}</wt-button>
    </wt-foot-button-bar>`;
}

export async function cancelCollection(key: string, submissionId: string) {
  const response = await fetch("/_order/api/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({ submissionId }),
    signal: AbortSignal.timeout(10000),
  });
  const reply = (await response.json()) as OrderView & {
    error?: { code: string; params?: { phone: string | null } };
  };
  if (response.ok && reply.state === "cancelled") return reply;
  if (reply.error?.code === "order.refund_unavailable")
    return { message: "cancelFailed", phone: reply.error.params?.phone };
  return {
    message: reply.error?.code === "order.cannot_cancel" ? "cannotCancel" : "checkFailed",
    phone: null,
  };
}
