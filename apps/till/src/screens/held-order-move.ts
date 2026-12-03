import type { AllergyMoveRead, AllergyPatch } from "@waitron/module";
import { html, nothing, type LitElement, type TemplateResult } from "lit";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { MoveBillResult, TableState } from "../api/floor-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import type { CheckRequest } from "../state/bill-discounts-controller.js";
import { counterBillEdit, expectedEditOf } from "../state/bill-edit.js";
import type { CounterError } from "../state/counter-error.js";
import { checkWording } from "../state/discount-check-words.js";
import { TABLE_REQUEST_LIMIT_MS, asRefusal, limited } from "../state/draft-sync.js";
import { shownUnder } from "../state/floor-today.js";
import { isPartyOutOfDate } from "../state/refusal-errors.js";
import type { CounterRelocation } from "../state/till-app-types.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import { allergyFieldRefusal } from "../till-app-helpers.js";
import type {
  HeldRelocationOpenDetail,
  MoveHeldOrderDetail,
  TillHeldOrders,
} from "../widgets/held-orders.js";
import { writeWithClosedZone, type LateSendPrompt } from "../widgets/late-send-prompts.js";
import type {
  AllergyConfirmDetail,
  AllergyFieldRefusal,
  TillPartyAllergyDialog,
} from "../widgets/party-allergy-dialog.js";
import { otherPartyRead, type SeatedRead } from "../widgets/table-targets.js";
import type { TableAllergy } from "./table-allergy.js";

interface MoveAllergyDialog {
  key: string;
  view: AllergyMoveRead;
  busy: boolean;
  retryOnly: boolean;
  refusal: string;
  fieldRefusal?: AllergyFieldRefusal;
  resolve: (patch: AllergyPatch | null) => void;
}

interface HeldOrderMoveCallbacks {
  api(): TillApi;
  operatorSession(): number;
  inOrder(): boolean;
  screen(): CounterRelocation["screen"];
  activeTabKey(): CounterRelocation["tab"];
  drill(): CounterRelocation["drill"];
  store(): Pick<WorkingOrderStore, "id" | "loadGeneration">;
  basketPayload(): string;
  tables(): readonly TableState[];
  replaceBasket(proceed: () => Promise<void>): void;
  clearBasket(): void;
  reportError(error: CounterError | undefined): void;
  offerConflicts(
    error: unknown,
    asked: CounterRelocation,
    chooseAgain: (() => void) | undefined,
    live: () => boolean,
  ): boolean;
  askStoredDeadEnds(
    orderId: string,
    asked: { api: TillApi; expectedEdit: BillEditExpected | null; current: () => boolean },
    toZoneId?: string,
  ): Promise<boolean>;
  presentLateSend(prompt: LateSendPrompt): void;
  askDiscounts(error: unknown, moving: CheckRequest): Promise<true> | false;
  onTableRefusal(error: unknown, live: () => boolean): Promise<void>;
  sayMoved(table: string, overpaid?: string): void;
  printOwedReceipt(orderId: string): Promise<void> | undefined;
  showReceipt(orderId: string, invoice: NonNullable<MoveBillResult["invoice"]>): void;
  refreshHeld(message: "refresh.held" | "refresh.held_after_move"): Promise<void>;
  resend<T>(
    write: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
    live: () => boolean,
  ): Promise<T>;
}

export class HeldOrderMove {
  readonly #heldRelocationPrompts = new WeakMap<object, Promise<CounterRelocation | null>>();

  #moveAllergyOpening?: { asked: CounterRelocation; controller: AbortController };
  #dialog: MoveAllergyDialog | null = null;

  constructor(
    private readonly host: LitElement,
    private readonly tableAllergy: TableAllergy,
    private readonly callbacks: HeldOrderMoveCallbacks,
  ) {}

  private get moveAllergyDialog(): MoveAllergyDialog | null {
    return this.#dialog;
  }

