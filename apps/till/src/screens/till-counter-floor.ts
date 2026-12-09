import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles, TickingClock } from "@waitron/ui";
import { firstReadNoticeBaseStyles, listReadShapes } from "@waitron/ui/src/first-read-notice.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import type { TillLiveConnection } from "../api/live-connection.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import type { CounterWaitingOrder, HeldOrderSummary } from "../api/orders-api.js";
import { t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import {
  preparationFinished,
  readyToHandOver,
  watchCounterOrders,
} from "../state/counter-ready.js";
import { POS_WIDE } from "../widgets/chooser-styles.js";
import { floorJobListStyles, transferJobs } from "./floor-job-list.js";
import { orderColumnWidth } from "./order-column-styles.js";
import "../widgets/counter-waiting.js";
import "../widgets/held-orders.js";

export const COUNTER_LIST_WIDTH = css`700px`;

type FloorOrder = CounterWaitingOrder | HeldOrderSummary;
type CounterSection = "ready" | "preparing" | "parked";

const headings = {
  ready: "counter.floor_ready",
  preparing: "counter.floor_preparing",
  parked: "counter.floor_parked_heading",
} satisfies Record<CounterSection, StringKey>;

function isHeld(order: FloorOrder): order is HeldOrderSummary {
  return "partyId" in order;
}

function sectionFor(order: FloorOrder): CounterSection {
  if (!isHeld(order)) return readyToHandOver(order) ? "ready" : "preparing";
  if (order.sentAt == null) return "parked";
  return preparationFinished(order.counts) ? "ready" : "preparing";
}

function sectionTime(order: FloorOrder, section: CounterSection): string {
  if (section === "ready") return order.readyAt ?? order.sentAt ?? order.openedAt;
  if (section === "preparing") return order.sentAt ?? order.openedAt;
  return order.openedAt;
}

@customElement("till-counter-floor")
export class TillCounterFloor extends LitElement {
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
        max-inline-size: ${COUNTER_LIST_WIDTH};
        margin-inline: auto;
      }
      .list {
        display: flex;
        flex-direction: column;
        flex: 1;
        min-block-size: 0;
        overflow: auto;
      }
      .sections {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        flex: 1;
        align-content: start;
      }
      section[data-empty] {
        display: none;
      }
      @media ${unsafeCSS(POS_WIDE)} {
        :host {
          max-inline-size: none;
        }
        .sections {
          grid-template-columns: repeat(3, minmax(0, 1fr));
          align-content: stretch;
        }
        section + section {
          border-inline-start: var(--wt-field-line-width) solid var(--wt-color-border);
        }
        section[data-empty] {
          display: block;
        }
        .new-order wt-button {
          inline-size: min(100%, var(--order-column-width));
          justify-self: end;
        }
      }
      h2 {
        margin: 0;
        padding: var(--wt-space-3) var(--wt-space-4) calc(var(--wt-space-3) / 2);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
        letter-spacing: var(--wt-letter-spacing-caps);
        text-transform: uppercase;
      }
      h2 span {
        color: var(--wt-color-text-muted);
      }
      .new-order {
        display: var(--wt-counter-new-order-display, block);
        --wt-foot-action-height: var(--wt-field-height);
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
  /** The lists have not loaded because no box answers. */
  @property({ type: Boolean }) ordersUnreachable = false;
  @property({ attribute: false }) tables: TableState[] = [];
  @property({ attribute: false }) zones: FloorZone[] = [];
  @property({ type: Boolean }) canEditKitchenNote = false;
  @property({ type: Boolean }) canMoveStation = false;

  readonly #clock = new TickingClock(this, 15_000);
  #watch?: { stop(): void };

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#watch?.stop();
    this.#watch = undefined;
    super.disconnectedCallback();
  }

  override updated(changed: PropertyValues<this>): void {
    if (!this.isConnected || (this.#watch !== undefined && !changed.has("live"))) return;
    this.#watch?.stop();
    const run = () => this.refresh?.();
    this.#watch = watchCounterOrders(this.live, run);
    if (!this.live?.up) run();
  }

  #waitingRows(orders: CounterWaitingOrder[], ready: boolean) {
    return html`<till-counter-waiting
      floor
      ?ready=${ready}
      .orders=${orders}
      .now=${this.#clock.now}
      .canEditKitchenNote=${this.canEditKitchenNote}
      .canMoveStation=${this.canMoveStation}
      @waiting-order-open=${(event: Event) => {
        for (const list of this.renderRoot.querySelectorAll("till-counter-waiting"))
          if (list !== event.currentTarget) list.closePreview();
      }}
    ></till-counter-waiting>`;
  }

  #section(kind: CounterSection, orders: FloorOrder[]) {
    const groups: { held: HeldOrderSummary[]; waiting: CounterWaitingOrder[] }[] = [];
    for (const order of orders) {
      const held = isHeld(order);
      let group = groups.at(-1);
      if (group === undefined || held !== group.held.length > 0) {
        group = { held: [], waiting: [] };
        groups.push(group);
      }
      if (held) group.held.push(order);
      else group.waiting.push(order);
    }
    return html`<section aria-labelledby=${kind} ?data-empty=${orders.length === 0}>
      <h2 id=${kind}>${t(headings[kind])} <span>${orders.length}</span></h2>
      ${repeat(
        groups,
        ({ held, waiting }) => held[0]?.id ?? waiting[0]!.id,
        ({ held, waiting }) =>
          held.length > 0
            ? html`<till-held-orders
                floor
                ?ready=${kind === "ready"}
                .now=${this.#clock.now}
                .orders=${held}
                .tables=${this.tables}
                .zones=${this.zones}
              ></till-held-orders>`
            : this.#waitingRows(waiting, kind === "ready"),
      )}
    </section>`;
  }

  override render() {
    const orders = [
      ...this.waiting.filter(
        ({ zoneId, collectedAt }) => zoneId === this.zoneId && collectedAt === null,
      ),
      ...this.parked.filter(({ zoneId, partyId }) => zoneId === this.zoneId && partyId === null),
    ];
    const sections: Record<CounterSection, FloorOrder[]> = { ready: [], preparing: [], parked: [] };
    for (const order of orders) sections[sectionFor(order)].push(order);
    return html`
      <div class="list">
        ${transferJobs(this.incomingTransfers, this.#clock.now, this.zoneId)}
        ${
          orders.length === 0 && this.ordersUnreachable
            ? html`<div class="first-content-read">${listReadShapes()}</div>`
            : nothing
        }
        <div class="sections">
          ${(["ready", "preparing", "parked"] as const).map((kind) =>
            this.#section(
              kind,
              sections[kind].sort((left, right) => {
                const time = sectionTime(left, kind).localeCompare(sectionTime(right, kind));
                return (kind === "ready" ? -time : time) || left.orderNumber - right.orderNumber;
              }),
            ),
          )}
        </div>
      </div>
      <wt-foot-button-bar class="new-order">
        <wt-button
          variant="primary"
          size="lg"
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
  }
}
