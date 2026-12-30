import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { PendingDiscountView } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import { isNetworkFailure } from "../api/client.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { AdjustmentPreview, BillParty } from "../api/payments-api.js";
import type { StaffMember } from "../api/device-session-api.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import type { CounterError } from "./counter-error.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { AdjustDetail } from "../screens/till-table-order-screen.js";
import type { PutBackCommand } from "../api/take-offs-api.js";
import {
  NO_DISCOUNTS,
  type PutBackDetail,
  type RemoveDiscountDetail,
} from "../widgets/bill-discount-row.js";
import type { DiscountCheckDetail, DiscountCheckView } from "../widgets/discounts-check-dialog.js";
import { approverRefusal, type ApproverRefusal } from "../widgets/supervisor-override-dialog.js";
import { billGross, lineAdjustTarget } from "./adjust-target.js";
import {
  checkWording,
  checkWords,
  discountsOf,
  type CheckWording,
  type NoLongerApplies,
} from "./discount-check-words.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./draft-sync.js";
import { APPROVER_REFUSALS } from "./late-send.js";
import {
  pastLimitsOf,
  pastLimitWords,
  refusedPastLimits,
  type PastLimits,
  type PastLimitWording,
} from "./past-limit-words.js";

export interface DiscountRemoval {
  api: Pick<TillApi, "removeDiscount" | "putBack" | "listApprovers">;
  orderId: string;
  /** The bill's party, whose new revision a put-back answers with; unset where none is kept. */
  partyId?: string | undefined;
  revision: number;
  expectedEdit: BillEditExpected | null;
  /** False once the person has left that bill, or the operator session has ended. */
  current: () => boolean;
  /** Reads the bill again, as after a comp. */
  reread: () => Promise<unknown>;
  lockEdits?: () => () => void;
  /** Saves the bill's changes, reads it again, then runs `saved`; unset when it has none. */
  save?: ((saved: () => void) => Promise<void>) | undefined;
}

type RemoveAnswer = Awaited<ReturnType<TillApi["removeDiscount"]>>;

type Write = (command: PutBackCommand, signal: AbortSignal) => Promise<RemoveAnswer>;

export interface BillDiscountsPorts {
  printOwedReceipt(id: string): void;
  settled(id: string, counter: boolean, invoice: NonNullable<RemoveAnswer["invoice"]>): void;
  recover(id: string, counter: boolean, error: unknown, current: () => boolean): Promise<boolean>;
  /** The bill the table screen (`counter` false) or the counter's basket shows; null for none. */
  removal(counter: boolean): DiscountRemoval | null;
  /** Sends a Remove as the till sends its other bill writes: again while the box does not answer,
   * with reloads held until it has. */
  send(
    write: (signal: AbortSignal) => Promise<RemoveAnswer>,
    signal: AbortSignal,
    live: () => boolean,
  ): Promise<RemoveAnswer>;
  /** The party the box answered a Remove with. */
  noteParty(party: BillParty): void;
  refused(error: CounterError): void;
  /** The pending discounts of the bill `removal` acts on, as last read. */
  held(counter: boolean): readonly PendingDiscountView[];
  /** That bill's lines, as last read. */
  lines(counter: boolean): readonly TabLine[];
  /** Opens the Discount sheet, as its own Discount… would. */
  openComp(detail: AdjustDetail): void;
  /** False while the Discount sheet cannot open on that bill; absent, it can. */
  canReplace?(counter: boolean): boolean;
  /** True while the counter's order is placed and waiting for payment. */
  placed?(counter: boolean): boolean;
}

/** What the request the box refused gives the sheet. */
export interface CheckRequest {
  /** The counter's basket, not the table screen, holds the bill. */
  counter: boolean;
  wording?: CheckWording;
  /** Closes the window the request was sent from. */
  close?: () => void;
  /** Reads the bill again; the sheet is open meanwhile. */
  reread?: () => Promise<unknown>;
  /** Runs once the sheet closes, by Back or by its last discount going; not when another
   * refusal's sheet takes its place. */
  closed?: () => void;
}

