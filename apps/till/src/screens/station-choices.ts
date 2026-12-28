import { focusFirstInvalid } from "@waitron/ui";
import type { DraftScope, LeaveReason, LeaveCoordinator } from "@waitron/ui";
import { keyed } from "lit/directives/keyed.js";
import type { EditDeadEnds } from "../state/till-app-types.js";
import type { DeadEndAnswer } from "../api/drafts-api.js";
import type { ChangeLineDetail } from "./till-table-order-screen.js";
import { askStoredDeadEnds, type StoredDeadEndsAsk } from "../state/stored-dead-ends.js";
import type { DeadEndsDecision } from "../widgets/dead-ends-dialog.js";
import { renderEditDeadEnds } from "../widgets/edit-dead-ends-dialog.js";
import { html, nothing, type TemplateResult, type LitElement } from "lit";
import type { TillApi } from "../api/client.js";
import type { TableParty } from "../api/floor-api.js";
import type { Station } from "../api/kitchen-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";
import type { ReadOptions } from "../api/till-request.js";
import { stationNameOf } from "../i18n/sent-item-refusal.js";
import type { StringKey } from "../i18n/strings.js";
import type { CapabilityFlag } from "../layout.js";
import { adjustableListing } from "../state/adjust-target.js";
import type { CounterError } from "../state/counter-error.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { lineWriteError } from "../state/refusal-errors.js";
import type { DishMove, WaitingOrderMove } from "../state/station-move-types.js";
import type { RefreshList, Reread } from "../state/till-app-types.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { MOVE_STATION_MAX_LINES } from "../till-app-helpers.js";
import type { StoredLines } from "../widgets/basket.js";
import { waitingScope } from "../widgets/counter-waiting.js";
import { lineProductName } from "../widgets/product-name.js";
import { moveRefusalKey } from "../widgets/station-choice-dialog.js";
import { stationMoveView } from "../widgets/station-move-view.js";

interface MakeAtChoice {
  index: number;
  line: OrderLine;
  orderId: string;
  session: number;
}

interface StationChoicesCallbacks {
  api(): TillApi;
  operatorSession(): number;
  operatorName(): string;
  orderVisit(): number;
  activeTabId(): string | undefined;
  orderParty(): TableParty | null;
  capabilities(): readonly CapabilityFlag[];
  counterLines(): StoredLines | null;
  counterWaiting(): readonly CounterWaitingOrder[];
  stations(): Station[];
  counterOrderInFlight(): boolean;
  errorKey(error: CounterError | undefined): void;
  setStations(stations: Station[]): void;
  tableDraft(): WorkingOrderStore | null;
  coordinator(): LeaveCoordinator;
  billCompositionCurrent(asked: EditDeadEnds["composition"]): boolean;
  hasLeftOrder(id: string, visit: number): boolean;
  retryLine(event: CustomEvent<ChangeLineDetail>): Promise<void>;
  billChoiceEdit(id: string): BillEditExpected | null;
  billChoiceCurrent(edit: BillEditExpected): boolean;
  resend<T>(
    write: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
    live: () => boolean,
  ): Promise<T>;
  reloadCounterOrder(id: string, session: number, owner: object | null): Promise<Reread>;
  loadTabLines(): Promise<boolean>;
  refreshBillDraft(): Promise<void>;
  refreshAfterWrite(list: RefreshList, message: StringKey): Promise<void>;
}

export class StationChoices {
  #edit: EditDeadEnds | null = null;
  #editDeadEndsScope?: DraftScope<string | undefined>;
  #editDeadEndsOwner?: ChangeLineDetail;
  #editDeadEndsClose?: (reason: LeaveReason) => Promise<boolean>;
  #question: { answer: DeadEndAnswer; allowRemove: boolean } | null = null;
  #resolveDeadEnds?: (decision: DeadEndsDecision | null) => void;
  #stationsRead = 0;
  #stationsLoaded = false;

