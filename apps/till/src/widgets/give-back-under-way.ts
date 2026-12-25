import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  compareDecimal,
  decimal,
  formatMoney,
  subtractDecimal,
  sumDecimals,
} from "@waitron/shared";
import { UPRIGHT_PHONE } from "./chooser-styles.js";
import { baseStyles, MediaQueryController, wayLines, type RefundWayRow } from "@waitron/ui";
import "./supervisor-override-dialog.js";
import { leavingSheet } from "./leaving-sheet.js";
import {
  approverRefusal,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "./supervisor-override-dialog.js";
import { giveBackStyles } from "./give-back-styles.js";
import {
  APPROVER_OR_RIGHT_REFUSALS,
  NEEDS_APPROVER,
  askedAgainText,
  holdingReload,
  readApprovers,
  recoveryLinkOf,
  recoveryText,
  sendAgain,
  sentCorrectiveLines,
  signInEnded,
  terminalStep,
} from "./give-back-steps.js";
import { cashNow } from "./give-back-cash-now.js";
import { positive } from "./give-back-draft.js";
import { filingReceiptNote } from "../screens/receipt-printer-note.js";
import {
  cashToHandOver,
  cancellationLines,
  correctionEnding,
  endedFoot,
  lostParts,
  refundResult,
  sumOf,
  type EarlierPress,
  type RefundEnding,
  type RefundFoot,
} from "./give-back-result.js";
import { currentLocale, elsewhereText, t } from "../i18n/t.js";
import { codeMessage, giveBackFilingMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import type { TillApi } from "../api/client.js";
import type { RoleEquipment, StaffMember } from "../api/device-session-api.js";
import type { GiveBackRight } from "../api/give-back-types.js";
import type {
  CorrectionSplitLine,
  InvoiceCorrectionView,
} from "../api/invoice-correction-types.js";
import type { RefundableTender, TenderRefundView } from "../api/tender-refund-types.js";
import type { CashAsk, InvoiceCorrectionSession } from "../state/invoice-correction.js";
import {
  TenderRefundAttemptError,
  refundMethodAllowed,
  type SavedTenderRefund,
  type TenderRefundSession,
} from "../state/tender-refund.js";
import { refusalOf } from "../state/bill-payment.js";
import { refundMethodName } from "./give-back-lines.js";
import { cashPayoutRefusal, refundText } from "./refund-payout.js";
import { ignoreEarlyPress } from "./reason-steps.js";

export type GiveBackUnderWayApi = Pick<
  TillApi,
  | "getInvoiceCorrection"
  | "getRefundableTenders"
  | "fileInvoiceCorrection"
  | "closeInvoiceCorrection"
  | "listApprovers"
>;

type Override = { personId: string; pin: string };
type Step = () => Promise<void>;
/** The detail of `give-back-busy`, which always carries `foot`; the window has none before it.
 * `title` is set once the correction has ended, though a part of it may still be lost. */
export interface UnderWayNow {
  busy: boolean;
  held: boolean;
  title?: StringKey;
  foot?: RefundFoot;
}
interface Retry {
  step: Step;
  lost: StringKey;
  cashInstead?: true;
}
interface Terminal {
  row: RefundableTender;
  target: string;
  confirmed: boolean;
  attempted: boolean;
}
/** Refusals of recording on this receipt, worded as the view words its own filing refusal. */
const FILING_REFUSALS = new Set([
  "sale.correction_not_admitted",
  "sale.correction_history_unusable",
  "invoice_correction.chain_unsound",
]);
/** Refusals saying the shown correction is out of date: it is read again, so the right step shows. */
const REREAD_AFTER = new Set([
  "invoice_correction.split_changed",
  "invoice_correction.still_correctable",
  "invoice_correction.nothing_back",
  "tender.refunded_elsewhere",
  ...FILING_REFUSALS,
]);
/** Which of a correction's amounts counts a card refund answered so. */
const COUNTED_IN = { completed: "moneyBack", pending: "pending", failed: "left" } as const;
const least = (a: string, b: string) => (compareDecimal(decimal(a), decimal(b)) < 0 ? a : b);

/** A give-back still under way (D12): what is back, what is left, and the steps that finish it.
 * Closing the window it sits in ends nothing. `give-back-busy` says when a step starts and ends,
 * so the window is not closed before a step's answer is shown; as `held`, whether a step is out or
 * staff have its answer to read; and the title and the foot the window draws for what is shown. */
@customElement("till-give-back-under-way")
export class TillGiveBackUnderWay extends LitElement {
  static override styles = [baseStyles, giveBackStyles];
  @property({ attribute: false }) api!: GiveBackUnderWayApi;
  @property() saleId = "";
  @property({ type: Boolean }) fullInvoice = false;
  @property({ attribute: false }) receiptPrinter?: RoleEquipment;
  @property({ attribute: false }) correction!: InvoiceCorrectionView;
  /** What the press that left this correction under way did besides, said once it ends. */
  @property({ attribute: false }) earlier: EarlierPress | null = null;
  @property({ attribute: false }) corrections!: InvoiceCorrectionSession;
  @property({ attribute: false }) refunds!: TenderRefundSession;
  @property({ attribute: false }) capabilities: readonly string[] = [];
  /** The signed-in person's; the box still decides whether recording a terminal's refund asks a
   * PIN, so this only words the steps. */
  @property({ attribute: false }) permissions: readonly string[] = [];
  @property({ attribute: false }) close!: () => void;
  @property({ attribute: false }) findBill!: () => void;
  @property({ attribute: false }) coverUnderlay?: (covered: boolean) => void;
  /** The correction as last read or changed here. The window sets `correction` again each time it
   * draws, so only a different one replaces this. */
  @state() private current!: InvoiceCorrectionView;
  @state() private tenders: RefundableTender[] = [];
  @state() private busy = false;
  @state() private message = "";
  /** The refusal `message` says, when it points to a recovery page. */
  @state() private refused: { code: string } | null = null;
  /** The cash the last payout here gave back, until the next payout or a step that ends the refund
   * is answered, so staff are never told twice to hand the same money over. */
  @state() private cashGiven: string | null = null;
  /** The box had already paid `cashGiven` before the send it answered. */
  #cashReplayed = false;
  /** What this window's cash presses gave back of the correction together. */
  #cashTotal = "0.00";
  @state() private approvers: StaffMember[] | null = null;
  @state() private pinError: ApproverRefusal | null = null;
  @state() private terminal: Terminal | null = null;
  /** A card's part whose answer never arrived; while it exists only it is sent again. */
  @state() private lostCard: SavedTenderRefund | null = null;
  /** A card's part was answered here. */
  @state() private cardAnswered = false;
  /** The last Check again found a card refund still waiting. */
  @state() private unanswered = false;
  /** The step out may have had the box ask the card company, or had a card refund's outcome. */
  #asked = false;
  /** The last answer had here about each card refund, of this correction or not, by its id. */
  readonly #answers = new Map<string, TenderRefundView>();
  /** The ids of those this till sent as part of this correction. */
  readonly #sentHere = new Set<string>();
  #override?: Override;
  #retry?: Retry;
  #approverRight?: GiveBackRight;
  #lastHeld = false;
  readonly #phone = new MediaQueryController(this, UPRIGHT_PHONE);
  #stacked = false;
  #printerAtFiling?: RoleEquipment;
  #focused = false;

  override connectedCallback(): void {
    super.connectedCallback();
    this.lostCard = this.#lostCard();
    void this.#readTenders();
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#abandonCard();
  }
  #held(): boolean {
    return (
      this.busy ||
      this.message !== "" ||
      this.approvers !== null ||
      this.lostCard !== null ||
      this.cashGiven !== null ||
      this.cardAnswered ||
      this.unanswered ||
      this.current.state !== "open"
    );
  }
  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("correction")) {
      this.current = this.correction;
      // Opens as under way when a saved press still has to be sent again.
      if (this.correction.state !== "open" && (this.#savedCash() ?? this.#savedCard()) !== null)
        this.current = { ...this.correction, state: "open" };
    }
    if (this.hasUpdated || this.earlier === null) return;
    const { cash, given } = this.earlier;
    const told = sumOf([
      cash,
      ...given.filter(({ way }) => way === "cash").map(({ amount }) => amount),
    ]);
    this.#cashTotal = cash;
    if (positive(told)) this.cashGiven = told;
  }
  override firstUpdated(): void {
    // Only an ended refund: sending a press on an open one by itself could pay.
    if (this.#endedLost) this.#settleParts();
  }
  override updated(changed: PropertyValues): void {
    const held = this.#held();
    const ended = this.current.state !== "open";
    const lost = this.#endedLost ? "give_back.title" : undefined;
    if (
      ["busy", "current", "message", "refused", "terminal", "lostCard", "receiptPrinter"].some(
        (key) => changed.has(key),
      ) ||
      changed.has("selectedWay") ||
      changed.has("tenders") ||
      changed.has("approvers") ||
      changed.has("capabilities") ||
      held !== this.#lastHeld ||
      this.#stacked !== this.#phone.matches
    ) {
      this.#lastHeld = held;
      this.#stacked = this.#phone.matches;
      this.dispatchEvent(
        new CustomEvent<UnderWayNow>("give-back-busy", {
          detail: {
            busy: this.busy,
            held,
            title: ended ? this.#ending(this.current).title : lost,
            foot: this.#foot(),
          },
          bubbles: true,
          composed: true,
        }),
      );
    }
    const before = changed.get("current") as InvoiceCorrectionView | undefined;
    if (ended && changed.has("current") && (before === undefined || before.state === "open"))
      this.shadowRoot!.querySelector<HTMLElement>("[data-outcome]")!.focus();
    // Send again had the focus, and goes once it is answered.
    if (changed.get("lostCard") && this.lostCard === null) this.#focused = false;
    if (this.#focused || this.busy) return;
    const first = this.shadowRoot!.querySelector<LitElement>("[data-choice]");
    if (first === null) return;
    this.#focused = true;
    void first.updateComplete.then(() => first.focus());
  }
  /** The box has ended the refund, but a part this till sent of it is still to be settled. */
  get #endedLost(): boolean {
    return this.correction.state !== "open" && this.current.state === "open";
  }
  readonly #settleParts = () => void this.#run(() => this.#readAgain(), "give_back.lost");
  /** The saved parts of this correction still to be settled, cash first. */
  #lostParts() {
    const parts: { amount: string; name: string }[] = [];
    const cash = this.#savedCash();
    const card = this.#savedCard()?.request;
    if (cash) parts.push({ amount: cash.amount, name: refundMethodName(true) });
    if (card) {
      const name = refundMethodName(false, this.#last4(card.tenderId));
      parts.push({ amount: card.appliedAmount, name });
    }
    return parts;
  }
  #last4(tenderId: string): string | null {
    return this.tenders.find((row) => row.tenderId === tenderId)?.last4 ?? null;
  }
  #money(value: string): string {
    return formatMoney(value, currentLocale());
  }
  /** The sale whose payments this correction gives back to, which every card refund here is saved
   * under and, unless its payment is a deposit's (`paidOn`), sent to: for a receipt's full invoice
   * the receipt, not the invoice staff opened. */
  get #paymentSaleId(): string {
    return this.correction.saleId;
  }
  async #readTenders(): Promise<boolean> {
    try {
      this.tenders = await this.api.getRefundableTenders(this.saleId, {
        invoiceCorrectionId: this.correction.id,
      });
      return true;
    } catch {
      return false;
    }
  }
  /** The card refund this till saved for this correction, if one is still unsettled. */
  #savedCard(): SavedTenderRefund | null {
    try {
      const saved = this.refunds.read(this.#paymentSaleId);
      return saved?.request.invoiceCorrectionId === this.current.id.toLowerCase() ? saved : null;
    } catch {
      return null;
    }
  }
  /** A card's part refused for a right whose sign-in is dropped moved nothing: forget it. */
  #abandonCard(): void {
    if (this.#savedCard() === null) return;
    try {
      this.refunds.abandon(this.#paymentSaleId);
    } catch {
      // Unreadable storage: Check again or the next press says so.
    }
  }
  /** Any card refund this till saved on the receipt, for this correction or not. */
  #savedOnReceipt(): SavedTenderRefund | null {
    try {
      return this.refunds.read(this.#paymentSaleId);
    } catch {
      return null;
    }
  }
  #refusedOnly(): boolean {
    try {
      return this.refunds.refusedOnly(this.#paymentSaleId);
    } catch {
      return false;
    }
  }
  #lostCard(): SavedTenderRefund | null {
    const saved = this.#savedOnReceipt();
    return saved?.refundId === null ? saved : null;
  }
  async #refresh(): Promise<void> {
    const [correction] = await Promise.all([
      this.api.getInvoiceCorrection(this.current.id, {}),
      this.#readTenders(),
    ]);
    if (correction.state !== this.current.state || correction.moneyBack !== this.current.moneyBack)
      this.cashGiven = null;
    // An ended correction never opens again, so the box pays nothing for these: it answers what the
    // lost press paid, or refuses.
    if (correction.state !== "open") {
      const cash = this.#savedCash();
      if (cash !== null) await this.#settleLost(this.#giveCash(cash), () => this.#savedCash());
      if (this.#savedCard() !== null)
        await this.#settleLost(
          async () =>
            this.#cardDone(
              await this.refunds.retry(this.#paymentSaleId, this.#override, true),
              true,
            ),
          () => this.#savedCard(),
        );
    }
    this.current = correction;
  }
  /** Sends a lost press again; a refusal that leaves nothing `saved` settles it too. */
  async #settleLost(send: Step, saved: () => object | null): Promise<void> {
    try {
      await send();
    } catch (error) {
      if (saved() === null) return;
      this.#asked = true;
      throw error;
    }
  }
  /** After a step went through: what is back now, or on the next Check again if unread. */
  #refreshAfter(): Promise<void> {
    return this.#refresh().catch(() => undefined);
  }
  async #readAgain(): Promise<void> {
    if (this.#savedOnReceipt()?.refundId) {
      const ours = this.#savedCard() !== null;
      this.#cardDone(await this.refunds.resume(this.#paymentSaleId), ours);
    }
    await this.#refresh();
  }
  /** Check again: reads what is back, settling a saved card refund first, then has the box ask the
   * card company about each refund on the receipt that still waits for it. */
  async #checkAgain(): Promise<void> {
    await this.#readAgain();
    this.#asked = true;
    const answers = await this.refunds.askAgain(
      this.tenders,
      this.capabilities,
      this.#override,
      () => this.isConnected,
    );
    for (const answer of answers) this.#cardDone(answer);
    if (answers.length > 0) await this.#refreshAfter();
    this.unanswered = this.tenders.some(
      ({ pendingRefundId: id }) =>
        id !== null && (this.#answers.get(id)?.state ?? "pending") === "pending",
    );
  }
  /** Runs `step`, asking for an approver when the person signed in may not, and running it again
   * with their PIN; the PIN lasts for that one step. */
  async #run(step: Step, lost: StringKey, cashInstead?: true): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.message = "";
    this.refused = null;
    this.unanswered = false;
    this.#asked = false;
    const approverId = this.#override?.personId;
    try {
      await holdingReload(this, step);
      this.#settle();
    } catch (error) {
      await this.#failed(error, { step, lost, ...(cashInstead && { cashInstead }) }, approverId);
    } finally {
      this.busy = false;
    }
  }
  #settle(): void {
    this.approvers = null;
    this.#override = undefined;
    this.#retry = undefined;
    this.#approverRight = undefined;
  }
  async #failed(error: unknown, retry: Retry, approverId: string | undefined): Promise<void> {
    if (error instanceof TenderRefundAttemptError) {
      this.#settle();
      this.terminal = null;
      this.lostCard = this.#lostCard();
      if (error.kind === "storage" || error.kind === "invalid")
        this.message = t("give_back.storage");
      else if (error.kind === "mismatch") this.message = t("give_back.uw_unknown");
      else if (this.lostCard === null) this.message = t("give_back.uw_card_waiting");
      return;
    }
    const refusal = refusalOf(error);
    if (signInEnded(this, refusal.code)) return;
    if (
      this.approvers !== null &&
      approverId !== undefined &&
      APPROVER_OR_RIGHT_REFUSALS.has(refusal.code)
    ) {
      this.pinError = approverRefusal(error, approverId);
      return;
    }
    if (approverId === undefined && NEEDS_APPROVER.has(refusal.code)) {
      this.#retry = retry;
      await this.#askApprover(
        refusal.permission === "sale.rectify" || refusal.permission === "payment.take"
          ? refusal.permission
          : "sale.refund",
      );
      return;
    }
    this.#settle();
    this.terminal = null;
    if (this.#endedLost && this.#lostParts().length === 0) {
      this.current = this.correction;
      return;
    }
    const noAnswer = refusal.code === "network";
    if (noAnswer || this.lostCard !== null) this.lostCard = this.#lostCard();
    if (noAnswer) {
      if (this.lostCard === null)
        this.message = t(this.#asked && !this.#endedLost ? "give_back.uw_unknown" : retry.lost);
      return;
    }
    this.refused = refusal;
    this.message =
      recoveryText(refusal) ??
      cashPayoutRefusal(refusal.code) ??
      (FILING_REFUSALS.has(refusal.code)
        ? giveBackFilingMessage(refusal.code, currentLocale(), {
            reason: refusal.reason,
            fullInvoice: this.fullInvoice,
          })
        : codeMessage(refusal.code, currentLocale(), refusal));
    if (REREAD_AFTER.has(refusal.code)) await this.#refreshAfter();
  }
  async #askApprover(right: GiveBackRight): Promise<void> {
    this.#override = undefined;
    this.#approverRight = right;
    try {
      this.approvers = await readApprovers(this.api, right);
      this.pinError = null;
    } catch (error) {
      const read = refusalOf(error);
      this.#settle();
      this.terminal = null;
      this.refused = null;
      this.message =
        read.code === "network"
          ? t(this.#endedLost ? "give_back.lost" : "give_back.uw_approvers_failed")
          : codeMessage(read.code, currentLocale(), read);
    }
  }
  #signedIn(event: CustomEvent<OverrideConfirmDetail>): void {
    event.stopPropagation();
    const retry = this.#retry;
    if (this.approvers === null || this.busy || retry === undefined) return;
    this.#override = { personId: event.detail.personId, pin: event.detail.pin };
    void this.#run(retry.step, retry.lost, retry.cashInstead);
  }
  /** What a lost cash answer was sent with, which the next cash press sends again. */
  #savedCash() {
    try {
      return this.corrections.savedCash(this.current.id);
    } catch {
      return null;
    }
  }
  #giveCash(ask: CashAsk): Step {
    const { amount } = ask;
    return async () => {
      const given = await this.corrections.giveCash(
        this.current.id,
        ask,
        this.#override,
        this.saleId,
      );
      this.cashGiven = amount;
      this.#cashReplayed = given.replayed;
      this.#cashTotal = sumOf([this.#cashTotal, amount]);
      this.#answered(given.correction);
      if (given.correction.state === "open") await this.#readTenders();
    };
  }
  /** Finish, Stop here and Cancel this money back: `/file` with the split the read offers, or
   * `/close` without one. */
  #end(split: CorrectionSplitLine[] | null): Step {
    return async () => {
      const { id } = this.current;
      const override = this.#override === undefined ? {} : { override: this.#override };
      const correction =
        split === null
          ? await this.api.closeInvoiceCorrection(id, override)
          : await this.api.fileInvoiceCorrection(id, { expectedSplit: split, ...override });
      this.cashGiven = null;
      this.#answered(correction);
    };
  }
  #answered(correction: InvoiceCorrectionView): void {
    if (correction.state === "filed") this.#printerAtFiling = this.receiptPrinter;
    this.current = correction;
  }
  /** The card's payment is read again first: it may have changed since the window read it. */
  async #card(row: RefundableTender): Promise<void> {
    this.busy = true;
    this.message = "";
    this.refused = null;
    const read = await this.#readTenders();
    this.busy = false;
    if (!this.isConnected) return;
    if (!read) {
      this.message = t("give_back.uw_card_unread");
      return;
    }
    const fresh = this.#cards().find((card) => card.tenderId === row.tenderId);
    if (fresh === undefined || fresh.manual !== row.manual) {
      this.message = t("give_back.uw_card_changed");
      return;
    }
    const target = least(this.#sinceRead().now.left, fresh.appliedRemaining);
    if (fresh.manual) this.terminal = { row: fresh, target, confirmed: false, attempted: false };
    else await this.#run(this.#sendCard(fresh, target, false), "give_back.uw_unknown");
  }
  #sendCard(row: RefundableTender, target: string, manualConfirmed: boolean): Step {
    return async () => {
      const result = await this.refunds.submit(
        this.#paymentSaleId,
        {
          tenderId: row.tenderId,
          appliedAmount: target,
          tipAmount: "0.00",
          reason: this.current.reason,
          manualConfirmed,
          invoiceCorrectionId: this.current.id,
        },
        this.#override,
        row.saleId,
      );
      this.#cardDone(result, true);
      await this.#refreshAfter();
    };
  }
  /** `ours`: this till sent the refund as part of this correction. */
  #cardDone(result: TenderRefundView, ours = false): void {
    this.selectedWay = "";
    this.lostCard = this.#lostCard();
    this.terminal = null;
    this.cardAnswered = true;
    if (result.state === "completed" && this.current.state === "open") this.cashGiven = null;
    this.#answers.set(result.id, result);
    if (ours) this.#sentHere.add(result.id);
    if (result.filedCorrection) this.#printerAtFiling = this.receiptPrinter;
    if (result.state !== "pending") this.#asked = true;
    if (result.state === "failed")
      this.message =
        result.refusalReason === "provider_balance_unavailable"
          ? `${t("tender_refund.failed")} ${t("refund.provider_balance_unavailable")}`
          : t("give_back.uw_card_failed");
    if (result.returned) this.message = elsewhereText(result.returned);
  }
  async #record(step: Terminal): Promise<void> {
    if (!step.confirmed) {
      this.terminal = { ...step, attempted: true };
      return;
    }
    await this.#run(this.#sendCard(step.row, step.target, true), "give_back.uw_unknown");
  }
  #resendCard(): void {
    void this.#run(async () => {
      const ours = this.#savedCard() !== null;
      this.#cardDone(await this.refunds.retry(this.#paymentSaleId, this.#override), ours);
      await this.#refreshAfter();
    }, "give_back.uw_unknown");
  }
  /** The card payments with money left that this device may give back to, none waiting. */
  #cards(): RefundableTender[] {
    return this.tenders.filter(
      (row) =>
        row.method === "card" &&
        !row.returned &&
        positive(row.appliedRemaining) &&
        row.pendingRefundId === null &&
        refundMethodAllowed(row, this.capabilities),
    );
  }
  #choice(
    name: string,
    label: string,
    hint: string,
    run: () => void,
    variant = "secondary",
    barred = false,
  ) {
    return html`<div class="choice">
      <wt-button
        variant=${variant}
        data-choice=${name}
        ${ignoreEarlyPress()}
        .disabled=${this.busy || barred}
        @click=${() => {
          if (!this.busy && !barred) run();
        }}
        >${label}</wt-button
      >
      ${hint ? html`<p class="muted" data-hint=${name}>${hint}</p>` : nothing}
    </div>`;
  }
  /** Whether the filing refusal shown is one the box also refuses fresh money back over: any
   * refusal Finish cannot close over, or a full invoice's records check refusing a step, which
   * the view cannot show while nothing is back. Otherwise (a refund waiting) it bars nothing, and
   * the box may still refuse. */
  #barred(): boolean {
    const { fileNow } = this.current;
    if (this.fullInvoice && this.refused?.code === "invoice_correction.chain_unsound") return true;
    return fileNow !== null && "refusal" in fileNow && !fileNow.closable;
  }
  @state() private selectedWay = "";
  #payout(left: string) {
    const { now, held: deferred } = cashNow(this.tenders);
    let held = deferred;
    // Combined Cash can draw only on the receipt. Deposits use the plain cash route.
    const amounts = [decimal(now)];
    if (this.lostCard === null) {
      for (const row of this.tenders) {
        if (row.returned) continue;
        if (row.method !== "card" || row.saleId !== undefined || !positive(row.appliedRemaining))
          continue;
        if (row.cashInsteadBlocked) {
          held = { amount: row.appliedRemaining, reason: { code: "drawer.no_printer" } };
          break;
        }
        if (row.pendingRefundId !== null || row.waiting) break;
        amounts.push(decimal(row.appliedRemaining));
      }
    }
    const available = sumDecimals(amounts);
    const allowed = refundMethodAllowed({ method: "cash", manual: false }, this.capabilities);
    const saved = this.#savedCash();
    const cashInstead = saved === null ? amounts.length > 1 || undefined : saved.cashInstead;
    const amount =
      saved?.amount ??
      (positive(left) && positive(available) && allowed ? least(left, available) : null);
    const rows: (RefundWayRow & { send: () => void })[] = [];
    const barred = this.#barred();
    if (amount !== null || (positive(left) && held !== null && allowed)) {
      rows.push({
        id: "cash",
        name: refundMethodName(true),
        most: amount ?? least(left, held!.amount),
        detail: t("give_back.way_cash"),
        reason:
          amount === null
            ? (cashPayoutRefusal(held!.reason.code) ??
              codeMessage(held!.reason.code, currentLocale(), held!.reason.params))
            : undefined,
        choose: () => {
          this.selectedWay = "cash";
        },
        send: () =>
          void this.#run(
            this.#giveCash(saved ?? { amount: amount!, ...(cashInstead && { cashInstead }) }),
            "give_back.uw_unknown",
            cashInstead,
          ),
      });
    }
    if (this.lostCard === null && positive(left)) {
      for (const row of this.#cards()) {
        rows.push({
          id: row.tenderId,
          name: refundMethodName(false, row.last4),
          most: least(left, row.appliedRemaining),
          detail: t(row.manual ? "give_back.way_terminal" : "give_back.way_reader"),
          reason: row.waiting
            ? codeMessage(row.waiting.code, currentLocale(), row.waiting.params)
            : undefined,
          choose: () => {
            this.selectedWay = row.tenderId;
          },
          send: () => void this.#card(row),
        });
      }
    }
    const selected =
      rows.find((row) => !row.reason && row.id === this.selectedWay) ??
      rows.find((row) => !row.reason);
    const rest = selected && subtractDecimal(decimal(left), decimal(selected.most));
    const refund =
      selected &&
      html`${rest && positive(rest) && !this.current.returned ? html`<p slot=${this.lostCard ? "message" : "above"} data-remainder>${t("give_back.uw_left").replace("{amount}", this.#money(rest))}</p>` : nothing}<wt-button
          variant=${this.lostCard === null ? "primary" : "secondary"}
          data-choice="refund"
          ${ignoreEarlyPress()}
          .disabled=${this.busy || (barred && saved === null)}
          @click=${selected.send}
          >${refundText(this.#money(selected.most))}</wt-button
        >`;
    return {
      refund,
      showLeft: !selected || compareDecimal(decimal(selected.most), decimal(left)) > 0,
      body: html`
        ${
          amount === null && !allowed && positive(left) && (positive(now) || held !== null)
            ? html`<p data-no-cash>${t("give_back.uw_no_cash")}</p>`
            : nothing
        }
        ${
          rows.length === 0
            ? nothing
            : wayLines(rows, selected?.id ?? "", currentLocale(), { busy: this.busy || barred })
        }
      `,
    };
  }
  #endChoices(correction: InvoiceCorrectionView) {
    const { fileNow, left } = correction;
    const nothingBack = !positive(correction.moneyBack) && !positive(correction.pending);
    const split = fileNow !== null && "vatBreakdown" in fileNow ? fileNow.vatBreakdown : null;
    const closes = fileNow !== null && "refusal" in fileNow && fileNow.closable;
    const stop = split !== null && positive(left);
    const end = (filed: CorrectionSplitLine[] | null) => () =>
      void this.#run(this.#end(filed), "give_back.uw_unknown_end");
    const cashKnown = this.#savedCash() === null;
    // `fileNow` is what the box would file at the last read; a refund counted since changes that.
    const finishes =
      correction === this.current && cashKnown && !nothingBack && (split !== null || closes);
    const waits =
      fileNow !== null && "refusal" in fileNow
        ? giveBackFilingMessage(fileNow.refusal, currentLocale(), {
            ...fileNow,
            fullInvoice: this.fullInvoice,
          })
        : "";
    const lines = [
      correction.reopenedBill ? t("give_back.reopened_bill") : "",
      // The red line above the foot's buttons already says it.
      waits === this.message ? "" : waits,
      finishes && closes ? t("give_back.uw_finish_unrecorded") : "",
    ].filter((line) => line !== "");
    return html`${lines.length > 0 ? html`<p data-file-refusal>${lines.join(" ")}</p>` : nothing}
    ${
      finishes
        ? this.#choice(
            stop ? "stop" : "finish",
            t(stop ? "give_back.uw_stop" : "give_back.uw_finish"),
            // Without a split, Finish closes it unrecorded; like Stop here, it gives no more back.
            stop || split === null
              ? t("give_back.uw_stop_hint").replace("{amount}", () =>
                  this.#withEarlier(correction.moneyBack),
                )
              : "",
            end(split),
            positive(left) || this.lostCard !== null ? "secondary" : "primary",
          )
        : nothing
    }
    ${
      nothingBack && this.lostCard === null && cashKnown
        ? this.#choice(
            "cancel",
            t("give_back.uw_cancel"),
            t(
              this.#nothingEarlier() ? "give_back.uw_cancel_hint" : "give_back.uw_cancel_rest_hint",
            ),
            end(null),
          )
        : nothing
    }`;
  }
  /** `amounts` of this correction with what the press that left it under way gave back besides. */
  #withEarlier(...amounts: string[]): string {
    const given = this.earlier?.given ?? [];
    return this.#money(sumOf([...amounts, ...given.map(({ amount }) => amount)]));
  }
  #nothingEarlier(): boolean {
    return !this.current.returned && (this.earlier?.given.length ?? 0) === 0;
  }
  #ending(correction: InvoiceCorrectionView): RefundEnding {
    return correctionEnding(
      correction,
      this.earlier,
      { all: this.#cashTotal, last: this.cashGiven, replayed: this.#cashReplayed },
      correction.corrective === undefined ? [] : sentCorrectiveLines(correction.corrective),
    );
  }
  #printerRefusal(): string {
    if (this.current.receiptPrint === undefined) return "";
    this.#printerAtFiling ??= this.receiptPrinter;
    return filingReceiptNote(this.current.receiptPrint, this.#printerAtFiling);
  }
  /** The buttons the window pins in its foot for what this view shows. */
  #foot(): RefundFoot {
    if (this.terminal !== null) return this.#terminalStep(this.terminal).footer;
    if (this.current.state !== "open")
      return endedFoot(
        { close: () => this.close(), findBill: () => this.findBill() },
        { error: this.#printerRefusal() },
        this.busy,
      );
    const endedLost = this.#endedLost;
    const said =
      endedLost && (this.busy || this.approvers !== null)
        ? {}
        : this.message !== ""
          ? { error: this.message, recovery: recoveryLinkOf(this.refused) }
          : endedLost || this.lostCard !== null
            ? { error: t(this.#refusedOnly() ? "give_back.uw_card_refused" : "give_back.lost") }
            : this.earlier?.foot;
    const refund = endedLost ? undefined : this.#payout(this.#sinceRead().now.left).refund;
    const close = html`<wt-button
      slot=${refund && !this.lostCard ? "cancel" : nothing}
      variant="secondary"
      data-close
      .disabled=${this.busy}
      @click=${() => this.close()}
      >${t("give_back.uw_close")}</wt-button
    >`;
    return this.lostCard === null && !endedLost
      ? refund
        ? {
            ...said,
            main: html`<wt-form-actions ?stacked=${this.#stacked}
              >${close}${refund}</wt-form-actions
            >`,
          }
        : { ...said, main: close }
      : {
          ...said,
          main: sendAgain(this.busy, () => (endedLost ? this.#settleParts() : this.#resendCard())),
          others: refund ? [close, refund] : [close],
        };
  }
  /** The card refunds of this correction answered here since `current` was read, and `current`
   * itself with each counted as its answer says: the same object while that changes no amount. */
  #sinceRead(): { now: InvoiceCorrectionView; answers: TenderRefundView[] } {
    const read = this.current;
    let now = read;
    const answers: TenderRefundView[] = [];
    for (const answer of this.#answers.values()) {
      const leg = read.legs.find(({ id }) => id === answer.id);
      if (leg === undefined ? !this.#sentHere.has(answer.id) : leg.state !== "pending") continue;
      answers.push(answer);
      const from = leg === undefined ? "left" : "pending";
      const to = COUNTED_IN[answer.state];
      if (from === to) continue;
      const amount = decimal(answer.appliedAmount);
      now = {
        ...now,
        [from]: subtractDecimal(decimal(now[from]), amount),
        [to]: sumOf([now[to], amount]),
      };
    }
    return { now, answers };
  }
  /** What the card company answered since the correction shown was read, which could not be read
   * again. */
  #unread(outcomes: readonly TenderRefundView[]) {
    return html`<p data-unread role="status">
      ${[
        ...outcomes.map((refund) =>
          askedAgainText({ ...refund, last4: this.#last4(refund.tenderId) }),
        ),
        t("tender_refund.read_failed"),
      ].join(" ")}
    </p>`;
  }
  #open() {
    const { now: correction, answers } = this.#sinceRead();
    const { left, pending } = correction;
    const payout = this.#payout(left);
    const said = correction.returned && elsewhereText(correction.returned);
    const told = !!said && [this.#foot().error].flat().includes(said);
    const none =
      !positive(correction.moneyBack) && !positive(pending) && !this.earlier?.given.length;
    const outcomes = answers.filter(({ state }) => state !== "pending");
    return html`<p data-back role="status" ?hidden=${said && none && !payout.refund}>
        ${t("give_back.uw_back")
          .replace("{back}", () => this.#withEarlier(correction.moneyBack))
          .replace("{gross}", () => this.#withEarlier(correction.gross))}
      </p>
      ${this.earlier?.collectionCancelled ? cancellationLines(told ? "0.00" : left, told ? "" : correction.returned).map((line) => html`<p role="status">${line}</p>`) : nothing}
      ${this.earlier?.collectionCancelled || told || !(said || payout.showLeft) ? nothing : html`<p data-left>${said || t("give_back.uw_left").replace("{amount}", () => this.#money(left))}</p>`}
      ${
        this.cashGiven === null
          ? nothing
          : html`<p data-cash-given role="status">
              ${cashToHandOver(this.cashGiven, this.#cashReplayed)}
            </p>`
      }
      ${
        positive(pending)
          ? html`<p data-pending>
              ${t("give_back.pending").replace("{amount}", () => this.#money(pending))}
            </p>`
          : nothing
      }
      ${outcomes.length > 0 && !this.busy ? this.#unread(outcomes.filter((o) => !o.returned || elsewhereText(o.returned) !== this.message)) : nothing}
      ${
        this.unanswered
          ? html`<p data-pending-status role="status">${t("give_back.pending_unanswered")}</p>`
          : nothing
      }
      ${this.#choice("check", t("give_back.check_again"), "", () => void this.#run(() => this.#checkAgain(), "give_back.read_failed"))}
      ${
        this.#savedCash() === null || this.busy || this.message !== ""
          ? nothing
          : html`<p data-cash-unknown role="status">${t("give_back.uw_unknown")}</p>`
      }
      ${payout.body} ${this.#endChoices(correction)}`;
  }
  #terminalNeeds(): GiveBackRight[] {
    return this.permissions.includes("sale.refund") ? [] : ["sale.refund"];
  }
  #terminalStep(step: Terminal) {
    return terminalStep(
      { expected: [{ kind: "refund", amount: step.target, way: step.row.tenderId }] },
      { ...step, sending: this.busy, needs: this.#terminalNeeds() },
      {
        confirm: (confirmed) => {
          this.terminal = { ...step, confirmed };
        },
        back: () => {
          this.terminal = null;
        },
        record: () => void this.#record(step),
      },
    );
  }
  #body() {
    if (this.terminal !== null) return this.#terminalStep(this.terminal).body;
    if (this.#endedLost) return lostParts(this.#lostParts());
    return this.current.state === "open"
      ? html`<div class="body-step">${this.#open()}</div>`
      : refundResult(this.#ending(this.current));
  }
  override render() {
    return html`<div class="body-step" data-under-way>${this.#body()}</div>
      ${leavingSheet(
        this.approvers === null
          ? nothing
          : html`<till-supervisor-override-dialog
              .sheet=${{ heading: t("give_back.approval_title"), prompt: t(this.#approverRight === "sale.refund" && this.#retry?.cashInstead ? "refund_payout.pin" : "give_back.approval_prompt") }}
              .authorizers=${this.approvers}
              .error=${this.pinError}
              .coverUnderlay=${this.coverUnderlay}
              @override-cancel=${(event: Event) => {
                event.stopPropagation();
                if (this.busy) return;
                this.#settle();
                this.#abandonCard();
              }}
              @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) =>
                this.#signedIn(event)}
            ></till-supervisor-override-dialog>`,
      )}`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "till-give-back-under-way": TillGiveBackUnderWay;
  }
}
