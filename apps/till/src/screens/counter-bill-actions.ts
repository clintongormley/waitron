import { transferMenuRow } from "./counter-transfer-menu.js";
import { storedListing } from "../state/adjust-target.js";
import { moveTitle } from "../widgets/held-orders.js";
import { formatMoney } from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";
import { orderLabelFor } from "../state/counter-paid-settlement.js";
import { namedOrderNumber } from "../widgets/order-number.js";
import { kitchenNoteActionRow } from "../widgets/table-party-actions.js";
import { billActionRow, orderBillSheet } from "./order-bill-sheet.js";
import type { TillCounterScreen } from "./till-counter-screen.js";
import { html, nothing, type TemplateResult } from "lit";
import "../widgets/bill-name-dialog.js";
import type { BillNameDetail } from "../widgets/bill-name-dialog.js";
import type { TillBasket } from "../widgets/basket.js";

export function counterNameDialog(
  basket: TillBasket,
  billLabel: string,
  retry: string | undefined,
  close: (label?: string) => void,
) {
  const { store } = basket;
  const visit = store.loadGeneration;
  return html`<till-bill-name-dialog
    counter
    .bill=${billLabel}
    .value=${retry ?? store.label}
    .savedValue=${store.label}
    .panelInset=${basket.readOrderSheetInsets?.().start ?? 0}
    @bill-name-cancel=${() => close()}
    @bill-name-confirm=${(event: CustomEvent<BillNameDetail>) => {
      const label = event.detail.name;
      if (!label || visit !== store.loadGeneration) return;
      close(label);
      if (!store.persisted) store.label = label;
      else
        basket.dispatchEvent(
          new CustomEvent("park-order", {
            bubbles: true,
            composed: true,
            detail: { label, correctName: true },
          }),
        );
    }}
  ></till-bill-name-dialog>`;
}

export function counterTicketTitle(screen: TillCounterScreen, title: string | TemplateResult) {
  const review = screen.store.lines.find((line) => line.placementReview)?.placementReview;
  return html`<div slot="counter-title" class="counter-heading" id="counter-title" tabindex="-1">
      <span class="order-title">${title}</span>
    </div>
    ${
      review
        ? html`
            <wt-banner
              slot="counter-warning"
              tone="warning"
              .message=${fill(t("floor.destination_check"), { place: review.place })}
            ></wt-banner>
          `
        : nothing
    }`;
}

export function counterTitles(screen: TillCounterScreen, amount: string | null) {
  const number = screen.heldOrderNumber ?? screen.roundNumber;
  const name = screen.heldOrderName;
  const label = number === undefined ? t("counter.floor_new") : orderLabelFor(number);
  const listing = [...screen.heldOrders, ...screen.counterWaiting].find(
    (o) => o.id === screen.store.id,
  );
  return {
    title: namedOrderNumber(number, name, listing) ?? t("counter.floor_new"),
    label,
    orderLabel: [label, name].filter(Boolean).join(" · "),
    heading: [label, name, amount === null ? null : formatMoney(amount, currentLocale())]
      .filter(Boolean)
      .join(" · "),
  };
}

export function moveDisplayed(screen: TillCounterScreen) {
  const { store } = screen;
  const id = store.id;
  const move = async () => {
    await screen.updateComplete;
    if (!screen.isConnected || store.id !== id) return;
    const picker = screen.shadowRoot?.querySelector("till-held-orders");
    const focus = () =>
      screen.shadowRoot
        ?.querySelector("till-basket")
        ?.shadowRoot?.querySelector(".bill-menu")
        ?.shadowRoot?.querySelector("button")
        ?.focus();
    const order = screen.heldOrders.find((row) => row.id === id);
    picker?.openPicker({
      id,
      bill: order ? moveTitle(order) : counterTitles(screen, null).heading,
      focus,
    });
  };
  screen.dispatchEvent(
    new CustomEvent("park-order", {
      bubbles: true,
      composed: true,
      detail: { move, label: store.label },
    }),
  );
}

export function discardDisplayed(screen: TillCounterScreen) {
  screen.dispatchEvent(
    new CustomEvent("discard-order", {
      bubbles: true,
      composed: true,
      detail: { id: screen.store.id, discarded: () => screen.returnToOverview() },
    }),
  );
}

export function counterMovePicker(screen: TillCounterScreen) {
  return html`<till-held-orders
    .tables=${screen.tables}
    .zones=${screen.zones}
  ></till-held-orders>`;
}

export function counterUnsent(screen: TillCounterScreen): boolean {
  const { store, heldOrders, setMenuBill } = screen;
  if (!store.persisted) return true;
  const listing = storedListing(store, screen.storedLines);
  if (!listing) return false;
  // A set-menu charge gets a send time when saved, even before its dishes go to the kitchen.
  const charges =
    heldOrders.find((order) => order.id === store.id)?.partyId === null
      ? setMenuBill?.setMenus
      : undefined;
  return listing.lines.every(
    (row) =>
      row.state === null &&
      row.firedAt === null &&
      (row.sentAt === null || charges?.some(({ lineId }) => lineId === row.id)),
  );
}

export function counterBillActions(
  basket: TillBasket,
  busy: boolean,
  discount?: () => void,
  rename?: () => void,
) {
  const invoice = basket.counterInvoice;
  const emit = (name: string) => (event: Event) =>
    event.currentTarget?.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
  return orderBillSheet({
    heading: basket.counterHeading,
    place: basket.placeOrderPanels,
    items: [
      invoice
        ? billActionRow("invoice.full", emit("choose-invoice"), {
            action: "full-invoice",
            disabled: busy || invoice.disabled,
          })
        : nothing,
      rename ? billActionRow("counter.name_order", rename, { disabled: busy }) : nothing,
      kitchenNoteActionRow(
        basket.store.kitchenNote,
        () => basket.shadowRoot?.querySelector("till-order-kitchen-note")?.openEditor("menu"),
        busy,
      ),
      discount ? billActionRow("table.discount_bill", discount, { hook: "discount" }) : nothing,
      basket.counterTicket && basket.store.lineCount
        ? billActionRow("held.move_to_table", emit("counter-move"), {
            action: "move",
            disabled: busy,
          })
        : nothing,
      basket.transfer
        ? transferMenuRow(basket, basket.transfer.source, basket.transfer.label, busy)
        : nothing,
      basket.canDefer
        ? billActionRow(
            "deferred_close.title",
            () =>
              basket.dispatchEvent(
                new CustomEvent("counter-bill-pay", {
                  bubbles: true,
                  composed: true,
                  detail: { defer: true },
                }),
              ),
            {
              action: "defer",
              disabled: busy || basket.paymentUnconfirmed,
              description: basket.paymentUnconfirmed ? t("deferred_close.payment_unconfirmed") : "",
            },
          )
        : nothing,
      basket.counterClose
        ? billActionRow(
            "close_without_paying.title",
            () =>
              basket.dispatchEvent(
                new CustomEvent("close-without-paying", {
                  bubbles: true,
                  composed: true,
                  detail: { workingOrderId: basket.store.id, counterLabel: basket.counterClose },
                }),
              ),
            {
              action: "close-without-paying",
              disabled: busy || basket.paymentUnconfirmed,
            },
          )
        : nothing,
      basket.counterTicket &&
      !basket.readOnly &&
      !basket.counterRound &&
      basket.store.lineCount &&
      basket.counterUnsent
        ? billActionRow("counter.cancel_order", emit("counter-discard"), {
            action: "discard",
            direct: true,
            disabled: busy,
          })
        : nothing,
    ],
  });
}
