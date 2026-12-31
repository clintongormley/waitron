import type { TakenOff } from "./take-offs-api.js";
import type { RecipientIdentifierType } from "@waitron/country";
import type {
  FloorBookingChoice,
  FloorDestinationBooking,
  FloorMoveBooking,
  FloorSeatBooking,
  PartyAllergyRead,
  AllergySendTarget,
  AllergyCommand,
  AllergyPatch,
  AllergyMoveRead,
} from "@waitron/module";
import type {
  BillSetMenuState,
  PendingDiscountView,
  ServedSetMenuCopy,
  Dining,
  JoinSide,
  TimingBand,
  TableSignal,
} from "@waitron/shared";
import type { CloseDeferredRequest, CloseDeferredResult } from "./deferred-close-types.js";
import type { StaffMember } from "./device-session-api.js";
import type { DraftLineInput, UnsentDraft } from "./drafts-api.js";
import type { FinishTableResolution, FinishTableAnswer } from "./finish-table-types.js";
import { type InvoiceDeliveryChoice, InvoiceDeliveryApi } from "./invoice-delivery-api.js";
import type { ReleaseReminder } from "./kitchen-api.js";
import type { EndMealRequest, EndedMeal } from "./meal-end-types.js";
import type { ServiceZoneSummary, DiningChoice } from "./menu-api.js";
import type { BillEditExpected, KitchenNoteSnapshot } from "./order-types.js";
import type { TillSaleResult } from "./payments-api.js";
import { TABLE_REQUEST_LIMIT_MS, type TillRequest, type ReadOptions } from "./till-request.js";

export interface SeatBookings {
  booking: (FloorSeatBooking & { tableLabel: string; tableLabels?: string[] }) | null;
  warnings: { guestName: string; tableLabel: string; tableLabels?: string[]; time: string }[];
}

export interface FloorZone {
  closesAt: string | null;
  closed: boolean;
  id: string;
  name: string;
  active: boolean;
  /** The zone's department has a floor plan set. */
  hasPlan: boolean;
  /** The name of the set today's plan was last reset from; null before the day's first reset. */
  layoutSetName: string | null;
  /** The layout Update layout offers; null when today's plan already follows the due one. */
  layoutDue: { setId: string; revision: number; periodName: string | null } | null;
  /** Null for a zone with no service policy. */
  serviceMode: ServiceZoneSummary["serviceMode"] | null;
  tablePayFirst?: boolean;
  showsBillCodes?: true;
}
/**
 * The party seated at a table (`TableState.party`). `outstanding` is what the party's open and placed
 * bills still owe, merged parties' bills included, as a two-place decimal string; `billCount` leaves
 * out abandoned bills; `tableIds` lists every table the party sits at, in the order they joined it.
 * `revision` is what a command that changes the party's tables or bills sends back.
 */
export interface TableParty {
  id: string;
  kitchenNote: KitchenNoteSnapshot;
  revision: number;
  guestCount: number | null;
  openedAt?: string;
  state: "open" | "closed";
  bookingName?: string;
  multipleBookings?: true;
  /** The name staff gave the party, or null. */
  name: string | null;
  /** `name`, or else the party's tables' shown names. */
  displayName: string;
  /**
   * The bill a table opens on: the lowest-numbered bill still owing, else the highest-numbered shown
   * bill, else null. A read for opening the screen only.
   */
  openingBillId: string | null;
  outstanding: string;
  billCount: number;
  tableIds: string[];
  /** Nonempty saved outboxes in the bill list’s order; `ownerName` is "" for an unknown person. */
  unsentDrafts: UnsentDraft[];
  /**
   * Null when the party's department has reminders off, no group is held, or the party is not
   * open.
   */
  reminder: ReleaseReminder | null;
}
/** A full-invoice customer as a merge names one: legal name and address are not compared. */
export interface InvoiceIdentity {
  taxId: string;
  identifierType?: RecipientIdentifierType;
  identifierCountryCode?: string;
}
/** The waiter's answer, on dishes moving into a bill holding a percentage off the whole bill,
 * on whether they keep the discounts of the bill they left. */
export type OriginalDiscounts = "keep" | "discard";

/** Which bill's invoice a merged bill, or the bill every dish moves to, keeps, and each bill's
 * customer as the till read it; `into` is null when the receiving bill was simplified or new. */
export interface MergeInvoiceChoice {
  keep: "into" | "from";
  into: InvoiceIdentity | null;
  from: InvoiceIdentity;
}

/** One bill of a seated party from `GET /api/parties/:id/bills`. `outstanding` is zero on an
 * abandoned bill or one left unpaid, and on a settled one is what it still owes; `receiptAvailable`
 * says a sale was filed for it, so its receipt can be printed again. */
