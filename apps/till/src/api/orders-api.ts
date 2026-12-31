import type { PutBackAnswer, PutBackCommand } from "./take-offs-api.js";
import type { RecipientIdentifierType } from "@waitron/country";
import type { AllergyCommand, AllergyPatch } from "@waitron/module";
import type {
  KitchenSignal,
  Dining,
  BillSetMenuState,
  PendingDiscountView,
  ServedSetMenuCopy,
  OptionSnapshot,
  OptionSelection,
  ExtraSelection,
  HardwareUnit,
} from "@waitron/shared";
import type { LateSend, DeadEndAnswer, BillRequestCommand } from "./drafts-api.js";
import {
  type MoveBillRevisions,
  type MoveBillTarget,
  type PartyBill,
  FloorApi,
} from "./floor-api.js";
import type { InvoiceDeliveryChoice } from "./invoice-delivery-api.js";
import type {
  CancellationRead,
  CancelItemRequest,
  CancelItemAnswer,
  CancelDish,
} from "./line-cancel-types.js";
import type { CurrentOrderRow } from "./kitchen-api.js";
import type { DiningChoice, TillProduct } from "./menu-api.js";
import type {
  BillEditExpected,
  BillEditState,
  ChangedDishFields,
  KitchenNoteSnapshot,
  SaleLine,
  KitchenNoteScope,
  GroupCommand,
  CustomItemApproval,
  CustomItemRate,
  CopiedBillAnswer,
} from "./order-types.js";
import type { TillSaleResult, BillParty, ClosingCorrection } from "./payments-api.js";
import type { TillRequest, ReadOptions } from "./till-request.js";

/** An order's dishes: `ordered` counts the order's dishes less cancellations, extras left out and a
 * dish not sold by the unit as one; the rest count those not yet served by where they stand. */
export interface OrderStateCounts {
  ordered: number;
  unsent: number;
  held: number;
  waiting: number;
  ready: number;
}

export interface OrderPreviewItem {
  lineId: string;
  name: string;
  quantity: string;
  unitName?: Record<string, string>;
  hardwareUnit?: HardwareUnit;
  note: string | null;
  extras: {
    lineId: string;
    name: string;
    quantity: string;
    unitName?: Record<string, string>;
    hardwareUnit?: HardwareUnit;
  }[];
}
export interface CounterPreparationTiming {
  /** The floor's Late starts at the station's first warning (warmAfterMinutes). */
  overdueAt: number;
  forgottenAt: number;
  forgottenStationName: string;
}

/** `GET /api/orders/counter-waiting`: a counter order the counter is still waiting on. A `placed`
 * order was sent and still needs paying. A `settled` order was paid or closed as a deferred payment
 * (`closedDeferred`) and still needs handing over.
 * `canHandOver` describes the order's eligibility for `TillApi.markCollected`. */
export interface CounterWaitingOrder {
  unsentLineIds?: string[];
  collection?: {
    wantedAt: string;
    prepareAt: string;
    releasedAt: string | null;
    soldOut?: string[];
    slipMissing?: boolean;
  };
  items: OrderPreviewItem[];
  id: string;
  orderNumber: number;
  label: string | null;
  tableLabel?: string;
  counter?: true;
  status: "placed" | "settled";
  openedAt: string;
  settledAt: string | null;
  sentAt?: string | null;
  preparationTiming?: CounterPreparationTiming;
  readyAt: string | null;
  zoneId: string | null;
  collectedAt: string | null;
  /** What collecting a placed order charges, correctives included; a settled order's price after
   * refunds. */
  total: string;
  counts: OrderStateCounts;
  canHandOver: boolean;
  /** A placed order's own service mode, or `prepay` when it has none;
   * null on a settled one. */
  serviceMode: OrderFlow | "table_tab" | null;
  /** Only on a placed order whose invoice is issued: its number ("A/12"). */
  invoiceNumber?: string;
  /** Only beside `invoiceNumber`: the language that invoice was issued in. */
  invoiceLanguage?: string;
  /** A settled order's dishes that can still move to another station, in line order; empty on a
   * placed one. */
  movableDishes: { lineId: string; stationId: string }[];
  /** The numbers the order's dishes were sent under before they moved to it, lowest first;
   *  absent when there are none. */
  formerNumbers?: number[];
  /** Only on a settled order closed as a deferred payment. */
  closedDeferred?: true;
  /** Only on an open or placed order copied from the old box (an emergency switch or a restore)
   * that can still be answered "Has this table paid?". */
  fromCopy?: true;
}
/**
 * One row of `GET /api/working-orders` — an open bill, a party's bill included. `total` is the GROSS
 * (VAT-inclusive) draft total; `label` is null when neither the operator nor a move to the counter
 * gave one.
 */
