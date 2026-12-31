import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";
import type { FailedReadView } from "../state/first-read.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import { trackDialog } from "./track-dialog.js";
import type { PropertyValues } from "lit";
import { baseStyles, formMessage, formMessageStyles, leaveCoordinatorFor } from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason, WtDialog } from "@waitron/ui";
import { t } from "../i18n/t.js";
import "./numeric-pad.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import { OrderColumnPlace } from "../screens/table-action-panel-placement.js";
import { CountdownController } from "../state/countdown-controller.js";
import { pinCircles, pinCirclesStyles, PinShake } from "./pin-dots.js";
import { MIN_PIN_LENGTH } from "@waitron/shared";
import { scrollersOf } from "@waitron/ui/src/components/step-sheet-measure.js";
import { sheetBackdropStyles } from "@waitron/ui/src/components/menu-sheet-styles.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import type { StaffMember } from "../api/device-session-api.js";

export interface OverrideConfirmDetail {
  personId: string;
  pin: string;
}

/** An approver's PIN refused, naming the approver whose PIN was sent: an answer that arrives after
 * the person moved on to another approver must not show, or lock, under that other one. */
export interface ApproverRefusal {
  sent?: number;
  code: string;
  personId: string;
  /** Only on `pin.throttled`: how long the server makes this approver wait. */
  retryAfterSeconds?: number;
  /** Words in place of the code's, where the caller knows the code covers more than one cause. */
  message?: string;
}

export function approverRefusal(error: unknown, personId: string): ApproverRefusal {
  const { code, retryAfterSeconds } = (error ?? {}) as {
    code?: unknown;
    retryAfterSeconds?: unknown;
  };
  if (typeof code !== "string") return { code: "server.internal", personId };
  return code === "pin.throttled" && typeof retryAfterSeconds === "number" && retryAfterSeconds > 0
    ? { code, personId, retryAfterSeconds }
    : { code, personId };
}

/** A sheet's next state once its approver's PIN was refused with `code`: the PIN window shows the
 * refusal, or, closed while the PIN was being checked, stays closed and the sheet says it, with
 * `closed`'s fields as well. */
export function afterApproverRefused<
  S extends { busy: boolean; refusal: string; approval?: { error: ApproverRefusal | null } },
>(
  open: S,
  pinWindowOpen: boolean,
  code: string,
  error: unknown,
  personId: string,
  closed: Partial<S> = {},
): S {
  return pinWindowOpen
    ? {
        ...open,
        busy: false,
        approval: { ...open.approval!, error: approverRefusal(error, personId) },
      }
    : { ...open, busy: false, approval: undefined, ...closed, refusal: overrideErrorText(code) };
}

export function pinRefusalKey(
  code: string,
): "override.pin_invalid" | "override.pin_throttled" | null {
  if (code === "pin.invalid") return "override.pin_invalid";
  return code === "pin.throttled" ? "override.pin_throttled" : null;
}

/** It NEVER surfaces the raw code — a domain code is an internal contract, not UI copy. */
export function overrideErrorText(code: string): string {
  const pin = pinRefusalKey(code);
  if (pin !== null) return t(pin);
  return code === "authorization.not_permitted" ? t("override.not_permitted") : t("override.error");
}

/**
 * Deliberately GENERIC: it knows nothing of the drawer or of any specific action. The caller supplies
 * the eligible authorizers (the dialog never fetches) and the failed attempt's refusal.
 */