interface Check {
  counter: boolean;
  asked: readonly NoLongerApplies[];
  wording?: CheckWording;
  closed?: () => void;
  /** The bill's `DiscountRemoval.current` when the sheet opened. */
  current?: () => boolean;
  /** The discount whose Give a different discount opened a Discount sheet that was dismissed. */
  focusReplace?: string | null;
}

type RemoveRefusal = "adjust.unconfirmed" | { code: string };

const saidOf = (error: RemoveRefusal) =>
  typeof error === "string" ? t(error) : codeMessage(error.code);

const refusalOf = (error: unknown): RemoveRefusal => {
  const code = (error as { code?: string } | undefined)?.code;
  return code === undefined && isNetworkFailure(error)
    ? "adjust.unconfirmed"
    : { code: code ?? "server.internal" };
};

/** The PIN step's words for a Remove (`removing`) and for a discount given (`giving`). */
const PIN_WORDING = {
  removing: {
    over: "bill_discount.approval_over",
    past: "bill_discount.approval_past",
    unknown: "adjust.approval_any",
    billLimit: "adjust.approval_bill_limit",
  },
  giving: {
    over: "bill_discount.giving_over",
    past: "bill_discount.giving_past",
    unknown: "adjust.approval_any",
    billLimit: "adjust.approval_bill_limit",
  },
} as const satisfies Record<string, PastLimitWording>;

/** The PIN step a Remove waits on: who may approve, a wrong PIN's refusal and what it says. */
export interface RemoveApprovalView {
  authorizers: StaffMember[];
  error: ApproverRefusal | null;
  prompt: string;
}

interface Asking {
  counter: boolean;
  discountId: string;
  /** The bill as sent with the refusal `past` came from; a PIN approves only that revision. */
  removal: DiscountRemoval;
  past: PastLimits;
  /** The sheet was open under the PIN step as it opened; a swipe already begun can still close it. */
  overSheet: boolean;
  /** The bill moved under an earlier PIN, so `past` was asked for again. */
  changed: boolean;
  authorizers: StaffMember[];
  error: ApproverRefusal | null;
  /** A PIN is out; until its answer, closing the step only hides it. */
  sending: boolean;
  dismissed: boolean;
  refused: (error: RemoveRefusal) => void;
  settle: (removed: boolean) => void;
}

/** The refusal the sheet asks about. */
export const NO_LONGER_APPLIES = "adjustment.no_longer_applies";