export interface PartyBill {
  setMenus?: BillSetMenuState;
  setMenuCopies?: ServedSetMenuCopy[];
  /** Its pending discounts; none on a settled or abandoned bill. */
  discounts: PendingDiscountView[];
  /** Oldest first; absent when nothing is off, and on a bill that is not reopened. */
  takenOff?: TakenOff[];
  workingOrderId: string;
  revision: number;
  /** The bill's own way, whatever its department now says. */
  dining: Dining;
  diningChoice: DiningChoice;
  invoiceType: "F1" | "F2";
  invoiceDelivery?: InvoiceDeliveryChoice;
  recipient: {
    taxId: string;
    legalName: string;
    address: string;
    countryCode: string;
    identifierType?: RecipientIdentifierType;
    identifierCountryCode?: string;
  } | null;
  partyId: string;
  label: string | null;
  /** The number the bill holds at its table; null when the bill is abandoned, or when a bill at a
   * table was stored with none, which is a fault in Waitron. */
  billNumber: number | null;
  /** The name staff gave the bill; null when it has none. */
  billName: string | null;
  status: "open" | "placed" | "settled" | "abandoned";
  /** A cancelled bill that has not ended yet. */
  cancelled?: true;
  leftUnpaid?: boolean;
  keptTip?: string;
  /** An open or placed bill copied from the old box (an emergency switch or a restore) that can
   * still be answered "Has this table paid?"; absent on every other bill. */
  fromCopy?: true;
  orderNumber?: number;
  /** An abandoned bill answered, by staff or by the box itself, as paid on the old box. */
  paidOnOldBox?: true;
  total: string;
  outstanding: string;
  overpaid?: string;
  /** All its balance says is overpaid, where more; only to show, as the box may refuse the rest. */
  wholeOverpaid?: string;
  /** What waiting cards hold of it, not taken off `outstanding` or `stillOwed`; absent if none. */
  reserved?: string;
  /** A payment is pending or received on the bill, which the single payment refuses. */
  hasPayments: boolean;
  seatedBookingId?: string;
  /** A booking's payment waits at one of the party's tables. */
  bookingPaymentWaiting?: true;
  /** The bill holds money: a pending payment, or received money not all given back. */
  holdsMoney?: true;
  receiptAvailable: boolean;
  /** The language the bill's sale was filed in, else the one staff chose for it; absent when
   * neither is set. */
  receiptLanguage?: string;
  /** The issued invoice's number ("A/1"); absent while no sale is filed. */
  invoiceNumber?: string;
  /** The invoice's correctives' numbers, oldest first; absent while no sale is filed. */
  correctives?: string[];
  /** Its sale's total plus its correctives, whether or not the bill has been paid, or 0.00 once the
   * sale is voided; absent while no sale is filed. */
  amountDue?: string;
  /** What an open or placed bill with a filed sale still owes, as the box counts it for an unpaid
   * departure: its amount due less what its own payments kept, below zero when they kept more; on
   * a reopened bill, what the box reads it as owing now. Absent on any other bill. */
  stillOwed?: string;
  /** The bill was closed as a deferred payment: the customer pays outside Waitron. */
  deferred?: true;
  /** The customer's legal name on the newest version of the full invoice the bill's sale was
   * moved to, else of its own full invoice once corrected; absent while neither. */
  latestCustomer?: string;
  /** That customer's tax number, beside {@link latestCustomer}. */
  latestCustomerTaxId?: string;
  /** The printed bill this one was reopened from, by Reopen bill or by Pay for items on a printed bill; absent on any other bill. */
  reopenedFrom?: string;
  /** Pay for items gives the items a full invoice to {@link recipient} unless asked otherwise, and
   * the box takes another choice for them; absent on every other bill. */
  itemsStartAsFullInvoice?: true;
  /** What the dishes saved unsent on an open bill add to its total, as the box quotes them; set only
   * at a table with another bill, paid or not, that was not abandoned, and absent when the box could
   * not price them. A bill this device has just switched away from holds Pay's figure for it until
   * the next bills read. */
  unsentAmount?: string;
  /** The bill was reopened and has not closed again. The box always sends this and
   * `reopenNeedsRectify`; they are optional here so the screens' bill fixtures need not name them. */
  reopened?: boolean;
  /** The newest document filed for the bill: its receipt or full invoice, or the latest correction
   * of it; absent while none is filed. `filed` when the day close issued it. */
  closedReceipt?: {
    number: string;
    at: string;
    how: "printed" | "emailed" | "filed";
    corrected: boolean;
  };
  /** The bill's own receipt was issued before the current trading day. */
  reopenNeedsRectify?: boolean;
  settlement?: { at: string; timeZone: string };
  deferredOwed?: string;
}

export interface JoinMerge {
  moving: string;
  target: string;
  side: JoinSide;
  seats: number;
}
/**
 * What Move guests and Join tables send of the parties the till read (D19): the moving party's
 * revision, and what it read at the target table. `otherPartyId` is the party seated there, sent with
 * its revision, or null for a table read free; both are left out for a table of the party itself.
 */
