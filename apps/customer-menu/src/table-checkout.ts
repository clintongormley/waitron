import { dishText } from "./customer-menu-dish.js";
import { pendingTableOrder, type CheckoutChanges, type tableDecision } from "./guest-table-send.js";
import { focusAbove, unavailableDish } from "./customer-menu-page-basket.js";
import { guestTipChoices } from "@waitron/ui/src/bill-money/guest-tip.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { amountRemainder, moneyPlus } from "@waitron/ui/src/bill-money/balance.js";
import { typedMoney } from "@waitron/ui/src/bill-money/amount-field.js";
import "@waitron/ui/src/components/wt-price-input.js";
import {
  decimal,
  subtractDecimal,
  resolveSnapshotText,
  guestTipAmount,
  formatMoney,
  isValidEmail,
  type guestMenuWords,
} from "@waitron/shared";
import { paymentStatusText } from "@waitron/ui/src/bill-money/part-paid.js";
import { formMessage } from "@waitron/ui-core/components/wt-form-actions";
import { createRef, ref } from "lit/directives/ref.js";
import { repeat } from "lit/directives/repeat.js";
import { html, nothing } from "lit";
import { postCollection, readPayment, type PaymentStatus } from "./collection-checkout.js";
import {
  chosenDishes,
  dishRowId,
  dishRows,
  guestDishRow,
  hasDiscount,
  keepPicks,
  myDishNames,
  myDishes,
} from "./table-checkout-dishes.js";
import type { GuestTable } from "./guest-table.js";
import { TableSplit } from "./table-split.js";

export type PhonePayment = PaymentStatus & { paymentId: string; payUrl: string | null };
type Attempt = {
  body: string;
  language: string;
  billId: string;
  amount: string;
  payment?: PhonePayment;
  changes?: CheckoutChanges & { sent: boolean; billId?: string };
  orderId?: string;
  stop?: "requested" | "sent";
};
type Sent = { what: { kind: string }; tip: string; receipt: { kind: string; email?: string } };
type Words = ReturnType<typeof guestMenuWords>;
type Bill = NonNullable<GuestTable["bill"]>;
/** The box's sum for the choice and prices `for`. Without `toBill` the phone's own sum stands.
 * `was` is the sum the guest last saw for the choice, at the bill's earlier prices. */
type BoxSum = { for: string; toBill?: string; waiting?: boolean; was?: string };

/** The choice, the bill's total and discount, and the prices of the dishes still owed. */
const priced = (bill: Bill, chosen: ReturnType<typeof chosenDishes>) => {
  const owed = bill.courses.flatMap(({ dishes }) => dishes.filter((d) => d.money === "owed"));
  return JSON.stringify([
    [chosen, bill.total, bill.discount],
    owed.map(({ lineId, quantity, price, discounted }) => [lineId, quantity, price, discounted]),
    bill.setMenus.filter(({ id }) => owed.some((d) => d.setMenu === id)).map((m) => m.price),
  ]);
};

/** The refusals after which the guest's choices stay, with the sentence each shows. */
const keepsChoices: Record<string, string> = {
  "payment.amount_changed": "payment.amount_changed",
  "payment.dishes_taken": "payment.dishes_taken",
  "bill.payment_in_progress": "payment.in_progress",
  "payment.in_progress": "payment.in_progress",
  "set_menu.moves_with_set_menu": "payment.dishes_taken",
  "request.invalid": "request.invalid",
  "split.none": "split.none",
  "split.too_many": "split.too_many",
};

/** Refusals of a split that leave its page open. */
const splitKeeps = ["split.exists", "bill.tip_not_allowed", "request.invalid", "unanswered"];

const tooLittleToSplit = (bill?: Bill) => !bill?.split && Number(bill?.owed) < 0.02;

export class TableCheckout {
  private bill?: GuestTable["bill"];
  private revealed?: "table" | "guest";
  private rate: number | null | "other" = null;
  private custom = "";
  private latest?: GuestTable;
  private kind?: "amount" | "everything" | "mine" | "dishes" | "split";
  private split = new TableSplit();
  private picks?: Map<string, number>;
  private box?: BoxSum;
  private picking = false;
  private checked?: { amount: boolean; tip: boolean; email: boolean };
  private balanceChanged = false;
  private form = createRef<HTMLElement>();
  private input = "";
  private medium = "none";
  private email = "";
  private attempt?: Attempt;
  private busy = false;
  private opening = false;
  private failure = "";
  private refusedBill?: string;
  private key = "";

  constructor(
    private visit: Promise<string | null>,
    private update: (resumed?: boolean) => void,
    private reload: (table?: GuestTable) => void,
    private changed: (id: string, reason: string) => void,
  ) {}

