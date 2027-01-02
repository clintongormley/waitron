import {
  LitElement,
  css,
  html,
  nothing,
  unsafeCSS,
  type PropertyValues,
  type ReactiveController,
  type TemplateResult,
} from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { GuestBillLabels } from "@waitron/country";
import { ref } from "lit/directives/ref.js";
import { syncScrollTabStop } from "@waitron/ui/src/scroll-tab-stop.js";
import { cutThroughRow, scrollingBox } from "@waitron/ui/src/popup-helpers.js";
import { repeat } from "lit/directives/repeat.js";
import {
  adjustmentLabel,
  guestBillLabelsFor,
  installedContentLanguagePresentation,
  receiptLabelsFor,
} from "@waitron/country-packs";
import {
  DEFAULT_TIP_RATES,
  decimal,
  formatMoney,
  formatRecentMinute,
  languageDisplayName,
  negateDecimal,
} from "@waitron/shared";
import { failedReadPanel, firstReadNoticeStyles } from "./first-read-notice.js";
import { baseStyles, MediaQueryController } from "@waitron/ui";
import { choiceChip, choiceChipStyles } from "@waitron/ui/src/components/choice-chip.js";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import { fill } from "../i18n/t.js";
import { guestLanguage, type GuestBillDiscount, type GuestBillView } from "../state/guest-bill.js";
import {
  chosenGuestTip,
  customGuestTip,
  customGuestShort,
  guestTipShown,
  type CustomGuestTip,
} from "../state/guest-tip.js";
import { dishQuantityText } from "./dish-format.js";
import { rowAmount } from "./row-text.js";
import { AmountFeedback } from "./till-amount-entry.js";
import { PanelKeysFit, compactKeys } from "./compact-keys.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { SidewaysFoot, mainLast } from "./sideways-foot.js";
import {
  choiceDone,
  guestShareBody,
  guestShareHeading,
  guestShareStyles,
  guestTipTiles,
  openingChoice,
  shareLabels,
  type GuestShare,
  type GuestTipChoice,
  type GuestTipDone,
} from "./guest-share.js";
import { guestTipChoices } from "@waitron/ui/src/bill-money/guest-tip.js";
import {
  guestCustomEntry,
  guestCustomFoot,
  guestCustomHeading,
  guestTipBack,
  guestTipStyles,
} from "./guest-tip-steps.js";

type GuestStep = "bill" | "custom" | "share";

