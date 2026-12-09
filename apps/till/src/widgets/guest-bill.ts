import {
  LitElement,
  css,
  html,
  nothing,
  unsafeCSS,
  type PropertyValues,
  type ReactiveController,
} from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { repeat } from "lit/directives/repeat.js";
import {
  adjustmentLabel,
  guestBillLabelsFor,
  installedContentLanguagePresentation,
  receiptLabelsFor,
} from "@waitron/country-packs";
import {
  decimal,
  formatAbsoluteDate,
  formatClockTime,
  formatMoney,
  languageDisplayName,
  negateDecimal,
} from "@waitron/shared";
import { baseStyles } from "@waitron/ui";
import { choiceChip, choiceChipStyles } from "@waitron/ui/src/components/choice-chip.js";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import { fill, t } from "../i18n/t.js";
import { guestLanguage, type GuestBillDiscount, type GuestBillView } from "../state/guest-bill.js";
import {
  chosenGuestTip,
  customGuestTip,
  guestTipShown,
  type CustomGuestTip,
  type GuestTipPercent,
} from "../state/guest-tip.js";
import { PanelKeysFit, compactKeys } from "./compact-keys.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { SidewaysFoot, mainLast } from "./sideways-foot.js";
import {
  guestCustomEntry,
  guestTipChoices,
  guestTipFoot,
  guestTipHeading,
  guestTipStyles,
} from "./guest-tip-steps.js";

@customElement("till-guest-bill")
export class TillGuestBill extends LitElement {
  static override styles = [
    baseStyles,
    actionChoiceStyles,
    choiceChipStyles,
    guestTipStyles,
    css`
      :host {
        display: block;
        block-size: 100%;
      }
      header {
        background: var(--wt-color-bg);
      }
      .top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2) var(--wt-space-4) 0;
      }
      .chip::part(trigger) {
        background: transparent;
      }
      .skip {
        margin-inline-start: auto;
        --wt-action-text: var(--wt-color-text-muted);
        --wt-action-font-size: var(--wt-font-size-md);
        --wt-button-padding-inline: var(--wt-space-1);
      }
      .heading {
        padding: calc(var(--wt-space-3) + var(--wt-space-1) / 2) var(--wt-space-4)
          calc(var(--wt-space-1) + var(--wt-space-1) / 2);
      }
      .venue {
        margin: 0;
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
        color: var(--wt-color-text-muted);
      }
      h2 {
        margin: 0;
        font-size: var(--wt-font-size-xl);
        font-weight: var(--wt-font-weight-bold);
        text-wrap: balance;
      }
      .when {
        margin: 0;
        font-size: var(--wt-font-size-md);
        color: var(--wt-color-text-muted);
        text-wrap: pretty;
      }
      .row,
      .discount {
        display: grid;
        grid-template-columns: calc(var(--wt-space-6) - var(--wt-space-1)) minmax(0, 1fr) auto;
        padding: calc(var(--wt-space-2) + 1px) var(--wt-space-4);
        border-bottom: 1px solid var(--wt-color-border);
        background: var(--wt-color-surface);
        font-variant-numeric: tabular-nums;
      }
      .row > :last-child,
      .discount > :last-child {
        padding-inline-start: var(--wt-space-2);
      }
      .row > :nth-child(2),
      .discount .label {
        overflow-wrap: anywhere;
      }
      .discount {
        color: var(--wt-color-text-muted);
      }
      .discount .label {
        grid-column: 2;
      }
      .total {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: calc(var(--wt-space-3) + var(--wt-space-1) / 2) var(--wt-space-4);
        font-size: var(--wt-font-size-xl);
        font-weight: var(--wt-font-weight-bold);
        font-variant-numeric: tabular-nums;
      }
      .failed {
        margin: 0;
        padding: var(--wt-space-4);
      }
      .total wt-placeholder {
        inline-size: calc(var(--wt-space-6) * 3);
        block-size: var(--wt-font-size-xl);
      }
      @media ${unsafeCSS(LANDSCAPE_PHONE)} {
        .total {
          position: sticky;
          inset-block-end: 0;
          background: var(--wt-color-bg);
        }
        wt-foot-button-bar wt-button {
          flex: 1 1 0;
        }
      }
      /* From 620 px wide, a label too long for its half keeps one line and takes its width, the
         other button the rest. Where the two cannot share the row that way (FootHalves), and
         always when narrower, each label wraps in its half so the two stay side by side: a stacked
         foot is taller and covers keys. */
      @media ${unsafeCSS(LANDSCAPE_PHONE)} and (min-width: 620px) {
        wt-foot-button-bar:not([data-guest-foot-halves]) wt-button {
          min-inline-size: fit-content;
        }
      }
    `,
  ];