  private stoppedOrder?: string;
  private order?: { id: string; total: string; withdraw?: (back?: boolean) => void };

  recordChanges({
    submissionId,
    billId,
    changes,
    state,
  }: Awaited<ReturnType<typeof tableDecision>>) {
    if (!changes || this.attempt?.orderId !== submissionId) return;
    this.attempt.changes = { ...changes, billId, sent: state === "sent" };
    sessionStorage.setItem(this.key, JSON.stringify(this.attempt));
    this.update();
  }

  withdrawalFailed() {
    this.failure = "checkFailed";
    this.update();
  }

  closeOrderForm() {
    if (!this.order) return;
    if (this.attempt) this.order = undefined;
    else this.clear();
  }

  payOrder(
    id: string,
    { total, owed, needsWaiter }: { total: string; owed?: string; needsWaiter?: boolean },
    withdraw: (back?: boolean) => void,
  ) {
    if (needsWaiter === false && this.stoppedOrder === id) return withdraw(true);
    if (this.active && this.attempt?.orderId !== id) return;
    this.order = {
      id,
      total: owed ?? total,
      withdraw: needsWaiter === false ? withdraw : undefined,
    };
    this.kind = "everything";
    this.update();
  }

  get active() {
    return !!(this.bill || this.attempt || this.order);
  }

  async refresh(signal: AbortSignal): Promise<void> {
    const pass = await this.visit;
    if (!pass || signal.aborted || this.busy) return;
    if (!this.key) {
      this.key = "guest-pay:" + pass;
      this.attempt = JSON.parse(sessionStorage.getItem(this.key) ?? "null") as Attempt | undefined;
      if (this.attempt) this.update(true);
    }
    const attempt = this.attempt;
    if (!attempt || attempt.payment?.state === "paid") return;
    this.busy = true;
    try {
      sessionStorage.setItem(this.key, JSON.stringify(attempt));
      const payment = attempt.payment;
      if (payment && (attempt.stop === "sent" || (!attempt.stop && payment.payUrl))) {
        const status = await readPayment(payment.paymentId, signal);
        if (signal.aborted) return;
        Object.assign(payment, status);
      } else {
        const stop = attempt.stop === "requested" && payment;
        const url = "/_order/api/payments" + (stop ? "/" + stop.paymentId + "/stop" : "");
        const response = await postCollection(url, stop ? "{}" : attempt.body, pass);
        if (signal.aborted) return;
        if (!response.ok) {
          if (!stop && [400, 401, 409, 410].includes(response.status)) {
            this.refusedBill = attempt.billId;
            const { error } = (await response.json()) as {
              error: {
                code: string;
                params?: {
                  toBill?: string;
                  left?: number;
                  differences?: { key: string | null; what: string }[];
                };
              };
            };
            if (attempt.orderId && error.code === "order.changed") {
              this.clear();
              const differences = error.params?.differences;
              if (differences?.some(({ key, what }) => key === null && what === "not_on_menu"))
                return this.changed(attempt.orderId, "menuChanged");
              const missing = differences?.some(unavailableDish);
              return this.changed(attempt.orderId, missing ? "choiceChanged" : "order.changed");
            }
            const kept = keepsChoices[error.code];
            const code =
              error.code === "order.payment_in_flight"
                ? "payment.in_progress"
                : (kept ?? error.code);
            const left = error.params?.left;
            if (attempt.orderId && this.order) {
              sessionStorage.removeItem(this.key);
              this.attempt = undefined;
            } else if (kept && this.bill) {
              sessionStorage.removeItem(this.key);
              this.attempt = undefined;
              this.picking = !!this.picks;
              this.billChanged(this.latest);
              if (code === "split.none") this.leaveSplit();
              const { what } = (JSON.parse(attempt.body) as { table: Sent }).table;
              const chosen = this.picks && chosenDishes(this.bill, this.picks);
              const toBill = error.params?.toBill;
              // For everything, the right amount is what the refreshed bill owes.
              if (
                toBill &&
                chosen?.what.kind === "dishes" &&
                JSON.stringify(chosen.what) === JSON.stringify(what)
              )
                this.box = { for: priced(this.bill, chosen), toBill };
              this.reload();
            } else this.clear();
            if (left) this.split.atMost(left);
            this.failure = "pay." + code + (left ? "|" + left : "");
            if (
              code === "bill.closed" ||
              code === "payment.not_offered" ||
              code === "invoice_delivery.email_unavailable"
            )
              this.reload();
            return;
          }
          throw new Error();
        }
        attempt.payment = ((await response.json()) as { payment: PhonePayment }).payment;
        if (stop) {
          attempt.stop = "sent";
          attempt.payment.payUrl = null;
        }
      }
      this.failure = "";
      const state = attempt.payment!.state;
      if (state === "stopped" || state === "refunded") {
        if (attempt.orderId) {
          this.stoppedOrder = attempt.orderId;
          if (this.order?.withdraw && attempt.stop) {
            this.clearAttempt();
            return this.order.withdraw(true);
          }
          this.order?.withdraw?.();
          return this.clear();
        }
        this.clear();
        this.refusedBill = attempt.billId;
        this.failure = state === "refunded" ? "paymentRefunded" : "paymentStopped";
      } else {
        sessionStorage.setItem(this.key, JSON.stringify(attempt));
        const current = attempt.payment!;
        if (!payment?.payUrl && current.payUrl && state === "waiting" && !attempt.stop) {
          sessionStorage.setItem(
            "guest-payment:" + current.paymentId,
            location.pathname +
              "#" +
              encodeURIComponent(attempt.language) +
              "/payment/" +
              current.paymentId,
          );
          if (this.opening && !(attempt.orderId && current.declined))
            location.assign(current.payUrl);
          this.opening = false;
        }
      }
    } catch {
      this.failure = signal.aborted ? "" : "checkFailed";
    } finally {
      this.busy = false;
      this.update();
    }
  }