@customElement("till-supervisor-override-dialog")
export class TillSupervisorOverrideDialog extends LitElement {
  static override styles = [
    firstReadNoticeStyles,
    baseStyles,
    formMessageStyles,
    pinCirclesStyles,
    css`
      .prompt {
        margin: 0 0 var(--wt-space-3);
        color: var(--wt-color-text-muted);
      }

      .approval-window::part(body) {
        padding-inline: var(--wt-modal-inline-padding);
      }

      .window-content {
        inline-size: var(--wt-till-form-column-width);
        max-inline-size: 100%;
      }

      .window-actions {
        flex: 1;
        min-inline-size: 0;
        margin-inline: calc(var(--wt-modal-inline-padding) - var(--wt-space-5));
      }

      /* The window divides and pads its own footer. */
      .window-actions wt-foot-button-bar::part(footer) {
        padding: 0;
        border: 0;
        background: none;
      }

      /* A long refusal wraps rather than widening the window. */
      .window-actions .form-message {
        contain: inline-size;
      }

      .approval-sheet {
        --wt-dialog-surface: transparent;
      }

      .approval-sheet::part(dialog) {
        box-shadow: none;
      }

      .approval-sheet::part(dialog)::backdrop {
        ${sheetBackdropStyles}
      }

      .approval-sheet::part(body) {
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
      }

      .approval-sheet wt-full-screen-panel {
        inline-size: 100%;
        block-size: auto;
        max-block-size: 100%;
        background: var(--wt-color-surface);
      }

      .sheet-header {
        padding-inline: var(--wt-space-4);
      }

      .sheet-header h2 {
        margin: var(--wt-space-1) 0;
        font-size: var(--wt-font-size-lg);
        text-wrap: balance;
      }

      .sheet-content {
        padding-inline: var(--wt-space-3);
        padding-block-end: var(--wt-space-2);
      }

      .sheet-content:has(> [data-first-read-failed]) {
        padding-inline: var(--wt-space-4);
        padding-block-end: var(--wt-space-3);
      }

      .sheet-content wt-combobox {
        display: block;
        inline-size: min(calc(100% - 2 * var(--wt-space-1)), var(--wt-till-form-column-width));
        margin-inline: auto;
        --wt-field-height: var(--wt-dropdown-row-height);
      }

      .sheet-content .pad-wrap {
        inline-size: min(100%, var(--wt-till-form-column-width));
        margin-inline: auto;
        --wt-action-weight: var(--wt-font-weight-normal);
      }

      .pad-wrap {
        container-type: inline-size;
        --wt-till-keypad-row-height: calc(var(--wt-tap-min) + var(--wt-space-2));
        --wt-till-keypad-gap: var(--wt-space-2);
        --wt-till-keypad-font-size: var(--wt-font-size-lg);
        /* Sized by its length, Clear's label stays inside its key in every language: a key is about
           a third of the pad wide, and a letter about half its font size. */
        --wt-till-keypad-clear-font-size: min(
          var(--wt-font-size-lg),
          calc(54cqi / var(--clear-label-length))
        );
      }

      .sheet-header,
      .sheet-actions {
        inline-size: min(100%, calc(var(--wt-till-form-column-width) + 2 * var(--wt-space-4)));
        margin-inline: auto;
      }

      .sheet-actions wt-foot-button-bar {
        --wt-foot-padding-bottom: max(var(--wt-space-4), env(safe-area-inset-bottom));
      }

      wt-foot-button-bar wt-button {
        flex: 1 1 0;
        min-inline-size: 0;
      }

      :is(.window-actions, .step-actions) wt-foot-button-bar {
        --wt-foot-action-font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
      }

      .sheet-actions wt-button {
        --wt-action-font-size: var(--wt-text-control-font-size);
      }

      :host([step]) {
        display: block;
      }

      .step-content {
        padding-inline: var(--wt-menu-row-padding-start);
        padding-block-end: var(--wt-space-4);
      }

      :is(.step-content, .window-content) wt-combobox {
        display: block;
        --wt-field-height: var(--wt-dropdown-row-height);
      }

      .step-actions {
        position: sticky;
        inset-block-end: 0;
        background: var(--wt-color-surface);
      }

      .step-actions wt-foot-button-bar {
        --wt-foot-padding-inline: var(--wt-menu-row-padding-start);
        --wt-foot-padding-bottom: max(
          calc(var(--wt-space-5) - var(--wt-space-1) / 4),
          env(safe-area-inset-bottom)
        );
      }
    `,
  ];

  @property({ attribute: false }) authorizers: StaffMember[] = [];

