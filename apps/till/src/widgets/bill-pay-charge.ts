import { focusPaymentError } from "./dish-pick-feedback.js";
import { offerReaderChoice } from "./pay-device-sheet.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import { otherCardEntry, otherCardPay } from "./other-card-pay.js";
import {
  billPayConfirmation,
  type BillPayConfirmDetail,
  type PayRequest,
  type PayWay,
} from "./bill-pay-confirmation.js";
import { offersOwnReceipt } from "./pay-own-receipt.js";
import { itemsReceiptWarning } from "./items-pay.js";
import {
  quoteKeyOf,
  type TablePayQuote,
  type TablePayQuoteRequest,
} from "../state/table-pay-quote.js";
import { outsideCardValues } from "./outside-card.js";
import { type SidewaysFoot } from "./sideways-foot.js";
import { type PanelKeysFit } from "./compact-keys.js";
import { recoveryLink } from "./recovery-refusal.js";
import { type PayMessages } from "./bill-pay-messages.js";
import type { PayInvoice } from "./pay-invoice-line.js";
import { ownInvoiceAt, renderOwnReceiptChoice } from "./pay-own-invoice.js";
import { nothing, type TemplateResult } from "lit";
import { compareDecimal, decimal, type Decimal } from "@waitron/shared";
import { type DraftScope } from "@waitron/ui";
import { payScope } from "./bill-pay-scope.js";
import { type SheetView } from "./pay-equipment.js";
import {
  cardWaitingView,
  type DemoReaderStep,
  readerStopPending,
  secondCardQuestion,
  sentCard,
  type ReaderStopControl,
  type SentCard,
  type SimulationOutcome,
} from "./card-waiting.js";
import type { PayChild } from "../till-history-steps.js";
import { payCaptureWarning } from "./bill-payments-list.js";
import { PEOPLE, shareTitle } from "./share-pay.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { firstReadNotice, fieldLoading } from "./first-read-notice.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { AllocationPreview, OutsideCardDetails } from "../api/payments-api.js";
import { cashShort, typedAmount } from "../state/bill-payment.js";
import { amountToPay } from "../state/bill-state.js";
import type { CardEntry, PayChoice, PayMethod } from "../state/bill-payment.js";
import { type ShareRun } from "../state/share-run.js";
import { itemsChoiceOf, paysOnNewBill } from "../state/pay-for-items.js";
import {
  heldForEquipment,
  payRowWantsOpen,
  readyPayReader,
  type FixedReader,
} from "../state/pay-equipment.js";
import { type PayRefusal } from "./pay-refusal.js";
import { cashPay } from "./cash-pay.js";
import { type PaymentDraft } from "./bill-pay-draft.js";
import { type PayFeedback, payFieldErrors } from "./bill-pay-field-errors.js";
import type { Field, Method } from "./bill-pay-refusal-field.js";

export interface ChargeOptions {
  active(): boolean;
  backFromChild(phase: PayChild): boolean;
  beforeManual(): PaymentDraft | undefined;
  cash(): DraftScope<string> | undefined;
  cashFit(): PanelKeysFit;
  cashScreen(): boolean;
  changed(field: Field): void;
  changedDraft(): void;
  demoReader(): DemoReaderStep;
  draft(beforeManual: boolean): PaymentDraft;
  emit(type: string, detail?: unknown): void;
  equipmentRow(cardRequired: boolean): TemplateResult | typeof nothing;
  feedback(): PayFeedback;
  finishScan(): void;
  focusButton(selector: string): Promise<void>;
  held(): TemplateResult | typeof nothing;
  itemsOnScreen(): boolean;
  landscape(): SidewaysFoot;
  manual(): DraftScope<PaymentDraft> | undefined;
  messages(): PayMessages;
  money(amount: string): string;
  noticeList(between: (TemplateResult | typeof nothing)[]): (TemplateResult | typeof nothing)[];
  opening(): boolean;
  owing(): boolean;
  quietAmount(): Decimal | null;
  run(): ShareRun;
  shownRefusal(): PayRefusal | null;
  splitsOnScreen(): boolean;
  warnings(slot: string): TemplateResult;
  amountStep(): "amount" | "amount-review" | null;
  askingSecondCard(): boolean;
  setAskingSecondCard(value: boolean): void;
  cardTip(): string;
  cashTyped(): boolean;
  setCashTyped(value: boolean): void;
  chosenWay(): PayWay;
  externalRef(): string;
  setExternalRef(value: string): void;
  itemsReview(): boolean;
  method(): Method;
  otherCardMachineId(): string | undefined;
  setOtherCardMachineId(value: string | undefined): void;
  outside(): OutsideCardDetails;
  ownReceipt(): boolean | null;
  setOwnReceipt(value: boolean | null): void;
  people(): string;
  picks(): Map<number, number>;
  quietEntry(): boolean;
  scanning(): false | "untracked" | "qr";
  tendered(): string;
  setTendered(value: string): void;
  typedAmountValue(): string;
}

