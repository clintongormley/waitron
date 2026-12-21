import { dangerIcon } from "@waitron/ui/src/danger-panel.js";
import { kitchenNoteLine } from "./row-text.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { kitchenAllergyBlock, kitchenAllergyStyles } from "./kitchen-allergy-block.js";
import { groupName } from "./group-name.js";
import { queueCrossRefs } from "./queue-crossrefs.js";
import { ContentLanguageController, type WtSegmentedControl } from "@waitron/ui";
import { LitElement, type TemplateResult, html, nothing } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { customElement, property, state } from "lit/decorators.js";
import {
  allergenIcons,
  CLOSE_ICON_PATH,
  TickingClock,
  baseStyles,
  registerIcons,
} from "@waitron/ui";
import { classifyBand, conjunctionList, type StationColour } from "@waitron/shared";
import { clockTime, currentLocale, fill, t } from "../i18n/t.js";
import { nutritionIconStyles } from "./nutrition-icons.js";
import { kitchenCard, kitchenCardStyles, kitchenOrderNote } from "./kitchen-card.js";
import { dishLine, dishLineParts, stationWorkLabel } from "./dish-format.js";
import {
  type CourseSection,
  type KitchenCard,
  type MergedQueueGroup,
  dishesAt,
  headingStage,
  isCounterOrder,
  kitchenCards,
  lateCards,
  overviewDishes,
  queueOrderPlaces,
  thousandthsToMake,
} from "../state/kitchen-cards.js";
import { overviewRows, rowsToMake } from "../state/kitchen-overview.js";
import { type ColumnKey, type ColumnState, STATION_COLUMNS } from "../state/kitchen-columns.js";
import { type BoardMeasure, columnsFit } from "../state/kitchen-board-fit.js";
import {
  BoardWidth,
  columnHeading,
  dishAllergens,
  dishModifiers,
  dishNote,
  heldPart,
  kitchenBoardStyles,
  kitchenDishName,
  measureBoard,
  overviewList,
} from "./kitchen-board-parts.js";
import { helpBadge, kitchenHelpStyles } from "./help-badge.js";
import { kitchenDeviceHeader, type KitchenHeaderBoard } from "./kitchen-device-header.js";
import { helpText } from "../i18n/help-strings.js";
import type {
  KitchenNotice,
  KitchenNoticeKind,
  StationQueueGroup,
  StationQueueItem,
} from "../api/client.js";
import { stationQueueStyles } from "./station-queue-styles.js";
import { alsoOnThisOrder, alsoOnThisOrderStyles } from "./also-on-this-order.js";
import type { TicketState } from "../api/kitchen-api.js";

const NOTICE_ICONS: Record<`notice-${Exclude<KitchenNoticeKind, "allergy_changed">}`, string> = {
  "notice-recalled": "M6 2 1.5 6 6 10V7h4a2.5 2.5 0 0 1 0 5H6v2h4a4.5 4.5 0 0 0 0-9H6Z",
  "notice-void": CLOSE_ICON_PATH,
  "notice-allergy_removed": CLOSE_ICON_PATH,
  "notice-changed": "M11.3 1.9 14.1 4.7 5.8 13H3V10.2ZM2 14.5H14V15.5H2Z",
  "notice-moved": "M2 7H10.6L7.3 3.7 8.7 2.3 14.4 8 8.7 13.7 7.3 12.3 10.6 9H2Z",
  "notice-rerouted": "M2 7H10.6L7.3 3.7 8.7 2.3 14.4 8 8.7 13.7 7.3 12.3 10.6 9H2Z",
};
// Registered here rather than in main.ts: the icons are this widget's, and every surface that mounts it
// needs them.
registerIcons(NOTICE_ICONS);

const NEXT: Record<TicketState, Exclude<TicketState, "queued">> = {
  queued: "preparing",
  preparing: "ready",
  ready: "preparing",
};

/** Kitchen-state order, which a dish's state word compares; the drawn order is {@link TillStationQueue.columns}. */
const COLUMNS: readonly TicketState[] = ["queued", "preparing", "ready"];

interface DrawnColumn {
  /** The section's `data-column`. */
  column: TicketState | "held" | "waiting-only";
  title: () => string;
  /** The Columns window's name, which tells the combined Waiting from the separate one. */
  name: () => string;
  holds: (card: KitchenCard) => boolean;
  /** Its held cards go last, under a Held heading drawn only while one is held. */
  heldPart?: true;
}

/** Its key order sets only the order of {@link stationColumnNames}; the board and the Columns window
 * follow the layout's order. `waiting` keeps held cards (D94), which sort after the timed ones;
 * `waitingOnly` and `held` split it apart. */