  get editDeadEnds() {
    return this.#edit;
  }
  set editDeadEnds(value: EditDeadEnds | null) {
    if (this.#edit === value) return;
    this.#edit = value;
    this.host.requestUpdate();
  }

  #moveStationOpening: object | null = null;
  #makeAtOpening: object | null = null;
  #counterMoveSubmitting: object | null = null;
  #move: DishMove | WaitingOrderMove | null = null;
  #makeAt: MakeAtChoice | null = null;

  constructor(
    private readonly host: Pick<
      LitElement,
      "isConnected" | "renderRoot" | "requestUpdate" | "updateComplete"
    >,
    private readonly store: WorkingOrderStore,
    private readonly callbacks: StationChoicesCallbacks,
  ) {}

  private get movingStation() {
    return this.#move;
  }

  private set movingStation(move: DishMove | WaitingOrderMove | null) {
    if (this.#move === move) return;
    this.#move = move;
    this.host.requestUpdate();
  }

  private get makingAt() {
    return this.#makeAt;
  }

  private set makingAt(choice: MakeAtChoice | null) {
    if (this.#makeAt === choice) return;
    this.#makeAt = choice;
    this.host.requestUpdate();
  }

  private set errorKey(error: CounterError | undefined) {
    this.callbacks.errorKey(error);
  }

  get moveOpen(): boolean {
    return this.movingStation !== null;
  }

  /** A pending station read belongs to the basket, face, and session where its choice started. */
  dismiss(): void {
    this.#makeAtOpening = null;
    this.#moveStationOpening = null;
    this.makingAt = null;
    this.movingStation = null;
  }

  basketLoaded(stationChoiceOwner: object | null): void {
    // Only a counter Move's own reread keeps its refusal choice.
    if (stationChoiceOwner === null || stationChoiceOwner !== this.#counterMoveSubmitting) {
      this.dismiss();
      this.#counterMoveSubmitting = null;
    }
  }

  async openMoveStation(event: Event): Promise<void> {
    const detail = (
      event as CustomEvent<{
        workingOrderId: string;
        lineId: string;
        lineIds?: string[];
        name: string;
        stationId: string | null;
        counter?: boolean;
        selection?: { moved: () => void };
        /** False once the ⋮ sheet Move to station… was tapped on has closed. */
        asked?: () => boolean;
      }>
    ).detail;
    if (
      this.movingStation !== null ||
      this.#moveStationOpening !== null ||
      this.makingAt !== null ||
      this.#makeAtOpening !== null ||
      (detail.counter === true && this.#counterMoveSubmitting !== null)
    )
      return;
    const opening = {};
    this.#moveStationOpening = opening;
    const session = this.callbacks.operatorSession();
    const api = this.callbacks.api();
    const visit = this.callbacks.orderVisit();
    const orderId = detail.counter === true ? this.store.id : this.callbacks.activeTabId();
    const revision = this.store.revision;
    const generation = this.store.loadGeneration;
    const expectedEdit =
      detail.counter === true ? null : this.callbacks.billChoiceEdit(detail.workingOrderId);
    if (detail.counter !== true && expectedEdit === null) {
      this.#moveStationOpening = null;
      return;
    }
    const bill =
      expectedEdit === null
        ? undefined
        : {
            expectedEdit,
            api: this.callbacks.api(),
            session,
            visit,
            partyId: this.callbacks.orderParty()!.id,
            viewBillId: orderId,
          };
    const counterEligible = () =>
      detail.counter !== true ||
      this.#counterStationMoveCurrent({
        orderId: detail.workingOrderId,
        revision,
        generation,
        lineId: detail.lineId,
      });
    const limit = detail.counter === true ? limited(TABLE_REQUEST_LIMIT_MS) : null;
    try {
      if (!counterEligible()) return;
      if (limit === null) await this.loadStations();
      else await this.loadStations(true, { signal: limit.signal });
      if (
        limit?.signal.aborted === true ||
        api !== this.callbacks.api() ||
        this.#moveStationOpening !== opening ||
        detail.asked?.() === false ||
        session !== this.callbacks.operatorSession() ||
        visit !== this.callbacks.orderVisit() ||
        orderId !== (detail.counter === true ? this.store.id : this.callbacks.activeTabId()) ||
        (bill !== undefined &&
          (!this.#stationBillCurrent(bill) ||
            !this.callbacks.billChoiceCurrent(bill.expectedEdit))) ||
        !counterEligible()
      )
        return;
      this.movingStation = {
        ...detail,
        refusal: null,
        busy: false,
        ...(bill === undefined ? {} : { bill }),
        ...(detail.counter === true
          ? {
              basketRevision: revision,
              basketGeneration: generation,
              counterContext: { api, session, visit },
            }
          : {}),
      };
    } catch {
      if (
        api === this.callbacks.api() &&
        session === this.callbacks.operatorSession() &&
        visit === this.callbacks.orderVisit()
      )
        this.errorKey = "table.error";
    } finally {
      limit?.done();
      if (this.#moveStationOpening === opening) this.#moveStationOpening = null;
    }
  }

  #counterStationMoveCurrent(open: {
    orderId: string;
    revision: number;
    generation: number;
    lineId: string;
  }): boolean {
    const listing = adjustableListing(
      this.store,
      this.callbacks.counterLines(),
      this.callbacks.counterOrderInFlight(),
    );
    return (
      this.host.isConnected &&
      this.callbacks.operatorName() !== "" &&
      this.callbacks.capabilities().includes("take-orders") &&
      open.generation === this.store.loadGeneration &&
      listing !== null &&
      listing.orderId === open.orderId &&
      listing.revision === open.revision &&
      listing.lines.some(
        (line) =>
          line.id === open.lineId &&
          (line.parentLineNo ?? null) === null &&
          line.movable &&
          (line.sentAt !== null || line.firedAt !== null),
      )
    );
  }

  async openMakeAt(event: Event): Promise<void> {
    if (
      this.makingAt !== null ||
      this.#makeAtOpening !== null ||
      this.movingStation !== null ||
      this.#moveStationOpening !== null ||
      this.#counterMoveSubmitting !== null
    )
      return;
    const index = (event as CustomEvent<number>).detail;
    const orderId = this.store.id;
    const session = this.callbacks.operatorSession();
    const visit = this.callbacks.orderVisit();
    const line = this.store.lines[index];
    if (line === undefined) return;
    const opening = {};
    this.#makeAtOpening = opening;
    try {
      await this.loadStations();
      if (
        this.#makeAtOpening !== opening ||
        this.movingStation !== null ||
        orderId !== this.store.id ||
        session !== this.callbacks.operatorSession() ||
        visit !== this.callbacks.orderVisit() ||
        this.store.lines[index] !== line
      )
        return;
      this.makingAt = { index, line, orderId, session };
    } finally {
      if (this.#makeAtOpening === opening) this.#makeAtOpening = null;
    }
  }

  #onMakeAtChosen(event: Event, open: NonNullable<typeof this.makingAt>): void {
    if (this.makingAt !== open) return;
    const stationId = (event as CustomEvent<{ stationId: string | null }>).detail.stationId;
    this.makingAt = null;
    if (
      open.orderId === this.store.id &&
      open.session === this.callbacks.operatorSession() &&
      this.store.lines[open.index] === open.line
    )
      this.store.setLineMakeAt(open.index, stationId ?? undefined, true);
  }

  #stationBillCurrent(bill: NonNullable<DishMove["bill"]>): boolean {
    return (
      this.host.isConnected &&
      bill.api === this.callbacks.api() &&
      bill.session === this.callbacks.operatorSession() &&
      bill.visit === this.callbacks.orderVisit() &&
      bill.partyId === this.callbacks.orderParty()?.id &&
      bill.viewBillId === this.callbacks.activeTabId()
    );
  }

