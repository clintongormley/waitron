import { focusPaymentError } from "./dish-pick-feedback.js";
import { LitElement, html, nothing, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import {
  baseStyles,
  draftScopeFor,
  FormFeedback,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
  terminalNotice,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-form-actions.js";
import { trackDialog } from "./track-dialog.js";
import { SidewaysFoot } from "./sideways-foot.js";
import { RefundDrawer } from "./refund-payout.js";
import { money, type EarlierPress, type RefundFoot } from "./give-back-result.js";
import { giveBackDialogStyles, typedAmountEntryStyles } from "./give-back-styles.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { TillApi } from "../api/client.js";
import type { AdjustmentReason } from "../api/payments-api.js";
import type { RoleEquipment, StaffMember } from "../api/device-session-api.js";
import type * as Give from "../api/give-back-types.js";
import { focusFirstControl, refundMaximum } from "./give-back-lines.js";
import { refundReadNotice } from "./give-back-read.js";
import {
  refundMessage,
  watchReceipt,
  readSaved,
  type WaitingBill,
  refundChoices,
  amountLimitError,
  formErrors,
  refundDetails,
  refundDetailsActions,
  refundMethodActions,
  refundPanel,
  refundPanelHeadings,
  refundTip,
  methodAmounts,
  refundWays,
} from "./give-back-form.js";
import {
  amountRefusal,
  blank,
  comparable,
  collectionRefusal,
  copyDraft,
  offeredWays,
  pickedTotal,
  refundLimit,
  exceedsOffer,
  refundRequest,
  positive,
  reasonAndNotes,
  stillOffered,
  tipReady,
  tipsOf,
  tickDish,
  usable,
  type Draft,
  type Field,
} from "./give-back-draft.js";
import { failedTillRead, type FailedReadView } from "../state/first-read.js";
import { APPROVER_REFUSALS } from "../state/late-send.js";
import { moneyPlus, refusalOf, typedMoney } from "../state/bill-payment.js";
import type { GiveBackSession } from "../state/give-back.js";
import { readRefundWithLost, type InvoiceCorrectionSession } from "../state/invoice-correction.js";
import type { InvoiceCorrectionView } from "../api/invoice-correction-types.js";
import type { TenderRefundSession } from "../state/tender-refund.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import {
  chosenDelivery,
  correctiveError,
  correctiveLine,
  correctiveMemory,
  withCorrective,
} from "./corrective-choice.js";
import "./give-back-under-way.js";
import type { GiveBackUnderWayApi, UnderWayNow } from "./give-back-under-way.js";
import { leavingSheet } from "./leaving-sheet.js";
import {
  approverRefusal,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "./supervisor-override-dialog.js";
import {
  NEEDS_APPROVER,
  RECEIPT_CHECK,
  afterCheck,
  approvalPrompt,
  approverRights,
  changedRefusal,
  receiptChanged,
  checkReceipt,
  checkRefusalText,
  doneStep,
  givenSoFar,
  holdingReload,
  lostAfter,
  lostStep,
  methodRefusal,
  panelResult,
  pressOf,
  readRefusalOf,
  readApprovers,
  recoveryLinkOf,
  refundedSince,
  refusalText,
  resendEnds,
  resendRefused,
  savedStep,
  sendRefusalOf,
  sendRefusalText,
  sentNow,
  signInEnded,
  stillStarting,
  terminalStep,
  terminalRequest,
  waitReasonText,
  waitsForCard,
  type Override,
  type Reread,
  type SendRefusal as Refusal,
  type Sending,
  type Done,
  type Step,
} from "./give-back-steps.js";

export type GiveBackApi = GiveBackUnderWayApi &
  Pick<TillApi, "readGiveBack" | "previewGiveBack" | "listAdjustmentReasons" | "listApprovers">;
export type { GiveBackAsk } from "../api/give-back-types.js";
export type GiveBackCloseDetail = { destination: "find-bill" };

@customElement("till-give-back-dialog")
export class TillGiveBackDialog extends LitElement {
  static override styles = [baseStyles, typedAmountEntryStyles, giveBackDialogStyles];
  @query("wt-dialog") private refundDialog?: WtDialog;
  @property({ attribute: false }) waitingBill?: WaitingBill;
  @state() private waiting?: TemplateResult;
  @property({ attribute: false }) billStatus?: import("./payment-taken.js").ReceiptRefundStatus;
  @property({ attribute: false }) refundBill!: (id: string, excess: string) => void;
  @property({ attribute: false }) api!: GiveBackApi;
  @property({ attribute: false }) session!: GiveBackSession;
  @property({ attribute: false }) corrections!: InvoiceCorrectionSession;
  @property({ attribute: false }) refunds!: TenderRefundSession;
  @property({ attribute: false }) capabilities: readonly string[] = [];
  @property({ attribute: false }) permissions: readonly string[] = [];
  @property() saleId = "";
  @property() invoiceNumber = "";
  @property() collectionNumber = "";
  @property() orderLabel = "";
  @property() namesLocale = "";
  @property({ type: Boolean }) fullInvoice = false;
  @property({ attribute: false }) receiptPrinter?: RoleEquipment;
  @property({ attribute: false }) tipOnly = false;
  @property({ attribute: false }) cancelCollectionId?: string;
  @state() private view: Give.GiveBackView | null = null;
  @state() private loadRefusal: Refusal | null = null;
  @state() private reasons: AdjustmentReason[] | null = null;
  @state() private reasonsLoading = false;
  @state() private reasonsFailure?: FailedReadView;
  @state() private purpose: Give.GiveBackPurpose | null = null;
  @state() private choosingWay = false;
  @state() private draft: Draft = blank();
  @state() private amountTyped = false;
  @state() private preview:
    { key: string; answer: Give.GiveBackPreview } | { key: string; refusal: Refusal } | null = null;
  @state() private active = true;
  readonly #drawer = new RefundDrawer(this, () => {
    if (this.sendRefusal?.code === "waiter_float.refund_at_till") this.sendRefusal = null;
  });
  readonly #feedback = new FormFeedback(this);
  readonly #sideways = new SidewaysFoot(this, "data-");
  @state() private confirming = false;
  @state() private changedWhileChecking = false;
  @state() private step: Step | null = null;
  @state() private sending = false;
  @state() private underWayNow: UnderWayNow = { busy: false, held: false };
  @state() private sendRefusal: Refusal | null = null;
  @state() private pendingStatus = "";
  @state() private approvers: StaffMember[] | null = null;
  @state() private pinError: ApproverRefusal | null = null;
  @state() private approval?: Sending;
  #previewRequest = 0;
  #lastStep = "";
  #lastHeld = false;
  #closeDestination?: GiveBackCloseDetail;
  readonly #corrective = correctiveMemory();
  #scope?: DraftScope<Draft>;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason) =>
    !this.#writing() &&
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";
  readonly #open = () => this.isConnected && this.active;
  readonly #lost = () => (this.step?.kind === "lost" ? this.step : null);
  readonly #writing = () => this.sending || this.underWayNow.busy;
  override connectedCallback(): void {
    super.connectedCallback();
    if (this.capabilities.includes("take-cash")) void this.#drawer.load(this.api);
    this.#showStep(savedStep(readSaved(this, true)));
    void this.#load();
    void this.#loadReasons();
    const { scope, coordinator } = draftScopeFor<Draft>(this, {
      id: this,
      current: () => this.draft,
      snapshot: copyDraft,
      equal: (a, b) => JSON.stringify(comparable(a)) === JSON.stringify(comparable(b)),
      restore: (value) => {
        this.draft = copyDraft(value);
        this.amountTyped = false;
      },
    });
    this.#scope = scope;
    this.#leave = coordinator;
    scope.commit(this.draft);
  }
  override disconnectedCallback(): void {
    void this.#drawer.load();
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }
  override updated(): void {
    const held =
      this.sending ||
      this.pendingStatus !== "" ||
      this.sendRefusal !== null ||
      this.approval !== undefined ||
      this.step?.kind === "lost" ||
      this.step?.kind === "done" ||
      this.underWayNow.held;
    if (held !== this.#lastHeld) {
      this.#lastHeld = held;
      this.dispatchEvent(
        new CustomEvent("give-back-held", { detail: { held }, bubbles: true, composed: true }),
      );
    }
    const step =
      this.step?.kind ??
      (this.view === null ? "" : this.choosingWay ? "way" : (this.purpose ?? "choice"));
    if (step === this.#lastStep) return;
    this.#lastStep = step;
    void focusFirstControl(this.shadowRoot!);
  }
  async #load(result?: TemplateResult | null): Promise<Give.GiveBackView | undefined> {
    this.loadRefusal = null;
    try {
      const view = tipsOf(await readRefundWithLost(this), this.tipOnly);
      const refresh = async (r: Done["decision"] | null) => this.#open() && this.#load(r?.line);
      if (!this.step) this.waiting = await refundMessage(view, this.waitingBill, refresh, result);
      this.view = view;
      if (this.cancelCollectionId) this.#fillCollection(this.view);
      else if (this.tipOnly && !this.purpose && tipReady(this.view, this.#offered("extra")))
        this.#choose("extra");
      return this.view;
    } catch (error) {
      if (result !== undefined) this.view = null;
      this.loadRefusal = readRefusalOf(error);
      return undefined;
    }
  }
  async #loadReasons(): Promise<void> {
    this.reasonsLoading = true;
    try {
      this.reasons = await this.api.listAdjustmentReasons();
      this.reasonsFailure = undefined;
    } catch (error) {
      this.reasonsFailure = failedTillRead(error, "adjust.reasons_error");
    }
    this.reasonsLoading = false;
  }
  #offered(purpose: Give.GiveBackPurpose): Give.GiveBackWay[] {
    if (this.cancelCollectionId) return this.view!.ways;
    return offeredWays(this.view!, purpose, this.capabilities.includes("take-cash"), this.tipOnly);
  }
  #way(): Give.GiveBackWay | undefined {
    if (!this.purpose) return undefined;
    return this.#offered(this.purpose).find((way) => way.way === this.draft.way && usable(way));
  }
  #limit() {
    const extra = this.purpose === "extra" ? this.#offered("extra") : [];
    return refundLimit(this.purpose, this.view!, this.draft, extra);
  }
  #extra(): string {
    const way = this.#way();
    return !this.#billExcess && this.purpose !== "extra" && this.draft.extraOn && way !== undefined
      ? way.extraLeft
      : "0.00";
  }
  #fillCollection(view: Give.GiveBackView): void {
    this.loadRefusal = collectionRefusal(view);
    if (this.loadRefusal) {
      this.#toChoice();
      this.view = null;
    } else this.#choose("goodwill", { amount: view.ways[0]!.moneyLeft, extraOn: true });
  }
  #choose(purpose: Give.GiveBackPurpose, filled: Partial<Draft> = {}): void {
    const offered = this.#offered(purpose);
    const way = offered.find(usable);
    this.purpose = purpose;
    this.choosingWay = false;
    this.pendingStatus = "";
    this.amountTyped = false;
    this.#drawer.attempted = false;
    this.#feedback.reset();
    this.changedWhileChecking = false;
    this.draft = {
      ...blank(),
      way: way?.way ?? "",
      amount: purpose === "extra" && way !== undefined ? way.extraLeft : "",
      ...filled,
    };
    this.#scope?.commit(this.draft);
    void this.#preview();
  }
  #back(): void {
    const proceed = this.cancelCollectionId ? this.#findBill : () => this.#toChoice();
    if (!this.#scope!.isDirty()) return proceed();
    void this.#leave!.request({ scopes: [this], reason: "navigation", proceed });
  }
  #toChoice(): void {
    this.purpose = null;
    this.choosingWay = false;
    this.draft = blank();
    this.preview = null;
    this.#previewRequest++;
    this.#scope?.commit(this.draft);
  }
  #set(change: Partial<Draft>): void {
    this.draft = { ...this.draft, ...change };
    this.sendRefusal = null;
    this.#scope?.changed();
    if (!["reasonId", "note", "outsideNote", "corrective"].some((key) => key in change))
      void this.#preview();
  }
  #pickPortions(line: Give.GiveBackLine, count: number): void {
    this.amountTyped = false;
    const portionCounts = { ...this.draft.portionCounts, [line.id]: count };
    this.#set({
      portionCounts,
      amount: pickedTotal(this.view!.lines, { ...this.draft, portionCounts }),
    });
  }
  #errors(details = false): Map<Field, string> {
    return formErrors(this.purpose, this.draft, this.#limit(), this.reasons, details);
  }
  #chosen(): boolean {
    const hasLines = this.purpose !== "dishes" || this.draft.lineIds.length > 0;
    return this.#way() !== undefined && hasLines;
  }
  #request(): Give.GiveBackRequest | null {
    const { purpose, draft, view } = this;
    if (purpose === null || !this.#chosen() || this.#errors().has("amount")) return null;
    const request = refundRequest(purpose, draft, this.#extra(), view!);
    if (purpose === "extra") request.amount = refundMaximum(this.#way()!.extraLeft, request.amount);
    if (this.cancelCollectionId) request.cancelCollectionId = this.cancelCollectionId;
    return request;
  }
  async #preview(): Promise<void> {
    const request = this.#request();
    const asked = ++this.#previewRequest;
    if (request === null) {
      this.preview = null;
      return;
    }
    const key = JSON.stringify(request);
    let next: NonNullable<typeof this.preview>;
    try {
      next = { key, answer: await this.api.previewGiveBack(this.saleId, request) };
    } catch (error) {
      next = { key, refusal: refusalOf(error) };
    }
    if (asked === this.#previewRequest) this.preview = next;
  }
  #key(): string | null {
    const request = this.#request();
    return request === null ? null : JSON.stringify(request);
  }
  #answer(): Give.GiveBackPreview | null {
    const shown = this.preview;
    return shown !== null && "answer" in shown && shown.key === this.#key() ? shown.answer : null;
  }
  #refusal(): Refusal | null {
    const shown = this.preview;
    return shown !== null && "refusal" in shown && shown.key === this.#key() ? shown.refusal : null;
  }
  async #confirm(): Promise<void> {
    this.#feedback.press();
    this.changedWhileChecking = false;
    this.sendRefusal = null;
    const pending = readSaved(this);
    if (pending?.sent?.manualConfirmed) return void (this.step = savedStep(pending));
    const cash = this.draft.way === "cash";
    if (cash && !this.#drawer.valid(this.api)) return;
    if (this.#errors().size > 0) return focusPaymentError(this.#feedback, this.shadowRoot!);
    const pressed = JSON.stringify(comparable(this.draft));
    const refundsSeen = this.view!.refundIds;
    if (this.#answer() === null) {
      this.confirming = true;
      await this.#preview();
      this.confirming = false;
      if (!this.#asPressed(pressed)) return;
      if (this.#answer()?.returned || positive(this.#answer()?.leftUnderWay ?? "0.00")) return;
    }
    const answer = this.#answer();
    if (answer === null) return;
    const request = this.#request()!;
    const ask: Give.GiveBackAsk = {
      ...(cash && this.#drawer.request),
      request: withCorrective(request, answer.corrective, this.draft.corrective),
      ...reasonAndNotes(this.reasons!, this.draft),
      expected: answer.parts,
      ...(answer.returned && { returned: answer.returned }),
      refundsSeen,
      leftUnderWay: moneyPlus(answer.leftUnderWay, answer.returned ?? "0.00"),
    };
    if (answer.manual) {
      // Once staff use the separate terminal, the box cannot stop the payout.
      this.confirming = true;
      const changed = await refundedSince(this.api, this.saleId, refundsSeen);
      this.confirming = false;
      if (!this.#asPressed(pressed)) return;
      if (changed) return this.#refused({ code: "give_back.changed" });
      this.step = terminalRequest(ask, answer.needs);
      return;
    }
    await this.#authorized(this.#submitting(ask, answer.needs));
  }
  #asPressed(pressed: string): boolean {
    if (!this.#open()) return false;
    this.changedWhileChecking = JSON.stringify(comparable(this.draft)) !== pressed;
    return !this.changedWhileChecking;
  }
  #pressing(
    send: (override?: Override) => Promise<Give.GiveBackOutcome>,
    way: string,
    needs: Give.GiveBackRight[],
    before?: string,
    rights = needs,
  ): Sending {
    return {
      send: async (override) => {
        const step = this.step;
        const terminal =
          step?.kind === "terminal" || !!(step?.kind === "lost" ? step.terminal : step?.retry);
        const outcome = await send(override);
        const withApprover = override !== undefined;
        this.#scope?.commit(this.draft);
        return {
          step: stillStarting(outcome)
            ? lostAfter({ way, needs, before }, readSaved(this)?.sent, this.#lost())
            : { kind: "done", outcome, way, notice: null, before, withApprover, terminal },
        };
      },
      rights,
      needs,
      way,
      before,
    };
  }
  #submitting(ask: Give.GiveBackAsk, needs: Give.GiveBackRight[]): Sending {
    return this.#pressing(
      (override) => this.session.submit(this.saleId, ask, override, needs),
      ask.request.cashInstead ? "cash" : ask.request.way,
      needs,
    );
  }
  async #record(step: Extract<Step, { kind: "terminal" }>): Promise<void> {
    if (!step.confirmed) {
      this.step = { ...step, attempted: true };
      return;
    }
    this.sendRefusal = null;
    await this.#authorized(this.#submitting({ ...step.ask, manualConfirmed: true }, step.needs));
  }
  async #authorized(sending: Sending): Promise<void> {
    if (sending.rights.length === 0) await this.#send(sending);
    else await this.#askApprover(sending);
  }
  async #askApprover(sending: Sending): Promise<void> {
    this.approval = sending;
    try {
      const approvers = await readApprovers(this.api, sending.rights);
      if (!this.#open()) return;
      this.approvers = approvers;
      this.pinError = null;
    } catch {
      this.#refused({ code: "approvers" }, sending.check);
    }
  }
  async #send(sending: Sending, override?: Override): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    this.pinError = null;
    let next: Sending | undefined;
    try {
      const sent = await holdingReload(this, () => sending.send(override));
      this.approvers = null;
      this.approval = undefined;
      this.#showStep(sent.step);
      next = sent.next;
    } catch (error) {
      this.#sendFailed(sending, error, override);
    } finally {
      this.sending = false;
    }
    if (next !== undefined && this.#open()) await this.#authorized(next);
  }
  #sendFailed(sending: Sending, error: unknown, override?: Override): void {
    const refusal = sendRefusalOf(error);
    if (signInEnded(this, refusal.code)) return;
    if (
      !sending.check &&
      (refusal.code === "network" || (refusal.code === "busy" && this.#lost() !== null))
    ) {
      this.approvers = null;
      this.approval = undefined;
      this.step =
        refusal.code === "busy"
          ? { ...this.#lost()!, said: t("give_back.busy") }
          : lostAfter(sending, readSaved(this)?.sent, this.#lost());
    } else if (override !== undefined && APPROVER_REFUSALS.has(refusal.code)) {
      this.pinError = approverRefusal(error, override.personId);
      if (this.step?.kind === "terminal") this.step = { ...this.step, retry: true };
    } else if (override === undefined && NEEDS_APPROVER.has(refusal.code))
      void this.#askApprover({
        ...sending,
        rights: approverRights(sending.needs, refusal.permission),
      });
    else if (override !== undefined && refusal.code === "authorization.not_permitted")
      this.#refused({ ...refusal, code: "override.not_permitted" }, sending.check);
    else this.#refused(refusal, sending.check);
  }
  #showStep(step: Step | null) {
    this.step = step;
    if (step?.kind === "done")
      void watchReceipt(
        step,
        this.waitingBill,
        () => this.#open() && this.step === step,
        () => this.requestUpdate(),
        (line) => this.#checkAgain(step, line),
      );
  }
  #refused(refusal: Refusal, check = false): void {
    this.approvers = null;
    this.approval = undefined;
    const step = this.step;
    refusal = { ...refusal, ...pressOf(step, this.view) };
    const read = receiptChanged(refusal.code) ? this.#load() : undefined;
    if (read) void this.#listReread(refusal, read);
    if (step?.kind === "done") {
      const notice = check ? checkRefusalText(refusal) : this.#sendRefusalText(refusal, true);
      this.step = {
        ...step,
        waiting: undefined,
        notice,
        refused: refusal,
        ...(read && { reread: undefined }),
      };
      return;
    }
    if (check) {
      this.pendingStatus = checkRefusalText(refusal);
      return;
    }
    if (step?.kind === "lost" && resendEnds(step, refusal, this.view)) {
      const notice = this.#sendRefusalText(refusal, true);
      this.step = resendRefused(step, refusal, readSaved(this), notice);
      return;
    }
    if (step?.kind === "lost" && step.terminal)
      this.step = terminalRequest(step.terminal, step.needs, true);
    else if (step?.kind === "terminal" && step.confirmed) {
      this.step = { ...step, retry: true };
      if (refusal.code === "approvers") this.session.keepTerminal(this.saleId, step);
    } else this.step = null;
    if (refusal.code === "drawer.assignment_changed") return void this.#drawer.load(this.api, true);
    this.sendRefusal = read ? { ...refusal, reading: true } : refusal;
    if (read) void this.#showChanged(refusal, read);
  }
  async #listReread(refusal: Refusal, read: Reread): Promise<void> {
    const reread = (await read)?.refundIds;
    const step = this.step;
    if (step?.kind === "done" && step.refused === refusal) this.step = { ...step, reread };
  }
  async #showChanged(refusal: Refusal, read: Reread): Promise<void> {
    const before = this.view;
    this.confirming = true;
    const now = await read;
    this.confirming = false;
    if (!this.#open()) return;
    if (before && now) {
      this.draft = stillOffered(before.lines, now.lines, this.draft, this.amountTyped);
      this.#scope?.changed();
    }
    this.sendRefusal = changedRefusal(refusal, now);
    if (this.view) await this.#preview();
  }
  #sendRefusalText(refusal: Refusal, moved = false): string {
    return sendRefusalText(refusal, this.fullInvoice, this.view, moved);
  }
  #checkAgain(step: Done, decision?: Done["decision"]): Promise<void> {
    const { saleId, session } = this;
    return this.#send({
      send: async (override) => {
        const check = await session.checkRest(saleId, override, this.#open);
        const preview = check.state === "completed" ? check.preview : null;
        const after = afterCheck(step, check, decision);
        return {
          step: after,
          ...(preview !== null && {
            next: this.#pressing(
              (approver) => session.sendRest(saleId, preview, step.reread, approver),
              step.way,
              preview.needs,
              givenSoFar(after),
            ),
          }),
        };
      },
      ...RECEIPT_CHECK,
      way: step.way,
    });
  }
  #checkPending(): Promise<void> {
    this.pendingStatus = "";
    this.sendRefusal = null;
    return this.#send({
      send: async (override) => {
        const { view, status } = await checkReceipt(this, this.#open, override);
        if (view) this.view = tipsOf(view, this.tipOnly);
        this.pendingStatus = status;
        return { step: null };
      },
      ...RECEIPT_CHECK,
    });
  }
  #closed(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget) return;
    this.active = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.dispatchEvent(
      new CustomEvent("give-back-close", {
        detail: this.#closeDestination,
        bubbles: true,
        composed: true,
      }),
    );
  }
  get #billExcess() {
    const bill = !this.tipOnly && this.view?.billExtra;
    return bill && positive(bill.overpaid) ? bill : undefined;
  }
  #choices(view: Give.GiveBackView) {
    return refundChoices(view, this.#billExcess, {
      tipOnly: this.tipOnly,
      choose: (purpose) => this.#choose(purpose),
      refundBill: this.refundBill,
      waitText: this.#waitText,
      billStatus: this.billStatus,
      waiting: this.waiting,
      pending: this.pendingStatus,
      sent: this.sendRefusal,
      message: this.sendRefusal ? this.#sendRefusalText(this.sendRefusal) : "",
      check: () => void this.#checkPending(),
      sending: this.sending,
    });
  }
  #next(): void {
    this.#feedback.press();
    this.choosingWay = this.#errors(true).size === 0;
    if (!this.choosingWay) void focusPaymentError(this.#feedback, this.shadowRoot!);
  }
  #details(view: Give.GiveBackView, purpose: Give.GiveBackPurpose) {
    const blocked = this.#refusal();
    if (blocked?.field === "cancelCollectionId")
      return { body: refundReadNotice(blocked, this.fullInvoice) };
    const limit = this.#limit();
    const own = this.#errors(true);
    const shownOwn = this.#feedback.attempted ? own : new Map<Field, string>();
    const errors = new Map<Field, string>(shownOwn);
    const shown = this.sendRefusal;
    if (amountRefusal(shown)) errors.set("amount", refusalText(shown!, this.fullInvoice, view));
    return {
      body: refundDetails({
        purpose,
        view,
        draft: this.draft,
        fixed: !!this.cancelCollectionId,
        amountTyped: this.amountTyped,
        namesLocale: this.namesLocale,
        allocation: this.#answer()?.parts.find((part) => part.kind === "correction")?.allocation,
        limit: money(limit.amount),
        reserveError: amountLimitError(limit),
        reasons: this.reasons,
        reasonsLoading: this.reasonsLoading,
        reasonsFailure: this.reasonsFailure,
        errors,
        onTick: (line, checked) =>
          this.#set(tickDish(view.lines, this.draft, line, checked, this.amountTyped)),
        onPortions: (line, count) => this.#pickPortions(line, count),
        reasonText: this.#waitText,
        onAmount: (amount) => {
          this.amountTyped = true;
          this.#set({ amount });
        },
        onEnter: () => pressIfEnabled(this.shadowRoot!.querySelector("[data-next]")),
        onReason: (reasonId) => this.#set({ reasonId, note: "" }),
        onNote: (note) => this.#set({ note }),
        onRetry: () => this.#loadReasons(),
      }),
      footer: refundDetailsActions(
        this.cancelCollectionId ? moneyPlus(this.draft.amount, this.#extra()) : this.draft.amount,
        own.has("amount") || errors.has("amount"),
        shownOwn.size === 0 && !own.has("reason") && !own.has("note"),
        shownOwn.size > 0,
        () => this.#next(),
      ),
    };
  }
  #method(purpose: Give.GiveBackPurpose) {
    const answer = this.#answer();
    const refusal = this.#refusal();
    const sent = this.sendRefusal;
    const amount = typedMoney(this.draft.amount);
    const request = this.#request();
    const paid = purpose === "extra" ? request?.amount : request?.cashAmount;
    const way = this.#way();
    const cash = this.draft.way === "cash";
    const split = purpose !== "extra" && exceedsOffer(amount, way);
    const waiting = split && !answer && !refusal;
    const { left, total, correct } = methodAmounts(answer, amount, paid, this.#extra(), split);
    this.#drawer.uncounted = correct;
    const changed = receiptChanged(sent?.code);
    const noDish = changed && purpose === "dishes" && this.draft.lineIds.length === 0;
    const ownAmountError = noDish ? undefined : this.#errors().get("amount");
    const invalidAmount = ownAmountError !== undefined || amountRefusal(refusal);
    const onCorrective = correctiveError(answer?.corrective, this.draft.corrective, sent);
    const message =
      sent !== null && (onCorrective === "" || sent.manualConfirmed)
        ? this.#sendRefusalText(sent)
        : refusal !== null
          ? refusalText(refusal, this.fullInvoice, this.view)
          : this.changedWhileChecking
            ? t("give_back.changed_while_checking")
            : "";
    return {
      correct,
      body: html`${refundWays(this.#offered(purpose), {
        purpose,
        requested: amount,
        returned: answer?.returned,
        correct,
        includeExtra: positive(this.#extra()),
        drawer: this.#drawer.field(this.confirming || this.sending),
        busy: this.confirming || this.sending,
        draft: this.draft,
        set: (change) => this.#set(change),
        reasonText: this.#waitText,
      })}
      ${this.cancelCollectionId || this.#billExcess ? nothing : refundTip(purpose, way, this.draft.extraOn, (extraOn) => this.#set({ extraOn }))}
      ${correctiveLine(
        answer?.corrective,
        this.draft.corrective,
        this.#corrective,
        onCorrective,
        (delivery) =>
          this.#set({ corrective: chosenDelivery(answer?.corrective, delivery) ?? null }),
      )}`,
      footer: refundMethodActions(
        methodRefusal(
          message || (way?.way === "cash" ? this.#drawer.error : ""),
          ownAmountError,
          changed,
          invalidAmount || amountRefusal(sent),
        ),
        recoveryLinkOf(sent ?? refusal),
        total === null ? null : money(total),
        answer !== null,
        this.confirming || this.sending || (cash && this.#drawer.loading),
        (cash && this.#drawer.blocked()) || waiting || !this.#chosen() || invalidAmount,
        () => void this.#confirm(),
        left,
        {
          cancelling: !!this.cancelCollectionId,
          way: this.draft.way,
          returned: answer?.returned,
          correct,
          fullInvoice: this.fullInvoice,
        },
      ),
    };
  }
  #stepBody(step: Step) {
    if (step.kind === "lost")
      return lostStep(step, this.#wayOf(step), this.sending, {
        close: this.#close,
        resend: () =>
          void this.#send(
            this.#pressing(
              (override) => this.session.resend(this.saleId, override, step.ids),
              step.way,
              step.needs,
              step.before,
              [],
            ),
          ),
      });
    if (step.kind === "terminal")
      return terminalStep(
        step.ask,
        {
          ...step,
          sending: this.sending,
          refused: this.sendRefusal,
          recordOnly: step.retry && step.confirmed,
          fullInvoice: this.fullInvoice,
          view: this.view,
        },
        {
          confirm: (confirmed) => {
            if (step.retry) this.session.keepTerminal(this.saleId, step, confirmed);
            this.step = { ...step, confirmed };
          },
          back: () => {
            this.step = null;
          },
          record: () => void this.#record(step),
        },
      );
    const underWay = this.#underWayOf(step);
    return doneStep(
      step,
      this.#wayOf(step),
      this.sending,
      {
        close: this.#close,
        findBill: this.#findBill,
        retry: (sent) => void this.#authorized(this.#submitting(sent, sent.needs)),
        checkAgain: () => void this.#checkAgain(step),
      },
      underWay === null ? undefined : (earlier) => this.#underWay(underWay, earlier),
      this.fullInvoice,
      this.receiptPrinter,
      this.cancelCollectionId,
    );
  }
  #underWayOf(step: Step | null): InvoiceCorrectionView | null {
    if (step === null) return this.view?.underWay ?? null;
    return step.kind === "done" && !waitsForCard(step.outcome) ? step.outcome.underWay : null;
  }
  readonly #wayOf = (step: { way: string }) => this.view?.ways.find((row) => row.way === step.way);
  readonly #waitText = (r: Give.GiveBackWaitReason) =>
    waitReasonText(r, this.fullInvoice, this.view);
  readonly #close = () => void this.refundDialog?.requestClose("cancel");
  readonly #findBill = () => {
    this.#closeDestination = { destination: "find-bill" };
    this.refundDialog?.closeAfter("saved");
  };
  readonly #coverRefund = (covered: boolean) =>
    this.refundDialog?.toggleAttribute("data-approval-covered", covered);
  #underWay(correction: InvoiceCorrectionView, earlier: EarlierPress | null = null) {
    return html`<till-give-back-under-way
      .api=${this.api}
      .saleId=${this.saleId}
      .fullInvoice=${this.fullInvoice}
      .receiptPrinter=${this.receiptPrinter}
      .correction=${correction}
      .earlier=${earlier}
      .corrections=${this.corrections}
      .refunds=${this.refunds}
      .coverUnderlay=${this.#coverRefund}
      .capabilities=${this.capabilities}
      .permissions=${this.permissions}
      .close=${this.#close}
      .findBill=${this.#findBill}
      @give-back-busy=${(event: CustomEvent<UnderWayNow>) => {
        event.stopPropagation();
        this.underWayNow = event.detail;
        if (event.detail.busy) this.sendRefusal = null;
      }}
    ></till-give-back-under-way>`;
  }
  #body(): { body: TemplateResult; footer?: RefundFoot } {
    const underWay = this.#underWayOf(null);
    if (underWay !== null) {
      const foot = this.sendRefusal && { error: this.#sendRefusalText(this.sendRefusal, true) };
      const collectionCancelled = !!underWay.collectionCancelled;
      const earlier =
        collectionCancelled || foot
          ? { collectionCancelled, given: [], cash: "0.00", foot: foot ?? {} }
          : null;
      return { body: this.#underWay(underWay, earlier) };
    }
    if (this.view !== null) return this.#choices(this.view);
    return {
      body: refundReadNotice(this.loadRefusal, this.fullInvoice, () => void this.#load()),
    };
  }
  override render() {
    const purpose = this.step === null && this.#underWayOf(null) === null ? this.purpose : null;
    const form =
      this.step !== null
        ? this.#stepBody(this.step)
        : purpose && this.view
          ? this.choosingWay
            ? this.#method(purpose)
            : this.#details(this.view, purpose)
          : this.#body();
    const underWay = this.#underWayOf(this.step) !== null;
    const { heading, backLabel, backName, subtitle, wrapBack } = refundPanelHeadings(
      purpose,
      this.choosingWay,
      underWay,
      {
        collection: this.cancelCollectionId ? this.collectionNumber : undefined,
        correction:
          "correct" in form && !!form.correct && (this.fullInvoice ? "invoice" : "receipt"),
        tipOnly: this.tipOnly,
        receipt: this.invoiceNumber,
        place: this.orderLabel,
        amount: this.draft.amount,
        view: this.view,
        extra: purpose ? this.#extra() : "0.00",
      },
      panelResult(this.step, underWay, this.underWayNow.title, this.fullInvoice),
    );
    return html`<wt-dialog
        ${trackDialog()}
        full-screen
        .open=${this.active}
        aria-label=${heading}
        .dismissible=${!this.#writing()}
        .beforeClose=${this.#scope ? this.#beforeClose : undefined}
        @wt-close=${(event: Event) => this.#closed(event)}
      >
        ${refundPanel(
          heading,
          subtitle,
          this.step?.kind === "terminal" ? "" : backLabel,
          backName,
          html`${this.active && !underWay && (!this.step || this.step.kind === "terminal") ? keyed(this.choosingWay ? this.view : null, html`${terminalNotice(this.api, this.saleId, currentLocale(), this.step ? sentNow(this.step.ask) : undefined, true)}`) : nothing}${form.body}`,
          underWay ? this.underWayNow.foot : form.footer,
          this.#writing() || this.confirming,
          () => {
            if (this.step !== null || this.purpose === null || (this.tipOnly && !this.choosingWay))
              void this.refundDialog?.requestClose("navigation");
            else if (this.choosingWay) this.choosingWay = this.confirming || this.sending;
            else this.#back();
          },
          (event) =>
            submitOnEnter(
              event,
              this.shadowRoot!.querySelector<HTMLElement>("[data-next], [data-submit]"),
            ),
          wrapBack,
          this.#sideways.matches,
        )} </wt-dialog
      >${leavingSheet(
        this.approvers === null
          ? nothing
          : html`<till-supervisor-override-dialog
              .sheet=${{ heading: this.cancelCollectionId ? [this.collectionNumber, fill(t("cancel_item.refund"), { amount: money(moneyPlus(this.draft.amount, this.#extra())) })].filter(Boolean).join(" · ") : t("give_back.approval_title"), prompt: t(approvalPrompt(this.#request()?.cashInstead === true || this.#lost()?.cashInstead === true, this.approval?.rights)) }}
              .authorizers=${this.approvers}
              .error=${this.pinError}
              .coverUnderlay=${this.#coverRefund}
              @override-cancel=${(event: Event) => {
                event.stopPropagation();
                if (this.sending) return;
                this.approvers = null;
                this.approval = undefined;
                try {
                  this.session.abandon(this.saleId);
                } catch {
                  // The next press reads the storage again and says if it cannot.
                }
              }}
              @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) => {
                event.stopPropagation();
                const approval = this.approval;
                if (approval !== undefined && !this.sending)
                  void this.#send(approval, event.detail);
              }}
            ></till-supervisor-override-dialog>`,
      )}`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "till-give-back-dialog": TillGiveBackDialog;
  }
}
