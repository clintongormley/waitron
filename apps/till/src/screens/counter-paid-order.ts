import { formatMoney } from "@waitron/shared";
import { billActionRow, orderBillSheet } from "./order-bill-sheet.js";
import { formMessage } from "@waitron/ui/src/components/wt-form-actions.js";
import { html, nothing, type TemplateResult } from "lit";
import type { TabLines } from "../api/kitchen-api.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { readyToHandOver, watchCounterOrders } from "../state/counter-ready.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { counterHandOverButton, waitingScope } from "../widgets/counter-waiting.js";
import { remainingDishes } from "../widgets/items-paid.js";
import { orderLabel } from "../widgets/order-label.js";
import { namedOrderNumber } from "../widgets/order-number.js";
import { orderColumn, orderTopBar, placeColumnPanels } from "./order-column.js";
import type { TillCounterScreen } from "./till-counter-screen.js";

export class CounterPaidOrder {
  order: CounterWaitingOrder | undefined;
  #saleId: string | undefined;
  #tab: TabLines | null | undefined;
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
    const read = (this.#read = new AbortController());
    const limit = limited(TABLE_REQUEST_LIMIT_MS, read.signal);
    if (this.host.fullInvoices && this.host.canEditKitchenNote) {
      const invoice = limited(TABLE_REQUEST_LIMIT_MS, read.signal);
      void this.host.api
        .getFindBill(id, { signal: invoice.signal })
        .then(
          (bill) => {
            if (this.#read !== read || bill.invoiceType !== "F2" || bill.reissued) return;
            this.#saleId = bill.saleId;
            this.host.requestUpdate();
          },
          () => undefined,
        )
        .finally(invoice.done);
    }
    try {
      const tab = await this.host.api.getTabLines(id, { signal: limit.signal });
      if (read === this.#read) this.#tab = tab.settled ? tab : null;
    } catch {
      if (read === this.#read) this.#tab = null;
    } finally {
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
    this.#tab = undefined;
    this.#saleId = undefined;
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
    const items = [
      saleId
        ? billActionRow(
            "invoice.full",
            () =>
              host.dispatchEvent(
                new CustomEvent("paid-counter-receipt", {
                  bubbles: true,
                  composed: true,
                  detail: { saleId, id, current: () => this.#saleId === saleId },
                }),
              ),
            { hook: "invoice" },
          )
        : nothing,
      host.canEditKitchenNote
        ? billActionRow("kitchen_note.menu_title", () => send("edit-waiting-kitchen-note"), {
            action: "kitchen-note",
          })
        : nothing,
      host.canMoveStation && order.movableDishes.length
        ? billActionRow("table.move_station_heading", () => send("move-waiting-order"), {
            action: "move-station",
          })
        : nothing,
    ] as const;
    const ready = readyToHandOver(order) && !host.ordersUnreachable;
    return orderColumn({
      wide: host.wide,
      menuOpen: false,
      orderId: order.id,
      label: host.zoneName,
      top: orderTopBar({
        inert: false,
        backLabel: host.zoneName || t("counter.floor_back"),
        back: () => this.back(),
        title: html`<span slot="title" class="order-title"
          >${namedOrderNumber(order.orderNumber, orderLabel(order), order)}</span
        >`,
        actions: items.some((item) => item !== nothing)
          ? orderBillSheet({
              heading: waitingScope(order) + " · " + formatMoney(order.total, currentLocale()),
              items,
              place: () => placeColumnPanels(host.renderRoot, host.wide),
            })
          : nothing,
      }),
      rows: html`${this.#tab ? remainingDishes(t("table.sent_title"), this.#tab.lines, this.#tab.setMenus, undefined, true) : nothing}`,
      foot: html`${
        ready || message !== nothing || this.#tab === null
          ? html`<wt-foot-button-bar data-order-foot-bar>
              ${message} ${this.#tab === null ? formMessage(t("table.error"), "message") : nothing}
              ${
                ready
                  ? counterHandOverButton(waitingScope(order), "primary", () =>
                      send("hand-over-order"),
                    )
                  : nothing
              }
            </wt-foot-button-bar>`
          : nothing
      }`,
    });
  }
}