export interface TableActionRevisions {
  expectedEdits: BillEditExpected[];
  expectedPartyRevision: number;
  otherPartyId?: string | null;
  expectedOtherPartyRevision?: number;
}
/** A move or join's answer: the party the guests are in now and its bills, in number order; no
 * bill is merged. `zoneRevisions` carries the revisions when a room changed. */
export interface TableActionResult {
  partyId: string;
  billIds: string[];
  zoneRevisions?: Record<string, number>;
}
/** Which bills go whole, and which dishes go loose, to the party Split a table starts. */
export interface SplitSelection {
  wholeBillIds: string[];
  loose: { billId: string; lineIds: string[] }[];
}
export interface MoveDishPart {
  lineId: string;
  quantity: "1";
  state: "served" | "unserved";
}

/** What a bill action sends of the party the till read the bill under: its revision and its id. Both
 * are left out for a bill of no party. */
export interface BillRevisions {
  expectedPartyRevision?: number;
  partyId?: string;
}
/** Where Move a bill sends a bill: a table, or the counter in the counter's zone (null for none). */
export type MoveBillTarget = { tableId: string } | { counter: { zoneId: string | null } };
/** Move a bill's revisions; `partyId` is null for a bill read with no party, as a counter order. */
export interface MoveBillRevisions
  extends
    Omit<BillRevisions, "partyId">,
    Pick<TableActionRevisions, "otherPartyId" | "expectedOtherPartyRevision"> {
  partyId?: string | null;
  expectedEdits: BillEditExpected[];
}

export interface MoveBillResult {
  invoice?: TillSaleResult;
  partyId: string | null;
  billId: string;
}
/** Whole grid squares; `x` and `y` name the unrotated table's top-left corner. */
export interface TodayPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
  shape: "rect" | "round";
  rotation: number;
}

export interface TableToday {
  /** `null` for an unplaced spare, or a table taken off. */
  placement: TodayPlacement | null;
  seats: number | null;
  fixed: boolean;
  takenOff: boolean;
  takenOffAt?: string | null;
  joinId: string | null;
  joinSeats: number | null;
  /** The revision of this table's room, sent back with each change to today's floor. */
  zoneRevision: number;
  /** This table's name for today. Optional so hand-built fixtures need not say it; the server always does. */
  name?: string | null;
  /** Its group's name for today, on every member. */
  joinName?: string | null;
  /** A reset left its change waiting until someone marks it moved. Optional so hand-built fixtures
   * need not say it; the server always does. */
  needsMoving?: boolean;
  movedFromSaved?: true;
}
/** A change to today's floor answers its room's new revision. */
export interface FloorAnswer {
  zoneId: string;
  revision: number;
}

export interface TableState {
  guestPayment?: "waiting" | "online";
  id: string;
  label: string;
  /** The table's saved short name, else its full name. */
  shortName: string;
  zoneId: string | null;
  state: "free" | "open-tab" | "delivery-pending";
  hasOpenTab: boolean;
  /** `held` while a party holds the table; `needs_clearing` after Finish table with the clearing
   * setting on, until Mark cleared. */
  condition: "free" | "held" | "needs_clearing";
  tabLineCount?: number;
  tabTotal?: string;
  pendingDeliveries: number;
  movableDeliveries?: {
    id: string;
    orderNumber: number;
    dish: { name: string; count: number } | null;
    paid: boolean;
  }[];
  pendingToServe: number;
  readyToServe: number;
  /**
   * The server sends only the highest floor alert, so the till needs a fresh read to advance it.
   * On the floor, warm means Food on its way and overdue means the station's first warning.
   */
  timingBand: TimingBand;
  /** The oldest dish in `timingBand`, when it is warmer than fresh. */
  waitingSince?: string;
  waitingStationName?: string;
  /** The course of that dish, as the order screen names it; absent when it has none. */
  waitingCourseName?: string;
  /** The next booked reservation on this table today. The Floor snapshot carries no guest details. */
  nextReservation: { time: string; nextDay?: true; due?: true } | null;
  /** `null` when the table has no today's row. */
  today: TableToday | null;
  party: TableParty | null;
  hasAllergy?: true;
  /** One of the party's bills was closed as a deferred payment. */
  hasDeferredBill?: true;
  /** What wants attention at the table; several at once. */
  signals: TableSignal[];
}
/** `POST /api/tables/:id/seat` success — the new party, its tab and the tab's order number. */
export interface SeatResult {
  kitchenNote?: KitchenNoteSnapshot;
  partyId: string;
  tabId: string;
  revision: number;
  orderNumber: number;
  name?: string | null;
  guestCount?: number;
}

type SeatOptions = {
  name?: string;
  kitchenNote?: string | null;
  closedZoneId?: string;
};

