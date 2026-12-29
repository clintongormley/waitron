import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { EndMealRequest, MealEndUnservedDish } from "../api/meal-end-types.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { BillBalance } from "../api/payments-api.js";
import type { StringKey } from "../i18n/strings.js";
import type { BillDiscountsController } from "../state/bill-discounts-controller.js";
import { printBillOffered, unservedAfterServe } from "../state/bill-state.js";
import type { BillComposition, Sent } from "../state/bill-windows.js";
import type { CopiedBillQuestion } from "../state/copied-bill-question.js";
import type { CounterError } from "../state/counter-error.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { confirmsTicket, fallbackOf } from "../state/meal-end-refusals.js";
import { refusalOf } from "../state/close-paid-bill.js";
import * as payInvoice from "../state/pay-invoice-choice.js";
import { isPartyOutOfDate, tableWriteError } from "../state/refusal-errors.js";
import { mealEndError } from "../state/sale-refusals.js";
import type {
  MealEndAnswer,
  MealEndPress,
  MealEndSaid,
  PressedBill,
  UnansweredPrint,
} from "../state/till-app-types.js";
import type { ReadBills } from "../till-app-helpers.js";
import type { MealEndDeclinedDetail, MealEndShown } from "./till-table-order-screen.js";

export interface PrintBillHost {
  readonly api: TillApi;
  readonly operatorSession: number;
  readonly orderVisit: number;
  readonly sessionPersonId: string;
  readonly orderParty: TableParty | null;
  readonly partyBills: readonly PartyBill[];
  readonly activeTabId: string | undefined;
  readonly tableOfferRequest: number;
  readonly deviceEquipment: DeviceEquipment | null;
  readonly tabLines: readonly TabLine[];
  readonly mayPrintReceipt: boolean;
  readonly permissions: readonly string[];
  readonly copiedBills: Pick<CopiedBillQuestion, "refused">;
  readonly billDiscounts: Pick<BillDiscountsController, "ask">;
  mealEndAnswers: ReadonlyMap<string, MealEndAnswer>;
  mealEndPrinting: { billId: string; session: number } | null;
  set errorKey(value: CounterError | undefined);
  set finishRefused(value: boolean);
  switchToBill(billId: string): Promise<boolean>;
  loadTabLines(): Promise<boolean>;
  loadBillBalance(): Promise<boolean>;
  holdRefusal(billId: string): StringKey | null;
  wholePaymentUnanswered(billId: string): boolean;
  billComposition(billIds: string[]): BillComposition | null;
  billCompositionCurrent(composition: BillComposition): boolean;
  billChoiceCurrent(expected: BillEditExpected): boolean;
  payInvoiceFacts(): Parameters<typeof payInvoice.shownInvoiceFor>[0];
  resend<T>(
    send: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
    live: () => boolean,
    onUnanswered?: () => void,
  ): Promise<T>;
  hasLeftParty(partyId: string, sent: Sent): boolean;
  rereadAmounts(billId: string, visit: number): Promise<void>;
  sentNow(): Sent;
  tableMenuActive(): boolean;
  loadPartyBills(
    balance?: BillBalance,
    follow?: boolean,
    background?: boolean,
    splitRead?: boolean,
    retainOnFailure?: boolean,
  ): Promise<ReadBills>;
  onPartyOutOfDate(
    error: unknown,
    live?: () => boolean,
    say?: (said: CounterError) => void,
  ): Promise<void>;
  refreshBillDraft(): Promise<void>;
}

export class PrintBill {
  constructor(private readonly host: PrintBillHost) {}

  /** Bills with a send that got no confirmed answer, so a ticket may exist. Kept across visits and
   * sign-ins, since what the bill may hold does not change with who is looking at it. */
  #mealEndUnanswered = new Map<string, UnansweredPrint[]>();
  #mealEndPresses = 0;
  /** Each bill's latest press sent, for {@link #laterMealEndPressSent}; only this visit's are kept. */
  #mealEndLastSent = new Map<string, MealEndPress>();