const DRAWN: Partial<Record<ColumnKey, DrawnColumn>> = {
  waiting: {
    column: "queued",
    title: () => t("station.state.queued"),
    name: () => t("station.columns_waiting_held"),
    holds: (card) => card.column === "queued",
    heldPart: true,
  },
  waitingOnly: {
    column: "waiting-only",
    title: () => t("station.state.queued"),
    name: () => t("station.state.queued"),
    holds: (card) => card.column === "queued" && card.since !== null,
  },
  held: {
    column: "held",
    title: () => t("pass.column.held"),
    name: () => t("pass.column.held"),
    holds: (card) => card.since === null,
  },
  preparing: {
    column: "preparing",
    title: () => t("station.state.preparing"),
    name: () => t("station.state.preparing"),
    holds: (card) => card.column === "preparing",
  },
  ready: {
    column: "ready",
    title: () => t("station.state.ready"),
    name: () => t("station.state.ready"),
    holds: (card) => card.column === "ready",
  },
};

export interface CardBill {
  workingOrderId: string;
  lineIds: string[];
  names: string[];
}

export type { MergedQueueGroup } from "../state/kitchen-cards.js";

/** The columns this board can draw, each with its name: Overview, then the kitchen states in order. */
export function stationColumnNames(): Map<ColumnKey, string> {
  return new Map([
    ["overview", t("station.overview")],
    ...Object.entries(DRAWN).map(([key, drawn]) => [key as ColumnKey, drawn.name()] as const),
  ]);
}

/** The cue naming the stations a card's group goes out with, when the card holds a released dish the
 * pass does not control. */
function goesWith(card: KitchenCard): TemplateResult | typeof nothing {
  const stations = card.group?.goesWith;
  if (
    stations === undefined ||
    !card.items.some((item) => item.phase !== "held" && !item.passControlled)
  ) {
    return nothing;
  }
  const names = conjunctionList(stations, currentLocale());
  return html`<p class="goes-with" data-goes-with>
    ${fill(t("station.goes_with"), { stations: names })}
  </p>`;
}

/** A card with no dish released yet holding both a Requested dish and a held one. */
function mixedHeld(card: KitchenCard): boolean {
  return (
    card.since === null &&
    card.items.some((item) => item.phase === "requested") &&
    card.items.some((item) => item.phase === "held")
  );
}

function afterPeriodWords(item: StationQueueItem): string {
  return t(item.afterPeriodUnasked ? "station.after_period_unasked" : "station.after_period");
}

/**
 * One station's ticket items, shown as a board: a column per kitchen state, a card per sent group. A
 * pure view: the container owns {@link groups} and turns the events this emits into API calls.
 *
 * A card is aged by its oldest fired dish, against its own station's thresholds, never by a text
 * background. The minutes on each card and the header's late count say it without colour.
 */