export interface HeldOrderSummary {
  unplaced?: true;
  items: OrderPreviewItem[];
  id: string;
  orderNumber: number;
  label: string | null;
  tableLabel?: string;
  counter?: true;
  counts: OrderStateCounts;
  total: string;
  /** `total` less the money the bill has received. */
  outstanding: string;
  /** A payment is pending or received on the bill, which the counter's single payment refuses. */
  hasPayments: boolean;
  /** Null for a counter order; a party's own bill is listed too. */
  partyId: string | null;
  /** The number the bill holds at its table; null for a counter order, or a fault in Waitron. */
  billNumber: number | null;
  /** The name staff gave the bill at its table; null for a counter order or an unnamed bill. */
  billName: string | null;
  parkedAt?: string;
  parkedBy?: string;
  openedAt: string;
  sentAt?: string | null;
  preparationTiming?: CounterPreparationTiming;
  readyAt?: string | null;
  /** The service zone the order is recorded in; null for one with none. */
  zoneId: string | null;
  /** The bill's own dishes ready at a station, and its long wait. */
  signals: KitchenSignal[];
  /** The numbers the order's dishes were sent under before they moved to it, lowest first;
   *  absent when there are none. */
  formerNumbers?: number[];
}
/**
 * One CHILD line of a retrieved held order's dish: the picked product, its three frozen names, the
 * price it was sold at, how many of it this dish takes, and the list it was picked from.
 */
export interface HeldExtra {
  productId: string | null;
  name: string;
  descriptions: Record<string, string>;
  kitchenName: string | null;
  price: string;
  quantity: number;
  listId: string | null;
}
/**
 * `GET /api/working-orders/:id` — a retrieved parked order: its stored inputs and commercial snapshots,
 * enough to rebuild its basket even when a line's live offer is no longer available. `quantity` is a
 * three-place decimal string ("2.000").
 */
export interface HeldOrder {
  unplaced?: true;
  id: string;
  serviceMode?: OrderFlow | "table_tab" | null;
  /** The service zone the order is recorded in; null for one with none. */
  zoneId: string | null;
  expectedEdit: BillEditExpected | null;
  kitchenNote: KitchenNoteSnapshot;
  orderNumber: number;
  label: string | null;
  billName?: string;
  /** What a save of this copy sends back, so a save from a copy since changed is refused. */
  revision: number;
  /** The GROSS lines less the held discounts, read with `revision`; payments are not taken off. */
  total: string;
  /** The receipt language staff chose for the order; absent while the venue's own applies. */
  receiptLanguage?: string;
  /** `F1` for a full invoice: chosen for the order, or, once reopened, what its invoice now is. */
  invoiceType: "F1" | "F2";
  /** The customer a full invoice names; absent on a simplified invoice or one without a customer. */
  recipient?: NonNullable<PartyBill["recipient"]>;
  /** How the invoice is to be delivered; absent while none is chosen for the customer it names. */
  invoiceDelivery?: InvoiceDeliveryChoice;
  /** Only on a placed order whose invoice is issued. */
  invoiced?: true;
  canAddRound?: true;
  /** Only on an open or placed order copied from the old box (an emergency switch or a restore)
   * that can still be answered "Has this table paid?". */
  fromCopy?: true;
  /** The order's own way, whatever its department now says. */
  dining: Dining;
  diningChoice: DiningChoice;
  setMenus?: BillSetMenuState;
  setMenuCopies?: ServedSetMenuCopy[];
  /** Its pending discounts; none on a settled or abandoned bill. */
  discounts: PendingDiscountView[];
  lines: (HeldCustomLine | HeldMenuLine)[];
}