  async #onStationChosen(event: Event, open: DishMove): Promise<void> {
    if (this.movingStation !== open) return;
    const stationId = (event as CustomEvent<{ stationId: string | null }>).detail.stationId;
    if (open.busy || stationId === null || stationId === open.stationId) return;
    if (open.bill !== undefined) {
      if (!this.#stationBillCurrent(open.bill)) {
        this.movingStation = null;
        return;
      }
      if (!this.callbacks.billChoiceCurrent(open.bill.expectedEdit)) {
        this.movingStation = { ...open, refusal: "draft.out_of_date" };
        return;
      }
    }
    if (
      open.counter === true &&
      (open.counterContext?.api !== this.callbacks.api() ||
        open.counterContext.session !== this.callbacks.operatorSession() ||
        open.counterContext.visit !== this.callbacks.orderVisit() ||
        !this.#counterStationMoveCurrent({
          orderId: open.workingOrderId,
          revision: open.basketRevision!,
          generation: open.basketGeneration!,
          lineId: open.lineId,
        }))
    ) {
      this.movingStation = null;
      return;
    }
    const body = {
      submissionId: crypto.randomUUID(),
      lineIds: open.lineIds ?? [open.lineId],
      stationId,
      expectedEdit: open.bill?.expectedEdit ?? null,
    };
    const busy = { ...open, busy: true, refusal: null };
    this.movingStation = busy;
    const session = this.callbacks.operatorSession();
    const visit = this.callbacks.orderVisit();
    const generation = this.store.loadGeneration;
    const counterSubmission = open.counter === true ? {} : null;
    if (counterSubmission !== null) this.#counterMoveSubmitting = counterSubmission;
    const unlock = counterSubmission === null ? () => {} : this.store.lockEdits();
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    const api = open.bill?.api ?? open.counterContext?.api ?? this.callbacks.api();
    const live = () =>
      session === this.callbacks.operatorSession() &&
      api === this.callbacks.api() &&
      (open.bill === undefined || this.#stationBillCurrent(open.bill));
    try {
      await this.callbacks.resend(
        (signal) => api.moveDishStation(open.workingOrderId, body, { signal }),
        limit.signal,
        live,
      );
      if (!live()) return;
      if (this.movingStation === busy) {
        this.movingStation = null;
        open.selection?.moved();
      }
      if (open.counter === true) {
        if (
          generation === this.store.loadGeneration &&
          session === this.callbacks.operatorSession() &&
          visit === this.callbacks.orderVisit()
        )
          await this.callbacks.reloadCounterOrder(open.workingOrderId, session, counterSubmission);
      } else await this.callbacks.loadTabLines();
    } catch (error) {
      if (!live()) return;
      const refusal = lineWriteError(error);
      if (this.movingStation === busy)
        this.movingStation = {
          ...open,
          busy: false,
          refusal:
            typeof refusal === "object" && "code" in refusal
              ? refusal.code
              : ((error as { code?: string }).code ?? "server.internal"),
          stationName: stationNameOf(error),
        };
      if (open.counter === true) {
        if (
          generation === this.store.loadGeneration &&
          session === this.callbacks.operatorSession() &&
          visit === this.callbacks.orderVisit()
        )
          await this.callbacks.reloadCounterOrder(open.workingOrderId, session, counterSubmission);
      } else await this.callbacks.loadTabLines();
    } finally {
      limit.done();
      unlock();
      if (this.#counterMoveSubmitting === counterSubmission) this.#counterMoveSubmitting = null;
      if (open.bill !== undefined && live()) await this.callbacks.refreshBillDraft();
    }
  }

  /** The waiting row for `id` while it is a paid order with a dish that can still move. */
  #movableWaitingRow(id: string): CounterWaitingOrder | undefined {
    return this.callbacks
      .counterWaiting()
      .find((row) => row.id === id && row.status === "settled" && row.movableDishes.length > 0);
  }

  async openMoveWaitingOrder(event: Event): Promise<void> {
    const { id } = (event as CustomEvent<{ id: string }>).detail;
    if (
      this.movingStation !== null ||
      this.#moveStationOpening !== null ||
      this.makingAt !== null ||
      this.#makeAtOpening !== null ||
      this.#movableWaitingRow(id) === undefined
    )
      return;
    const opening = {};
    this.#moveStationOpening = opening;
    const session = this.callbacks.operatorSession();
    const api = this.callbacks.api();
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      await this.loadStations(true, { signal: limit.signal });
      const row = this.#movableWaitingRow(id);
      if (
        this.#moveStationOpening !== opening ||
        session !== this.callbacks.operatorSession() ||
        api !== this.callbacks.api() ||
        row === undefined
      )
        return;
      const at = new Set(row.movableDishes.map((dish) => dish.stationId));
      this.movingStation = {
        kind: "waiting",
        workingOrderId: id,
        name: waitingScope(row),
        stationId: at.size === 1 ? [...at][0]! : null,
        refusal: null,
        busy: false,
        session,
        api,
      };
    } catch (error) {
      if (
        this.#moveStationOpening === opening &&
        session === this.callbacks.operatorSession() &&
        api === this.callbacks.api()
      )
        this.errorKey = lineWriteError(error);
    } finally {
      limit.done();
      if (this.#moveStationOpening === opening) this.#moveStationOpening = null;
    }
  }

  /**
   * Names the dishes the waiting list holds NOW, not when the dialog opened. The move is all or
   * nothing, so a refusal is said as the order's; once the list is read again it stays in the dialog
   * only while the order still has a dish to move.
   */
  async #onWaitingStationChosen(event: Event, open: WaitingOrderMove): Promise<void> {
    if (this.movingStation !== open) return;
    const stationId = (event as CustomEvent<{ stationId: string | null }>).detail.stationId;
    if (open.busy || stationId === null || stationId === open.stationId) return;
    // A moved dish is still listed as movable, at its new station: left in, a second press after a
    // capped move would name the same dishes again and never reach the rest.
    const lineIds = (this.#movableWaitingRow(open.workingOrderId)?.movableDishes ?? [])
      .filter((dish) => dish.stationId !== stationId)
      .slice(0, MOVE_STATION_MAX_LINES)
      .map((dish) => dish.lineId);
    if (lineIds.length === 0) {
      this.movingStation = null;
      return;
    }
    const body = {
      submissionId: crypto.randomUUID(),
      lineIds,
      stationId,
      expectedEdit: null,
    };
    const busy = { ...open, busy: true, refusal: null };
    this.movingStation = busy;
    this.errorKey = undefined;
    const live = () =>
      this.host.isConnected &&
      open.session === this.callbacks.operatorSession() &&
      open.api === this.callbacks.api();
    if (!live()) return;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    let refusal: string | null = null;
    let stationName = "";
    try {
      await this.callbacks.resend(
        (signal) => open.api.moveDishStation(open.workingOrderId, body, { signal }),
        limit.signal,
        live,
      );
    } catch (error) {
      refusal = (error as { code?: string } | undefined)?.code ?? "server.internal";
      stationName = stationNameOf(error);
    } finally {
      limit.done();
    }
    if (!live()) return;
    if (refusal === null) {
      if (this.movingStation === busy) this.movingStation = null;
      await this.callbacks.refreshAfterWrite("waiting", "refresh.waiting_after_move");
      return;
    }
    const refused = { ...open, refusal, stationName };
    if (this.movingStation === busy) this.movingStation = refused;
    await this.callbacks.refreshAfterWrite("waiting", "refresh.waiting");
    if (
      !live() ||
      this.movingStation !== refused ||
      this.#movableWaitingRow(open.workingOrderId) !== undefined
    )
      return;
    this.movingStation = null;
    const key = moveRefusalKey(refusal, true);
    this.errorKey =
      key === undefined ? { code: refusal } : { sentDishRefused: { key, stationName } };
  }

  renderMoveStation() {
    const open = this.movingStation;
    if (open === null) return nothing;
    return stationMoveView(
      this.host.renderRoot,
      open,
      this.callbacks.stations(),
      (event) =>
        void (open.kind === "waiting"
          ? this.#onWaitingStationChosen(event, open)
          : this.#onStationChosen(event, open)),
      () => this.movingStation === open,
      () => (this.movingStation = null),
    );
  }

  renderMakeAt() {
    const open = this.makingAt;
    if (open === null) return nothing;
    return html`<till-station-choice-dialog
      mode="make-at"
      .dishName=${lineProductName(open.line.product)}
      .stations=${this.callbacks.stations()}
      .currentStationId=${open.line.makeAt ?? null}
      @station-chosen=${(event: Event) => this.#onMakeAtChosen(event, open)}
      @close=${() => {
        if (this.makingAt === open) this.makingAt = null;
      }}
    ></till-station-choice-dialog>`;
  }

  async loadStations(throwOnFailure = false, ...options: [] | [ReadOptions]): Promise<void> {
    const read = ++this.#stationsRead;
    try {
      const stations = await this.callbacks.api().listStations(...options);
      if (read === this.#stationsRead) {
        this.callbacks.setStations(stations);
        this.#stationsLoaded = true;
        this.clearUnlistedDraftStations();
        this.clearUnlistedCounterStations();
      }
    } catch (error) {
      if (throwOnFailure) throw error;
    }
  }

  clearUnlistedDraftStations(): void {
    if (!this.#stationsLoaded) return;
    const draft = this.callbacks.tableDraft();
    if (draft === null) return;
    const available = new Set(this.callbacks.stations().map((station) => station.id));
    draft.lines.forEach((line, index) => {
      if (line.makeAt !== undefined && !available.has(line.makeAt))
        draft.setLineMakeAt(index, undefined);
    });
  }

  clearUnlistedCounterStations(): void {
    if (!this.#stationsLoaded) return;
    const available = new Set(this.callbacks.stations().map((station) => station.id));
    this.store.lines.forEach((line, index) => {
      if (line.custom === undefined && line.makeAt !== undefined && !available.has(line.makeAt))
        this.store.setLineMakeAt(index, undefined);
    });
  }
  /** There is one question window: a question still waiting when another opens gets `null`, the
   * answer Cancel gives, or its caller would wait for good. */
  openDeadEnds(answer: DeadEndAnswer, allowRemove: boolean): Promise<DeadEndsDecision | null> {
    this.#resolveDeadEnds?.(null);
    return new Promise((resolve) => {
      this.#resolveDeadEnds = resolve;
      this.#question = { answer, allowRemove };
      this.host.requestUpdate();
    });
  }

  #answerDeadEnds(decision: DeadEndsDecision | null): void {
    if (this.#question !== null) {
      this.#question = null;
      this.host.requestUpdate();
    }
    const resolve = this.#resolveDeadEnds;
    this.#resolveDeadEnds = undefined;
    resolve?.(decision);
  }

  askStoredDeadEnds(workingOrderId: string, asked: StoredDeadEndsAsk, toZoneId?: string) {
    return askStoredDeadEnds(this.openDeadEnds.bind(this), workingOrderId, asked, toZoneId);
  }
  releaseEditDeadEnds(): void {
    this.#editDeadEndsScope?.dispose();
    this.#editDeadEndsScope = undefined;
    this.#editDeadEndsOwner = undefined;
    this.#editDeadEndsClose = undefined;
  }

  syncEditDeadEnds(): void {
    const pending = this.editDeadEnds;
    if (pending === null || !this.#editDeadEndsCurrent(pending)) {
      this.releaseEditDeadEnds();
      return;
    }
    if (!this.host.isConnected || this.#editDeadEndsOwner === pending.change) return;
    this.releaseEditDeadEnds();
    this.#editDeadEndsOwner = pending.change;
    this.#editDeadEndsClose = (reason) => this.#beforeEditDeadEndsClose(pending, reason);
    this.#editDeadEndsScope = this.callbacks.coordinator().register<string | undefined>({
      id: pending.change,
      parent: this.host,
      current: () => this.editDeadEnds?.stationId,
      snapshot: (value) => value,
      equal: (left, right) => left === right,
      restore: (stationId) => {
        const current = this.editDeadEnds;
        if (current?.change === pending.change) this.editDeadEnds = { ...current, stationId };
      },
    });
    // A line-edit question starts without a chosen station.
    this.#editDeadEndsScope.commit(undefined);
  }

  #editDeadEndsCurrent(pending: EditDeadEnds): boolean {
    return (
      this.host.isConnected &&
      this.editDeadEnds?.change === pending.change &&
      this.callbacks.billCompositionCurrent(pending.composition) &&
      this.callbacks.activeTabId() === pending.orderId &&
      !this.callbacks.hasLeftOrder(pending.orderId, pending.visit)
    );
  }

  async #beforeEditDeadEndsClose(pending: EditDeadEnds, reason: LeaveReason): Promise<boolean> {
    if (!this.#editDeadEndsCurrent(pending)) return false;
    return (
      (await this.callbacks.coordinator().request({
        scopes: [pending.change],
        reason,
        proceed: () => undefined,
      })) === "proceeded" && this.#editDeadEndsCurrent(pending)
    );
  }

  #retryEditDeadEnd(pending: EditDeadEnds): void {
    if (!this.#editDeadEndsCurrent(pending)) return;
    if (pending.stationId === undefined) {
      this.editDeadEnds = { ...pending, attempted: true };
      void this.host.updateComplete.then(() => {
        const dialog = this.host.renderRoot.querySelector("[data-edit-dead-ends]");
        if (dialog && this.#editDeadEndsCurrent(pending)) void focusFirstInvalid(dialog);
      });
      return;
    }
    this.#editDeadEndsScope?.commit(pending.stationId);
    this.releaseEditDeadEnds();
    this.editDeadEnds = null;
    void this.callbacks.retryLine(
      new CustomEvent<ChangeLineDetail>("change-line", {
        detail: {
          ...pending.change,
          patch: { ...pending.change.patch, makeAt: pending.stationId },
        },
      }),
    );
  }

  renderEditDeadEnds(): TemplateResult | typeof nothing {
    const pending = this.editDeadEnds;
    if (pending === null || !this.#editDeadEndsCurrent(pending)) return nothing;
    return renderEditDeadEnds(pending, {
      current: () => this.#editDeadEndsCurrent(pending),
      beforeClose: this.#editDeadEndsClose,
      closed: () => {
        this.releaseEditDeadEnds();
        this.editDeadEnds = null;
      },
      pickStation: (stationId) => {
        this.editDeadEnds = { ...pending, stationId };
        this.#editDeadEndsScope?.changed();
      },
      retry: () => this.#retryEditDeadEnd(pending),
    });
  }

  resetStations(): void {
    this.#stationsRead++;
    this.callbacks.setStations([]);
    this.#stationsLoaded = false;
  }

  renderDeadEnds() {
    return this.#question === null
      ? nothing
      : keyed(
          this.#question,
          html`<till-dead-ends-dialog
            .answer=${this.#question.answer}
            .allowRemove=${this.#question.allowRemove}
            @dead-ends-continue=${(event: CustomEvent<DeadEndsDecision>) => this.#answerDeadEnds(event.detail)}
            @dead-ends-cancel=${() => this.#answerDeadEnds(null)}
          ></till-dead-ends-dialog>`,
        );
  }
}
