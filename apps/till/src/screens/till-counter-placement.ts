import { basketEdit, parkBasket } from "./park-counter-basket.js";
import type { AllergyPatch } from "@waitron/module";
import { checkCounterOrder, type RoundAnswer } from "./counter-order-check.js";
import { type Dining, compareDecimal, decimal } from "@waitron/shared";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { LateSend } from "../api/drafts-api.js";
import type { DiningChoice, MenuStateAnswer, TillProduct } from "../api/menu-api.js";
import type { BillEditExpected, CustomItemApproval, SaleLine } from "../api/order-types.js";
import type { HeldOrder } from "../api/orders-api.js";
import type { TillSaleResult } from "../api/payments-api.js";
import { SENT_DISH_SAVE_REFUSALS, stationNameOf } from "../i18n/sent-item-refusal.js";
import type { StringKey } from "../i18n/strings.js";
import type { CapabilityFlag } from "../layout.js";
import type { ChangedDishQuestion, ChangedDishRequest } from "../state/changed-dish-question.js";
import type { BillDiscountsController } from "../state/bill-discounts-controller.js";
import { storedInvoiceOf } from "../state/bill-state.js";
import type { CounterError } from "../state/counter-error.js";
import type { CounterBillBalanceRead } from "../state/counter-overpaid.js";
import {
  foldRetrievedPortions,
  portionAssignments,
  portionWireLines,
} from "../state/counter-portion-rows.js";
import {
  askCounterDeadEnds,
  counterSaleLines,
  hasCounterAdditions,
  saveCounterAdditions,
  readCounterLines,
  readPlacedAfterFirstSend,
  type CounterCheck,
  type CounterRound,
  type counterOrderOffers,
} from "../state/counter-round.js";
import { isCustomItemRefusal } from "../state/custom-item-refusal.js";
import * as customRates from "../state/custom-item-rates.js";
import { DRAFT_REFUSALS, limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { basketLinesOf } from "../state/held-order.js";
import {
  joinedAgreement,
  lateSendApprovalAsked,
  lateSendAsked,
  storedLateSendAsked,
  type LateSendAsked,
} from "../state/late-send.js";
import { isPermanentSaleRefusal } from "../state/meal-end-refusals.js";
import { isVersionRefusal } from "../state/menu-refresh.js";
import * as parkInvoice from "../state/park-invoice-choice.js";
import { counterError } from "../state/refusal-errors.js";
import type { RefreshList, Reread, SettlementDocument } from "../state/till-app-types.js";
import type { CounterSetMenuBill, TillMenuOffers } from "../state/till-menu-offers.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import type { TillNavigation } from "../till-navigation.js";
import type { StoredLines } from "../widgets/basket.js";
import type { CustomItemRatesAsk } from "../widgets/custom-item-rates-dialog.js";
import type { OrderSheetInsets } from "./table-action-panel-placement.js";
import type { LateSendPurpose } from "../widgets/late-send-dialog.js";
import { askCounterClosedZone, type LateSendPrompt } from "../widgets/late-send-prompts.js";
import type { ApproverRefusal } from "../widgets/supervisor-override-dialog.js";
import type { CounterKitchenNote } from "./counter-kitchen-note.js";
import type { StationChoices } from "./station-choices.js";

type RetrySend = (lateSend: LateSend) => Promise<void>;

export interface CounterPlacementOptions {
  store: WorkingOrderStore;
  overLimit: parkInvoice.OverLimitChoice;
  counterKitchenNote: CounterKitchenNote;
  changedDish: ChangedDishQuestion;
  counterBillBalance: CounterBillBalanceRead;
  menuOffers: TillMenuOffers;
  billDiscounts: BillDiscountsController;
  rates: CustomItemRatesAsk;
  counterRound: CounterRound;
  navigation: TillNavigation;
  stationChoices: StationChoices;
  invoiceChoice(): parkInvoice.HeldInvoiceChoice | undefined;
  counterLines(): StoredLines | null;
  setCounterLines(lines: StoredLines | null): void;
  api(): TillApi;
  operatorSession(): number;
  basketBaseline(): string;
  placing(): boolean;
  parking(): boolean;
  stage(): "order" | "collect";
  submitting(): boolean;
  counterService(): MenuStateAnswer["service"] | null;
  fullInvoices(): boolean;
  products(): TillProduct[];
  capabilities(): CapabilityFlag[];
  noteSend(): void;
  setPlacing(value: boolean): void;
  setParking(value: boolean): void;
  say(error: CounterError | undefined): void;
  setStage(stage: "order" | "collect"): void;
  setResult(result: TillSaleResult): void;
  setCounterDiningChoice(choice: { orderId: string; choice: DiningChoice }): void;
  setCounterSetMenuBill(bill: CounterSetMenuBill | undefined): void;
  setCounterStoredInvoice(invoice: ReturnType<typeof storedInvoiceOf>): void;
  setReloadUnlock(unlock: () => void): void;
  reloadChangedOrder(id: string, sentDish?: StringKey, stationName?: string): Promise<void>;
  refuseUnreadBasket(collecting: boolean): boolean;
  basketPayload(): string;
  saveInvoiceChoice(
    id: string,
    edit: BillEditExpected | null,
    api?: TillApi,
  ): Promise<number | undefined>;
  counterExpectedEdit(id: string): BillEditExpected | null;
  customItemApproval(): { customItemApproval?: CustomItemApproval };
  commitBasket(payload: string): void;
  showTicket(id: string, issued: boolean, settlement: SettlementDocument): void;
  recoverSettlingEdit(
    id: string,
    error: unknown,
    surface: "counter",
    current: () => boolean,
  ): Promise<boolean>;
  counterOffers(signal?: AbortSignal, id?: string): ReturnType<typeof counterOrderOffers>;
  holdsMoney(id: string): boolean;
  setSavedCounterFlow(mode: HeldOrder["serviceMode"]): void;
  refuseOverLimit(saving: boolean): boolean;
  canAddCounterRound(): boolean;
  askLateSendAtCounter(
    lateSend: LateSend | undefined,
    retry: RetrySend,
    purpose?: "send" | "save",
  ): boolean;
  diningChoice(): DiningChoice | null;
  switchDining(choice: Dining): Promise<void>;
  insets(): OrderSheetInsets;
  removeMarked(listed: readonly OrderLine[]): void;
  counterZone(): string;
  openDeadEnds: Parameters<typeof askCounterDeadEnds>[3]["open"];
  holdUnreadCustomLine(id: string, session: number, visit: number): void;
  readCustomLineIds(id: string, session: number): Promise<boolean>;
  saveUnsavedReceiptLanguage(id: string): Promise<void>;
  loadPlacedCounterOrder(
    id: string,
    left: () => boolean,
    signal: AbortSignal,
    stationChoiceOwner?: object | null,
    keepAdditions?: boolean,
  ): Promise<boolean | undefined>;
  hasLeftCounterOrder(id: string, session: number): boolean;
  askChangedDish(
    error: unknown,
    request: ChangedDishRequest["request"],
    retry: () => unknown,
  ): boolean;
  presentLateSend(prompt: LateSendPrompt): void;
  openLateSend(
    asked: LateSendAsked,
    purpose: LateSendPurpose,
    retry: RetrySend,
    remove: (listed: readonly OrderLine[]) => void,
  ): void;
  openCounterLateSend(asked: LateSendAsked, retry: RetrySend, purpose?: "send" | "save"): void;
  askLateSendApproval(
    lateSend: LateSend,
    error: ApproverRefusal | undefined,
    retry: RetrySend,
  ): Promise<void>;
  customItemPinAgain(retry: () => Promise<void>): Promise<void>;
  reloadCounterOrder(id: string, session: number): Promise<Reread>;
  refreshListsAfterWrite(
    session: number,
    reads: readonly (readonly [RefreshList, StringKey])[],
  ): Promise<void>;
  afterVersionRefusal(
    outcome: "adopted" | "confirming" | "failed",
    retried: boolean,
    retry: () => Promise<void>,
  ): Promise<void> | void;
  counterBillName(): string | undefined;
  clearBasket(): void;
}

export class TillCounterPlacement {
  constructor(private readonly options: CounterPlacementOptions) {}

  askCounterDeadEnds(
    step: "pay" | "place" | "edit",
    proceedWithoutAnswer = true,
    clearInactiveChoices = false,
    check?: (questions: CounterCheck) => Promise<boolean>,
  ) {
    return askCounterDeadEnds(this.options.api(), this.options.store, this.options.counterZone(), {
      step,
      proceedWithoutAnswer,
      clearInactiveChoices,
      check,
      open: this.options.openDeadEnds,
    });
  }

  checkBeforeTender(event: Event, paused: () => boolean, approval: () => Promise<boolean>) {
    const options = this.options;
    const { store } = options;
    const { resolve, direct } = (
      event as CustomEvent<{
        direct: boolean;
        resolve: (proceed: boolean, answer?: LateSend, allergy?: AllergyPatch) => void;
      }>
    ).detail;
    const ours = (event.target as HTMLElement & { store?: WorkingOrderStore }).store === store;
    const unsent = ours && options.canAddCounterRound() && hasCounterAdditions(store);
    if (unsent || paused()) {
      if (unsent && !options.refuseUnreadBasket(false)) options.say("bill_pay.unsent");
      event.preventDefault();
      resolve(false);
      return;
    }
    if (!ours || options.stage() !== "order") return;
    event.preventDefault();
    const visit = store.loadGeneration;
    const session = options.operatorSession();
    const api = options.api();
    const current = () =>
      visit === store.loadGeneration &&
      session === options.operatorSession() &&
      api === options.api() &&
      options.stage() === "order";
    let allergy: AllergyPatch | undefined;
    let late: LateSend | undefined;
    void approval()
      .then(
        (ok) =>
          ok &&
          current() &&
          checkCounterOrder(
            options,
            "pay",
            current,
            (answer) => {
              late = answer;
            },
            undefined,
            false,
            (patch) => {
              allergy = patch;
            },
          ),
      )
      .then(async (ok) => {
        if (!ok || !current() || !direct || !allergy) return ok;
        return store.persisted
          ? this.syncIfDirty(
              store.id,
              counterSaleLines(store),
              [...store.lines],
              store.label,
              late,
              undefined,
              allergy,
            )
          : this.parkForPayment(session, visit, late, undefined, allergy);
      })
      .then(
        (ok) => {
          if (ok && current() && allergy) resolve(true, late, allergy);
          else if (ok && current() && late) resolve(true, late);
          else resolve(ok && current());
        },
        (error) => {
          if (current()) options.say(counterError(error, "held.park_error"));
          resolve(false);
        },
      );
  }

  async parkForPayment(
    session: number,
    basketVisit: number,
    lateSend?: LateSend,
    closedZoneId?: string,
    allergy?: AllergyPatch,
  ) {
    const { options } = this;
    const { store } = options;
    const id = store.id;
    const basketLines = [...store.lines];
    const lines = counterSaleLines(store);
    const parked = await options.overLimit.park(options.api(), {
      id,
      lines,
      label: store.label,
      dining: store.dining,
      ...(store.kitchenNote === null ? {} : { kitchenNote: store.kitchenNote }),
      ...(allergy && { allergy }),
      ...(lateSend === undefined ? {} : { lateSend }),
      ...(closedZoneId === undefined ? {} : { closedZoneId }),
      ...options.customItemApproval(),
    });
    if (options.hasLeftCounterOrder(id, session) || basketVisit !== store.loadGeneration)
      return false;
    if (
      parked.behind &&
      !(await this.saveOverReplay(
        id,
        lines,
        basketLines,
        store.label,
        lateSend,
        closedZoneId,
        allergy,
      ))
    )
      return false;
    store.markPersisted();
    await options.saveUnsavedReceiptLanguage(id);
    return !options.hasLeftCounterOrder(id, session) && store.loadGeneration === basketVisit;
  }

  /** After a park the box answered as a replay of an earlier park that held another basket: saves
   * this basket over it as an update, unless another device changed the order since that park, when
   * it loads the order and says so, as the update's out-of-date refusal does. False when it did not
   * save, said on screen unless the basket moved on. */
  async saveOverReplay(
    id: string,
    lines: SaleLine[],
    rows: readonly OrderLine[],
    label: string | undefined,
    lateSend?: LateSend,
    closedZoneId?: string,
    allergy?: AllergyPatch,
  ): Promise<boolean> {
    const options = this.options;
    const session = options.operatorSession();
    const visit = options.store.loadGeneration;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    const unlock = options.store.lockEdits();
    options.setReloadUnlock(unlock);
    const order = await options
      .api()
      .retrieveWorkingOrder(id, { signal: limit.signal })
      .catch(() => undefined);
    limit.done();
    unlock();
    this.restorePlaceEditLock();
    if (session !== options.operatorSession() || visit !== options.store.loadGeneration)
      return false;
    if (order === undefined) {
      options.say("held.reread_failed");
      return false;
    }
    if (
      order.revision !== options.store.revision ||
      !options.overLimit.keptOpeningNote(id, order.kitchenNote)
    ) {
      await options.reloadChangedOrder(id);
      return false;
    }
    const note = options.store.kitchenNote;
    options.store.acceptKitchenNote(order.kitchenNote);
    options.store.kitchenNote = note;
    options.store.markPersisted(true);
    return this.syncIfDirty(id, lines, rows, label, lateSend, closedZoneId, allergy);
  }

  /** Saves the basket's edits to its stored order. `lines` are `rows` as sent
   * them, one per row; a row of several portions is saved as its members. */
  async syncIfDirty(
    id: string,
    lines: SaleLine[],
    rows: readonly OrderLine[],
    label: string | undefined,
    lateSend?: LateSend,
    closedZoneId?: string,
    allergy?: AllergyPatch,
  ): Promise<boolean> {
    const options = this.options;
    if (!(await options.counterKitchenNote.flush())) return false;
    if (!(options.store.persisted && (options.store.dirty || allergy))) return true;
    if (options.refuseUnreadBasket(false)) return false;
    if (options.canAddCounterRound()) return saveCounterAdditions(options);
    const session = options.operatorSession();
    const visit = options.store.loadGeneration;
    const movedOn = () =>
      session !== options.operatorSession() || visit !== options.store.loadGeneration;
    const payload = options.basketPayload();
    const groups = lines.map((wire, index) => portionWireLines(rows[index]!, wire));
    const sent = groups.flat();
    try {
      const early = () => options.saveInvoiceChoice(id, options.counterExpectedEdit(id));
      if (!(await options.overLimit.saveFirst(options.api(), id, early, movedOn))) return false;
      const saved = await options.api().updateWorkingOrder(id, {
        ...basketEdit(options, id, sent, label),
        ...(allergy && { allergy: portionAssignments(allergy, groups) }),
        ...(lateSend === undefined ? {} : { lateSend }),
        ...(closedZoneId === undefined ? {} : { closedZoneId }),
        ...options.changedDish.taken(),
      });
      options.changedDish.done();
      if (movedOn()) return false;
      options.store.markSaved(saved.revision);
      options.counterBillBalance.refresh();
      options.commitBasket(payload);
      if (saved.invoice !== undefined) {
        options.setResult(saved.invoice);
        options.showTicket(id, true, { surface: "counter", cashChange: null });
        return false;
      }
    } catch (error) {
      if (movedOn()) return false;
      const code = (error as { code?: string }).code;
      if (code === "working_order.out_of_date") {
        await options.reloadChangedOrder(id);
        return false;
      }
      const sentDish = code === undefined ? undefined : SENT_DISH_SAVE_REFUSALS.get(code);
      if (sentDish !== undefined) {
        await options.reloadChangedOrder(id, sentDish, stationNameOf(error));
        return false;
      }
      const overLimit = parkInvoice.boxOverLimitRefusal(error, options.fullInvoices());
      if (overLimit !== undefined) {
        options.say(overLimit);
        return false;
      }
      if (await options.recoverSettlingEdit(id, error, "counter", () => !movedOn())) return false;
      if (code !== "working_order.not_open") throw error;
      return true;
    }
    // A new dish, a portion sent above one (it rises by copies), a repriced line's added units (they
    // go on a line of their own) or a row of portions can leave stored dishes the basket's rows do
    // not name.
    const counterLines = options.counterLines();
    const listed = counterLines?.orderId === id ? counterLines.lines : [];
    // The server adds a raise of a dish the kitchen has, or of one with an extra it has, as a new
    // line.
    const risesInPlace = (lineId: string) =>
      listed.some(
        (line) =>
          line.id === lineId &&
          line.portion !== true &&
          line.listUnitPriceGross === undefined &&
          line.firedAt === null &&
          !listed.some((extra) => extra.parentLineNo === line.lineNo && extra.firedAt !== null),
      );
    const mustReadBack =
      (options.menuOffers.currentCounterSetMenuBill?.setMenus?.setMenus.length ?? 0) > 0 ||
      rows.some((row) => row.setMenuId !== undefined || row.portionLineIds !== undefined) ||
      // The server can keep a list's old answer alongside a new list's answer.
      rows.some((row) => {
        const stored = listed.find((line) => line.id === row.workingOrderLineId);
        return (
          stored?.optionSnapshots?.some(
            ({ listId }) => !row.optionSnapshots?.some((answer) => answer.listId === listId),
          ) === true
        );
      }) ||
      sent.some((wire) => {
        const lineId = wire.workingOrderLineId;
        if (lineId === undefined) return true;
        const stored = listed.find((line) => line.id === lineId);
        // A line the till has not read is taken as unchanged when saved at one.
        if (stored === undefined) return Number(wire.quantity) !== 1;
        return (
          compareDecimal(decimal(wire.quantity), decimal(stored.quantity)) > 0 &&
          !risesInPlace(lineId)
        );
      });
    return !mustReadBack || (await this.readBackSaved(id, session, visit));
  }

  /** The basket takes the order `id` as stored after its own save, so a later save names every
   * stored dish; unfolded, as a load takes it, when its lines cannot be read. Edits are locked while
   * it reads. When the order or its zone's offer cannot be read the lock stays until the basket is
   * cleared or loaded again, and nothing more is saved from it: the answer is false and the basket
   * is no longer unsaved. */
  async readBackSaved(id: string, session: number, visit: number): Promise<boolean> {
    const options = this.options;
    const unlock = options.store.lockEdits();
    const offerOf = options.counterOffers(undefined, id);
    const [order, listed] = await Promise.all([
      options
        .api()
        .retrieveWorkingOrder(id)
        .catch(() => undefined),
      readCounterLines(options.api(), id),
    ]);
    const zone =
      order === undefined
        ? undefined
        : await offerOf(order.zoneId).then(
            (offered) => ({ offered }),
            () => undefined,
          );
    if (session !== options.operatorSession() || visit !== options.store.loadGeneration) {
      unlock();
      return false;
    }
    if (order === undefined || zone === undefined) {
      options.store.markPersisted();
      options.store.holdEditsUntilLoad();
      unlock();
      options.say("held.reread_failed");
      return false;
    }
    const { lines, banner } = basketLinesOf(
      order,
      listed,
      zone.offered ?? options.products(),
      options.menuOffers.counterOffers.setMenuLookup(order),
    );
    if (banner !== undefined) options.say(banner);
    options.store.adoptSaved(
      foldRetrievedPortions(lines, listed, options.holdsMoney(id), order.discounts),
      order.revision,
    );
    options.store.holdBoxTotal(order.total);
    options.billDiscounts.noteCounter(order);
    options.setCounterSetMenuBill(
      order.setMenus === undefined
        ? undefined
        : { id: order.id, setMenus: order.setMenus, setMenuCopies: order.setMenuCopies },
    );
    options.setCounterStoredInvoice(storedInvoiceOf(id, order));
    options.setCounterDiningChoice({ orderId: id, choice: order.diningChoice });
    options.setCounterLines(listed);
    options.setSavedCounterFlow(order.serviceMode);
    options.commitBasket(options.basketPayload());
    unlock();
    return true;
  }

  #unconfirmedPlace?: {
    id: string;
    session: number;
    visit: number;
    api: TillApi;
    basket: string;
    invoice: string | undefined;
  };

  #placeEditLock?: { allergy?: AllergyPatch; id: string; visit: number; unlock: () => void };

  #releasePlaceEditLock(): void {
    this.#placeEditLock?.unlock();
    this.#placeEditLock = undefined;
  }

  hasPlaceEditLock(): boolean {
    return this.#heldPlaceEditLock() !== undefined;
  }

  #heldPlaceEditLock() {
    const options = this.options;
    const held = this.#placeEditLock;
    return held?.id === options.store.id && held.visit === options.store.loadGeneration
      ? held
      : undefined;
  }

  restorePlaceEditLock(): void {
    const options = this.options;
    const held = this.#heldPlaceEditLock();
    if (held !== undefined) held.unlock = options.store.lockEdits();
  }

  async place(
    retried = false,
    refusalRetry = false,
    clearInactiveChoices = false,
    lateSend?: LateSend,
    closedZoneId?: string,
    repeat?: RoundAnswer,
  ): Promise<void> {
    const options = this.options;
    if (options.placing() || options.refuseUnreadBasket(false) || options.refuseOverLimit(true))
      return;
    const round = options.stage() === "collect";
    if (
      round &&
      (!options.canAddCounterRound() || options.submitting() || !hasCounterAdditions(options.store))
    )
      return;
    let checked: RoundAnswer | undefined;
    const retry = (confirmed: LateSend | undefined, zoneId = closedZoneId) =>
      this.place(false, false, false, joinedAgreement(lateSend, confirmed), zoneId, checked);
    options.setPlacing(true);
    options.noteSend();
    const session = options.operatorSession();
    const id = options.store.id;
    let basketVisit = options.store.loadGeneration;
    const api = options.api();
    const current = () =>
      session === options.operatorSession() &&
      api === options.api() &&
      basketVisit === options.store.loadGeneration;
    let allergy = round ? this.#heldPlaceEditLock()?.allergy : undefined;
    const check = (step: "edit" | "place") =>
      checkCounterOrder(
        options,
        step,
        current,
        (answer) => {
          lateSend = joinedAgreement(lateSend, answer);
        },
        lateSend,
        clearInactiveChoices,
        (patch, preview) => {
          allergy = patch;
          if (round) checked = { patch, preview };
        },
        repeat,
      );
    const basketLines = [...options.store.lines];
    if (!refusalRetry) options.say(undefined);
    let reachedPlace = false;
    let refreshed: "adopted" | "confirming" | "failed" | undefined;
    let recheck = false;
    let inactiveChoice = false;
    let placed = false;
    try {
      const pending = this.#unconfirmedPlace;
      const invoiceChoice = options.invoiceChoice();
      const choice = invoiceChoice?.orderId === id ? invoiceChoice.invoice : undefined;
      const delivery = choice?.delivery;
      const invoice =
        choice === undefined
          ? undefined
          : JSON.stringify([
              choice.invoiceType,
              choice.recipient.taxId,
              choice.recipient.identifierType ?? "tax-number",
              choice.recipient.identifierCountryCode ?? "ES",
              choice.recipient.legalName,
              choice.recipient.address,
              choice.recipient.countryCode,
              delivery?.medium ?? null,
              delivery?.medium === "a4"
                ? delivery.pagePrinterId
                : delivery?.medium === "email"
                  ? delivery.recipient
                  : null,
            ]);
      const replay =
        pending?.id === id &&
        pending.session === session &&
        pending.visit === basketVisit &&
        pending.api === api &&
        pending.basket === options.basketPayload() &&
        pending.invoice === invoice;
      if (!replay && !round) {
        this.#unconfirmedPlace = undefined;
        if (!(await check("place"))) return;
        if (!current()) return;
        const lines = counterSaleLines(options.store);
        const rows = [...options.store.lines];
        const label = options.store.label;
        const payload = options.basketPayload();
        if (options.store.persisted) {
          if (
            !(await this.syncIfDirty(id, lines, rows, label, lateSend, closedZoneId, allergy)) ||
            !current()
          )
            return;
          // A refused save can precede a replay, but unsaved edits are a different placement.
          if (options.basketPayload() !== options.basketBaseline()) {
            options.say("place.error");
            return;
          }
        } else {
          const parked = await options.overLimit.park(api, {
            id,
            lines,
            label,
            dining: options.store.dining,
            ...(allergy && { allergy }),
            ...(options.store.kitchenNote === null
              ? {}
              : { kitchenNote: options.store.kitchenNote }),
            ...(lateSend === undefined ? {} : { lateSend }),
            ...(closedZoneId === undefined ? {} : { closedZoneId }),
            ...options.customItemApproval(),
          });
          if (!current()) return;
          options.setSavedCounterFlow(parked?.serviceMode);
          if (parked.behind) {
            if (
              !(await this.saveOverReplay(id, lines, rows, label, lateSend, closedZoneId, allergy))
            )
              return;
          } else if (
            !(await options.counterKitchenNote.adoptCreated(id, basketVisit, session, "park"))
          )
            return options.holdUnreadCustomLine(id, session, basketVisit);
          options.commitBasket(payload);
          if (!(await options.readCustomLineIds(id, session))) return;
          basketVisit = options.store.loadGeneration;
        }
        const choiceRevision = await options.saveInvoiceChoice(id, null, api);
        if (choiceRevision !== undefined) {
          if (!current()) return;
          options.store.markChoiceSaved(choiceRevision);
        }
        await options.saveUnsavedReceiptLanguage(id);
        if (!current()) return;
        this.#unconfirmedPlace = {
          id,
          session,
          visit: basketVisit,
          api,
          basket: options.basketPayload(),
          invoice,
        };
      }
      if (round && !this.#heldPlaceEditLock() && (!(await check("edit")) || !current())) return;
      reachedPlace = true;
      if (round) {
        const saved = await options.counterRound.send(api, options.store, {
          saveOnly: false,
          ...(allergy && { allergy }),
          ...(options.store.label ? { label: options.store.label } : {}),
          expectedEdit: options.counterExpectedEdit(id),
          lateSend,
          closedZoneId,
          ...options.customItemApproval(),
        });
        if (current() && saved.invoice) {
          options.commitBasket(options.basketPayload());
          options.setResult(saved.invoice);
          options.showTicket(id, true, { surface: "counter", cashChange: null });
          void options.refreshListsAfterWrite(session, [
            ["waiting", "refresh.waiting_after_place"],
          ]);
          return;
        }
      } else {
        await (lateSend === undefined
          ? api.placeOrder(id, null)
          : api.placeOrder(id, null, lateSend));
      }
      if (!current()) return;
      this.#releasePlaceEditLock();
      this.#unconfirmedPlace = undefined;
      options.setSavedCounterFlow("ticket_then_pay");
      options.setStage("collect");
      options.navigation.openCounterCollect(id);
      placed = true;
      if (!round && options.capabilities().includes("take-orders")) {
        const read = await readPlacedAfterFirstSend((signal) =>
          options.loadPlacedCounterOrder(id, () => !current(), signal),
        );
        if (read !== undefined) basketVisit = options.store.loadGeneration;
      }
    } catch (error) {
      // `place.refused`, not `sale.refused`: placing takes no tender, so its message says nothing
      // about refunds.
      if (!current()) return;
      if (reachedPlace) {
        if (isNetworkFailure(error))
          this.#placeEditLock = {
            allergy,
            id,
            visit: basketVisit,
            unlock: options.store.lockEdits(),
          };
        else this.#releasePlaceEditLock();
      }
      if (!isNetworkFailure(error)) this.#unconfirmedPlace = undefined;
      if (round && (error as { code?: string }).code === "working_order.out_of_date") {
        const additions = options.store.lines.filter(
          ({ workingOrderLineId }) => workingOrderLineId === undefined,
        );
        const read = await readPlacedAfterFirstSend((signal) =>
          options.loadPlacedCounterOrder(id, () => !current(), signal, null, true),
        );
        if (options.hasLeftCounterOrder(id, session)) return;
        if (read) {
          options.store.appendLines(additions);
          options.say("held.changed_elsewhere");
        } else options.say({ code: "working_order.out_of_date" });
        return;
      }
      if (options.askChangedDish(error, "save", () => retry(lateSend))) return;
      if (askCounterClosedZone(error, options.presentLateSend, basketLines, retry, current)) return;
      const stored = storedLateSendAsked(error, basketLines);
      const asked = stored === undefined ? lateSendAsked(error, basketLines) : undefined;
      const approval =
        stored === undefined && asked === undefined
          ? lateSendApprovalAsked(error, lateSend)
          : undefined;
      // Declining leaves stored dishes on the parked order.
      if (stored !== undefined) options.openLateSend(stored, "stored", retry, () => undefined);
      else if (asked !== undefined) options.openCounterLateSend(asked, retry);
      // Awaited before `finally` so `placing` stays set while the managers are read.
      else if (approval !== undefined)
        await options.askLateSendApproval(approval.lateSend, approval.pinError, retry);
      else if (isCustomItemRefusal(error)) void options.customItemPinAgain(() => retry(lateSend));
      else if (
        !refusalRetry &&
        ["station.no_replacement", "route.station_inactive"].includes(
          (error as { code?: string }).code ?? "",
        )
      ) {
        recheck = true;
        inactiveChoice = (error as { code?: string }).code === "route.station_inactive";
      } else if (isVersionRefusal(error)) refreshed = await options.menuOffers.refreshBasket();
      else
        options.say(
          isPermanentSaleRefusal(error)
            ? "place.refused"
            : reachedPlace && isNetworkFailure(error)
              ? "place.unconfirmed"
              : counterError(error, "place.error"),
        );
    } finally {
      options.setPlacing(false);
    }
    if (!current()) return;
    if (placed && round) {
      options.commitBasket(options.basketPayload());
      options.store.holdEditsUntilLoad();
      if (
        (await options.reloadCounterOrder(id, session)) === "unread" &&
        !options.hasLeftCounterOrder(id, session)
      )
        options.say("counter.round_reread_failed");
    }
    if (placed)
      void options.refreshListsAfterWrite(session, [["waiting", "refresh.waiting_after_place"]]);
    if (refreshed !== undefined)
      await options.afterVersionRefusal(refreshed, retried, () =>
        this.place(true, false, false, lateSend, closedZoneId, checked),
      );
    if (recheck) {
      options.say("place.error");
      await this.place(retried, true, inactiveChoice, lateSend, closedZoneId, checked);
    }
  }

  async hold(
    event: Event,
    retried = false,
    lateSend?: LateSend,
    closedZoneId?: string,
  ): Promise<void> {
    const options = this.options;
    if (options.parking() || options.refuseOverLimit(true)) return;
    const retry = (confirmed: LateSend | undefined, zoneId = closedZoneId) =>
      this.hold(event, false, joinedAgreement(lateSend, confirmed), zoneId);
    if (!options.store.persisted || options.store.dirty) {
      if (customRates.askBasketRates(options.store, options.rates.ask, retry)) return;
      if (
        options.counterService()?.zoneOpen !== false &&
        options.askLateSendAtCounter(lateSend, retry, "save")
      )
        return;
    }
    options.setParking(true);
    options.noteSend();
    const session = options.operatorSession();
    const { label: requested, returnToCounter } = (
      event as CustomEvent<{
        label?: string;
        returnToCounter?: () => void;
      }>
    ).detail;
    const label = returnToCounter ? options.store.label : requested;
    const id = options.store.id;
    const basketVisit = options.store.loadGeneration;
    const api = options.api();
    const current = () =>
      session === options.operatorSession() &&
      api === options.api() &&
      basketVisit === options.store.loadGeneration;
    const lines = counterSaleLines(options.store);
    const basketLines = [...options.store.lines];
    options.say(undefined);
    let refreshed: "adopted" | "confirming" | "failed" | undefined;
    let parked = false;
    let languageUnsaved = false;
    let invoiceUnsaved = false;
    let recheck = false;
    let inactiveChoice = false;
    try {
      if (options.store.persisted) {
        if (!(await options.counterKitchenNote.flush()) || session !== options.operatorSession())
          return;
        const expectedEdit = options.counterExpectedEdit(id);
        const rename =
          !returnToCounter &&
          label !== undefined &&
          (label === options.store.label
            ? expectedEdit === null && label !== options.counterBillName()
            : !options.store.dirty);
        if (
          (!rename || options.store.dirty) &&
          (!(await this.syncIfDirty(
            id,
            lines,
            basketLines,
            label ?? options.store.label,
            lateSend,
            closedZoneId,
          )) ||
            basketVisit !== options.store.loadGeneration)
        )
          return;
        if (rename) {
          if (session !== options.operatorSession()) return;
          const saved = await options.api().setWorkingOrderLabel(id, {
            expectedEdit,
            label,
            revision: options.store.revision,
          });
          if (session !== options.operatorSession()) return;
          options.store.markChoiceSaved(saved.revision);
        }
      } else {
        const parked = await parkBasket(options, lines, label, lateSend, closedZoneId);
        if (
          parked.behind &&
          (session !== options.operatorSession() ||
            !(await this.saveOverReplay(id, lines, basketLines, label, lateSend, closedZoneId)))
        )
          return;
      }
      if (session !== options.operatorSession()) return;
      try {
        const revision = options.invoiceChoice()?.saved
          ? undefined
          : await options.saveInvoiceChoice(id, options.counterExpectedEdit(id));
        if (revision !== undefined && options.store.id === id)
          options.store.markChoiceSaved(revision);
      } catch {
        invoiceUnsaved = true;
      }
      if (session !== options.operatorSession()) return;
      try {
        await options.saveUnsavedReceiptLanguage(id);
      } catch {
        languageUnsaved = true;
      }
      if (session !== options.operatorSession()) return;
      options.stationChoices.dismiss();
      options.clearBasket();
      returnToCounter?.();
      parked = true;
    } catch (error) {
      if (session !== options.operatorSession()) return;
      if (options.askChangedDish(error, "save", () => retry(lateSend))) return;
      if (askCounterClosedZone(error, options.presentLateSend, basketLines, retry, current, "save"))
        return;
      const asked = lateSendAsked(error, basketLines);
      const approval = asked === undefined ? lateSendApprovalAsked(error, lateSend) : undefined;
      if (asked !== undefined) options.openCounterLateSend(asked, retry, "save");
      // Awaited before `finally` so `parking` stays set while the managers are read.
      else if (approval !== undefined)
        await options.askLateSendApproval(approval.lateSend, approval.pinError, retry);
      else if (isCustomItemRefusal(error)) void options.customItemPinAgain(() => retry(lateSend));
      else if (
        !retried &&
        ["station.no_replacement", "route.station_inactive"].includes(
          (error as { code?: string }).code ?? "",
        )
      ) {
        recheck = true;
        inactiveChoice = (error as { code?: string }).code === "route.station_inactive";
      } else if ((error as { code?: string }).code === "working_order.not_open") {
        options.say("held.stale");
      } else if ((error as { code?: string }).code === "working_order.out_of_date") {
        await options.reloadChangedOrder(id);
      } else if (isVersionRefusal(error)) refreshed = await options.menuOffers.refreshBasket();
      else {
        const code = (error as { code?: string } | undefined)?.code;
        options.say(
          code !== undefined && DRAFT_REFUSALS.has(code)
            ? { code }
            : counterError(error, "held.park_error"),
        );
      }
    } finally {
      options.setParking(false);
    }
    if (session !== options.operatorSession()) return;
    if (invoiceUnsaved)
      options.say(
        languageUnsaved ? "invoice.held_unsaved_with_receipt_language" : "invoice.held_unsaved",
      );
    else if (languageUnsaved) options.say("receipt_language.held_unsaved");
    if (parked) void options.refreshListsAfterWrite(session, [["held", "refresh.held_after_park"]]);
    if (refreshed !== undefined)
      await options.afterVersionRefusal(refreshed, retried, () =>
        this.hold(event, true, lateSend, closedZoneId),
      );
    if (recheck) {
      options.say("held.park_error");
      if (
        (await this.askCounterDeadEnds("place", false, inactiveChoice)) &&
        session === options.operatorSession()
      )
        await this.hold(event, true, lateSend, closedZoneId);
    }
  }
}