  private set moveAllergyDialog(dialog: MoveAllergyDialog | null) {
    if (this.#dialog === dialog) return;
    this.#dialog = dialog;
    this.host.requestUpdate();
  }

  closeStale(): void {
    if (this.#moveAllergyOpening && !this.#moveAllergyCurrent()) this.close();
  }

  #moveAllergyCurrent(): boolean {
    return (
      this.host.isConnected &&
      this.#moveAllergyOpening !== undefined &&
      this.#counterRelocationCurrent(this.#moveAllergyOpening.asked)
    );
  }

  close(confirmed = false): void {
    if (confirmed && this.moveAllergyDialog)
      this.host.renderRoot
        .querySelector<TillPartyAllergyDialog>("till-party-allergy-dialog")
        ?.commitConfirmed(this.moveAllergyDialog.key);
    this.moveAllergyDialog?.resolve(null);
    this.moveAllergyDialog = null;
    this.#moveAllergyOpening?.controller.abort();
    this.#moveAllergyOpening = undefined;
  }

  render(): TemplateResult | typeof nothing {
    const open = this.moveAllergyDialog;
    if (!open) return nothing;
    return html`<till-party-allergy-dialog
      .view=${open.view}
      .scopeKey=${open.key}
      .busy=${open.busy}
      .retryOnly=${open.retryOnly}
      .refusal=${open.refusal}
      .fieldRefusal=${open.fieldRefusal ?? null}
      .draftParent=${this.host}
      @allergy-confirm=${(event: CustomEvent<AllergyConfirmDetail>) => {
        event.stopPropagation();
        if (
          this.moveAllergyDialog !== open ||
          open.busy ||
          !this.#moveAllergyCurrent() ||
          event.detail.scopeKey !== open.key ||
          event.detail.expectedPartyRevision !== (open.view.snapshot?.revision ?? null)
        )
          return;
        this.moveAllergyDialog = { ...open, busy: true, refusal: "", fieldRefusal: undefined };
        open.resolve(event.detail.patch);
      }}
      @allergy-cancel=${(event: Event) => {
        event.stopPropagation();
        if (this.moveAllergyDialog === open && !open.busy && !open.retryOnly) this.close();
      }}
    ></till-party-allergy-dialog>`;
  }

  async #moveCounterWithAllergy(
    asked: CounterRelocation,
    chooseAgain: (() => void) | undefined,
  ): Promise<MoveBillResult | false> {
    if (this.#moveAllergyOpening || this.tableAllergy.open) return false;
    const opening = { asked, controller: new AbortController() };
    this.#moveAllergyOpening = opening;
    const current = () => this.#moveAllergyOpening === opening && this.#moveAllergyCurrent();
    const offerDraftConflict = (error: unknown) => {
      if (!current()) return false;
      const observed = opening.asked;
      return this.callbacks.offerConflicts(
        error,
        observed,
        chooseAgain,
        () => this.host.isConnected && this.#counterRelocationCurrent(observed),
      );
    };
    const revisions = () => ({
      partyId: null,
      ...otherPartyRead(opening.asked.target, null),
      expectedEdits: opening.asked.expectedEdits,
    });
    const read = async () => {
      const view = await this.tableAllergy.request(
        (signal) =>
          asked.api.previewBillMoveAllergy(asked.orderId, { tableId: asked.tableId }, revisions(), {
            signal,
          }),
        opening.controller.signal,
      );
      if (
        view.billId !== asked.orderId ||
        view.tableId !== asked.tableId ||
        view.partyId !== (opening.asked.target?.id ?? null) ||
        (view.snapshot?.revision ?? null) !== (opening.asked.target?.revision ?? null)
      )
        throw { code: "party.out_of_date" };
      return view;
    };
    const refresh = async () => {
      const tables = await this.tableAllergy.request(
        (signal) => asked.api.getTablesState({ signal }),
        opening.controller.signal,
      );
      if (!current()) return null;
      const target = tables.find((table) => table.id === asked.tableId);
      if (!target) throw { code: "table.not_found" };
      const latest = await this.#counterRelocationEdits(asked.orderId, asked.tableId, target.party);
      if (!current() || latest === null) return null;
      opening.asked = latest;
      return read();
    };
    let view: AllergyMoveRead;
    let key = crypto.randomUUID();
    let command: { submissionId: string; allergy: AllergyPatch } | undefined;
    let confirmation = {};
    let refusal = "";
    let fieldRefusal: AllergyFieldRefusal | undefined;
    let requireConfirmation = false;
    try {
      try {
        view = await read();
      } catch (error) {
        if (!isPartyOutOfDate(error)) throw error;
        const latest = await refresh();
        if (!latest || !current()) return false;
        view = latest;
        requireConfirmation = true;
        refusal = t("allergy.stale");
      }
      while (current()) {
        if (!command) {
          const patch =
            view.snapshot?.answer === "none" && !requireConfirmation
              ? { ticks: [] }
              : await new Promise<AllergyPatch | null>((resolve) => {
                  this.moveAllergyDialog = {
                    key,
                    view,
                    busy: false,
                    retryOnly: false,
                    refusal,
                    fieldRefusal,
                    resolve,
                  };
                });
          if (patch === null || !current()) return false;
          command = { submissionId: crypto.randomUUID(), allergy: structuredClone(patch) };
          confirmation = {};
        }
        try {
          const packet = command;
          const observed = revisions();
          const moved = await writeWithClosedZone(
            (closedZoneId) => this.#sendCounterMove(asked, observed, packet, closedZoneId),
            this.callbacks.presentLateSend,
            current,
            confirmation,
          );
          if (moved === undefined) return false;
          if (current()) this.close(true);
          return moved;
        } catch (error) {
          if (!current()) return false;
          if (offerDraftConflict(error)) return false;
          const code = asRefusal(error)?.refused;
          if (isNetworkFailure(error) || code === undefined) {
            const retry = await new Promise<AllergyPatch | null>((resolve) => {
              this.moveAllergyDialog = {
                key,
                view,
                busy: false,
                retryOnly: true,
                refusal: codeMessage("table.error"),
                resolve,
              };
            });
            if (retry === null || !current()) return false;
          } else if (
            isPartyOutOfDate(error) ||
            code === "allergy.out_of_date" ||
            code === "draft.out_of_date" ||
            code === "draft.taken_over"
          ) {
            const previous = view;
            const latest = await refresh();
            if (!latest || !current()) return false;
            view = latest;
            if (previous.partyId === view.partyId)
              this.host.renderRoot
                .querySelector<TillPartyAllergyDialog>("till-party-allergy-dialog")
                ?.reviewLatest(key, view);
            else key = crypto.randomUUID();
            command = undefined;
            requireConfirmation = true;
            refusal = t("allergy.stale");
          } else if (code === "allergy.invalid") {
            command = undefined;
            requireConfirmation = true;
            refusal = codeMessage(code);
            fieldRefusal = allergyFieldRefusal(error);
          } else throw error;
        }
      }
      return false;
    } catch (error) {
      if (offerDraftConflict(error)) return false;
      throw error;
    } finally {
      if (this.#moveAllergyOpening === opening) this.close();
    }
  }

  #sendCounterMove(
    asked: CounterRelocation,
    observed: Parameters<TillApi["moveBill"]>[2],
    packet: NonNullable<Parameters<TillApi["moveBill"]>[3]>,
    closedZoneId?: string,
  ): Promise<MoveBillResult> {
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    // A late reply can name an invoice whose receipt is owed.
    return this.callbacks
      .resend(
        (signal) =>
          asked.api.moveBill(
            asked.orderId,
            { tableId: asked.tableId },
            { ...observed, ...(closedZoneId === undefined ? {} : { closedZoneId }) },
            packet,
            { signal },
          ),
        limit.signal,
        () => this.#sameSession(asked),
      )
      .finally(() => limit.done());
  }

  #sameSession(asked: CounterRelocation): boolean {
    return this.callbacks.api() === asked.api && this.callbacks.operatorSession() === asked.session;
  }