@customElement("till-station-queue")
export class TillStationQueue extends LitElement {
  constructor() {
    super();
    new ContentLanguageController(this);
    new BoardWidth(this, () => this.#measured?.width);
  }

  static override styles = [
    baseStyles,
    emptyReadMessageStyles,
    nutritionIconStyles,
    kitchenAllergyStyles,
    kitchenCardStyles,
    kitchenHelpStyles,
    kitchenBoardStyles,
    stationQueueStyles,
    alsoOnThisOrderStyles,
  ];

  @property({ attribute: false }) groups: MergedQueueGroup[] = [];
  /** Unacknowledged corrections for this station, oldest first as the server sends them. */
  @property({ attribute: false }) notices: KitchenNotice[] = [];
  /** The station these items are AT; a bump without one (its own or its group's) sends nothing. */
  @property() stationId?: string;
  @property({ attribute: false }) stationColours?: ReadonlyMap<string, StationColour | undefined>;
  @property({ attribute: false }) stationNames?: ReadonlyMap<string, string>;
  /** For an enrolled device display: collection needs a session, so its button is hidden. */
  @property({ type: Boolean }) advanceOnly = false;
  @property({ type: Boolean }) showReprint = false;
  @property({ type: Boolean }) canMove = false;
  /** Injectable clock for age colouring. Set in tests for deterministic bands. */
  @property({ attribute: false }) now?: number;
  @property({ attribute: false }) reducedMotion?: boolean;
  /** The device's layout, owned by the screen: a heading tap only asks, through `toggle-column`. */
  @property({ attribute: false }) columns: ColumnState = STATION_COLUMNS;
  @property({ type: Boolean }) boardHeaderHidden = false;
  @property({ attribute: false }) deviceHeader?: KitchenHeaderBoard;
  @property({ attribute: false }) relatedStationColours?: ReadonlyMap<
    string,
    StationColour | undefined
  >;

  /** Re-renders while the display sits idle, so a ticket can climb fresh → warm → overdue → forgotten
   *  between the container's own refreshes. */
  readonly #clock = new TickingClock(this);

  /** Set once a render has drawn the one card that carries the help badge. */
  #cardBadgeDrawn = false;
  /** The host's width and sizes, read before each drawing so the first is already tabs or columns. */
  @property({ attribute: false }) textScale = 1;
  #measured?: BoardMeasure;
  @state() private chosenTab?: ColumnKey;
  /** A collapsed column whose heading was just tapped: chosen if opening it turns the board to tabs. */
  #opening?: ColumnKey;
  /** The column whose heading or tab takes focus when the current control disappears. */
  #refocus?: ColumnKey;
  #drewTabs = false;

  override willUpdate(): void {
    this.style.setProperty("--board-scale", String(this.textScale));
    this.#measured = measureBoard(this, this.textScale);
    const tabs = this.groups.length > 0 && !this.#fits();
    if (this.#opening !== undefined && tabs && !this.#drewTabs) this.chosenTab = this.#opening;
    this.#opening = undefined;
    const shown = this.#shown();
    const focused = (this.renderRoot as ShadowRoot).activeElement;
    const focusedKey =
      focused instanceof HTMLElement
        ? ((focused.dataset.columnToggle ?? this.#tabPicker?.focusedOption) as
            ColumnKey | undefined)
        : undefined;
    const stepColumn = focused?.closest<HTMLElement>("[data-column-key]")?.dataset.columnKey as
      ColumnKey | undefined;
    if (focused?.hasAttribute("data-step") && stepColumn !== undefined) {
      this.#refocus = shown.includes(stepColumn) ? stepColumn : shown[0];
    } else if (
      focusedKey !== undefined &&
      (tabs !== this.#drewTabs || !shown.includes(focusedKey))
    ) {
      this.#refocus = shown.includes(focusedKey) ? focusedKey : shown[0];
    }
    this.#drewTabs = tabs;
    if (tabs && this.chosenTab !== undefined && !shown.includes(this.chosenTab)) {
      this.chosenTab = shown[0]!;
    }
  }

  override updated(): void {
    const key = this.#refocus;
    if (key === undefined) return;
    this.#refocus = undefined;
    if (this.shadowRoot?.activeElement?.hasAttribute("data-step")) return;
    const picker = this.#tabPicker;
    if (picker) {
      void picker.updateComplete.then(() => {
        if (!this.shadowRoot?.activeElement) picker.focusOption(key);
      });
    } else {
      this.renderRoot.querySelector<HTMLElement>(`[data-column-toggle="${key}"]`)?.focus();
    }
  }

  get #tabPicker(): WtSegmentedControl | null {
    return this.renderRoot.querySelector<WtSegmentedControl>("[data-column-tabs]");
  }

  /** The columns this board can draw that are not hidden, in the layout's order. */
  #shown(): ColumnKey[] {
    return this.columns.order.filter(
      (key) =>
        (key === "overview" || DRAWN[key] !== undefined) && !this.columns.hidden.includes(key),
    );
  }

  #fits(): boolean {
    return (
      this.#measured === undefined ||
      columnsFit(this.#measured, this.#shown(), this.columns.collapsed)
    );
  }

  #step(
    group: MergedQueueGroup,
    members: readonly StationQueueItem[],
    stage: TicketState,
    card?: string,
  ): void {
    const stationId = group.stationId ?? this.stationId;
    if (stationId === undefined) return;
    const to = NEXT[stage];
    if (members.length > 1) {
      this.#advanceDishes(
        members.map((member) => member.id),
        stationId,
        to,
        card,
      );
    } else {
      this.dispatchEvent(
        new CustomEvent("advance-ticket-item", {
          detail: { itemId: members[0]!.id, stationId, to, card },
          bubbles: true,
          composed: true,
        }),
      );
    }
  }

