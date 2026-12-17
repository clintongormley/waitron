import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formatMoney, formatWholeEuros } from "@waitron/shared";
import {
  baseStyles,
  formMessage,
  formMessageStyles,
  submitOnEnter,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-choice-tile.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import type {
  SavedWaiterFloatCount,
  WaiterFloatApi,
  WaiterFloatWithdrawal,
} from "../api/waiter-float-api.js";
import { codeMessage } from "../i18n/codes.js";
import { clockTime, countText, currentLocale, named, t } from "../i18n/t.js";
import {
  NARROW_LANDSCAPE_PHONE,
  SMALL_LANDSCAPE_PHONE,
  AmountFeedback,
  amountEntry,
  centeredAmountColumnStyles,
  centeredAmountEntryStyles,
  typedAmountEntryStyles,
} from "../widgets/till-amount-entry.js";
import type { WaiterFloatIntent } from "../widgets/till-waiter-float-menu.js";
import { trackDialog } from "../widgets/track-dialog.js";

type FloatApi = Pick<
  WaiterFloatApi,
  "withdrawWaiterFloat" | "startWaiterFloatCount" | "saveWaiterFloatCount" | "finishWaiterFloat"
>;
const QUICK = ["50", "100", "150"];
const money = (value: string) => formatMoney(value, currentLocale());

@customElement("till-waiter-float")
export class TillWaiterFloat extends LitElement {
  static override styles = [
    typedAmountEntryStyles,
    centeredAmountEntryStyles,
    baseStyles,
    formMessageStyles,
    css`
      wt-full-screen-panel::part(body) {
        display: grid;
      }
      .content {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
        min-block-size: 100%;
        inline-size: min(100%, var(--wt-till-chooser-dialog-width));
        margin-inline: auto;
        padding: var(--wt-space-4);
      }
      p,
      dl,
      dd {
        margin: 0;
      }
      .quick {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: var(--wt-space-2);
      }
      .quick wt-choice-tile::part(button) {
        min-block-size: var(--wt-dropdown-row-height);
      }
      .quick wt-choice-tile::part(label) {
        text-align: center;
      }
      .from {
        display: block;
        margin-block-end: var(--wt-space-1);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .from-drawer {
        --wt-radius-lg: var(--wt-radius-md);
        --wt-space-4: var(--wt-space-3);
        font-size: var(--wt-text-control-font-size);
        line-height: max(
          1.2 * var(--wt-text-control-font-size),
          var(--wt-dropdown-row-height) - 2 * (var(--wt-space-3) + var(--wt-field-line-width))
        );
      }
      .note {
        background: var(--wt-color-surface-lifted);
        border-radius: calc(var(--wt-radius-md) + var(--wt-space-1) / 2);
        padding: var(--wt-space-2) var(--wt-space-3);
        font-size: var(--wt-font-size-md);
      }
      .typing .note {
        text-wrap: balance;
      }
      small {
        display: block;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      #float-hint {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
        text-align: center;
      }
      ${centeredAmountColumnStyles(".typing", ".amount-entry")}
      @media ${unsafeCSS(NARROW_LANDSCAPE_PHONE)} {
        .quick {
          container-type: inline-size;
        }
        .quick wt-choice-tile::part(label) {
          font-size: min(var(--wt-font-size-lg), 7cqi);
        }
        .quick wt-choice-tile::part(button) {
          padding-inline: var(--wt-space-1);
        }
        .typing .note {
          padding-inline: var(--wt-space-1);
          overflow-wrap: break-word;
        }
      }
      @media ${unsafeCSS(SMALL_LANDSCAPE_PHONE)} {
        .words {
          display: flex;
          align-items: center;
          gap: var(--wt-space-3);
        }
        .words .from {
          margin-block-end: 0;
        }
        .words wt-card {
          flex: 1;
        }
      }
      .result {
        --wt-radius-lg: calc(var(--wt-radius-md) + var(--wt-radius-sm));
      }
      dl {
        margin: calc(-1 * var(--wt-space-4));
      }
      dl > div {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-2);
        padding: var(--wt-space-3) calc(var(--wt-space-3) + var(--wt-space-1) / 2);
      }
      dt {
        font-size: var(--wt-text-control-font-size);
      }
      dl > div + div {
        border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
      }
      dd {
        text-align: end;
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
        font-variant-numeric: tabular-nums;
      }
      .short {
        color: var(--wt-color-danger);
      }
      .recount {
        align-self: center;
        --wt-action-text: var(--wt-color-primary-text);
      }
      wt-foot-button-bar {
        --wt-foot-content-max-width: calc(
          var(--wt-till-chooser-dialog-width) - 2 * var(--wt-space-4)
        );
      }
    `,
  ];

  @property({ attribute: false }) api!: FloatApi;
  @property({ attribute: false }) intent!: WaiterFloatIntent;
  @property() printerId = "";
  @property() printerName = "";
  @property() operatorName = "";
  @state() private stage: "withdraw" | "start" | "count" | "review" | "recount" | "finished" =
    "withdraw";
  readonly #feedback = new AmountFeedback(this);
  @state() private input = "";
  @state() private quick?: string;
  @state() private saved?: SavedWaiterFloatCount;
  @state() private busy = false;
  @state() private error = "";
  @state() private switchOperator = false;
  @state() private finishNote = "";
  #withdrawal?: WaiterFloatWithdrawal;
  #startId?: string;

  protected override willUpdate(changed: PropertyValues<this>) {
    if (changed.has("intent")) {
      this.#feedback.reset();
      if (this.intent.mode === "settle") this.stage = "start";
      else this.#choose("100");
    }
  }

  protected override firstUpdated() {
    if (this.intent.mode === "settle") queueMicrotask(() => void this.#save());
  }

  #choose(value: string) {
    this.quick = value;
    this.input = value;
    this.error = "";
  }

  #type(value: string) {
    this.quick = undefined;
    this.input = value;
    this.error = "";
  }

  #entered() {
    const value = this.input.trim().replace(",", ".");
    if (
      !/^\d{1,12}(?:\.\d{0,2})?$/.test(value) ||
      (this.stage === "withdraw" && !/[1-9]/.test(value))
    )
      return null;
    const [whole, fraction = ""] = value.replace(/^0+(?=\d)/, "").split(".");
    return `${whole}.${fraction.padEnd(2, "0")}`;
  }

  #dialog() {
    return this.renderRoot.querySelector<WtDialog>("wt-dialog")!;
  }

  async #stage(stage: typeof this.stage) {
    this.#feedback.reset();
    this.stage = stage;
    this.input = "";
    this.error = "";
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>("[data-float-focus]")?.focus();
  }

  async #save() {
    if (this.busy) return;
    if (this.stage === "finished") {
      this.#dialog().closeAfter("saved");
      return;
    }
    const entered = this.#entered();
    const { stage, printerId, intent } = this;
    if ((stage === "withdraw" || stage === "count" || stage === "recount") && entered === null)
      return this.#feedback.refuse(this.renderRoot);
    this.error = "";
    this.switchOperator = false;
    this.busy = true;
    try {
      if (intent.mode === "withdraw") {
        const initial = { printerId, floatId: intent.floatId, amount: entered! };
        if (this.#withdrawal?.amount !== initial.amount) {
          this.#withdrawal = { ...initial, submissionId: crypto.randomUUID() };
        }
        await this.api.withdrawWaiterFloat(this.#withdrawal);
        this.#dialog().closeAfter("saved");
      } else {
        const target = { printerId, floatId: intent.floatId };
        if (stage === "start") {
          this.#startId ??= crypto.randomUUID();
          const view = await this.api.startWaiterFloatCount({
            ...target,
            submissionId: this.#startId,
          });
          this.saved = view.count === null ? undefined : view;
          await this.#stage(this.saved === undefined ? "count" : "review");
        } else if (stage === "review") {
          const { difference } = await this.api.finishWaiterFloat(target);
          if (difference === this.saved!.count.difference) {
            this.#dialog().closeAfter("saved");
          } else {
            const short = difference.startsWith("-");
            this.finishNote = t(
              difference === "0.00"
                ? "waiter_float.finished_even"
                : short
                  ? "waiter_float.finished_short"
                  : "waiter_float.finished_over",
            ).replace("{amount}", () => money(short ? difference.slice(1) : difference));
            await this.#stage("finished");
          }
        } else if (stage === "count" || stage === "recount") {
          this.saved = await this.api.saveWaiterFloatCount(target, stage, entered!);
          await this.#stage("review");
        }
      }
    } catch (error) {
      const refusal = error as { code?: string; printer?: unknown } | undefined;
      const { code } = refusal ?? {};
      this.switchOperator = code === "authorization.not_permitted";
      this.error = this.switchOperator
        ? t("drawer_entry.permission")
        : code === "drawer.assignment_changed" || code === "drawer.no_printer"
          ? t("waiter_float.reopen")
          : code === undefined
            ? t("drawer_close.failed")
            : codeMessage(code, currentLocale(), refusal);
    } finally {
      this.busy = false;
    }
  }

  #drawer() {
    return this.printerName
      ? t("drawer_entry.printer").replace("{printer}", () => this.printerName)
      : "";
  }

  #amountError() {
    return this.#feedback.error(
      this.#entered() === null
        ? t(
            !this.input.trim()
              ? "amount.required"
              : this.stage === "withdraw"
                ? "drawer_entry.amount_error"
                : "drawer_close.amount",
          )
        : "",
    );
  }

  #entry(withdrawal: boolean) {
    const label = t(withdrawal ? "drawer_entry.amount" : "waiter_float.count_amount");
    const entry = amountEntry({
      name: "amount",
      label,
      value: this.quick === undefined ? this.input : "",
      placeholder: this.quick ?? "0.00",
      placeholderChosen: this.quick !== undefined,
      error: this.#amountError(),
      compact: true,
      centered: true,
      disabled: this.busy,
      change: (event) => {
        const { value } = event.detail;
        if (
          (event.currentTarget as HTMLElement).localName === "till-numeric-pad" &&
          value.length >= (this.quick === undefined ? this.input.length : 0) &&
          !/^\d{0,12}(?:\.\d{0,2})?$/.test(value)
        )
          return;
        this.#type(value);
      },
      keydown: (event) => submitOnEnter(event, this.renderRoot.querySelector("[data-float-save]")),
      enter: () => void this.#save(),
    });
    return html`<div class="typing" data-words-above=${withdrawal ? "small" : nothing}>
      ${
        withdrawal
          ? html`<div class="words">
              <span class="from">${t("waiter_float.from")}</span>
              <wt-card class="from-drawer">${this.#drawer()}</wt-card>
            </div>`
          : html`<p class="note">${t("waiter_float.count_note")}</p>`
      }
      <div
        class="amount-entry"
        data-float-focus
        tabindex="-1"
        role="group"
        aria-label=${label}
        aria-describedby=${withdrawal ? nothing : "float-hint"}
      >
        <div>
          ${entry.label} ${entry.field}
          ${
            withdrawal
              ? html`<div class="quick">
                  ${QUICK.map(
                    (amount) =>
                      html`<wt-choice-tile
                        check-position="hidden"
                        .label=${formatWholeEuros(amount, currentLocale())}
                        .selected=${this.quick === amount}
                        .disabled=${this.busy}
                        @click=${() => this.#choose(amount)}
                      ></wt-choice-tile>`,
                  )}
                </div>`
              : html`<p id="float-hint">${t("drawer_close.blind_note")}</p>`
          }
        </div>
        ${entry.pad}
      </div>
    </div>`;
  }

  #review({ count, summary, timeZone }: SavedWaiterFloatCount) {
    const additions = summary.additions
      .map(({ amount, at }) =>
        t("waiter_float.addition")
          .replace("{amount}", () => money(amount))
          .replace("{time}", () => clockTime(Date.parse(at), timeZone)),
      )
      .join(" · ");
    const short = count.difference.startsWith("-");
    const exact = count.difference === "0.00";
    const row = (label: string, amount: string, detail?: string) =>
      html`<div>
        <dt>${label}${detail ? html`<small>${detail}</small>` : nothing}</dt>
        <dd>${money(amount)}</dd>
      </div>`;
    return html` <wt-card class="result" data-float-focus tabindex="-1">
        <dl>
          ${row(t("waiter_float.taken"), summary.taken, additions)}
          ${row(t("waiter_float.guest_cash"), summary.guestCash, countText(summary.paymentCount, "waiter_float.payments", "waiter_float.payment_one"))}
          ${row(t("waiter_float.expected"), count.expected)}
          ${row(t("drawer_close.you_counted"), count.counted)}
          <div class=${short ? "short" : nothing}>
            <dt>
              ${t(exact ? "drawer_close.even" : short ? "drawer_close.short" : "drawer_close.over")}
            </dt>
            <dd>${exact ? "" : money(short ? count.difference.slice(1) : count.difference)}</dd>
          </div>
        </dl>
      </wt-card>
      ${
        count.recounted
          ? nothing
          : html`<wt-button
              class="recount"
              variant="ghost"
              .disabled=${this.busy}
              @click=${() => void this.#stage("recount")}
              >${t("drawer_close.recount")}</wt-button
            >`
      }
      <p class="note">
        ${named(this.printerName, t("waiter_float.return_note"), t("waiter_float.return_note_unnamed")).replace("{amount}", () => money(count.counted))}
      </p>`;
  }

  override render() {
    const { stage } = this;
    const withdrawal = this.intent.mode === "withdraw";
    const title = t(
      withdrawal
        ? this.intent.floatId === null
          ? "waiter_float.take"
          : "waiter_float.add"
        : "waiter_float.settle_title",
    );
    const step = stage === "review" ? "drawer_close.step_two" : "drawer_close.step_one";
    const subtitle =
      withdrawal || stage === "finished"
        ? this.operatorName
        : [this.operatorName, ...(stage === "review" ? [] : [this.#drawer()]), t(step)]
            .filter(Boolean)
            .join(" · ");
    const entered = this.#entered();
    const action = withdrawal
      ? t("waiter_float.take_amount").replace("{amount}", () => money(entered ?? "0.00"))
      : t(
          stage === "review"
            ? "waiter_float.finish"
            : stage === "start"
              ? "clock.retry"
              : stage === "finished"
                ? "settlement.done"
                : "drawer_close.save_count",
        );
    const actionable =
      stage === "start" || stage === "review" || stage === "finished" || !this.#amountError();
    return html` <wt-dialog
      ${trackDialog()}
      full-screen
      aria-label=${title}
      .open=${true}
      .opener=${this.intent.opener}
      .dismissible=${!this.busy}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget)
          this.dispatchEvent(new CustomEvent("waiter-float-dismiss"));
      }}
    >
      <wt-full-screen-panel .bodyLabel=${title}>
        <wt-top-bar
          slot="header"
          .heading=${title}
          .subtitle=${subtitle}
          .backLabel=${t("tab.floor")}
          .backDisabled=${this.busy}
          @wt-back=${() => void this.#dialog().requestClose("navigation")}
        ></wt-top-bar>
        <div class="content">
          ${
            stage === "start"
              ? this.busy
                ? html`<p class="note" role="status">${t("waiter_float.opening")}</p>`
                : nothing
              : stage === "review"
                ? this.#review(this.saved!)
                : stage === "finished"
                  ? html`<p class="note" data-float-focus tabindex="-1">${this.finishNote}</p>`
                  : this.#entry(withdrawal)
          }
        </div>
        <wt-foot-button-bar slot="footer">
          ${formMessage(this.error, "message")}
          ${this.switchOperator ? html`<wt-button variant="secondary" @click=${() => this.dispatchEvent(new CustomEvent("logout", { bubbles: true, composed: true }))}>${t("action.logout")}</wt-button>` : nothing}
          <wt-button
            data-float-save
            variant="primary"
            .disabled=${!actionable || this.busy}
            .loading=${this.busy}
            @click=${() => void this.#save()}
            >${action}</wt-button
          >
        </wt-foot-button-bar>
      </wt-full-screen-panel>
    </wt-dialog>`;
  }
}
