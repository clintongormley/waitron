import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { PendingDiscountView } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import { isNetworkFailure } from "../api/client.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { BillParty } from "../api/payments-api.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import type { CounterError } from "./counter-error.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { AdjustDetail } from "../screens/till-table-order-screen.js";
import { NO_DISCOUNTS, type RemoveDiscountDetail } from "../widgets/bill-discount-row.js";
import type { DiscountCheckDetail, DiscountCheckView } from "../widgets/discounts-check-dialog.js";
import { billGross, lineAdjustTarget } from "./adjust-target.js";
import {
  checkWording,
  checkWords,
  discountsOf,
  type CheckWording,
  type NoLongerApplies,
} from "./discount-check-words.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./draft-sync.js";

/** The bill a Remove acts on, as the screen showing it held it when Remove was pressed. */
export interface DiscountRemoval {
  api: Pick<TillApi, "removeDiscount">;
  orderId: string;
  revision: number;
  expectedEdit: BillEditExpected | null;
  /** False once the person has left that bill, or the operator session has ended. */
  current: () => boolean;
  /** Reads the bill again, as after a comp. */
  reread: () => Promise<unknown>;
}

type RemoveAnswer = Awaited<ReturnType<TillApi["removeDiscount"]>>;

export interface BillDiscountsPorts {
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
  /** Says, for a few seconds, what was removed. */
  removed(words: string): void;
  refused(error: CounterError): void;
  /** The pending discounts of the bill `removal` acts on, as last read. */
  held(counter: boolean): readonly PendingDiscountView[];
  /** That bill's lines, as last read. */
  lines(counter: boolean): readonly TabLine[];
  /** Opens the comp window as its own Comp or Discount would. */
  openComp(detail: AdjustDetail): void;
  /** False while the comp window cannot open on that bill; absent, it can. */
  canReplace?(counter: boolean): boolean;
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
}

type RemoveRefusal = "adjust.unconfirmed" | { code: string };

const saidOf = (error: RemoveRefusal) =>
  typeof error === "string" ? t(error) : codeMessage(error.code);

/** The refusal the sheet asks about. */
export const NO_LONGER_APPLIES = "adjustment.no_longer_applies";

/** Remove on a bill's discounts, and the counter order's discounts as last read. */
export class BillDiscountsController implements ReactiveController {
  readonly #host: ReactiveControllerHost;
  readonly #ports: BillDiscountsPorts;
  #removing: string | null = null;
  #counter: { orderId: string; discounts: readonly PendingDiscountView[] } | null = null;
  #check: Check | null = null;
  #refused: { discountId: string; error: RemoveRefusal } | null = null;
  #view: { inputs: readonly unknown[]; view: DiscountCheckView } | null = null;

