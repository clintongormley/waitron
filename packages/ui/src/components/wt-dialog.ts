import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import { baseStyles } from "../base-styles.js";
import { focusAsHeading } from "../heading-focus.js";
import { bottomMessage } from "../form-feedback.js";
import { uniqueId } from "../interactive.js";
import {
  endLeaving,
  layerGone,
  layerLeaving,
  leaveLayer,
  windowOpening,
} from "../leaving-layer.js";
import { modalClosed, modalOpened, openSurfaces } from "../modal-layer.js";
import { syncScrollTabStop } from "../scroll-tab-stop.js";
import type { WtTopBar } from "./wt-top-bar.js";
import "./wt-button.js";
import "./wt-icon.js";
import {
  composedContains,
  composedParent,
  deepActiveElement,
  focusOutward,
  isTabbable,
  tabbables,
  takesFocus,
} from "../tabbable.js";
import { belongsToComposition } from "@waitron/ui-core/submit-on-enter";
import type { LeaveReason } from "@waitron/ui-core/unsaved-changes";
import {
  type FormErrorEvent,
  footMessage,
  footMessageDrawn,
  footMessageStyles,
  formMessage,
  formMessageLinkStyles,
  formMessageStyles,
  WtFormActions,
} from "./wt-form-actions.js";

/** The space a drawn foot message keeps below it, above the foot's line, and above it, under the
 * window's heading. */
const FOOT_MESSAGE_ENDS = 16;

/** The least room given to the drawn message of a row in the body, which can sit right under the
 * heading: an ordinary message covers the heading there rather than scroll in a slit. */
const BODY_MESSAGE_LEAST = 96;

