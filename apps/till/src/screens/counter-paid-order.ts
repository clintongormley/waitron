import { transferMenuLabel } from "./counter-transfer-menu.js";
import { orderPreview } from "../widgets/order-preview.js";
import { trackDialog } from "../widgets/track-dialog.js";
import { orderLabelFor } from "../state/counter-paid-settlement.js";
import { compareDecimal, decimal, formatMoney } from "@waitron/shared";
import { billActionRow, orderBillSheet } from "./order-bill-sheet.js";
import {
  failedTillRead,
  firstReadFailed,
  watchFirstRead,
  type FirstReadView,
} from "../state/first-read.js";
import { firstOrderRead, firstReadNotice } from "../widgets/first-read-notice.js";
import { html, nothing, type TemplateResult } from "lit";
import type { TabLines } from "../api/kitchen-api.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";
import { clockTime, currentLocale, fill, t } from "../i18n/t.js";
import { readyToHandOver, watchCounterOrders } from "../state/counter-ready.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { counterHandOverButton, waitingScope } from "../widgets/counter-waiting.js";
import { remainingDishes } from "../widgets/items-paid.js";
import { orderLabel } from "../widgets/order-label.js";
import { namedOrderNumber } from "../widgets/order-number.js";
import { orderBack, orderColumn, orderTopBar, placeColumnPanels } from "./order-column.js";
import type { TillCounterScreen } from "./till-counter-screen.js";

export class CounterPaidOrder {
  order: CounterWaitingOrder | undefined;
  #starting: symbol | undefined;
  #confirming: string[] | undefined;
  #cancelling = false;
  #saleId: string | undefined;
  #canInvoice = false;
  #tab: TabLines | undefined;
  #stage: FirstReadView = "quiet";
  #watch: ReturnType<typeof watchCounterOrders> | undefined;
  #read: AbortController | undefined;