  @property({ attribute: false }) error: ApproverRefusal | null = null;
  @property({ attribute: false }) sheet?: {
    heading: string;
    prompt: string;
    failure?: { view: FailedReadView; retry: () => void };
  };
  /** Drawn as a step inside a sheet the host owns: no window, and Cancel leaves the closing to it. */
  @property({ type: Boolean, reflect: true }) step = false;
  /** The host is checking the sent PIN: Authorise shows it, and nothing more is sent meanwhile. */
  @property({ attribute: false }) busy = false;
  /** Where the order's column starts, for the rising sheet alone; the ordinary window uses
   * `inOrderColumn`. */
  @property({ attribute: false }) panelInset = 0;
  /** Centres the ordinary window in the order column, where the order has one. */
  @property({ attribute: false }) inOrderColumn = false;
  readonly #column = new OrderColumnPlace(this);
  /** Why the approval is asked for, above Who approves and the PIN pad. */
  @property({ attribute: false }) reason?: string;
  @property({ attribute: false }) coverUnderlay?: (covered: boolean) => void;
  /** Overrides the `prefers-reduced-motion` query, read when a wrong PIN shakes the dots. */
  @property({ attribute: false }) reducedMotion?: boolean;

  @property({ attribute: false }) initialPersonId?: string;
  @state() private selected?: StaffMember;
  @state() private pin = "";
  /** How many digits the last Authorise sent: a wrong PIN shows them red once the PIN is empty. */
  @state() private sent = 0;
  @state() private dismissed = false;
  @state() private active = true;
  /** The chosen approver's wait before they may try again. */
  readonly #wait = new CountdownController(this);
  #scope?: DraftScope<string>;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.coverUnderlay?.(false);
    this.#refit.disconnect();
    this.pin = "";
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  readonly #shake = new PinShake(this);

  override updated(changed: PropertyValues): void {
    this.coverUnderlay?.(this.active);
    this.#watchListClosing();
    if (changed.has("error") && this.error !== null) void this.#afterRefusal();
  }

  #watchedList?: ShadowRoot;