  /**
   * Print the bill: issues the bill's receipt, so a press is sent only for a bill on this party that
   * still owes and has none, while the screen is as the press saw it. A press has a new submission
   * id unless it repeats one left unanswered; see {@link UnansweredPrint}. A reopened bill has its
   * receipt, and is sent by {@link #printReopened}.
   */
  async onEndMeal(event: Event): Promise<void> {
    const { workingOrderId, printAnyway, showFirst } = (
      event as CustomEvent<{ workingOrderId: string; printAnyway?: boolean; showFirst?: boolean }>
    ).detail;
    const number = ++this.#mealEndPresses;
    if (
      showFirst === true &&
      this.billPrinting() === null &&
      this.host.activeTabId !== workingOrderId
    ) {
      const { api, orderParty: pressed } = this.host;
      const session = this.host.operatorSession;
      const visit = this.host.orderVisit;
      const press =
        pressed === null ? null : this.#mealEndPressOf(pressed.id, workingOrderId, number);
      if (!(await this.host.switchToBill(workingOrderId))) return;
      await Promise.all([this.host.loadTabLines(), this.host.loadBillBalance()]);
      const sameTable = () =>
        api === this.host.api &&
        session === this.host.operatorSession &&
        visit === this.host.orderVisit &&
        pressed?.id === this.host.orderParty?.id;
      if (!sameTable()) return;
      // Issuing a ticket cannot be undone: a table that moved on is not the one the press saw, and
      // the revision read now would pass the server's stale check.
      if (pressed?.revision !== this.host.orderParty?.revision) {
        // This press was never sent, so it must not replace what an earlier one was told.
        const standing = this.host.mealEndAnswers.get(workingOrderId);
        if (press !== null && (standing === undefined || !this.#mealEndLive(standing.press)))
          this.#sayMealEnd(press, {
            error: this.#mealEndUnanswered.has(workingOrderId)
              ? "meal_end.unconfirmed"
              : "meal_end.table_moved",
          });
        return;
      }
    }
    if (this.#laterMealEndPressSent(workingOrderId, number)) return;
    const party = this.host.orderParty;
    const bill = this.host.partyBills.find((row) => row.workingOrderId === workingOrderId);
    const warned = this.shown();
    if (
      party === null ||
      this.billPrinting() !== null ||
      this.host.activeTabId !== workingOrderId ||
      bill === undefined
    )
      return;
    const held = this.host.holdRefusal(workingOrderId);
    if (
      !printBillOffered(bill, this.host.deviceEquipment, {
        dishes: this.host.tabLines.length,
        paymentUnanswered: this.host.wholePaymentUnanswered(workingOrderId) || held !== null,
        printsReceipts: this.host.mayPrintReceipt,
        takesPayment: this.host.permissions.includes("payment.take"),
      })
    ) {
      // Finish table offers this press without knowing another bill's held payment.
      if (held !== null) this.host.errorKey = held;
      return;
    }
    const listed =
      warned !== null && "unserved" in warned ? this.#mealEndListRevision() : undefined;
    if (printAnyway === true && listed === undefined) return;
    this.host.errorKey = undefined;
    const composition = this.host.billComposition(
      this.host.partyBills.map((row) => row.workingOrderId),
    );
    if (
      composition === null ||
      !this.host.billCompositionCurrent(composition) ||
      this.host.orderVisit !== composition.visit
    )
      return;
    // Closing a reopened bill would strand a dish the box has not been told of.
    const unsaved = bill.reopened && composition.sync?.ownEditWaiting;
    if (unsaved || !composition.expectedEdits.every((edit) => this.host.billChoiceCurrent(edit))) {
      this.host.errorKey = { code: "draft.out_of_date" };
      return;
    }
    const asked: PressedBill = { ...composition, number };
    this.#setMealEndAnswer(workingOrderId, undefined);
    this.#noteMealEndSent(asked);
    if (bill.reopened) return this.#printReopened(asked, bill.revision);
    const personId = this.host.sessionPersonId;
    const earlier = this.#mealEndUnanswered
      .get(workingOrderId)
      ?.find(
        (send) =>
          send.submissionId !== null &&
          send.personId === personId &&
          send.printAnyway === (printAnyway === true),
      );
    const submissionId = earlier?.submissionId ?? crypto.randomUUID();
    const send: UnansweredPrint = earlier ?? {
      submissionId,
      personId,
      printAnyway: printAnyway === true,
    };
    const request: EndMealRequest = {
      billId: workingOrderId,
      expectedPartyRevision:
        printAnyway === true ? listed! : asked.revisions.expectedPartyRevision!,
      expectedEdits: asked.expectedEdits,
      submissionId,
      ...(printAnyway === true ? { printAnyway: true } : {}),
      shownInvoice: payInvoice.shownInvoiceFor(this.host.payInvoiceFacts(), workingOrderId),
    };
    const live = () => this.host.api === asked.api && this.host.operatorSession === asked.session;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    const printing = { billId: workingOrderId, session: asked.session };
    this.host.mealEndPrinting = printing;
    let sentBefore = earlier !== undefined;
    let outcome: { answer: unknown } | { error: unknown };
    try {
      outcome = {
        answer: await this.host.resend(
          (signal) => asked.api.endMeal(party.id, request, { signal }),
          limit.signal,
          live,
          () => {
            sentBefore = true;
          },
        ),
      };
    } catch (error) {
      outcome = { error };
    } finally {
      limit.done();
      if (this.host.mealEndPrinting === printing) this.host.mealEndPrinting = null;
    }
    if ("error" in outcome) {
      // An invoice number on the bill proves nothing here: another till's payment may have issued it.
      if (isNetworkFailure(outcome.error)) this.#onMealEndUnconfirmed(asked, send);
      else await this.#onMealEndRefused(asked, request, send, outcome.error, sentBefore);
    } else if (!confirmsTicket(outcome.answer, workingOrderId))
      this.#onMealEndUnconfirmed(asked, send);
    else {
      this.#mealEndUnanswered.delete(workingOrderId);
      if (live()) await this.#onMealEnded(asked, fallbackOf(outcome.answer));
    }
  }

  /** Closes a reopened bill as it stands and prints it. Sent once: a second send would find the bill
   * closed. Print is held until the bill is read again, so no press sends the revision just used. */
  async #printReopened(asked: PressedBill, expectedRevision: number): Promise<void> {
    const { api, billId, session } = asked;
    const printing = { billId, session };
    this.host.mealEndPrinting = printing;
    const { signal, done } = limited(TABLE_REQUEST_LIMIT_MS);
    let refused: unknown;
    try {
      await api.closeReopenedBill(billId, { how: "print", expectedRevision }, { signal });
    } catch (error) {
      refused = error;
    } finally {
      done();
    }
    if (this.#mealEndPartyCurrent(asked)) {
      if (refused === undefined) await this.#onMealEnded(asked, {});
      else {
        const lost = isNetworkFailure(refused);
        const { code } = refused as { code?: string };
        const error = lost
          ? "meal_end.unconfirmed"
          : code === "receipt.no_printer"
            ? { code: "meal_end.no_printer" }
            : code === "invoice_delivery.printer_invalid"
              ? { code }
              : refusalOf(refused);
        if (!this.host.copiedBills.refused(refused, billId)) this.#sayMealEnd(asked, { error });
        if (lost) await this.#rereadBillsAfterPrint();
        else await this.host.rereadAmounts(billId, asked.visit);
      }
    }
    if (this.host.mealEndPrinting === printing) this.host.mealEndPrinting = null;
  }