/** A stored custom line: its frozen name and price, and no rate, which the till does not show. */
export interface HeldCustomLine {
  workingOrderLineId: string;
  custom: true;
  productId: string;
  name: string;
  unitPriceGross: string;
  quantity: string;
  makeAt: string | null;
  note?: string;
  menuItemId?: never;
  menuVersionId?: never;
  setMenuId?: never;
  variantId?: never;
  optionSnapshots?: never;
  extras?: never;
  product?: never;
}

export type HeldMenuLine = Omit<SaleLine, "extras" | "options" | "custom"> & {
  custom?: never;
  productId?: string;
  /**
   * What each CHILD line of this dish froze, with `quantity` per dish. An edit turns them back into
   * a selection against the dish's live offer (`deriveExtraSelections`, `../state/held-extras.ts`).
   */
  extras?: HeldExtra[];
  product?: TillProduct;
  /**
   * The dish's recorded answers with the original list id and six frozen names.
   * The till rebuilds a selection only when that list still offers the recorded staff wording.
   */
  optionSnapshots?: OptionSnapshot[];
};

export type OrderFlow = "prepay" | "ticket_then_pay";

export interface PlaceOrderResult {
  id: string;
  status: "placed";
}

export interface CounterRoundRequest {
  saveOnly: boolean;
  allergy?: AllergyPatch;
  label?: string;
  submissionId: string;
  revision: number;
  expectedEdit: BillEditExpected | null;
  lines: SaleLine[];
  lateSend?: LateSend;
  closedZoneId?: string;
  closedOrder?: import("@waitron/module").ClosedZoneConfirmation["closedOrder"];
  customItemApproval?: CustomItemApproval;
}
/** One dish line's edit. An absent field keeps the line's own; a null `note` clears it; `options` and
 * `extras`, when present, replace the line's whole set. */
export interface OrderLinePatch {
  quantity?: string;
  note?: string | null;
  options?: OptionSelection[];
  extras?: ExtraSelection[];
  makeAt?: string | null;
  /** The other line numbers of the same Sent row, changed in the same save. `quantity` is the
   * row's total, a whole number no lower than it is now; a weighed dish leaves `quantity` out. */
  portionLineNos: number[];
  /** Staff checked with the kitchen, which agreed to change the started dish. */
  kitchenAgreed?: true;
}

/** What Reopen bill read at the table or counter it takes a bill to, sent as Move bill sends it. */
export type ReopenRevisions = Pick<
  MoveBillRevisions,
  "otherPartyId" | "expectedOtherPartyRevision" | "expectedEdits"
> & { closedZoneId?: string };

/** A printed bill reopened: the new bill, the corrective filed, and the new bill's receipt when its
 * payments covered it exactly, so it was issued and the bill settled. */
export interface ReopenAnswer {
  billId: string;
  correctiveNumber: string;
  invoice?: TillSaleResult;
}

/** The document to open for a bill; `workingOrderId` is null for a correction. */
export type NewestReceipt = { saleId: string; workingOrderId: string | null };

export type BillReopening =
  | {
      reopened: false;
      revision: number;
      mayReopen: boolean;
      leftUnpaid?: true;
      partyId: string | null;
      expectedPartyRevision?: number;
      settlement?: { at: string; timeZone: string };
      deferredOwed?: string;
      closedAt?: string;
      correction?: ClosingCorrection;
      receipt?: NewestReceipt;
    }
  | {
      reopened: true;
      bill: PartyBill | (Omit<PartyBill, "partyId"> & { partyId: null; orderNumber: number });
      /** The names the table finished with; none while it is open. */
      place: string[];
      paidAt: string | null;
      atTable: boolean;
      receipt?: NewestReceipt;
      dishes: CurrentOrderRow[];
      edit: BillEditState;
      removable: string[];
    };