  constructor(private readonly host: TillCounterScreen) {
    host.addController({ hostDisconnected: () => this.#close() });
    host.addEventListener("open-paid-order", (event) => {
      const { id } = (event as CustomEvent<{ id: string }>).detail;
      if (this.#open(id)) this.#pane("paid-" + id);
    });
  }

  #open(id: string) {
    const { host } = this;
    const order = host.counterWaiting.find((row) => row.id === id);
    if (!order || order.status !== "settled" || order.closedDeferred) return false;
    if (this.order?.id !== id) {
      this.#close();
      this.order = order;
      this.#watch = watchCounterOrders(host.live, () => host.refreshFloorOrders?.());
      host.requestUpdate();
      void this.#load(id);
    }
    return true;
  }

  restore(pane: string | null) {
    const id = pane?.startsWith("paid-") ? pane.slice(5) : undefined;
    const listed = this.host.counterWaiting.some(
      (row) =>
        row.id === id && row.zoneId === this.host.selectedServiceZoneId && row.collectedAt === null,
    );
    if (id && listed && this.#open(id)) return true;
    if (this.order) {
      this.#close();
      this.host.requestUpdate();
    }
    return id === undefined;
  }

  #pane(pane: string | null) {
    this.host.dispatchEvent(
      new CustomEvent("counter-pane", { bubbles: true, composed: true, detail: { pane } }),
    );
  }

  async #load(id: string) {
    this.#read?.abort();
    this.#stage = "quiet";
    this.host.requestUpdate();
    const read = (this.#read = new AbortController());
    const stop = watchFirstRead((stage) => {
      this.#stage = stage;
      this.host.requestUpdate();
    });
    read.signal.addEventListener("abort", stop, { once: true });
    const limit = limited(TABLE_REQUEST_LIMIT_MS, read.signal);
    if (this.order?.collection || (this.host.fullInvoices && this.host.canEditKitchenNote)) {
      const invoice = limited(TABLE_REQUEST_LIMIT_MS, read.signal);
      void this.host.api
        .getFindBill(id, { signal: invoice.signal })
        .then(
          (bill) => {
            if (this.#read !== read) return;
            this.#canInvoice = bill.invoiceType === "F2" && !bill.reissued;
            this.#saleId = bill.saleId;
            this.host.requestUpdate();
          },
          () => undefined,
        )
        .finally(invoice.done);
    }
    try {
      const tab = await this.host.api.getTabLines(id, { signal: limit.signal });
      if (read !== this.#read) return;
      if (tab.settled) this.#tab = tab;
      else this.#stage = { failed: "counter.dishes_failed" };
    } catch (error) {
      if (read === this.#read) this.#stage = failedTillRead(error, "counter.dishes_failed");
    } finally {
      stop();
      limit.done();
      this.host.requestUpdate();
    }
  }

  #close() {
    this.#watch?.stop();
    this.#watch = undefined;
    this.#read?.abort();
    this.#read = undefined;
    this.order = undefined;
    this.#starting = undefined;
    this.#confirming = undefined;
    this.#cancelling = false;
    this.#tab = undefined;
    this.#saleId = undefined;
    this.#canInvoice = false;
  }

  back() {
    this.#close();
    this.#pane(null);
    this.host.requestUpdate();
  }

  sync() {
    if (!this.order) return;
    this.order = this.host.counterWaiting.find((row) => row.id === this.order?.id);
    if (!this.order || this.order.status !== "settled" || this.order.closedDeferred) this.back();
  }

  render(message: TemplateResult | typeof nothing) {
    const { host, order } = this;
    if (!order) return;
    const { id } = order;
    const saleId = this.#saleId;
    const send = (type: string) =>
      host.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail: { id } }));
    const run = (type: "start-collection-now" | "cancel-refunded-collection") => {
      if (this.#starting) return;
      const attempt = (this.#starting = Symbol());
      host.requestUpdate();
      const done = (ok: boolean) => {
        if (attempt !== this.#starting) return;
        this.#starting = undefined;
        if (ok) this.back();
        else host.requestUpdate();
      };
      host.dispatchEvent(
        new CustomEvent(type, {
          bubbles: true,
          composed: true,
          detail: { id, done },
        }),
      );
    };
    const receipt = (saleId: string, cancelCollection: boolean) =>
      host.dispatchEvent(
        new CustomEvent("paid-order-receipt", {
          bubbles: true,
          composed: true,
          detail: { saleId, id, cancelCollection, current: () => this.#saleId === saleId },
        }),
      );
    const refunded =
      order.collection &&
      order.collectedAt === null &&
      compareDecimal(decimal(order.total), decimal("0.00")) === 0;
    const cancellable = refunded && host.canEditKitchenNote;
    if (!cancellable || host.ordersUnreachable) this.#cancelling = false;
    const askCancel = (asking: boolean) => {
      this.#cancelling = asking;
      host.requestUpdate();
    };
    const transferLabel = transferMenuLabel(
      id,
      host.sentTransfers,
      host.incomingTransfers,
      this.#tab?.transferableFood === true,
    );
    const items = [
      host.canEditKitchenNote &&
      order.collection &&
      (order.collection.releasedAt === null || order.unsentLineIds?.length)
        ? billActionRow("counter.start_now", () => run("start-collection-now"), {
            action: "start-now",
            direct: true,
            disabled: this.#starting !== undefined || host.ordersUnreachable,
          })
        : nothing,
      saleId && this.#canInvoice && host.fullInvoices && host.canEditKitchenNote
        ? billActionRow("invoice.full", () => receipt(saleId, false), { hook: "invoice" })
        : nothing,
      host.canEditKitchenNote
        ? billActionRow("kitchen_note.menu_title", () => send("edit-waiting-kitchen-note"), {
            action: "kitchen-note",
          })
        : nothing,
      !order.collection && order.collectedAt === null && transferLabel
        ? billActionRow(
            "department_transfer.move",
            () =>
              host.dispatchEvent(
                new CustomEvent("open-transfers", {
                  bubbles: true,
                  composed: true,
                  detail: { paidId: id, label: title },
                }),
              ),
            { action: "transfers", label: transferLabel },
          )
        : nothing,
      host.canMoveStation && order.movableDishes.length
        ? billActionRow("table.move_station_heading", () => send("move-waiting-order"), {
            action: "move-station",
          })
        : nothing,
      cancellable
        ? billActionRow("counter.cancel_order", () => askCancel(true), {
            action: "cancel-refunded",
            disabled: this.#starting !== undefined || host.ordersUnreachable,
          })
        : nothing,
      saleId && order.collection && order.collectedAt === null && !refunded
        ? billActionRow("counter.cancel_collection", () => receipt(saleId, true), {
            action: "cancel-collection",
            disabled: this.#starting !== undefined || host.ordersUnreachable,
          })
        : nothing,
    ] as const;
    const name = orderLabel(order);
    const title = [orderLabelFor(order.orderNumber), name].filter(Boolean).join(" · ");
    const ids = order.unsentLineIds;
    const unsent = order.items.filter((item) => ids?.includes(item.lineId));
    const manual =
      order.collection?.releasedAt &&
      ids?.length &&
      ids.length === unsent.length &&
      order.counts.waiting === 0 &&
      order.counts.held === 0 &&
      order.collectedAt === null;
    const ready = (readyToHandOver(order) || manual) && !host.ordersUnreachable;
    const confirm = (selection?: string[]) => {
      this.#confirming = selection;
      host.requestUpdate();
    };
    const handOver = () => (manual ? confirm(ids) : send("hand-over-order"));
    if (
      !ready ||
      !manual ||
      this.#confirming?.length !== ids.length ||
      !this.#confirming.every((line) => ids.includes(line))
    )
      this.#confirming = undefined;
    const confirmedUnsent = this.#confirming;
    return orderColumn({
      wide: host.wide,
      menuOpen: false,
      orderId: order.id,
      label: host.zoneName,
      top: orderTopBar({
        back: orderBack(host.zoneName, this.#starting !== undefined, () => this.back()),
        inert: false,
        title: html`<span slot="title" class="order-title"
          >${namedOrderNumber(order.orderNumber, name, order)}</span
        >`,
        actions: items.some((item) => item !== nothing)
          ? orderBillSheet({
              heading: `${title} · ${formatMoney(order.total, currentLocale())}`,
              items,
              place: () => placeColumnPanels(host.renderRoot, host.wide),
            })
          : nothing,
      }),
      rows: html` ${
        order.collection
          ? html`<wt-menu-row
              class="collection-summary"
              divider
              .label=${clockTime(Date.parse(order.collection.wantedAt))}
              .description=${fill(t("paid.counter_paid_order"), { order: t("counter.online") })}
              .value=${formatMoney(order.total, currentLocale())}
            ></wt-menu-row>`
          : nothing
      }
      ${
        this.#tab
          ? remainingDishes(undefined, this.#tab.lines, this.#tab.setMenus)
          : firstReadFailed(this.#stage)
            ? firstReadNotice(this.#stage, () => this.#load(id), true)
            : firstOrderRead(this.#stage)
      }`,
      dialogs: confirmedUnsent
        ? html`<wt-dialog
            ${trackDialog()}
            data-unsent
            .open=${true}
            .heading=${fill(t(order.label ? "waiting.hand_over_named" : "waiting.hand_over_title"), { order: order.label || orderLabelFor(order.orderNumber) })}
            @wt-close=${() => confirm()}
          >
            <p>${t(unsent.length === 1 ? "counter.unsent_ready_one" : "counter.unsent_ready")}</p>
            <div class="order-preview">${orderPreview(unsent)}</div>
            <wt-form-actions slot="footer">
              <wt-button slot="cancel" variant="secondary" @click=${() => confirm()}
                >${t("action.back")}</wt-button
              >
              <wt-button
                variant="primary"
                @click=${() => {
                  confirm();
                  host.dispatchEvent(
                    new CustomEvent("hand-over-order", {
                      bubbles: true,
                      composed: true,
                      detail: { id, confirmedUnsent },
                    }),
                  );
                }}
                >${t("waiting.hand_over")}</wt-button
              >
            </wt-form-actions>
          </wt-dialog>`
        : this.#cancelling
          ? html`<wt-dialog
              ${trackDialog()}
              data-cancel-order
              .open=${true}
              .heading=${fill(t("counter.cancel_order_title"), { order: title })}
              @wt-close=${() => askCancel(false)}
            >
              <div class="order-preview">${orderPreview(order.items)}</div>
              <wt-form-actions slot="footer">
                <wt-button slot="cancel" variant="secondary" @click=${() => askCancel(false)}
                  >${t("action.back")}</wt-button
                >
                <wt-button
                  variant="danger"
                  @click=${() => {
                    askCancel(false);
                    run("cancel-refunded-collection");
                  }}
                  >${t("counter.cancel_order")}</wt-button
                >
              </wt-form-actions>
            </wt-dialog>`
          : nothing,
      foot: html`${
        ready || message !== nothing
          ? html`<wt-foot-button-bar data-order-foot-bar>
              ${message}
              ${ready ? counterHandOverButton(waitingScope(order), "primary", handOver) : nothing}
            </wt-foot-button-bar>`
          : nothing
      }`,
    });
  }
}
