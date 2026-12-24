import { formatClockTime, formatMoney, type guestMenuWords } from "@waitron/shared";
import { html } from "lit";

export interface OrderView {
  state: string;
  at: string;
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
  const address = order.venue.address;
  return html` <h2 tabindex="-1" aria-describedby="collection-number">
      ${text.readyAt!.replace("{time}", formatClockTime(order.readyAt, zone, language))}
    </h2>
    <span id="collection-number">${text.yourNumber} <strong>${order.number}</strong></span>
    <ol>
      <li aria-current="step">${text.received}</li>
      <li>${text.preparing}</li>
      <li>${text.ready}</li>
    </ol>
    ${address ? html`<div>${address}<a href=${"https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(address)} rel="noreferrer" target="_blank">${text.map}</a></div>` : ""}
    <div>
      ${count === 1 ? text.oneDish : text.dishes!.replace("{count}", String(count))}
      <span>${text.paidTotal!.replace("{price}", formatMoney(order.paid, language))}</span>
    </div>`;
}