@customElement("till-guest-bill")
export class TillGuestBill extends LitElement {
  static override styles = [
    firstReadNoticeStyles,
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
        min-inline-size: 0;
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
      wt-foot-button-bar wt-button:is([data-guest-custom-back], [data-guest-tip-back]):not([slot]) {
        --wt-action-font-size: var(--wt-font-size-md);
        --wt-action-text: var(--wt-color-primary-text);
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
        grid-template-columns: minmax(0, 1fr) auto;
        padding: calc(var(--wt-space-2) + 1px) var(--wt-space-4);
        border-bottom: 1px solid var(--wt-color-border);
        background: var(--wt-color-surface);
        font-variant-numeric: tabular-nums;
      }
      .row > :last-child:not(:first-child),
      .discount > :last-child {
        padding-inline-start: var(--wt-space-2);
      }
      .row > :first-child,
      .discount > :first-child {
        overflow-wrap: anywhere;
      }
      [data-guest-extra] {
        padding-inline-start: var(--wt-space-6);
      }
      .row-qty {
        white-space: nowrap;
      }
      .row[data-venue-unit] .row-qty {
        white-space: normal;
      }
      .discount {
        color: var(--wt-color-text-muted);
      }
      [data-guest-share-step]:has(.inline-bill)::part(body) {
        display: grid;
        grid-template: minmax(0, 1fr) / minmax(0, 1fr);
      }
      .inline-bill {
        display: grid;
        block-size: 100%;
        grid-template-rows: minmax(var(--wt-tap-min), 1fr) auto;
        grid-template-columns: minmax(0, 1fr);
      }
      .dishes {
        overflow: auto;
        overscroll-behavior: contain;
      }
      .dishes:focus-visible {
        outline-offset: calc(-1 * var(--wt-space-1));
      }
      .inline-bill .share-tip {
        padding-block-start: var(--wt-space-1);
      }
      .inline-bill .tips {
        grid-auto-flow: column;
        grid-auto-columns: minmax(0, 1fr);
      }
      :where([data-guest-wide]) {
        .inline-bill {
          grid-template-rows: 1fr;
          grid-template-columns: minmax(0, 1fr) var(--wt-tip-column);
        }
        .dishes {
          border-inline-end: var(--wt-field-line-width) solid var(--wt-color-border);
        }
        .inline-bill .share-tips {
          align-self: stretch;
          display: flex;
          flex-direction: column;
        }
        .inline-bill .share-tip {
          margin-block-start: auto;
        }
        wt-foot-button-bar:has([data-guest-leave-tip]) wt-button {
          flex: 1 1 0;
        }
        &[data-crowded]:has(.inline-bill) wt-foot-button-bar {
          --wt-foot-padding-bottom: var(--wt-space-2);
        }
        &[data-crowded] .inline-bill .total:not([hidden]) {
          padding-block: 0;
          line-height: 1.05;
        }
        &[data-crowded] .inline-bill [data-guest-tip]::part(label),
        &[data-crowded] .inline-bill [data-guest-tip]::part(hint) {
          line-height: 1.05;
        }
        .inline-bill .total:not([hidden]) {
          padding-block: var(--wt-space-1);
        }
      }
      .total:not([hidden]) {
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
      .total[data-pinned] {
        position: sticky;
        inset-block-end: 0;
        background: var(--wt-color-bg);
        padding-block: calc(
          var(--wt-space-3) + var(--wt-space-1) / 2 + var(--guest-total-extra) / 2
        );
      }
      @media ${unsafeCSS(LANDSCAPE_PHONE)} {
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
    guestShareStyles,
  ];

  @property({ attribute: false }) view!: GuestBillView;
  /** The guest's language pick, held by the host so that its own words can follow it. */
  @property({ attribute: false }) picked: string | null = null;
  /** Whether this payment can take the guest's tip. */
  @property({ type: Boolean }) docked = false;
  @property({ type: Boolean }) tipOffered = false;
  @property({ attribute: false }) tipRates: readonly string[] = DEFAULT_TIP_RATES;
  @state() private expanded = false;
  /** Whether the custom amount's step is open, held by the host. */
  @property({ type: Boolean }) customStep = false;
  /** One guest's share to ask about in place of the whole bill, or null. It always offers a tip, and
   * its tips are worked out on the share, so `tipOffered` and a failed read do not matter. */
  @property({ attribute: false }) share: GuestShare | null = null;

  @state() private tip: GuestTipChoice["tip"] = null;
  /** The total the guest typed on the custom amount's step, kept while they step back. */
  @state() private typed = "";
  /** Whether this guest chose or typed anything, so a share's opening tip no longer replaces it. */
  #touched = false;
  readonly #feedback = new AmountFeedback(this);
  #shownStep?: string;
  #headingFocus = false;
  #focusedPart: Element | null = null;
  readonly #landscape = new SidewaysFoot(this, "data-guest-");
  readonly #wide = new MediaQueryController(this, "(orientation: landscape)");
  readonly #compactKeys = compactKeys(this);
  readonly #fit = new PanelKeysFit(this, this.#compactKeys, {
    panel: "[data-guest-custom-step]",
    content: ".custom",
    keys: "till-numeric-pad",
  });
  readonly #shareFit = new PanelKeysFit(this, this.#compactKeys, {
    panel: "[data-guest-share-step]",
    content: ".share",
  });

  constructor() {
    super();
    new FootHalves(this);
  }

  get #tipShown(): boolean {
    return guestTipShown(this.view, this.tipOffered);
  }

  get #step(): GuestStep {
    if (this.customStep && (this.share !== null || this.expanded)) return "custom";
    return this.share === null ? "bill" : "share";
  }

  /** What the tip is worked out on. */
  get #tippedOn(): string | null {
    return this.share === null ? this.view.total : this.share.amount;
  }

  #hold({ tip, typed }: GuestTipChoice, touched: boolean): void {
    this.tip = tip;
    this.typed = typed;
    this.#touched = touched;
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (this.share === null && !this.#tipShown) this.expanded = false;
    if (changed.has("share")) {
      const last = changed.get("share");
      if (
        last?.items !== this.share?.items ||
        last?.guest !== this.share?.guest ||
        last?.guests !== this.share?.guests
      ) {
        this.expanded = false;
        this.#hold({ tip: null, typed: "" }, false);
      }
    }
    if (this.share !== null) {
      if (this.share.opens || this.share.changes) this.expanded = true;
      if (!this.#touched) this.#hold(openingChoice(this.share), false);
    } else if (changed.get("tipOffered") === true && !this.tipOffered)
      this.#hold({ tip: null, typed: "" }, false);
    const tippedOn = this.#tippedOn;
    if (tippedOn !== null && this.tip !== "custom" && chosenGuestTip(tippedOn, this.tip) === null)
      this.tip = null;
    const step = this.#step;
    // The next guest's share is a new screen, whichever step the last guest left.
    const shown = `${step} ${this.expanded} ${this.share?.guest}`;
    const focused = this.shadowRoot!.activeElement;
    // Focus follows the step to its heading, unless it sits on the language choice, which stays.
    // A share takes the place of a screen whose focused button is gone.
    if (this.#shownStep === undefined) this.#headingFocus = this.share !== null;
    else if (shown !== this.#shownStep) this.#headingFocus = !focused?.closest(".top");
    else if (focused?.matches("[data-first-read-retry]")) this.#headingFocus = !this.view.failed;
    // Turning the phone redraws the heading, so focus on it must follow.
    else this.#headingFocus = focused?.id === "guest-bill-heading";
    this.#focusedPart = focused?.matches(
      "[data-guest-tip], [data-guest-custom], wt-foot-button-bar > wt-button",
    )
      ? focused
      : null;
    if (shown !== this.#shownStep) this.#feedback.reset();
    this.#shownStep = shown;
  }

  override updated(changed: PropertyValues): void {
    const partLeftOut = this.#leftOut(this.#focusedPart);
    this.#focusedPart = null;
    if (!this.#headingFocus && !partLeftOut) return;
    this.#headingFocus = false;
    if (
      changed.has("expanded") &&
      !this.share?.opens &&
      !this.share?.changes &&
      this.expanded &&
      this.#step !== "custom" &&
      this.#tippedOn !== null
    ) {
      const first = this.renderRoot.querySelector<LitElement>(
        "[data-guest-tip], [data-guest-custom]",
      )!;
      void first.updateComplete.then(() => first.focus());
      return;
    }
    const heading = this.renderRoot.querySelector<HTMLElement>("#guest-bill-heading")!;
    queueMicrotask(() => heading.focus());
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

  #custom(custom: boolean): void {
    this.dispatchEvent(new CustomEvent("guest-bill-custom-step", { detail: { custom } }));
  }

  #pick(code: string): void {
    this.dispatchEvent(new CustomEvent("guest-bill-language", { detail: { code } }));
  }

  #done(): void {
    this.#hold({ tip: null, typed: "" }, true);
    this.dispatchEvent(new CustomEvent("guest-bill-done", { bubbles: true, composed: true }));
  }

  #tipDone(detail: GuestTipDone): void {
    this.dispatchEvent(
      new CustomEvent("guest-bill-tip-done", { detail, bubbles: true, composed: true }),
    );
  }

  /** Hands back with the tip a share opened with, at its current amount, or with none. */
  #restoreTip(): void {
    const opened =
      this.share === null ? null : choiceDone(this.share.amount, openingChoice(this.share));
    if (opened === null) this.#done();
    else this.#tipDone(opened);
  }

  /** Step 3's Done, null while it stays off. */
  #customDone(custom: CustomGuestTip | null): (() => void) | null {
    const amount = custom?.tip;
    if (this.#tippedOn === null) return null;
    if (custom === null)
      return this.#feedback.attempted ? null : () => this.#feedback.refuse(this.shadowRoot!);
    return amount ? () => this.#tipDone({ amount, percent: null }) : () => this.#done();
  }

  #foot(
    step: GuestStep,
    labels: GuestBillLabels,
    sideways: boolean,
    customDone: (() => void) | null,
  ) {
    if (step === "custom")
      return guestCustomFoot(labels, customDone, () => this.#custom(false), sideways);
    const none = html`<wt-button variant="secondary" data-guest-done @click=${this.#done}
      >${labels.noTip}</wt-button
    >`;
    if (this.expanded) {
      if (!this.share?.changes) return none;
      const back = () => this.#restoreTip();
      const unknown = this.share.amount === null;
      return mainLast(sideways, none, guestTipBack(labels, "tip", back, sideways, unknown));
    }
    if (step === "bill" && !this.#tipShown)
      return html`<wt-button variant="primary" data-guest-done @click=${this.#done}
        >${labels.handBack}</wt-button
      >`;
    const main = html`<wt-button
      variant="primary"
      data-guest-leave-tip
      @click=${() => (this.expanded = true)}
      >${labels.leaveTip}</wt-button
    >`;
    return mainLast(sideways, main, none);
  }

  #tips(labels: GuestBillLabels, language: string) {
    const total = this.#tippedOn;
    const { tip, typed } = this;
    const custom = tip === "custom";
    const typedTip = custom ? (choiceDone(total, { tip, typed })?.amount ?? null) : null;
    return guestTipChoices(
      labels,
      total,
      this.tipRates,
      custom ? null : tip,
      language,
      (percent) => {
        const amount = chosenGuestTip(this.#tippedOn, percent);
        if (amount !== null) this.#tipDone({ amount, percent });
      },
      () => this.#custom(true),
      custom && (typedTip !== null || total === null) ? { amount: typedTip } : null,
    );
  }

  #dishFrame = 0;
  #dishObserver?: ResizeObserver;
  #watchDishes(list?: Element): void {
    cancelAnimationFrame(this.#dishFrame);
    this.#dishObserver?.disconnect();
    if (!(list instanceof HTMLElement)) return;
    this.#dishFrame = requestAnimationFrame(() => {
      const body = scrollingBox(list)!;
      const dishes = body.classList.contains("dishes");
      const rows = "[data-guest-name], .discount > :first-child";
      const fit = () => {
        // Measure the full space before sharing any spare pixels above and below Total.
        const total = list.nextElementSibling as HTMLElement | null;
        if (dishes) {
          syncScrollTabStop(body, "overflow", guestBillLabelsFor(body.parentElement!.lang).heading);
          body.style.removeProperty("padding-block-start");
        }
        total?.removeAttribute("data-pinned");
        const room =
          body.getBoundingClientRect().bottom -
          body.scrollTop -
          list.getBoundingClientRect().top -
          (total?.getBoundingClientRect().height ?? 0);
        if (!total) {
          body.style.paddingBlockStart = `${Math.ceil(room - cutThroughRow(list, room, rows))}px`;
          return;
        }
        if (total.hidden || list.getBoundingClientRect().height <= room) return;
        const cut = cutThroughRow(list, room, rows);
        total.style.setProperty("--guest-total-extra", `${room - cut}px`);
        total.toggleAttribute("data-pinned", true);
      };
      this.#dishObserver = new ResizeObserver(() => {
        cancelAnimationFrame(this.#dishFrame);
        this.#dishFrame = requestAnimationFrame(fit);
      });
      this.#dishObserver.observe(body);
      this.#dishObserver.observe(list);
      fit();
    });
  }

  #bill(language: string, beside = false) {
    const { view } = this;
    // The server words every line in the venue's first receipt language, the first one offered.
    const namesLanguage = view.languages[0] ?? view.language;
    return html`<div lang=${language}>
      <div ${ref(this.#watchDishes)}>
        ${repeat(
          view.rows,
          (row) => row.id,
          (row) =>
            html`${[row, ...row.extras].map(
              (part, index) =>
                html`<div
                  class="row"
                  ?data-guest-row=${index === 0}
                  ?data-guest-extra=${index !== 0}
                  ?data-venue-unit=${part.unitName != null && part.hardwareUnit == null}
                >
                  <span
                    ><span lang=${namesLanguage} data-guest-name>${part.name}</span
                    >${rowAmount(part.name, dishQuantityText(part.name, part.quantity, part, language))}</span
                  >
                  ${index === 0 && row.dishPrice === null ? nothing : html`<span>${index === 0 && row.surcharge ? "+" : ""}${formatMoney(index === 0 ? row.dishPrice! : part.price, language)}</span>`}
                </div>`,
            )}
            ${row.discounts.map((discount) => this.#discount(discount, language))}`,
        )}
        ${view.billDiscounts.map((discount) => this.#discount(discount, language))}
        ${this.#failed(language)}
      </div>
      ${beside ? nothing : this.#total(language)}
    </div>`;
  }

  #total(language: string) {
    const { view } = this;
    const labels = guestBillLabelsFor(language);
    return html`<div class="total" data-guest-total ?hidden=${view.failed}>
      <span>${labels.total}</span>
      ${
        view.total === null
          ? html`<wt-placeholder></wt-placeholder>`
          : html`<span>${formatMoney(view.total, language)}</span>`
      }
    </div>`;
  }

  #failed(language: string) {
    return this.view.failed
      ? html`<div class="failed" data-guest-failed>
          ${failedReadPanel(
            guestBillLabelsFor(language).failed,
            () =>
              this.dispatchEvent(
                new CustomEvent("guest-bill-retry", { bubbles: true, composed: true }),
              ),
            language,
          )}
        </div>`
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
      <span>${label}</span
      ><span>${formatMoney(negateDecimal(decimal(discount.takes)), language)}</span>
    </div>`;
  }

  #heading(step: GuestStep, language: string, labels: GuestBillLabels) {
    const { view, share } = this;
    return html`<div class="heading" lang=${language} data-guest-part>
      ${
        step === "share" && share !== null
          ? guestShareHeading(labels, view, share, language)
          : step === "bill"
            ? html`<p class="venue" data-guest-venue>${view.venueName}</p>
                <h2 id="guest-bill-heading" tabindex="-1">${labels.heading}</h2>
                <p class="when" data-guest-when>
                  ${fill(labels.table, { table: view.table })} ·
                  ${formatRecentMinute(view.shownAt, language)}
                </p>`
            : // A heading element of its own for each step, not one whose words change in place.
              guestCustomHeading(labels, this.#tippedOn, language)
      }
    </div>`;
  }

  #body(
    step: GuestStep,
    labels: GuestBillLabels,
    language: string,
    heading: TemplateResult | typeof nothing,
    custom: CustomGuestTip | null,
    customDone: (() => void) | null,
  ) {
    if (step === "custom")
      return html`${guestCustomEntry({
        labels,
        total: this.#tippedOn,
        typed: this.typed,
        error: this.#feedback.error(
          custom !== null || this.#tippedOn === null
            ? ""
            : customGuestShort(this.#tippedOn, this.typed)
              ? labels.customShort
              : labels.customInvalid,
        ),
        tip: custom?.tip ?? null,
        language,
        compact: this.#fit.compactKeys,
        heading,
        done: customDone,
        type: (typed) => this.#hold({ tip: this.tip, typed }, true),
      })}`;
    if (step === "share")
      return guestShareBody(
        labels,
        this.#tippedOn,
        language,
        heading,
        this.expanded ? this.#tips(labels, language) : nothing,
      );
    if (!this.expanded) return html`${heading}${this.#bill(language)}`;
    const beside = this.#wide.matches && !this.docked;
    return html`<div class="share inline-bill" lang=${language}>
      <div class="dishes">${heading}${this.#bill(language, beside)}</div>
      <div class="share-tips">
        ${beside ? this.#total(language) : nothing}
        ${guestTipTiles(labels, this.#tips(labels, language))}
      </div>
    </div>`;
  }

  override render() {
    const { view, share } = this;
    const step = this.#step;
    const custom = step === "custom" ? customGuestTip(this.#tippedOn, this.typed) : null;
    const customDone = this.#customDone(custom);
    const language = guestLanguage(view, this.picked);
    const words = guestBillLabelsFor(language);
    const labels = share === null ? words : shareLabels(words);
    const shareLayout = step !== "custom" && this.expanded;
    const wide = this.#wide.matches && !this.docked;
    const sideways =
      this.#landscape.matches || (step !== "custom" && (share !== null || this.#tipShown) && wide);
    // Sideways, the heading scrolls away with the bill so the Total and the tiles keep the height.
    const heading = this.#heading(step, language, labels);
    const bodyLabel = {
      bill: labels.heading,
      custom: labels.customHeading,
      share: labels.shareHeading,
    };
    return html`<wt-full-screen-panel
      .bodyLabel=${bodyLabel[step]}
      ?data-guest-custom-step=${step === "custom"}
      ?data-guest-wide=${wide}
      ?data-guest-share-step=${shareLayout}
      ?data-compact=${shareLayout && this.#shareFit.compactKeys}
      ?data-crowded=${(step === "custom" && this.#fit.crowded) || (shareLayout && this.#shareFit.crowded)}
      ?data-tight=${shareLayout && this.#shareFit.tight}
    >
      <header slot="header">
        <div class="top">
          ${view.languages.length > 1 ? this.#languageChip(language, labels.language) : nothing}
        </div>
        ${sideways ? nothing : heading}
      </header>
      ${this.#body(step, labels, language, sideways ? heading : nothing, custom, customDone)}
      <wt-foot-button-bar slot="footer" lang=${language} layout=${sideways ? "row" : nothing}
        >${this.#foot(step, labels, sideways, customDone)}</wt-foot-button-bar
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