  /** Focus left on Who approves would take the next Enter to reopen the list instead of to the pad
   * (`state/pad-keys.ts`), so the pad takes it whenever the list closes with an approver chosen.
   * The list's `toggle` neither bubbles nor leaves the combobox's shadow root. */
  #watchListClosing(): void {
    const list = this.renderRoot.querySelector("wt-combobox")?.shadowRoot ?? undefined;
    if (list === undefined || list === this.#watchedList) return;
    this.#watchedList = list;
    list.addEventListener("toggle", (event) => this.#listToggled(event as ToggleEvent), true);
  }

  #listToggled(event: ToggleEvent): void {
    if (event.newState !== "closed" || this.selected === undefined || this.#wait.remaining > 0)
      return;
    const combobox = this.renderRoot.querySelector("wt-combobox");
    const focus = document.activeElement;
    if (focus !== null && focus !== document.body && !combobox?.matches(":focus-within")) return;
    // Scrolled to, the pad would push Who approves under the heading of a short sheet.
    this.renderRoot.querySelector<HTMLElement>("till-numeric-pad")?.focus({ preventScroll: true });
  }

  /** A refusal disables Authorise or locks the pad, which drops the focus they held to the page,
   * where a sheet around the step no longer hears Escape. The browser drops it only when it next
   * draws, so focus still on either of them now is about to be lost. */
  async #afterRefusal(): Promise<void> {
    const controls = [
      ...this.renderRoot.querySelectorAll<LitElement>("wt-button, till-numeric-pad"),
    ];
    await Promise.all(controls.map((control) => control.updateComplete));
    if (!this.isConnected) return;
    // While the approver waits, a window leaves focus on the page: it hears Escape from there, and
    // the pad takes the digits typed once the wait ends, which Who approves would keep.
    const move = this.step || this.#wait.remaining === 0;
    const unusable = this.renderRoot.querySelectorAll(".authorize[disabled], .pad-wrap[inert]");
    if (
      move &&
      (this.shadowRoot!.activeElement === null ||
        [...unusable].some((control) => control.matches(":focus-within")))
    )
      this.#focusEntry();
    if (this.#refusalFor(this.selected) === null) return;
    if (this.#pinLine() !== "") this.#shake.shake();
    if (this.#wait.remaining === 0) this.#showDots();
    this.#uncutKeys();
    this.#showWhoApproves();
    const pad = this.renderRoot.querySelector("till-numeric-pad");
    const rows = pad && scrollersOf(pad).find((scroller) => scroller !== null);
    if (rows) this.#refit.observe(rows);
  }

  // Turning the device resizes the rows, which moves the buttons' top edge across the pad.
  readonly #refit = new ResizeObserver(() => {
    if (this.#footText() === "" && this.#pinLine() === "") return;
    this.#uncutKeys();
    this.#showWhoApproves();
  });

  /** Where the edge above the buttons cuts a key row, scrolls the rows just far enough that the row
   * is whole: back with no wait running, where the rows are scrolled that far, so it lies below the
   * edge and the dots row above it moves down rather than up out of view; otherwise on, so it lies
   * above. */
  #uncutKeys(): void {
    const pad = this.renderRoot.querySelector("till-numeric-pad");
    const rows = pad === null ? undefined : scrollersOf(pad).at(-1);
    if (pad === null || rows == null) return;
    const line = this.#rowsEdge(rows);
    const cut = this.#keyBoxes(pad).find(({ top, bottom }) => top < line && bottom > line);
    if (cut === undefined) return;
    if (this.#wait.remaining === 0 && rows.scrollTop >= line - cut.top)
      rows.scrollTop -= line - cut.top;
    else rows.scrollTop += cut.bottom - line;
  }

  /** While the approver waits, the pad is locked and choosing someone else is what is left, so
   * where Who approves is not whole, scrolls the rows to the nearest place that shows it whole and
   * cuts no key row, where there is one. */
  #showWhoApproves(): void {
    const pad = this.renderRoot.querySelector("till-numeric-pad");
    const field = this.renderRoot.querySelector("wt-combobox");
    const rows = pad === null ? undefined : scrollersOf(pad).at(-1);
    if (this.#wait.remaining === 0 || pad === null || field === null || rows == null) return;
    const top = rows.getBoundingClientRect().top;
    const line = this.#rowsEdge(rows);
    const box = field.getBoundingClientRect();
    if (box.top >= top - 0.5 && box.bottom <= line + 0.5) return;
    const keys = this.#keyBoxes(pad);
    const cutAt = (by: number) =>
      keys.find((key) => key.top - by < line - 0.5 && key.bottom - by > line + 0.5);
    const nearest = box.top < top ? box.top - top : box.bottom - line;
    const cut = cutAt(nearest);
    const tries = cut === undefined ? [nearest] : [cut.top - line, cut.bottom - line];
    const by = tries.find(
      (by) =>
        rows.scrollTop + by >= -0.5 &&
        rows.scrollTop + by <= rows.scrollHeight - rows.clientHeight + 0.5 &&
        box.top - by >= top - 0.5 &&
        box.bottom - by <= line + 0.5 &&
        cutAt(by) === undefined,
    );
    if (by !== undefined) rows.scrollTop += by;
  }

  /** The step's buttons stick over the foot of the rows; the others' stand below them. */
  #rowsEdge(rows: HTMLElement): number {
    return (
      this.renderRoot.querySelector(".step-actions")?.getBoundingClientRect().top ??
      rows.getBoundingClientRect().bottom
    );
  }

  #keyBoxes(pad: Element): DOMRect[] {
    return [...(pad.shadowRoot?.querySelectorAll("[data-key]") ?? [])].map((key) =>
      key.getBoundingClientRect(),
    );
  }

