import type { AllergyPatch } from "@waitron/module";
import type { BillSetMenuState } from "@waitron/shared";
import { rememberInvoiceEvidence } from "./invoice-evidence.js";
import type { RecipientIdentifierType } from "@waitron/country-packs";
import type { MadeHereItem } from "./made-here-types.js";
import type { Dining } from "@waitron/shared";
import { readEventStream } from "./transfer-events.js";
import { NO_BOX_ANSWERING } from "./server-router.js";
import { PERSON_HEADER, VENUE_MODE_HEADER, compareDecimal, decimal } from "@waitron/shared";
import { readLimit, type TillRequest, type ReadOptions } from "./till-request.js";
import type { TillInfo } from "./device-session-api.js";
import type {
  SaleLine,
  BillEditExpected,
  ChangedDishAnswer,
  ChangedDishFields,
  CustomItemApproval,
} from "./order-types.js";
import type { StationMoveBody, StationMoveAnswer } from "./kitchen-api.js";
import type {
  BillPaymentRequest,
  BillPaymentResult,
  BillPaymentView,
  BillBalance,
  TillSaleResult,
  ShownInvoice,
  Tender,
  PayOutcome,
  ClosingCorrection,
  RefundReceiptChoice,
  ZeroCloseResult,
} from "./payments-api.js";
import type { LateSend } from "./drafts-api.js";
import type { InvoiceDeliveryChoice, InvoiceDeliveryOptions } from "./invoice-delivery-api.js";
import type { HeldOrder, OrdersApi } from "./orders-api.js";
import { FindBillApi } from "./find-bill-api.js";
export type {
  CancellationContext,
  CancellationRead,
  CancelItemRequest,
} from "./line-cancel-types.js";
export type {
  CloseDish,
  CloseGroup,
  CloseWithoutPayingView,
} from "./close-without-paying-types.js";
export type { MadeHereExtra, MadeHereItem } from "./made-here-types.js";
export type {
  ElsewhereItem,
  KitchenNotice,
  KitchenNoticeKind,
  StationPrinterDown,
  StationQueue,
  StationQueueCourse,
  StationQueueGroup,
  StationQueueItem,
} from "./station-queue-types.js";

export type {
  AttendanceChange,
  AttendanceCommand,
  AttendanceCommandResult,
  AttendanceDayView,
  AttendanceInbox,
  AttendancePrompt,
  CorrectionItem,
  HoursSelection,
  HoursDay,
  HoursOpenShift,
  HoursClosure,
  PersonHours,
} from "@waitron/workforce/attendance-contract";

export type { JoinSide } from "@waitron/shared";

/** Re-exported, never re-declared, so a widget imports the offered-list shapes where it imports every
 * other wire type. */
export type {
  OfferedExtraItem,
  OfferedExtrasList,
  OfferedModifier,
  OfferedOptionsList,
} from "@waitron/shared";

/** The subset of `fetch` this client uses; the global satisfies it, and a test injects a stub. */
export type FetchLike = typeof fetch;

export const SESSION_PERSON_REFUSAL = "session.person_not_signed_in";

/** One sign-in's person. A refusal hands back the very object its request named. */
export interface SessionPerson {
  personId: string;
}

/** `answers` as a value equal for the same answers in any order and with keys in any order. */
function answersKey(answers: readonly ChangedDishAnswer[] | undefined): string | undefined {
  if (answers === undefined) return undefined;
  const byDiscount = [...answers].sort((a, b) =>
    a.discountId < b.discountId ? -1 : a.discountId > b.discountId ? 1 : 0,
  );
  return JSON.stringify(
    byDiscount.map((answer) => [
      answer.discountId,
      answer.choice,
      answer.choice === "edit" ? answer.amount : null,
    ]),
  );
}

/** A plain (non-array, non-null) object — the only parsed body shape an error envelope can be read from. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A fetch failure (TypeError) or cancellation (AbortError) can follow a completed write.
 * A payment with no answer needs checking before retrying (sale.unconfirmed). */
export function isNetworkFailure(err: unknown): boolean {
  return err instanceof TypeError || (err instanceof DOMException && err.name === "AbortError");
}

/** Whether the client keeps a failed whole-bill payment POST to resend under its submission id.
 * The payment route raises `menu.reset_required`
 * only after its submission lookup found no payment, inside a transaction it undoes. */
