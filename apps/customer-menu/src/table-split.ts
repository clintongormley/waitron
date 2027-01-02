import {
  agreedTipShare,
  compareDecimal,
  decimal,
  decimalToCents,
  equalShare,
  formatMoney,
  guestTipAmount,
  MAX_GUEST_COUNT,
  subtractDecimal,
  sumDecimals,
  type Decimal,
  type guestMenuWords,
} from "@waitron/shared";
import { typedMoney } from "@waitron/ui/src/bill-money/amount-field.js";
import { amountRemainder, moneyPlus } from "@waitron/ui/src/bill-money/balance.js";
import { guestTipChoices } from "@waitron/ui/src/bill-money/guest-tip.js";
import "@waitron/ui/src/components/wt-price-input.js";
import "@waitron/ui/src/components/wt-stepper.js";
import { css, html, nothing, type TemplateResult } from "lit";
import { postCollection } from "./collection-checkout.js";
import type { GuestTable } from "./guest-table.js";

export const tableSplitStyles = css`
  .guest-order > wt-stepper {
    display: flex;
  }
  .guest-order > wt-stepper::part(stepper) {
    inline-size: 100%;
    justify-content: space-between;
  }
  .guest-order > .title-row wt-button,
  .split-tip wt-button {
    --wt-action-text: var(--wt-color-primary-text);
    --wt-button-padding-inline: 0px;
  }
  .guest-order > .title-row wt-button {
    margin-block: calc(-1 * var(--wt-space-3));
  }
  .split-sums .amount-pay-remainder {
    padding-block: var(--wt-space-3);
  }
  .split-sums > .amount-pay-remainder:not(:last-child) {
    border-block-end: 1px solid var(--wt-color-border);
  }
  .split-sums > .amount-pay-remainder strong {
    font-weight: normal;
  }
  .split-total {
    font-size: var(--wt-text-control-font-size);
    font-weight: var(--wt-font-weight-bold);
  }
  .guest-order > .split-total {
    margin-block-start: var(--wt-space-2);
  }
  .paid .amount-pay-remainder + .amount-pay-remainder {
    margin-block-start: 0;
  }
  .split-tip {
    display: grid;
    font-size: var(--wt-text-control-font-size);
  }
  .split-tip strong {
    font-weight: normal;
  }
  .split-tip wt-button {
    justify-self: end;
    /* The last pixel is the button's own border. */
    margin: calc(-1 * var(--wt-space-2)) -1px calc(-1 * var(--wt-space-3)) 0;
  }
  .split-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
    gap: var(--wt-space-2);
  }
  .tips[inert] {
    opacity: var(--wt-opacity-disabled);
  }
`;

type Words = ReturnType<typeof guestMenuWords>;
type Bill = NonNullable<GuestTable["bill"]>;
type Split = NonNullable<Bill["split"]>;
type Page = { bill: Bill; words: Words; changed: () => void; focusTip: () => void };
/** What the box said, or the error `unanswered`. */
type Answer = { table?: GuestTable; error?: { code: string } };

export class TableSplit {
  /** How many people this guest pays for. */
  count = 1;
  changing = false;
  /** The start or change sent and not yet answered. Only the same request may follow it. */
  press?: { body: string; busy: boolean };
  #checked = false;
  /** Undefined until the guest chooses, so the page follows the table meanwhile. */
  #people?: number;
  #tip?: Split["tip"];
  #typed?: { field: "pay" | "tip"; value: string };
  /** This guest's own answer to "Leave a tip?", undefined until they give one. */
  #answer?: number | "other" | null;
  /** Whether the guest pressed Change on their part of the table's tip. */
  #changingTip = false;

  reset() {
    this.saved();
    this.#answer = undefined;
  }