  #stepLabel(group: MergedQueueGroup, members: readonly StationQueueItem[], verb: string): string {
    const item = members[0]!;
    const parts = this.#dishParts(item, members.length);
    const allergens = allergenIcons(item.asServed?.allergens ?? {}, currentLocale()).map(
      (icon) => icon.name,
    );
    return [verb, `${parts.quantity} ${parts.name}`, ...allergens, `#${group.orderNumber}`].join(
      " · ",
    );
  }

  #cardStep(card: KitchenCard, single: StationQueueItem[] | undefined) {
    const stage = card.column === "ready" ? "ready" : headingStage(card);
    if (stage === undefined) return this.#moveAction(card);
    const first = card.orders[0]!;
    const verb =
      stage === "ready"
        ? t("station.back_to_preparing")
        : stage === "queued"
          ? t(single ? "station.start" : "station.start_all")
          : t(single ? "station.state.ready" : "station.all_ready");
    const run = () => {
      const places = [...new Set(card.orders.flatMap(queueOrderPlaces))];
      const name = [
        places.join(" · ") || card.orders.map((order) => "#" + order.orderNumber).join(" · "),
        card.sections.length === 1 ? card.sections[0]!.course?.name : undefined,
      ]
        .filter(Boolean)
        .join(" · ");
      if (single) return this.#step(first, single, stage, name);
      const stationId = first.stationId ?? this.stationId;
      if (stationId !== undefined)
        this.#advanceDishes(dishesAt(card, stage), stationId, NEXT[stage], name);
    };
    const label = single
      ? this.#stepLabel(first, single, verb)
      : [verb, ...card.orders.map((order) => `#${order.orderNumber}`)].join(" · ");
    return html`<div class="station-actions">
      <wt-button
        data-card-step
        data-step=${single?.[0]?.id ?? ""}
        class=${stage === "ready" ? "back" : "card-action"}
        ?data-start=${stage === "queued"}
        variant=${stage === "preparing" ? "primary" : "secondary"}
        aria-label=${label}
        @click=${run}
        >${verb}</wt-button
      >
      ${this.#moveAction(card)}
    </div>`;
  }

  #advanceDishes(
    itemIds: string[],
    stationId: string,
    to: Exclude<TicketState, "queued">,
    card?: string,
  ): void {
    this.dispatchEvent(
      new CustomEvent("advance-dishes", {
        detail: { itemIds, stationId, to, card },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #collect(group: StationQueueGroup): void {
    this.dispatchEvent(
      new CustomEvent("mark-collected", {
        detail: { orderId: group.orderId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #moveAction(card: KitchenCard): TemplateResult | typeof nothing {
    if (!this.canMove || card.items.some((item) => item.state !== "queued")) return nothing;
    const rows = card.sections
      .flatMap((section) => section.rows)
      .filter(
        ([item]) => item!.state === "queued" && !item!.crossRefs?.some((ref) => ref.kind === "for"),
      );
    const first = rows[0]?.[0];
    if (!first) return nothing;
    const stationId = card.orderOf.get(first.id)!.stationId ?? this.stationId;
    const byBill = new Map<string, CardBill>();
    for (const row of rows) {
      const item = row[0]!;
      const { orderId } = card.orderOf.get(item.id)!;
      const bill: CardBill = byBill.get(orderId) ?? {
        workingOrderId: orderId,
        lineIds: [],
        names: [],
      };
      const parts = this.#dishParts(item, row.length);
      bill.names.push(row.length === 1 ? item.name : `${parts.quantity} ${parts.name}`);
      bill.lineIds.push(...row.map((member) => member.workingOrderLineId));
      byBill.set(orderId, bill);
    }
    const bills = [...byBill.values()];
    const name = bills.flatMap((bill) => bill.names).join(", ");
    const move = () => {
      this.dispatchEvent(
        new CustomEvent("move-station", {
          detail: { bills, stationId },
          bubbles: true,
          composed: true,
        }),
      );
    };
    return html`<wt-button
      variant="secondary"
      class="card-action-secondary"
      icon="notice-moved"
      data-move-station=${first.id}
      aria-label=${`${t("waiting.move_station")} · ${name}`}
      @click=${move}
      >${t("waiting.move_station")}</wt-button
    >`;
  }

  #reprint(group: StationQueueGroup): void {
    this.dispatchEvent(
      new CustomEvent("reprint-order", {
        detail: { orderId: group.orderId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /** Never a fresh `Date.now()` call, so every render in one tick sees the identical `now`. */
  #clockNow(): number {
    return this.now ?? this.#clock.now;
  }

  /** "5 dishes to make · 1 late", over every card on this queue (D9). */
  #counts(cards: readonly KitchenCard[]): string {
    const toMake = thousandthsToMake(cards);
    const late = this.deviceHeader ? 0 : lateCards(cards, this.#clockNow());
    if (toMake === 0 && late === 0) return "";
    const lateWords = late === 0 ? "" : ` · ${t("station.late").replace("{n}", String(late))}`;
    return stationWorkLabel(toMake) + lateWords;
  }

  override render() {
    this.#cardBadgeDrawn = false;
    const cards = kitchenCards(this.groups);
    const counts = this.#counts(cards);
    return html`<div class="width-probe"></div>
      ${
        this.boardHeaderHidden
          ? nothing
          : this.deviceHeader
            ? kitchenDeviceHeader(
                this.deviceHeader,
                counts,
                html`<slot name="station-action"></slot>`,
              )
            : html`<div class="board-head" data-board-head>
                <slot name="lead"></slot
                >${counts ? html`<p class="kitchen-counts" data-kitchen-counts>${counts}</p>` : nothing}<span
                  class="help-anchor help-inset columns-anchor"
                  ><wt-button
                    data-columns-open
                    variant="secondary"
                    @click=${(event: Event) => this.#openColumns(event.currentTarget as HTMLElement)}
                    >${t("station.columns")}</wt-button
                  >${helpBadge("help.kitchen.columns", t("station.columns"), {
                    guide: "kitchen-service.kitchen-screen",
                  })}</span
                >
              </div>`
      }
      <slot name="status"></slot>${this.#notices()}${
        this.groups.length === 0
          ? emptyReadMessage(t("station.empty"))
          : this.#fits()
            ? this.#board(cards)
            : this.#tabs(cards)
      }`;
  }

  #openColumns(opener: HTMLElement): void {
    this.dispatchEvent(
      new CustomEvent("open-columns", { detail: { opener }, bubbles: true, composed: true }),
    );
  }

  #notices(): TemplateResult | typeof nothing {
    if (this.notices.length === 0) return nothing;
    return html`<section class="notices" aria-labelledby="notices-title">
      <div class="help-anchor notices-head">
        <h2 class="notices-title" id="notices-title">${t("station.notices")}</h2>
        ${helpBadge("help.kitchen.notices", t("station.notices"), {
          guide: "kitchen-service.corrections",
        })}
      </div>
      <ul class="notice-list">
        ${this.notices.map((notice) => this.#notice(notice))}
      </ul>
    </section>`;
  }

  #notice(notice: KitchenNotice): TemplateResult {
    const change = notice.orderNoteChange;
    const kind =
      change === undefined
        ? t(`station.notice.${notice.kind}` as const)
        : t(change.after === null ? "kitchen_note.removed" : "kitchen_note.changed");
    const sign = notice.direction === null ? "" : notice.direction === "added" ? "+" : "\u2212";
    const dishes = notice.dishes;
    const line =
      dishes === undefined
        ? `${sign}${dishLine(notice, notice.lineName)}`
        : dishes.map((dish) => dishLine(dish, dish.lineName)).join(", ");
    const started = html`<span class="notice-started">${t("station.notice.started")}</span>`;
    const acknowledge = t("station.notice.acknowledge");
    const { movedTo, reroutedTo, cancelledExtra } = notice;
    // Replacer functions, so a `$` in a name is never read as a pattern.
    const extra =
      cancelledExtra === null
        ? null
        : t("station.notice.cancelled_extra").replace("{extra}", () => cancelledExtra);
    const rerouted =
      reroutedTo === null
        ? null
        : t("station.notice.rerouted_to").replace("{station}", () => reroutedTo);
    const moved =
      notice.kind !== "moved"
        ? null
        : movedTo === null
          ? t("station.notice.moved_to_counter")
          : t("station.notice.moved_to").replace("{table}", () => movedTo);
    const station = this.stationNames?.get(notice.stationId);
    return html`<li class="notice kind-${notice.kind}" data-notice=${notice.id}>
      <span class="notice-kind"
        >${notice.kind === "allergy_changed" ? dangerIcon("warning") : html`<wt-icon name=${`notice-${notice.kind}`}></wt-icon>`}${kind}</span
      >
      <span class="notice-body">
        ${
          dishes === undefined
            ? html`<span class="notice-line">${line}</span>`
            : html`<span class="notice-dishes">
                ${dishes.map(
                  (dish) =>
                    html`<span class="notice-dish" data-notice-dish>
                      <span class="notice-line">${dishLine(dish, dish.lineName)}</span>
                      ${dish.wasStarted ? started : nothing}
                      ${dish.note ? html`<span class="notice-note">${dish.note}</span>` : nothing}
                    </span>`,
                )}
              </span>`
        }
        ${extra === null ? nothing : html`<span class="notice-extra">${extra}</span>`}
        <span class="notice-order">${notice.orderLabel}</span>
        ${dishes === undefined && notice.wasStarted ? started : nothing}
        ${
          change === undefined
            ? nothing
            : html`
                ${change.before === null ? nothing : html`<span class="notice-note">${t("kitchen_note.before")}: ${change.before}</span>`}
                ${change.after === null ? nothing : html`<span class="notice-note">${t("kitchen_note.after")}: ${change.after}</span>`}
              `
        }
        ${dishes === undefined && notice.note ? (notice.kind === "allergy_changed" ? kitchenNoteLine(notice.note, "notice-note line-note") : html`<span class="notice-note">${notice.note}</span>`) : nothing}
        ${notice.kind === "allergy_changed" ? kitchenAllergyBlock(notice.allergyBlock!) : nothing}
        ${moved === null ? nothing : html`<span class="notice-moved">${moved}</span>`}
        ${rerouted === null ? nothing : html`<span class="notice-rerouted">${rerouted}</span>`}
        ${
          station === undefined
            ? nothing
            : html`<span class="notice-station" data-notice-station>${station}</span>`
        }
      </span>
      <wt-button
        data-acknowledge
        variant="secondary"
        aria-label=${`${acknowledge}: ${kind} ${line}, ${extra === null ? "" : `${extra}, `}${notice.orderLabel}${rerouted === null ? "" : `, ${rerouted}`}`}
        @click=${() => this.#acknowledge(notice)}
      >
        ${acknowledge}
      </wt-button>
    </li>`;
  }

  #acknowledge(notice: KitchenNotice): void {
    this.dispatchEvent(
      new CustomEvent("acknowledge-notice", {
        detail: { noticeId: notice.id },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #courseSection(
    section: CourseSection,
    row: (members: StationQueueItem[]) => TemplateResult,
    headed: boolean,
  ): TemplateResult {
    return html`<div class="course" data-course=${section.course?.id ?? "none"}>
      ${headed && section.course ? html`<div class="course-head">${section.course.name}</div>` : nothing}
      <ul class="lines">
        ${this.#sectionLines(section.rows, row)}
      </ul>
    </div>`;
  }

  /** A mark row goes above each run of consecutive lines with the same mark (whether anyone was
   *  asked), within one head. */
  #sectionLines(
    rows: readonly StationQueueItem[][],
    row: (members: StationQueueItem[]) => TemplateResult,
  ): TemplateResult[] {
    return rows.map((members, index) => {
      const first = members[0]!;
      const previous = rows[index - 1]?.[0];
      const mark =
        first.afterPeriod !== undefined &&
        (previous?.afterPeriod === undefined ||
          previous.afterPeriodUnasked !== first.afterPeriodUnasked)
          ? html`<li class="after-period">
              <span data-after-period>${afterPeriodWords(first)}</span>
            </li>`
          : nothing;
      return html`${mark}
        <li>${row(members)}</li>`;
    });
  }

  #collectAction(group: StationQueueGroup, tag: string): TemplateResult | typeof nothing {
    if (this.advanceOnly) return nothing;
    if (group.status !== "settled") return nothing;
    return html`<button
      class="collect"
      data-collect=${group.orderId}
      aria-label=${`${t("station.collect")} #${group.orderNumber}`}
      @click=${() => this.#collect(group)}
    >
      ${t("station.collect")}${tag}
    </button>`;
  }

  /** Its accessible name is the slotted text: on a one-bill card the heading gives the bill, so no
   * `aria-label` is added. */
  #reprintAction(group: StationQueueGroup, tag: string): TemplateResult | typeof nothing {
    if (!this.showReprint) return nothing;
    return html`<wt-button
      class="reprint"
      data-reprint=${group.orderId}
      variant="secondary"
      @click=${() => this.#reprint(group)}
    >
      ${t("station.reprint")}${tag}
    </wt-button>`;
  }

  #toggleColumn(key: ColumnKey): void {
    if (this.columns.collapsed.includes(key)) this.#opening = key;
    this.dispatchEvent(
      new CustomEvent("toggle-column", { detail: { key }, bubbles: true, composed: true }),
    );
  }

  #columnTitle(key: ColumnKey, shown: readonly ColumnKey[]): string {
    const drawn = DRAWN[key];
    if (drawn === undefined) return t("station.overview");
    return key === "waiting" && shown.includes("waitingOnly") ? drawn.name() : drawn.title();
  }

  /** One column at a time, under a tab per shown column; a collapsed column opens in its tab. */
  #tabs(cards: readonly KitchenCard[]): TemplateResult {
    const shown = this.#shown();
    const chosen =
      this.chosenTab !== undefined && shown.includes(this.chosenTab) ? this.chosenTab : shown[0]!;
    const rows = overviewRows(overviewDishes(cards));
    const inColumn = (drawn: DrawnColumn) => cards.filter(drawn.holds);
    const now = this.#clockNow();
    const chosenDrawn = DRAWN[chosen];
    const options = shown.map((key) => {
      const drawn = DRAWN[key];
      const title = this.#columnTitle(key, shown);
      const columnCards = drawn === undefined ? [] : inColumn(drawn);
      const count = drawn === undefined ? rowsToMake(rows) : columnCards.length;
      const late = lateCards(columnCards, now);
      const lateLabel = late > 0 ? `, ${fill(t("station.late"), { n: String(late) })}` : "";
      return {
        value: key,
        label: title,
        detail: String(count),
        accessibleLabel: `${title} ${count}${lateLabel}`,
        attention: late > 0,
      };
    });
    return html`<wt-segmented-control
        class="column-tabs"
        data-column-tabs
        name="column"
        hide-label
        scroll-overflow
        fill
        .label=${t("station.columns")}
        .value=${chosen}
        .options=${options}
        @wt-change=${(event: CustomEvent<{ value: ColumnKey }>) =>
          (this.chosenTab = event.detail.value)}
      ></wt-segmented-control>
      <section
        class="tab-panel"
        data-tab-panel=${chosen}
        data-column-key=${chosen}
        data-column=${chosenDrawn?.column ?? "overview"}
      >
        ${
          chosenDrawn === undefined
            ? overviewList(rows, this.stationNames, this.stationColours)
            : this.#columnCards(chosenDrawn, inColumn(chosenDrawn))
        }
      </section>`;
  }

  #board(cards: readonly KitchenCard[]): TemplateResult {
    const shown = this.#shown();
    return html`<div class="kanban">
      ${shown.map((key) => {
        const collapsed = this.columns.collapsed.includes(key);
        const drawn = DRAWN[key];
        if (drawn === undefined) {
          const rows = overviewRows(overviewDishes(cards));
          return html`<section
            class="column column-overview ${collapsed ? "collapsed" : ""}"
            data-column="overview"
          >
            ${columnHeading(key, this.#columnTitle(key, shown), rowsToMake(rows), collapsed, () =>
              this.#toggleColumn(key),
            )}
            ${collapsed ? nothing : overviewList(rows, this.stationNames, this.stationColours)}
          </section>`;
        }
        const inColumn = cards.filter(drawn.holds);
        const late = collapsed ? lateCards(inColumn, this.#clockNow()) : 0;
        return html`<section
          class="column column-${drawn.column} ${collapsed ? "collapsed" : ""}"
          data-column=${drawn.column}
          data-column-key=${key}
        >
          ${columnHeading(
            key,
            this.#columnTitle(key, shown),
            inColumn.length,
            collapsed,
            () => this.#toggleColumn(key),
            late,
          )}
          ${collapsed ? nothing : this.#columnCards(drawn, inColumn)}
        </section>`;
      })}
    </div>`;
  }

  #columnCards(drawn: DrawnColumn, inColumn: readonly KitchenCard[]): TemplateResult {
    if (drawn.heldPart === undefined) return html`${inColumn.map((card) => this.#card(card))}`;
    const held = inColumn.filter((card) => card.since === null);
    return html`${inColumn.filter((card) => card.since !== null).map((card) => this.#card(card))}
    ${held.length === 0 ? nothing : heldPart(held.length)} ${held.map((card) => this.#card(card))}`;
  }

  /** A card with no fired dish is held: dashed, untimed and saying so, whatever its group (D3). */
  #card(card: KitchenCard): TemplateResult {
    const [first] = card.orders as [MergedQueueGroup, ...MergedQueueGroup[]];
    const { since, group } = card;
    const now = this.#clockNow();
    const ready = card.column === "ready";
    const readyTimes = ready
      ? card.items.flatMap((item) => (item.readyAt === null ? [] : [Date.parse(item.readyAt)]))
      : [];
    const single =
      card.sections.length === 1 && card.sections[0]!.rows.length === 1
        ? card.sections[0]!.rows[0]
        : undefined;
    const row = (members: StationQueueItem[]) =>
      this.#renderLine(
        card.orderOf.get(members[0]!.id)!,
        members,
        !single && !ready,
        this.#stateWord(card, members[0]!),
        this.#dishParts(members[0]!, members.length),
      );
    const { sections } = card;
    const courses = new Set(sections.map(({ course }) => course?.id ?? null));
    // One shared course is named in the heading; its dishes keep their `.course` wrapper (D5).
    const sharedCourse = sections.length === 1 ? sections[0]!.course : null;
    // On a card merging bills, each bill's facts and actions name their bill (D11).
    const tag = (order: StationQueueGroup) =>
      card.orders.length === 1 ? "" : ` #${order.orderNumber}`;
    const heldNote =
      (group?.state === "held" || since === null) && !mixedHeld(card)
        ? html`<span class="held-note" data-group-held
            >${t(
              since === null && card.items.every((item) => item.phase === "requested")
                ? "pass.waiting_for_pass"
                : "station.group_held",
            )}</span
          >`
        : nothing;
    const badge = !this.#cardBadgeDrawn;
    this.#cardBadgeDrawn = true;
    const station =
      first.stationId === undefined ? undefined : this.stationNames?.get(first.stationId);
    return kitchenCard({
      heldAllergies: card.items.every((item) => item.phase === "held")
        ? first.heldAllergies
        : undefined,
      station,
      stationColour:
        first.stationId === undefined ? undefined : this.stationColours?.get(first.stationId),
      key: card.key,
      orders: card.orders.map((order) => ({
        ...order,
        counter: isCounterOrder(order),
        places: queueOrderPlaces(order),
      })),
      groupId: group?.id ?? "none",
      groupName: group?.numberPartyLabel ? groupName(group) : undefined,
      course: sharedCourse?.name,
      note: heldNote,
      allergy: card.items.some((item) => item.allergy !== null),
      held: since === null,
      ready,
      band: since === null ? null : classifyBand(since, now, first.thresholds),
      ageFrom: ready ? (readyTimes.length === 0 ? null : Math.max(...readyTimes)) : since,
      now,
      reducedMotion: this.reducedMotion,
      notes: card.orders.map((order) => kitchenOrderNote(order.kitchenNote, tag(order))),
      quantities: sections.flatMap((section) =>
        section.rows.map((members) => this.#dishParts(members[0]!, members.length).quantity),
      ),
      body: html`
        ${card.orders.map((order) => this.#printProblem(order, tag(order)))}
        ${sections.map((section) => this.#courseSection(section, row, sections.length > 1))}
        ${this.relatedStationColours === undefined ? goesWith(card) : nothing}
        ${card.orders.map((order) => alsoOnThisOrder(order, tag(order), this.relatedStationColours, courses))}
      `,
      actions: [
        this.#cardStep(card, single),
        ...card.orders.flatMap<TemplateResult | typeof nothing>((order) => [
          this.#collectAction(order, tag(order)),
          this.#reprintAction(order, tag(order)),
        ]),
      ],
      help: badge
        ? helpBadge("help.kitchen.card", helpText("help.kitchen.cards_part"), {
            guide: "kitchen-service.kitchen-screen",
          })
        : nothing,
    });
  }

  #printProblem(group: StationQueueGroup, tag: string): TemplateResult | typeof nothing {
    return group.printProblem
      ? html`<p class="print-problem" data-print-problem>${t("station.print_problem")}${tag}</p>`
      : nothing;
  }

  /** A held or Requested dish says its word unless its card's heading speaks for every dish on it
   * (D12); a fired dish says its state only ahead of its card's column. */
  #stateWord(card: KitchenCard, item: StationQueueItem): TemplateResult | typeof nothing {
    let word: string | undefined;
    if (item.firedAt === null) {
      if (card.since !== null || mixedHeld(card)) {
        word = t(item.phase === "requested" ? "pass.waiting_for_pass" : "pass.column.held");
      }
    } else if (COLUMNS.indexOf(item.state) > COLUMNS.indexOf(card.column)) {
      word = t(`station.state.${item.state}` as const);
    }
    return word === undefined
      ? nothing
      : html`<span class="line-state dish-state ${item.state === "ready" ? "dish-ready" : ""}"
          >${word}</span
        >`;
  }

  /** `members`: identical portions drawn as one row from its first (A803 design §3.1). */
  #renderLine(
    group: MergedQueueGroup,
    members: StationQueueItem[],
    steps: boolean,
    state: TemplateResult | typeof nothing,
    parts: ReturnType<typeof dishLineParts>,
  ): TemplateResult {
    const [item] = members as [StationQueueItem, ...StationQueueItem[]];
    const move = item.lastMove;
    const attribution =
      move === undefined
        ? nothing
        : html`<span class="line-move" data-last-move
            >${[
              t("station.moved_from").replace("{station}", () => move.fromStationName),
              move.personName,
              move.deviceName,
              clockTime(new Date(move.movedAt)),
            ]
              .filter((part) => part !== null)
              .join(" · ")}</span
          >`;
    const customisation = dishNote(item, "line");
    const modifiers = dishModifiers(item, "line");
    const crossRefs = queueCrossRefs(item, "line");
    const allergens = dishAllergens(item, "line");
    const allergy = kitchenAllergyBlock(item.allergy);
    const held = item.firedAt === null;
    const actionable = steps && !held;
    const undo = actionable && item.state === "ready";
    const verb = undo
      ? t("expo.undo")
      : t(item.state === "queued" ? "station.start" : "station.state.ready");
    const details = html`${state}${attribution}${modifiers}${customisation}${crossRefs}${allergens}${allergy}`;
    return html`<span
      class="line state-${item.state} ${held ? "held" : actionable ? "with-step" : ""} ${undo ? "undoable" : ""}"
      data-item=${item.id}
    >
      ${
        actionable
          ? keyed(
              `${item.id}-${item.state}`,
              html`<span class="line-copy">${kitchenDishName(parts, "line", details)}</span>
                <wt-button
                  data-step=${item.id}
                  ?data-undo-dish=${undo}
                  ?data-start=${item.state === "queued"}
                  variant=${item.state === "preparing" ? "primary" : "secondary"}
                  aria-label=${this.#stepLabel(group, members, verb)}
                  @click=${() => this.#step(group, members, item.state)}
                  >${verb}</wt-button
                >`,
            )
          : html`${kitchenDishName(parts, "line")}${details}`
      }
    </span>`;
  }

  /** The name is the server-resolved kitchen label and is rendered as sent. */
  #dishParts(item: StationQueueItem, portions: number) {
    return dishLineParts(
      portions === 1 ? item : { ...item, quantity: String(portions) },
      item.name,
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-station-queue": TillStationQueue;
  }
}