  async #onMealEnded(asked: PressedBill, fell: ReturnType<typeof fallbackOf>): Promise<void> {
    if (this.host.hasLeftParty(asked.partyId, asked.sent)) return;
    if (this.#mealEndLive(asked) && this.host.activeTabId === asked.billId)
      this.host.finishRefused = false;
    this.#sayMealEnd(asked, { shown: { workingOrderId: asked.billId, printed: true, ...fell } });
    const billId = this.host.activeTabId;
    if (billId !== undefined) await this.host.rereadAmounts(billId, asked.visit);
  }

  /** Says of the party's bill that Email issued it, or `lost`, as a press of Print is answered. */
  sayEmailed(billId: string, lost?: CounterError): void {
    const partyId = this.host.orderParty?.id;
    if (partyId === undefined) return;
    const press = this.#mealEndPressOf(partyId, billId, ++this.#mealEndPresses);
    this.#sayMealEnd(
      press,
      lost ? { error: lost } : { shown: { workingOrderId: billId, printed: true } },
    );
  }

  #mealEndPartyCurrent(asked: BillComposition): boolean {
    return (
      this.host.api === asked.api &&
      this.host.operatorSession === asked.session &&
      !this.host.hasLeftParty(asked.partyId, asked.sent)
    );
  }

  #mealEndPressOf(partyId: string, billId: string, number: number): MealEndPress {
    return {
      api: this.host.api,
      session: this.host.operatorSession,
      sent: this.host.sentNow(),
      partyId,
      billId,
      number,
    };
  }

  #noteMealEndSent(press: MealEndPress): void {
    for (const [billId, { sent }] of this.#mealEndLastSent)
      if (sent.opens !== this.host.tableOfferRequest) this.#mealEndLastSent.delete(billId);
    this.#mealEndLastSent.set(press.billId, press);
  }

  /** Presses are ordered by when they were made, but only a sent one outranks another: a press that
   * never sends, because staff moved on while it opened its bill, leaves every answer alone. */
  #laterMealEndPressSent(billId: string, number: number): boolean {
    return (this.#mealEndLastSent.get(billId)?.number ?? 0) > number;
  }

  /** Still the visit the press was made in: the same sign-in, server and party, with no table opened
   * since. Going to another screen and coming back is the same visit. */
  #mealEndLive(press: MealEndPress): boolean {
    return (
      press.api === this.host.api &&
      press.session === this.host.operatorSession &&
      press.partyId === this.host.orderParty?.id &&
      press.sent.opens === this.host.tableOfferRequest
    );
  }

  #setMealEndAnswer(billId: string, answer: MealEndAnswer | undefined): void {
    if (answer === undefined && !this.host.mealEndAnswers.has(billId)) return;
    const answers = new Map(this.host.mealEndAnswers);
    if (answer === undefined) answers.delete(billId);
    else answers.set(billId, answer);
    this.host.mealEndAnswers = answers;
  }

  /** Every answer to a press belongs to the pressed bill and the visit it was pressed in. It waits
   * here until that bill is on screen, replacing only that bill's earlier answer, and is dropped
   * with the visit. It is dropped once a later press of the bill has been sent: Print is released
   * while a changed table reloads, so that press can already have been answered. */
  #sayMealEnd(press: MealEndPress, said: MealEndSaid): void {
    const answers = new Map(
      [...this.host.mealEndAnswers].filter(([, answer]) => this.#mealEndLive(answer.press)),
    );
    if (this.#mealEndLive(press) && !this.#laterMealEndPressSent(press.billId, press.number))
      answers.set(press.billId, { press, said, seen: false });
    this.host.mealEndAnswers = answers;
  }

  /** The answer for the bill on screen. It is read at each render, so it can never show under another
   * bill, even while that bill is still loading. It goes when staff leave the bill after seeing it
   * ({@link forgetSeenAnswer}), or at the bill's next press. */
  answerOnScreen(): MealEndAnswer | undefined {
    const billId = this.host.activeTabId;
    if (billId === undefined || !this.host.tableMenuActive()) return undefined;
    const answer = this.host.mealEndAnswers.get(billId);
    return answer !== undefined && this.#mealEndLive(answer.press) ? answer : undefined;
  }

  errorShown(): CounterError | undefined {
    const said = this.answerOnScreen()?.said;
    return said !== undefined && "error" in said ? said.error : undefined;
  }

  /** A bill in doubt stays so: its next press repeats the request left unanswered. */
  closeError(): void {
    this.#setMealEndAnswer(this.host.activeTabId!, undefined);
  }

  /** The not-served list took the place of any warning, so cancelling it brings the warning back
   * while the bill is uncertain. */
  onDeclined({ workingOrderId: billId, pressNumber }: MealEndDeclinedDetail): void {
    const answer = this.answerOnScreen();
    if (
      answer?.press.billId !== billId ||
      answer.press.number !== pressNumber ||
      !("shown" in answer.said) ||
      !("unserved" in answer.said.shown)
    )
      return;
    this.#setMealEndAnswer(
      billId,
      this.#mealEndUnanswered.has(billId)
        ? { ...answer, said: { error: "meal_end.unconfirmed" } }
        : undefined,
    );
  }

  #rememberUnanswered(billId: string, send: UnansweredPrint): void {
    const sends = this.#mealEndUnanswered.get(billId) ?? [];
    if (!sends.includes(send)) this.#mealEndUnanswered.set(billId, [...sends, send]);
  }

  /** The warning and the released controls come first: the read after them may never answer. */
  #onMealEndUnconfirmed(asked: PressedBill, send: UnansweredPrint): void {
    this.#rememberUnanswered(asked.billId, send);
    if (!this.#mealEndPartyCurrent(asked)) return;
    this.#sayMealEnd(asked, { error: "meal_end.unconfirmed" });
    void this.#rereadBillsAfterPrint();
  }

  /** The bills are read again, and kept if the read fails, since a print that got no answer often
   * means the box cannot be reached. */
  async #rereadBillsAfterPrint(): Promise<ReadBills> {
    return this.host.loadPartyBills(undefined, true, false, false, true);
  }

  /** A bill read with an invoice number has its ticket, whichever request issued it, and can get no
   * other. So it is no longer in doubt, and the refusal gives way if it is still this press's
   * answer. */
  #onTicketFoundAfterRefusal(asked: PressedBill, bills: readonly PartyBill[] | null): void {
    const bill = bills?.find((row) => row.workingOrderId === asked.billId);
    if (bill?.invoiceNumber === undefined) return;
    this.#mealEndUnanswered.delete(asked.billId);
    const answer = this.host.mealEndAnswers.get(asked.billId);
    if (answer?.press === asked)
      this.#setMealEndAnswer(asked.billId, { ...answer, said: { error: "meal_end.ticket_found" } });
  }

  /** What a refusal says of the sends this bill has out: `sentBefore`, this send may already have
   * reached the server under its id. A refusal describes only the request it answers, and an earlier
   * one still on its way can issue the ticket afterwards, so of the refusals only
   * `meal_end.already_issued` ends the uncertainty; {@link #onTicketFoundAfterRefusal} ends it when
   * the bills read after one shows the ticket. Returns what staff are told. */
  #settleMealEndSends(
    billId: string,
    send: UnansweredPrint,
    error: unknown,
    sentBefore: boolean,
  ): CounterError {
    const code = (error as { code?: unknown } | undefined)?.code;
    if (code === "meal_end.already_issued") this.#mealEndUnanswered.delete(billId);
    else if (sentBefore && code === "submission.id_reused") {
      send.submissionId = null;
      this.#rememberUnanswered(billId, send);
      return "meal_end.unconfirmed";
    } else if (sentBefore || mealEndError(error, false) === "meal_end.unconfirmed")
      this.#rememberUnanswered(billId, send);
    return mealEndError(error, this.#mealEndUnanswered.has(billId));
  }

  /** Not served lists the dishes; a changed party reloads the table and a closed one is said, as
   * Finish does; any other refusal is said, and the party's bills and unsent orders are read again.
   * While the bill is uncertain a changed party's reload keeps the warning up instead. */
  async #onMealEndRefused(
    asked: PressedBill,
    request: EndMealRequest,
    send: UnansweredPrint,
    error: unknown,
    sentBefore: boolean,
  ): Promise<void> {
    const refusal = error as { code?: unknown; dishes?: unknown } | undefined;
    const said = this.#settleMealEndSends(request.billId, send, error, sentBefore);
    if (!this.#mealEndPartyCurrent(asked)) return;
    const sayError = (message: CounterError) => this.#sayMealEnd(asked, { error: message });
    if (refusal?.code === "meal_end.unserved_dishes" && Array.isArray(refusal.dishes)) {
      this.#sayMealEnd(asked, {
        shown: {
          workingOrderId: request.billId,
          unserved: refusal.dishes as MealEndUnservedDish[],
          pressNumber: asked.number,
        },
        revision: request.expectedPartyRevision,
      });
      return;
    }
    if (isPartyOutOfDate(error)) {
      if (said === "meal_end.unconfirmed") {
        sayError(said);
        await this.host.onPartyOutOfDate(error, undefined, () => {});
      } else await this.host.onPartyOutOfDate(error, undefined, sayError);
      this.#onTicketFoundAfterRefusal(asked, this.host.partyBills);
      return;
    }
    if (refusal?.code === "party.not_open") {
      sayError(tableWriteError(error));
      return;
    }
    if (this.host.copiedBills.refused(error, request.billId)) return;
    if (said === "meal_end.unconfirmed" || !this.host.billDiscounts.ask(error, { counter: false }))
      sayError(said);
    const { bills } = await this.#rereadBillsAfterPrint();
    this.#onTicketFoundAfterRefusal(asked, bills);
    if (this.host.billCompositionCurrent(asked)) await this.host.refreshBillDraft();
  }

  /** The bill this sign-in's Print the bill request is out for: that bill takes no other action
   * meanwhile, and this sign-in can print no other. A request left by someone who has signed out
   * holds nobody back; the server refuses a second ticket for a bill. */
  billPrinting(): string | null {
    const printing = this.host.mealEndPrinting;
    return printing?.session === this.host.operatorSession ? printing.billId : null;
  }

  /** The bill panel's part of the answer on screen; a not-served list only while the party has not
   * moved past the revision it describes. */
  shown(): MealEndShown | null {
    const said = this.answerOnScreen()?.said;
    if (said === undefined || !("shown" in said)) return null;
    return "unserved" in said.shown && this.host.orderParty!.revision > said.revision!
      ? null
      : said.shown;
  }

  #mealEndListRevision(): number | undefined {
    const said = this.answerOnScreen()?.said;
    return said !== undefined && "shown" in said ? said.revision : undefined;
  }

  takeServed(
    partyId: string,
    items: { lineId: string; quantity: string }[],
    sentRevision: number,
    answerRevision: number,
  ): void {
    for (const [billId, answer] of this.host.mealEndAnswers) {
      const { press, said } = answer;
      if (press.partyId !== partyId || !("shown" in said) || !("unserved" in said.shown)) continue;
      const unserved = unservedAfterServe(said.shown.unserved, items, said.revision, sentRevision);
      const updated = {
        ...answer,
        said: { shown: { ...said.shown, unserved }, revision: answerRevision },
      };
      this.#setMealEndAnswer(billId, unserved.length === 0 ? undefined : updated);
    }
  }

  forgetSeenAnswer(nextBillId: string): void {
    const left = this.host.activeTabId;
    if (
      left !== undefined &&
      left !== nextBillId &&
      this.host.mealEndAnswers.get(left)?.seen === true
    )
      this.#setMealEndAnswer(left, undefined);
  }
}