  @property({ attribute: false }) view!: GuestBillView;
  /** The guest's language pick, held by the host so that its own words can follow it. */
  @property({ attribute: false }) picked: string | null = null;
  /** Whether this payment can take the guest's tip. */
  @property({ type: Boolean }) tipOffered = false;
  /** Whether the tip's step is open, held by the host. */
  @property({ type: Boolean }) tipStep = false;
  /** Whether the custom amount's step is open over the tip's, held by the host. */
  @property({ type: Boolean }) customStep = false;
  @state() private tip: GuestTipPercent | null = null;
  /** The total the guest typed on the custom amount's step, kept while they step back. */
  @state() private typed = "";
  #shownStep?: "bill" | "tip" | "custom";
  #headingFocus = false;
  #focusedPart: Element | null = null;
  readonly #landscape = new SidewaysFoot(this, "data-guest-");
  readonly #fit = new PanelKeysFit(this, compactKeys(this), {
    panel: "[data-guest-custom-step]",
    content: ".custom",
    keys: "till-numeric-pad",
  });

  constructor() {
    super();
    new FootHalves(this);
  }

  get #tipShown(): boolean {
    return guestTipShown(this.view, this.tipOffered);
  }

  get #onTipStep(): boolean {
    return this.tipStep && this.#tipShown;
  }

  get #onCustomStep(): boolean {
    return this.#onTipStep && this.customStep;
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.get("tipOffered") === true && !this.tipOffered) {
      this.tip = null;
      this.typed = "";
    }
    if (this.view.total !== null && chosenGuestTip(this.view.total, this.tip) === null)
      this.tip = null;
    const shown = this.#onCustomStep ? "custom" : this.#onTipStep ? "tip" : "bill";
    const focused = this.shadowRoot!.activeElement;
    // Focus follows the step to its heading, unless it sits on the language choice, which stays.
    if (this.#shownStep !== undefined && shown !== this.#shownStep)
      this.#headingFocus = !focused?.closest(".top");
    // Turning the phone redraws the heading, so focus on it must follow.
    else this.#headingFocus = focused?.id === "guest-bill-heading";
    this.#focusedPart = focused?.matches(
      "[data-guest-tip], [data-guest-custom], wt-foot-button-bar > wt-button",
    )
      ? focused
      : null;
    this.#shownStep = shown;
  }

  override updated(): void {
    const partLeftOut = this.#leftOut(this.#focusedPart);
    this.#focusedPart = null;
    if (!this.#headingFocus && !partLeftOut) return;
    this.#headingFocus = false;
    this.renderRoot.querySelector<HTMLElement>("#guest-bill-heading")!.focus();
  }

  /**
   * Whether a focused tile or foot button is gone with no new copy of it: a phone turn or a changed
   * foot redraws a button that `SidewaysFoot` then refocuses, so only a part left out moves focus.
   */
  #leftOut(part: Element | null): boolean {
    if (part?.isConnected !== false) return false;
    const name = part.getAttributeNames().find((each) => each.startsWith("data-guest-"))!;
    const value = part.getAttribute(name);
    return ![...this.renderRoot.querySelectorAll(`[${name}]`)].some(
      (each) => each.getAttribute(name) === value,
    );
  }

  #step(tip: boolean): void {
    this.dispatchEvent(new CustomEvent("guest-bill-tip-step", { detail: { tip } }));
  }

  #custom(custom: boolean): void {
    this.dispatchEvent(new CustomEvent("guest-bill-custom-step", { detail: { custom } }));
  }

  #pick(code: string): void {
    this.dispatchEvent(new CustomEvent("guest-bill-language", { detail: { code } }));
  }

  #done(): void {
    this.tip = null;
    this.typed = "";
    this.dispatchEvent(new CustomEvent("guest-bill-done", { bubbles: true, composed: true }));
  }

  #tipDone(amount: string): void {
    this.dispatchEvent(
      new CustomEvent("guest-bill-tip-done", { detail: { amount }, bubbles: true, composed: true }),
    );
  }

  /** Step 3's Done, null while it stays off. */
  #customDone(custom: CustomGuestTip | null): (() => void) | null {
    const tip = custom?.tip;
    return custom === null ? null : tip ? () => this.#tipDone(tip) : () => this.#done();
  }

  #foot(
    labels: ReturnType<typeof guestBillLabelsFor>,
    sideways: boolean,
    customDone: (() => void) | null,
  ) {
    if (this.#onCustomStep)
      return guestTipFoot(labels, customDone, () => this.#custom(false), true, sideways);
    if (this.#onTipStep) {
      const tip = chosenGuestTip(this.view.total, this.tip);
      const done = tip === null ? null : () => this.#tipDone(tip);
      return guestTipFoot(labels, done, () => this.#step(false), false, sideways);
    }
    if (!this.#tipShown)
      return html`<wt-button variant="primary" data-guest-done @click=${this.#done}
        >${labels.handBack}</wt-button
      >`;
    const main = html`<wt-button
      variant="primary"
      data-guest-leave-tip
      @click=${() => this.#step(true)}
      >${labels.leaveTip}</wt-button
    >`;
    const other = html`<wt-button variant="secondary" data-guest-done @click=${this.#done}
      >${labels.noTip}</wt-button
    >`;
    return mainLast(sideways, main, other);
  }

  #bill(language: string) {
    const { view } = this;
    // The server words every line in the venue's first receipt language, the first one offered.
    const namesLanguage = view.languages[0] ?? view.language;
    const labels = guestBillLabelsFor(language);
    return html`<div lang=${language}>
      ${repeat(
        view.rows,
        (row) => row.id,
        (row) =>
          html`<div class="row" data-guest-row>
              <span>${row.quantity}</span
              ><span lang=${namesLanguage} data-guest-name>${row.name}</span
              ><span>${row.surcharge ? "+" : ""}${formatMoney(row.price, language)}</span>
            </div>
            ${row.discounts.map((discount) => this.#discount(discount, language))}`,
      )}
      ${view.billDiscounts.map((discount) => this.#discount(discount, language))}
      ${this.#failed(language)}
      <div class="total" data-guest-total ?hidden=${view.failed}>
        <span>${labels.total}</span>
        ${
          view.total === null
            ? html`<wt-placeholder></wt-placeholder>`
            : html`<span>${formatMoney(view.total, language)}</span>`
        }
      </div>
    </div>`;
  }

  #failed(language: string) {
    return this.view.failed
      ? html`<p class="failed" role="alert" lang=${language} data-guest-failed>
          ${guestBillLabelsFor(language).failed}
        </p>`
      : nothing;
  }

  #languageChip(language: string, heading: string) {
    const choices = this.view.languages.map((code) => ({
      key: code,
      label: languageDisplayName(code, code, true, installedContentLanguagePresentation()),
      lang: code,
    }));
    const shown = choices.find((choice) => choice.key === language)?.label ?? "";
    return html`<span lang=${language}
      >${choiceChip({
        name: "guest-language",
        label: `${shown}, ${heading}`,
        heading,
        chosen: language,
        choices,
        choose: (code) => this.#pick(code),
      })}</span
    >`;
  }

  #discount(discount: GuestBillDiscount, language: string) {
    const label = adjustmentLabel(discount.adjustment, language, receiptLabelsFor(language));
    return html`<div class="discount" data-guest-discount>
      <span class="label">${label}</span
      ><span>${formatMoney(negateDecimal(decimal(discount.takes)), language)}</span>
    </div>`;
  }

  #heading(
    step: "bill" | "tip" | "custom",
    language: string,
    labels: ReturnType<typeof guestBillLabelsFor>,
  ) {
    const { view } = this;
    const opened = `${formatAbsoluteDate(view.shownAt, language)}, ${formatClockTime(view.shownAt, undefined, language)}`;
    return html`<div class="heading" lang=${language} data-guest-part>
      ${
        step === "bill"
          ? html`<p class="venue" data-guest-venue>${view.venueName}</p>
              <h2 id="guest-bill-heading" tabindex="-1">${labels.heading}</h2>
              <p class="when" data-guest-when>
                ${fill(labels.table, { table: view.table })} · ${opened}
              </p>`
          : // A heading element of its own for each step, not one whose words change in place.
            keyed(step, guestTipHeading(labels, view.total, language, step === "custom"))
      }
    </div>`;
  }

  override render() {
    const { view } = this;
    const tipStep = this.#onTipStep;
    const step = this.#onCustomStep ? "custom" : tipStep ? "tip" : "bill";
    const custom = step === "custom" ? customGuestTip(view.total, this.typed) : null;
    const customDone = this.#customDone(custom);
    const language = guestLanguage(view, this.picked);
    const labels = guestBillLabelsFor(language);
    const sideways = this.#landscape.matches;
    // Sideways, the heading scrolls away with the bill so the Total and the tiles keep the height.
    const heading = this.#heading(step, language, labels);
    const bodyLabel = {
      bill: labels.heading,
      tip: labels.tipHeading,
      custom: labels.customHeading,
    };
    return html`<wt-full-screen-panel
      .bodyLabel=${bodyLabel[step]}
      ?data-guest-custom-step=${step === "custom"}
      ?data-crowded=${step === "custom" && this.#fit.crowded}
    >
      <header slot="header">
        <div class="top">
          ${view.languages.length > 1 ? this.#languageChip(language, labels.language) : nothing}
          ${
            tipStep
              ? nothing
              : html`<wt-button class="skip" variant="ghost" data-guest-skip @click=${this.#done}
                  >${t("guest_bill.skip")}</wt-button
                >`
          }
        </div>
        ${sideways ? nothing : heading}
      </header>
      ${sideways && step !== "custom" ? heading : nothing}
      ${
        step === "custom"
          ? html`${guestCustomEntry({
              labels,
              total: view.total,
              typed: this.typed,
              tip: custom?.tip ?? null,
              language,
              compact: this.#fit.compactKeys,
              heading: sideways ? heading : nothing,
              done: customDone,
              type: (typed) => (this.typed = typed),
            })}`
          : step === "tip"
            ? html`${guestTipChoices(
                labels,
                view.total,
                this.tip,
                language,
                (percent) => (this.tip = percent),
                () => this.#custom(true),
              )}`
            : this.#bill(language)
      }
      <wt-foot-button-bar slot="footer" lang=${language} layout=${sideways ? "row" : nothing}
        >${this.#foot(labels, sideways, customDone)}</wt-foot-button-bar
      >
    </wt-full-screen-panel>`;
  }
}

/**
 * Measures whether a row foot's buttons, each label on one line, share the row; where they would
 * wrap onto a second row, marks the bar `data-guest-foot-halves` so each takes an equal half. It
 * measures when the host, the bar or a button changes size, and after an update that changes the
 * bar's layout, its buttons, which of them are hidden or their labels.
 */
class FootHalves implements ReactiveController {
  readonly #host: LitElement;
  /** The bar's layout and each button with its hidden state and label, as last measured. */
  #measured: unknown[] = [];
  readonly #observed = new Set<Element>();
  #frame = 0;
  // In the same frame, so the frame painted at a new screen size already has its foot. Pay's
  // full-screen window fixes the host's size, so the mark cannot change it and loop here; a holder
  // sized by its content would.
  readonly #screen = new ResizeObserver(() => this.#fit());
  readonly #buttons = new ResizeObserver(() => {
    // In the next frame: the mark changes the buttons' size, so a fit here would be a loop.
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(() => this.#fit());
  });

  constructor(host: LitElement) {
    this.#host = host;
    host.addController(this);
  }

  hostConnected(): void {
    this.#screen.observe(this.#host);
    const bar = this.#bar();
    if (bar !== null) this.#watch(bar);
  }

  hostDisconnected(): void {
    this.#screen.disconnect();
    this.#buttons.disconnect();
    this.#observed.clear();
    this.#measured = [];
    cancelAnimationFrame(this.#frame);
  }

  hostUpdated(): void {
    const bar = this.#bar()!;
    const buttons = this.#watch(bar);
    void Promise.all(buttons.map((button) => button.updateComplete)).then(() => {
      const decides = [
        bar.getAttribute("layout"),
        ...buttons.flatMap((button) => [button, button.hidden, button.textContent]),
      ];
      if (
        decides.length === this.#measured.length &&
        decides.every((each, index) => each === this.#measured[index])
      )
        return;
      this.#measured = decides;
      this.#fit();
    });
  }

  #bar(): HTMLElement | null {
    return this.#host.renderRoot.querySelector("wt-foot-button-bar");
  }

  #watch(bar: HTMLElement): LitElement[] {
    const buttons = [...bar.querySelectorAll<LitElement>("wt-button")];
    const parts = new Set<Element>([bar, ...buttons]);
    for (const part of this.#observed) {
      if (parts.has(part)) continue;
      this.#buttons.unobserve(part);
      this.#observed.delete(part);
    }
    for (const part of parts) {
      if (this.#observed.has(part)) continue;
      this.#observed.add(part);
      this.#buttons.observe(part);
    }
    return buttons;
  }

  // A mark taken off to measure goes back within one task, so the foot measured without it never
  // paints.
  #fit(): void {
    const bar = this.#bar();
    if (bar === null) return;
    if (bar.hasAttribute("data-guest-foot-halves")) bar.removeAttribute("data-guest-foot-halves");
    if (bar.getAttribute("layout") !== "row") return;
    const tops = [...bar.querySelectorAll("wt-button:not([hidden])")].map(
      (button) => button.getBoundingClientRect().top,
    );
    if (tops.some((top) => top !== tops[0])) bar.toggleAttribute("data-guest-foot-halves", true);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-guest-bill": TillGuestBill;
  }
}
