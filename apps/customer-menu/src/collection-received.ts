import { formMessage, formMessageStyles } from "@waitron/ui-core/components/wt-form-actions";
import { saveCollectionValue } from "./collection-send.js";
import { rememberOrder } from "./collection-navigation.js";
import { formatClockTime, formatMoney, type guestMenuWords } from "@waitron/shared";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { customerMenuPageStyles } from "./customer-menu-page-styles.js";
import { orderDishes, orderPayments, type OrderDish, type OrderMoney } from "./guest-table.js";

export interface OrderView extends OrderMoney {
  departmentId?: string;
  departmentName?: string;
  language: string;
  progress?: "received" | "preparing" | "ready" | "collected";
  state: string;
  at: string;
  basket?: ChangedOrder["basket"];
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
    ${departmentLabel(order, text.collectFrom!)}
    ${address ? html`<div>${address}<a href=${"https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(address)} rel="noreferrer" target="_blank">${text.map}</a></div>` : ""}
    ${details(order, language, text)}`;
}

export async function focusCancel(panel: HTMLElement, change?: boolean) {
  const button = panel.querySelector<HTMLElementTagNameMap["wt-button"]>(
    change === false ? "[data-cancel]" : "wt-foot-button-bar wt-button",
  );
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

function orderQuestion(
  change: boolean,
  paid: string,
  language: string,
  text: Record<string, string>,
  busy: boolean,
  keep: () => void,
  send: () => void,
) {
  return html`<b
      class="cancel-question"
      tabindex="-1"
      slot="message"
      aria-describedby=${change ? "change-terms" : nothing}
      >${change ? text.changeQuestion : text.cancelQuestion}</b
    >
    ${change ? html`<span slot="message" id="change-terms">${text.changeTerms!.replace("{price}", formatMoney(paid, language))}</span>` : nothing}
    <wt-button ?disabled=${busy} @click=${keep}>${text.keepOrder}</wt-button>
    <wt-button ?loading=${busy} @click=${send}
      >${change ? text.confirmChange : text.confirmCancel}</wt-button
    >`;
}

export async function cancelCollection(key: string, submissionId: string, change: boolean) {
  const response = await fetch("/_order/api/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({ submissionId, change: change || undefined }),
    signal: AbortSignal.timeout(10000),
  });
  const reply = (await response.json()) as OrderView & {
    error?: { code: string; params?: { phone: string | null } };
  };
  if (response.ok && reply.state === "cancelled") return reply;
  if (reply.error?.code === "order.refund_unavailable")
    return { message: change ? "changeFailed" : "cancelFailed", phone: reply.error.params?.phone };
  return {
    message:
      reply.error?.code === "order.cannot_cancel"
        ? change
          ? "cannotChange"
          : "cannotCancel"
        : change && reply.error?.code === "ordering.not_open"
          ? "paused"
          : "checkFailed",
    phone: null,
  };
}

export interface ChangedOrder {
  id: string;
  paid: string;
  basket: {
    wantedAt: string;
    menuVersionId: string;
    lines: import("./customer-menu-basket.js").CollectionLines;
  };
}
export function prepareChange(
  key: string,
  result: ChangedOrder,
  number: number | null,
  keys: import("./collection-page.js").CollectionKeys,
) {
  rememberOrder(key, number);
  const { wantedAt, menuVersionId } = result.basket;
  saveCollectionValue(keys.time, wantedAt + "|" + menuVersionId);
  saveCollectionValue(keys.order, key);
}

export function orderActions({
  change,
  asking,
  cancelling,
  cancelError,
  cancelPhone,
  canChange,
  canCancel,
  view,
  language,
  text,
  ask,
  send,
  back,
}: {
  change: boolean;
  asking: boolean;
  cancelling: boolean;
  cancelError: string;
  cancelPhone: string | null | undefined;
  canChange: boolean;
  canCancel: boolean;
  view: OrderView;
  language: string;
  text: Record<string, string>;
  ask: (value: boolean, changing?: boolean) => void;
  send: () => void;
  back: (recoverable: boolean) => void;
}) {
  return html` <style>
      ${formMessageStyles.cssText}
    </style>
    <wt-foot-button-bar class="cancel-actions">
      ${cancelError ? formMessage(text[cancelError === "paused" ? "changeFailed" : cancelError]!, "message") : ""}
      ${cancelError === "cancelFailed" || cancelError === "changeFailed" ? callRestaurant(cancelPhone, text.callRestaurant!) : ""}
      ${
        asking
          ? orderQuestion(change, view.paid, language, text, cancelling, () => ask(false), send)
          : html` ${canChange ? html`<wt-button icon="pencil" @click=${() => ask(true, true)}>${text.changeOrder}</wt-button>` : ""}
              ${canCancel && cancelError !== "changeFailed" ? html`<wt-button data-cancel @click=${() => ask(true)}>${text.cancelOrder}</wt-button>` : ""}
              <wt-button @click=${() => back(true)}>${text.backToMenu}</wt-button>`
      }
    </wt-foot-button-bar>`;
}

function departmentLabel(order: OrderView, label: string) {
  return order.departmentName
    ? html`<div>${label.replace("{name}", () => order.departmentName!)}</div>`
    : nothing;
}

export function declinedOrder(order: OrderView, language: string, text: Record<string, string>) {
  const money = (value: string) => formatMoney(value, language);
  return html`${departmentLabel(order, text.orderAtDepartment!)}
    <collection-details
      .rows=${html`
        ${orderDishes(order.dishes, language, money)}
        <strong class="order-summary"
          ><span>${text.orderTotal}</span><span>${money(order.total)}</span></strong
        >
      `}
    ></collection-details>`;
}
export const orderSummary = (
  language: string,
  text: Record<string, string>,
  saved: { name: string; email: string; summary?: string; dishes?: string[] },
  total?: string,
  menuButton?: TemplateResult,
  view?: OrderView,
  amount?: string,
) =>
  html`<style>
      ${formMessageStyles.cssText}
    </style>
    ${menuButton}
    <h2 tabindex="-1">${text.yourOrder}</h2>
    <strong class="retry-time">${saved.summary}</strong>
    ${
      view && view.total === amount
        ? declinedOrder(view, language, text)
        : html`${view ? departmentLabel(view, text.orderAtDepartment!) : nothing}
            ${saved.dishes?.map((dish) => html`<div>${dish}</div>`)}
            <div>${text.orderTotal}<span>${total}</span></div>`
    }
    <wt-input readonly label=${text.collectionName!} .value=${saved.name}></wt-input>
    <wt-input readonly label=${text.receiptEmail!} .value=${saved.email}></wt-input> `;
