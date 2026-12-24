import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles, TickingClock } from "@waitron/ui";
import { firstReadNoticeBaseStyles, listReadShapes } from "@waitron/ui/src/first-read-notice.js";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import type { TillLiveConnection } from "../api/live-connection.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import type { CounterWaitingOrder, HeldOrderSummary } from "../api/orders-api.js";
import { t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { watchCounterOrders } from "../state/counter-ready.js";
import {
  counterFloorRows,
  isHeldCounterOrder,
  sortCounterSection,
  type CounterFloorOrder,
  type CounterSection,
} from "../state/counter-zone-summaries.js";
import { firstReadNotice } from "../widgets/first-read-notice.js";
import { RefusalFoot } from "../widgets/refusal-box.js";
import { POS_WIDE } from "../widgets/chooser-styles.js";
import { floorJobListStyles, transferJobs } from "./floor-job-list.js";
import { AllZonesPaging, ZonePageKeys } from "./floor-zone-paging.js";
import { orderColumnWidth } from "./order-column-styles.js";
import "../widgets/counter-waiting.js";
import "../widgets/held-orders.js";

const sectionOrder = ["ready", "preparing", "later", "parked"] as const;
const headings = {
  ready: "counter.floor_ready",
  preparing: "counter.floor_preparing",
  later: "counter.floor_later",
  parked: "counter.floor_parked_heading",
} satisfies Record<CounterSection, StringKey>;

@customElement("till-counter-sections")
class TillCounterSections extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeBaseStyles,
    css`
      :host {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        flex: 1;
        align-content: start;
      }
      section[data-empty],
      .first-content-read {
        display: none;
      }
      @media ${unsafeCSS(POS_WIDE)} {
        :host {
          grid-template-columns: repeat(3, minmax(0, 1fr));
          grid-template-rows: auto 1fr;
          grid-auto-flow: column;
          grid-auto-columns: minmax(0, 1fr);
          align-content: stretch;
        }
        section[aria-labelledby="ready"],
        section[aria-labelledby="preparing"]:has(+ section[aria-labelledby="parked"]),
        section[aria-labelledby="parked"] {
          grid-row: span 2;
        }
        section + section {
          border-inline-start: var(--wt-field-line-width) solid var(--wt-color-border);
        }
        section[data-empty],
        .first-content-read {
          display: block;
        }
      }
      h2 {
        margin: 0;
        display: flex;
        align-items: center;
        gap: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
        min-block-size: var(--wt-dropdown-row-height);
        padding-inline: var(--wt-space-4);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        letter-spacing: var(--wt-letter-spacing-caps);
        text-transform: uppercase;
      }
      h2 span {
        color: var(--wt-color-text-muted);
      }
      .first-content-read {
        margin-inline: var(--wt-space-3);
      }
    `,
  ];

  @property({ attribute: false }) orders: Record<CounterSection, CounterFloorOrder[]> = {
    ready: [],
    preparing: [],
    later: [],
    parked: [],
  };
  @property({ type: Boolean }) ordersUnread = false;
  @property({ type: Boolean }) showShapes = false;

  override render() {
    return sectionOrder.map((kind) => {
      const orders = this.orders[kind];
      if (kind === "later" && !orders.length) return nothing;
      return html`<section aria-labelledby=${kind} ?data-empty=${orders.length === 0}>
        <h2 id=${kind}>
          ${t(headings[kind])}${this.ordersUnread ? nothing : html` <span>${orders.length}</span>`}
        </h2>
        ${this.showShapes ? html`<div class="first-content-read">${listReadShapes()}</div>` : nothing}
        ${orders.map(({ id }) => html`<slot name=${id}></slot>`)}
      </section>`;
    });
  }
}