  #counterRelocationCurrent(asked: CounterRelocation): boolean {
    return (
      this.#sameSession(asked) &&
      this.callbacks.inOrder() &&
      this.callbacks.screen() === asked.screen &&
      this.callbacks.activeTabKey() === asked.tab &&
      this.callbacks.drill() === asked.drill &&
      this.callbacks.store().loadGeneration === asked.generation &&
      this.callbacks.basketPayload() === asked.basket
    );
  }

  async open(event: Event): Promise<void> {
    event.preventDefault();
    const { orderId, table, prompt, ready } = (event as CustomEvent<HeldRelocationOpenDetail>)
      .detail;
    const opening = {
      api: this.callbacks.api(),
      session: this.callbacks.operatorSession(),
      generation: this.callbacks.store().loadGeneration,
      basket: this.callbacks.basketPayload(),
      screen: this.callbacks.screen(),
      tab: this.callbacks.activeTabKey(),
      drill: this.callbacks.drill(),
    };
    const pending = this.#counterRelocationEdits(orderId, table.id, table.party);
    this.#heldRelocationPrompts.set(prompt, pending);
    const asked = await pending;
    if (asked !== null && this.#counterRelocationCurrent(asked)) ready();
    else if (
      this.callbacks.api() === opening.api &&
      this.callbacks.operatorSession() === opening.session &&
      this.callbacks.screen() === opening.screen &&
      this.callbacks.activeTabKey() === opening.tab &&
      this.callbacks.drill() === opening.drill &&
      this.callbacks.store().id === orderId &&
      (this.callbacks.store().loadGeneration !== opening.generation ||
        this.callbacks.basketPayload() !== opening.basket)
    ) {
      this.callbacks.replaceBasket(() => this.open(event));
    }
  }

  async #counterRelocationEdits(
    orderId: string,
    tableId: string,
    target: SeatedRead,
  ): Promise<CounterRelocation | null> {
    const asked: CounterRelocation = {
      api: this.callbacks.api(),
      session: this.callbacks.operatorSession(),
      generation: this.callbacks.store().loadGeneration,
      basket: this.callbacks.basketPayload(),
      orderId,
      tableId,
      target: target == null ? target : { id: target.id, revision: target.revision },
      expectedEdits: [],
      screen: this.callbacks.screen(),
      tab: this.callbacks.activeTabKey(),
      drill: this.callbacks.drill(),
    };
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const bill = await asked.api.getFindBill(orderId, { signal: limit.signal });
      if (!this.#counterRelocationCurrent(asked)) return null;
      const edits = [counterBillEdit(bill, orderId)];
      if (target != null) {
        const destination = await asked.api.listDrafts(target.id, { signal: limit.signal });
        edits.push(...destination.billEdits);
      }
      if (!this.#counterRelocationCurrent(asked)) return null;
      asked.expectedEdits = edits
        .map(expectedEditOf)
        .sort((a, b) => (a.billId < b.billId ? -1 : a.billId > b.billId ? 1 : 0));
      if (
        new Set(asked.expectedEdits.map((edit) => edit.billId)).size !== asked.expectedEdits.length
      )
        throw { code: "draft.out_of_date" };
      return asked;
    } catch (error) {
      if (this.#counterRelocationCurrent(asked)) {
        const code = (error as { code?: string } | undefined)?.code;
        this.callbacks.reportError(
          code === "draft.out_of_date" || code === "draft.taken_over"
            ? { code }
            : "table.reread_failed",
        );
      }
      return null;
    } finally {
      limit.done();
    }
  }

  async move(
    event: Event,
    held?: TillHeldOrders,
    retried = false,
    original?: CounterRelocation,
  ): Promise<void> {
    const { orderId, tableId, seated, prompt } = (event as CustomEvent<MoveHeldOrderDetail>).detail;
    const asked =
      original ??
      (await (prompt === undefined
        ? this.#counterRelocationEdits(orderId, tableId, seated)
        : this.#heldRelocationPrompts.get(prompt)));
    if (
      asked == null ||
      !this.#counterRelocationCurrent(asked) ||
      asked.orderId !== orderId ||
      asked.tableId !== tableId
    )
      return;
    this.callbacks.reportError(undefined);
    const live = () => this.#counterRelocationCurrent(asked);
    const moveTo = this.callbacks.tables().find((table) => table.id === tableId);
    const label = moveTo === undefined ? "" : shownUnder(moveTo);
    let moved: MoveBillResult | false;
    try {
      if (
        !(await this.callbacks.askStoredDeadEnds(
          orderId,
          { api: asked.api, expectedEdit: null, current: live },
          moveTo?.zoneId ?? undefined,
        ))
      )
        return;
      if (!live()) return;
      const chooseAgain = held === undefined ? undefined : () => held.chooseMoveTableAgain(orderId);
      moved = await this.#moveCounterWithAllergy(asked, chooseAgain);
      if (!moved) return;
      if (!this.host.isConnected || !live()) {
        if (!this.#sameSession(asked)) return;
        if (moved.invoice !== undefined) void this.callbacks.printOwedReceipt(orderId);
        if (moved.overpaid !== undefined) this.callbacks.sayMoved(label, moved.overpaid);
        return;
      }
    } catch (error) {
      if (!live()) return;
      const code = (error as { code?: string } | undefined)?.code;
      if (!retried && code === "station.no_replacement") {
        await this.move(event, held, true, asked);
        return;
      }
      const moving = { counter: true, wording: checkWording("move_bill") };
      if (await this.callbacks.askDiscounts(error, moving)) return;
      if (code === "draft.out_of_date" || code === "draft.taken_over")
        this.callbacks.reportError({ code });
      else await this.callbacks.onTableRefusal(error, live);
      if (live()) await this.callbacks.refreshHeld("refresh.held");
      return;
    }
    if (this.callbacks.store().id === orderId) {
      this.callbacks.clearBasket();
    }
    this.callbacks.sayMoved(label, moved.overpaid);
    if (moved.invoice !== undefined) {
      this.callbacks.showReceipt(orderId, moved.invoice);
    }
    await this.callbacks.refreshHeld("refresh.held_after_move");
  }
}