  /** Where the rows scroll, scrolls them so the line above the dots starts them, as far as they
   * scroll. */
  #showDots(): void {
    const line = this.renderRoot.querySelector(".pin-line");
    const rows = line === null ? null : scrollersOf(line).at(-1);
    if (line === null || rows === null || rows === undefined) return;
    rows.scrollTop += line.getBoundingClientRect().top - rows.getBoundingClientRect().top;
  }

  #focusEntry(): void {
    const target =
      this.#wait.remaining > 0
        ? this.renderRoot.querySelector<HTMLElement>("wt-combobox")
        : this.renderRoot.querySelector<HTMLElement>("till-numeric-pad");
    target?.focus();
  }

  /** Asks about typed digits, if there are any, before `proceed`; the host decides what leaving
   * means. */
  requestLeave(reason: LeaveReason, proceed: () => void): void {
    if (this.#scope) void this.#leave!.request({ scopes: [this], reason, proceed });
    else proceed();
  }

  /** A freshly-delivered refusal for the chosen approver (the parent nulls then re-sets it per
   * attempt) must show, even after the operator dismissed the previous one by typing — so any
   * change to `error` re-arms it. */
  override willUpdate(changed: PropertyValues): void {
    if (changed.has("initialPersonId") && this.initialPersonId && !this.selected)
      this.selected = this.authorizers.find(({ personId }) => personId === this.initialPersonId);
    if (changed.has("error")) {
      // A sheet draws the step afresh when a PIN sent from elsewhere in it is refused.
      if (this.selected === undefined && this.error !== null) {
        this.selected = this.authorizers.find(({ personId }) => personId === this.error!.personId);
        this.sent = this.error.sent ?? MIN_PIN_LENGTH;
      }
      this.dismissed = false;
      this.#wait.stop();
      const seconds = this.#refusalFor(this.selected)?.retryAfterSeconds ?? 0;
      if (this.active && seconds > 0) this.#wait.start(seconds);
    }
    if (!this.active || this.#scope) return;
    this.#leave = leaveCoordinatorFor(this);
    this.#scope = this.#leave?.register<string>({
      id: this,
      current: () => this.pin,
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: (value) => (this.pin = value),
    });
  }

  #refusalFor(person: StaffMember | undefined): ApproverRefusal | null {
    return person !== undefined && this.error?.personId === person.personId ? this.error : null;
  }

  #select(person: StaffMember): void {
    if (!this.isConnected || !this.active || this.selected?.personId === person.personId) return;
    this.#wait.stop();
    this.selected = person;
    this.pin = "";
    this.sent = 0;
    this.#scope?.changed();
    this.dismissed = true;
  }

  #onPadChange(event: Event): void {
    event.stopPropagation();
    if (!this.isConnected || !this.active || this.busy) return;
    this.pin = (event as CustomEvent<{ value: string }>).detail.value;
    this.#scope?.changed();
    this.dismissed = true;
  }

  #confirm(): void {
    if (!this.isConnected || !this.active || this.busy) return;
    const person = this.selected;
    if (person === undefined || this.pin === "" || this.#wait.remaining > 0) return;
    const pin = this.pin;
    this.pin = "";
    this.sent = pin.length;
    this.#scope?.commit("");
    this.dispatchEvent(
      new CustomEvent<OverrideConfirmDetail>("override-confirm", {
        detail: { personId: person.personId, pin },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #cancel(): void {
    if (!this.isConnected || !this.active) return;
    if (this.#scope) {
      void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.requestClose("cancel");
      return;
    }
    this.#reportClose();
  }

  #closed(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.isConnected || !this.active) return;
    this.active = false;
    this.pin = "";
    this.#wait.stop();
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#reportClose();
  }

  #reportClose(): void {
    this.dispatchEvent(new CustomEvent("override-cancel", { bubbles: true, composed: true }));
  }

  override render() {
    if (this.step) return this.#renderStep();
    if (this.sheet) return this.#renderSheet(this.sheet);
    return html`<wt-dialog
      ${trackDialog()}
      class="approval-window"
      .panelInset=${this.inOrderColumn ? this.#column.insets.start : undefined}
      .open=${this.active}
      .beforeClose=${this.#scope ? this.#beforeClose : undefined}
      .heading=${t("override.title")}
      @wt-close=${(event: Event) => this.#closed(event)}
    >
      <div class="window-content">${this.#renderReason()} ${this.#renderEntry()}</div>
      <!-- A section keeps the bar's footer from being a second landmark beside one in the page. -->
      <section slot="footer" class="window-actions">
        ${this.#renderActions(() => this.#cancel())}
      </section>
    </wt-dialog>`;
  }

  get #locked(): boolean {
    return this.selected === undefined || this.#wait.remaining > 0;
  }

  /** A wrong PIN's words, or the wait's, for the line above the dots. */
  #pinLine(): string {
    if (this.#wait.remaining > 0) return t("override.pin_throttled");
    const refusal = this.#shownRefusal();
    return refusal !== null && pinRefusalKey(refusal.code) !== null
      ? (refusal.message ?? overrideErrorText(refusal.code))
      : "";
  }

  /** Any other refusal's words, for the line above the buttons. */
  #footText(): string {
    const refusal = this.#shownRefusal();
    return refusal !== null && pinRefusalKey(refusal.code) === null
      ? (refusal.message ?? overrideErrorText(refusal.code))
      : "";
  }

  #shownRefusal(): ApproverRefusal | null {
    const refusal = this.#refusalFor(this.selected);
    return refusal !== null && (refusal.retryAfterSeconds ?? 0) === 0 && !this.dismissed
      ? refusal
      : null;
  }

  #renderPad() {
    return html`<div
      class="pad-wrap"
      style=${styleMap({ "--clear-label-length": t("pad.clear").length })}
      ?inert=${this.#locked}
    >
      <till-numeric-pad
        mode="pin"
        data-buzz-on-click
        .value=${this.pin}
        @wt-change=${(event: Event) => this.#onPadChange(event)}
        @pad-enter=${() => pressIfEnabled(this.renderRoot.querySelector<HTMLElement>(".authorize"))}
      ></till-numeric-pad>
    </div>`;
  }

  #renderAuthorize() {
    // While busy the button is loading, not disabled, so the focus it holds stays on it.
    const disabled = !this.busy && (this.pin === "" || this.#locked);
    return html`<wt-button
      class="authorize"
      data-buzz-on-click
      variant="primary"
      ?disabled=${disabled}
      ?loading=${this.busy}
      @click=${() => this.#confirm()}
    >
      ${t("override.sheet_authorise")}
    </wt-button>`;
  }

  #renderActions(cancel: () => void) {
    return html`<wt-foot-button-bar layout="row">
      ${formMessage(this.#footText(), "message")}
      <wt-button class="cancel" variant="secondary" @click=${cancel}
        >${t("action.cancel")}</wt-button
      >
      ${this.authorizers.length > 0 ? this.#renderAuthorize() : nothing}
    </wt-foot-button-bar>`;
  }

  #renderReason() {
    return this.reason === undefined
      ? nothing
      : html`<p class="prompt" data-override-reason>${this.reason}</p>`;
  }

  #renderEntry() {
    if (this.authorizers.length === 0) return emptyReadMessage(t("override.no_supervisors"));
    return html`<wt-combobox
        name="approver"
        variant="boxed"
        label-above
        label=${t("override.who_approves")}
        placeholder=${t("override.pick_supervisor")}
        search="never"
        required
        .value=${this.selected?.personId ?? ""}
        .options=${this.authorizers.map(({ personId, displayName }) => ({
          value: personId,
          label: displayName,
        }))}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          const person = this.authorizers.find(({ personId }) => personId === event.detail.value);
          if (person) this.#select(person);
        }}
      ></wt-combobox>
      ${this.#renderDots()} ${this.#renderPad()}`;
  }

  #renderDots() {
    const line = this.#pinLine();
    const seconds = this.#wait.remaining;
    return pinCircles({ typed: this.pin.length, sent: this.sent, line, countdown: seconds });
  }

  #renderStep() {
    return html`<div class="approval-step" ${trackDialog()} .open=${this.active}>
      <div class="step-content">${this.#renderReason()} ${this.#renderEntry()}</div>
      <div class="step-actions">${this.#renderActions(() => this.#stepCancel())}</div>
    </div>`;
  }

  #stepCancel(): void {
    if (!this.isConnected || this.busy) return;
    this.requestLeave("navigation", () => this.#reportClose());
  }

  #renderSheet({ heading, prompt, failure }: NonNullable<TillSupervisorOverrideDialog["sheet"]>) {
    return html`<wt-dialog
      ${trackDialog()}
      class="approval-sheet"
      full-screen
      .panelInset=${this.panelInset}
      .open=${this.active}
      .beforeClose=${this.#scope ? this.#beforeClose : undefined}
      aria-label=${heading}
      @wt-close=${(event: Event) => this.#closed(event)}
    >
      <wt-full-screen-panel rising body-label=${heading}>
        <div slot="header" class="sheet-header">
          <h2>${heading}</h2>
          <p class="prompt">${prompt}</p>
        </div>
        <div class="sheet-content">
          ${failure ? firstReadNotice(failure.view, failure.retry, true) : this.#renderEntry()}
        </div>
        <div slot="footer" class="sheet-actions">${this.#renderActions(() => this.#cancel())}</div>
      </wt-full-screen-panel>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-supervisor-override-dialog": TillSupervisorOverrideDialog;
  }
}