@customElement("till-counter-floor")
export class TillCounterFloor extends LitElement {
  constructor() {
    super();
    new RefusalFoot(this, ".new-order", { steps: ".new-order" });
    // The shell holds the zone cycle; it marks the event taken when it pages.
    const page = (direction: -1 | 1) =>
      !this.dispatchEvent(
        new CustomEvent("zone-page", {
          detail: { direction },
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
    new AllZonesPaging(this, () => this.renderRoot.querySelector<HTMLElement>(".list"), page);
    new ZonePageKeys(this, page);
  }

  static override styles = [
    baseStyles,
    firstReadNoticeBaseStyles,
    floorJobListStyles,
    orderColumnWidth(":host"),
    css`
      :host {
        display: flex;
        flex-direction: column;
        block-size: 100%;
      }
      :is(till-counter-waiting, till-held-orders)[inert],
      .list[data-offline] > .transfer-jobs {
        opacity: 0.55;
      }
      .list {
        display: flex;
        flex-direction: column;
        flex: 1;
        min-block-size: 0;
        overflow: auto;
        touch-action: pan-y;
      }
      .list > .first-read-notice {
        margin-block-start: var(--wt-space-3);
        margin-inline: var(--wt-space-3);
      }
      @media ${unsafeCSS(POS_WIDE)} {
        .list > .first-content-read {
          display: none;
        }
        .new-order wt-button {
          inline-size: min(100%, var(--order-column-width) - 2 * var(--wt-space-3));
          justify-self: end;
        }
      }
      .new-order {
        display: var(--wt-counter-new-order-display, block);
        --wt-foot-action-font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
        --wt-foot-padding-inline: var(--wt-space-3);
        --wt-foot-padding-bottom: var(--wt-space-3);
      }
      .first-content-read {
        margin-inline: var(--wt-space-3);
      }
    `,
  ];

  @property({ attribute: false }) live?: TillLiveConnection;
  @property({ attribute: false }) refresh?: () => void;
  @property({ type: String }) zoneId = "";
  @property({ attribute: false }) waiting: CounterWaitingOrder[] = [];
  @property({ attribute: false }) incomingTransfers: readonly DepartmentTransfer[] = [];
  @property({ attribute: false }) parked: HeldOrderSummary[] = [];
  @property({ type: Boolean }) ordersUnreachable = false;
  @property({ type: Boolean }) ordersUnread = false;
  @property({ type: Boolean }) ordersReadFailed = false;
  @property({ attribute: false }) tables: TableState[] = [];
  @property({ attribute: false }) zones: FloorZone[] = [];
  @property({ type: Boolean }) canEditKitchenNote = false;
  @property({ type: Boolean }) canMoveStation = false;

  readonly #clock = new TickingClock(this, 15_000);
  #watch?: { stop(): void };
  #stopFirstRead?: () => void;
  @state() private firstRead: FirstReadView = "quiet";

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#watch?.stop();
    this.#watch = undefined;
    this.#clearFirstRead();
    super.disconnectedCallback();
  }

  #clearFirstRead(): void {
    this.#stopFirstRead?.();
    this.#stopFirstRead = undefined;
    this.firstRead = "quiet";
  }

  override willUpdate(): void {
    if (!this.isConnected) return;
    if (this.ordersUnread) {
      this.#stopFirstRead ??= watchFirstRead((stage) => (this.firstRead = stage));
    } else if (this.#stopFirstRead !== undefined) this.#clearFirstRead();
  }

  override updated(changed: PropertyValues<this>): void {
    if (!this.isConnected || (this.#watch !== undefined && !changed.has("live"))) return;
    this.#watch?.stop();
    const run = () => this.refresh?.();
    this.#watch = watchCounterOrders(this.live, run);
    if (!this.live?.up) run();
  }

  #row(order: CounterFloorOrder, kind: CounterSection) {
    if (isHeldCounterOrder(order))
      return html`<till-held-orders
        slot=${order.id}
        ?inert=${this.ordersUnreachable}
        ?ready=${kind === "ready"}
        .now=${this.#clock.now}
        .orders=${[order]}
        .tables=${this.tables}
        .zones=${this.zones}
      ></till-held-orders>`;
    return html`<till-counter-waiting
      slot=${order.id}
      ?inert=${this.ordersUnreachable}
      ?ready=${kind === "ready"}
      .orders=${[order]}
      .now=${this.#clock.now}
      .canEditKitchenNote=${this.canEditKitchenNote}
      .canMoveStation=${this.canMoveStation}
      @waiting-order-open=${(event: Event) => {
        for (const list of this.renderRoot.querySelectorAll("till-counter-waiting"))
          if (list !== event.currentTarget) list.closePreview();
      }}
    ></till-counter-waiting>`;
  }

  override render() {
    const rows = counterFloorRows(this.zoneId, this.waiting, this.parked);
    const sections: Record<CounterSection, CounterFloorOrder[]> = {
      ready: [],
      preparing: [],
      later: [],
      parked: [],
    };
    for (const { order, kind } of rows) sections[kind].push(order);
    for (const kind of sectionOrder) sortCounterSection(sections[kind], kind);
    // Moving a slot keeps the order's dialog and preview in the same connected widget.
    rows.sort((left, right) => left.order.id.localeCompare(right.order.id));
    const showShapes =
      rows.length === 0 &&
      this.ordersUnread &&
      (this.ordersUnreachable || this.firstRead !== "quiet");
    const showWaiting =
      this.ordersUnread &&
      this.firstRead === "waiting" &&
      !this.ordersUnreachable &&
      !this.ordersReadFailed;
    return html`
      <div class="list" ?data-offline=${this.ordersUnreachable}>
        ${transferJobs(this.incomingTransfers, this.#clock.now, this.zoneId, this.ordersUnreachable)}
        ${showWaiting ? firstReadNotice("waiting", undefined, true) : nothing}
        ${showShapes ? html`<div class="first-content-read">${listReadShapes()}</div>` : nothing}
        <till-counter-sections
          class="sections"
          .orders=${sections}
          .ordersUnread=${this.ordersUnread}
          .showShapes=${showShapes}
        >
          ${repeat(
            rows,
            ({ order }) => order.id,
            ({ order, kind }) => this.#row(order, kind),
          )}
        </till-counter-sections>
      </div>
      <wt-foot-button-bar class="new-order">
        <wt-button
          variant="primary"
          @click=${() => this.dispatchEvent(new Event("counter-new-order", { bubbles: true, composed: true }))}
          >${t("counter.floor_new")}</wt-button
        >
      </wt-foot-button-bar>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-counter-floor": TillCounterFloor;
    "till-counter-sections": TillCounterSections;
  }
}