export type AllergyDishNotice = {
  name: string;
  allergens: import("@waitron/shared").AllergenMap;
  codes: string[];
};
export type UnavailableDish = Pick<OrderPreviewItem, "name" | "unitName" | "hardwareUnit"> & {
  quantity: number;
};

type ReopenedClose =
  { how: "print" | "unchanged" } | { how: "email"; recipient: string; requestKey: string };

export class OrdersApi extends FloorApi {
  readonly #request: TillRequest;
  constructor(request: TillRequest) {
    super(request);
    this.#request = request;
  }
  payGuestOrder(
    tableId: string,
    submissionId: string,
  ): Promise<{
    billId: string | null;
    review?: boolean;
    allergy?: AllergyDishNotice[];
    unavailable?: UnavailableDish[];
  }> {
    return this.#request(`/api/tables/${encodeURIComponent(tableId)}/guest-job/pay`, "POST", {
      submissionId,
    });
  }
  getKitchenNote(scope: KitchenNoteScope, options: ReadOptions = {}): Promise<KitchenNoteSnapshot> {
    const path =
      "partyId" in scope
        ? `/api/parties/${scope.partyId}`
        : `/api/working-orders/${scope.workingOrderId}`;
    return this.#request(`${path}/kitchen-note`, "GET", undefined, options.signal);
  }
  setKitchenNote(
    scope: KitchenNoteScope,
    request: {
      submissionId: string;
      expectedNoteRevision: number;
      note: string | null;
      expectedPartyRevision?: number;
      expectedOrderRevision?: number;
      partyId?: null;
    },
  ): Promise<KitchenNoteSnapshot> {
    const path =
      "partyId" in scope
        ? `/api/parties/${scope.partyId}`
        : `/api/working-orders/${scope.workingOrderId}`;
    return this.#request(`${path}/kitchen-note`, "PUT", request);
  }
  setOrderInvoiceChoice(
    id: string,
    choice: {
      expectedEdit: BillEditExpected | null;
      revision: number;
      invoiceType: "F1" | "F2";
      recipient: {
        taxId: string;
        legalName: string;
        address: string;
        countryCode: string;
        identifierType?: RecipientIdentifierType;
        identifierCountryCode?: string;
      } | null;
      delivery?: InvoiceDeliveryChoice;
    },
    options: ReadOptions = {},
  ): Promise<{ revision: number }> {
    return this.#request<{ revision: number }>(
      `/api/working-orders/${id}/invoice-choice`,
      "PUT",
      choice,
      options.signal,
    );
  }
  /** Save the language the order's receipt prints in, one of `TillInfo.receiptLanguages`;
   * `null` goes back to the venue's own → `PUT /api/working-orders/:id/receipt-language`. */
  setOrderReceiptLanguage(
    id: string,
    choice: { revision: number; language: string | null; expectedEdit: BillEditExpected | null },
  ): Promise<{ revision: number }> {
    return this.#request<{ revision: number }>(
      `/api/working-orders/${id}/receipt-language`,
      "PUT",
      choice,
    );
  }
  /**
   * The cross-till held list → `GET /api/working-orders`: every OPEN working order in the venue,
   * except those in zones this device's profile does not allow.
   */
  listWorkingOrders(options: ReadOptions = {}): Promise<HeldOrderSummary[]> {
    return this.#request<HeldOrderSummary[]>(
      "/api/working-orders",
      "GET",
      undefined,
      options.signal,
    );
  }
  /**
   * Retrieve one parked order → `GET /api/working-orders/:id`. An id naming no OPEN order rejects with
   * `working_order.not_found`.
   */
  retrieveWorkingOrder(id: string, options: ReadOptions = {}): Promise<HeldOrder> {
    return this.#request<HeldOrder>(`/api/working-orders/${id}`, "GET", undefined, options.signal);
  }
  /** A counter order sent without payment, read as {@link retrieveWorkingOrder} reads an open one →
   * `GET /api/working-orders/:id/placed`. Any other id rejects with `working_order.not_found`. */
  retrievePlacedOrder(id: string, options: ReadOptions = {}): Promise<HeldOrder> {
    return this.#request<HeldOrder>(
      `/api/working-orders/${id}/placed`,
      "GET",
      undefined,
      options.signal,
    );
  }
  /**
   * Edit a parked order → `PUT /api/working-orders/:id`. A full REPLACEMENT: the sent `lines` and
   * `label` become the order's new state (`label` absent clears it). Only an `open` order may change
   * (else `working_order.not_open`), and only from the copy at its current `revision` (else
   * `working_order.out_of_date`). Resolves the revision the order is at after the save, which a save
   * that changed nothing leaves where it was.
   */
  updateWorkingOrder(
    id: string,
    req: {
      allergy?: AllergyPatch;
      lines: SaleLine[];
      label?: string;
      revision: number;
      expectedEdit: BillEditExpected | null;
      dining: Dining;
      lateSend?: LateSend;
      closedZoneId?: string;
      closedOrder?: import("@waitron/module").ClosedZoneConfirmation["closedOrder"];
      customItemApproval?: CustomItemApproval;
    } & ChangedDishFields,
  ): Promise<{ revision: number; invoice?: TillSaleResult }> {
    return this.#request<{ revision: number; invoice?: TillSaleResult }>(
      `/api/working-orders/${id}`,
      "PUT",
      req,
    );
  }
  /** Switch a saved order between eaten here and takeaway → `PUT /api/working-orders/:id/dining`.
   * Rejects, among others, `order.dining_fixed`, `order.dining_locked`
   * and `working_order.out_of_date`; to takeaway, `order.custom_item_rate_required` naming each stored
   * custom line that needs `customItemRates`. */
  switchDining(
    orderId: string,
    dining: Dining,
    revision: number,
    expectedEdit: BillEditExpected | null,
    customItemRates?: CustomItemRate[],
  ): Promise<{ revision: number }> {
    return this.#request<{ revision: number }>(`/api/working-orders/${orderId}/dining`, "PUT", {
      dining,
      revision,
      expectedEdit,
      ...(customItemRates === undefined ? {} : { customItemRates }),
    });
  }
  setWorkingOrderLabel(
    id: string,
    req: { label: string; revision: number; expectedEdit: BillEditExpected | null },
  ): Promise<{ revision: number }> {
    return this.#request<{ revision: number }>(`/api/working-orders/${id}/label`, "PUT", req);
  }
  /**
   * Edit ONE dish line of an open order → `PUT /api/working-orders/:orderId/lines/:lineNo`, from the
   * copy read at `revision`. An absent optional field keeps the line's own; the change goes to
   * every dish of the observed Sent row. Resolves the revision the order is at after the edit,
   * and its party's.
   */
  updateOrderLine(
    orderId: string,
    lineNo: number,
    patch: OrderLinePatch,
    revision: number,
    expectedEdit: BillEditExpected | null,
    /** Confirms the extras the change adds to a dish whose period ended earlier today. */
    lateSend?: LateSend,
    closedZoneId?: string,
    /** Answers an `adjustment.amount_on_changed_dish` refusal of the same change. */
    changed: ChangedDishFields = {},
  ): Promise<{ revision: number; party: BillParty; invoice?: TillSaleResult }> {
    return this.#request<{ revision: number; party: BillParty; invoice?: TillSaleResult }>(
      `/api/working-orders/${orderId}/lines/${lineNo}`,
      "PUT",
      {
        ...patch,
        revision,
        expectedEdit,
        ...(lateSend === undefined ? {} : { lateSend }),
        ...(closedZoneId === undefined ? {} : { closedZoneId }),
        ...changed,
      },
    );
  }
  /**
   * Discard a parked order (`open → abandoned`) → `DELETE /api/working-orders/:id`. Rejects first
   * `bill.refund_in_progress` while a card refund on it is pending, `order.payment_in_flight` while
   * a card payment is under way, and `bill.payments_received` while it holds money from a payment;
   * otherwise `working_order.not_open` for a non-open or unknown id. So a non-open order that
   * still holds money answers `bill.payments_received`.
   */
  async abandonWorkingOrder(id: string, expectedEdit: BillEditExpected | null): Promise<void> {
    await this.#request<void>(`/api/working-orders/${id}`, "DELETE", { expectedEdit });
  }
  /** Answer "Has this table paid?" for a bill copied from the old box →
   * `POST /api/working-orders/:id/copied-bill-answer`. */
  answerCopiedBill(
    id: string,
    request: {
      expectedRevision: number;
      expectedEdit: BillEditExpected | null;
    } & CopiedBillAnswer,
  ): Promise<{ revision: number }> {
    return this.#request(`/api/working-orders/${id}/copied-bill-answer`, "POST", request);
  }
  /**
   * Place a working order → `POST /api/working-orders/:id/place` (`open → placed`): freezes its
   * composition and opens its amendment log. An identical retry returns the saved placed result,
   * except while a full-disk stop holds, when every placement, a retry included, rejects with
   * `storage.disk_full`.
   * A different placement rejects with `submission.id_reused`; an absent order or one closed
   * without this placement rejects with `working_order.not_open`. A stored dish whose period has
   * ended, unless `lateSend` confirms it, rejects with `menu_period.ended` naming its line in
   * `workingOrderLineIds`.
   */
  placeOrder(
    id: string,
    expectedEdit: BillEditExpected | null,
    lateSend?: LateSend,
    closedOrder?: import("@waitron/module").ClosedZoneConfirmation["closedOrder"],
  ): Promise<PlaceOrderResult> {
    return this.#request<PlaceOrderResult>(`/api/working-orders/${id}/place`, "POST", {
      expectedEdit,
      closedOrder,
      ...(lateSend === undefined ? {} : { lateSend }),
    });
  }

  sendCounterRound(
    id: string,
    request: CounterRoundRequest,
  ): Promise<{
    id: string;
    status: "placed" | "settled";
    revision: number;
    invoice?: TillSaleResult;
  }> {
    return this.#request(`/api/working-orders/${id}/rounds`, "POST", request);
  }
  /**
   * Hand a settled order to the customer → `POST /api/orders/:id/collect`. This stamps
   * `collected_at`, which drops the order off the station queue. `collectOrder` takes the payment.
   * An unpaid or absent order rejects `working_order.not_settled`, a collected order
   * `working_order.already_collected`, and one without a ticket `ticket.not_fired`. A released collection
   * needs no ticket, but staff must confirm the exact set of unsent dishes.
   * With a `submissionId`, a repeat of it is answered as the first was, and the
   * same id on a different command of the order is `submission.id_reused`.
   */
  async markCollected(
    id: string,
    submissionId?: string,
    options: ReadOptions & { confirmedUnsent?: readonly string[] } = {},
  ): Promise<void> {
    await this.#request<void>(
      `/api/orders/${id}/collect`,
      "POST",
      { submissionId, confirmedUnsent: options.confirmedUnsent },
      options.signal,
    );
  }

  async startCollectionNow(id: string, options: ReadOptions = {}): Promise<void> {
    await this.#request<void>(`/api/orders/${id}/start-now`, "POST", {}, options.signal);
  }

  async cancelRefundedCollection(id: string, options: ReadOptions = {}): Promise<void> {
    await this.#request<void>(`/api/orders/${id}/cancel-refunded`, "POST", {}, options.signal);
  }

  collectionPause(
    zoneId: string,
  ): Promise<
    | { enabled: false; paused: false }
    | { enabled: true; paused: boolean; opensAt: string | null; timeZone: string }
  > {
    return this.#request(`/api/orders/collection/pause/${zoneId}`, "GET");
  }

  setCollectionPause(
    zoneId: string,
    minutes: number | null,
  ): Promise<{ paused: boolean; opensAt: string | null }> {
    return this.#request("/api/orders/collection/pause", "POST", { zoneId, minutes });
  }

  /** `GET /api/orders/counter-waiting`, oldest first. */
  listCounterWaiting(options: ReadOptions = {}): Promise<CounterWaitingOrder[]> {
    return this.#request<CounterWaitingOrder[]>(
      "/api/orders/counter-waiting",
      "GET",
      undefined,
      options.signal,
    );
  }
  /**
   * Reprint an order's CURRENT kitchen tickets → `POST /api/orders/:id/reprint`. A SESSION verb: there
   * is no device reprint route. NON-FISCAL and changes no order state; an order with no fired items and
   * no held group whose HOLD ticket was queued is a 200 no-op. A malformed or unknown id rejects
   * `working_order.not_found`.
   */
  async reprintOrder(orderId: string): Promise<void> {
    await this.#request<void>(`/api/orders/${orderId}/reprint`, "POST", {});
  }
  /**
   * Credit a printed table bill's ticket in full and put its dishes on a new open bill →
   * `POST /api/working-orders/:id/split-after-print`, which asks no approver. Rejects
   * `bill.not_at_table`, `bill.left_unpaid`, `bill.not_issued`
   * and `bill.unserved_dishes` (`dishes`, as `meal_end.unserved_dishes` lists them,
   * and `canStop`: whether `stopUnserved` may be sent to stop them and leave them off the new bill,
   * except a dish the kitchen started or finished, which stays on it, charged), and
   * `bill.below_advances` (`advances`, `excess`) when a payment with its own receipt is more than
   * what is left. A `stopUnserved` reopen whose payments would exceed the new bill is also refused
   * `adjustment.no_longer_applies` (`discounts`) when an amount off would be cut down to what is
   * left. A new bill whose payments cover it exactly is already paid, its receipt issued: the
   * answer then carries that receipt as `invoice`. `to` takes the new bill to a table or the
   * counter, which a bill left unpaid needs once its party has closed; it is refused as Move bill
   * refuses its place.
   */
  splitAfterPrint(
    id: string,
    options: ReadOptions & {
      stopUnserved?: true;
      expectedRevision?: number;
      to?: MoveBillTarget;
      revisions?: ReopenRevisions;
    } = {},
  ): Promise<ReopenAnswer> {
    const { stopUnserved, expectedRevision, to, revisions } = options;
    const body = {
      ...(expectedRevision === undefined ? {} : { expectedRevision }),
      ...(stopUnserved ? { stopUnserved: true } : {}),
      ...(to === undefined ? {} : { to, ...revisions }),
    };
    return this.#request(
      `/api/working-orders/${id}/split-after-print`,
      "POST",
      body,
      options.signal,
    );
  }
  /** Opens a closed bill again as the same bill, keeping its receipt and payments. */
  reopenBill(
    id: string,
    body: { expectedRevision: number; approver?: { personId: string; pin: string } },
    options: ReadOptions = {},
  ): Promise<(PartyBill & { atTable?: false }) | (HeldOrder & { atTable: false })> {
    return this.#request(`/api/working-orders/${id}/reopen`, "POST", body, options.signal);
  }
  /** Closes a reopened bill as it stands, also one that owes: the box files what changed, if anything,
   * and prints or emails it. "unchanged" is refused where something changed, and sends nothing. Only
   * "print" answers with the bill's receipt and what became of its correction. */
  closeReopenedBill(
    id: string,
    body: ReopenedClose & { expectedRevision: number },
    options: ReadOptions = {},
  ): Promise<{ invoice?: TillSaleResult; correction?: ClosingCorrection }> {
    return this.#request(`/api/working-orders/${id}/close-reopened`, "POST", body, options.signal);
  }
  getBillReopening(id: string, options: ReadOptions = {}): Promise<BillReopening> {
    return this.#request(`/api/working-orders/${id}/reopening`, "GET", undefined, options.signal);
  }
  /** Puts back on a reopened bill what one of its `takenOff` entries names. */
  putBack(
    billId: string,
    recordId: string,
    command: PutBackCommand,
    options: ReadOptions = {},
  ): Promise<PutBackAnswer> {
    return this.#request(
      `/api/working-orders/${billId}/take-offs/${recordId}/put-back`,
      "POST",
      command,
      options.signal,
    );
  }
  askOrderDeadEnds(workingOrderId: string, toZoneId?: string): Promise<DeadEndAnswer> {
    return this.#request("/api/dead-ends/order", "POST", {
      workingOrderId,
      ...(toZoneId === undefined ? {} : { toZoneId }),
    });
  }
  /** Record or take back the party's bill request → `POST /api/parties/:partyId/bill-request`.
   * `billRequestedAt` is null once taken back. */
  requestBill(
    partyId: string,
    command: BillRequestCommand,
    options: ReadOptions = {},
  ): Promise<{ revision: number; billRequestedAt: string | null }> {
    return this.#request(`/api/parties/${partyId}/bill-request`, "POST", command, options.signal);
  }
  fireHeldLine(
    partyId: string,
    lineId: string,
    command: AllergyCommand & { lineIds?: string[] },
    options: ReadOptions = {},
  ): Promise<{ revision: number }> {
    return this.#request(
      `/api/parties/${partyId}/groups/fire-line`,
      "POST",
      { ...command, lineId },
      options.signal,
    );
  }
  splitHeldLineIntoUnits(
    partyId: string,
    lineId: string,
    command: GroupCommand & { expectedEdit: BillEditExpected },
    options: ReadOptions = {},
  ): Promise<{ revision: number }> {
    return this.#request(
      `/api/parties/${partyId}/groups/split-line`,
      "POST",
      { ...command, lineId },
      options.signal,
    );
  }
  /** Move lines, or part of one, between held groups, or into a new held group at the end →
   * `POST /api/parties/:partyId/groups/move`. */
  moveLinesToGroup(
    partyId: string,
    moves: { lineId: string; quantity: string }[],
    target: { groupId: string } | "new",
    command: GroupCommand & { expectedEdits: BillEditExpected[] },
  ): Promise<{ revision: number }> {
    return this.#request(`/api/parties/${partyId}/groups/move`, "POST", {
      ...command,
      moves,
      target,
    });
  }
  /** With `lineIds`, the read covers every portion of the row the till shows as one. */
  getCancellation(
    target: string | { billId: string },
    lineId: string,
    options: ReadOptions & { lineIds?: readonly string[]; finish?: true } = {},
  ): Promise<CancellationRead> {
    const params = new URLSearchParams();
    for (const id of options.lineIds ?? []) params.append("lineIds", id);
    if (options.finish) params.set("finish", "true");
    const query = params.size === 0 ? "" : `?${params.toString()}`;
    return this.#request(
      `/api/${typeof target === "string" ? `parties/${target}` : `working-orders/${target.billId}`}/lines/${lineId}/cancellation${query}`,
      "GET",
      undefined,
      options.signal,
    );
  }
  cancelItems(
    partyId: string,
    command: CancelItemRequest,
    dishes: CancelDish[],
    options: ReadOptions = {},
  ): Promise<CancelItemAnswer & { invoice?: TillSaleResult }> {
    const {
      expectedEdit,
      expectedPartyRevision,
      expectedBillRevision,
      submissionId,
      outcome,
      preparationStarted,
      reasonId,
      note,
      approver,
    } = command;
    return this.#request(
      `/api/parties/${partyId}/cancel-items`,
      "POST",
      {
        expectedEdit,
        expectedPartyRevision,
        expectedBillRevision,
        submissionId,
        outcome,
        preparationStarted,
        reasonId,
        note,
        approver,
        dishes,
      },
      options.signal,
    );
  }

  cancelItem(
    target: string | { billId: string },
    lineId: string,
    command: CancelItemRequest,
    options: ReadOptions = {},
  ): Promise<CancelItemAnswer & { invoice?: TillSaleResult }> {
    return this.#request(
      `/api/${typeof target === "string" ? `parties/${target}` : `working-orders/${target.billId}`}/lines/${lineId}/cancel-item`,
      "POST",
      command,
      options.signal,
    );
  }
}