export function wholeBillSendUnanswered(error: unknown): boolean {
  const refusal = error as { code?: unknown; status?: unknown } | null;
  return (
    isNetworkFailure(error) ||
    (typeof refusal?.status === "number" &&
      refusal.status >= 500 &&
      refusal.code !== "menu.reset_required")
  );
}

/** The box looks for a payment under the submission sent before it answers either. */
function nothingLeftToPay(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "working_order.not_open" || code === "bill.nothing_outstanding";
}

/** An aborted read only says we stopped waiting. The router's refusal means it sent nothing. */
export function isBoxUnreachable(error: unknown): boolean {
  return error instanceof TypeError || (isRecord(error) && error.code === NO_BOX_ANSWERING);
}

export type { ContainsTag, DietLabel, DietOverride, DietProfile } from "@waitron/shared";

export type { MenuState, MenuUnavailable } from "@waitron/shared";

type WholeBillTender = Omit<
  BillPaymentRequest,
  "kind" | "shareOf" | "amount" | "submissionId" | "applied" | "tip"
> & {
  /** The revision the screen showed of the Counter order or reopened bill 0.00 closes. */
  revision?: number;
  /** How a reopened bill's correction goes when 0.00 closes it; absent, as its last receipt did. */
  receipt?: RefundReceiptChoice;
};

type ZeroTender = { sent?: boolean; emptyAfterPayment?: true } & Pick<
  WholeBillTender,
  | "method"
  | "entry"
  | "expectedEdit"
  | "dining"
  | "shownInvoice"
  | "receiptLanguage"
  | "revision"
  | "receipt"
>;

type CounterPaymentEdit = {
  revision: number;
  label?: string;
} & ChangedDishFields;
type CounterPaymentBasket = Partial<CounterPaymentEdit> & {
  lines: SaleLine[];
  zoneId?: string;
  kitchenNote?: string | null;
  invoiceType?: "F1" | "F2";
  recipient?: unknown;
  lateSend?: LateSend;
  closedZoneId?: string;
  closedOrder?: import("@waitron/module").ClosedZoneConfirmation["closedOrder"];
  customItemApproval?: CustomItemApproval;
};
type CounterPaymentRequest = WholeBillTender & {
  kind: "share";
  shareOf: 1;
  submissionId: string;
  basket: CounterPaymentBasket;
};

type DirectCounter = { directCounter: true };
type CounterCollection =
  | (TillSaleResult & { settledBalance?: BillBalance })
  | Pick<BillPaymentResult, "balance" | "payment">;
type CollectArgs = [
  id: string,
  tender: Tender,
  receiptLanguage: string | undefined,
  expectedEdit: BillEditExpected | null,
  shownInvoice: ShownInvoice,
];

type WholeCollectionArgs = [
  id: string,
  status: "open" | "placed",
  tender: Tender,
  bill: Pick<WholeBillTender, "expectedEdit" | "receiptLanguage" | "dining" | "shownInvoice">,
  basket?: CounterPaymentBasket,
];

type WholeBillResult =
  | (BillPaymentResult & { noPaymentTaken?: true })
  | { outcome: "unknown"; invoice?: never }
  | {
      outcome: "settled";
      balance: BillBalance;
      invoice?: TillSaleResult;
      correction?: ClosingCorrection;
    };

type InvoiceChoiceBody = Parameters<OrdersApi["setOrderInvoiceChoice"]>[1];

function receivedPayment(payment: BillPaymentView | undefined): Pick<TillSaleResult, "payment"> {
  return payment?.state === "received" ? { payment } : {};
}

export class TillApi extends FindBillApi {
  #madeHereListener?: (items: MadeHereItem[], source: string | symbol) => void;
  #madeHereSource?: () => string | symbol | undefined;
  readonly #unansweredWholeBills = new Map<
    string,
    {
      person: SessionPerson | null;
      key: string;
      /** The late dishes' menus and stations the request was agreed for. */
      agreed: string;
      /** The answers about changed dishes the request carried: a later send without any repeats it. */
      answers: string | undefined;
      needsZoneAnswer?: true;
      /** It took the place of another send that got no answer, which may have settled the bill. */
      replaced: boolean;
      request: BillPaymentRequest | CounterPaymentRequest;
    }
  >();