  /** Starts the guest's page again after a saved split, keeping their own answer. The table's tip
   * emptied or typed over with 0 is the answer No. */
  saved() {
    const { field, value = "" } = this.#typed ?? {};
    const refused = field === "tip" && Number(value && (typedMoney(value) ?? NaN)) === 0;
    if (refused && this.#answer === undefined) this.#answer = null;
    this.count = 1;
    this.#typed = undefined;
    this.#changingTip = false;
    this.leaveForm();
  }

  leaveForm() {
    this.changing = this.#checked = false;
    this.press = this.#people = this.#tip = undefined;
  }

  /** Whether the set-up or Change split page shows, and not the guest's share. */
  forming(bill: Bill) {
    return this.changing || !!this.press || !bill.split;
  }

  /** Follows the table's split from one read to the next. Returns the line that says what changed
   * for this guest. */
  moved({ split: before }: Bill, { split: after, tips }: Bill): string | undefined {
    const old = before && this.#sums(before);
    if (!tips) {
      if (this.#typed?.field === "tip") {
        if (old) old.tip = typedMoney(this.#typed.value) ?? decimal("0.00");
        this.#typed = undefined;
      }
      this.#answer = undefined;
    }
    if (this.#people !== undefined && before && after) this.#people += before.paid - after.paid;
    if (this.press || (!before && !after)) return;
    if (!before || !after) {
      this.reset();
      return after ? undefined : "pay.split.none";
    }
    if (this.count > after.left) {
      this.atMost(after.left);
      return this.changing ? undefined : "pay.split.too_many|" + after.left;
    }
    const now = this.#sums(after);
    if (old!.share === now.share && (this.#typed || old!.tip === now.tip)) return;
    return this.changing ? undefined : "pay.payment.amount_changed";
  }

  atMost(left: number) {
    this.count = Math.min(this.count, left);
    this.#typed = undefined;
  }

  #sums({ shares, tips }: Split) {
    const sum = (each: string[]) => sumDecimals(each.slice(0, this.count).map(decimal));
    const share = sum(shares);
    const answer = this.#answer;
    if (answer === undefined) return { share, tip: sum(tips) };
    return { share, tip: decimal(guestTipAmount(share, Number(answer) || null) ?? "0.00") };
  }

  /** What this guest pays. */
  amounts(bill: Bill, text: Words["text"]) {
    const { share, tip } = this.#sums(bill.split!);
    const typed = this.#typed;
    const value = typed ? typedMoney(typed.value) : null;
    if (typed?.field === "pay") {
      const over = value && compareDecimal(value, share) > 0;
      return {
        share,
        toBill: over ? share : value,
        tip: value && (over ? subtractDecimal(value, share) : decimal("0.00")),
        payError: !typed.value
          ? text.amountRequired!
          : !(Number(value) > 0)
            ? text.invalidAmount!
            : over && !bill.tips
              ? text["pay.bill.tip_not_allowed"]!
              : "",
        tipError: "",
      };
    }
    const chosen = typed ? (typed.value ? value : decimal("0.00")) : tip;
    const tipError = chosen ? "" : text.invalidAmount!;
    return { share, toBill: share, tip: chosen, payError: "", tipError };
  }

  #range(bill: Bill, table: GuestTable) {
    const min = this.changing ? 1 : 2;
    const max = Math.min(MAX_GUEST_COUNT, decimalToCents(decimal(bill.owed!)));
    const start = this.changing ? bill.split?.left : table.movedAlone ? null : table.guests;
    return { min, max, people: Math.max(min, Math.min(max, this.#people ?? start ?? 2)) };
  }

  #chosenTip({ split, tips }: Bill): Split["tip"] {
    if (tips && this.#tip !== undefined) return this.#tip;
    return this.changing && split ? split.tip : null;
  }

  /** Sends the split, or again the one still unanswered. Resolves with nothing when the guest has
   * left the page meanwhile, or when nothing needs sending. */
  async send(
    { bill, words, changed, focusTip }: Page,
    table: GuestTable,
    visit: Promise<string | null>,
  ): Promise<Answer | undefined> {
    if (!this.press) {
      const { people } = this.#range(bill, table);
      const chosen = this.#chosenTip(bill);
      this.#checked = true;
      if (this.tipError(bill, words.text)) {
        changed();
        focusTip();
        return;
      }
      const tip = chosen && "amount" in chosen ? { amount: typedMoney(chosen.amount) } : chosen;
      const kind = this.changing ? "change" : "start";
      const saved = this.changing && bill.split;
      if (saved && people === saved.left && JSON.stringify(tip) === JSON.stringify(saved.tip)) {
        this.leaveForm();
        changed();
        return;
      }
      [this.#people, this.#tip] = [people, chosen];
      const press = { submissionId: crypto.randomUUID(), billId: bill.billId };
      const set = { kind, people, tip, paid: bill.split?.paid };
      this.press = { body: JSON.stringify({ ...press, set }), busy: true };
    }
    const press = this.press;
    press.busy = true;
    changed();
    let answer: Answer;
    try {
      const current = () => this.press === press;
      const limit = { language: words.language, retryUntil: Infinity, current };
      const pass = (await visit) ?? undefined;
      if (!current()) return;
      const response = await postCollection("/_order/api/split", press.body, pass, limit);
      if (response.status >= 500) throw new Error();
      answer = (await response.json()) as Answer;
    } catch {
      answer = { error: { code: "unanswered" } };
    }
    if (this.press !== press) return;
    press.busy = false;
    if (answer.error?.code !== "unanswered") this.press = undefined;
    return answer;
  }

  #stepper(
    { bill, words, changed }: Page,
    label: string,
    { min, max, people }: { min: number; max: number; people: number },
  ) {
    const { text } = words;
    return html`<wt-stepper
      ?disabled=${!!this.press}
      .min=${min}
      .max=${max}
      .label=${label}
      .value=${people}
      .decreaseLabel=${(name: string) => text.decreaseDish!.replace("{dish}", name)}
      .increaseLabel=${(name: string) => text.increaseDish!.replace("{dish}", name)}
      @wt-change=${({ detail }: CustomEvent<{ value: number }>) => {
        if (this.forming(bill)) this.#people = detail.value;
        else {
          this.count = detail.value;
          this.#typed = undefined;
        }
        changed();
      }}
    ></wt-stepper>`;
  }

  #field(
    { bill, words, changed }: Page,
    field: "pay" | "tip",
    label: string,
    value: string,
    error: string,
  ) {
    return html`<wt-price-input
      fixed-unit
      ?data-amount=${field === "pay"}
      ?data-tip=${field === "tip"}
      ?disabled=${!!this.press}
      .error=${error}
      label=${label}
      locale=${words.language}
      inputmode="decimal"
      .value=${value}
      @wt-change=${({ detail }: CustomEvent<{ value: string }>) => {
        if (this.forming(bill)) this.#tip = { amount: detail.value };
        else this.#typed = { field, value: detail.value };
        changed();
      }}
    ></wt-price-input>`;
  }

  /** What is wrong with the typed tip, once the guest has pressed the button. */
  tipError(bill: Bill, text: Words["text"]) {
    const tip = this.#chosenTip(bill);
    if (!this.#checked || !tip || "percent" in tip || Number(typedMoney(tip.amount)) > 0) return "";
    return tip.amount ? text.invalidAmount! : text.amountRequired!;
  }

  /** The set-up page and Change split, under their titles. */
  form(page: Page, table: GuestTable) {
    const { bill, words, changed, focusTip } = page;
    const { text, language } = words;
    const range = this.#range(bill, table);
    const { people } = range;
    const chosen = this.#chosenTip(bill);
    const custom = chosen && "amount" in chosen ? chosen.amount : null;
    const rate = chosen && "percent" in chosen ? chosen.percent : null;
    const typed = custom === null ? null : typedMoney(custom);
    const share = equalShare(decimal(bill.owed!), people);
    const zero = decimal("0.00");
    const paid = decimal(bill.split?.tipsPaid ?? zero);
    const tip =
      custom === null
        ? decimal(guestTipAmount(share, rate) ?? zero)
        : typed && (agreedTipShare(typed, paid, people, bill.split?.paidSinceStart) ?? zero);
    const money = (value: string) => formatMoney(value, language);
    const choose = (next: Split["tip"]) => {
      this.#tip = next;
      this.#checked = false;
      changed();
    };
    const other = () => {
      choose({ amount: custom ?? "" });
      focusTip();
    };
    const label = this.changing ? text.peopleLeft! : text.howManyPeople!;
    const choices = bill.tips
      ? html` <div class="tips" role="group" aria-label=${text.tableTip} ?inert=${!!this.press}>
            ${guestTipChoices({ customAmount: text.otherTip! }, bill.owed!, bill.tips.percents.map(String), rate, language, (percent) => choose({ percent }), other, custom === null ? null : { amount: typed }, { label: text.noTip!, choose: () => choose(null) })}
          </div>
          ${custom === null ? nothing : this.#field(page, "tip", text.tip!, custom, this.tipError(bill, text))}`
      : null;
    const body = html`${this.changing ? nothing : html`<h2 class="subheading">${label}</h2>`}
      ${this.#stepper(page, label, range)}
      <div class="split-sums">
        ${amountRemainder(text.eachShare!, share, money)}
        ${
          bill.tips && chosen
            ? html`${amountRemainder(text.tipEach!, tip, money)}
                <div class="split-total">
                  ${amountRemainder(text.eachPays!, tip && moneyPlus(share, tip), money)}
                </div>`
            : nothing
        }
      </div>`;
    return { body, choices, answered: !!chosen || !!(this.changing && bill.split?.tip) };
  }

  /** Under the share: the guest's part of the table's tip, or the question, or the `fields`. */
  #tipPart(
    { bill, words, changed, focusTip }: Page,
    { share, tip }: { share: Decimal; tip: Decimal | null },
    fields: TemplateResult,
  ) {
    const { text, language } = words;
    const answer = this.#answer;
    const answered = answer !== undefined;
    if (!bill.tips || this.#changingTip || (this.#typed && !answered)) return { inline: fields };
    if (!answered && Number(tip) > 0)
      return {
        inline: html`<div class="split-tip">
          ${amountRemainder(text.tip!, tip, (value) => formatMoney(value, language))}
          <wt-button
            variant="ghost"
            aria-label=${text.changeTip}
            @click=${() => {
              this.#changingTip = true;
              changed();
              focusTip();
            }}
            >${text.change}</wt-button
          >
        </div>`,
      };
    const choose = (next: number | "other" | null) => {
      this.#answer = next;
      this.#typed = undefined;
      changed();
      if (next === "other") focusTip();
    };
    return {
      answered,
      choices: html` <div class="tips" role="group" aria-label=${text.addTip}>
          ${guestTipChoices({ customAmount: text.otherTip! }, share, bill.tips.percents.map(String), Number(answer) || null, language, choose, () => choose("other"), answer === "other" ? { amount: tip } : null, { label: text.noTip!, choose: () => choose(null), unanswered: !answered })}
        </div>
        ${answer === "other" ? fields : nothing}`,
    };
  }

  /** The guest's own share, from under the title to the tip. */
  share(page: Page, shown: { pay: string; tip: string }) {
    const { bill, words, changed } = page;
    const { text, language } = words;
    const { left } = bill.split!;
    const { share, toBill, tip } = this.amounts(bill, text);
    const typed = this.#typed;
    const money = (value: string) => formatMoney(value, language);
    const pay = toBill && tip ? moneyPlus(toBill, tip) : "";
    const field = (name: "pay" | "tip", label: string, value: string, error: string) =>
      this.#field(page, name, label, typed?.field === name ? typed.value : value, error);
    const part = this.#tipPart(
      page,
      { share, tip },
      html`<div class="split-fields">
        ${field("pay", text.pay!, pay, shown.pay)}
        ${bill.tips ? field("tip", text.tipIncluded!, tip && (typed || Number(tip) > 0) ? tip : "", shown.tip) : nothing}
      </div>`,
    );
    const body = html`<div class="title-row">
        <span
          >${text[left === 1 ? "leftToPay.one" : "leftToPay"]!.replace("{n}", String(left))} ·
          ${money(bill.owed!)}</span
        >
        <wt-button
          variant="ghost"
          @click=${() => {
            this.leaveForm();
            this.changing = true;
            changed();
          }}
          >${text.changeSplit}</wt-button
        >
      </div>
      <h2 class="subheading">${text.howManyPaying}</h2>
      ${this.#stepper(page, text.howManyPaying!, { min: 1, max: left, people: this.count })}
      <div class="split-total">
        ${amountRemainder(this.count > 1 ? text.yourShares! : text.yourShare!, share, money)}
      </div>
      ${part.inline}`;
    return { body, choices: part.choices, answered: part.answered };
  }
}