  private clearAttempt() {
    if (this.attempt?.payment)
      sessionStorage.removeItem("guest-payment:" + this.attempt.payment.paymentId);
    sessionStorage.removeItem(this.key);
    this.attempt = undefined;
  }

  private clear() {
    this.clearAttempt();
    const root = this.form.value?.getRootNode() as ShadowRoot | undefined;
    requestAnimationFrame(() => {
      if (!this.active) root?.querySelector<HTMLElement>("header .menu-title")?.focus();
    });
    this.bill = undefined;
    this.order = undefined;
    this.kind = undefined;
    this.split.reset();
    this.picks = this.box = undefined;
    this.picking = false;
    this.checked = undefined;
    this.balanceChanged = false;
    this.input = "";
    this.medium = "none";
    this.revealed = undefined;
    this.rate = null;
    this.custom = "";
    this.email = "";
    this.failure = "";
    this.update();
  }

  private leaveSplit() {
    this.revealed = undefined;
    this.failure = "";
    this.kind = undefined;
    this.split.reset();
  }

  private async sendSplit(page: Parameters<TableSplit["send"]>[0]) {
    const { bill } = page;
    const table = this.latest!;
    const answer = await this.split.send(page, table, this.visit);
    if (!answer) return;
    const older = answer.table && this.latest !== table;
    if (answer.table) {
      this.split.saved();
      if (answer.table.bill?.split) this.bill = answer.table.bill;
    } else {
      const { code } = answer.error!;
      if (code === "split.none") this.leaveSplit();
      else if (!splitKeeps.includes(code)) {
        this.clear();
        this.refusedBill = bill.billId;
      }
      this.failure = code === "split.exists" ? "" : "pay." + code;
    }
    this.reload(answer.table);
    // This answer can be older than a read that arrived while it was on its way.
    if (older) this.reload();
    this.update();
  }

  private line(text: Words["text"]) {
    const [code, left] = this.failure.split("|");
    const words = text[code + (left === "1" ? ".one" : "")] ?? text.checkFailed!;
    return words.replace("{n}", left ?? "");
  }

  private toBill(bill: Bill, chosen: ReturnType<typeof chosenDishes>) {
    return (this.box?.for === priced(bill, chosen) && this.box.toBill) || chosen?.toBill;
  }

  private amountChanged() {
    this.picking = true;
    if (this.failure !== "pay.payment.dishes_taken") this.failure = "pay.payment.amount_changed";
  }