export function seatTableRequest(
  api: Pick<FloorApi, "seatTable" | "seatAtTables">,
  tableId: string,
  guestCount: number | null,
  withTableIds?: readonly string[],
  { name, kitchenNote }: Omit<SeatOptions, "closedZoneId"> = {},
): (zoneId?: string) => Promise<SeatResult> {
  return (closedZoneId) => {
    const options: [SeatOptions?] =
      name || kitchenNote || closedZoneId !== undefined
        ? [
            {
              ...(name ? { name } : {}),
              ...(kitchenNote ? { kitchenNote } : {}),
              ...(closedZoneId === undefined ? {} : { closedZoneId }),
            },
          ]
        : [];
    return withTableIds === undefined
      ? api.seatTable(tableId, guestCount, ...options)
      : api.seatAtTables(tableId, guestCount, withTableIds, ...options);
  };
}

export interface FloorBookingMoveRead {
  booking: FloorMoveBooking;
  destinationBookings?: FloorDestinationBooking[];
  movingTableIds?: string[];
  authorizers: StaffMember[];
}

export type GuestOrder = {
  submissionId: string;
  tableId: string;
  zoneId: string;
} & (
  | { reason: "declined" }
  | {
      reason: string;
      alert: boolean;
      room: string;
      table: string;
      dishes: number;
      cents: number;
      arrivedAt: string;
      reasons: string[];
      priceChanged?: boolean;
      unavailable?: import("./orders-api.js").UnavailableDish[];
      previous: { dishes: number; cents: number };
      guests: number | null;
      allergies: string[] | null;
      lines: {
        name: string;
        variant: string | null;
        unitName?: Record<string, string>;
        hardwareUnit?: import("@waitron/shared").HardwareUnit;
        quantity: number;
        price: string | null;
        options: string[];
        extras: { name: string; quantity: number }[];
        allergens: import("@waitron/shared").AllergenMap;
      }[];
    }
);