@customElement("wt-dialog")
export class WtDialog extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    formMessageLinkStyles,
    footMessageStyles,
    css`
      :host {
        --wt-table-max: none;
        --wt-dialog-inset-inline-start: 0px;
        /* A screen sets this on its dialog to paint the whole window, footer included. */
        --wt-dialog-surface: var(--wt-color-surface-raised);
        /* A nested dialog has its own scrim even when the dialog beneath it clears its scrim. */
        --wt-dialog-scrim: var(--wt-color-scrim);
        --wt-tabs-sticky-surface: var(--wt-dialog-surface);
        --wt-form-actions-surface: var(--wt-dialog-surface);
      }

      dialog {
        padding: 0;
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-lg);
        background: var(--wt-dialog-surface);
        color: var(--wt-color-text);
        box-shadow: var(--wt-shadow-2);
        max-width: var(--wt-dialog-max-width);
        /* Declared on each dialog rather than inherited, so a dialog nested in another reads its
           own. While a keyboard covers the page, the margin shrinks to leave the room to content. */
        --wt-dialog-margin: max(
          var(--wt-space-2),
          var(--wt-space-5) - var(--wt-keyboard-inset) - var(--wt-keyboard-top)
        );
        --wt-dialog-band: calc(100dvh - var(--wt-keyboard-top) - var(--wt-keyboard-inset));
        /* The auto margins centre the window inside the visible part of the page. */
        margin: auto;
        inset-block: calc(var(--wt-keyboard-top) + var(--wt-dialog-margin))
          calc(var(--wt-keyboard-inset) + var(--wt-dialog-margin));
        max-height: calc(var(--wt-dialog-band) - 2 * var(--wt-dialog-margin));
      }

      :host(:not([full-screen])) dialog[data-block-start] {
        --wt-dialog-block-start: 0px;
        --wt-dialog-top: clamp(
          calc(var(--wt-keyboard-top) + var(--wt-dialog-margin)),
          calc(var(--wt-dialog-block-start) - var(--wt-keyboard-inset)),
          calc(var(--wt-keyboard-top) + var(--wt-dialog-band) / 2)
        );
        margin-block: 0;
        inset-block-start: var(--wt-dialog-top);
        max-height: calc(
          100dvh - var(--wt-dialog-top) - var(--wt-keyboard-inset) - var(--wt-dialog-margin)
        );
      }

      dialog[data-panel-inset] {
        --docked-dialog-gap: calc(var(--wt-space-4) + var(--wt-space-1));
        inset-inline: calc(var(--wt-dialog-inset-inline-start) + var(--docked-dialog-gap))
          var(--docked-dialog-gap);
        max-inline-size: min(
          var(--wt-dialog-max-width),
          calc(100% - var(--wt-dialog-inset-inline-start) - 2 * var(--docked-dialog-gap))
        );
        box-sizing: border-box;
      }

      /* The dialog's max-height bounds this column, so a long body scrolls
         inside it and the footer stays in view. */
      dialog:is([open], [data-leaving]) {
        display: flex;
        flex-direction: column;
        overflow: hidden;
        overscroll-behavior: contain;
      }

      /* A body with nothing focusable gives opening focus to the box itself, which is not a control.
         Chromium counts that focus as keyboard focus after a key press, such as the Escape that
         closed an earlier dialog. The body takes opening focus the same way, but it is a tab stop,
         so it loses only the opening focus's ring, until a key is pressed on it or focus leaves
         it. */
      dialog:focus-visible,
      .body.opening-focus:focus-visible {
        outline: none;
      }

      /* A wheel or swipe over the backdrop scrolls the page behind unless the backdrop is a scroll
         container, which overflow: visible is not. */
      dialog::backdrop {
        background: var(--wt-dialog-scrim);
        overflow: hidden;
        overscroll-behavior: contain;
      }
      /* Where the page sends a sheet that Escape closes (\`slideAway\`); the frost fades over
         whatever fade in its page gives it. */
      @media (prefers-reduced-motion: no-preference) {
        dialog[data-leaving] {
          translate: var(--wt-dialog-leave-translate, none);
          opacity: var(--wt-dialog-leave-opacity, 1);
          transition-property: translate, opacity;
          transition-duration: var(--wt-duration-move);
          transition-timing-function: ease-in;
        }
        dialog[data-leaving]::backdrop {
          opacity: 0 !important;
          transition: opacity var(--wt-duration-move) ease-in !important;
        }
      }

      /* Flex shrinking is shared out by factor times base size, so this factor makes a long body give
         up its height, down to its padding, before the footer's message gives up any. */
      .body {
        position: relative;
        padding: var(--wt-space-5);
        min-height: 0;
        overflow: auto;
        overscroll-behavior: contain;
        flex-shrink: 1000000;
      }

      :host([form-width]:not([full-screen])) slot:not([name])::slotted(*) {
        inline-size: min(
          var(--wt-form-max-width),
          calc(var(--wt-dialog-max-width) - 2 * var(--wt-space-5))
        );
        max-inline-size: 100%;
      }

      :host([full-screen]) dialog {
        inset-block: var(--wt-keyboard-top) var(--wt-keyboard-inset);
        inset-inline: var(--wt-dialog-inset-inline-start) 0;
        inline-size: calc(100% - var(--wt-dialog-inset-inline-start));
        block-size: var(--wt-dialog-band);
        max-inline-size: none;
        max-block-size: none;
        margin: 0;
        border: 0;
        border-radius: 0;
      }

      :host([full-screen]) .body {
        flex: 1;
        padding: 0;
        overflow: clip;
      }

      .header {
        flex-shrink: 0;
        padding: var(--wt-space-5);
      }
      .header > :last-child {
        margin-bottom: 0;
      }
      :host([fixed-heading]) .body {
        padding-top: 0;
      }

      /* The space below the heading is the row's, not the h2's: a margin inside a flex row does not
         collapse with the next block's, so a body starting with a <p> would get both. */
      .heading-row {
        position: relative;
        display: flex;
        width: fit-content;
        max-width: 100%;
        margin: 0 0 var(--wt-space-3);
      }

      /* The help badge hangs over the row's top trailing corner, centred on it, so the row runs half
         a badge past the heading's text and the badge starts where the text ends. */
      .heading-row.has-help {
        padding-inline-end: calc(var(--wt-help-badge-target) / 2);
      }

      ::slotted([slot="heading-icon"]) {
        flex: none;
        align-self: center;
        margin-inline-end: var(--wt-space-2);
      }

      .back {
        flex: none;
        align-self: center;
        inline-size: var(--wt-tap-min);
        margin-block: calc(var(--wt-tap-min) / -2);
        margin-inline: calc((var(--wt-space-5) - var(--wt-tap-min)) / 2) var(--wt-space-2);
        --wt-action-padding: 0;
      }

      .back wt-icon {
        color: var(--wt-color-primary-text);
        inline-size: var(--wt-space-5);
        block-size: var(--wt-space-5);
      }

      .description.past-back {
        padding-inline-start: calc((var(--wt-space-5) + var(--wt-tap-min)) / 2 + var(--wt-space-2));
      }

      h2 {
        margin: 0;
        font-size: var(--wt-font-size-lg);
        overflow-wrap: anywhere;
      }

      .description {
        margin: 0 0 var(--wt-space-3);
      }

      /* The negative margin takes back what the heading row leaves below itself. */
      :host([description-subtitle]) .description {
        margin: calc(var(--wt-space-1) / 2 - var(--wt-space-3)) 0
          calc(var(--wt-space-4) + var(--wt-space-1));
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
      }

      /* The header's own padding is below it. */
      :host([description-subtitle]) .header > .description {
        margin-bottom: calc(-1 * var(--wt-space-1));
      }

      .footer {
        position: relative;
        min-height: 0;
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        --wt-form-actions-in-place: true;
      }

      /* A message taller than the room the body leaves scrolls, so the buttons below it stay in
         view. Its own length never sets the window's width: it wraps within the width the body and
         the buttons set. */
      .footer > .form-message {
        contain: inline-size;
        margin: 0;
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
      }

      /* Measured from the window's outer edge: less its border. */
      .foot-anchor {
        --wt-foot-message-inset: calc(var(--wt-space-3) - 1px);
      }

      :host([full-screen]) .foot-anchor {
        --wt-foot-message-inset: var(--wt-space-3);
      }

      .footer-row {
        display: flex;
        justify-content: flex-end;
        gap: var(--wt-space-2);
      }

      /* The padding and divider only make sense once there is something to
         divide from the body — an empty footer slot must not leave a bare
         bar across the bottom of the dialog. */
      .footer.has-content {
        padding: var(--wt-space-3) var(--wt-space-5);
        border-top: 1px solid var(--wt-color-border);
      }
    `,
  ];

  /** Dialogs shown on the page. A dialog that leaves is dropped, and holds its own place to return
   * to; one the browser has shut stays until its `open` update runs. */
  private static readonly openDialogs = new Set<WtDialog>();
  private static openings = 0;

  private static readonly onDocumentKeydown = (event: KeyboardEvent): void =>
    WtDialog.escapeFromPageBody(event);

  /** The document is listened to only while a dialog is open, never on import: the package is
   * also loaded where there is no document. */
  private static track(dialog: WtDialog): void {
    if (WtDialog.openDialogs.size === 0)
      document.addEventListener("keydown", WtDialog.onDocumentKeydown);
    WtDialog.openDialogs.add(dialog);
    modalOpened(dialog, dialog.openedAt);
  }

  private static untrack(dialog: WtDialog): void {
    modalClosed(dialog);
    if (WtDialog.openDialogs.delete(dialog) && WtDialog.openDialogs.size === 0)
      document.removeEventListener("keydown", WtDialog.onDocumentKeydown);
  }

  /** A focused control that is disabled drops focus to the page body, outside every dialog.
   * Chromium still sends an unguarded dialog's close request from there, but a guarded one hears
   * Escape only on its own keydown, so the top one is asked from here — unless something above it
   * takes Escape. A bubbling listener on the document, so a handler on the body has had its say. */
  private static escapeFromPageBody(event: KeyboardEvent): void {
    if (event.key !== "Escape" || event.target !== document.body) return;
    if (event.defaultPrevented || belongsToComposition(event)) return;
    let top: WtDialog | undefined;
    for (const each of WtDialog.openDialogs) if (!top || each.openedAt > top.openedAt) top = each;
    if (!top?.beforeClose || WtDialog.surfaceAbove(top)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void top.requestClose("escape");
  }

  /** Whether a surface that Escape should reach first is open above `top`, the latest wt-dialog
   * opened: a popover that is not manual or a modal `<dialog>` that is not a wt-dialog's, and does
   * not hold `top`. Opening a modal closes every such popover outside it, so an open one came later. A plain
   * modal `<dialog>`'s opening order is not known, so it counts as above. */
  private static surfaceAbove(top: WtDialog): boolean {
    for (const surface of openSurfaces(document)) {
      if (surface instanceof HTMLDialogElement) {
        const root = surface.getRootNode();
        if (root instanceof ShadowRoot && root.host instanceof WtDialog) continue;
      } else if (surface.popover === "manual") continue;
      if (!composedContains(surface, top)) return true;
    }
    return false;
  }

  /** This opening's place among all openings: later is higher, 0 until shown. */
  private openedAt = 0;
  /** Where focus last was inside this dialog. The browser has already moved it by
   * `disconnectedCallback`, so it cannot be read on leaving. */
  private lastFocused: HTMLElement | null = null;
  private lastBodyScrollTop = 0;

  private opened = false;
  private openingGeneration = 0;
  private reportedCloseGeneration?: number;
  @property({ type: Boolean, reflect: true })
  get open(): boolean {
    return this.opened;
  }
  set open(value: boolean) {
    if (this.opened === value) return;
    this.opened = value;
    this.openingGeneration++;
    if (value) this.markEscaped(false);
    this.pendingClose = undefined;
    this.backdropPress = false;
  }
  @property() heading = "";
  @property({ type: Boolean, attribute: "fixed-heading", reflect: true }) fixedHeading = false;
  @property() description = "";
  /** Draws an icon-only back before the visible heading, named by this label; it sends
   * `wt-dialog-back`. A dialog with no `heading` draws no back. */
  @property({ attribute: "back-label" }) backLabel = "";
  @property({ type: Boolean, attribute: "back-disabled" }) backDisabled = false;
  /** The description is only a day or a board's name. */
  @property({ type: Boolean, attribute: "description-subtitle", reflect: true })
  descriptionSubtitle = false;

  /** Whether Escape may close this dialog. Off for a surface with nothing behind it — the setup
   * wizard is the whole page, so a dismissed dialog would strand the operator on an empty document.
   * An absent boolean attribute reads as false in Lit, so a caller turns this off with the property
   * binding `.dismissible=${false}`, never `?dismissible`.
   *
   * Off, the inner dialog carries `closedby="none"`: refusing `cancel` is not enough, because
   * Playwright's Chromium 153 and WebKit (Safari 26.6) builds both sent a second Escape's `cancel`
   * uncancelable and closed the dialog. A close the caller did not ask for while this is off — a
   * browser without `closedby`, or a `close()` from outside — shows the dialog again. */
  @property({ type: Boolean }) dismissible = true;

  @property({ type: Boolean, attribute: "dismiss-on-backdrop" }) dismissOnBackdrop = false;
  private backdropPress = false;

  /** The footer's message is the red line even where an app has set a drawing for foot messages. */
  @property({ type: Boolean, attribute: "footer-message-as-line" }) footerMessageAsLine = false;

  @property({ attribute: false }) beforeClose?: (reason: LeaveReason) => Promise<boolean>;
  private pendingClose?: object;

  async requestClose(reason: LeaveReason): Promise<boolean> {
    if (!this.open || !this.dismissible || this.pendingClose || !this.isConnected) return false;
    this.markEscaped(reason === "escape");
    const pending = {};
    this.pendingClose = pending;
    const generation = this.openingGeneration;
    const guard = this.beforeClose;
    try {
      if (guard && !(await guard(reason))) return false;
      if (
        generation !== this.openingGeneration ||
        !this.open ||
        !this.dismissible ||
        !this.isConnected ||
        guard !== this.beforeClose
      )
        return false;
      this.open = false;
      await this.updateComplete;
      return true;
    } finally {
      if (this.pendingClose === pending) this.pendingClose = undefined;
    }
  }

  /** Whether Escape asked for this opening's close and the person has pressed nothing since: the
   * close it leads to may land after the page's own questions, or its history moving back. */
  private escaped = false;

  private readonly forgetEscape = (event: Event): void => {
    if (!(event instanceof KeyboardEvent && event.key === "Escape")) this.markEscaped(false);
  };

  private markEscaped(on: boolean): void {
    this.escaped = on;
    for (const type of ["pointerdown", "keydown"])
      if (on) document.addEventListener(type, this.forgetEscape, true);
      else document.removeEventListener(type, this.forgetEscape, true);
  }

  /** A rising `wt-full-screen-panel` in it, or else the dialog itself, which a sheet's page can
   * give a slide. */
  private sheet(): HTMLElement {
    return this.querySelector<HTMLElement>("wt-full-screen-panel[rising]") ?? this.dialog;
  }

  /** If Escape asked for this close, closes the window now, no longer modal, and keeps it drawn,
   * inert, while its sheet slides away; answers what settles once it has gone, as it does while
   * that slide runs. A page that takes this window out of the page itself on Escape asks this
   * first. */
  slideAway(): Promise<void> | undefined {
    const dialog = this.dialog;
    if (dialog && layerLeaving(dialog)) return layerGone(dialog);
    if (!this.escaped || !dialog?.open) return undefined;
    this.markEscaped(false);
    if (this.open) {
      // Taken out by its page, which has already heard of the close and places focus itself.
      this.returnTarget = null;
      this.reportedCloseGeneration = this.openingGeneration;
      this.open = false;
    }
    dialog.close();
    dialog.popover = "manual";
    dialog.showPopover();
    queueMicrotask(() => this.onClose());
    const sheet = this.sheet();
    // Shown again, it would start its slide in afresh, from below.
    for (const run of [...dialog.getAnimations({ subtree: true }), ...sheet.getAnimations()])
      if ([dialog, sheet].some((each) => each === (run.effect as KeyframeEffect).target))
        run.finish();
    leaveLayer(dialog, sheet);
    const gone = layerGone(dialog);
    if (gone) void gone.then(() => dialog.removeAttribute("popover"));
    else dialog.removeAttribute("popover");
    return gone;
  }

  closeAfter(reason: "saved" | "security"): void {
    if (reason === "saved" || reason === "security") this.open = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.observeBody();
    if (this.hasUpdated) this.syncMessageTabStop();
    if (this.hasUpdated && this.open) {
      if (this.dialog.open) this.returnToOpeningOrder();
      else if (this.openedAt === 0) this.requestUpdate("open", false);
      this.watchContent();
    }
  }

  override disconnectedCallback(): void {
    this.markEscaped(false);
    WtDialog.untrack(this);
    this.bodyResize.disconnect();
    this.messageResize.disconnect();
    this.observedMessage = null;
    this.unwatchContent();
    this.openingGeneration++;
    this.pendingClose = undefined;
    this.backdropPress = false;
    super.disconnectedCallback();
  }

  /** Where focus goes on close when the browser leaves it on the page body or inside this closed
   * dialog. Unset, or unable to take focus, focus goes to the first element found walking outward
   * from what had it at opening. */
  @property({ attribute: false }) opener: HTMLElement | null = null;

  /** What had focus when the dialog opened, unless that was the page body. */
  private returnTarget: Element | null = null;
  private returnFocusVisible?: boolean;
  private refocusedOnProgrammaticClose = false;

  // Shadows the native ARIAMixin accessor so a caller's aria-label reaches the inner <dialog> when
  // there is no `heading` to name it.
  @property({ attribute: "aria-label" }) override ariaLabel: string | null = null;

  @property({ type: Boolean, reflect: true, attribute: "full-screen" }) fullScreen = false;

  @property({ attribute: false }) panelInset?: number;
  /** A replacement step can start at the previous dialog's top edge in viewport pixels. */
  @property({ type: Number, attribute: "block-start" }) blockStart?: number;

  get openBlockStart(): number | undefined {
    if (!this.dialog?.open) return undefined;
    return this.dialog.getBoundingClientRect().top;
  }

  private readonly headingId = uniqueId("wt-dialog-heading");
  private readonly descriptionId = uniqueId("wt-dialog-description");

  /** The messages of the `wt-form-actions` rows in the footer, shown once, above
   * the footer's content rather than inside each row. */
  @state() private footerMessage: string | TemplateResult = "";
  private footerActions: WtFormActions[] = [];

  /** True from an `input` event inside the dialog until a zero-delay timer the dialog then sets
   * has run. A message that changes meanwhile is taken to be the form re-checking the edit, and is
   * not scrolled to: that would carry the field out of sight. */
  private editing = false;

  constructor() {
    super();
    // Captured, so this runs before the field's own listeners: for an event the browser dispatches
    // itself, it runs microtasks after each listener it calls, so a form's re-check has rendered
    // before a bubbling listener here would run. wt-input also stops the event inside its own
    // shadow root.
    this.addEventListener(
      "input",
      () => {
        this.editing = true;
        setTimeout(() => (this.editing = false));
      },
      { capture: true },
    );
    this.addEventListener(
      "focusin",
      (event) => (this.lastFocused = event.composedPath()[0] as HTMLElement),
      { capture: true },
    );
  }

  @query("dialog") private dialog!: HTMLDialogElement;
  @query(".body") private bodyEl!: HTMLElement;
  @query(".footer") private footerEl!: HTMLElement;
  @query("slot:not([name])") private bodySlot!: HTMLSlotElement;
  @query('slot[name="footer"]') private footerSlot!: HTMLSlotElement;

  override willUpdate(): void {
    if (this.hasUpdated) return;
    // The footer slot does not exist until the first render, and a message read from it only then
    // costs a second update. The slot's own reading in firstUpdated stays the authority: a row
    // reached through a forwarded slot is found only there.
    this.footerActions = [...this.children].filter(
      (child): child is WtFormActions => child instanceof WtFormActions && child.slot === "footer",
    );
    this.readFooterMessage();
  }

  override firstUpdated(): void {
    this.updateHasFooter();
    this.observeBody();
  }

  override updated(changed: Map<string, unknown>): void {
    if (changed.has("open")) {
      if (this.open && this.isConnected && !this.dialog.open) {
        endLeaving(this.dialog);
        this.dialog.removeAttribute("popover");
        this.refocusedOnProgrammaticClose = false;
        const focused = deepActiveElement();
        this.returnTarget = focused === document.body ? null : focused;
        this.returnFocusVisible = this.returnTarget?.matches(":focus-visible");
        this.openedAt = ++WtDialog.openings;
        windowOpening(this.dialog);
        this.showModalWithOpeningFocus();
        this.lastBodyScrollTop = this.bodyEl.scrollTop;
        WtDialog.track(this);
        this.watchContent();
      }
      // Also when the browser has already closed the dialog itself, as on Escape.
      if (!this.open) {
        this.unwatchContent();
        WtDialog.untrack(this);
        this.lastFocused = null;
        this.openedAt = 0;
      }
      if (!this.open && this.dialog.open) {
        if (!this.slideAway()) this.dialog.close();
        // Return focus during the update. A dialog above can delay its return to the opener.
        this.refocus();
        this.refocusedOnProgrammaticClose =
          this.returnTarget !== null && composedContains(this.returnTarget, deepActiveElement());
      }
    }
    this.syncBodyTabStop();
    this.syncMessageTabStop();
  }

  private showModalWithOpeningFocus(): void {
    // Before as well as after: the browser picks opening focus inside showModal(), and on the
    // first render nothing has set a body that is always a tab stop yet.
    this.syncBodyTabStop();
    // The heading's back and help badge come first in the tree, so without this the browser opens
    // on them rather than where it opens without them.
    const ahead = this.renderRoot.querySelectorAll('.back, slot[name="help"]');
    for (const element of ahead) element.toggleAttribute("inert", true);
    this.dialog.showModal();
    for (const element of ahead) element.removeAttribute("inert");
    this.syncBodyTabStop();
    // An overflowing body is a tab stop ahead of its slotted fields, so opening focus lands on
    // it; a body with something to focus hands it on.
    if (this.shadowRoot!.activeElement === this.bodyEl && this.bodyTabStop === "overflow")
      this.focusFirstContent();
    if (this.shadowRoot!.activeElement === this.bodyEl) this.bodyEl.classList.add("opening-focus");
  }

  private endOpeningFocus(): void {
    this.bodyEl.classList.remove("opening-focus");
  }

  /** Whether the body still held its opening focus when it last lost focus. Taking the dialog off
   * the page moves focus away before `showAgain` can look. */
  private bodyLeftWithOpeningFocus = false;

  private onBodyBlur(): void {
    this.bodyLeftWithOpeningFocus = this.bodyEl.classList.contains("opening-focus");
    this.endOpeningFocus();
  }

  /** Leaving the page takes a native dialog out of the top layer but leaves its `open` attribute,
   * and put back like that it is not modal: everything in it is inert under any modal it is not
   * inside. A native dialog goes back only on top, so every dialog opened after it goes back again
   * over it, in order. */
  private returnToOpeningOrder(): void {
    if (!this.dialog.open) return;
    WtDialog.track(this);
    if (this.dialog.matches(":modal")) return;
    const above = [...WtDialog.openDialogs]
      .filter((other) => other.openedAt > this.openedAt)
      .sort((a, b) => a.openedAt - b.openedAt);
    this.showAgain(this.lastBodyScrollTop);
    // Asked here, not above: moving focus can run a page's handlers, and one may remove or close
    // any of these. A dialog off the page is not modal either.
    for (const each of above) if (each.dialog.matches(":modal")) each.showAgain();
  }

  /** `close()`, because a modal whose `open` attribute is removed keeps its place in the top layer.
   * Its native report arrives with the dialog open again, and `onClose` ignores that. */
  private showAgain(scrolled = this.bodyEl.scrollTop): void {
    const focused = this.lastFocused;
    this.dialog.close();
    this.showModalWithOpeningFocus();
    focused?.focus();
    if (focused === this.bodyEl && this.shadowRoot!.activeElement === this.bodyEl)
      this.bodyEl.classList.toggle("opening-focus", this.bodyLeftWithOpeningFocus);
    this.bodyEl.scrollTop = scrolled;
  }

  protected raiseModal(): void {
    if (!this.dialog?.matches(":modal")) return;
    this.openedAt = ++WtDialog.openings;
    this.showAgain();
    WtDialog.track(this);
  }

  private rememberBodyScroll(): void {
    if (this.dialog.matches(":modal")) this.lastBodyScrollTop = this.bodyEl.scrollTop;
  }

  private onClose(): void {
    // Native reports arrive later; a reopened dialog owns its new opening, and a closed opening
    // reports once even if an earlier opening's native event also reaches this handler.
    if (this.dialog.open || (this.open && this.openedAt === 0)) return;
    if (this.open && (!this.dismissible || this.beforeClose)) {
      this.dialog.showModal();
      return;
    }
    if (this.reportedCloseGeneration === this.openingGeneration) return;
    // Before `wt-close`, so a listener that hands focus back itself acts after this and wins.
    this.refocus(!this.refocusedOnProgrammaticClose);
    this.refocusedOnProgrammaticClose = false;
    this.returnTarget = null;
    this.returnFocusVisible = undefined;
    this.open = false;
    this.reportedCloseGeneration = this.openingGeneration;
    this.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  }

  /** With no heading of its own, the first top bar or heading inside it is this window's heading. */
  focusHeading(): void {
    const heading =
      (this.heading ? this.renderRoot.querySelector<HTMLElement>("h2") : null) ??
      this.querySelector<HTMLElement>("wt-top-bar, h1, h2, h3");
    if (heading?.localName === "wt-top-bar") (heading as WtTopBar).focusHeading();
    else if (heading) focusAsHeading(heading);
  }

  /** The browser hands focus back to what had it at opening, or, once this dialog has been put back
   * on the page, to what had it then. When it could not, or that was the page body, focus is left
   * on the page body or inside this closed dialog. */
  protected refocus(adjustExistingFocus = true): void {
    const focused = deepActiveElement();
    const options =
      this.returnFocusVisible === false ? ({ focusVisible: false } as FocusOptions) : undefined;
    if (focused !== document.body && !composedContains(this, focused)) {
      if (
        adjustExistingFocus &&
        options &&
        focused instanceof HTMLElement &&
        focused.matches(":focus-visible") &&
        this.returnTarget &&
        composedContains(this.returnTarget, focused)
      ) {
        // Chromium does not apply a visibility option to an already focused element.
        focused.blur();
        focused.focus(options);
      }
      return;
    }
    if (this.opener?.isConnected && takesFocus(this.opener, options)) return;
    // A connected element's ancestors reach the document, so searching from it also covers
    // everything near the dialog.
    const from = this.returnTarget?.isConnected ? this.returnTarget : this;
    focusOutward(composedParent(from), new Set<Node>([this]), options);
  }

  /** Whether the body is in the tab order: "overflow" only while it has more than it shows, so a
   * body of text alone can still be scrolled from the keyboard. */
  protected readonly bodyTabStop: "always" | "overflow" = "overflow";

  private readonly bodyResize = new ResizeObserver(() => this.syncBodyTabStop());

  /** The body, and what is slotted into it: once the body reaches the dialog's height limit it
   * stops resizing, while its content still grows. */
  private observeBody(): void {
    this.bodyResize.disconnect();
    this.bodyResize.observe(this.bodyEl);
    for (const each of this.bodySlot.assignedElements({ flatten: true })) {
      this.bodyResize.observe(each);
    }
  }

  /** Content growing inside a slotted element whose own size is fixed resizes nothing observed, so
   * any change to the slotted content while open checks the body again, once a frame. */
  private readonly contentChanges = new MutationObserver(() => {
    this.contentFrame ||= requestAnimationFrame(() => {
      this.contentFrame = 0;
      this.syncBodyTabStop();
    });
  });
  private contentFrame = 0;

  private watchContent(): void {
    if (this.bodyTabStop === "always") return;
    this.contentChanges.observe(this, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  }

  private unwatchContent(): void {
    this.contentChanges.disconnect();
    cancelAnimationFrame(this.contentFrame);
    this.contentFrame = 0;
  }

  private syncBodyTabStop(): void {
    const mode =
      this.fullScreen || (!this.dialog.open && this.bodyTabStop === "overflow")
        ? "none"
        : this.bodyTabStop;
    syncScrollTabStop(this.bodyEl, mode, this.ariaLabel, this.heading ? this.headingId : undefined);
  }

  private readonly messageResize = new ResizeObserver(() => this.syncMessageTabStop());
  private observedMessage: HTMLElement | null = null;
  /** The last of the body's rows to say something. */
  private bodyActions?: WtFormActions;

  /** Where the window's heading ends, as it stands with its body scrolled to the top. */
  private headingBottom(): number {
    const fixed = this.renderRoot.querySelector(".header");
    if (fixed) return fixed.getBoundingClientRect().bottom;
    const body = this.renderRoot.querySelector<HTMLElement>(".body")!;
    const heading = [...body.querySelectorAll(":scope > .heading-row, :scope > .description")].at(
      -1,
    );
    if (heading) return heading.getBoundingClientRect().bottom + body.scrollTop;
    return this.dialog.getBoundingClientRect().top + this.dialog.clientTop;
  }

  /** The footer's message, or the body row's drawn one, scrolls once it is taller than the room left
   * to it, and is then a tab stop, so it can be scrolled from the keyboard where the browser does
   * not make it one itself. A drawn message's room is the window between its heading and its foot, or
   * its row, less a space at each end; the window and the box are watched rather than the holder,
   * whose size that room sets. */
  private syncMessageTabStop(): void {
    const message =
      this.renderRoot.querySelector<HTMLElement>(".footer > .form-message, .foot-message") ??
      this.bodyActions?.shadowRoot!.querySelector<HTMLElement>(".foot-message") ??
      null;
    if (message !== this.observedMessage) {
      this.messageResize.disconnect();
      const box = message?.classList.contains("foot-message") ? message.firstElementChild : message;
      if (box) this.messageResize.observe(box);
      if (box !== message) this.messageResize.observe(this.dialog);
      this.observedMessage = message;
    }
    if (message?.classList.contains("foot-message")) {
      const room = Math.max(
        message.parentElement!.getBoundingClientRect().top -
          this.headingBottom() -
          FOOT_MESSAGE_ENDS,
        message.getRootNode() === this.shadowRoot ? 0 : BODY_MESSAGE_LEAST,
      );
      message.style.setProperty("--wt-foot-message-room", `${room}px`);
      message.toggleAttribute(
        "data-scrolls",
        ((message.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0) > room,
      );
    }
    if (message && message.scrollHeight > message.clientHeight) message.tabIndex = 0;
    else message?.removeAttribute("tabindex");
  }

  private focusFirstContent(): void {
    for (const node of this.bodySlot.assignedElements({ flatten: true })) {
      if (isTabbable(node) && takesFocus(node)) return;
      for (const candidate of tabbables(node)) if (takesFocus(candidate)) return;
    }
  }

  private isBackdropPoint(event: MouseEvent): boolean {
    if (event.target !== this.dialog) return false;
    const box = this.dialog.getBoundingClientRect();
    return (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    );
  }

  private onBackdropPress(event: PointerEvent): void {
    this.backdropPress = event.isPrimary && event.button === 0 && this.isBackdropPoint(event);
  }

  private onBackdropClick(event: MouseEvent): void {
    const startedOutside = this.backdropPress;
    this.backdropPress = false;
    if (startedOutside && this.isBackdropPoint(event)) void this.requestClose("backdrop");
  }

  private onCancel(event: Event): void {
    const slides = this.sheet() !== this.dialog;
    if (!this.dismissible || this.beforeClose || slides) event.preventDefault();
    if (this.dismissible && (this.beforeClose || slides)) void this.requestClose("escape");
  }

  private onKeydown(event: KeyboardEvent): void {
    if (
      !this.beforeClose ||
      event.key !== "Escape" ||
      event.defaultPrevented ||
      belongsToComposition(event)
    )
      return;
    if (event.composedPath().find((node) => node instanceof HTMLDialogElement) !== this.dialog)
      return;
    event.preventDefault();
    event.stopPropagation();
    void this.requestClose("escape");
  }

  private updateHasFooter(): void {
    const assigned = this.footerSlot.assignedNodes({ flatten: true });
    // Toggled imperatively rather than through a reactive property, so a `slotchange` does not
    // schedule another Lit update just to flip a class.
    this.footerEl.classList.toggle("has-content", assigned.length > 0);
    const actions = assigned.filter((node) => node instanceof WtFormActions);
    for (const gone of this.footerActions) if (!actions.includes(gone)) gone.showError = true;
    for (const each of actions) each.showError = false;
    this.footerActions = actions;
    this.readFooterMessage();
  }

  private updateHasHelp(event: Event): void {
    const slot = event.target as HTMLSlotElement;
    // Imperatively, like the footer's class, so a `slotchange` costs no Lit update.
    slot.parentElement!.classList.toggle(
      "has-help",
      slot.assignedElements({ flatten: true }).length > 0,
    );
  }

  /** Every footer row's message, so one row's change cannot hide or clear another's. */
  private readFooterMessage(): void {
    this.footerMessage = bottomMessage(...this.footerActions.map((each) => each.error));
  }

  /** A body row's own message is out of view once the body is scrolled past the row.
   * The row dispatches the event once it has rendered, so the message is already there. */
  private onBodyMessage(event: FormErrorEvent): void {
    const path = event.composedPath();
    const row = path[0];
    if (!(row instanceof WtFormActions)) return;
    if (path.find((node) => node instanceof WtDialog) === this) {
      if (event.detail.message !== "") this.bodyActions = row;
      this.syncMessageTabStop();
    }
    if (!this.editing)
      row.shadowRoot!.querySelector("[data-error]")?.scrollIntoView({ block: "nearest" });
  }

  private back(event: Event): void {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("wt-dialog-back", { bubbles: true, composed: true, detail: {} }),
    );
  }

  private renderHeading() {
    return html`${
      this.heading
        ? html`<div class="heading-row" part="heading-row">
            ${
              this.backLabel
                ? html`<wt-button
                    class="back"
                    variant="ghost"
                    aria-label=${this.backLabel}
                    .disabled=${this.backDisabled}
                    @click=${this.back}
                    ><wt-icon name="chevron-left"></wt-icon
                  ></wt-button>`
                : nothing
            }
            <slot name="heading-icon"></slot>
            <h2 id=${this.headingId}>${this.heading}</h2>
            <slot name="help" @slotchange=${this.updateHasHelp}></slot>
          </div>`
        : nothing
    }
    ${
      this.description
        ? html`<p
            class=${this.heading && this.backLabel ? "description past-back" : "description"}
            part="description"
            id=${this.descriptionId}
            .textContent=${this.description}
          ></p>`
        : nothing
    }`;
  }

  override render() {
    const drawn = footMessageDrawn() && !this.footerMessageAsLine;
    return html`
      <dialog
        part="dialog"
        ?data-panel-inset=${(this.panelInset ?? 0) > 0}
        ?data-block-start=${this.blockStart != null}
        style=${styleMap({
          "--wt-dialog-block-start": this.blockStart == null ? undefined : `${this.blockStart}px`,
          "--wt-dialog-inset-inline-start":
            this.panelInset === undefined ? undefined : `${this.panelInset}px`,
        })}
        @close=${this.onClose}
        @cancel=${this.onCancel}
        @keydown=${this.onKeydown}
        @pointerdown=${this.dismissOnBackdrop ? this.onBackdropPress : nothing}
        @pointercancel=${this.dismissOnBackdrop ? () => (this.backdropPress = false) : nothing}
        @click=${this.dismissOnBackdrop ? this.onBackdropClick : nothing}
        closedby=${this.dismissible && !this.beforeClose ? "closerequest" : "none"}
        role="dialog"
        aria-labelledby=${this.heading ? this.headingId : nothing}
        aria-describedby=${this.description ? this.descriptionId : nothing}
        aria-label=${!this.heading && this.ariaLabel ? this.ariaLabel : nothing}
      >
        <!-- role="dialog" restates what a native <dialog> already implies once opened modally,
             but it is not purely decorative: axe-core's "aria-dialog-name" check (which is what
             actually verifies the accessible-name wiring above) only runs against elements with
             an *explicit* role="dialog"/"alertdialog" attribute — it does not infer the implicit
             role of a bare <dialog>. Confirmed empirically while wiring up a11y tests: stripping
             aria-labelledby/aria-label from a dialog with no explicit role produced zero axe
             violations, even fully nameless; adding role="dialog" made the same break get
             flagged. Removing this attribute would silently blind wt-dialog.a11y.test.ts. -->
        ${this.fixedHeading ? html`<div class="header">${this.renderHeading()}</div>` : nothing}
        <div
          class="body"
          part="body"
          @keydown=${this.endOpeningFocus}
          @blur=${this.onBodyBlur}
          @scroll=${this.rememberBodyScroll}
        >
          ${this.fixedHeading ? nothing : this.renderHeading()}
          <slot @wt-form-error=${this.onBodyMessage} @slotchange=${this.observeBody}></slot>
        </div>
        ${drawn ? footMessage(this.footerMessage) : nothing}
        <div class="footer">
          ${drawn ? nothing : formMessage(this.footerMessage)}
          <div class="footer-row">
            <slot
              name="footer"
              @slotchange=${this.updateHasFooter}
              @wt-form-error=${this.readFooterMessage}
            ></slot>
          </div>
        </div>
      </dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-dialog": WtDialog;
  }
}
