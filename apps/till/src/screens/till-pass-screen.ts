import { READ_LIMIT_MS } from "../api/till-request.js";
import { firstReadNoticeStyles } from "../widgets/first-read-notice.js";
import { localRefusals, localRefusalStyles, refusalBox } from "../widgets/refusal-box.js";
import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import { queuedLiveRefresh } from "../state/live-gate.js";
import { limited } from "../state/draft-request.js";
import { ContentLanguageController, TickingClock, baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-top-bar.js";

import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { kitchenScreenLayout } from "./kitchen-screen-layout.js";
import { t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import {
  emptiedScreenGuidance,
  kitchenReadFailure,
  kitchenScreenNoticeText,
  lostSlotLine,
  unavailableStyles,
} from "../kitchen-screen-notice.js";
import "../widgets/stale-since.js";
import "../widgets/pass-board.js";
import "../widgets/kitchen-columns-dialog.js";
import { passColumnNames } from "../widgets/pass-board.js";
import {
  boardScales,
  kitchenDeviceHeader,
  type KitchenHeaderControls,
} from "../widgets/kitchen-device-header.js";
import { kitchenUndoPlace } from "../state/kitchen-cards.js";
import { KitchenUndo, kitchenUndoStyles, dishChanged } from "./kitchen-undo.js";
import { type PassMode, passOrderPlace, passCourses } from "../state/pass-view.js";
import {
  type ColumnKey,
  type ColumnScope,
  type ColumnState,
  PASS_COLUMNS,
  toggleColumnCollapsed,
} from "../state/kitchen-columns.js";
import { KitchenColumnLayouts } from "../state/kitchen-column-layouts.js";
import type { TillApi } from "../api/client.js";
import type { DevicePassBoard, PassBoard, PassCard, PassReleaseAsk } from "../api/kitchen-api.js";

type BoardId = "pass" | "monitor";

const emptyBoard = (): PassBoard => ({
  held: [],
  toFire: [],
  inProgress: [],
  ready: [],
  overview: [],
});

function nothingLeft(screen: Pick<DevicePassBoard, "stations" | "zones">): boolean {
  const allTaken = (slots: readonly { available: boolean }[] | null) =>
    slots !== null && slots.length > 0 && !slots.some((slot) => slot.available);
  return allTaken(screen.stations) || allTaken(screen.zones);
}

/** Stations in station order, then zones in zone order, as the server sends them. */
function lostLines(screen: Pick<DevicePassBoard, "stations" | "zones">): string[] {
  return [
    ...screen.stations
      .filter((slot) => !slot.available)
      .map((slot) => lostSlotLine("station", slot.name)),
    ...(screen.zones ?? [])
      .filter((slot) => !slot.available)
      .map((slot) => lostSlotLine("zone", slot.name)),
  ];
}

function coversLine(screen: Pick<DevicePassBoard, "stations" | "zones">): string {
  const named = (slots: readonly { name: string; available: boolean }[]) =>
    slots
      .filter((slot) => slot.available)
      .map((slot) => slot.name)
      .join(", ");
  const stations = named(screen.stations);
  const zones = named(screen.zones ?? []);
  return [
    stations && t("expo.covers_stations").replace("{names}", () => stations),
    zones && t("expo.covers_zones").replace("{names}", () => zones),
  ]
    .filter(Boolean)
    .join(" · ");
}

function undoLabel(card: PassCard): string {
  const places = card.orders.flatMap((order) => {
    const name = order.counter
      ? order.billName
      : passOrderPlace(card.party ? { ...order, billName: undefined } : order);
    return name ? [name] : [];
  });
  return [kitchenUndoPlace(card.orders, places), passCourses(card.items)]
    .filter(Boolean)
    .join(" · ");
}

function cardLabel(card: PassCard): string {
  const numbers = card.orders.map((order) => `#${order.orderNumber}`).join(" · ");
  const first = card.orders[0];
  const table = first === undefined ? undefined : passOrderPlace(first);
  return table ? `${numbers} ${table}` : numbers;
}

const REFRESH_MS = 15_000;

const MODES: Record<BoardId, PassMode> = { pass: "pass", monitor: "monitor" };
const SCOPES: Record<BoardId, ColumnScope["screen"]> = {
  pass: "pass",
  monitor: "pass_monitor",
};

interface ColumnsWindow {
  boardId: BoardId;
  opener: HTMLElement;
}

@customElement("till-pass-screen")
export class TillPassScreen extends LitElement {
  constructor() {
    super();
    new ContentLanguageController(this);
    new TickingClock(this, REFRESH_MS, undefined, { onTick: () => void this.#refresh() });
  }

  static override styles = [
    kitchenUndoStyles,
    firstReadNoticeStyles,
    localRefusalStyles,
    baseStyles,
    unavailableStyles,
    kitchenScreenLayout,
    css`
      .stale {
        margin: 0;
      }

      /* The station screen's warning banner, so a wall monitor's stale read stands out across the room. */
      .stale[data-stale],
      .table-changed {
        margin: 0;
        padding: var(--wt-space-2) var(--wt-space-3);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-warning);
        color: var(--wt-color-on-warning);
        font-weight: var(--wt-font-weight-bold);
      }

      .choose-again {
        margin: 0;
      }

      .empty {
        font-size: calc(var(--wt-font-size-md) * var(--board-scale, 1));
        margin: 0;
        padding: var(--wt-space-4);
        color: var(--wt-color-text-muted);
        text-align: center;
      }

      .title {
        margin: 0;
        font-size: var(--wt-font-size-xl);
        font-weight: var(--wt-font-weight-bold);
      }

      .covers {
        margin: 0;
        min-width: 0;
        overflow-wrap: anywhere;
        color: var(--wt-color-text-muted);
      }
    `,
  ];

  @property({ attribute: false }) api!: TillApi;
  /** Injectable clock for age classification; unset falls back to the {@link #clock}'s ticked time. */
  @property({ attribute: false }) now?: number;
  @property({ attribute: false }) reducedMotion?: boolean;
  /** Mounted inside a card host, which supplies the header. */
  @property({ type: Boolean }) embedded = false;
  @property({ attribute: false }) backKey: "expo.back" | "action.back_to_floor" | "action.back" =
    "expo.back";
  @property({ type: Boolean }) deviceMode = false;
  @property({ type: Boolean }) monitor = false;
  @property({ type: Boolean }) runsPass = false;
  /** A kitchen display's title. */
  @property({ attribute: false }) deviceName?: string;
  /** With {@link serverOrigin}, the Columns layout's scope. */
  @property({ attribute: false }) deviceId?: string;
  @property({ attribute: false }) serverOrigin?: string;
  @property({ attribute: false }) initialBoard?: DevicePassBoard;
  @property({ attribute: false }) deviceHeader?: KitchenHeaderControls;
  @property({ attribute: false }) watchedStationIds?: readonly string[];

  @state() private board: PassBoard = emptyBoard();
  @state() private selected: BoardId | null = null;
  @state() private passGone = false;
  @state() private choiceFailed = false;
  @state() private goneScreen: "pass" | "pass_monitor" | null = null;
  @state() private lostLines: string[] = [];
  @state() private nothingLeft = false;
  @state() private slots: Pick<DevicePassBoard, "stations" | "zones"> = {
    stations: [],
    zones: null,
  };
  @state() private columnsWindow: ColumnsWindow | null = null;
  #choiceRead = false;
  #choiceRequest = 0;
  #appliedChoice = 0;
  @state() private stale = false;
  #lastGoodAt = new Date();
  @property({ attribute: false }) live?: TillLiveConnection;
  #liveRefresh?: { stop(): void };
  #refreshLifetime!: AbortController;
  #request = 0;
  #appliedRequest = 0;
  #failedRequest = 0;
  /** Set by a Fire with no answer only: a background read failing never scrolls a wall monitor. */
  #revealStale = false;

  /** Card keys with a Fire out. */
  @state() private sending: ReadonlySet<string> = new Set();
  /** A Fire out or unanswered, by card key; an unanswered one is resent unchanged (B3 D48). */
  readonly #asks = new Map<string, PassReleaseAsk>();
  @state() private leverError?: { code: string; card: string; field?: string };
  /** A failed reprint stays until the next reprint press; no read clears it. */
  @state() private reprintErrorCode?: string;
  /** The refresh sentence, with the table a Ready refusal names; Fire's names none. */
  @state() private tableChanged: { table?: string } | null = null;
  #tableChangedNext: { table?: string } | null = null;
  /** Only a read numbered above this set out after the refusal, so only its board shows the change. */
  #tableChangedAfter = 0;
  readonly #layouts = new KitchenColumnLayouts(PASS_COLUMNS);
  /** Unset until a read of the board shown answers; the window offers no choice until then. */
  #display?: DevicePassBoard["display"];

  /** The last board read's choice of showing other stations' dishes. */
  get display(): DevicePassBoard["display"] | undefined {
    return this.#display;
  }

  /** Re-renders the idle display so an item's band can climb between refreshes, with no refetch. */
  readonly #clock = new TickingClock(this);

  override connectedCallback(): void {
    this.#refreshLifetime = new AbortController();
    super.connectedCallback();
    if (this.monitor || this.deviceMode) {
      this.selected = this.monitor ? "monitor" : "pass";
      const board = this.initialBoard;
      if (board) this.#adoptBoard(board);
      else void this.#reload(undefined, true);
    } else void this.#loadChoice();
    // A live read lost with the network may still be waiting for its deadline.
    this.live?.addEventListener("kitchen-recovered", () => void this.#refresh(), {
      signal: this.#refreshLifetime.signal,
    });
    this.#liveRefresh = queuedLiveRefresh(this.live, {
      types: TILL_LIVE_TYPES.pass!,
      refreshOnEveryReady: true,
      run: () => this.#refresh(),
    });
  }

  override disconnectedCallback(): void {
    this.#undo.clear();
    super.disconnectedCallback();
    this.#liveRefresh?.stop();
    this.#refreshLifetime.abort();
  }

  async #loadChoice(signal?: AbortSignal): Promise<void> {
    const request = ++this.#choiceRequest;
    let pass;
    let read = true;
    try {
      const { kitchenScreens } = await this.api.getDeviceIdentity({ signal });
      pass = kitchenScreens.find(
        (screen) => screen.kind === "pass" || screen.kind === "pass_monitor",
      );
    } catch {
      read = false;
    }
    if (!this.isConnected || request < this.#appliedChoice) return;
    this.#appliedChoice = request;
    this.choiceFailed = !read;
    if (read || !this.#choiceRead) {
      this.#choiceRead = read;
      this.passGone = pass === undefined || pass.available === false;
      this.goneScreen =
        pass === undefined ? null : pass.kind === "pass_monitor" ? "pass_monitor" : "pass";
      const next = this.passGone ? null : pass!.kind === "pass" ? "pass" : "monitor";
      if (next !== this.selected) {
        this.#undo.clear();
        this.board = emptyBoard();
        this.lostLines = [];
        this.nothingLeft = false;
        this.slots = { stations: [], zones: null };
        this.columnsWindow = null;
        this.#display = undefined;
      }
      this.selected = next;
    }
    await this.#reload(signal);
  }

  async #refresh(): Promise<void> {
    if (this.inert || this.deviceHeader?.switching) return;
    const limit = limited(READ_LIMIT_MS, this.#refreshLifetime.signal);
    try {
      if (this.#followsChoice()) await this.#loadChoice(limit.signal);
      else await this.#reload(limit.signal, true);
    } finally {
      limit.done();
    }
  }

  #followsChoice(): boolean {
    return !this.#onDevice();
  }

  /**
   * A kitchen display's own read (`probe`: on connect and each refresh) refused
   * `device.unauthorized` emits `device-unauthorized`, so the app re-boots to what the device's
   * identity now says, as a station screen's does. Any other failure keeps the last-known board.
   */
  async #reload(signal?: AbortSignal, probe = false): Promise<void> {
    const boardId = this.#boardId();
    if (boardId === null) {
      this.#tableChangedNext = null;
      return;
    }
    const request = ++this.#request;
    try {
      const result: DevicePassBoard =
        this.watchedStationIds !== undefined
          ? await this.api.getDeviceStationWatchBoard(this.watchedStationIds, {
              signal: signal ?? this.#refreshLifetime.signal,
            })
          : boardId === "pass"
            ? await this.api.getDevicePassBoard({ signal })
            : await this.api.getDevicePassMonitorBoard({ signal });
      if (request < this.#appliedRequest || !this.#isCurrent(boardId)) return;
      this.#appliedRequest = request;
      this.#adoptBoard(result);
      if (request > this.#failedRequest) this.stale = false;
      this.#lastGoodAt = new Date();
      if (this.#tableChangedNext === null) this.tableChanged = null;
      else if (request > this.#tableChangedAfter) {
        this.tableChanged = this.#tableChangedNext;
        this.#tableChangedNext = null;
      }
    } catch (error) {
      const checkDevice =
        this.watchedStationIds === undefined
          ? probe && this.#onDevice()
          : request >= this.#appliedRequest && this.#isCurrent(boardId);
      if (checkDevice && (error as { code?: string } | null)?.code === "device.unauthorized") {
        this.dispatchEvent(
          new CustomEvent("device-unauthorized", { bubbles: true, composed: true }),
        );
      } else if (request > this.#appliedRequest && this.#isCurrent(boardId)) {
        this.stale = true;
        this.#failedRequest = Math.max(this.#failedRequest, request);
      }
    }
  }

  override updated(changed: PropertyValues): void {
    if (changed.has("runsPass") && !this.runsPass) this.#undo.clear();
    if (this.#revealStale) {
      this.#revealStale = false;
      void this.#reveal("[data-stale]");
    }
    if (changed.has("tableChanged") && this.tableChanged) void this.#reveal("[data-table-changed]");
  }

  /**
   * The status lines sit above the columns, out of view after a press on a card low in a long one.
   * Waits for the board to redraw: its header, above the lines, can change height, and without
   * scroll anchoring that moves the line after it was scrolled into view.
   */
  async #reveal(selector: string): Promise<void> {
    await this.updateComplete;
    await this.renderRoot.querySelector("till-pass-board")?.updateComplete;
    const line = this.renderRoot.querySelector<HTMLElement>(selector);
    line?.scrollIntoView({ block: "nearest" });
  }

  #queueTableChanged(line: { table?: string }): void {
    this.#tableChangedNext = line;
    this.#tableChangedAfter = this.#request;
  }

  #adoptBoard(read: DevicePassBoard): void {
    this.board = read.board;
    this.#display = read.display;

    this.lostLines = lostLines(read);
    this.slots = read;
    this.nothingLeft = nothingLeft(read);
    for (const key of this.#asks.keys()) if (!this.sending.has(key)) this.#dropAskIfChanged(key);
    if (this.deviceMode)
      this.dispatchEvent(new CustomEvent<DevicePassBoard>("pass-board-snapshot", { detail: read }));
  }

  /** A kept ask survives only while the board still offers its card under the same context. */
  #dropAskIfChanged(key: string): void {
    const card = this.board.toFire.find((offered) => offered.key === key);
    if (card?.releaseContext !== this.#asks.get(key)?.expectedContext) this.#asks.delete(key);
  }

  async #fire(boardId: BoardId, key: string): Promise<void> {
    if (boardId !== "pass" || !this.runsPass || this.sending.has(key)) return;
    const card = this.board.toFire.find((offered) => offered.key === key);
    if (!card) return;
    let ask = this.#asks.get(key);
    if (ask === undefined) {
      if (card.releaseContext == null || card.releaseTicketItemIds.length === 0) return;
      ask = {
        submissionId: crypto.randomUUID(),
        target: card.target,
        ticketItemIds: card.releaseTicketItemIds,
        expectedContext: card.releaseContext,
      };
      this.#asks.set(key, ask);
    }
    this.tableChanged = null;
    this.#tableChangedNext = null;
    this.leverError = undefined;
    this.sending = new Set([...this.sending, key]);
    let reload = true;
    let rechoose = false;
    try {
      await this.#undo.move(undoLabel(card), "fired", [ask], async (fire) => {
        await this.api.releaseDevicePass(fire);
        const undo = { ...fire, submissionId: crypto.randomUUID(), undoOf: fire.submissionId };
        return () => this.api.releaseDevicePass(undo);
      });
      this.#asks.delete(key);
    } catch (error) {
      const { code, status } = (error ?? {}) as { code?: string; status?: unknown };
      if (typeof status !== "number") {
        reload = false;
        this.#dropAskIfChanged(key);
        if (this.#isCurrent(boardId)) {
          this.stale = true;
          this.#failedRequest = this.#request;
          this.#revealStale = true;
        }
      } else {
        this.#asks.delete(key);
        if (this.#switched(error)) reload = false;
        else if (this.#isCurrent(boardId)) {
          rechoose = code === "device.unauthorized" && this.#followsChoice();
          if (code === "ticket.pass_context_changed" || code === "party.not_open" || rechoose)
            this.#queueTableChanged({});
          else this.#leverRefused(card, error);
        }
      }
    } finally {
      const sending = new Set(this.sending);
      sending.delete(key);
      this.sending = sending;
    }
    if (reload && this.#isCurrent(boardId)) await (rechoose ? this.#loadChoice() : this.#reload());
  }

  readonly #undo = new KitchenUndo<() => Promise<unknown>>(() => this.requestUpdate());

  async #ready(boardId: BoardId, key: string, kind: "group" | "bill") {
    const card = this.board.inProgress.find((row) => row.key === key);
    if (boardId !== "pass" || !this.runsPass || card?.target.kind !== kind) return;
    const target = card.target;
    if (target.kind === "group" && !card.party) return;
    const first = card.orders[0];
    const place = (first && passOrderPlace(first)) || cardLabel(card);
    const device = this.#onDevice();
    if (kind === "group") {
      this.tableChanged = null;
      this.#tableChangedNext = null;
    }
    this.leverError = undefined;
    try {
      await this.#undo.move(undoLabel(card), "ready", [target], async (item) => {
        const submissionId = crypto.randomUUID();
        const undo = { submissionId: crypto.randomUUID(), undoOf: submissionId };
        if (item.kind === "bill") {
          const send = (command: { submissionId: string; undoOf?: string }) =>
            device
              ? this.api.bumpDeviceBillReady(item.workingOrderId, command)
              : this.api.bumpBillReady(item.workingOrderId, command);
          await send({ submissionId });
          return () => send(undo);
        }
        const send = (command: {
          submissionId: string;
          expectedPartyRevision: number;
          undoOf?: string;
        }) =>
          device
            ? this.api.bumpDeviceGroupReady(item.partyId, item.groupId, command)
            : this.api.bumpGroupReady(item.partyId, item.groupId, command);
        const result = await send({ submissionId, expectedPartyRevision: card.party!.revision });
        return () => send({ ...undo, expectedPartyRevision: result.revision });
      });
    } catch (error) {
      if (this.#switched(error)) return;
      if (this.#isCurrent(boardId)) {
        if ((error as { code?: string } | null)?.code === "party.out_of_date")
          this.#queueTableChanged({ table: place });
        else this.#leverRefused(card, error);
      }
    }
    if (this.#isCurrent(boardId)) await this.#reload();
  }

  async #reverse() {
    this.leverError = undefined;
    try {
      await this.#undo.reverse(async (send) => {
        await send();
      });
    } catch (error) {
      if (this.#switched(error)) return;
      if (this.#isCurrent("pass")) this.#leverRefused(undefined, error);
    }
    if (this.#isCurrent("pass")) await this.#reload();
  }

  /** The pass offers no other area to choose, so this refusal skips the code's general sentence. */
  #refusalSentence(code: string): string {
    return code === "service_zone.not_allowed" ? t("expo.zone_not_allowed") : codeMessage(code);
  }

  #leverRefused(card: PassCard | undefined, error: unknown): void {
    this.leverError = {
      field: (error as { field?: string } | null)?.field,
      code: (error as { code?: string } | null)?.code ?? "server.internal",
      card: card === undefined ? "" : cardLabel(card),
    };
  }

  async #reprint(boardId: BoardId, orderId: string): Promise<void> {
    this.reprintErrorCode = undefined;
    try {
      await this.api.reprintOrder(orderId);
    } catch (error) {
      if (this.#isCurrent(boardId))
        this.reprintErrorCode = (error as { code?: string } | null)?.code ?? "server.internal";
    }
  }

  #switched(error: unknown): boolean {
    const code = (error as { code?: string } | null)?.code;
    if (
      !this.#onDevice() ||
      !this.isConnected ||
      (code !== "device.unauthorized" && code !== "kitchen_screen.not_allowed")
    )
      return false;
    this.dispatchEvent(
      new CustomEvent("kitchen-screen-changed", {
        detail: { from: this.monitor ? "pass_monitor" : "pass" },
        bubbles: true,
        composed: true,
      }),
    );
    return true;
  }

  #boardId(): BoardId | null {
    return this.selected;
  }

  #isCurrent(boardId: BoardId): boolean {
    return this.isConnected && this.#boardId() === boardId;
  }

  #onDevice(): boolean {
    return this.deviceMode || this.monitor;
  }

  #shows(): boolean {
    return !this.passGone && !this.nothingLeft;
  }

  /** Never a fresh `Date.now()`, so every render in one tick sees the identical `now`. */
  #clockNow(): number {
    return this.now ?? this.#clock.now;
  }

  #columnScope(boardId: BoardId): ColumnScope | null {
    if (boardId === "monitor" && this.deviceHeader) return null;
    if (!this.deviceId || !this.serverOrigin) return null;
    return { venueId: this.serverOrigin, deviceId: this.deviceId, screen: SCOPES[boardId] };
  }

  #columnsFor(boardId: BoardId): ColumnState {
    return this.#layouts.get(this.#columnScope(boardId), boardId);
  }

  #keepColumns(boardId: BoardId, layout: ColumnState): void {
    this.#layouts.keep(this.#columnScope(boardId), boardId, layout);
    this.requestUpdate();
  }

  #back(): void {
    this.dispatchEvent(new CustomEvent("back-to-counter", { bubbles: true, composed: true }));
  }

  #title(): string {
    if (this.watchedStationIds !== undefined) return this.deviceName ?? "";
    return this.#onDevice() && !this.deviceHeader ? (this.deviceName ?? "") : t("expo.title");
  }

  #covers(slot?: "lead"): TemplateResult | typeof nothing {
    const line = this.#shows() ? coversLine(this.slots) : "";
    return line === ""
      ? nothing
      : html`<p class="covers" data-covers slot=${slot ?? nothing}>${line}</p>`;
  }

  #lead(slot?: "lead"): TemplateResult | typeof nothing {
    if (this.deviceHeader)
      return slot === undefined
        ? kitchenDeviceHeader({
            controls: this.deviceHeader,
            heading: this.#title(),
            viewOnly: this.monitor,
          })
        : nothing;
    if (this.#onDevice())
      return html`<h1 class="title" slot=${slot ?? nothing}>${this.#title()}</h1>
        ${this.#covers(slot)}`;
    return this.embedded ? nothing : this.#covers(slot);
  }

  #unavailable(slot?: "status"): TemplateResult[] {
    if (this.choiceFailed && !this.#choiceRead)
      return [
        html`<div slot=${slot ?? nothing}>
          ${kitchenReadFailure("pass", () => this.#refresh())}
        </div>`,
      ];
    const lines = this.passGone
      ? [
          kitchenScreenNoticeText(
            this.goneScreen === null
              ? { kind: "none" }
              : { kind: "unavailable", screen: this.goneScreen },
          ),
        ]
      : this.lostLines;
    return lines.map(
      (line) =>
        html`<p class="unavailable" role="status" data-unavailable slot=${slot ?? nothing}>
          ${line}
        </p>`,
    );
  }

  #empty(boardId: BoardId): TemplateResult | typeof nothing {
    const { held, toFire, inProgress, ready } = this.board;
    if (held.length + toFire.length + inProgress.length + ready.length > 0) return nothing;
    return html`<p class="empty" slot="status" data-empty>
      ${t(boardId === "pass" ? "expo.watcher_empty" : "expo.empty")}
    </p>`;
  }

  override render() {
    const boardId = this.#boardId();
    return html`<section
        class="screen"
        style=${`--board-scale:${boardScales[this.deviceHeader?.size ?? "normal"]}`}
        aria-label=${t("expo.title")}
        ?data-device-header=${this.deviceHeader !== undefined}
      >
        ${
          this.#onDevice() || this.embedded
            ? nothing
            : html`<wt-top-bar
                wrap-heading
                .heading=${this.#title()}
                .backLabel=${t(this.backKey === "expo.back" ? "tab.counter" : this.backKey === "action.back_to_floor" ? "tab.floor" : "action.back")}
                .backAccessibleLabel=${t(this.backKey)}
                @wt-back=${() => this.#back()}
              ></wt-top-bar>`
        }
        ${
          boardId === null || !this.#shows()
            ? html`${this.#lead()}${this.#unavailable()}${
                this.#shows() || (this.passGone && this.goneScreen === null)
                  ? nothing
                  : emptiedScreenGuidance(this.passGone)
              }`
            : this.#board(boardId)
        }
        ${boardId === "pass" && this.runsPass && this.#shows() ? this.#undo.render(() => void this.#reverse()) : nothing}
      </section>
      ${
        this.columnsWindow === null || boardId === null
          ? nothing
          : this.#renderColumnsWindow(boardId, this.columnsWindow)
      }`;
  }

  #board(boardId: BoardId): TemplateResult {
    return html`<till-pass-board
      .textScale=${boardScales[this.deviceHeader?.size ?? "normal"]}
      .board=${this.board}
      .mode=${MODES[boardId]}
      .runsPass=${this.runsPass}
      .columns=${this.#columnsFor(boardId)}
      .now=${this.#clockNow()}
      .sending=${this.sending}
      .showReprint=${!this.#onDevice()}
      .deviceHeader=${
        this.deviceHeader && {
          controls: this.deviceHeader,
          heading: this.#title(),
          viewOnly: boardId === "monitor",
          columnsGuide: boardId === "pass" ? "kitchen-service.pass-screen" : undefined,
        }
      }
      .reducedMotion=${this.reducedMotion}
      @pass-fire=${(event: Event) => {
        event.stopPropagation();
        void this.#fire(boardId, (event as CustomEvent<{ key: string }>).detail.key);
      }}
      @pass-group-ready=${(event: Event) => {
        event.stopPropagation();
        void this.#ready(boardId, (event as CustomEvent<{ key: string }>).detail.key, "group");
      }}
      @pass-bill-ready=${(event: Event) => {
        event.stopPropagation();
        void this.#ready(boardId, (event as CustomEvent<{ key: string }>).detail.key, "bill");
      }}
      @pass-reprint=${(event: Event) => {
        event.stopPropagation();
        void this.#reprint(boardId, (event as CustomEvent<{ orderId: string }>).detail.orderId);
      }}
      @toggle-column=${(event: Event) => {
        event.stopPropagation();
        const { key } = (event as CustomEvent<{ key: ColumnKey }>).detail;
        this.#keepColumns(boardId, toggleColumnCollapsed(this.#columnsFor(boardId), key));
      }}
      @open-columns=${(event: Event) => {
        event.stopPropagation();
        const { opener } = (event as CustomEvent<{ opener: HTMLElement }>).detail;
        this.columnsWindow = { boardId, opener };
      }}
      >${this.#lead("lead")}${this.#unavailable("status")}
      <p class="stale" role="status" slot="status" ?data-stale=${this.stale}>
        ${this.stale ? html`<till-stale-since .since=${this.#lastGoodAt}></till-stale-since>` : nothing}
      </p>
      <div slot="status" style="display: contents">
        ${localRefusals(
          this.reprintErrorCode
            ? refusalBox(
                {
                  action: "reprint",
                  said: this.#refusalSentence(this.reprintErrorCode),
                  close: () => {
                    this.reprintErrorCode = undefined;
                  },
                },
                { resting: () => this },
              )
            : nothing,
          this.leverError
            ? refusalBox(
                {
                  action: "lever",
                  said: this.leverError.card
                    ? `${this.leverError.card}: ${this.#refusalSentence(this.leverError.code)}`
                    : dishChanged(this.leverError.code) ||
                        this.leverError.code === "ticket.pass_context_changed" ||
                        this.leverError.code === "party.out_of_date" ||
                        (this.leverError.code === "management.request_invalid" &&
                          this.leverError.field === "undoOf")
                      ? t("station.order_changed")
                      : this.leverError.code === "printer.not_found"
                        ? t("pass.undo_fire_printer")
                        : this.#refusalSentence(this.leverError.code),
                  close: () => {
                    this.leverError = undefined;
                  },
                },
                { resting: () => this },
              )
            : nothing,
        )}
      </div>
      ${
        this.tableChanged
          ? html`<p class="table-changed" role="status" slot="status" data-table-changed>
              ${
                this.tableChanged.table === undefined
                  ? nothing
                  : t("station.table_changed_named").replace(
                      "{table}",
                      () => this.tableChanged!.table!,
                    )
              }
              ${t("station.table_changed")}
            </p>`
          : nothing
      }${this.#empty(boardId)}</till-pass-board
    >`;
  }

  #renderColumnsWindow(boardId: BoardId, open: ColumnsWindow): TemplateResult | typeof nothing {
    if (open.boardId !== boardId) return nothing;
    return html`<till-kitchen-columns-dialog
      .layout=${this.#columnsFor(boardId)}
      .names=${passColumnNames()}
      .boardName=${this.#title()}
      .opener=${open.opener}
      @column-move=${(event: Event) => {
        event.stopPropagation();
        this.#layouts.applyMove(this.#columnScope(boardId), boardId, event);
        this.requestUpdate();
      }}
      @column-show=${(event: Event) => {
        event.stopPropagation();
        this.#layouts.applyShow(this.#columnScope(boardId), boardId, event);
        this.requestUpdate();
      }}
      @close=${(event: Event) => {
        event.stopPropagation();
        if (this.columnsWindow === open) this.columnsWindow = null;
      }}
    ></till-kitchen-columns-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-pass-screen": TillPassScreen;
  }
}