  /** On a bill with a discount, asks the box what the ticked dishes cost, half a second after the
   * last change. Busy, refused or slow, it leaves the phone's own sum. */
  private ask(was?: string) {
    const bill = this.bill!;
    const chosen = this.picks ? chosenDishes(bill, this.picks) : null;
    const choice = priced(bill, chosen);
    if (this.box?.for === choice) return;
    this.box = undefined;
    if (!hasDiscount(bill) || chosen?.what.kind !== "dishes") return;
    const { lines } = chosen.what;
    const box: BoxSum = (this.box = { for: choice, waiting: true, was });
    setTimeout(async () => {
      if (this.box !== box) return;
      try {
        const response = await fetch("/_order/api/payments", {
          method: "POST",
          signal: AbortSignal.timeout(3000),
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + (await this.visit),
          },
          body: JSON.stringify({ billId: bill.billId, lines }),
        });
        const { toBill } = (await response.json()) as { toBill?: unknown };
        if (
          response.ok &&
          typeof toBill === "string" &&
          /^\d+\.\d\d$/.test(toBill) &&
          Number(toBill) > 0 &&
          Number(toBill) <= Number(bill.owed)
        )
          box.toBill = toBill;
      } catch {
        // No answer: the phone's own sum stands.
      }
      box.waiting = false;
      if (this.box === box && was && this.toBill(bill, chosen) !== was) this.amountChanged();
      this.update();
    }, 500);
  }

  billChanged(table?: GuestTable) {
    this.latest = table;
    const bill = table?.bill;
    const offered = table?.phonePayment;
    if (this.bill && !this.attempt) {
      const previous = this.bill;
      if (
        !bill ||
        bill.readerPending ||
        bill.tillOnly ||
        !!bill.payPrinted !== !!previous.payPrinted ||
        (bill.printed && !bill.payPrinted) ||
        bill.billId !== previous.billId ||
        !(Number(bill.owed) > 0)
      ) {
        this.clear();
      } else if (!offered) {
        this.refusedBill = bill.billId;
        this.clear();
        this.failure = "pay.payment.not_offered";
      } else {
        if (this.rate !== null && !bill.tips) {
          this.clear();
          this.failure = "pay.bill.tip_not_allowed";
        } else if (bill.owed !== previous.owed) {
          if (this.kind === "everything") this.failure = "pay.payment.amount_changed";
          if (this.kind === "amount") this.balanceChanged = true;
        }
        this.bill = bill;
        if (this.kind === "split") {
          if (
            this.form.value?.querySelector(
              ":is(.tips, .order-bar wt-button[variant=secondary], [data-tip], [class^=split]):focus-within",
            )
          )
            requestAnimationFrame(() => {
              const next = ".split-tip wt-button, .tips *, [data-amount], .order-bar wt-button";
              if (!this.form.value?.matches(":focus-within"))
                this.form.value?.querySelector<HTMLElement>(next)?.focus();
            });
          const said = this.split.moved(previous, bill);
          // What became of the split explains new sums better than the general line.
          const general = said === "pay.payment.amount_changed";
          if (said === "pay.split.none" || tooLittleToSplit(bill)) this.leaveSplit();
          if (said && !(general && this.failure.startsWith("pay.split."))) this.failure = said;
        }
        if (this.picks) {
          const before = chosenDishes(previous, this.picks);
          const shown = this.box?.waiting ? this.box.was : this.toBill(previous, before);
          const retained = keepPicks(bill, this.picks);
          const lost = [...this.picks].some(([key, count]) => retained.get(key) !== count);
          this.picks = retained;
          const after = chosenDishes(bill, retained);
          this.ask(shown);
          const due = this.toBill(bill, after);
          // While the box is asked, its answer tells a change of a sum the guest saw.
          const differs = !this.box?.waiting && due !== shown;
          if (lost) this.failure = "pay.payment.dishes_taken";
          if (lost || (shown && (differs || Number(due) > Number(bill.owed)))) this.amountChanged();
        }
      }
    }
    if (this.active) return;
    if (
      (bill?.payPrinted && this.failure === "pay.bill.closed") ||
      (offered && this.failure === "pay.payment.not_offered") ||
      bill?.billId !== this.refusedBill ||
      !Number(bill?.owed) ||
      (this.failure === "pay.payment.in_progress" && !Number(bill?.waiting))
    )
      this.failure = "";
  }

  refusal(bill: GuestTable["bill"], text: Words["text"]) {
    return bill && bill.billId === this.refusedBill && this.failure && !this.active
      ? this.line(text)
      : "";
  }

  button(bill: GuestTable["bill"], text: Words["text"], language: string) {
    if (
      !this.key ||
      !bill ||
      bill.readerPending ||
      !(Number(bill.owed) > 0) ||
      this.bill ||
      this.attempt ||
      bill.payments?.some((p) => ["starting", "waiting"].includes(p.state))
    )
      return;
    return html`<wt-button
      variant="primary"
      @click=${() => {
        this.bill = bill;
        if (bill.payPrinted) this.kind = "everything";
        this.failure = "";
        this.update();
      }}
      ><span class="order-summary"
        ><span>${text.pay}</span> <span>${formatMoney(bill.owed!, language)}</span></span
      ></wt-button
    >`;
  }

  get paid() {
    return this.attempt?.payment?.state === "paid";
  }

  private returnChoice?: TableCheckout["kind"];
  private focusTitle = (node?: Element) => {
    if (!(node instanceof HTMLElement)) return;
    const choice = this.returnChoice;
    this.returnChoice = undefined;
    requestAnimationFrame(() => {
      const row = choice && this.form.value?.querySelector(`[data-choice="${choice}"]`);
      (row?.shadowRoot?.querySelector("button") ?? node).focus();
    });
  };

  view(
    words: Words,
    venue: string | ReturnType<typeof html>,
    tableName?: string,
    outcome?: string,
    menuLanguage = words.language,
  ) {
    const attempt = this.attempt;
    const { text, language } = words;
    const payment = attempt?.payment;
    const declined = payment?.state === "waiting" && payment.declined && !attempt?.stop;
    const bill = this.bill;
    const waitingForOrder =
      this.paid && !!attempt?.orderId && pendingTableOrder()?.waiting === attempt.orderId;
    const paid = this.paid && !waitingForOrder;
    const changes = attempt?.changes;
    const empty = changes?.kept.length === 0;
    const names = (rows: CheckoutChanges["kept"]) =>
      rows
        .map((dish) =>
          dishText(
            {
              ...dish,
              name: resolveSnapshotText(dish.names, menuLanguage, language),
              ...(dish.unitName && {
                unit: resolveSnapshotText(dish.unitName, menuLanguage, language),
              }),
            },
            language,
          ),
        )
        .join(", ");

    const focusField = (field: HTMLElement) => {
      if (field.closest(".order-bar")) field.focus({ preventScroll: true });
      else focusAbove(field, this.form.value!.querySelector(".order-bar"));
    };
    const focusTip = () =>
      requestAnimationFrame(() => {
        const field = this.form.value?.querySelector<HTMLElement>("[data-tip]");
        if (field) focusField(field);
      });
    const choose = (rate: typeof this.rate) => {
      this.rate = rate;
      if (rate === "other") focusTip();
      this.update();
    };
    const money = (value: string) => formatMoney(value, language);
    const latest = this.latest?.bill;
    const foodOnBill =
      empty && latest && latest.billId === changes?.billId && Number(latest.total) > 0;
    const tips = this.order ? this.latest?.tips : bill?.tips;
    const sent = attempt && (JSON.parse(attempt.body) as { table: Sent }).table;
    const receipt = sent?.receipt;
    const paidTip = sent?.what.kind === "share" ? sent.tip : null;
    // Null until a read of the bill counts this payment.
    const stillOwed =
      latest?.billId === attempt?.billId &&
      Number(latest?.owed) > 0 &&
      latest!.payments?.some((p) => p.paymentId === payment?.paymentId && p.state === "paid")
        ? latest!.owed!
        : null;
    const rows = bill && !attempt ? dishRows(bill) : [];
    const mine = bill && !attempt && !this.kind ? chosenDishes(bill) : null;
    const kinds = ["everything", "mine", "dishes", "split", "amount"] as const;
    const hidden: Partial<Record<(typeof kinds)[number], boolean>> = {
      mine: !mine,
      dishes: !rows.length,
      split: tooLittleToSplit(bill),
    };
    const picks = this.picks;
    const selection = picks && bill ? chosenDishes(bill, picks) : null;
    const waiting = !!this.box?.waiting;
    const changed = () => {
      this.failure = "";
      this.update();
    };
    const splitting =
      bill && !attempt && this.kind === "split" ? { bill, words, changed, focusTip } : null;
    const forming = splitting && this.split.forming(splitting.bill);
    const share = splitting && !forming ? this.split.amounts(splitting.bill, text) : null;
    const amount = share
      ? share.toBill
      : picks
        ? (waiting ? !this.picking && this.box!.was : this.toBill(bill!, selection)) || null
        : this.kind === "amount"
          ? typedMoney(this.input)
          : (this.order?.total ?? bill?.owed ?? null);
    const remainder = amount && bill ? subtractDecimal(decimal(bill.owed!), decimal(amount)) : null;
    const valid = Number(amount) > 0 && Number(remainder) >= 0;
    const part = (this.kind === "amount" || !!share) && (!valid || Number(remainder) > 0);
    const medium = bill?.payPrinted ? "none" : part ? this.medium : "email";
    const rate = this.rate === "other" ? null : this.rate;
    const tip = share
      ? share.tip
      : this.rate === "other"
        ? typedMoney(this.custom)
        : (guestTipAmount(amount, rate) ?? "0.00");
    const total = valid && tip ? moneyPlus(amount!, tip) : null;
    const amountError = share
      ? share.payError
      : this.kind !== "amount" || valid
        ? ""
        : !this.input
          ? text.amountRequired!
          : Number(amount) > 0
            ? text.aboveBalance!
            : text.invalidAmount!;
    const tipError = share
      ? share.tipError
      : this.rate !== "other" || Number(tip) > 0
        ? ""
        : this.custom
          ? text.invalidAmount!
          : text.amountRequired!;
    const emailError =
      medium !== "email"
        ? ""
        : !this.email
          ? text.emailRequired!
          : !isValidEmail(this.email)
            ? text.invalidEmail!
            : "";
    const shownAmountError =
      this.checked?.amount || (this.balanceChanged && Number(remainder) < 0) ? amountError : "";
    const shownTipError = this.checked?.tip ? tipError : "";
    const shownEmailError = this.checked?.email ? emailError : "";
    const submit = () => {
      if (amountError || tipError || emailError) {
        this.checked = {
          amount: this.kind === "amount" || !!share,
          tip: this.rate === "other" || !!share,
          email: medium === "email",
        };
        this.update();
        const field = this.form.value?.querySelector<HTMLElement>(
          amountError ? "[data-amount]" : tipError ? "[data-tip]" : "wt-input",
        );
        if (field) focusField(field);
        return;
      }
      const table = {
        ...(this.order ? { orderId: this.order.id } : { billId: bill!.billId }),
        what: share
          ? { kind: "share", people: this.split.count }
          : (selection?.what ?? { kind: this.kind }),
        toBill: amount,
        tip,
        receipt:
          medium === "email" ? { kind: medium, email: this.email, language } : { kind: medium },
      };
      this.opening = true;
      this.attempt = {
        language,
        orderId: this.order?.id,
        billId: this.order?.id ?? bill!.billId,
        amount: total!,
        body: JSON.stringify({ submissionId: crypto.randomUUID(), table }),
      };
      this.update();
      void this.refresh(new AbortController().signal);
    };
    const backToPay = !attempt && this.kind && !this.order && !bill?.payPrinted;
    const backToDishes = !attempt && picks && !this.picking;
    const changing = splitting && this.split.changing;
    const backName = changing ? text.splitEqually : backToDishes ? text.chooseDishes : null;
    const owed = bill ? text.toPay!.replace("{price}", money(bill.owed!)) : "";
    const heading = (name: string) =>
      html`<h1 class="menu-title" tabindex="-1" ${ref(this.focusTitle)}>${name}</h1>`;
    const title = (name: string) =>
      html`<div class="title-row">
        ${heading(name)}
        <span>${owed}</span>
      </div>`;
    const splitPage = splitting
      ? forming
        ? this.split.form(splitting, this.latest!)
        : this.split.share(splitting, { pay: shownAmountError, tip: shownTipError })
      : null;
    const tipBar = () => {
      if (attempt || !this.kind || this.picking || !tips || (splitPage && !splitPage.choices))
        return nothing;
      const question = forming ? text.tableTip : text.addTip;
      const scope = forming ? "table" : "guest";
      if (!tips.showTipsImmediately && this.revealed !== scope && !splitPage?.answered)
        return html`<wt-button
          slot="message"
          variant="secondary"
          ?disabled=${!!this.split.press}
          @click=${() => {
            this.revealed = scope;
            this.update();
            requestAnimationFrame(() =>
              this.form.value
                ?.querySelector<HTMLElement>(".tips wt-choice-tile")
                ?.focus({ preventScroll: true }),
            );
          }}
          >${question}</wt-button
        >`;
      return html`<div slot="message" class="tip-choices">
        <h2 class="subheading">${question}</h2>
        ${
          splitPage
            ? splitPage.choices
            : html` <div class="tips" role="group" aria-label=${text.addTip}>
                  ${guestTipChoices({ customAmount: text.otherTip! }, amount, tips.percents.map(String), rate, language, choose, () => choose("other"), this.rate === "other" ? { amount: tip } : null, { label: text.noTip!, choose: () => choose(null) })}
                </div>
                ${
                  this.rate === "other"
                    ? html`<wt-price-input
                        data-tip
                        .error=${shownTipError}
                        label=${text.tip!}
                        locale=${language}
                        inputmode="decimal"
                        .value=${this.custom}
                        @wt-change=${(event: CustomEvent<{ value: string }>) => {
                          this.custom = event.detail.value;
                          this.update();
                        }}
                      ></wt-price-input>`
                    : nothing
                }`
        }
      </div>`;
    };
    const splitGone = this.failure === "pay.split.none";
    const destination = this.order?.withdraw ? text.yourOrder : text.ourOrder;
    const back = () => {
      if (changing) {
        this.split.leaveForm();
        return changed();
      }
      if (backToDishes) {
        this.picking = true;
        return changed();
      }
      if (backToPay) {
        const choice = this.kind;
        this.clear();
        this.bill = bill;
        this.returnChoice = choice;
        return;
      }
      if (!attempt && this.order?.withdraw) return this.order.withdraw(true);
      if (paid && empty) this.update(false);
      if (!attempt || paid) return this.clear();
      attempt.stop = "requested";
      this.update();
      void this.refresh(new AbortController().signal);
    };
    return html`${
      bill || this.order || attempt
        ? html`<div ${ref(this.form)} class="detail guest-order" lang=${language}>
            ${
              paid
                ? html`<div class="title-row">
                    <div class="menu-title">${venue}</div>
                    <slot name="header-actions"></slot>
                  </div>`
                : html`<wt-button
                    class="back"
                    variant="ghost"
                    icon="chevron-left"
                    aria-label=${backName ?? (backToPay ? text.backToPay : destination)}
                    ?disabled=${!!this.split.press?.busy || (!!attempt && (!payment || this.busy || !!attempt.stop || waitingForOrder))}
                    @click=${back}
                    >${backName ?? (backToPay ? text.pay : destination)}</wt-button
                  >`
            }
            ${
              attempt
                ? paid
                  ? html`<div class="paid" role="status">
                        ${heading(empty ? text.unsentTitle! : text.paidAmount!.replace("{price}", money(attempt.amount)))}
                        ${
                          changes
                            ? html` ${changes.sent ? html`<div class="paid-list"><strong>${text.sentKitchen}</strong><span>${names(changes.kept)}</span></div>` : nothing}
                                <div class="paid-list">
                                  <strong
                                    >${changes.unavailable.length === 1 && (changes.unavailable[0]!.unitName || changes.unavailable[0]!.hardwareUnit || changes.unavailable[0]!.quantity === 1) ? text.unavailableOne : text.unavailableMany}</strong
                                  >
                                  <span>${names(changes.unavailable)}</span>
                                  ${!foodOnBill && Number(changes.held) > 0 ? html`<span>${text.restaurantWillReturn!.replace("{price}", money(changes.held))}</span>` : nothing}
                                </div>`
                            : attempt.orderId && outcome === "dish.sent"
                              ? html`<strong>${text.sentKitchen}</strong>`
                              : nothing
                        }
                        ${Number(paidTip) > 0 ? html`<span>${text.includingTip!.replace("{price}", money(paidTip!))}</span>` : nothing}
                        ${receipt?.email && payment?.emailQueued ? html`<span>${text.receiptSent!.replace("{email}", () => receipt.email!)}</span>` : nothing}
                        ${stillOwed ? amountRemainder(tableName ? text.remainingAt!.replace("{table}", () => tableName) : text.remaining!, decimal(stillOwed), money) : nothing}
                        ${paidTip && stillOwed && latest?.split ? amountRemainder(text.peopleLeft!, decimal(String(latest.split.left)), String) : nothing}
                      </div>
                      <wt-foot-button-bar class="order-bar"
                        ><wt-button @click=${back}
                          >${empty ? text.backToMenu : text.backToOrder}</wt-button
                        ></wt-foot-button-bar
                      >`
                  : html`<h1 class="menu-title" tabindex="-1" ${ref(this.focusTitle)}>
                        <span role="status"
                          >${declined ? text.cardDeclined : paymentStatusText(language, paid, attempt.stop === "sent")}</span
                        >
                      </h1>
                      ${declined && attempt.orderId ? html`<strong>${text.orderNotSent}</strong>` : nothing}
                      <span>${money(attempt.amount)}</span>`
                : !this.kind || this.picking
                  ? picks
                    ? html`${title(text.chooseDishes!)}
                        <div role="group" aria-label=${text.chooseDishes}>
                          ${repeat(rows, dishRowId, (row) => {
                            const id = dishRowId(row);
                            return guestDishRow(row, picks.get(id) ?? 0, words, (count) => {
                              if (count) picks.set(id, count);
                              else picks.delete(id);
                              this.ask();
                              changed();
                            });
                          })}
                        </div>`
                    : html`${title(text.pay!)}
                      ${splitGone ? html`<span role="status">${this.line(text)}</span>` : nothing}
                      ${kinds.map((kind) => {
                        if (hidden[kind]) return nothing;
                        const names = kind === "mine" ? myDishNames(rows, language) : "";
                        return html`<wt-choice-tile
                          size="row"
                          data-choice=${kind}
                          .hint=${kind === "everything" ? money(bill!.owed!) : kind === "mine" && (mine!.what.kind === "everything" || !hasDiscount(bill!)) ? money(mine!.toBill) : ""}
                          chevron
                          check-position="none"
                          .label=${{ amount: text.anotherAmount, split: text.splitEqually, everything: text.everything, mine: text.whatIOrdered, dishes: text.chooseDishes }[kind]}
                          @click=${() => {
                            this.kind = kind;
                            if (kind === "mine") this.picks = myDishes(bill!);
                            if (kind === "dishes") this.picks = new Map();
                            this.picking = !!this.picks;
                            this.ask();
                            changed();
                          }}
                          >${names ? html`<span slot="detail">${names}</span>` : nothing}</wt-choice-tile
                        >`;
                      })}`
                  : forming
                    ? html`${changing ? title(text.peopleLeft!) : heading(text.splitEqually!)}
                      ${changing ? nothing : html`<div class="title-row"><span>${owed}</span></div>`}
                      ${splitPage!.body}`
                    : html`${heading(share ? text.splitEqually! : this.kind === "amount" ? text.anotherAmount! : amount ? money(amount) : text.chooseDishes!)}
                      ${share ? splitPage!.body : nothing}
                      ${
                        this.kind === "amount"
                          ? html`<wt-price-input
                                data-amount
                                .error=${shownAmountError}
                                label=${text.amount!}
                                locale=${language}
                                inputmode="decimal"
                                .value=${this.input}
                                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                                  this.balanceChanged = false;
                                  this.input = event.detail.value;
                                  this.update();
                                }}
                              ></wt-price-input>
                              ${amountRemainder(text.afterPayment!, remainder, money)}`
                          : nothing
                      }
                      ${bill?.payPrinted ? nothing : html`<h2 class="subheading">${text.receipt}</h2>`}
                      ${
                        part
                          ? html`<wt-segmented-control
                              hide-label
                              equal-width
                              name="receipt"
                              .label=${text.receipt}
                              .options=${[
                                { value: "none", label: text.none },
                                { value: "email", label: text.byEmail },
                              ]}
                              .value=${medium}
                              @wt-change=${(event: CustomEvent<{ value: string }>) => {
                                this.medium = event.detail.value;
                                if (share) this.failure = "";
                                this.update();
                              }}
                            ></wt-segmented-control>`
                          : nothing
                      }
                      ${
                        medium === "email"
                          ? html`<wt-input
                              .value=${this.email}
                              type="email"
                              required
                              .error=${shownEmailError}
                              label=${text.receiptEmail!}
                              @wt-change=${(event: CustomEvent<{ value: string }>) => {
                                this.medium = "email";
                                this.email = event.detail.value.trim();
                                if (share) this.failure = "";
                                this.update();
                              }}
                            ></wt-input>`
                          : nothing
                      }`
            }
            ${
              (this.failure && !splitGone) ||
              (!attempt && this.kind) ||
              (!this.paid && payment?.payUrl && !attempt?.stop)
                ? html`<wt-foot-button-bar class="order-bar" data-keyboard-band>
                    ${tipBar()}
                    ${formMessage(this.picking && Number(remainder) < 0 ? text.aboveBalance! : this.failure ? this.line(text) : "", "message")}
                    ${
                      this.picking
                        ? html`<wt-button
                            variant="primary"
                            ?disabled=${!valid}
                            @click=${() => {
                              this.picking = false;
                              changed();
                            }}
                            ><span class="order-summary"
                              ><span>${text.continue}</span>
                              ${amount ? html`<span>${money(amount)}</span>` : nothing}</span
                            ></wt-button
                          >`
                        : nothing
                    }
                    ${
                      !attempt && this.kind && !this.picking
                        ? html`<wt-button
                            variant="primary"
                            ?loading=${!!this.split.press?.busy}
                            ?disabled=${forming ? !!this.split.tipError(bill!, text) : waiting || !!(shownAmountError || shownTipError || shownEmailError)}
                            @click=${forming ? () => this.sendSplit(splitting!) : submit}
                            >${forming ? (this.split.press && !this.split.press.busy ? text.tryAgain : changing ? text.save : text.continue) : text.pay + (total ? " " + formatMoney(total, language) : "")}</wt-button
                          >`
                        : !this.paid && payment?.payUrl && !attempt?.stop
                          ? html`<wt-button variant="primary" href=${payment.payUrl}
                              >${text.pay}</wt-button
                            >`
                          : nothing
                    }
                  </wt-foot-button-bar>`
                : nothing
            }
          </div>`
        : nothing
    }`;
  }
}