/** Remove on a bill's discounts, and the counter order's discounts as last read. */
export class BillDiscountsController implements ReactiveController {
  readonly #host: ReactiveControllerHost;
  readonly #ports: BillDiscountsPorts;
  #removing: string | null = null;
  #counter: {
    orderId: string;
    discounts: readonly PendingDiscountView[];
  } | null = null;
  #check: Check | null = null;
  #refused: { discountId: string; error: RemoveRefusal } | null = null;
  #view: { inputs: readonly unknown[]; view: DiscountCheckView } | null = null;
  #asking: Asking | null = null;

  constructor(host: ReactiveControllerHost & EventTarget, ports: BillDiscountsPorts) {
    this.#host = host;
    this.#ports = ports;
    host.addController(this);
    host.addEventListener("remove-discount", (event) => {
      void this.remove((event as CustomEvent<RemoveDiscountDetail>).detail);
    });
    host.addEventListener("put-back", (event) => {
      void this.#putBack((event as CustomEvent<PutBackDetail>).detail.recordId);
    });
    const checked = (event: Event) => (event as CustomEvent<DiscountCheckDetail>).detail.discountId;
    host.addEventListener(
      "discount-check-remove",
      (event) => void this.#removeChecked(checked(event)),
    );
    host.addEventListener("discount-check-replace", (event) => {
      this.#refused = null;
      this.#giveDifferent(checked(event));
    });
    host.addEventListener("discount-check-close", () => this.#setCheck(null));
  }

  /** The sheet as it stands, or null while it is closed; the same view while what it shows is. */
  get check(): DiscountCheckView | null {
    const check = this.#check;
    if (check === null) return null;
    const held = this.#ports.held(check.counter);
    const withoutReplace = this.#ports.canReplace?.(check.counter) === false;
    const placed = withoutReplace && this.#ports.placed?.(check.counter) === true;
    const inputs = [
      check,
      held,
      this.#removing,
      this.#refused,
      withoutReplace,
      placed,
      currentLocale(),
    ];
    if (this.#view?.inputs.every((input, at) => input === inputs[at])) return this.#view.view;
    const view = this.#checkView(check, held, withoutReplace, placed);
    this.#view = { inputs, view };
    return view;
  }

  #checkView(
    check: Check,
    held: readonly PendingDiscountView[],
    withoutReplace: boolean,
    placed: boolean,
  ): DiscountCheckView {
    const wording = check.wording ?? checkWording("check");
    const refused = this.#refused;
    const focusReplace = check.focusReplace;
    const refocused =
      focusReplace != null &&
      !withoutReplace &&
      this.#removing === null &&
      check.asked.some((one) => one.discountId === focusReplace);
    return {
      heading: wording.heading(check.asked.length),
      back: wording.back,
      removing: this.#removing,
      ...(refocused ? { focusReplace } : {}),
      ...(withoutReplace ? { withoutReplace: true as const } : {}),
      ...(placed ? { removeOnly: t("discount_check.placed_remove_only") } : {}),
      ...(refused === null
        ? {}
        : {
            refused: { discountId: refused.discountId, said: saidOf(refused.error) },
          }),
      items: check.asked.map((asked) => {
        const takes = held.find((discount) => discount.id === asked.discountId)?.takes ?? null;
        const costs = asked.why === "cut_down" ? takes : null;
        return {
          discountId: asked.discountId,
          cutDown: asked.why === "cut_down",
          words: checkWords(asked, costs, takes),
        };
      }),
    };
  }

  /** Opens the sheet when `error` is a refusal because discounts on the bill no longer apply,
   * closes the request's window and reads the bill again, settling once read; false, leaving the
   * refusal to its usual words, for any other, for one listing none the sheet can ask about, and
   * for one naming a bill other than the one Remove acts on, since the sheet's Remove would send it
   * to the wrong bill. */
  ask(error: unknown, request: CheckRequest): Promise<true> | false {
    if ((error as { code?: unknown } | null | undefined)?.code !== NO_LONGER_APPLIES) return false;
    const asked = (discountsOf(error) ?? []).filter(
      (one): one is NoLongerApplies => one.why === "set_menu_gone" || one.why === "cut_down",
    );
    if (asked.length === 0) return false;
    const { counter, wording, closed } = request;
    const billId = (error as { workingOrderId?: unknown }).workingOrderId;
    const removal = this.#ports.removal(counter);
    const shown = removal?.orderId;
    if (typeof billId === "string" && shown !== undefined && billId !== shown) return false;
    this.#setCheck({ counter, asked, wording, closed, current: removal?.current });
    request.close?.();
    return Promise.resolve(request.reread?.()).then(() => true);
  }

  /** True while the sheet is open. */
  get asking(): boolean {
    return this.#check !== null;
  }

  /** Once the person has left the bill the sheet or the PIN step asks about, it closes as at a
   * sign-out. */
  hostUpdate(): void {
    if (this.#check?.current?.() === false || this.#asking?.removal.current() === false)
      this.reset();
  }

  /** Closes the sheet without running its request's `closed`, and the PIN step removing nothing,
   * as when the person signs out. */
  reset(): void {
    if (this.#asking !== null) this.#settle(false);
    this.#check = null;
    this.#refused = null;
    this.#host.requestUpdate();
  }

  /** A discount given in place of `discountId` was saved. */
  replaced(discountId: string): void {
    this.#drop(discountId);
  }

  async #removeChecked(discountId: string): Promise<void> {
    const check = this.#check;
    const asked = check?.asked.find((one) => one.discountId === discountId);
    if (check === null || asked === undefined) return;
    const refused = (error: RemoveRefusal) => this.#refusedOnSheet(discountId, error);
    if (await this.#send({ discountId, counter: check.counter }, refused)) {
      this.#drop(discountId);
      return;
    }
    const gone = !this.#ports.held(check.counter).some(({ id }) => id === discountId);
    if (gone && check.current?.() !== false) this.#drop(discountId);
  }

  /** The sheet keeps the discounts the bill read again still holds, and says why beside the one
   * refused; with none left it closes, and the bill says why. */
  #refusedOnSheet(discountId: string, error: RemoveRefusal): void {
    const check = this.#check;
    const held = check === null ? null : this.#ports.held(check.counter);
    const asked =
      check?.asked.filter((one) => held?.some((each) => each.id === one.discountId)) ?? [];
    if (check === null || asked.length === 0) {
      this.#setCheck(null);
      this.#ports.refused(error);
      return;
    }
    this.#setCheck({ ...check, asked });
    if (asked.some((one) => one.discountId === discountId)) this.#refused = { discountId, error };
  }

  #drop(discountId: string): void {
    const check = this.#check;
    if (check === null || !check.asked.some((one) => one.discountId === discountId)) return;
    const asked = check.asked.filter((one) => one.discountId !== discountId);
    this.#setCheck(asked.length === 0 ? null : { ...check, asked });
  }

  /** Opens a discount on what `discountId` was given on, while the till still finds it; else on
   * the bill. */
  #giveDifferent(discountId: string): void {
    const check = this.#check;
    if (check === null || this.#removing !== null) return;
    const lines = this.#ports.lines(check.counter);
    const target = this.#ports.held(check.counter).find((one) => one.id === discountId)?.target;
    const lineId = target === undefined || target.kind === "bill" ? null : target.lineId;
    const line = lines.find((one) => one.id === lineId);
    this.#check = { ...check, focusReplace: null };
    this.#ports.openComp({
      ...(line === undefined
        ? {
            kind: "discount",
            target: {
              lineId: null,
              name: t("adjust.whole_bill"),
              quantity: null,
              total: billGross(lines),
              unitTotal: null,
            },
          }
        : {
            kind: "comp",
            target: {
              ...lineAdjustTarget(line, lines, line.name ?? ""),
              ...(target?.kind === "set_menu" ? { setMenu: true } : {}),
            },
          }),
      ...(check.counter ? { counter: true } : {}),
      replacesDiscountId: discountId,
      // The check is drawn anew once the sheet closes, so the control that opened it is gone.
      refocus: () => {
        const now = this.#check;
        if (now === null) return;
        this.#check = { ...now, focusReplace: discountId };
        this.#host.requestUpdate();
      },
    });
  }

  #setCheck(check: Check | null): void {
    const was = this.#check;
    this.#check = check;
    this.#refused = null;
    this.#host.requestUpdate();
    if (check === null) was?.closed?.();
  }

  /** The discount whose Remove is out, if any; every Remove on the bill waits for it. */
  get removing(): string | null {
    return this.#removing;
  }

  noteCounter(order: { id: string; discounts: readonly PendingDiscountView[] }): void {
    this.#counter = { orderId: order.id, discounts: order.discounts };
  }

  counterFor(orderId: string): readonly PendingDiscountView[] {
    return this.#counter?.orderId === orderId ? this.#counter.discounts : NO_DISCOUNTS;
  }

  async remove(detail: RemoveDiscountDetail, refused?: (said: string) => void): Promise<boolean> {
    return this.#send(
      detail,
      refused === undefined ? undefined : (error) => refused(saidOf(error)),
    );
  }

  async #send(
    { discountId, counter }: RemoveDiscountDetail,
    refused: (error: RemoveRefusal) => void = (error) => this.#ports.refused(error),
  ): Promise<boolean> {
    if (this.#removing !== null) return false;
    const shown = this.#ports.removal(counter);
    if (shown === null) return false;
    const removal = { ...shown };
    this.#setRemoving(discountId);
    try {
      if (shown.save) {
        const save = { out: true, stored: false };
        await shown.save(() => {
          if (save.out) save.stored = true;
          else if (shown.current()) void this.#send({ discountId, counter }, refused);
        });
        save.out = false;
        if (!save.stored || !shown.current()) return false;
        Object.assign(removal, this.#ports.removal(counter));
      }
      const sent = await this.#attempt(counter, removal, discountId);
      if (typeof sent === "boolean") return sent;
      const past = refusedPastLimits(sent.error);
      if (past === null) {
        refused(refusalOf(sent.error));
        return false;
      }
      const limit = limited(TABLE_REQUEST_LIMIT_MS);
      const unlock = removal.lockEdits?.();
      let authorizers: StaffMember[];
      try {
        authorizers = await removal.api.listApprovers("adjustment.approve", {
          signal: limit.signal,
        });
      } catch (error) {
        if (removal.current()) refused(refusalOf(error));
        return false;
      } finally {
        limit.done();
        unlock?.();
      }
      if (!removal.current()) return false;
      return await new Promise<boolean>((settle) => {
        this.#asking = {
          counter,
          discountId,
          removal,
          past,
          overSheet: this.asking,
          changed: false,
          authorizers,
          error: null,
          sending: false,
          dismissed: false,
          refused,
          settle,
        };
        this.#host.requestUpdate();
      });
    } finally {
      this.#setRemoving(null);
    }
  }

  /** Puts back what `recordId` names among what has been taken off the bill on screen. */
  async #putBack(recordId: string): Promise<void> {
    if (this.#removing !== null) return;
    const shown = this.#ports.removal(false);
    if (shown === null) return;
    const removal = { ...shown };
    const { api, orderId, partyId } = removal;
    this.#setRemoving(recordId);
    try {
      const sent = await this.#attempt(false, removal, async (command, signal) => {
        const { revision, party } = await api.putBack(orderId, recordId, command, { signal });
        const known = party !== null && partyId !== undefined;
        return { revision, party: known ? { id: partyId, revision: party } : null };
      });
      if (typeof sent !== "boolean") this.#ports.refused(refusalOf(sent.error));
    } finally {
      this.#setRemoving(null);
    }
  }

  /** The PIN step a refused Remove waits on, or null while none does. */
  get approval(): RemoveApprovalView | null {
    const asking = this.#asking;
    if (asking === null || asking.dismissed) return null;
    const { authorizers, error, past, counter, changed } = asking;
    const words = pastLimitWords(past, this.#ports.held(counter), PIN_WORDING.removing);
    const prompt = changed ? `${t("bill_discount.approval_changed")} ${words}` : words;
    return { authorizers, error, prompt };
  }

  /** Whether the PIN step opened over the sheet, true still once the sheet has closed under it. */
  get approvalOverSheet(): boolean {
    return this.#asking?.overSheet ?? false;
  }

  /** What the Discount sheet says of the held discounts `preview` says the discount
   * takes past their limits; undefined when it names none. */
  givingWords(preview: AdjustmentPreview | null, counter: boolean): string | undefined {
    const past = pastLimitsOf(preview?.pastLimits);
    return past === null
      ? undefined
      : pastLimitWords(past, this.#ports.held(counter), PIN_WORDING.giving);
  }

  /** Sends the waiting Remove again with `approver`'s PIN, for the bill as the step shows it; a
   * wrong PIN keeps the step open. Once the box says that bill moved, the Remove is asked again
   * without the PIN, and a new refusal's figures stay on the step for a PIN of their own. */
  async approve(approver: { personId: string; pin: string }): Promise<void> {
    const asking = this.#asking;
    if (asking === null || asking.sending || asking.dismissed) return;
    asking.sending = true;
    try {
      await this.#approve(asking, approver);
    } finally {
      asking.sending = false;
      this.#host.requestUpdate();
    }
  }

  async #approve(asking: Asking, approver: { personId: string; pin: string }): Promise<void> {
    const sent = await this.#attempt(asking.counter, asking.removal, asking.discountId, approver);
    if (this.#asking !== asking) return;
    if (typeof sent === "boolean") return this.#settle(sent);
    const code = (sent.error as { code?: unknown } | undefined)?.code;
    if (code === "working_order.out_of_date") {
      return asking.dismissed ? this.#settle(false) : this.#askAgain(asking);
    }
    const past = refusedPastLimits(sent.error);
    if ((typeof code === "string" && APPROVER_REFUSALS.has(code)) || past !== null) {
      if (asking.dismissed) return this.#settle(false);
      if (past !== null) asking.past = past;
      asking.error = approverRefusal(
        past === null ? sent.error : { code: "authorization.not_permitted" },
        approver.personId,
      );
      this.#host.requestUpdate();
      return;
    }
    this.#settle(false);
    asking.refused(refusalOf(sent.error));
  }

  async #askAgain(asking: Asking): Promise<void> {
    const held = this.#ports.held(asking.counter);
    if (!held.some(({ id }) => id === asking.discountId)) return this.#settle(false);
    const shown = this.#ports.removal(asking.counter);
    if (shown === null) return this.#settle(false);
    const removal = { ...shown };
    const sent = await this.#attempt(asking.counter, removal, asking.discountId);
    if (this.#asking !== asking) return;
    if (typeof sent === "boolean") return this.#settle(sent);
    const past = refusedPastLimits(sent.error);
    if (past === null || asking.dismissed) {
      this.#settle(false);
      if (past === null) asking.refused(refusalOf(sent.error));
      return;
    }
    Object.assign(asking, { removal, past, changed: true, error: null });
    this.#host.requestUpdate();
  }

  /** Closes the PIN step. Before its PIN is sent that removes nothing; after, the box's answer
   * decides. */
  cancelApproval(): void {
    const asking = this.#asking;
    if (asking?.sending === true) {
      asking.dismissed = true;
      this.#host.requestUpdate();
      return;
    }
    this.#settle(false);
  }

  #settle(removed: boolean): void {
    const asking = this.#asking;
    this.#asking = null;
    this.#host.requestUpdate();
    asking?.settle(removed);
  }

  async #attempt(
    counter: boolean,
    removal: DiscountRemoval,
    asked: string | Write,
    approver?: { personId: string; pin: string },
  ): Promise<boolean | { error: unknown }> {
    const write: Write =
      typeof asked === "function"
        ? asked
        : (command, signal) =>
            removal.api.removeDiscount(
              removal.orderId,
              asked,
              { ...command, ...(approver === undefined ? {} : { approver }) },
              { signal },
            );
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    const unlock = removal.lockEdits?.();
    try {
      const observed = {
        expectedRevision: removal.revision,
        expectedEdit: removal.expectedEdit,
        submissionId: crypto.randomUUID(),
      };
      const answer = await this.#ports.send(
        (signal) => write(observed, signal),
        limit.signal,
        removal.current,
      );
      if (!removal.current()) {
        if (answer.invoice) this.#ports.printOwedReceipt(removal.orderId);
        return false;
      }
      this.#ports.noteParty(answer.party);
      if (answer.invoice) {
        this.#ports.settled(removal.orderId, counter, answer.invoice);
        if (counter) return true;
      }
      await removal.reread();
      return removal.current();
    } catch (error) {
      if (!removal.current()) return false;
      if ((error as { code?: string } | null)?.code === NO_LONGER_APPLIES) {
        if (!this.asking && (await this.ask(error, { counter, reread: removal.reread })))
          return false;
      } else if (await this.#ports.recover(removal.orderId, counter, error, removal.current))
        return true;
      await removal.reread();
      if (!removal.current()) return false;
      return { error };
    } finally {
      limit.done();
      unlock?.();
    }
  }

  #setRemoving(discountId: string | null): void {
    this.#removing = discountId;
    if (discountId !== null) this.#refused = null;
    this.#host.requestUpdate();
  }
}