  constructor(host: ReactiveControllerHost & EventTarget, ports: BillDiscountsPorts) {
    this.#host = host;
    this.#ports = ports;
    host.addController(this);
    host.addEventListener("remove-discount", (event) => {
      void this.remove((event as CustomEvent<RemoveDiscountDetail>).detail);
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
    const inputs = [check, held, this.#removing, this.#refused, withoutReplace, currentLocale()];
    if (this.#view?.inputs.every((input, at) => input === inputs[at])) return this.#view.view;
    const view = this.#checkView(check, held, withoutReplace);
    this.#view = { inputs, view };
    return view;
  }

  #checkView(
    check: Check,
    held: readonly PendingDiscountView[],
    withoutReplace: boolean,
  ): DiscountCheckView {
    const wording = check.wording ?? checkWording("check");
    const refused = this.#refused;
    return {
      heading: wording.heading(check.asked.length),
      back: wording.back,
      removing: this.#removing,
      ...(withoutReplace ? { withoutReplace: true as const } : {}),
      ...(refused === null
        ? {}
        : {
            refused: { discountId: refused.discountId, said: saidOf(refused.error) },
          }),
      items: check.asked.map((asked) => {
        const costs =
          asked.why === "cut_down"
            ? (held.find((discount) => discount.id === asked.discountId)?.takes ?? null)
            : null;
        return {
          discountId: asked.discountId,
          cutDown: asked.why === "cut_down",
          words: checkWords(asked, costs),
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

  /** Once the person has left the bill the sheet asks about, it closes as at a sign-out. */
  hostUpdate(): void {
    if (this.#check?.current?.() === false) this.reset();
  }

  /** Closes the sheet without running its request's `closed`, as when the person signs out. */
  reset(): void {
    this.#check = null;
    this.#refused = null;
    this.#host.requestUpdate();
  }

  /** The comp window saved a different discount in place of `discountId`. */
  replaced(discountId: string): void {
    this.#drop(discountId);
  }

  async #removeChecked(discountId: string): Promise<void> {
    const check = this.#check;
    const asked = check?.asked.find((one) => one.discountId === discountId);
    if (check === null || asked === undefined) return;
    const { removed } = checkWords(asked, null);
    const refused = (error: RemoveRefusal) => this.#refusedOnSheet(discountId, error);
    if (!(await this.#send({ discountId, removed, counter: check.counter }, refused))) return;
    if (this.#drop(discountId)) this.#ports.removed(removed);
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

  /** Takes `discountId`'s part off the sheet; true when that closed it. */
  #drop(discountId: string): boolean {
    const check = this.#check;
    if (check === null || !check.asked.some((one) => one.discountId === discountId)) return false;
    const asked = check.asked.filter((one) => one.discountId !== discountId);
    this.#setCheck(asked.length === 0 ? null : { ...check, asked });
    return asked.length === 0;
  }

  /** The comp window on what the discount was given on, while the till still finds it; else on
   * the bill. */
  #giveDifferent(discountId: string): void {
    const check = this.#check;
    if (check === null || this.#removing !== null) return;
    const lines = this.#ports.lines(check.counter);
    const target = this.#ports.held(check.counter).find((one) => one.id === discountId)?.target;
    const lineId = target === undefined || target.kind === "bill" ? null : target.lineId;
    const line = lines.find((one) => one.id === lineId);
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
        : { kind: "comp", target: lineAdjustTarget(line, lines, line.name ?? "") }),
      ...(check.counter ? { counter: true } : {}),
      replacesDiscountId: discountId,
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

  /** True once the box removed it and the bill has been read again, while still on that bill.
   * `refused`, when given, takes the words of a refusal in place of the bill's banner. */
  async remove(detail: RemoveDiscountDetail, refused?: (said: string) => void): Promise<boolean> {
    const removed = await this.#send(
      detail,
      refused === undefined ? undefined : (error) => refused(saidOf(error)),
    );
    if (removed) this.#ports.removed(detail.removed);
    return removed;
  }

  async #send(
    { discountId, counter }: RemoveDiscountDetail,
    refused: (error: RemoveRefusal) => void = (error) => this.#ports.refused(error),
  ): Promise<boolean> {
    if (this.#removing !== null) return false;
    const removal = this.#ports.removal(counter);
    if (removal === null) return false;
    this.#setRemoving(discountId);
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const observed = {
        expectedRevision: removal.revision,
        expectedEdit: removal.expectedEdit,
        submissionId: crypto.randomUUID(),
      };
      const answer = await this.#ports.send(
        (signal) => removal.api.removeDiscount(removal.orderId, discountId, observed, { signal }),
        limit.signal,
        removal.current,
      );
      if (!removal.current()) return false;
      this.#ports.noteParty(answer.party);
      await removal.reread();
      return removal.current();
    } catch (error) {
      if (!removal.current()) return false;
      await removal.reread();
      if (!removal.current()) return false;
      const code = (error as { code?: string } | undefined)?.code;
      refused(
        code === undefined && isNetworkFailure(error)
          ? "adjust.unconfirmed"
          : { code: code ?? "server.internal" },
      );
      return false;
    } finally {
      limit.done();
      this.#setRemoving(null);
    }
  }

  #setRemoving(discountId: string | null): void {
    this.#removing = discountId;
    if (discountId !== null) this.#refused = null;
    this.#host.requestUpdate();
  }
}