export class BillPayCharge {
  constructor(
    private readonly pay: TillBillPayDialog,
    private readonly opts: ChargeOptions,
  ) {
    this.#otherAmount = new FirstListRead(
      pay,
      () =>
        opts.beforeManual() !== undefined &&
        (pay.preview ?? this.quoteForChoice())?.charged == null,
      { locale: currentLocale },
    );
  }
  readonly #otherAmount: FirstListRead;
  cashPressed = false;
  #keyRead = false;
  #declining = false;
  quoteKey = "";
  #quotedRequest: TablePayQuoteRequest | null = null;
  #lastItemsQuote: TablePayQuote | null = null;
  #quoteTimer?: ReturnType<typeof setTimeout>;
  /** The full invoice sent with the last own receipt, null for a receipt; unset when none was sent. */
  #sentOwnInvoice?: PayInvoice | null;
  sent: SentCard | null = null;
  #replacement?: { request: TablePayQuoteRequest; amount: string };
  #cashDue: string | null = null;
  /** What the bill owed when Cash's amount last followed it. */
  #cashOwed?: string;

  chargeReplacement(amount: string): void {
    const request = this.#quotedRequest;
    if (request?.asked.card?.entry !== "reader" || request.asked.choice.kind !== "whole") return;
    this.#replacement = { request, amount };
    this.updateQuote();
  }

  stopQuotes(): void {
    this.#replacement = undefined;
    clearTimeout(this.#quoteTimer);
    this.quoteKey = "";
    this.#lastItemsQuote = null;
  }

  choice(): PayChoice {
    switch (this.opts.chosenWay()) {
      case "whole":
        return { kind: "whole" };
      case "items":
        return itemsChoiceOf(this.pay.lines, this.opts.picks(), this.pay.itemsInvoice?.invoice);
      case "contribution":
        return { kind: "contribution", amount: typedAmount(this.opts.typedAmountValue())! };
      case "share":
        return { kind: "share", shareOf: Number(this.opts.people().trim()) };
    }
  }

  #request(method = this.opts.method()): PayRequest {
    const choice = this.choice();
    if (method === "cash")
      return { choice, pay: { method: "cash", tendered: typedAmount(this.opts.tendered())! } };
    const tip = this.pay.tipsEnabled ? typedAmount(this.opts.cardTip()) : null;
    const pay: PayMethod = tip === null ? { method: "card" } : { method: "card", addedTip: tip };
    if (!this.keyed(method)) return { choice, pay, card: { entry: "reader" } };
    const ref = this.opts.externalRef().trim();
    return {
      choice,
      pay,
      card: {
        entry: "manual",
        ...(ref === "" ? {} : { externalRef: ref }),
        ...outsideCardValues(this.opts.outside(), this.pay.sumUpConnected),
      },
    };
  }

  keyed(method: Method): boolean {
    return method === "manual" || (!this.pay.handheld && this.pay.cardReader === "none");
  }

  get canKeyCard(): boolean {
    return this.pay.takesManualCard || (!this.pay.handheld && this.pay.cardReader === "none");
  }

  get readerCard(): boolean {
    return this.pay.handheld ? this.pay.takesReaderCard : this.pay.cardReader !== "none";
  }

  get tipsOnCard(): boolean {
    return this.pay.tipsEnabled && (this.readerCard || this.canKeyCard);
  }

  methods(): Method[] {
    return [
      ...(this.pay.takesReaderCard ? (["card"] as const) : []),
      ...(this.pay.takesCash ? (["cash"] as const) : []),
      ...(this.pay.takesManualCard ? (["manual"] as const) : []),
    ];
  }

  canAsk(): boolean {
    if (
      (this.opts.chosenWay() === "whole" ||
        (this.pay.quiet && this.opts.chosenWay() === "contribution")) &&
      !this.opts.owing()
    )
      return false;
    if (
      this.opts.chosenWay() === "share" &&
      this.opts.splitsOnScreen() &&
      !PEOPLE.test(this.opts.people().trim())
    )
      return false;
    return !this.pay.handheld || this.methods().length > 0;
  }

  /** Pay with the device sheet names, when the payment is taken, the reader the sheet shows, and
   * sends no card on the reader while it shows none ready; a till's other Pay names no reader, so
   * the box charges the reader the till holds. */
  get #namesShownReader(): boolean {
    return this.pay.handheld || this.pay.quiet;
  }

  cardOnReader(method: Method): boolean {
    return method === "card" && !this.keyed(method);
  }

  #readyReader(): FixedReader | null {
    return readyPayReader(this.pay.equipment, this.pay.fixedReader);
  }

  /** A locked confirmation resends the original request, its reader included, so no equipment
   * holds it. */
  heldForEquipment(onReader: boolean): boolean {
    if (this.pay.confirmationLocked) return false;
    // A till's card on the reader stays pressable without a ready reader, so that pressing it can
    // open the sheet and say why (`#lacksShownReader`).
    return this.pay.handheld ? heldForEquipment(onReader, this.pay) : this.pay.equipmentBusy;
  }

  #lacksShownReader(onReader: boolean): boolean {
    if (!this.pay.quiet || this.pay.handheld || this.pay.confirmationLocked) return false;
    if (!heldForEquipment(onReader, this.pay)) return false;
    this.opts.emit("bill-pay-reader-missing");
    return true;
  }

  /** Pay's device sheet opens by itself only while Charge waits for a reader; a printer problem
   * marks its button instead. */
  rowWantsOpen(): boolean {
    if (!this.pay.handheld || this.pay.autoPicking) return false;
    if (this.opts.opening()) return offerReaderChoice(this.pay);
    return payRowWantsOpen(this.pay.equipment, this.pay.fixedReader);
  }

  ownErrors(method = this.opts.method()): Map<Field, string> {
    return payFieldErrors(method, {
      way: this.opts.chosenWay(),
      picked: this.opts.picks().size,
      amount: this.opts.typedAmountValue(),
      people: this.opts.people(),
      tendered: this.opts.tendered(),
      cardTip: this.pay.tipsEnabled ? this.opts.cardTip() : "",
    });
  }

  async continue(): Promise<void> {
    if (!this.pay.isConnected || !this.opts.active() || this.pay.busy || !this.canAsk()) return;
    const onReader = this.cardOnReader(this.opts.method());
    if (this.opts.beforeManual() && !this.#manualCard()) return;
    if (this.heldForEquipment(onReader) || this.#lacksShownReader(onReader)) return;
    this.opts.feedback().press("refusal", "late");
    if (this.ownErrors().size > 0) {
      await focusPaymentError(this.opts.feedback(), this.pay.shadowRoot!);
      return;
    }
    if (
      this.opts.method() !== "cash" &&
      !this.pay.confirmationLocked &&
      this.pay.balance?.payments.some(
        (p) => p.method === "card" && p.state === "pending" && !p.readerChoice,
      )
    ) {
      this.opts.setAskingSecondCard(true);
      this.pay.payHistory?.enterPayChild("second-card");
      await this.opts.focusButton("[data-pay-card-ask-take]");
      return;
    }
    this.#send();
  }

  retireSecondCard(): void {
    if (!this.opts.askingSecondCard()) return;
    this.pay.shadowRoot?.querySelector("till-device-sheet")?.hide();
    this.opts.setAskingSecondCard(false);
    this.pay.payHistory?.retirePayChild("second-card");
    if (this.opts.scanning() === "qr") this.opts.finishScan();
  }

  #send(): void {
    const secondReader =
      this.opts.askingSecondCard() && this.opts.splitsOnScreen() && this.opts.method() === "card";
    this.retireSecondCard();
    if (secondReader && this.#lacksShownReader(true)) return;
    this.cashPressed = this.opts.opening() && this.#cashTakes();
    if (
      this.opts.opening() &&
      (!this.opts.quietEntry() || this.cashPressed || this.opts.beforeManual())
    ) {
      const quote = this.openingQuote();
      const manualCard = this.opts.beforeManual() ? this.#manualCard() : undefined;
      if (quote?.preview != null && (!this.opts.beforeManual() || manualCard))
        void this.#take(quote.request.asked, quote.preview, quote, manualCard);
      return;
    }
    this.opts.emit("bill-pay-preview", this.#request());
  }

  /** One press checks and takes the cash shown, unless a newly needed own-receipt question needs
   * the window first. */
  #cashTakes(): boolean {
    const shown = this.opts.cashScreen() ? this.openingQuote()?.preview : null;
    if (shown == null) return false;
    return !(this.ownReceiptAsked(shown) && this.opts.ownReceipt() === null);
  }

  quoteRequest(): TablePayQuoteRequest | null {
    if (this.opts.amountStep() === "amount") return null;
    const standalone = this.opts.beforeManual() !== undefined;
    const reader = this.readerCard;
    const manualTip =
      this.canKeyCard && this.pay.tipsEnabled && typedAmount(this.opts.cardTip()) !== null;
    const itemsWithoutReader = this.opts.itemsOnScreen() && !reader && !standalone && !manualTip;
    const manual =
      standalone || (!reader && this.canKeyCard && (!itemsWithoutReader || !this.pay.takesCash));
    const method = this.opts.cashScreen() ? "cash" : "card";
    const errors = this.ownErrors(method);
    const invalidTip = errors.delete("cardTip");
    const card = method === "card" && (manual || reader) && !invalidTip;
    if (
      !this.pay.quoteContext ||
      // The Cash screen's press waits on its read, so a balance not yet read does not hold it back.
      (method === "cash" ? this.pay.balance !== null && !this.opts.owing() : !this.opts.owing()) ||
      errors.size > 0 ||
      (!card && !this.pay.takesCash) ||
      (this.opts.chosenWay() === "items" && this.pay.itemsBarred !== null)
    )
      return null;
    const asked: PayRequest =
      itemsWithoutReader && method === "card"
        ? { choice: this.choice(), pay: { method: "card" } }
        : standalone || (manual && method === "card")
          ? { ...this.#request("manual"), card: { entry: "manual" } as const }
          : this.#request(method);
    const request: TablePayQuoteRequest = {
      context: this.pay.quoteContext,
      asked,
      card,
      cash: this.pay.takesCash,
    };
    const amount = this.opts.quietAmount();
    if (
      (standalone || method === "cash") &&
      this.opts.ownReceipt() &&
      amount &&
      offersOwnReceipt(this.pay, amount)
    ) {
      const invoice = ownInvoiceAt(this.pay, amount)?.invoice;
      if (invoice?.invoiceType === "F1")
        request.invoice = { invoiceType: "F1", recipient: invoice.recipient };
    }
    return request;
  }

  openingQuote(request = this.quoteRequest()): TablePayQuote | null {
    const quote = this.pay.checkedQuote;
    return quote !== null &&
      request !== null &&
      quote.request === this.#quotedRequest &&
      this.quoteKey === JSON.stringify(request)
      ? quote
      : null;
  }

  receiptQuote(): AllocationPreview | null {
    return this.pay.preview ?? (this.opts.quietEntry() ? null : this.quoteForChoice());
  }

  quoteForChoice(): AllocationPreview | null {
    const quote = this.pay.checkedQuote;
    return quote?.request.context === this.pay.quoteContext &&
      JSON.stringify(quote.request.asked.choice) === JSON.stringify(this.choice())
      ? (quote.preview ?? quote.cash)
      : null;
  }

  /** Before cash is chosen, To pay is the card's figure without its tip. */
  openCash(): void {
    const quote = this.openingQuote();
    this.#cashDue = (quote?.preview ?? quote?.cash)?.applied ?? null;
  }

  /** Brings Cash's amount to the box's figure once `quote` answers, else to what a bill that has moved
   * since now leaves of the choice. For items only the box knows, so its last figure stays. */
  followBill(quote: TablePayQuote | null): void {
    const owed = this.pay.balance?.outstanding;
    // The payment being taken lowers the bill itself, so a balance read meanwhile moves nothing.
    const moved = this.opts.cashScreen() && !this.pay.busy && owed !== this.#cashOwed;
    if (!this.pay.busy) this.#cashOwed = owed;
    const figure = quote?.preview ?? quote?.cash;
    if (figure != null) {
      this.#cashDue = figure.applied;
      return;
    }
    const chosen = this.opts.quietAmount();
    if (!moved || owed === undefined || chosen === null) return;
    const left = amountToPay(owed);
    this.#cashDue = compareDecimal(chosen, decimal(left)) > 0 ? left : chosen;
  }

  updateQuote(): void {
    const picking = this.opts.chosenWay() === "items" && this.opts.picks().size > 0;
    if (!picking || this.#lastItemsQuote?.request.context !== this.pay.quoteContext)
      this.#lastItemsQuote = null;
    if (this.pay.busy || !this.opts.opening()) {
      this.#replacement = undefined;
      return;
    }
    const request = this.quoteRequest();
    const quote = this.openingQuote(request);
    if (picking && quote !== null) {
      if (quote.preview !== null || quote.cash !== null) this.#lastItemsQuote = quote;
      else if (this.opts.itemsReview() && quote.refusal !== null) this.#lastItemsQuote = null;
    }
    const key = quoteKeyOf(request);
    const replacement = this.#replacement;
    if (replacement && (quote || this.quoteKey !== key)) {
      this.#replacement = undefined;
      if (quote?.request === replacement.request && quote.preview?.charged === replacement.amount)
        void this.continue();
    }
    if (this.quoteKey === key) return;
    clearTimeout(this.#quoteTimer);
    const wait = (this.opts.cashScreen() ? this.#keyRead : this.quoteKey !== "") ? 150 : 0;
    this.#keyRead = false;
    this.quoteKey = key;
    this.#quotedRequest = request;
    if (request !== null)
      this.#quoteTimer = setTimeout(() => {
        if (this.pay.busy) this.quoteKey = "";
        else this.opts.emit("bill-pay-quote", request);
      }, wait);
  }

  secondCard() {
    return secondCardQuestion(
      this.pay.busy,
      () => this.opts.backFromChild("second-card"),
      () => {
        if (
          this.pay.isConnected &&
          this.opts.active() &&
          !this.pay.busy &&
          this.opts.askingSecondCard()
        )
          this.#send();
      },
      this.pay.boxOffline,
    );
  }

  stopControl(): ReaderStopControl | undefined {
    return this.pay.readerStop === null
      ? undefined
      : {
          status: this.pay.readerStop,
          refusal: this.pay.readerStopRefusal ?? undefined,
          request: () => this.pay.dispatchEvent(new CustomEvent("bill-pay-stop")),
        };
  }

  cardWaiting(): TemplateResult | null {
    if (
      !this.pay.busy ||
      !this.pay.readerPaymentInFlight ||
      this.pay.confirmationLocked ||
      this.sent === null ||
      this.pay.showsRefundAcknowledgment ||
      this.opts.scanning()
    )
      return null;
    const guest =
      this.opts.chosenWay() === "share"
        ? shareTitle(this.opts.run(), Number(this.opts.people()))
        : "";
    return cardWaitingView(this.sent, {
      checking: this.pay.checkingReader,
      heading: t(`bill_pay.way_${this.opts.chosenWay()}`),
      subtitle: [this.pay.billName, guest].filter(Boolean).join(" · "),
      notice: this.pay.notice,
      stop: this.stopControl(),
      credited: this.pay.credited,
    });
  }

  #manualCard(): Extract<CardEntry, { entry: "manual" }> | undefined {
    const entry = otherCardEntry(
      this.pay.otherCardMachines,
      this.opts.otherCardMachineId(),
      this.opts.externalRef(),
      this.pay.sumUpConnected,
    );
    return entry && { entry: "manual", ...entry };
  }

  async #take(
    asked: PayRequest,
    preview: AllocationPreview,
    quote?: TablePayQuote,
    manualCard?: BillPayConfirmDetail["manualCard"],
    simulationOutcome?: SimulationOutcome,
  ): Promise<void> {
    if (!this.pay.isConnected || !this.opts.active() || this.pay.busy) return;
    const onReader = asked.card?.entry === "reader";
    if (this.heldForEquipment(onReader) || this.#lacksShownReader(onReader)) return;
    if (
      this.opts.beforeManual() &&
      this.ownReceiptAsked(preview) &&
      this.opts.ownReceipt() === null
    )
      return;
    if (
      onReader &&
      this.pay.cardReader === "simulator" &&
      !this.pay.confirmationLocked &&
      simulationOutcome === undefined
    ) {
      const guest =
        this.opts.chosenWay() === "share"
          ? shareTitle(this.opts.run(), Number(this.opts.people()))
          : "";
      this.opts.demoReader().show({
        heading: t(`bill_pay.way_${this.opts.chosenWay()}`),
        subtitle: [this.pay.billName, guest].filter(Boolean).join(" · "),
        amount: preview.charged!,
        returnFocus: "[data-quiet-pay-card], [data-pay-confirm]",
        choose: (outcome) => {
          if (this.pay.cardReader === "simulator" && !this.pay.confirmationLocked)
            void this.#take(asked, preview, quote, manualCard, outcome);
        },
      });
      return;
    }
    this.opts.feedback().dismiss("refusal");
    const reader =
      this.#namesShownReader && onReader && !this.pay.confirmationLocked
        ? this.#readyReader()
        : null;
    this.sent =
      reader && simulationOutcome === undefined ? sentCard(reader, preview.charged!) : null;
    const ownReceipt = this.ownReceiptAsked(preview) && this.opts.ownReceipt() === true;
    const own = ownInvoiceAt(this.pay, preview.applied);
    const ownLine = own === null ? this.pay.savedInvoice : own.line;
    if (!this.pay.confirmationLocked) this.#sentOwnInvoice = ownReceipt ? ownLine : undefined;
    this.opts
      .run()
      .sending(
        asked.choice.kind === "share" ? asked.choice.shareOf : null,
        preview.applied,
        asked.pay.method,
        preview.tip,
        this.pay.confirmationLocked ? null : ownReceipt,
        this.#sentOwnInvoice ?? null,
      );
    this.opts.emit("bill-pay-confirm", {
      ...(simulationOutcome === undefined ? {} : { simulationOutcome }),
      ...(quote === undefined ? {} : { quote }),
      ...(manualCard === undefined ? {} : { manualCard }),
      ...(reader?.id === undefined ? {} : { readerId: reader.id }),
      ...(ownReceipt ? { ownReceipt: true as const } : {}),
      ...(ownReceipt && own?.invoice ? { invoice: own.invoice } : {}),
    } satisfies BillPayConfirmDetail);
  }

  ownReceiptAsked(preview: AllocationPreview): boolean {
    return (
      offersOwnReceipt(this.pay, preview.applied) &&
      !paysOnNewBill(preview) &&
      (this.pay.asked?.choice.kind ?? this.choice().kind) !== "whole"
    );
  }

  cashPay(): TemplateResult {
    const quote = this.openingQuote();
    const short = cashShort(quote?.refusal);
    const failed = quote !== null && quote.preview === null && !short;
    const ready =
      (quote !== null || this.ownErrors().has("tendered")) &&
      this.pay.takesCash &&
      !this.heldForEquipment(false);
    const errors = this.opts.messages().fieldErrors(new Map());
    const read = (value: string, typed: boolean) => {
      if (
        !this.pay.isConnected ||
        !this.opts.active() ||
        this.pay.busy ||
        (value === this.opts.tendered() && typed === this.opts.cashTyped() && !failed)
      )
        return;
      if (failed) this.quoteKey = "";
      this.opts.setTendered(value);
      this.opts.setCashTyped(typed);
      this.opts.cash()?.changed();
      this.#keyRead = typed;
      // A changed request drops the read still out; the same request keeps it.
      if (this.quoteKey !== quoteKeyOf(this.quoteRequest())) this.opts.emit("bill-pay-quote-stale");
      this.opts.feedback().dismiss("refusal");
      this.opts.changedDraft();
      this.opts.changed("tendered");
    };
    const shown = {
      refusal: this.opts.messages().cash(),
      warnings: this.opts.warnings("message"),
      notices: this.opts.noticeList([
        this.opts.held(),
        quote?.preview ? itemsReceiptWarning(quote.preview, this.pay) : nothing,
      ]),
    };
    return cashPay({
      billName: this.pay.billName,
      due: this.#cashDue ?? this.opts.quietAmount(),
      tendered: this.opts.tendered(),
      typed: this.opts.cashTyped(),
      change: quote?.preview?.change ?? null,
      error: errors.get("tendered") ?? "",
      short,
      feedback: this.opts.feedback(),
      root: this.pay.renderRoot,
      ...shown,
      compactKeys: this.opts.cashFit().compactKeys,
      crowded: this.opts.cashFit().crowded,
      recovery: recoveryLink(this.opts.shownRefusal()),
      busy: this.pay.busy,
      ready: ready && !this.pay.boxOffline,
      back: () => this.opts.backFromChild("cash"),
      choose: (amount) => read(amount, false),
      type: (value) => read(value, true),
      proceed: () => void this.continue(),
    });
  }

  failedQuotePanel(quote: TablePayQuote | null) {
    if (quote?.refusal?.code !== "unread" || quote.refusal !== this.opts.shownRefusal())
      return null;
    return firstReadNotice(
      quote.refusal.unreachable ? "box-unreachable" : { failed: "bill_pay.balance_unavailable" },
      () => {
        if (this.openingQuote() !== quote || this.pay.busy) return;
        return this.pay.retryQuote?.(quote.request);
      },
      true,
    );
  }

  otherCardPay(): TemplateResult {
    const quote = this.openingQuote();
    const preview = quote?.preview ?? this.pay.preview;
    const shown = preview ?? this.quoteForChoice();
    const refused = this.opts.shownRefusal()?.field === "otherCardMachineId";
    const receiptIncomplete =
      preview !== null && this.ownReceiptAsked(preview) && this.opts.ownReceipt() === null;
    const failure = shown?.charged == null ? this.failedQuotePanel(quote) : null;
    return otherCardPay({
      billName: this.pay.billName,
      loading: failure ?? fieldLoading(this.#otherAmount.view),
      amount: shown?.charged == null ? "" : this.opts.money(shown.charged),
      breakdown:
        shown && shown.tip !== "0.00"
          ? fill(t("bill_pay.quiet_breakdown"), {
              amount: this.opts.money(shown.applied),
              tip: this.opts.money(shown.tip),
            })
          : "",
      machines: this.pay.otherCardMachines,
      machineId: this.opts.otherCardMachineId(),
      sumUpConnected: this.pay.sumUpConnected,
      reference: this.opts.externalRef(),
      refused,
      manualCardRefused: this.pay.refusal?.manualCard === true,
      feedback:
        refused || failure
          ? ""
          : this.opts.messages().bottom() ||
            (receiptIncomplete ? codeMessage("bill.allocation_changed") : ""),
      recovery: recoveryLink(this.opts.shownRefusal()),
      notice: this.pay.notice,
      capture: payCaptureWarning(
        this.pay.itemCapture ?? this.pay.balance?.captureWarning,
        "message",
      ),
      busy: this.pay.busy,
      ready: !this.pay.boxOffline && preview !== null && !receiptIncomplete,
      missingMachine: this.#manualCard() === undefined,
      checks: this.opts.feedback(),
      row: this.opts.landscape().matches,
      back: () => this.opts.backFromChild("other-card"),
      decline: () => {
        if (this.pay.busy || this.#declining) return;
        this.opts.manual()?.commit(this.opts.draft(false));
        // Going Back takes time, and a second press meanwhile would go back a second step.
        this.#declining = this.opts.backFromChild("other-card");
        if (this.#declining)
          addEventListener("popstate", () => (this.#declining = false), { once: true });
      },
      record: () => void this.continue(),
      choose: (id) => {
        this.opts.setOtherCardMachineId(id);
        this.opts.feedback().dismiss("refusal");
        this.opts.changedDraft();
      },
      type: (reference) => {
        this.opts.setExternalRef(reference);
        this.opts.changedDraft();
      },
    });
  }

  scope(): string {
    return payScope({
      way: this.opts.chosenWay(),
      balance: this.pay.balance,
      asked: this.pay.asked,
      preview: this.pay.preview,
      lines: this.pay.lines,
      picks: this.opts.picks(),
      amount: this.opts.typedAmountValue(),
      people: this.opts.people(),
      money: (value) => this.opts.money(value),
    });
  }

  ownReceiptChoice(applied: string, receiptLanguage: string | null) {
    return renderOwnReceiptChoice(
      this.pay,
      {
        answer: this.opts.ownReceipt(),
        applied,
        receiptLanguage,
      },
      (separate) => {
        if (!this.pay.isConnected || !this.opts.active() || this.pay.busy) return false;
        this.opts.setOwnReceipt(separate);
        this.opts.changedDraft();
        return true;
      },
      (name, receiptAllowed) => this.opts.emit(name, { receiptAllowed }),
    );
  }

  confirmStep(asked: PayRequest, preview: AllocationPreview): SheetView {
    const cash = asked.pay.method === "cash" ? asked.pay : null;
    const ownReceiptAsked = this.ownReceiptAsked(preview);
    const onReader = asked.card?.entry === "reader";
    const reader = this.pay.handheld && onReader ? this.#readyReader() : null;
    const waitsForCard =
      onReader && !this.pay.checkingReader && this.pay.cardReader !== "simulator";
    const balance = this.pay.balance;
    const hideDue =
      (asked.choice.kind === "whole" || asked.choice.kind === "share") &&
      (this.pay.cashUnanswered ||
        (balance !== null &&
          compareDecimal(decimal(balance.received), decimal(balance.total)) >= 0));
    return billPayConfirmation({ ...asked, machineName: this.pay.sentMachineName }, preview, cash, {
      scope: hideDue
        ? null
        : ownReceiptAsked && asked.choice.kind === "contribution"
          ? t("bill_pay.scope_contribution_empty")
          : this.scope(),
      warning: itemsReceiptWarning(preview, this.pay),
      equipment: this.pay.cashUnanswered ? nothing : this.opts.equipmentRow(onReader),
      receipt: ownReceiptAsked ? this.ownReceiptChoice(preview.applied, null) : nothing,
      recovery: recoveryLink(this.opts.shownRefusal()),
      bottom: this.opts.messages().confirmation(onReader && this.opts.chosenWay() === "items"),
      readerName: reader?.name,
      collecting: this.pay.busy && waitsForCard && !readerStopPending(this.pay.readerStop),
      showTip: this.pay.tipsEnabled && cash === null,
      busy: this.pay.busy,
      disabled:
        this.pay.busy ||
        (this.pay.boxOffline && !this.pay.confirmationLocked) ||
        this.heldForEquipment(onReader) ||
        (ownReceiptAsked && !this.pay.confirmationLocked && this.pay.delivery.blocked),
      returnToCollection: this.pay.confirmationLocked ? this.pay.returnToCollection : undefined,
      confirmationLocked: this.pay.confirmationLocked,
      declined: this.opts.shownRefusal()?.code === "declined",
      back: () => this.opts.backFromChild("confirm"),
      take: () => {
        const take = () => void this.#take(asked, preview);
        if (ownReceiptAsked && !this.pay.confirmationLocked) this.pay.delivery.proceed(this, take);
        else take();
      },
    });
  }

  get lastItemsQuote() {
    return this.#lastItemsQuote;
  }
  get sentOwnInvoice() {
    return this.#sentOwnInvoice;
  }
}