  onMadeHere(
    listener: (items: MadeHereItem[], source: string | symbol) => void,
    source: () => string | symbol | undefined,
  ): void {
    this.#madeHereListener = listener;
    this.#madeHereSource = source;
  }
  readonly #baseUrl: string;
  readonly #fetchImpl: FetchLike;
  #serviceZoneId?: string;
  #localesPromise?: Promise<{
    locales: Array<{ code: string; label: string }>;
    venueDefault: string;
    loginDefault: string;
  }>;

  /**
   * @param baseUrl prefixed to every path (default `""`: same-origin).
   * @param fetchImpl the `fetch` to use (default the global; a test injects a stub).
   */
  constructor(baseUrl = "", fetchImpl: FetchLike = fetch) {
    super(<T>(...args: Parameters<TillRequest>) => this.#request<T>(...args));
    this.#baseUrl = baseUrl;
    this.#fetchImpl = fetchImpl;
  }

  #personSource?: () => SessionPerson | null;
  #personRefused?: (person: SessionPerson) => void;

  namePersonFrom(
    source: () => SessionPerson | null,
    onRefused: (person: SessionPerson) => void,
  ): void {
    this.#personSource = source;
    this.#personRefused = onRefused;
  }

  forAccountVisit(person: SessionPerson, onRefused: () => void): TillApi {
    const api = new TillApi(this.#baseUrl, this.#fetchFor(null));
    api.namePersonFrom(() => person, onRefused);
    api.#venueChanged = this.#venueChanged;
    api.#openedFor = this.#openedFor;
    return api;
  }

  #venueChanged?: () => void;
  /** What the page does when the box is no longer the kind of venue it was opened for. */
  onVenueChanged(run: () => void): void {
    this.#venueChanged = run;
  }
  /** From the first setup read, and never a later one: what the page holds was typed for it. */
  #openedFor?: Pick<TillInfo, "onboardingIntent">;

  override async getTill(options: ReadOptions = {}): Promise<TillInfo> {
    const till = await super.getTill(options);
    this.#openedFor ??= { onboardingIntent: till.onboardingIntent };
    return till;
  }

  /**
   * `fetchImpl` is read into a local so it is invoked as a free function, not as a method of `this`
   * (which would rebind a native `fetch`).
   */
  #fetchFor(person: SessionPerson | null): FetchLike {
    const fetchImpl = this.#fetchImpl;
    if (person === null) return fetchImpl;
    return (input, init) =>
      fetchImpl(input, {
        ...init,
        headers: {
          ...(init?.headers as Record<string, string> | undefined),
          [PERSON_HEADER]: person.personId,
        },
      });
  }

  #noticeRefusal(code: string, person: SessionPerson | null): void {
    if (person === null || code !== SESSION_PERSON_REFUSAL) return;
    try {
      this.#personRefused?.(person);
    } catch {
      // The caller still sees the server's refusal, not the listener's failure.
    }
  }

  readLiveEvents(
    types: readonly string[],
    onEvent: (event: string, data: string) => void,
    options: ReadOptions = {},
  ): Promise<void> {
    const resources = encodeURIComponent(JSON.stringify(types.map((type) => ({ type }))));
    return readEventStream(
      this.#baseUrl + `/api/live/events?resources=${resources}`,
      this.#fetchImpl,
      onEvent,
      options.signal,
    );
  }

  /** `GET /api/locales` — public language choices and the browser's login default. */
  getLocales(): Promise<{
    locales: Array<{ code: string; label: string }>;
    venueDefault: string;
    loginDefault: string;
  }> {
    // Fetched once and shared; a rejection clears the cache so a transient failure retries.
    this.#localesPromise ??= this.#request<{
      locales: Array<{ code: string; label: string }>;
      venueDefault: string;
      loginDefault: string;
    }>("/api/locales", "GET").catch((err) => {
      this.#localesPromise = undefined;
      throw err;
    });
    return this.#localesPromise;
  }

  /** Set the service zone used for newly created counter orders after the app accepts an offer load. */
  setServiceZone(zoneId: string): void {
    this.#serviceZoneId = zoneId;
  }

  /**
   * Ring one sale over a persisted working order. `workingOrderId` is the pay-idempotency key: the till
   * holds it stable across a lost-response retry, so a re-sent pay REPLAYS against the same row rather
   * than filing a second chained fiscal record (unrepairable — an invoice number is never reused). To
   * pay a PARKED order the till sends that order's own id.
   */
  recordSale(
    lines: SaleLine[],
    tender: Tender,
    workingOrderId: string,
    zoneId: string | undefined,
    invoice:
      | {
          invoiceType: "F1" | "F2";
          recipient: {
            identifierType?: RecipientIdentifierType;
            identifierCountryCode?: string;
            taxId: string;
            legalName: string;
            address: string;
            countryCode: string;
          } | null;
          delivery?: InvoiceDeliveryChoice;
        }
      | undefined,
    receiptLanguage: string | undefined,
    kitchenNote: string | null | undefined,
    expectedEdit: BillEditExpected | null,
    dining: Dining,
    shownInvoice: ShownInvoice,
    lateSend?: LateSend,
    edit?: CounterPaymentEdit,
    closedZoneId?: string,
    customItemApproval?: CustomItemApproval,
    closedOrder?: CounterPaymentBasket["closedOrder"],
  ): Promise<TillSaleResult> {
    const basket =
      lines.length === 0 && expectedEdit !== null
        ? undefined
        : {
            lines,
            zoneId: zoneId ?? this.#serviceZoneId,
            ...invoice,
            kitchenNote,
            lateSend,
            closedZoneId,
            closedOrder,
            ...(customItemApproval === undefined ? {} : { customItemApproval }),
            ...edit,
          };
    return this.#collectWholeBill(
      workingOrderId,
      "open",
      tender,
      {
        expectedEdit,
        dining,
        receiptLanguage,
        shownInvoice,
      },
      basket,
    );
  }

  async closeZeroBillOnReader(
    id: string,
    bill: Pick<WholeBillTender, "expectedEdit" | "dining" | "shownInvoice">,
  ): Promise<TillSaleResult> {
    return this.closeZeroBill(id, { ...bill, method: "card", entry: "reader" });
  }

  /** `sent` names a sent Counter order, which the box holds as placed. */
  closeZeroBill(
    id: string,
    bill: ZeroTender & { emptyAfterPayment?: never },
  ): Promise<ZeroCloseResult>;
  closeZeroBill(id: string, bill: ZeroTender): Promise<ZeroCloseResult | undefined>;
  async closeZeroBill(id: string, { sent, emptyAfterPayment, ...bill }: ZeroTender) {
    const result = await this.#payWholeBill(
      id,
      sent ? "placed" : "open",
      { ...bill, ...(bill.method === "cash" ? { tendered: "0.00" } : {}) },
      "0.00",
      undefined,
      { closeZero: true, emptyAfterPayment },
    );
    if (emptyAfterPayment && result.outcome === "settled" && result.invoice === undefined) return;
    if (result.invoice === undefined) throw { code: "bill.payments_received", workingOrderId: id };
    const correction = result.outcome === "settled" ? result.correction : undefined;
    return { ...result.invoice, ...(correction && { correction }) };
  }

  pendingSimulationOutcome(id: string): BillPaymentRequest["simulationOutcome"] {
    const pending = this.#unansweredWholeBills.get(id);
    return pending?.person === (this.#personSource?.() ?? null)
      ? pending.request.simulationOutcome
      : undefined;
  }

  /** Drops the unanswered request sent as `submissionId`, which the box has ended, so the next payment
   * on the bill is a new one. */
  dropWholeBill(id: string, submissionId: string): void {
    if (this.#unansweredWholeBills.get(id)?.request.submissionId === submissionId)
      this.#unansweredWholeBills.delete(id);
  }

  /** Pay by reader. A placed order pays for the stored bill. A decline is an outcome. */
  pay(
    req: {
      expectedEdit: BillEditExpected | null;
      id: string;
      lines: SaleLine[];
      /** The way the screen showed the order; refused `working_order.out_of_date` when it differs. */
      dining?: Dining;
      shownInvoice: ShownInvoice;
      invoiceType?: "F1" | "F2";
      recipient?: {
        taxId: string;
        legalName: string;
        address: string;
        countryCode: string;
        identifierType?: RecipientIdentifierType;
        identifierCountryCode?: string;
      } | null;
      zoneId?: string;
      tip?: string;
      simulationOutcome?: "captured" | "declined" | "attempting";
      readerId?: string;
      receiptLanguage?: string;
      kitchenNote?: string | null;
      lateSend?: LateSend;
      closedZoneId?: string;
      closedOrder?: CounterPaymentBasket["closedOrder"];
      customItemApproval?: CustomItemApproval;
      edit?: CounterPaymentEdit;
    },
    options: {
      onSubmission?: (id: string, checking?: boolean) => void;
      checkSubmissionId?: string;
      directCounter?: true;
      owed?: string;
    } = {},
  ): Promise<PayOutcome> {
    const {
      id,
      lines,
      zoneId,
      kitchenNote,
      invoiceType,
      recipient,
      lateSend,
      closedZoneId,
      closedOrder,
      customItemApproval,
      edit,
      tip,
      ...payment
    } = req;
    const basket =
      lines.length === 0
        ? undefined
        : {
            lines,
            zoneId: zoneId ?? this.#serviceZoneId,
            kitchenNote,
            invoiceType,
            recipient,
            lateSend,
            closedZoneId,
            closedOrder,
            ...(customItemApproval === undefined ? {} : { customItemApproval }),
            ...edit,
          };
    return this.#payWholeBill(
      id,
      basket === undefined ? "placed" : "open",
      {
        ...payment,
        method: "card",
        entry: "reader",
        addedTip: tip,
      },
      undefined,
      basket,
      options,
    ).then((result): PayOutcome => {
      if (result.outcome === "unknown") return { outcome: "timeout", pending: true };
      const captureWarning = result.balance.captureWarning;
      const facts = captureWarning === undefined ? {} : { captureWarning };
      if (result.outcome === "settled") {
        if (!result.invoice) throw { code: "bill.payments_received", workingOrderId: id };
        return { ...facts, outcome: "captured", ticket: result.invoice };
      }
      const slipPaymentId = result.payment?.state === "received" ? result.payment.id : undefined;
      const slip = slipPaymentId === undefined ? {} : { slipPaymentId };
      if (result.invoice !== undefined)
        return {
          ...facts,
          outcome: "captured",
          ...(options?.directCounter ? { settledBalance: result.balance } : {}),
          ticket: { ...result.invoice, ...slip, ...receivedPayment(result.payment) },
        };
      if (result.outcome === "received")
        return { ...facts, ...slip, outcome: "partial", balance: result.balance };
      if (result.outcome === "pending") return { ...facts, outcome: "timeout", pending: true };
      if (result.outcome === "timeout") return { ...facts, outcome: "timeout" };
      const owed = options?.owed;
      const changed =
        owed !== undefined &&
        compareDecimal(decimal(owed), decimal(result.balance.outstanding)) !== 0
          ? { owedChanged: true as const }
          : {};
      if (result.outcome === "network_unavailable")
        return { ...facts, ...changed, outcome: "network_unavailable" };
      return {
        ...facts,
        ...changed,
        outcome: "declined",
        ...(result.noPaymentTaken ? { noPaymentTaken: true as const } : {}),
        ...(result.failureReason === undefined ? {} : { failureReason: result.failureReason }),
      };
    });
  }

  /** `GET /api/invoice-delivery-options`. `orderId` names the bill; Email is offered when mail is
   * set up and the bill's department receipt, or the default department's, has a contact email.
   * The till's service zone decides the department of a bill not saved yet; without one, the server
   * uses the zone saving the bill would open it in. */
  getInvoiceDeliveryOptions(
    orderId: string,
    options: ReadOptions & { bookingRefund?: boolean } = {},
  ): Promise<InvoiceDeliveryOptions> {
    const zone =
      this.#serviceZoneId === undefined ? "" : `&zoneId=${encodeURIComponent(this.#serviceZoneId)}`;
    return this.#request<InvoiceDeliveryOptions>(
      `/api/invoice-delivery-options?orderId=${encodeURIComponent(orderId)}${zone}${options.bookingRefund ? "&refund=booking" : ""}`,
      "GET",
      undefined,
      options.signal,
    );
  }

  /**
   * Park a working order to pay later → `POST /api/working-orders`. `id` is client-minted so a
   * lost-response retry is idempotent against the primary key; `lines` carry no price.
   */
  parkOrder(req: {
    unplaced?: boolean;
    allergy?: AllergyPatch;
    id: string;
    lines: SaleLine[];
    dining: Dining;
    zoneId?: string;
    label?: string;
    kitchenNote?: string | null;
    lateSend?: LateSend;
    closedZoneId?: string;
    closedOrder?: import("@waitron/module").ClosedZoneConfirmation["closedOrder"];
    customItemApproval?: CustomItemApproval;
    /** The customer an order over the simplified-invoice limit is opened with, as the
     * invoice-choice save takes a full invoice. */
    invoiceChoice?: Pick<InvoiceChoiceBody, "delivery"> & {
      invoiceType: "F1";
      recipient: NonNullable<InvoiceChoiceBody["recipient"]>;
    };
  }): Promise<{
    id: string;
    orderNumber: number;
    serviceMode: HeldOrder["serviceMode"];
    revision?: number;
    setMenus?: BillSetMenuState;
    /** The box answered an earlier park of this id and ignored this request's body. */
    replayed?: true;
  }> {
    return this.#request("/api/working-orders", "POST", {
      ...req,
      zoneId: req.zoneId ?? this.#serviceZoneId,
    });
  }

  /** Checks the PIN of someone who holds `order.custom_item` → `POST /api/custom-item-approval`.
   * Rejects `pin.invalid`, `pin.throttled` (with `retryAfterSeconds`) or
   * `authorization.not_permitted`; a later send carrying it checks it again. */
  async approveCustomItem(personId: string, pin: string, options: ReadOptions = {}): Promise<void> {
    await this.#request<void>(
      "/api/custom-item-approval",
      "POST",
      { personId, pin },
      options.signal,
    );
  }

  collectOrder(...args: CollectArgs): Promise<TillSaleResult>;
  collectOrder(...args: [...CollectArgs, DirectCounter?]): Promise<CounterCollection>;
  collectOrder(
    id: string,
    tender: Tender,
    receiptLanguage: string | undefined,
    expectedEdit: BillEditExpected | null,
    shownInvoice: ShownInvoice,
    options?: DirectCounter,
  ): Promise<CounterCollection> {
    return this.#collectWholeBill(
      id,
      "placed",
      tender,
      {
        expectedEdit,
        receiptLanguage,
        shownInvoice,
      },
      undefined,
      options,
    );
  }

  #collectWholeBill(...args: WholeCollectionArgs): Promise<TillSaleResult>;
  #collectWholeBill(...args: [...WholeCollectionArgs, DirectCounter?]): Promise<CounterCollection>;
  async #collectWholeBill(
    ...args: [...WholeCollectionArgs, DirectCounter?]
  ): Promise<CounterCollection> {
    const [id, status, tender, bill, basket, options] = args;
    const { amount, owed, ...details } = tender;
    const ask: WholeBillTender =
      details.method === "cash"
        ? { ...bill, method: "cash", tendered: amount }
        : { ...bill, ...details, entry: "manual" };
    const result = await this.#payWholeBill(
      id,
      status,
      ask,
      tender.method === "card" && basket === undefined ? amount : undefined,
      basket,
      { ...options, ...(owed === undefined ? {} : { owed }) },
    );
    if (options?.directCounter && result.outcome === "received" && result.invoice === undefined)
      return { payment: result.payment, balance: result.balance };
    if (result.invoice === undefined) throw { code: "bill.payments_received", workingOrderId: id };
    if (result.outcome === "settled") return result.invoice;
    return {
      ...result.invoice,
      ...(options?.directCounter ? { settledBalance: result.balance } : {}),
      ...receivedPayment(result.payment),
      ...(result.payment?.state === "received" ? { slipPaymentId: result.payment.id } : {}),
    };
  }

  async #payWholeBill(
    id: string,
    status: "open" | "placed",
    tender: WholeBillTender,
    manualAmount?: string,
    basket?: CounterPaymentBasket,
    options: {
      onSubmission?: (id: string, checking?: boolean) => void;
      checkSubmissionId?: string;
      closeZero?: true;
      emptyAfterPayment?: true | undefined;
      directCounter?: true;
      owed?: string;
    } = {},
  ): Promise<WholeBillResult> {
    const person = this.#personSource?.() ?? null;
    const {
      lateSend,
      closedZoneId,
      changedDishDiscounts,
      ...basketFields
    }: Partial<CounterPaymentBasket> = basket ?? {};
    // As in the server's fingerprint, the approvals do not make two payments different.
    delete basketFields.closedOrder;
    delete basketFields.customItemApproval;
    delete basketFields.discountApprover;
    const agreed = JSON.stringify([lateSend?.menuIds, lateSend?.stationIds]);
    const answers = answersKey(changedDishDiscounts);
    const key = JSON.stringify([
      status,
      tender.method,
      tender.entry,
      tender.tendered,
      manualAmount,
      tender.addedTip,
      tender.externalRef,
      tender.externalProvider,
      tender.externalMachine,
      tender.otherCardMachineId,
      tender.readerId,
      tender.simulationOutcome,
      tender.receiptLanguage,
      tender.shownInvoice,
      tender.receipt,
      tender.revision,
      basket === undefined ? null : basketFields,
    ]);
    const pending = this.#unansweredWholeBills.get(id);
    const sentDining = pending?.request.dining;
    // Find a bill's Pay names no dining for a placed bill; the table's Pay names the bill's.
    const sameDining =
      sentDining === tender.dining ||
      (status === "placed" && (sentDining === undefined || tender.dining === undefined));
    const matched =
      pending?.person === person &&
      pending.key === key &&
      sameDining &&
      (answers === undefined || pending.answers === answers) &&
      (pending.agreed === agreed ||
        pending.needsZoneAnswer ||
        ("basket" in pending.request && pending.request.basket.closedZoneId !== undefined))
        ? pending
        : undefined;
    const earlier = matched?.request;
    const checkId =
      options.checkSubmissionId ??
      (options.directCounter &&
      tender.entry === "reader" &&
      pending?.person === person &&
      pending.request.entry === "reader" &&
      !pending.needsZoneAnswer
        ? pending.request.submissionId
        : undefined) ??
      (!options.emptyAfterPayment && earlier?.entry === "reader" && !matched?.needsZoneAnswer
        ? earlier.submissionId
        : undefined);
    if (checkId !== undefined) {
      options.onSubmission?.(checkId, true);
      const checked = await this.checkBillReaderPayment(id, checkId);
      if (!checked) return { outcome: "unknown" };
      if (checked.outcome === "pending") return checked;
      if (checked.balance.status === "settled")
        checked.invoice = await this.getFiledTicket(checked.balance.workingOrderId);
      this.dropWholeBill(id, checkId);
      return checked.outcome === "failed" ? { ...checked, noPaymentTaken: true } : checked;
    }
    // A closed-zone refusal can take a new answer. Other tenders repeat their original body.
    let request =
      matched?.needsZoneAnswer && earlier !== undefined && "basket" in earlier
        ? { ...earlier, basket: { ...earlier.basket, lateSend, closedZoneId } }
        : earlier;
    if (request === undefined && basket !== undefined) {
      request = structuredClone({
        ...tender,
        kind: "share",
        shareOf: 1,
        submissionId: crypto.randomUUID(),
        basket,
      });
    }
    if (request === undefined) {
      const balance = await this.getBillBalance(id);
      if (person !== (this.#personSource?.() ?? null)) throw { code: SESSION_PERSON_REFUSAL };
      const settled = balance.status === "settled";
      // Sent when it names a receipt: the box answers what became of the correction, filing nothing.
      // A send of its own that got no answer may be what settled it.
      const replay = settled && (tender.receipt || options.emptyAfterPayment);
      if (settled && !replay && (options.owed === undefined || pending !== undefined))
        return { outcome: "settled", balance, invoice: await this.getFiledTicket(id) };
      if (options.owed !== undefined && balance.status !== status)
        throw { code: "bill.allocation_changed", workingOrderId: id };
      if (balance.status !== status && !replay)
        throw {
          code: status === "placed" ? "working_order.not_placed" : "working_order.not_open",
          workingOrderId: id,
        };
      if (
        balance.payments.some(
          (payment) => payment.state === "pending" && payment.readerChoice !== "replace",
        ) &&
        !(
          options.directCounter &&
          options.owed !== undefined &&
          compareDecimal(decimal(balance.outstanding), decimal("0")) > 0
        )
      )
        throw { code: "order.payment_in_flight", workingOrderId: id };
      if (
        options.owed !== undefined &&
        compareDecimal(decimal(options.owed), decimal(balance.outstanding)) !== 0
      )
        throw { code: "bill.allocation_changed", workingOrderId: id };
      if (
        !options.closeZero &&
        tender.tendered !== undefined &&
        compareDecimal(decimal(tender.tendered), decimal(balance.outstanding)) < 0
      )
        throw { code: "sale.tender_shortfall", workingOrderId: id };
      const zero = options.closeZero || compareDecimal(decimal(balance.total), decimal("0")) === 0;
      // A close names what its screen showed; Pay's 0.00 comes from the balance just read.
      request = {
        ...tender,
        ...(zero && !options.closeZero ? { revision: balance.revision } : {}),
        ...(zero ? { kind: "contribution", amount: "0.00" } : { kind: "share", shareOf: 1 }),
        applied: manualAmount ?? balance.outstanding,
        tip: tender.addedTip ?? "0.00",
        submissionId: crypto.randomUUID(),
      };
    }

    const sent = {
      person,
      key,
      agreed,
      answers: "basket" in request ? answersKey(request.basket.changedDishDiscounts) : undefined,
      replaced: matched === undefined ? pending !== undefined : matched.replaced,
      request,
    };
    options.onSubmission?.(request.submissionId);
    try {
      const result = await this.#request<WholeBillResult>(
        `/api/working-orders/${id}/payments`,
        "POST",
        this.paymentBody(request),
      );
      if (result.outcome === "pending" || result.outcome === "timeout")
        this.#unansweredWholeBills.set(id, sent);
      else this.#unansweredWholeBills.delete(id);
      return result;
    } catch (error) {
      if (error instanceof SyntaxError) {
        this.#unansweredWholeBills.set(id, sent);
        throw new TypeError("The payment response could not be read", { cause: error });
      }
      const refusal = error as { code?: string; status?: number; field?: string };
      const changed = options.owed !== undefined && nothingLeftToPay(error);
      if (changed && sent.replaced) {
        const balance = await this.getBillBalance(id);
        if (balance.status === "settled")
          return { outcome: "settled", balance, invoice: await this.getFiledTicket(id) };
      }
      if (wholeBillSendUnanswered(error)) this.#unansweredWholeBills.set(id, sent);
      else if (basket !== undefined && refusal.code === "service_zone.closed")
        this.#unansweredWholeBills.set(id, { ...sent, needsZoneAnswer: true });
      else if (
        !matched?.needsZoneAnswer &&
        (refusal.code !== "handover.stepping_down" || earlier === undefined)
      )
        this.#unansweredWholeBills.delete(id);
      if (
        basket !== undefined &&
        refusal.code === "management.request_invalid" &&
        refusal.field === "tendered"
      )
        throw { code: "sale.tender_shortfall", workingOrderId: id };
      if (changed) throw { code: "bill.allocation_changed", workingOrderId: id };
      throw error;
    }
  }

  /** `moveDishStation` for a kitchen display's station screen → its device route. */
  deviceMoveDishStation(
    orderId: string,
    body: StationMoveBody,
    options: ReadOptions = {},
  ): Promise<StationMoveAnswer> {
    return this.#request<StationMoveAnswer>(
      `/api/device/working-orders/${orderId}/lines/move-station`,
      "POST",
      body,
      options.signal,
    );
  }

  async #request<T>(
    path: string,
    method: string,
    body?: unknown,
    signal?: AbortSignal,
    {
      headers,
      namesPerson = true,
    }: { headers?: Record<string, string>; namesPerson?: boolean } = {},
  ): Promise<T> {
    const init: RequestInit =
      body === undefined
        ? { method, credentials: "include" }
        : {
            method,
            credentials: "include",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          };
    const person = namesPerson ? (this.#personSource?.() ?? null) : null;
    const mode = this.#openedFor?.onboardingIntent;
    if (headers !== undefined || mode !== undefined)
      init.headers = {
        ...(init.headers as Record<string, string> | undefined),
        ...headers,
        ...(mode && { [VENUE_MODE_HEADER]: mode }),
      };
    const madeHereSource = this.#madeHereSource?.();
    const limit = method === "GET" ? readLimit(signal) : undefined;
    if (limit) init.signal = limit.signal;
    else if (signal !== undefined) init.signal = signal;
    try {
      const res = await this.#fetchFor(person)(this.#baseUrl + path, init);
      if (!res.ok) {
        // The body is untrusted: it may not be JSON, and the literal `null` is valid JSON, so the parsed
        // value is checked for being an object before `.error` is read off it.
        const parsed: unknown = await res.json().catch(() => {
          if (method === "GET") init.signal?.throwIfAborted();
          return undefined;
        });
        const envelope = isRecord(parsed) && isRecord(parsed.error) ? parsed.error : undefined;
        const rawCode = envelope?.code;
        const code = typeof rawCode === "string" ? rawCode : "server.internal";
        const rawParams = envelope?.params;
        const params = isRecord(rawParams) ? rawParams : undefined;
        if (code === "session.venue_changed" && this.#venueChanged !== undefined) {
          this.#venueChanged();
          // The page is reloading: an answer would only have it drawn, or something else sent.
          return new Promise<never>(() => {});
        }
        this.#noticeRefusal(code, person);
        // `params` first, so a `code` or `status` key inside it cannot overwrite the validated ones.
        throw { ...params, code, status: res.status };
      }
      const text = await res.text();
      const answer: unknown = text === "" ? undefined : JSON.parse(text);
      if (
        madeHereSource !== undefined &&
        isRecord(answer) &&
        Array.isArray(answer.madeHere) &&
        answer.madeHere.length > 0
      )
        this.#madeHereListener?.(answer.madeHere as MadeHereItem[], madeHereSource);
      rememberInvoiceEvidence(answer);
      return answer as T;
    } finally {
      limit?.done();
    }
  }
}