export class FloorApi extends InvoiceDeliveryApi {
  readonly #request: TillRequest;
  constructor(request: TillRequest) {
    super(request);
    this.#request = request;
  }
  // --- Live floor. ---
  getGuestOrders(options: ReadOptions = {}): Promise<GuestOrder[]> {
    return this.#request<GuestOrder[]>(
      "/api/tables/guest-orders",
      "GET",
      undefined,
      options.signal,
    );
  }

  /** The venue's ACTIVE floor-plan zones, by name → `GET /api/zones`. */
  listZones(options: ReadOptions = {}): Promise<FloorZone[]> {
    return this.#request<FloorZone[]>("/api/zones", "GET", undefined, options.signal);
  }
  /** The live-floor occupancy read-model → `GET /api/tables/state`, one row per active table. */
  getTablesState(options: ReadOptions = {}): Promise<TableState[]> {
    return this.#request<TableState[]>("/api/tables/state", "GET", undefined, options.signal);
  }
  moveDelivery(sourceId: string, orderId: string, targetId: string): Promise<void> {
    return this.#request(`/api/tables/${sourceId}/move-delivery`, "POST", { orderId, targetId });
  }
  getMoveBooking(
    tableId: string,
    time: string,
    targetId?: string,
    takeOffBookingId?: string,
  ): Promise<FloorBookingMoveRead | null> {
    const query = new URLSearchParams({ time });
    if (targetId !== undefined) query.set("targetId", targetId);
    if (takeOffBookingId !== undefined) {
      query.set("takeOff", "true");
      query.set("bookingId", takeOffBookingId);
    }
    return this.#request(`/api/tables/${tableId}/move-booking?${query}`, "GET");
  }
  moveBooking(
    tableId: string,
    bookingId: string,
    time: string,
    targetId: string,
    override?: { personId: string; pin: string },
    takeOff?: true,
  ): Promise<void> {
    return this.#request(`/api/tables/${tableId}/move-booking`, "POST", {
      bookingId,
      time,
      targetId,
      override,
      takeOff,
    });
  }
  getLayoutWarnings(zoneId: string, action: "update" | "reset"): Promise<SeatBookings["warnings"]> {
    return this.#request(`/api/zones/${zoneId}/today/layout-warnings?action=${action}`, "GET");
  }
  getSeatBooking(
    tableId: string,
    withTableIds: string[],
    mode: "choices",
  ): Promise<{ choices: FloorBookingChoice[] } | null>;
  getSeatBooking(
    tableId: string,
    withTableIds?: string[],
    mode?: "warningsOnly",
  ): Promise<SeatBookings | null>;
  getSeatBooking(
    tableId: string,
    withTableIds: string[] = [],
    mode?: "warningsOnly" | "choices",
  ): Promise<SeatBookings | { choices: FloorBookingChoice[] } | null> {
    const query = new URLSearchParams();
    for (const id of withTableIds) query.append("withTableIds", id);
    if (mode) query.set(mode, "1");
    return this.#request(
      `/api/tables/${tableId}/seat-booking${query.size ? "?" + query.toString() : ""}`,
      "GET",
    );
  }
  seatBooking(
    tableId: string,
    bookingId: string,
    {
      kitchenNote,
      closedZoneId,
      fromTableIds,
    }: Omit<SeatOptions, "name"> & { fromTableIds?: string[] } = {},
  ): Promise<SeatResult> {
    return this.#request(`/api/tables/${tableId}/seat`, "POST", {
      bookingId,
      ...(fromTableIds === undefined ? {} : { fromTableIds }),
      ...(kitchenNote === undefined ? {} : { kitchenNote }),
      ...(closedZoneId === undefined ? {} : { closedZoneId }),
    });
  }
  /**
   * Seat a party at a free table → `POST /api/tables/:tableId/seat`, which opens its tab. `guestCount`
   * is sent as an explicit null when none was given. A table a party already holds rejects
   * `tab.already_open`; `table.not_found`, `table.inactive` and `table.needs_clearing` surface as a
   * rejected `{ code }`.
   */
  seatTable(
    tableId: string,
    guestCount: number | null,
    options?: SeatOptions,
  ): Promise<SeatResult> {
    return this.seatAtTables(tableId, guestCount, undefined, options);
  }
  /** Seat a party at `tableId` and, in the same request, at each of `withTableIds`. */
  seatAtTables(
    tableId: string,
    guestCount: number | null,
    withTableIds: readonly string[] | undefined,
    { name, kitchenNote, closedZoneId }: SeatOptions = {},
  ): Promise<SeatResult> {
    return this.#request<SeatResult>(`/api/tables/${tableId}/seat`, "POST", {
      guestCount,
      ...(withTableIds === undefined ? {} : { withTableIds }),
      ...(name === undefined ? {} : { name }),
      ...(kitchenNote === undefined ? {} : { kitchenNote }),
      ...(closedZoneId === undefined ? {} : { closedZoneId }),
    });
  }
  previewFinish(
    partyId: string,
    request: {
      expectedPartyRevision: number;
      expectedEdits: BillEditExpected[];
      billId: string;
      expectedBillRevision: number;
      selected: { lineId: string; quantity: string }[];
    },
  ): Promise<{ overpaid: string }> {
    return this.#request(`/api/parties/${partyId}/finish/preview`, "POST", request);
  }
  finishTable(
    partyId: string,
    expectedPartyRevision: number,
    expectedEdits: BillEditExpected[],
    resolution?: FinishTableResolution,
    options: ReadOptions = {},
  ): Promise<FinishTableAnswer> {
    return this.#request(
      `/api/parties/${partyId}/finish`,
      "POST",
      {
        expectedPartyRevision,
        expectedEdits,
        ...resolution,
      },
      options.signal,
    );
  }
  endMeal(partyId: string, request: EndMealRequest, options: ReadOptions = {}): Promise<EndedMeal> {
    return this.#request(`/api/parties/${partyId}/end-meal`, "POST", request, options.signal);
  }
  closeDeferred(billId: string, request: CloseDeferredRequest): Promise<CloseDeferredResult> {
    return this.#request(
      `/api/working-orders/${encodeURIComponent(billId)}/close-deferred`,
      "POST",
      request,
    );
  }
  /** The answer the bill's deferred close gave; `null` while the bill is not closed that way. */
  getDeferredClosure(
    billId: string,
    options: ReadOptions = {},
  ): Promise<{ closure: CloseDeferredResult | null }> {
    return this.#request(
      `/api/working-orders/${encodeURIComponent(billId)}/deferred-closure`,
      "GET",
      undefined,
      options.signal,
    );
  }
  /** Free a table that needs clearing → `POST /api/tables/:tableId/cleared`. A table that does not
   * need it is left as it is; rejects `table.not_found`. */
  async markTableCleared(tableId: string): Promise<void> {
    await this.#request<void>(`/api/tables/${tableId}/cleared`, "POST");
  }
  answerGuestJob(
    tableId: string,
    job:
      | { kind: "accept" | "decline" | "allow"; submissionId: string }
      | { kind: "calling" | "sat_down" | "allergy"; dueAt: string; partyId?: string },
    options: ReadOptions = {},
  ): Promise<void> {
    return this.#request<void>(
      `/api/tables/${encodeURIComponent(tableId)}/guest-job/answer`,
      "POST",
      job,
      options.signal,
      job.kind === "accept" || job.kind === "decline"
        ? { limitMs: TABLE_REQUEST_LIMIT_MS }
        : undefined,
    );
  }
  snoozeTableWarning(
    tableId: string,
    kind: Extract<TableSignal, { kind: "no_order_yet" | "quiet_table" }>["kind"],
    partyId: string,
    dueAt: string,
  ): Promise<void> {
    return this.#request<void>(
      `/api/tables/${encodeURIComponent(tableId)}/warnings/${kind}/snooze`,
      "POST",
      { partyId, dueAt },
    );
  }
  checkQuietTable(tableId: string, partyId: string, dueAt: string): Promise<void> {
    return this.#request<void>(
      `/api/tables/${encodeURIComponent(tableId)}/warnings/quiet_table/checked`,
      "POST",
      { partyId, dueAt },
    );
  }

  /** Every bill of a party, merged parties' included → `GET /api/parties/:partyId/bills`. */
  getPartyBills(partyId: string, options: ReadOptions = {}): Promise<PartyBill[]> {
    return this.#request(`/api/parties/${partyId}/bills`, "GET", undefined, options.signal);
  }
  readPartyAllergy(partyId: string, options: ReadOptions = {}): Promise<PartyAllergyRead> {
    return this.#request(`/api/parties/${partyId}/allergy`, "GET", undefined, options.signal);
  }
  previewPartyAllergy(
    partyId: string,
    target: AllergySendTarget,
    options: ReadOptions = {},
  ): Promise<PartyAllergyRead> {
    return this.#request(
      `/api/parties/${partyId}/allergy/send-preview`,
      "POST",
      target,
      options.signal,
    );
  }
  savePartyAllergy(
    partyId: string,
    command: AllergyCommand & { paymentOrderId?: string },
    options: ReadOptions = {},
  ): Promise<PartyAllergyRead> {
    return this.#request(`/api/parties/${partyId}/allergy`, "PUT", command, options.signal);
  }
  /**
   * The party moves off all its tables to `toTableId` → `POST /api/parties/:id/move`. At a table
   * another party holds the two become one, keeping every bill. Rejects,
   * among others, `table.needs_clearing`, `table.already_in_party`, `table.inactive`,
   * `service_zone.mode_incompatible`, `party.not_open` and `party.out_of_date`.
   */
  moveGuests(
    partyId: string,
    toTableId: string,
    revisions: TableActionRevisions & { closedZoneId?: string },
  ): Promise<TableActionResult> {
    return this.#request(`/api/parties/${partyId}/move`, "POST", { toTableId, ...revisions });
  }
  /**
   * Move to a table or counter → `POST /api/bills/:id/move`. Rejects, among others, `bill.paid`, `group.held_leaves_party`,
   * `table.needs_clearing`, `table.already_in_party` and `party.out_of_date`.
   */
  moveBill(
    billId: string,
    to: MoveBillTarget,
    revisions: MoveBillRevisions & { closedZoneId?: string },
    command?:
      | { submissionId: string; allergy: AllergyPatch }
      | {
          placement: {
            targetBillId?: string;
            targetRevision?: number;
            revision: number;
            guestCount: number | null;
            lines: DraftLineInput[];
          };
        },
    options: ReadOptions = {},
  ): Promise<MoveBillResult> {
    return this.#request(
      `/api/bills/${billId}/move`,
      "POST",
      { to, ...revisions, ...command },
      options.signal,
    );
  }
  previewBillMoveAllergy(
    billId: string,
    to: MoveBillTarget,
    revisions: MoveBillRevisions,
    options: ReadOptions = {},
  ): Promise<AllergyMoveRead> {
    return this.#request(
      `/api/bills/${billId}/move/allergy-preview`,
      "POST",
      { to, ...revisions },
      options.signal,
    );
  }
  /**
   * `tableId` joins the party → `POST /api/parties/:id/join`; a party seated there joins with every
   * table it holds. Rejects as {@link moveGuests} does, and `service_zone.join_mismatch`; with a
   * merge, also `floor_today.out_of_date` when the room has changed since `zoneRevision`.
   */
  joinTables(
    partyId: string,
    tableId: string,
    revisions: TableActionRevisions,
    merge?: JoinMerge & { zoneRevision: number },
  ): Promise<TableActionResult> {
    if (merge === undefined) {
      return this.#request(`/api/parties/${partyId}/join`, "POST", { tableId, ...revisions });
    }
    const { zoneRevision, ...shape } = merge;
    return this.#request(`/api/parties/${partyId}/join`, "POST", {
      tableId,
      ...revisions,
      merge: shape,
      zoneRevision,
    });
  }
  // --- Today's plan: each sends the room's revision and answers the room's new one. ---

  /** Move a table, with its merge, to a new top-left corner → `POST /api/tables/:id/today/move`. */
  moveToday(
    tableId: string,
    at: { x: number; y: number },
    zoneRevision: number,
  ): Promise<FloorAnswer> {
    return this.#todayChange(tableId, "move", { x: at.x, y: at.y }, zoneRevision);
  }
  /** Turn a table 15° more, clockwise → `POST /api/tables/:id/today/rotate`. */
  rotateToday(tableId: string, zoneRevision: number): Promise<FloorAnswer> {
    return this.#todayChange(tableId, "rotate", {}, zoneRevision);
  }
  /** Take a table off the floor for today → `POST /api/tables/:id/today/take-off`. */
  takeOffToday(tableId: string, zoneRevision: number): Promise<FloorAnswer> {
    return this.#todayChange(tableId, "take-off", {}, zoneRevision);
  }
  /** Put a taken-off table back → `POST /api/tables/:id/today/put-back`. */
  putBackToday(tableId: string, zoneRevision: number): Promise<FloorAnswer> {
    return this.#todayChange(tableId, "put-back", {}, zoneRevision);
  }
  /** Put a spare on the map at a corner → `POST /api/tables/:id/today/place`. */
  placeSpareToday(
    tableId: string,
    at: { x: number; y: number },
    zoneRevision: number,
  ): Promise<FloorAnswer> {
    return this.#todayChange(tableId, "place", { x: at.x, y: at.y }, zoneRevision);
  }
  /** A table's seats for today, or its merge's → `POST /api/tables/:id/today/seats`. */
  setSeatsToday(tableId: string, seats: number, zoneRevision: number): Promise<FloorAnswer> {
    return this.#todayChange(tableId, "seats", { seats }, zoneRevision);
  }
  /** A table's or its group's name for today; null clears it → `POST /api/tables/:id/today/name`. */
  nameToday(tableId: string, name: string | null, zoneRevision: number): Promise<FloorAnswer> {
    return this.#todayChange(tableId, "name", { name }, zoneRevision);
  }
  /** Put a table back as the last reset left it → `POST /api/tables/:id/today/back`. */
  backToSavedToday(tableId: string, zoneRevision: number): Promise<FloorAnswer> {
    return this.#todayChange(tableId, "back", {}, zoneRevision);
  }
  /** Apply the change a reset left waiting for a table that needs moving →
   * `POST /api/tables/:id/today/mark-moved`. */
  markMovedToday(tableId: string, zoneRevision: number): Promise<FloorAnswer> {
    return this.#todayChange(tableId, "mark-moved", {}, zoneRevision);
  }
  /** Keep a table that needs moving where it stands until the next reset →
   * `POST /api/tables/:id/today/leave-here`. */
  leaveHereToday(tableId: string, zoneRevision: number): Promise<FloorAnswer> {
    return this.#todayChange(tableId, "leave-here", {}, zoneRevision);
  }
  /** Merge two free tables, `tableId` moving against `targetId` → `POST /api/tables/:id/today/merge`. */
  mergeToday(
    tableId: string,
    merge: { targetId: string; side: JoinSide; seats: number },
    zoneRevision: number,
  ): Promise<FloorAnswer> {
    return this.#todayChange(
      tableId,
      "merge",
      { targetId: merge.targetId, side: merge.side, seats: merge.seats },
      zoneRevision,
    );
  }
  splitOffToday(
    tableId: string,
    split: {
      partIds: string[];
      seats?: number;
      expectedParties: Pick<TableParty, "id" | "revision">[];
    },
    zoneRevision: number,
  ): Promise<FloorAnswer> {
    return this.#todayChange(
      tableId,
      "split-off",
      {
        partIds: split.partIds,
        expectedParties: split.expectedParties,
        ...(split.seats === undefined ? {} : { seats: split.seats }),
      },
      zoneRevision,
    );
  }
  /** Reset a zone onto the set today's plan was last made from → `POST /api/zones/:id/today/reset`. `zoneRevision` is null when
   * the floor read held no table of the zone with a today's row. */
  resetZoneToday(zoneId: string, zoneRevision: number | null): Promise<FloorAnswer> {
    return this.#request<FloorAnswer>(`/api/zones/${zoneId}/today/reset`, "POST", {
      zoneRevision,
    });
  }
  /** Reset a zone onto the layout its banner offers → `POST /api/zones/:id/today/update-layout`. */
  updateLayoutToday(
    zoneId: string,
    offer: { setId: string; revision: number },
    zoneRevision: number | null,
  ): Promise<FloorAnswer> {
    return this.#request<FloorAnswer>(`/api/zones/${zoneId}/today/update-layout`, "POST", {
      setId: offer.setId,
      layoutRevision: offer.revision,
      zoneRevision,
    });
  }
  #todayChange(
    tableId: string,
    change: string,
    body: object,
    zoneRevision: number,
  ): Promise<FloorAnswer> {
    return this.#request<FloorAnswer>(`/api/tables/${tableId}/today/${change}`, "POST", {
      ...body,
      zoneRevision,
    });
  }
  /**
   * `tableId` leaves the party and a new party starts there with the selection's whole bills and a
   * new bill holding its loose dishes, or a new empty bill when nothing is selected →
   * `POST /api/parties/:id/split-table`, answering the new party and its bills in number order.
   * `guestCounts`, when given, is each side's guest count afterwards; without it the staying party
   * keeps its count. Rejects, among others, `table.not_shared`, `table.not_joined` and
   * `party.out_of_date`.
   */
  splitTable(
    partyId: string,
    tableId: string,
    selection: SplitSelection,
    expectedPartyRevision: number,
    expectedEdits: BillEditExpected[],
    guestCounts?: { staying: number | null; leaving: number | null },
  ): Promise<{
    partyId: string;
    billIds: string[];
    zoneRevisions?: Record<string, number>;
  }> {
    return this.#request(`/api/parties/${partyId}/split-table`, "POST", {
      tableId,
      selection,
      expectedPartyRevision,
      expectedEdits,
      ...(guestCounts === undefined ? {} : { guestCounts }),
    });
  }
  /** A new empty bill on the party → `POST /api/parties/:id/bills`, answering it and the party's new
   * revision. Rejects, among others, `party.not_open` and `party.out_of_date`. */
  createPartyBill(
    partyId: string,
    expectedPartyRevision: number,
  ): Promise<{ billId: string; revision: number }> {
    return this.#request(`/api/parties/${partyId}/bills`, "POST", { expectedPartyRevision });
  }
  /** Name the party, or clear its name with null → `PUT /api/parties/:id/name`. A name over 40
   * characters is `management.request_invalid` naming the field `name`. */
  setPartyName(
    partyId: string,
    name: string | null,
    expectedPartyRevision: number,
  ): Promise<{ revision: number; name: string | null }> {
    return this.#request(`/api/parties/${partyId}/name`, "PUT", { name, expectedPartyRevision });
  }
  /** Set the party's guest count, or clear it with null → `PUT /api/parties/:id/guests`. A count
   * that is not a whole number from 1 to 999 is `management.request_invalid` naming the field
   * `guestCount`. */
  setPartyGuestCount(
    partyId: string,
    guestCount: number | null,
    expectedPartyRevision: number,
  ): Promise<{ revision: number; guestCount: number | null }> {
    return this.#request(`/api/parties/${partyId}/guests`, "PUT", {
      guestCount,
      expectedPartyRevision,
    });
  }
  /**
   * Name a bill, or clear its name with null or "" → `PUT /api/bills/:id/name`, answering the
   * party's revision and the bill's number and name. Rejects, among others, a name over 40
   * characters as `management.request_invalid` naming the field `name`; unsent dishes another person
   * is editing on the bill as `draft.taken_over`, until this person takes the bill over; a stale
   * editor expectation as `draft.out_of_date`; and `party.out_of_date`.
   */
  setBillName(
    billId: string,
    name: string | null,
    revisions: Required<BillRevisions> & { expectedEdit: BillEditExpected },
  ): Promise<{ revision: number; billNumber: number | null; billName: string | null }> {
    return this.#request(`/api/bills/${billId}/name`, "PUT", { name, ...revisions });
  }
  /**
   * The source has no payments; payments on the receiving open bill stay with it. `invoiceChoice`
   * and `originalDiscounts` are each sent only when given: the server refuses a `null` one as
   * malformed.
   */
  async mergeBills(
    intoBillId: string,
    fromBillId: string,
    revisions: BillRevisions & { expectedEdits: BillEditExpected[] },
    invoiceChoice?: MergeInvoiceChoice,
    originalDiscounts?: OriginalDiscounts,
  ): Promise<void | { invoice: TillSaleResult }> {
    return this.#request<void | { invoice: TillSaleResult }>(
      `/api/bills/${intoBillId}/merge`,
      "POST",
      {
        fromBillId,
        ...revisions,
        ...(invoiceChoice === undefined ? {} : { invoiceChoice }),
        ...(originalDiscounts === undefined ? {} : { originalDiscounts }),
      },
    );
  }
  /** Closes an open bill holding no dish and no payment, filing nothing; the table stays seated. */
  closeBill(
    billId: string,
    revisions: BillRevisions & { expectedEdits: BillEditExpected[] },
  ): Promise<{ state: "bill_closed" }> {
    return this.#request(`/api/bills/${billId}/close`, "POST", revisions);
  }
  /** Moves the chosen dishes and answers with the bill they joined. A table destination always
   * starts a new bill. A null bill id starts one at the current table. */
  moveDishes(
    fromBillId: string,
    lineIds: readonly string[],
    to: string | null | { toTableId: string },
    revisions: BillRevisions & {
      expectedEdits: BillEditExpected[];
      otherPartyId?: string | null;
      expectedOtherPartyRevision?: number;
      closedZoneId?: string;
      part?: MoveDishPart;
    },
    invoiceChoice?: MergeInvoiceChoice,
    originalDiscounts?: OriginalDiscounts,
  ): Promise<{ billId: string; invoice?: TillSaleResult; destinationInvoice?: TillSaleResult }> {
    return this.#request(`/api/bills/${fromBillId}/move-dishes`, "POST", {
      lineIds,
      ...(to === null || typeof to === "string" ? { toBillId: to } : to),
      ...revisions,
      ...(invoiceChoice === undefined ? {} : { invoiceChoice }),
      ...(originalDiscounts === undefined ? {} : { originalDiscounts }),
    });
  }
}
