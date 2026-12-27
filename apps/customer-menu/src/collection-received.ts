import { formatClockTime, formatMoney, type guestMenuWords } from "@waitron/shared";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { customerMenuPageStyles } from "./customer-menu-page-styles.js";
import { orderDishes, orderPayments, type OrderDish, type OrderMoney } from "./guest-table.js";

export interface OrderView extends OrderMoney {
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
  dishes: OrderDish[];
  paid: string;
}

@customElement("collection-details")
export class CollectionDetails extends LitElement {
  static override styles = [
    customerMenuPageStyles,
    css`
      .guest-order {
        text-align: start;
        margin-block-end: var(--wt-space-4);
      }
      [slot="order"] .order-line {
        grid-auto-rows: auto;
      }
    `,
  ];
  @property({ attribute: false }) rows?: TemplateResult;
  override render() {
    return html`<div slot="order" class="guest-order">${this.rows}</div>`;
  }
}

function details(order: OrderView, language: string, text: Record<string, string>) {
  const cancelled = order.state === "cancelled";
  const money = (value: string) => formatMoney(value, language);
  return html`<collection-details
    .rows=${html`
      ${orderDishes(order.dishes, language, money, cancelled ? text.cancelledFree : undefined)}
      ${order.cancelledDishes ? orderDishes(order.cancelledDishes, language, money, text.cancelledFree) : nothing}
      ${orderPayments(cancelled ? { ...order, total: "0.00" } : order, language, text.toReturn!)}
    `}
  ></collection-details>`;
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
    ${details(order, language, text)}`;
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
    <section role=${order.number == null ? "status" : nothing}>
      ${returned(order.refunded, text.cardReturn!)}
      ${returned(order.refundedCash, text.restaurantReturned!)}
      ${order.refundDeclined ? html`<p>${order.refunded || order.refundedCash ? text.restaurantReturnRest : text.restaurantReturn}</p>` : nothing}
    </section>
    ${order.number == null ? nothing : details(order, language, text)}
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
