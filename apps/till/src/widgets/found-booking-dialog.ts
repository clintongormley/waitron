import { waitingAmount, type PaymentFloor } from "./booking-payment-choice.js";
import { readApprovers } from "./give-back-steps.js";
import { bookingDialogStyles } from "./found-booking-dialog-styles.js";
import { BookingCancel, cancelButton, needsSettlement } from "./booking-cancel.js";
import { deliveryChoice } from "@waitron/ui/src/components/wt-delivery-choice.js";
import { deliveryEmailError } from "./delivery-email-error.js";
import { renderPayInvoiceLine } from "./pay-invoice-line.js";
import "./invoice-details-screen.js";
import type { InvoiceRecipientDetail } from "./invoice-details-screen.js";
import "./paid-screen.js";
import { paymentStatusText } from "@waitron/ui/src/bill-money/part-paid.js";
import { paidPayment } from "../state/paid-payment.js";
import { takenOnReaderText } from "./payment-taken.js";
import { needsReceiptChoice } from "./pay-delivery.js";
import {
  DemoReaderStep,
  type SimulationOutcome,
  cardWaitingStyles,
  cardWaitingView,
  sentCard,
  type SentCard,
} from "./card-waiting.js";
import { requestBillReaderStop, type BillReaderStop } from "../state/bill-reader-stop.js";
import {
  offerReaderChoice,
  renderDeviceSheet,
  type PayDeviceSheetInputs,
} from "./pay-device-sheet.js";
import {
  payPrinterOf,
  payReaderOf,
  readyPayReader,
  readerNotShown,
} from "../state/pay-equipment.js";
import { stoppedOnReader } from "../till-app-helpers.js";
import { bookingDeliveryStatus, type PaidAdvance } from "./found-booking-dialog-delivery.js";
import { DELIVERY_REREAD_MS } from "../screens/ticket-delivery.js";
import { cardDeclineReason } from "./tender-pay-card.js";
import { refusalText } from "./pay-refusal.js";
import { cardRefusal, typedMoney } from "../state/bill-payment.js";
import { amountPay, amountPayStyles } from "./amount-pay.js";
import { AmountFeedback } from "./till-amount-entry.js";
import { quietPay, quietPayStyles, quietTenderActions } from "./quiet-pay.js";
import { isValidEmail, formatMoney, formatWeekdayDate, MAX_GUEST_COUNT } from "@waitron/shared";
import {
  baseStyles,
  detailListStyles,
  detailRow,
  draftScopeFor,
  EMPTY_REQUIRED,
  FormFeedback,
  MediaQueryController,
  saveActionState,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import * as bookingText from "@waitron/ui/src/booking-payment-line.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-count-row.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import { LitElement, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { wholeBillSendUnanswered, isNetworkFailure, type TillApi } from "../api/client.js";
import {
  NO_TABLE,
  type Draft,
  draftOf,
  changeOf,
  sameDraft,
} from "./found-booking-dialog-draft.js";
import type { FoundBooking } from "../api/find-bill-types.js";
import { refusalOf } from "../state/bill-payment.js";
import { codeMessage } from "../i18n/codes.js";
import { hoursText } from "@waitron/workforce/hours-strings";
import { countText, currentLocale, t } from "../i18n/t.js";
import { asRefusal, limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import { APPROVER_REFUSALS } from "../state/late-send.js";
import { PHONE_WIDTH } from "./chooser-styles.js";
import { decreaseLabel, increaseLabel } from "./count-row.js";
import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";
import { ignoreEarlyPress } from "./reason-steps.js";
import {
  approverRefusal,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "./supervisor-override-dialog.js";
import { trackDialog } from "./track-dialog.js";

type Write = (override?: OverrideConfirmDetail) => ReturnType<TillApi["cancelBooking"]>;

/** The refusals after which the results may be out of date. `server.internal` also stands for no
 * answer, when the box may have saved the change. */
const RESULTS_CHANGED = new Set([
  "booking.invalid_transition",
  "booking.not_found",
  "booking.payments_changed",
  "bill.refund_confirmed",
  "server.internal",
  "service_zone.not_allowed",
]);

/** A booking found by Find a bill, to read, change or cancel. `found-booking-close` says whether
 * the results it was opened from may be out of date. */
@customElement("till-found-booking-dialog")
export class TillFoundBookingDialog extends LitElement {
  @property({ attribute: false }) floor?: PaymentFloor;
  static override styles = [
    baseStyles,
    amountPayStyles,
    quietPayStyles,
    BookingCancel.styles,
    cardWaitingStyles,
    detailListStyles,
    bookingText.paymentLineStyles,
    bookingText.alsoBookedStyles,
    firstReadNoticeStyles,
    FirstListRead.styles,
    bookingDialogStyles,
  ];

  @property({ attribute: false }) api!: TillApi;
  @property({ attribute: false }) devices?: PayDeviceSheetInputs & {
    active(id?: string): void;
    equipmentBusy?: boolean;
    withBookingReader?<T>(run: () => Promise<T>): Promise<T>;
    fullInvoices?: boolean;
    canTake?: boolean;
    canManage?: boolean;
    paymentSlip?(
      id: string,
      paymentId: string,
    ): import("./pay-equipment.js").PaymentSlipAction | undefined;
  };
  @state() private cancelStep?: BookingCancel;
  @state() private payStep?: "amount" | "review";
  @state() private amount = "";
  @state() private waiting?: { card: SentCard; stop: BillReaderStop };
  @state() private paid?: PaidAdvance;
  @state() private recipient?: InvoiceRecipientDetail["recipient"];
  @state() private editingInvoice = false;
  @state() private byEmail = false;
  @state() private email = "";
  @state() private invalidEmail = false;
  @state() private retry = false;
  readonly #demoReader = new DemoReaderStep(this);
  readonly #amountFeedback = new AmountFeedback(this);
  @property() bookingId = "";
  @property() timeZone!: string;

  @state() private found?: Awaited<ReturnType<TillApi["getBooking"]>>;
  @state() private readError?: FailedReadView;
  @state() private tableError?: FailedReadView;
  @state() private tables: { value: string; label: string }[] = [];
  /** Set while Change booking is shown. */
  @state() private draft?: Draft;
  @state() private busy = false;
  @state() private refusal = "";
  /** The box has said, by a read or a refusal, that this booking can no longer be changed. */
  @state() private closed = false;
  @state() private approval?: {
    authorizers?: Awaited<ReturnType<TillApi["listApprovers"]>>;
    write: Write;
    reason: string;
    error: ApproverRefusal | null;
  };
  readonly #feedback = new FormFeedback(this);
  #changed = false;
  #scope?: DraftScope<Draft>;
  #leave?: LeaveCoordinator;
  readonly #phone = new MediaQueryController(this, PHONE_WIDTH);
  readonly #loading = new FirstListRead(
    this,
    () => !!this.cancelStep?.loading || (!this.found && !this.readError && !this.refusal),
    { locale: currentLocale },
  );

  override firstUpdated(): void {
    void this.#read();
  }

  override updated(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("payStep") || changed.has("paid"))
      this.devices?.active(this.payStep === "review" && !this.paid ? this.bookingId : undefined);
  }

  override disconnectedCallback(): void {
    if (this.payStep === "review") this.devices?.active();
    this.#endDraft();
    super.disconnectedCallback();
  }

  async #refresh() {
    this.found = await this.api.getBooking(this.bookingId);
    if (this.found.booking.status !== "booked") this.closed = this.#changed = true;
  }

  async #read(): Promise<void> {
    this.readError = undefined;
    try {
      await this.#refresh();
    } catch (error) {
      const code = asRefusal(error)?.refused;
      if (this.found) return;
      if (code === "booking.not_found" || code === "service_zone.not_allowed") this.#refuse(code);
      else this.readError = failedTillRead(error, "found_booking.load_failed");
    }
  }

  #refuse(code: string, error?: unknown): void {
    if (RESULTS_CHANGED.has(code)) this.#changed = true;
    this.refusal = codeMessage(code, undefined, error ? refusalOf(error) : undefined);
  }

  #close(): void {
    this.dispatchEvent(
      new CustomEvent("found-booking-close", {
        detail: { changed: this.#changed },
        bubbles: true,
        composed: true,
      }),
    );
  }

  async #startChange(booking: FoundBooking): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.refusal = "";
    try {
      const tables = (await this.api.getTablesState()).map(({ id, label }) => ({
        value: id,
        label,
      }));
      if (!this.isConnected) return;
      const { tableId, tableName } = booking;
      if (tableId !== null && !tables.some(({ value }) => value === tableId))
        tables.unshift({ value: tableId, label: tableName ?? "" });
      this.tables = [{ value: NO_TABLE, label: t("department_transfer.no_table") }, ...tables];
      this.tableError = undefined;
      this.#feedback.reset();
      this.draft = draftOf(booking);
      const { coordinator, scope } = draftScopeFor<Draft>(this, {
        id: this,
        current: () => this.draft!,
        snapshot: (draft) => ({ ...draft }),
        equal: sameDraft,
        restore: (draft) => (this.draft = draft),
      });
      this.#leave = coordinator;
      this.#scope = scope;
      scope.commit(this.draft);
    } catch (error) {
      this.tableError = failedTillRead(error, "floor.read_failed");
    } finally {
      this.busy = false;
    }
  }

  #edit(patch: Partial<Draft>): void {
    if (this.busy) return;
    this.draft = { ...this.draft!, ...patch };
    this.refusal = "";
    this.#scope?.changed();
  }

  #endDraft(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.draft = undefined;
  }

  readonly #mayLeave = async (reason: LeaveReason): Promise<boolean> => {
    if (this.busy) return false;
    if (this.#demoReader.open) {
      this.#demoReader.cancel();
      return false;
    }
    if (!this.#leave) return true;
    const answer = await this.#leave.request({ scopes: [this], reason, proceed() {} });
    return answer === "proceeded";
  };

  async #back(): Promise<void> {
    if (!(await this.#mayLeave("navigation"))) return;
    this.refusal = "";
    this.#endDraft();
  }

  async #send(
    reason: string,
    write: Write,
    override?: OverrideConfirmDetail,
    settlement?: Parameters<TillApi["listApprovers"]>[0],
  ): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.refusal = "";
    try {
      const charging = this.payStep === "review";
      const result = await write(override);
      if (charging || !this.isConnected) return;
      this.#changed = true;
      if (this.cancelStep?.pending) {
        this.refusal = this.cancelStep.refusal;
        this.approval = undefined;
        if (this.cancelStep.unanswered) return this.cancelStep.focus("[data-booking-check]");
        await this.#refresh();
        const booking = this.found!.booking;
        this.cancelStep =
          !this.closed && needsSettlement(booking) ? new BookingCancel(booking, this) : undefined;
        this.cancelStep?.focus("[data-booking-keep]");
        return;
      }
      if (this.cancelStep?.refusal) {
        this.approval = undefined;
        this.refusal = this.cancelStep.refusal;
        if (!this.cancelStep.done) return;
      }
      if (result?.receiptFailed) {
        (this.cancelStep ??= new BookingCancel(this.found!.booking, this)).finish();
        this.refusal = t("paid.receipt_failed");
      }
      if (this.cancelStep?.done) {
        this.approval = undefined;
        await this.updateComplete;
        this.renderRoot.querySelector<HTMLElement>("[data-outcome]")?.focus();
        return;
      }
      this.#endDraft();
      this.#close();
    } catch (error) {
      if (!this.isConnected) return;
      const code = asRefusal(error)?.refused ?? "server.internal";
      const unapproved = code === "authorization.not_permitted";
      if (override && (unapproved || APPROVER_REFUSALS.has(code))) {
        this.approval = {
          ...this.approval,
          write,
          reason,
          error: approverRefusal(error, override.personId),
        };
        return;
      }
      if (unapproved) {
        const authorizers = settlement
          ? await readApprovers(this.api, settlement).catch(() => null)
          : this.found!.authorizers;
        if (!authorizers) return this.#refuse("server.internal");
        if (authorizers.length) {
          this.approval = { write, reason, authorizers, error: null };
          return;
        }
      }
      this.approval = undefined;
      if (code === "drawer.assignment_changed" && this.cancelStep)
        return this.cancelStep.refund(true);
      const over = code === "booking.invalid_transition";
      if (over || code === "booking.payments_changed" || code === "bill.refund_confirmed") {
        this.cancelStep = undefined;
        await this.#read();
      }
      if (over) this.closed = true;
      if (this.closed) this.#endDraft();
      this.#refuse(code, error);
      if (isNetworkFailure(error))
        this.refusal = t(this.cancelStep?.lostReply ?? "deferred_close.unanswered");
    } finally {
      this.busy = false;
    }
  }

  #canAssign(booking: FoundBooking, amount: string) {
    return (
      booking.paymentDay &&
      amount !== "" &&
      ["booked", "seated", "completed"].includes(booking.status)
    );
  }

  #clearDocument() {
    this.recipient = undefined;
    this.email = "";
    this.byEmail = false;
  }

  async #check({ billId, submissionId }: NonNullable<FoundBooking["pendingReaderPayment"]>) {
    if (this.busy) return;
    this.busy = true;
    this.refusal = "";
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const checked = await this.api.checkBillReaderPayment(billId, submissionId, {
        signal: limit.signal,
      });
      if (checked?.outcome === "received") this.#clearDocument();
      this.#changed = true;
      await this.#refresh();
      if (checked?.outcome === "declined" || checked?.outcome === "failed")
        this.refusal = refusalText(cardRefusal(checked.outcome, false));
    } catch (error) {
      this.#refuse(asRefusal(error)?.refused ?? "server.internal");
      if (isNetworkFailure(error)) this.refusal = t("deferred_close.unanswered");
    } finally {
      limit.done();
      this.busy = false;
    }
  }

  #facts(booking: FoundBooking) {
    const amount = waitingAmount(booking);
    const pending = booking.pendingReaderPayment;
    const row = (label: string, value: string | number | null) =>
      value === null || value === "" ? nothing : detailRow(label, value);
    return html`<dl class="details">
        ${row(t("floor.rename_label"), booking.contactName)}
        ${row(t("visit.phone"), booking.contactPhone)}
        ${row(t("found_booking.date"), formatWeekdayDate(booking.bookingDate, currentLocale()))}
        ${row(t("found_booking.time"), booking.bookingTime.slice(0, 5))}
        ${row(t("seat.guest_count"), booking.partySize)}
        ${row(t("found_booking.table"), booking.tableName)}
        ${row(t("found_booking.notes"), booking.notes)}
      </dl>
      ${bookingText.paymentLines(booking.payments, currentLocale())}
      ${
        this.#canAssign(booking, amount)
          ? html`<till-booking-payment-choice
              @booking-payments-changed=${() => {
                this.#refuse("booking.payments_changed");
                this.found = undefined;
                void this.#read();
              }}
              .api=${this.api}
              .booking=${booking}
              .floor=${this.floor}
              .bookingId=${booking.id}
              .amount=${amount}
              .disabled=${this.busy}
            ></till-booking-payment-choice>`
          : nothing
      }
      ${
        pending
          ? html`${bookingText.pendingCardLine(pending.amount, pending.createdAt, currentLocale(), this.timeZone)}
              <strong>${t("bill_pay.state_pending")}</strong>
              <wt-menu-row
                action
                .label=${t("bill_pay.recheck")}
                .busy=${this.busy}
                .disabled=${this.busy}
                @click=${() => void this.#check(pending)}
              >
                <wt-icon slot="leading" name="menu-retry" size="lg" aria-hidden="true"></wt-icon>
              </wt-menu-row>`
          : !this.closed &&
              this.devices?.canTake !== false &&
              this.devices?.capabilities.includes("integrated-card-payment") &&
              (readyPayReader(this.devices.equipment, this.devices.fixedReader) ||
                offerReaderChoice({ ...this.devices, takesReaderCard: true }))
            ? html`<wt-menu-row
                action
                chevron
                .label=${t("found_booking.take_card")}
                .disabled=${this.busy}
                @click=${() => {
                  this.refusal = "";
                  this.invalidEmail = this.editingInvoice = this.retry = false;
                  this.#amountFeedback.attempted = false;
                  this.payStep = "amount";
                }}
              >
                <wt-icon slot="leading" name="pay-card" size="lg" aria-hidden="true"></wt-icon>
              </wt-menu-row>`
            : nothing
      }`;
  }

  #printer() {
    const devices = this.devices!;
    const printer = payPrinterOf(devices.equipment);
    return (printer.kind === "ready" || printer.kind === "switched_off") &&
      devices.capabilities.includes("print-receipt")
      ? printer
      : undefined;
  }

  #document(billName: string) {
    const recipient = this.recipient;
    const printer = this.#printer();
    const email = !printer || (!!recipient && this.byEmail);
    const line = recipient
      ? {
          name: recipient.legalName,
          delivery: null,
          receiptAllowed: true,
        }
      : null;
    return html`<div
      class="receipt-way"
      @pay-choose-invoice=${() => (this.editingInvoice = true)}
      @pay-receipt-instead=${() => (this.recipient = undefined)}
    >
      ${renderPayInvoiceLine(!!this.devices?.fullInvoices, this.busy, line, null)}
      ${
        this.found?.emailAvailable &&
        (recipient ||
          needsReceiptChoice(
            this.devices!.capabilities.includes("print-receipt"),
            this.devices!.equipment,
          ))
          ? deliveryChoice({
              labels: recipient
                ? {
                    sendHeading: t("invoice.send_heading"),
                    sendPrint: t("payment.print_invoice"),
                    sendEmail: t("payment.email_invoice"),
                    email: t("payment.invoice_address"),
                  }
                : {
                    sendHeading: t("document.receipt"),
                    sendPrint: t("action.print_receipt"),
                    sendEmail: t("payment.email_receipt"),
                    email: t("payment.receipt_address"),
                  },
              medium: email ? "email" : "print",
              showWays: !!printer,
              email: this.email,
              emailError: this.invalidEmail ? deliveryEmailError(this.email) : "",
              onWay: ({ detail }) => {
                this.byEmail = detail.value === "email";
                this.invalidEmail = false;
              },
              onEmail: ({ detail }) => {
                this.email = detail.value;
                this.invalidEmail &&= !isValidEmail(this.email.trim());
              },
            })
          : nothing
      }
      ${
        this.editingInvoice
          ? html`<till-invoice-details-screen
              .billName=${billName}
              .backLabel=${t("action.pay")}
              .deliveryOnPay=${true}
              .savedRecipient=${recipient}
              .lookupAddress=${this.api.addressLookup.bind(this.api)}
              @invoice-recipient-confirm=${({ detail }: CustomEvent<InvoiceRecipientDetail>) => {
                this.recipient = detail.recipient;
                this.editingInvoice = false;
              }}
              @invoice-recipient-cancel=${() => (this.editingInvoice = false)}
            ></till-invoice-details-screen>`
          : nothing
      }
    </div>`;
  }

  #charge(billName: string, simulationOutcome?: SimulationOutcome) {
    if (this.devices?.equipmentBusy) return;
    const devices = this.devices!;
    const reader = readyPayReader(devices.equipment, devices.fixedReader);
    const printer = this.#printer();
    if (!reader) {
      this.refusal = devices.readerReason ?? readerNotShown(false);
      return;
    }
    const delivery =
      printer && (!this.recipient || !this.byEmail)
        ? { medium: "print" as const, printerId: printer.id }
        : { medium: "email" as const, recipient: this.email.trim() };
    if (delivery.medium === "email" && !this.found?.emailAvailable) {
      this.refusal = t("give_back.corrective_email_unavailable");
      return;
    }
    if (delivery.medium === "email" && !isValidEmail(delivery.recipient)) {
      this.invalidEmail = true;
      return;
    }
    const recipient = this.recipient;
    const submissionId = crypto.randomUUID();
    const amount = typedMoney(this.amount)!;
    if (!reader.id && !simulationOutcome) {
      this.#demoReader.show({
        heading: t("action.pay"),
        subtitle: billName,
        amount,
        returnFocus: "[data-quiet-pay-card]",
        choose: (outcome) => {
          if (this.devices?.fixedReader && this.payStep === "review")
            this.#charge(billName, outcome);
        },
      });
      return;
    }
    const hardware = payReaderOf(devices.equipment);
    const reason = t("found_booking.take_card");
    const write: Write = async (override) => {
      this.approval = undefined;
      const stop: BillReaderStop = { submissionId, status: "ready" };
      this.waiting = { card: sentCard(reader, amount), stop };
      this.retry = false;
      const limit = limited(TABLE_REQUEST_LIMIT_MS);
      try {
        const take = () =>
          this.api.takeBookingPayment(
            this.bookingId,
            {
              submissionId,
              ...(reader.id ? { readerId: reader.id } : { simulationOutcome }),
              amount,
              invoice: recipient ? { kind: "full", recipient } : { kind: "ticket" },
              delivery,
              override,
            },
            { signal: limit.signal },
          );
        const result = await (devices.withBookingReader?.(take) ?? take());
        const { outcome, payment, invoice, failureReason } = result;
        if (outcome === "received" && invoice) {
          this.#clearDocument();
          this.paid = {
            amount: paidPayment(payment)!.amount,
            reader: reader.name,
            billId: submissionId,
            paymentId: payment.id,
            line: "",
          };
          void this.#deliveryStatus(
            submissionId,
            delivery.medium === "email",
            invoice.invoiceType === "F1",
          );
          this.#changed = true;
          return;
        }
        if (outcome === "declined" || outcome === "failed" || outcome === "network_unavailable") {
          this.retry = true;
          const cancelled = stoppedOnReader(
            (await stop.answer) ?? stop.status,
            hardware.kind === "ready" && hardware.provider === "stripe_terminal",
            result,
          );
          this.refusal =
            (!cancelled && outcome === "declined" && failureReason
              ? cardDeclineReason(failureReason)
              : undefined) ?? refusalText(cardRefusal(outcome, cancelled));
          return;
        }
      } catch (error) {
        if (!wholeBillSendUnanswered(error)) throw error;
        const network = isNetworkFailure(error);
        const bill = network
          ? await this.api.getBillBalance(submissionId).catch(() => undefined)
          : undefined;
        const received = bill?.payments.some(
          (p) => p.submissionId === submissionId && p.state === "received",
        );
        if (received) this.#clearDocument();
        await this.#returnToBooking();
        if (!network || (!received && !this.found?.booking.pendingReaderPayment)) throw error;
        return;
      } finally {
        limit.done();
        this.waiting = undefined;
      }
      await this.#returnToBooking();
    };
    if (devices.canManage === false && this.found!.authorizers.length)
      this.approval = { reason, write, error: null };
    else void this.#send(reason, write);
  }

  async #deliveryStatus(id: string, email: boolean, full: boolean) {
    if (!this.isConnected || this.paid?.billId !== id) return;
    const { line, pending, failed } = await bookingDeliveryStatus(this.api, id, email, full);
    if (this.paid?.billId !== id) return;
    this.paid = { ...this.paid, line, failed };
    if (pending) setTimeout(() => void this.#deliveryStatus(id, email, full), DELIVERY_REREAD_MS);
  }

  async #returnToBooking() {
    this.#changed = true;
    this.paid = undefined;
    this.amount = "";
    this.payStep = undefined;
    this.found = undefined;
    await this.#read();
  }

  #pay(booking: FoundBooking) {
    const billName = [
      booking.contactName,
      formatWeekdayDate(booking.bookingDate, currentLocale()),
      countText(booking.partySize, "seat.booking_guests_many", "seat.booking_guests_one"),
    ]
      .filter(Boolean)
      .join(" · ");
    if (this.#demoReader.open) return this.#demoReader.render();
    if (this.paid) {
      const { amount, reader } = this.paid;
      const back = () => void this.#returnToBooking();
      return html`<till-paid-screen
        .heading=${paymentStatusText(currentLocale(), true)}
        .subtitle=${billName}
        .sentence=${takenOnReaderText(formatMoney(amount, currentLocale()), reader)}
        .label=${bookingText.advanceLabel(currentLocale())}
        .refusal=${this.paid.failed ? this.paid.line : nothing}
        .receiptLine=${this.paid.failed ? "" : this.paid.line}
        .slip=${this.devices?.paymentSlip?.(this.paid.billId, this.paid.paymentId) ?? null}
        .backLabel=${t("found_booking.title")}
        .next=${t("found_booking.back")}
        @paid-back=${back}
        @paid-next=${back}
      ></till-paid-screen>`;
    }
    if (this.waiting) {
      const { card, stop } = this.waiting;
      return cardWaitingView(card, {
        heading: t("action.pay"),
        subtitle: billName,
        checking: false,
        notice: null,
        stop: {
          ...stop,
          request: () =>
            void requestBillReaderStop(this.api, stop.submissionId, stop, () =>
              this.requestUpdate(),
            ),
        },
      });
    }
    if (this.payStep === "review") {
      const amount = formatMoney(typedMoney(this.amount)!, currentLocale());
      return quietPay({
        title: t("action.pay"),
        subtitle: billName,
        back: t("bill_pay.amount"),
        wrapBack: false,
        close: () => {
          this.retry = false;
          this.refusal = "";
          this.payStep = "amount";
        },
        amountLabel: bookingText.advanceLabel(currentLocale()),
        amount,
        ...(this.devices && { equipment: renderDeviceSheet(this, this.devices, this.busy) }),
        body: this.#document(billName),
        actions: quietTenderActions(amount, this.busy, false, {
          card: {
            retry: this.retry,
            disabled: this.devices?.equipmentBusy === true,
            unavailable:
              this.devices && !readyPayReader(this.devices.equipment, this.devices.fixedReader)
                ? (this.devices.readerReason ?? readerNotShown(false))
                : undefined,
            run: () => this.#charge(billName),
          },
          message: html`<wt-form-actions slot="message" .error=${this.refusal}></wt-form-actions>`,
        }),
      });
    }
    return amountPay(
      {
        booking: true,
        billName,
        busy: this.busy,
        shadowRoot: this.shadowRoot,
      },
      this.#amountFeedback,
      {
        value: this.amount,
        decline: "",
        notices: html``,
        feedback: html``,
        back: () => (this.payStep = undefined),
        type: (value) => (this.amount = value),
        review: () => (this.payStep = "review"),
      },
    );
  }

  #fields(draft: Draft) {
    const input = (name: "bookingDate" | "bookingTime", type: "date" | "time", label: string) =>
      html`<wt-input
        name=${name}
        type=${type}
        .badInputMessage=${hoursText(currentLocale(), type === "date" ? "attendance.date_required" : "attendance.time_required")}
        required
        .label=${label}
        .value=${draft[name]}
        .error=${this.#feedback.attempted && draft[name] === "" ? EMPTY_REQUIRED : ""}
        .disabled=${this.busy}
        @wt-change=${(event: CustomEvent<{ value: string }>) =>
          this.#edit({ [name]: event.detail.value })}
      ></wt-input>`;
    return html`<div class="fields">
      <wt-count-row
        name="partySize"
        .min=${1}
        .max=${MAX_GUEST_COUNT}
        .label=${t("seat.guest_count")}
        .decreaseLabel=${decreaseLabel}
        .increaseLabel=${increaseLabel}
        .value=${draft.partySize}
        .disabled=${this.busy}
        @wt-count-change=${(event: CustomEvent<{ value: number | null }>) =>
          this.#edit({ partySize: event.detail.value ?? draft.partySize })}
      ></wt-count-row>
      ${input("bookingDate", "date", t("found_booking.date"))}
      ${input("bookingTime", "time", t("found_booking.time"))}
      <wt-combobox
        name="tableId"
        search="auto"
        .searchPlaceholder=${t("form.combobox_search")}
        .noResultsLabel=${t("form.combobox_no_results")}
        .label=${t("found_booking.table")}
        .options=${this.tables}
        .value=${draft.tableId}
        .disabled=${this.busy}
        @wt-change=${(event: CustomEvent<{ value: string }>) =>
          this.#edit({ tableId: event.detail.value })}
      ></wt-combobox>
      ${
        draft.tableId === NO_TABLE
          ? nothing
          : bookingText.alsoBooked(
              [draft.bookingDate, draft.tableId, this.bookingId],
              currentLocale(),
              () => this.api.alsoBooked(this.bookingId, draft.tableId, draft.bookingDate),
              ({ partySize }) =>
                countText(partySize, "seat.booking_guests_many", "seat.booking_guests_one"),
              t("seat.bookings_failed"),
            )
      }
    </div>`;
  }

  #changeActions(booking: FoundBooking, draft: Draft) {
    const { variant, unchanged } = saveActionState(this.#scope);
    const missing = draft.bookingDate === "" || draft.bookingTime === "";
    return html`<wt-form-actions slot="footer" .error=${this.refusal}>
      <wt-button
        slot="cancel"
        data-booking-back
        variant="secondary"
        ?disabled=${this.busy}
        @click=${() => void this.#back()}
        >${t("action.back")}</wt-button
      >
      <wt-button
        data-booking-save
        variant=${variant}
        ?disabled=${this.busy || unchanged || (this.#feedback.attempted && missing)}
        ${ignoreEarlyPress()}
        @click=${() => {
          this.#feedback.press();
          if (missing) {
            void this.#feedback.focus(this.renderRoot);
            return;
          }
          const change = changeOf(booking, draft);
          void this.#send(t("found_booking.change"), (override) =>
            this.api.changeBooking(booking.id, change, override),
          );
        }}
        >${t("table.guests_save")}</wt-button
      >
    </wt-form-actions>`;
  }

  #factActions(booking: FoundBooking | undefined) {
    const amount = booking ? waitingAmount(booking) : "";
    return html`<wt-form-actions
      slot="footer"
      ?stacked=${this.#phone.matches}
      .error=${this.closed && booking && !this.#canAssign(booking, amount) ? t("found_booking.closed") : this.refusal}
    >
      <wt-button
        slot="cancel"
        data-booking-results
        variant="secondary"
        ?disabled=${this.busy}
        @click=${() => this.#close()}
        >${t("floor.bills")}</wt-button
      >
      ${
        booking === undefined || this.closed
          ? nothing
          : html`${cancelButton(booking, this.busy, (refusal, close) => {
              this.tableError = undefined;
              this.refusal = refusal;
              if (refusal) return;
              if (close)
                void this.#send(
                  t("found_booking.cancel"),
                  async (override) => {
                    const reply = await this.api.cancelBooking(
                      booking.id,
                      override,
                      close.settlement,
                    );
                    if (booking.payments.some((p) => p.pendingRefund))
                      (this.cancelStep = new BookingCancel(booking, this)).finish();
                    return reply;
                  },
                  undefined,
                  close.rights,
                );
              else this.cancelStep = new BookingCancel(booking, this);
            })}${
              this.tableError
                ? nothing
                : html`<wt-button
                    data-booking-change
                    variant="primary"
                    ?disabled=${this.busy}
                    ${ignoreEarlyPress()}
                    @click=${() => void this.#startChange(booking)}
                    >${t("found_booking.change")}</wt-button
                  >`
            }`
      }
    </wt-form-actions>`;
  }

  override render() {
    const { draft } = this;
    const booking = this.found?.booking;
    const cancel = this.cancelStep;
    if (cancel) {
      const back = () => {
        if (this.busy) return;
        this.refusal = "";
        if (cancel.done) this.#close();
        else if (!cancel.back()) {
          this.cancelStep = undefined;
          cancel.focus("[data-booking-cancel]");
        }
      };
      return html`${cancel.dialog(
        this.#loading.view,
        this.busy,
        this.#phone.matches,
        this.refusal,
        back,
        this.#mayLeave,
        () => {
          this.refusal = "";
          void cancel.refund();
        },
        (reason, rights) => void this.#send(reason, cancel.send, undefined, rights),
      )}${this.#pin()}`;
    }
    if (booking && this.payStep)
      return html`<wt-dialog
          ${trackDialog()}
          open
          .beforeClose=${this.#mayLeave}
          .fullScreen=${true}
          .ariaLabel=${t("action.pay")}
          @wt-close=${(event: Event) => {
            if (event.target !== event.currentTarget) return;
            event.stopPropagation();
            if (this.paid) void this.#returnToBooking();
            else {
              this.refusal = "";
              this.payStep = undefined;
            }
          }}
        >
          ${this.#pay(booking)}</wt-dialog
        >${this.#pin()}`;
    const changing = booking !== undefined && draft !== undefined;
    return html`<wt-dialog
        ${trackDialog()}
        open
        .heading=${t(changing ? "found_booking.change" : "found_booking.title")}
        .beforeClose=${this.#mayLeave}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (event.target === event.currentTarget && this.isConnected) this.#close();
        }}
      >
        <div class="body">
          ${
            changing
              ? this.#fields(draft)
              : booking !== undefined
                ? html`${this.#facts(booking)}
                  ${
                    this.tableError
                      ? firstReadNotice(this.tableError, () => this.#startChange(booking), true)
                      : nothing
                  }`
                : this.readError
                  ? html`<div class="first-content-read">
                      ${firstReadNotice(this.readError, () => this.#read(), true)}
                    </div>`
                  : this.refusal
                    ? nothing
                    : this.#loading.render()
          }
        </div>
        ${changing ? this.#changeActions(booking, draft) : this.#factActions(booking)}
      </wt-dialog>
      ${this.#pin()}`;
  }

  #pin() {
    const approval = this.approval;
    return approval === undefined
      ? nothing
      : html`<till-supervisor-override-dialog
          .authorizers=${approval.authorizers ?? this.found!.authorizers}
          .error=${approval.error}
          .reason=${approval.reason}
          @override-cancel=${(event: Event) => {
            event.stopPropagation();
            if (!this.busy) this.approval = undefined;
          }}
          @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) => {
            event.stopPropagation();
            void this.#send(approval.reason, approval.write, event.detail);
          }}
        ></till-supervisor-override-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-found-booking-dialog": TillFoundBookingDialog;
  }
  interface HTMLElementEventMap {
    "found-booking-close": CustomEvent<{ changed: boolean }>;
  }
}
