import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import {
  actionChoiceStyles,
  actionDividerStyles,
} from "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-switch.js";
import { customElement, property, queryAssignedElements, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import {
  THEME_SELECTED_EVENT,
  TickingClock,
  ThemeChoiceController,
  VENUE_LOGO_RETRY_MS,
  VenueLogoController,
  baseStyles,
  currentThemeChoice,
  themeChoices,
  reportVenueLogoFailure,
  reportVenueLogoLoaded,
  themeChoicesStyles,
  visuallyHiddenStyles,
  type VenueLogoState,
  type WtRowActions,
} from "@waitron/ui";
// `baseStyles` pulls `@waitron/ui`'s module graph, which registers `wt-button` as a side effect.
import { countText, currentLocale, t } from "../i18n/t.js";
import type { TillFloorScreen } from "../screens/till-floor-screen.js";
import {
  floorBarStyles,
  floorControls,
  floorDeviceRows,
  floorHoursRows,
  floorMenuSection,
  floorMoreRow,
  floorMoreSheet,
  measureFloorControls,
  restoreFloorZoneFocus,
  type FloorKitchenRow,
} from "./floor-bar.js";
import { floorClockStyles, floorOperatorLine, floorShiftActions } from "./floor-clock-controls.js";
import { type HelpKey, helpBadgeLabel, helpText } from "../i18n/help-strings.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { canPressBuzz } from "../press-buzz.js";
import { PressBuzzController, pressBuzzOn, setPressBuzz } from "../press-buzz-choice.js";
import { HelpIdleController } from "../state/help-idle.js";
import type { FormFactor } from "../layout.js";
import {
  builtInScreensFor,
  resolveBuiltInScreen,
  type BuiltInScreen,
} from "../built-in-screens.js";
import type { TillClockState } from "../api/attendance-api.js";
import type { TillClockAction } from "../state/clocking.js";
import type { BarTable } from "../state/bar-tables.js";
import "@waitron/ui/src/components/wt-language-chooser.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-count-badge.js";
import "@waitron/ui/src/components/wt-help-switch.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-venue-logo.js";
import "@waitron/ui/src/components/wt-powered-by.js";
import { PHONE_WIDTH, chooserStyles } from "./chooser-styles.js";
import { counterHeaderStyles, counterStripItems } from "./counter-header-styles.js";
import { orderEdge, shellEdgeStyles } from "./shell-edge.js";
import { edgeFadeStyles, markOverflow, oncePerFrame } from "./edge-fade.js";
import { themeChooser, themeLabels } from "./theme-chooser.js";
import "./guide-sheet.js";
import { hoursApprovalMenuItem } from "./till-hours-approval-menu-item.js";
import { waiterFloatMenu, type WaiterFloatMenuOptions } from "./till-waiter-float-menu.js";
import { reportAvailable } from "../problem-report.js";
import { aboutHeading, readLegalAbout } from "../legal-about.js";
import type { LegalAbout } from "@waitron/shared";

/** The screens a tab names: a handheld draws no Order tab. */
type TabScreen = Exclude<BuiltInScreen, "order">;

/** The table buttons' fade spans this many `--wt-space-6`, as `wt-tabs`'s does. */
const FADE_SPACES = 2;

/** The product WORDMARK: a fixed name, never translated UI copy. */
const BRAND = "Waitron";

export type ShellAffordance = "station" | "expo" | "schedule" | "find-bill";

/** Properties whose change owes a step-back, so may let the brand mark or the name come back to
 * the bar. A change of `transferCount` alone does not owe one. */
const CONTENT_PROPERTIES: readonly PropertyKey[] = [
  "formFactor",
  "counterZones",
  "selectedCounterZoneId",
  "showCounter",
  "showFloor",
  "affordances",
  "operatorName",
  "transferAvailable",
  "canSwitchProfile",
  "loadLocales",
  "phone",
  "kiosk",
  "clockState",
  "clockAvailable",
  "clockBusy",
  "clockError",
  "legalName",
  "barTables",
];

function logoKey(state: VenueLogoState): string {
  return state.kind === "logo"
    ? JSON.stringify([state.logo.light, state.logo.dark, state.failed])
    : state.kind;
}

/**
 * Presentational: `till-app` owns data, active screen state and the drill-in stack; the shell only emits
 * intent; the one read it makes itself is About Waitron's `/legal/about`, from the page's own server.
 * While the `drill` slot has assigned nodes the body is `inert`, so nothing behind the overlay is
 * focusable or clickable.
 */
@customElement("till-shell")
export class TillShell extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
    new ThemeChoiceController(this);
    new PressBuzzController(this);
    // A kitchen screen never waits at the lock screen, so help and a sheet left open go after two
    // idle minutes.
    new HelpIdleController(this, {
      applies: () => this.#drawsCorner(),
      held: () => this.guideHref !== "",
      onIdle: () => void this.#hideGuide(),
    });
    // A handheld refits with no step back, since its bar draws the logo only while no step is
    // taken; a counter measures its room again. An error is heard here because a box failing a
    // logo already reported failed changes no state that would refit.
    this.addEventListener("wt-logo-load", () => void this.#refit());
    this.addEventListener("wt-logo-error", () => void this.#refit());
    this.addEventListener("wt-guide-open", (event) =>
      this.#onGuideOpen(event as CustomEvent<{ href: string }>),
    );
  }

  /** The page the sheet shows over the till: a help box's guide link, or About Waitron's declaration. */
  @state() private guideHref = "";
  /** About Waitron's release, `null` until it is read or when the read fails; `undefined` for a
   * help guide, which the sheet heads with its guide title. */
  @state() private guideAbout?: LegalAbout | null;
  /** The badge, More or ⓘ that opened the sheet; its inner button takes focus back on Close. */
  #guideOpener?: HTMLElement;
  /** Counts each opening and closing, so a late version read heads only the sheet it was for. */
  #guideShowings = 0;

  #showGuide(href: string, about: LegalAbout | null | undefined, opener: HTMLElement): void {
    this.#guideShowings++;
    this.#guideOpener = opener;
    this.guideHref = href;
    this.guideAbout = about;
  }

  #hideGuide(): HTMLElement | undefined {
    this.#guideShowings++;
    this.guideHref = "";
    this.guideAbout = undefined;
    const opener = this.#guideOpener;
    this.#guideOpener = undefined;
    return opener;
  }

  #onGuideOpen(event: CustomEvent<{ href: string }>): void {
    event.preventDefault();
    this.#showGuide(event.detail.href, undefined, event.composedPath()[0] as HTMLElement);
  }

  #onGuideClose(): void {
    this.#hideGuide()?.shadowRoot?.querySelector("button")?.focus();
  }

  #openAbout(opener: HTMLElement): void {
    this.#showGuide("/legal/declaration", null, opener);
    const showing = this.#guideShowings;
    void readLegalAbout().then((about) => {
      if (this.#guideShowings === showing) this.guideAbout = about;
    });
  }

  #aboutOption(inFloorMenu = false): TemplateResult {
    const open = (event: Event) =>
      this.#openAbout((event.currentTarget as HTMLElement).closest("wt-row-actions")!);
    return inFloorMenu
      ? floorMoreRow(t("about.title"), open, { className: "about" })
      : html`<wt-button icon="menu-details" class="about" @click=${open}
          >${t("about.title")}</wt-button
        >`;
  }

  #aboutCorner(): TemplateResult {
    return html`<wt-button
      class="about"
      variant="ghost"
      aria-label=${t("about.title")}
      @click=${(event: Event) => this.#openAbout(event.currentTarget as HTMLElement)}
      ><span aria-hidden="true">ⓘ</span></wt-button
    >`;
  }

  static override styles = [
    baseStyles,
    actionChoiceStyles,
    chooserStyles,
    themeChoicesStyles,
    edgeFadeStyles,
    floorBarStyles,
    floorClockStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        height: 100dvh;
        --wt-help-badge-target: 32px;
        --wt-help-badge-size: 24px;
      }

      .shell {
        display: flex;
        flex-direction: column;
        flex: 1;
        min-height: 0;
      }

      .head {
        display: flex;
        flex-wrap: nowrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-3);
        padding: var(--wt-space-3) var(--wt-space-4);
        border-bottom: 1px solid var(--wt-color-border);
      }

      .head > wt-venue-logo {
        flex: none;
      }
      /* Kept in the page so it keeps its loaded image and its own retry while it has no room. */
      .head > wt-venue-logo.counter-logo:not([data-room]) {
        position: absolute;
        visibility: hidden;
      }

      .brand {
        flex: none;
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }

      .tabs {
        display: flex;
        flex: 0 1 auto;
        min-width: 0;
        flex-wrap: nowrap;
        overflow-x: auto;
        align-items: center;
        gap: var(--wt-space-2);
      }

      .head > .tabs {
        flex: 1 1 auto;
      }

      .bar-tables {
        display: flex;
        flex: 0 1 auto;
        min-width: 0;
        overflow-x: auto;
        align-items: center;
        gap: var(--wt-space-2);
      }

      .head:has(.till-strip) .operator {
        max-width: calc(var(--wt-tap-min) * 6);
      }
      .head.phone:has(.till-strip) .operator {
        max-width: calc(var(--wt-tap-min) * 3);
      }
      .head:has(.till-strip) .operator-label {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .head:has(.till-strip) .clock-dot {
        flex: none;
      }
      [data-testing] summary {
        min-height: var(--wt-tap-min);
        cursor: pointer;
        padding: var(--wt-space-2) var(--wt-space-4);
      }
      .tab,
      .bar-table {
        flex: none;
        white-space: nowrap;
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-2) var(--wt-space-4);
        border: 1px solid transparent;
        border-radius: var(--wt-radius-md);
        background: transparent;
        color: var(--wt-color-text);
        font: inherit;
        font-weight: var(--wt-font-weight-bold);
        cursor: pointer;
      }

      .tab:hover,
      .bar-table:hover {
        background: var(--wt-color-surface-raised);
      }

      .tab[aria-selected="true"],
      .tab[aria-pressed="true"],
      .bar-table[aria-selected="true"] {
        background: var(--wt-color-surface-raised);
        border-color: var(--wt-color-border);
      }

      .till-strip .tab:focus-visible,
      .till-strip wt-button::part(button):focus-visible {
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }

      .till-strip wt-row-actions::part(trigger):focus-visible {
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }

      .session {
        display: flex;
        flex: none;
        flex-wrap: nowrap;
        white-space: nowrap;
        align-items: center;
        gap: var(--wt-space-3);
      }

      .operator {
        font-weight: var(--wt-font-weight-bold);
        display: inline-flex;
        align-items: center;
        gap: var(--wt-space-2);
      }

      .clock-dot {
        width: var(--wt-space-2);
        height: var(--wt-space-2);
        border-radius: var(--wt-radius-full);
        background: var(--wt-color-text-muted);
      }

      .clock-dot.working {
        background: var(--wt-color-success);
      }
      .clock-dot.on_break {
        background: var(--wt-color-warning);
      }

      .clock-message {
        white-space: normal;
        max-width: calc(var(--wt-tap-min) * 6);
      }

      .head.phone {
        gap: var(--wt-space-2);
        padding: var(--wt-space-2) var(--wt-space-3);
      }

      .head.phone .tabs {
        flex: 1;
      }

      .head.phone .tab,
      .head.phone .bar-table {
        padding: var(--wt-space-2) var(--wt-space-3);
      }

      .head.phone .session {
        gap: var(--wt-space-2);
      }

      .settings-group {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-1);
      }

      .press-buzz-switch {
        padding-inline-start: var(--wt-space-4);
      }

      .settings-heading {
        padding: var(--wt-space-1) var(--wt-space-4);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }

      .menu-rule {
        ${actionDividerStyles}
      }

      wt-row-actions > span:not(.floor-zone-trigger) {
        padding: var(--wt-space-2) var(--wt-space-4);
      }

      .powered-by {
        padding: var(--wt-space-2) var(--wt-space-4);
      }

      /* A max-height set through ::part outranks the one wt-row-actions sets on its own popup, so
         it must never be taller than the room the menu places the popup in. A handheld's More opens
         under ☰ and scrolls rather than moving up over the bar. */
      .head wt-row-actions[data-test="more-menu"]::part(popup) {
        max-height: calc(100dvh - var(--more-top, var(--wt-space-2)) - var(--wt-space-2));
      }

      /* A ::part() takes no attribute selector after it, so the mark sits on the host. An overlay
         rather than a mask, which would also fade the popup's border and shadow. Its negative margin
         keeps it out of the scroll height; a sticky box stops at its scroller's padding, so it
         reaches past the --wt-space-1 that wt-row-actions pads its popup with. */
      .head wt-row-actions[data-test="more-menu"][data-overflow="end"]::part(popup)::after {
        content: "";
        display: block;
        position: sticky;
        bottom: calc(-1 * var(--wt-space-2));
        height: var(--wt-space-6);
        margin-block-start: calc(-1 * var(--wt-space-6));
        pointer-events: none;
        background: linear-gradient(to bottom, transparent, var(--wt-color-surface));
      }

      .visually-hidden {
        ${visuallyHiddenStyles}
      }

      .region {
        position: relative;
        display: flex;
        flex-direction: column;
        flex: 1;
        min-height: 0;
      }

      .body {
        flex: 1;
        min-height: 0;
        overflow: auto;
      }

      /* Stands in for the bar, so the chooser sits where the bar's trailing end would put it. */
      .language-corner {
        padding: var(--wt-space-3) var(--wt-space-4);
      }

      /* Its padding box reaches the screen's edges, so a sheet a screen places against it can;
         the padding keeps the screen itself inside the page's padding. */
      .drill {
        position: absolute;
        inset: 0 calc(-1 * var(--wt-page-padding, 0px)) calc(-1 * var(--wt-page-padding, 0px));
        padding: 0 var(--wt-page-padding, 0px) var(--wt-page-padding, 0px);
        overflow: auto;
        background: var(--wt-color-bg);
      }
    `,
    counterHeaderStyles,
    shellEdgeStyles,
  ];

  @property() formFactor: FormFactor = "till";
  @property() activeScreen?: BuiltInScreen;
  @property({ type: Boolean }) starting = false;
  @property({ attribute: false }) counterZones: readonly { id: string; name: string }[] = [];
  @property() selectedCounterZoneId = "";
  @property({ type: Boolean }) showCounter = true;
  @property({ type: Boolean }) showFloor = true;
  @property({ type: Boolean }) testingKitchen = false;
  @property({ attribute: false }) floorKitchenRows: readonly FloorKitchenRow[] = [];
  @property({ attribute: false }) floorKitchenOpen = false;
  @property() operatorName = "";
  /** Names the venue's logo for a screen reader. */
  @property() legalName = "";
  readonly #clock = new TickingClock(
    this,
    undefined,
    () =>
      this.narrowFloor &&
      this.clockAvailable &&
      this.clockState !== null &&
      this.clockState.state !== "out",
  );

  @property({ attribute: false }) clockState: TillClockState | null = null;
  @property({ type: Boolean }) clockAvailable = false;
  @property({ type: Boolean }) hoursBusy = false;
  @property({ attribute: false }) hoursApprovalCount?: number;
  @property({ type: Boolean }) clockBusy = false;
  @property() clockError = "";
  @property({ attribute: false }) transferCount?: number;
  @property({ type: Boolean }) transferAvailable = false;
  @property({ attribute: false }) affordances: ShellAffordance[] = [];
  /** A handheld's table buttons, after Floor. */
  @property({ attribute: false }) barTables: readonly BarTable[] = [];
  @property({ attribute: false }) loadLocales?: () => Promise<{ code: string; label: string }[]>;
  /** Suppresses the whole operator `<header>`: a kitchen display shows its board, no operator
   * chrome (owner decision 2026-09-04). */
  @property({ type: Boolean }) kiosk = false;
  @property({ type: Boolean }) canSwitchProfile = false;
  @property({ type: Boolean }) canCloseDrawer = false;
  @property({ attribute: false }) waiterFloat?: WaiterFloatMenuOptions;
  @property({ type: Boolean }) canChooseDevice = false;

  @queryAssignedElements({ slot: "drill" }) private drillNodes!: HTMLElement[];

  @state() private phone = false;
  @state() private narrowFloor = false;

  get isNarrowFloor(): boolean {
    return this.narrowFloor;
  }

  #floorControls?: HTMLElement;
  #phoneWidth?: MediaQueryList;
  readonly #onPhoneWidth = (event: MediaQueryListEvent) => {
    this.phone = event.matches;
  };

  override connectedCallback(): void {
    super.connectedCallback();
    this.#phoneWidth = window.matchMedia(PHONE_WIDTH);
    this.phone = this.#phoneWidth.matches;
    this.#phoneWidth.addEventListener("change", this.#onPhoneWidth);
    if (this.hasUpdated) this.#watchHiddenBelow();
    if (this.hasUpdated) this.#observe();
    if (this.hasUpdated && this.formFactor !== "till") this.#retryHiddenLogo();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#phoneWidth?.removeEventListener("change", this.#onPhoneWidth);
    this.#phoneWidth = undefined;
    this.#observer?.disconnect();
    this.#observer = undefined;
    if (this.#floorControls) this.#emit("floor-controls-resized", 0);
    this.#floorControls = undefined;
    this.#stripObserver?.disconnect();
    this.#stripObserver = undefined;
    this.#barObserver?.disconnect();
    this.#barObserver = undefined;
    this.#watchedBar = undefined;
    this.#watchedStrip = undefined;
    this.#watchedTable = undefined;
    this.#watchPopup(undefined);
    this.#watchHiddenBelow();
    this.#overflowFrame.cancel();
    this.#hiddenBelowFrame.cancel();
    this.#counterObserver?.disconnect();
    this.#counterTargets.clear();
    this.#run += 1;
    this.#counterRun += 1;
    this.#stopLogoRetry();
  }

  /** With More closed and above phone width: 0, the brand mark (the venue's logo, or the word) and
   * the name on the bar; 1, the brand mark hidden; 2, the brand mark hidden and the name in More. */
  @state() private steps = 0;
  @state() private counterLogoRoom = false;
  #run = 0;
  #counterRun = 0;
  #stepBackOwed = false;
  readonly #venueLogo = new VenueLogoController(this);
  // Compared in `updated`, not taken from the controller's `onChange`: a host coming back to the
  // page redraws a changed logo with no `onChange`.
  #drawnLogo?: string;
  #revealedBar?: string;
  #fittedWidth = 0;
  #fittedLocale?: string;
  #logoRetry?: ReturnType<typeof setTimeout>;
  #observer?: ResizeObserver;
  #stripObserver?: ResizeObserver;
  #barObserver?: ResizeObserver;
  readonly #overflowFrame = oncePerFrame(() => this.#markOverflow());
  readonly #hiddenBelowFrame = oncePerFrame(() => this.#markHiddenBelow());
  #hiddenBelowObserver?: ResizeObserver;
  #fadedPopup?: Element;
  #counterObserver?: ResizeObserver;
  #counterTargets = new Set<Element>();
  #watchedBar?: Element;
  #watchedStrip?: Element;
  #watchedTable?: Element;
  #watchedPopup?: Element;
  #watchedZonePopup?: Element;
  #shownName = false;
  #heldName?: boolean;
  readonly #onPopupToggle = () => {
    this.#release();
    if (this.#menuOpen()) return;
    if (this.#stepBackOwed) void this.#fit();
  };
  readonly #onZonePopupToggle = () => void this.#measureCounterLogo();
  /** Runs inside `showPopover`, before `wt-row-actions` places the popup, so it is placed at its
   * capped height under ☰ rather than moved up over the bar to fit. */
  readonly #onPopupOpening = (event: Event) => {
    if ((event as ToggleEvent).newState !== "open") return;
    this.#capMoreBelowTrigger();
  };

  #capMoreBelowTrigger(): WtRowActions {
    const menu = this.renderRoot.querySelector<WtRowActions>(
      'wt-row-actions[data-test="more-menu"]',
    )!;
    const trigger = menu.shadowRoot!.querySelector("button")!;
    menu.style.setProperty("--more-top", `${trigger.getBoundingClientRect().bottom}px`);
    return menu;
  }

  /** An open More can hold the name though `steps` puts it on the bar; once it has closed, above
   * phone width, raise `steps` to cover it, so closing it moves nothing back before the fit steps
   * back. Runs before every render as well as on the toggle event, because a render can come between
   * closing and that event. */
  #release(): void {
    const held = this.#heldName;
    if (held === undefined || this.#menuOpen()) return;
    this.#heldName = undefined;
    if (this.phone || !held || this.steps >= 2) return;
    this.steps = 2;
    this.#stepBackOwed = true;
  }

  /** On a handheld everything but the name is always in More. While More is open the name does not
   * move from it to the bar, whatever `steps` now selects. */
  #nameInMore(): boolean {
    return this.phone || this.steps >= 2 || (this.#menuOpen() && this.#shownName);
  }

  override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (this.formFactor !== "till") {
      this.counterLogoRoom = false;
      this.#release();
    }
  }

  override updated(changed: PropertyValues): void {
    super.updated(changed);
    // More draws its popup after the shell has rendered.
    void this.#settled().then(() => this.#watchHiddenBelow());
    this.#observe();
    if (this.formFactor === "till") {
      this.#overflowFrame.schedule();
      this.#observeCounter();
      void this.#measureCounterLogo();
      return;
    }
    this.#counterObserver?.disconnect();
    this.#counterTargets.clear();
    const logo = logoKey(this.#venueLogo.state);
    const logoChanged = logo !== this.#drawnLogo;
    this.#drawnLogo = logo;
    const contentChanged = CONTENT_PROPERTIES.some((key) => changed.has(key));
    if (contentChanged || logoChanged || currentLocale() !== this.#fittedLocale) {
      this.#stepBackOwed = true;
      void this.#fit();
    } else if (changed.has("transferCount")) {
      void this.#fit();
    }
    this.#retryHiddenLogo();
    if (changed.has("barTables")) {
      void this.#revealSelectedTable();
      void this.#settled().then(() => {
        this.#sizeFade();
        this.#markOverflow();
      });
    }
  }

  /** Scrolls the strip, never the page, to show the selected table's button whenever the buttons
   * change, once the bar's own elements have drawn and so given the strip its width. */
  async #revealSelectedTable(): Promise<void> {
    const bar = JSON.stringify(this.barTables);
    if (bar === this.#revealedBar) return;
    this.#revealedBar = bar;
    const tableId = this.barTables.find((table) => table.current)?.tableId;
    if (tableId === undefined) return;
    await this.#settled();
    if (bar !== this.#revealedBar) return;
    // No button while the bar is not drawn (a kiosk, a kitchen screen); the strip's observer
    // reveals it once the strip is drawn.
    const button = this.renderRoot.querySelector<HTMLElement>(
      `[data-bar-table="${CSS.escape(tableId)}"]`,
    );
    if (!button) return;
    const strip = button.parentElement!;
    const fade = this.#sizeFade();
    const rtl = getComputedStyle(strip).direction === "rtl";
    const box = button.getBoundingClientRect();
    const view = strip.getBoundingClientRect();
    // A button wider than the strip shows its start, so its name reads from the beginning.
    if (box.width > view.width) {
      strip.scrollLeft += rtl ? box.right - view.right : box.left - view.left;
    } else {
      // Stop short of a faded end wherever another button lies beyond it, so that one is the faint one.
      const before = button.previousElementSibling ? fade : 0;
      const after = button.nextElementSibling ? fade : 0;
      const toLeft = box.left - view.left - (rtl ? after : before);
      const toRight = box.right - view.right + (rtl ? before : after);
      if (rtl ? toRight > 0 : toLeft < 0) strip.scrollLeft += rtl ? toRight : toLeft;
      else if (rtl ? toLeft < 0 : toRight > 0) strip.scrollLeft += rtl ? toLeft : toRight;
    }
    this.#markOverflow();
  }

  /** Never wider than half the room beside the selected table's button, so the reveal can place
   * that button clear of both fades; full width while no table's button is selected. */
  #sizeFade(): number {
    const strip = this.renderRoot.querySelector<HTMLElement>(".head .bar-tables");
    if (!strip) return 0;
    const full = parseFloat(getComputedStyle(strip).getPropertyValue("--wt-space-6")) * FADE_SPACES;
    const selected = strip.querySelector('[aria-selected="true"]');
    const room = selected
      ? strip.getBoundingClientRect().width - selected.getBoundingClientRect().width
      : Infinity;
    const fade = Math.max(0, Math.min(full, room / 2));
    strip.style.setProperty("--fade-width", `${fade}px`);
    return fade;
  }

  #markOverflow(): void {
    for (const strip of this.renderRoot.querySelectorAll<HTMLElement>(".head .edge-fade"))
      markOverflow(strip);
  }

  /** A failed logo's box retries only while it is on the page, so while the bar leaves the logo out
   * with at most one step taken it owes a step-back every `VENUE_LOGO_RETRY_MS`: at step 0 the box is
   * drawn again and asks for the image at once, and if that fails the fit takes step 1 again. Further
   * steps start no timer: the logo would not be drawn there even once loaded, and widening steps
   * back on its own. */
  #retryHiddenLogo(): void {
    const state = this.#venueLogo.state;
    const hidden =
      this.isConnected &&
      !this.phone &&
      this.steps <= 1 &&
      state.kind === "logo" &&
      state.failed &&
      this.renderRoot.querySelector(".head") !== null &&
      this.renderRoot.querySelector(".head > wt-venue-logo") === null;
    if (!hidden) this.#stopLogoRetry();
    else if (this.#logoRetry === undefined) {
      this.#logoRetry = setTimeout(() => {
        this.#logoRetry = undefined;
        this.#stepBackOwed = true;
        void this.#fit();
      }, VENUE_LOGO_RETRY_MS);
    }
  }

  #stopLogoRetry(): void {
    clearTimeout(this.#logoRetry);
    this.#logoRetry = undefined;
  }

  /** Observes the host, not the header: its width comes from its container, so a fit does not
   * resize it ("reports no ResizeObserver loop", till-shell.test.ts). */
  #observe(): void {
    if (!this.isConnected) return;
    if (this.#observer === undefined) {
      this.#observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          if (entry.target !== this) {
            if (entry.target !== this.#floorControls) continue;
            this.#emit("floor-controls-resized", measureFloorControls(this.#floorControls));
            continue;
          }
          this.#setNarrowFloor(entry.contentRect.width < 800);
          // The bar can move when the shell resizes without changing the bar's height.
          if (this.#floorControls) measureFloorControls(this.#floorControls);
          if (this.formFactor === "till") {
            this.#overflowFrame.schedule();
            void this.#measureCounterLogo();
            continue;
          }
          if (entry.contentRect.width > this.#fittedWidth) this.#stepBackOwed = true;
          this.#fittedWidth = entry.contentRect.width;
        }
        void this.#fit();
      });
      this.#observer.observe(this);
    }
    const controls = this.renderRoot.querySelector<HTMLElement>(".floor-controls") ?? undefined;
    if (controls !== this.#floorControls) {
      if (this.#floorControls) this.#observer.unobserve(this.#floorControls);
      if (controls) this.#observer.observe(controls, { box: "border-box" });
      else this.#emit("floor-controls-resized", 0);
      this.#floorControls = controls;
    }
    if (this.formFactor === "till") return;
    this.#observeStrip();
    this.#observeBar();
    this.#watchPopup(this.#popup());
  }

  /** The handheld bar's More only: these handlers cap it as it opens, and step the fit
   * back once it closes. */
  #watchPopup(popup: Element | undefined): void {
    if (popup === this.#watchedPopup) return;
    this.#watchedPopup?.removeEventListener("toggle", this.#onPopupToggle);
    this.#watchedPopup?.removeEventListener("beforetoggle", this.#onPopupOpening);
    popup?.addEventListener("toggle", this.#onPopupToggle);
    popup?.addEventListener("beforetoggle", this.#onPopupOpening);
    this.#watchedPopup = popup;
  }

  #setNarrowFloor(narrow: boolean): void {
    if (this.narrowFloor === narrow) return;
    this.narrowFloor = narrow;
    if (narrow) {
      const focused = this.shadowRoot!.activeElement;
      if (focused?.matches('.head wt-row-actions[data-test="more-menu"]'))
        void this.updateComplete.then(() =>
          this.renderRoot
            .querySelector<WtRowActions>('.floor-bar [data-test="more-menu"]')
            ?.focus(),
        );
      return;
    }
    if (!this.#floorControls) return;
    const open = [...this.#floorControls.querySelectorAll<WtRowActions>("wt-row-actions")].find(
      (menu) => menu.shadowRoot?.querySelector("[popover]")?.matches(":popover-open"),
    );
    if (!open) return;
    open.hide();
    void this.#settled().then(() => {
      if (this.narrowFloor) return;
      if (open.hasAttribute("data-floor-zone-chooser")) void restoreFloorZoneFocus(this);
      else this.renderRoot.querySelector<WtRowActions>('.head [data-test="more-menu"]')?.focus();
    });
  }

  /** Marks the handheld bar's More again whenever what it hides below can change: a scroll, the
   * popup's own box (opening, closing, a new cap) or its content's (rows drawn after it opened). */
  #watchHiddenBelow(): void {
    const popup = this.isConnected && this.formFactor !== "till" ? this.#popup() : undefined;
    if (popup === this.#fadedPopup) return;
    this.#fadedPopup?.removeEventListener("scroll", this.#hiddenBelowFrame.schedule);
    this.#hiddenBelowObserver?.disconnect();
    this.#fadedPopup = popup;
    if (!popup) return;
    popup.addEventListener("scroll", this.#hiddenBelowFrame.schedule);
    this.#hiddenBelowObserver ??= new ResizeObserver(this.#hiddenBelowFrame.schedule);
    this.#hiddenBelowObserver.observe(popup);
    this.#hiddenBelowObserver.observe(popup.querySelector(".actions")!);
  }

  /** A strip that changes width can leave the selected table's button outside it, so its reveal
   * runs again then; a redraw at the same width leaves a person's own scroll alone. */
  #observeStrip(): void {
    const strip = this.renderRoot.querySelector(".head .bar-tables") ?? undefined;
    this.#stripObserver ??= new ResizeObserver((entries) => {
      if (entries.some((entry) => entry.target === this.#watchedStrip)) {
        this.#revealedBar = undefined;
        void this.#revealSelectedTable();
      }
      this.#sizeFade();
      this.#markOverflow();
    });
    if (strip !== this.#watchedStrip) {
      if (this.#watchedStrip) this.#stripObserver.unobserve(this.#watchedStrip);
      if (strip) this.#stripObserver.observe(strip);
      this.#watchedStrip = strip;
    }
    const table = strip?.querySelector('[aria-selected="true"]') ?? undefined;
    if (table !== this.#watchedTable) {
      if (this.#watchedTable) this.#stripObserver.unobserve(this.#watchedTable);
      if (table) this.#stripObserver.observe(table, { box: "border-box" });
      this.#watchedTable = table;
    }
  }

  /** A bar that changes size while More is open, as after a rotation, moves ☰, so the menu is
   * capped and placed under it again then. */
  #observeBar(): void {
    const bar = this.renderRoot.querySelector(".head") ?? undefined;
    this.#barObserver ??= new ResizeObserver(() => {
      if (this.#menuOpen()) this.#capMoreBelowTrigger().reposition();
    });
    if (bar !== this.#watchedBar) {
      if (this.#watchedBar) this.#barObserver.unobserve(this.#watchedBar);
      if (bar) this.#barObserver.observe(bar);
      this.#watchedBar = bar;
    }
  }

  /** The strip itself is not observed: its width is what the logo changes. Only targets new since
   * the last render are observed, since each new observation reports once, and one made while
   * notifications are being delivered is a ResizeObserver loop. */
  #observeCounter(): void {
    if (!this.isConnected) return;
    this.#counterObserver ??= new ResizeObserver(() => {
      this.#overflowFrame.schedule();
      void this.#measureCounterLogo();
    });
    const targets = new Set<Element>(
      this.renderRoot.querySelectorAll(
        `.head > .counter-logo, .head > .session, ${counterStripItems}`,
      ),
    );
    for (const target of this.#counterTargets)
      if (!targets.has(target)) this.#counterObserver.unobserve(target);
    for (const target of targets)
      if (!this.#counterTargets.has(target)) this.#counterObserver.observe(target);
    this.#counterTargets = targets;
    const zonePopup = this.#zonePopup();
    if (zonePopup !== this.#watchedZonePopup) {
      this.#watchedZonePopup?.removeEventListener("toggle", this.#onZonePopupToggle);
      zonePopup?.addEventListener("toggle", this.#onZonePopupToggle);
      this.#watchedZonePopup = zonePopup;
    }
  }

  /** Undefined on a bar with one zone, which has no zone menu. */
  #zonePopup(): Element | undefined {
    return (
      this.renderRoot
        .querySelector("wt-row-actions[data-counter-zones]")
        ?.shadowRoot?.querySelector("[popover]") ?? undefined
    );
  }

  #popup(): Element | undefined {
    return (
      this.renderRoot
        .querySelector('.head wt-row-actions[data-test="more-menu"]')
        ?.shadowRoot?.querySelector("[popover]") ?? undefined
    );
  }

  #markHiddenBelow(): void {
    const popup = this.#popup();
    if (!popup) return;
    const below = this.#menuOpen() && popup.scrollHeight - popup.clientHeight - popup.scrollTop > 1;
    const menu = (popup.getRootNode() as ShadowRoot).host as HTMLElement;
    if (below) menu.dataset.overflow = "end";
    else delete menu.dataset.overflow;
  }

  #menuOpen(): boolean {
    return this.#popup()?.matches(":popover-open") ?? false;
  }

  /** Resolves once this element and the Lit elements in its bar have rendered. */
  async #settled(): Promise<void> {
    await this.updateComplete;
    const children = this.renderRoot.querySelectorAll(
      ".head wt-button, .head wt-row-actions, .head wt-language-chooser, .head wt-count-badge, .head wt-help-switch, .head wt-venue-logo",
    );
    await Promise.all([...children].map((child) => (child as Partial<LitElement>).updateComplete));
  }

  #refit(): Promise<void> {
    return this.formFactor === "till" ? this.#measureCounterLogo() : this.#fit();
  }

  /** The strip's width is taken as it would be with the logo in the row. A box still loading, or
   * failed, is 0 px wide and so never has room. */
  async #measureCounterLogo(): Promise<void> {
    const run = ++this.#counterRun;
    await this.#settled();
    if (run !== this.#counterRun || this.formFactor !== "till" || !this.isConnected) return;
    // The open zone menu's popup stays where it opened, so its trigger must not move under it.
    if (this.#zonePopup()?.matches(":popover-open")) return;
    const head = this.renderRoot.querySelector<HTMLElement>(".head");
    const strip = head?.querySelector<HTMLElement>(".till-strip");
    const session = head?.querySelector<HTMLElement>(".session");
    const box = head?.querySelector<HTMLElement>(":scope > wt-venue-logo.counter-logo");
    if (!head || !strip || !session || !box) {
      this.counterLogoRoom = false;
      return;
    }
    const logoWidth = box.getBoundingClientRect().width;
    const style = getComputedStyle(head);
    const gap = parseFloat(style.columnGap) || 0;
    const rects = [...head.querySelectorAll(counterStripItems)].map((child) =>
      child.getBoundingClientRect(),
    );
    const content =
      rects.length === 0
        ? 0
        : Math.max(...rects.map((r) => r.right)) - Math.min(...rects.map((r) => r.left));
    // Wrapping can give the strip a whole row; the logo must still fit beside the session.
    const stripWidth =
      head.hasAttribute("data-counter-transfers") && style.flexWrap === "wrap"
        ? head.clientWidth -
          parseFloat(style.paddingInlineStart) -
          parseFloat(style.paddingInlineEnd) -
          session.getBoundingClientRect().width -
          gap
        : strip.getBoundingClientRect().width +
          (box.hasAttribute("data-room") ? logoWidth + gap : 0);
    this.counterLogoRoom = logoWidth > 0 && content + logoWidth + gap <= stripWidth;
  }

  #wraps(): boolean {
    const head = this.renderRoot.querySelector<HTMLElement>(".head");
    const tabs = this.renderRoot.querySelector<HTMLElement>(".head .tabs");
    if (!head || !tabs) return false;
    const tables = tabs.querySelector<HTMLElement>(".bar-tables");
    return [head, tabs, tables].some((box) => box !== null && box.scrollWidth > box.clientWidth);
  }

  /** Adds steps while the bar wraps. Takes steps away only when `#stepBackOwed`, and never while
   * More is open, which would rebuild it under the finger; the owed step-back runs when it closes. */
  async #fit(): Promise<void> {
    const run = ++this.#run;
    await this.#settled();
    if (run !== this.#run || this.formFactor === "till" || this.kiosk || !this.isConnected) return;
    this.#fittedLocale = currentLocale();
    const stale = async (): Promise<boolean> => {
      await this.#settled();
      return run !== this.#run;
    };
    if (this.phone) {
      // More draws its popup after the shell has rendered, so its toggle listener is attached here.
      this.#observe();
      if (!this.#menuOpen()) this.#stepBackOwed = false;
      return;
    }
    if (this.#stepBackOwed && !this.#menuOpen()) {
      // Still owed until it finishes: a newer fit, which may owe none of its own (after a
      // `transferCount` change), finishes it instead.
      while (this.steps > 0) {
        this.steps -= 1;
        if (await stale()) return;
        if (this.#wraps()) {
          this.steps += 1;
          if (await stale()) return;
          break;
        }
      }
      this.#stepBackOwed = false;
    }
    while (this.#wraps() && this.steps < 2) {
      this.steps += 1;
      if (await stale()) return;
    }
  }

  #brandMark(): TemplateResult {
    const state = this.#venueLogo.state;
    if (state.kind === "waiting") return html`<wt-venue-logo size="bar"></wt-venue-logo>`;
    if (state.kind === "none") return html`<span class="brand">${BRAND}</span>`;
    const { logo } = state;
    return html`<wt-venue-logo
      size="bar"
      light=${logo.light}
      dark=${logo.dark ?? nothing}
      alt=${this.legalName}
      @wt-logo-error=${() => reportVenueLogoFailure(logo)}
      @wt-logo-load=${() => reportVenueLogoLoaded(logo)}
      ><span class="brand" slot="fallback">${BRAND}</span></wt-venue-logo
    >`;
  }

  #counterLogo(): TemplateResult | typeof nothing {
    const state = this.#venueLogo.state;
    if (state.kind !== "logo") return nothing;
    const { logo } = state;
    return html`<wt-venue-logo
      class="counter-logo"
      size="bar"
      light=${logo.light}
      dark=${logo.dark ?? nothing}
      alt=${this.legalName}
      ?data-room=${this.counterLogoRoom}
      @wt-logo-error=${() => reportVenueLogoFailure(logo)}
      @wt-logo-load=${() => reportVenueLogoLoaded(logo)}
    ></wt-venue-logo>`;
  }

  #emit(type: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #chooser(layout: "menu" | "group" | "segmented" = "menu"): TemplateResult | typeof nothing {
    return this.loadLocales !== undefined
      ? html`<wt-language-chooser
          layout=${layout}
          label=${t("shell.language")}
          active=${currentLocale()}
          .loadLocales=${this.loadLocales}
        ></wt-language-chooser>`
      : nothing;
  }

  #barless(): boolean {
    return this.kiosk || this.formFactor === "kds";
  }

  #drawsCorner(): boolean {
    return this.#barless() && this.loadLocales !== undefined;
  }

  #helpSwitch(): TemplateResult {
    return html`<wt-help-switch
      data-test="help-switch"
      label=${helpText("help.label")}
    ></wt-help-switch>`;
  }

  /** A menu option with its help badge beside it; `help` is undefined for an option without one. */
  #withHelp(option: TemplateResult, help: HelpKey | undefined, label: string): TemplateResult {
    return help === undefined
      ? option
      : html`<wt-menu-row help=${helpText(help)} help-label=${helpBadgeLabel(label)}
          >${option}</wt-menu-row
        >`;
  }

  #transferText(): string {
    return this.transferCount === undefined
      ? ""
      : t("department_transfer.open").replace("{count}", String(this.transferCount));
  }

  /** While the transfers are in More the visible count sits in the closed menu, out of the
   * accessibility tree, so this region is the one a screen reader hears. */
  #transferStatus(): TemplateResult {
    return html`<span class="visually-hidden" role="status" data-test="department-transfers-status"
      >${this.#transferText()}</span
    >`;
  }

  /** A handheld's More entries for the screens and settings. */
  #items(
    inFloorMenu = false,
  ): Record<
    | "find-bill"
    | "expo"
    | "station"
    | "schedule"
    | "profile"
    | "zones"
    | "equipment"
    | "transfer-count"
    | "transfer-button",
    TemplateResult | typeof nothing
  > {
    const button = (
      cls: string | typeof nothing,
      type: string,
      label: string,
      help?: HelpKey,
      opensTransfers = false,
    ): TemplateResult =>
      inFloorMenu
        ? floorMoreRow(label, () => this.#emit(type), {
            className: cls === nothing ? undefined : cls,
            value: opensTransfers ? this.transferCount : undefined,
            help,
            transfers: opensTransfers,
          })
        : this.#withHelp(
            html`<wt-button
              icon=${cls === "zones" || cls === "equipment" ? "menu-settings" : "menu-open"}
              class=${cls}
              ?data-open-transfers=${opensTransfers}
              @click=${() => this.#emit(type)}
              >${label}</wt-button
            >`,
            help,
            label,
          );
    const affordance = (item: ShellAffordance, type: string, label: string, help?: HelpKey) =>
      this.affordances.includes(item) ? button(item, type, label, help) : nothing;
    return {
      "find-bill": affordance("find-bill", "find-bill", t("find_bill.open")),
      expo: affordance("expo", "show-expo", t("expo.open"), "help.more.pass"),
      station: affordance("station", "show-station", t("station.open")),
      schedule: affordance("schedule", "show-schedule", t("schedule.open")),
      profile: this.canSwitchProfile
        ? button("profile", "open-profile", t("profile.open"), "help.more.profile")
        : nothing,
      zones: button("zones", "open-device-zones", t("device_zones.title"), "help.more.zones"),
      equipment: button("equipment", "open-equipment", t("equipment.open"), "help.more.equipment"),
      "transfer-count":
        this.transferCount !== undefined
          ? html`<span data-test="department-transfers">${this.#transferText()}</span>`
          : nothing,
      "transfer-button": this.transferAvailable
        ? button(
            nothing,
            "open-transfers",
            t("department_transfer.short"),
            "help.more.transfers",
            true,
          )
        : nothing,
    };
  }

  /** The name and its menu on the bar. A handheld's Theme and Log out are in More instead, so
   * without the clock its menu would be empty and the name is drawn alone. */
  #operatorMenu(): TemplateResult {
    if (this.formFactor !== "till" && !this.clockAvailable) return this.#operatorName();
    return html`<wt-row-actions
      class="operator-menu"
      align="end"
      label=${`${this.operatorName}${this.clockAvailable ? `: ${this.#clockLabel()}` : ""}`}
    >
      <span slot="trigger">${this.#operatorName()}</span>
      ${this.#operatorActions(this.formFactor === "till")}
    </wt-row-actions>`;
  }

  #clockLabel(): string {
    if (this.clockState === null) return t("clock.unknown");
    return t(
      this.clockState.state === "working"
        ? "clock.working"
        : this.clockState.state === "on_break"
          ? "clock.on_break"
          : "clock.clocked_out",
    );
  }

  #operatorName(): TemplateResult {
    return html`<span class="operator"
      ><span class="operator-label">${this.operatorName}</span>${
        this.clockAvailable
          ? html` ${this.clockState?.state === "out" ? nothing : html`<span class=${`clock-dot ${this.clockState?.state ?? "unknown"}`} aria-hidden="true"></span>`}
              <span class="visually-hidden" data-clock-state>${this.#clockLabel()}</span>`
          : nothing
      }</span
    >`;
  }

  #operatorActions(theme: boolean, inFloorMenu = false): TemplateResult {
    const state = this.clockState;
    const disabled = this.clockBusy || state === null;
    const action = (kind: TillClockAction, label: string) => {
      const click = () => this.#emit("clock-action", { action: kind });
      return inFloorMenu
        ? floorMoreRow(label, click, { clock: kind, disabled })
        : html`<wt-button
            icon=${inFloorMenu ? nothing : { in: "menu-clock-in", out: "menu-logout", "break-start": "menu-start-break", "break-end": "menu-end-break" }[kind]}
            data-clock-action=${kind}
            variant=${disabled || inFloorMenu ? "secondary" : "primary"}
            .disabled=${disabled}
            @click=${click}
            >${label}</wt-button
          >`;
    };
    const clockOut =
      this.clockAvailable && state !== null && state.state !== "out"
        ? action("out", t("clock.out"))
        : nothing;
    return html`${inFloorMenu ? floorOperatorLine(this.operatorName, this.clockAvailable ? state : undefined, this.#clock.now) : nothing}
    ${
      this.clockAvailable
        ? html`
            ${this.clockError ? html`<span class="clock-message" role="status">${this.clockError}</span>` : nothing}
            ${
              state === null
                ? inFloorMenu
                  ? floorMoreRow(t("clock.retry"), () => this.#emit("retry-clock-read"), {
                      clock: "retry",
                      disabled: this.clockBusy,
                    })
                  : html`<wt-button
                      icon="menu-retry"
                      data-clock-retry
                      .disabled=${this.clockBusy}
                      @click=${() => this.#emit("retry-clock-read")}
                      >${t("clock.retry")}</wt-button
                    >`
                : state.state === "out"
                  ? action("in", t("clock.in"))
                  : inFloorMenu
                    ? floorShiftActions(state.state, disabled, (kind) =>
                        this.#emit("clock-action", { action: kind }),
                      )
                    : html` ${state.state === "working" ? action("break-start", t("clock.break_start")) : action("break-end", t("clock.break_end"))}
                      ${clockOut}`
            }
            ${inFloorMenu ? nothing : this.#operatorHours()}
          `
        : nothing
    }${theme ? this.#themeChoices() : nothing}`;
  }

  #operatorHours(inFloorMenu = false): TemplateResult | typeof nothing {
    if (!this.clockAvailable) return nothing;
    if (inFloorMenu) return floorHoursRows(this.hoursBusy, () => this.#emit("my-hours"));
    return html`
      <wt-button
        icon="menu-hours"
        data-my-hours
        .disabled=${this.hoursBusy}
        @click=${() => this.#emit("my-hours")}
        >${t("hours.mine")}</wt-button
      >
    `;
  }

  #themeChoices(): TemplateResult {
    return html`${themeChoices({
      active: currentThemeChoice(),
      labels: themeLabels(),
      shortDeviceLabel: t("theme.device_short"),
      onPick: (choice) => this.#emit(THEME_SELECTED_EVENT, { choice }),
    })}${this.#pressBuzzSwitch()}`;
  }

  #pressBuzzSwitch(): TemplateResult | typeof nothing {
    if (!canPressBuzz()) return nothing;
    return html`<wt-switch
      class="press-buzz-switch"
      data-test="press-buzz-switch"
      name="pressBuzz"
      label=${t("press_buzz.label")}
      .checked=${live(pressBuzzOn())}
      @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
        setPressBuzz(event.detail.checked);
        this.requestUpdate();
      }}
    ></wt-switch>`;
  }

  /** A handheld's More, in the design's order: the name's group, the screens, Settings, About Waitron, Log out,
   * then Powered by while a venue logo is in use. */
  #menu(nameInMore: boolean): TemplateResult {
    const items = this.#items();
    const screens = [
      items.expo,
      items.station,
      items["find-bill"],
      items.schedule,
      hoursApprovalMenuItem(this.hoursApprovalCount, () => this.#emit("hours-approval")),
      items.profile,
      this.#drawerItem("close"),
      this.#drawerItem("cash"),
      items["transfer-count"],
      items["transfer-button"],
    ];
    const pending = this.transferCount !== undefined && this.transferCount > 0;
    return html`<wt-row-actions
      icon="hamburger"
      align="end"
      data-test="more-menu"
      .iconSize=${"lg"}
      label=${
        pending
          ? countText(this.transferCount!, "shell.more_transfers", "shell.more_transfers_one")
          : t("shell.more")
      }
    >
      ${
        pending
          ? html`<wt-count-badge
              slot="badge"
              tone="warning"
              .count=${this.transferCount!}
            ></wt-count-badge>`
          : nothing
      }
      ${
        nameInMore
          ? html`${this.#operatorName()}${this.#operatorActions(false)}
              <hr class="menu-rule" />`
          : nothing
      }
      ${waiterFloatMenu(this.waiterFloat)}
      ${
        screens.some((screen) => screen !== nothing)
          ? html`${screens}
              <hr class="menu-rule" />`
          : nothing
      }
      <div class="settings-group" role="group" aria-labelledby="settings-heading">
        <span id="settings-heading" class="settings-heading">${t("device_zones.settings")}</span>
        ${items.zones}${items.equipment}${this.#chooser("group")}${this.#themeChoices()}
      </div>
      <hr class="menu-rule" />
      ${this.#reportOption()}${this.#aboutOption()}
      <wt-button icon="menu-logout" class="logout" @click=${() => this.#emit("logout")}
        >${t("shell.logout")}</wt-button
      >
      ${this.#poweredBy()}
    </wt-row-actions>`;
  }

  #floorMenu(floor: TillFloorScreen): TemplateResult {
    const items = this.#items(true);
    return floorMoreSheet(
      this.transferCount,
      this.clockAvailable && this.clockState?.state === "on_break",
      html`
        <section aria-label=${t("floor.menu_you")}>
          ${this.#operatorActions(false, true)}${waiterFloatMenu(this.waiterFloat)}${hoursApprovalMenuItem(this.hoursApprovalCount, () => this.#emit("hours-approval"), true)}
        </section>
        ${floor.zonePlanRows()}
        ${floorMenuSection("floor.menu_bills_cash", html`${items["find-bill"]}${this.#drawerItem("cash", true)}${this.#drawerItem("close", true)}${items["transfer-button"]}`)}
        ${this.clockAvailable || items.schedule !== nothing ? floorMenuSection("floor.menu_time", html`${this.#operatorHours(true)}${items.schedule}`) : nothing}
        ${floorMenuSection(
          "floor.menu_device",
          html`
            ${floorDeviceRows(this.#chooser("segmented"), this.#helpSwitch(), html`${items.equipment}${items.profile}${this.#themeChoices()}`)}
            ${this.#reportOption(true)}${this.#aboutOption(true)}
            ${floorMoreRow(t("shell.logout"), () => this.#emit("logout"), { className: "logout" })}
            ${this.#poweredBy()}
          `,
        )}
      `,
    );
  }

  #reportOption(inFloorMenu = false): TemplateResult | typeof nothing {
    if (!reportAvailable()) return nothing;
    const open = (event: Event) =>
      this.#emit("open-problem-report", {
        opener: (event.currentTarget as HTMLElement).closest<WtRowActions>("wt-row-actions")!,
      });
    const label = t("problem_report.title");
    return inFloorMenu
      ? floorMoreRow(label, open, { className: "report-problem", report: true })
      : html`<wt-button icon="menu-report" data-report-problem class="report-problem" @click=${open}
          >${label}</wt-button
        >`;
  }

  #poweredBy(): TemplateResult | typeof nothing {
    const state = this.#venueLogo.state;
    return state.kind === "logo" && !state.failed
      ? html`<hr class="menu-rule" />
          <wt-powered-by class="powered-by" label=${t("login.powered_by")}></wt-powered-by>`
      : nothing;
  }

  #drawerItem(action: "close" | "cash", inFloorMenu = false) {
    if (!this.canCloseDrawer) return nothing;
    const open = (event: Event) =>
      this.#emit(`open-drawer-${action}`, {
        opener: (event.currentTarget as HTMLElement).closest("wt-row-actions"),
      });
    const label = t(
      action === "cash"
        ? "drawer_entry.title"
        : inFloorMenu
          ? "floor.close_drawer"
          : "drawer_close.title",
    );
    return inFloorMenu
      ? floorMoreRow(label, open, { className: `drawer-${action}` })
      : html`<wt-button
          icon=${action === "close" ? "menu-drawer" : "menu-cash"}
          class=${`drawer-${action}`}
          @click=${open}
          >${label}</wt-button
        >`;
  }

  #tillMenu(): TemplateResult {
    const action = (cls: string, event: string, label: string, help?: HelpKey) =>
      this.#withHelp(
        html`<wt-button
          icon=${cls === "logout" ? "menu-logout" : cls === "settings" ? "menu-settings" : "menu-open"}
          class=${cls}
          @click=${() => this.#emit(event)}
          >${label}</wt-button
        >`,
        help,
        label,
      );
    return html`<wt-row-actions
      icon="hamburger"
      align="end"
      data-test="more-menu"
      .iconSize=${"lg"}
      label=${t("shell.more")}
    >
      ${waiterFloatMenu(this.waiterFloat)}${this.affordances.includes("find-bill") ? action("find-bill", "find-bill", t("find_bill.open")) : nothing}
      ${this.affordances.includes("schedule") ? action("schedule", "show-schedule", t("schedule.open")) : nothing}
      ${hoursApprovalMenuItem(this.hoursApprovalCount, () => this.#emit("hours-approval"))}
      ${this.canSwitchProfile ? action("profile", "open-profile", t("profile.open"), "help.more.profile") : nothing}
      ${this.#drawerItem("close")} ${this.#drawerItem("cash")} ${this.#chooser("group")}
      ${action("settings", "open-settings", t("device_zones.settings"), "help.more.settings")}
      ${this.#reportOption()}${this.#aboutOption()} ${action("logout", "logout", t("shell.logout"))}
      ${
        this.testingKitchen && this.affordances.includes("station")
          ? html`<details data-testing>
              <summary>${t("shell.testing")}</summary>
              ${action("station", "show-station", t("station.open"))}
            </details>`
          : nothing
      }
      ${this.#poweredBy()}
    </wt-row-actions>`;
  }

  #screenTitle(screen: TabScreen): string {
    return screen === "kitchen" ? "" : t(`tab.${screen}`);
  }

  #barTable(table: BarTable, asTab: boolean): TemplateResult {
    return html`<button
      type="button"
      class="bar-table"
      role=${asTab ? "tab" : nothing}
      data-bar-table=${table.tableId}
      aria-selected=${asTab ? String(table.current) : nothing}
      tabindex=${asTab ? (table.current ? 0 : -1) : nothing}
      aria-label=${table.unsent ? t("shell.table_unsent").replace("{table}", () => table.name) : nothing}
      @click=${() => this.#emit("open-bar-table", { tableId: table.tableId, held: table.held })}
    >
      ${table.unsent ? html`<wt-icon name="floor-unsent" aria-hidden="true"></wt-icon>` : nothing}${table.name}
    </button>`;
  }

  #onTabsKeydown(event: KeyboardEvent): void {
    const list = event.currentTarget as HTMLElement;
    if (list.getAttribute("role") !== "tablist") return;
    const tabs = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const index = tabs.findIndex((tab) => event.composedPath().includes(tab));
    if (index < 0) return;
    let next: number;
    switch (event.key) {
      case "ArrowLeft":
        next = (index + tabs.length - 1) % tabs.length;
        break;
      case "ArrowRight":
        next = (index + 1) % tabs.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = tabs.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    tabs[next]!.focus({ preventScroll: true });
    tabs[next]!.click();
    tabs[next]!.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  #primaryTabs(
    screens: readonly TabScreen[],
    activeScreen: TabScreen | undefined,
    counterMenu: boolean,
    counterName: string,
    tables = this.formFactor === "till" ? [] : this.barTables,
  ): TemplateResult {
    const counterLabel = counterName ? `${t("tab.counter")}: ${counterName}` : t("tab.counter");
    const tableOnScreen = tables.some((table) => table.current);
    const asTabs = !counterMenu && screens.length > 0;
    return html` <nav
      class="tabs"
      role=${asTabs ? "tablist" : nothing}
      aria-label=${screens.length === 0 && tables.length ? t("floor.table_shortcuts") : nothing}
      @keydown=${this.#onTabsKeydown}
    >
      ${screens.map((screen) =>
        screen === "counter" && this.counterZones.length > 1
          ? html`<wt-row-actions
              data-counter-zones
              ?data-active=${screen === activeScreen}
              label=${counterLabel}
            >
              <span slot="trigger"
                ><span
                  >${
                    counterName
                      ? html`<span class="counter-prefix">${t("tab.counter")}: </span
                          >${counterName}`
                      : counterLabel
                  }</span
                >
                ▾</span
              >
              <div role="menu">
                ${this.counterZones.map(
                  (zone) =>
                    html`<button
                      type="button"
                      role="menuitemradio"
                      data-row-choice
                      data-counter-zone=${zone.id}
                      aria-checked=${zone.id === this.selectedCounterZoneId ? "true" : "false"}
                      @click=${() => this.#emit("counter-zone-selected", { zoneId: zone.id, counterFloor: true })}
                    >
                      <wt-icon data-row-check name="menu-check" size="lg"></wt-icon>${zone.name}
                    </button>`,
                )}
              </div>
            </wt-row-actions>`
          : html`
              <button
                type="button"
                class="tab"
                role=${counterMenu ? nothing : "tab"}
                aria-selected=${counterMenu ? nothing : screen === activeScreen && !tableOnScreen ? "true" : "false"}
                tabindex=${counterMenu ? nothing : screen === activeScreen && !tableOnScreen ? 0 : -1}
                aria-pressed=${counterMenu ? (screen === activeScreen ? "true" : "false") : nothing}
                @click=${() => this.#emit("screen-select", screen === "counter" ? { screen, counterFloor: true } : { screen })}
              >
                ${this.#screenTitle(screen)}
              </button>
            `,
      )}
      ${
        tables.length > 0
          ? html`<div
              class="bar-tables edge-fade"
              role="none"
              @scroll=${this.#overflowFrame.schedule}
            >
              ${tables.map((table) => this.#barTable(table, asTabs))}
            </div>`
          : nothing
      }
    </nav>`;
  }

  override render(): TemplateResult {
    const hasDrill = this.floorKitchenOpen || this.drillNodes?.length > 0;
    this.dataset.orderEdge = orderEdge([...this.children], this.drillNodes ?? []);
    const phoneApprovalOpen =
      this.phone &&
      this.drillNodes?.some((node) => node.localName === "till-hours-approval-screen");
    const floor = this.querySelector<TillFloorScreen>(":scope > till-floor-screen");
    const bottomFloor = this.narrowFloor && !hasDrill && !this.#barless() ? floor : null;
    const startingFooter = this.starting && this.narrowFloor && !hasDrill && !this.#barless();
    if (floor) floor.useFloorFooter = Boolean(bottomFloor);
    const nameInMore = this.#nameInMore();
    this.#shownName = nameInMore;
    if (this.#menuOpen()) this.#heldName = nameInMore;
    const screens = builtInScreensFor(this.formFactor).filter(
      (screen): screen is TabScreen =>
        screen !== "order" &&
        (this.formFactor !== "till" || (screen === "counter" ? this.showCounter : this.showFloor)),
    );
    const requestedScreen = resolveBuiltInScreen(this.formFactor, this.activeScreen ?? null);
    const activeScreen = screens.find((screen) => screen === requestedScreen) ?? screens[0];
    const counterMenu =
      this.formFactor === "till" && this.showCounter && this.counterZones.length > 1;
    const counterOnPhone = this.phone && this.formFactor === "till" && activeScreen === "counter";
    const hasShortcuts = this.transferAvailable || this.affordances.includes("expo");
    const narrowCounter = counterOnPhone && this.showFloor && hasShortcuts;
    const counterName =
      this.counterZones.find((zone) => zone.id === this.selectedCounterZoneId)?.name ?? "";
    const tabs = this.#primaryTabs(screens, activeScreen, counterMenu, counterName);
    const shortcuts =
      bottomFloor && this.formFactor !== "till"
        ? this.barTables.filter(
            ({ current, tableId }) => current || !bottomFloor.coversDraft(tableId),
          )
        : [];
    return html`
      <div class="shell">
        ${shortcuts.length ? html`<header class="head">${this.#primaryTabs([], undefined, false, "", shortcuts)}</header>` : nothing}
        ${
          this.#barless() ||
          bottomFloor ||
          startingFooter ||
          this.floorKitchenOpen ||
          phoneApprovalOpen
            ? this.#drawsCorner()
              ? html`<div class="language-corner">
                  ${this.canChooseDevice ? html`<wt-button data-switch-device variant="secondary" @click=${() => this.#emit("switch-device")}>${t("device.switch")}</wt-button>` : nothing}
                  ${this.#helpSwitch()}${this.#aboutCorner()}${themeChooser()}${this.#chooser()}
                </div>`
              : nothing
            : html`
                <header
                  class=${this.phone ? "head phone" : "head"}
                  ?data-narrow-counter=${narrowCounter}
                  ?data-counter-transfers=${activeScreen === "counter" && this.transferAvailable}
                  ?data-inline-counter=${counterOnPhone && !hasShortcuts}
                >
                  ${this.formFactor === "till" ? this.#counterLogo() : this.steps > 0 || this.phone ? nothing : this.#brandMark()}
                  ${
                    this.formFactor === "till"
                      ? html`<div class=${narrowCounter ? "counter-navigation" : "till-strip"}>
                          ${tabs}
                          <div
                            class=${narrowCounter ? "counter-shortcuts till-strip edge-fade" : "counter-shortcuts"}
                            @scroll=${this.#overflowFrame.schedule}
                          >
                            ${this.transferAvailable ? html`<wt-button data-open-transfers variant="secondary" @click=${() => this.#emit("open-transfers")}>${t("department_transfer.short")}${this.transferCount === undefined ? nothing : html` <span role="status" data-test="department-transfers" aria-label=${this.#transferText()}>${this.transferCount}</span>`}</wt-button>` : nothing}
                            ${this.affordances.includes("expo") ? html`<wt-button class="expo" variant="secondary" @click=${() => this.#emit("show-expo")}>${t("expo.open")}</wt-button>` : nothing}
                          </div>
                        </div>`
                      : tabs
                  }
                  <div class="session">
                    ${this.formFactor === "till" ? html`${this.#helpSwitch()}${this.#operatorMenu()}${this.#tillMenu()}` : html`${nameInMore ? nothing : this.#operatorMenu()}${this.#helpSwitch()}${this.#menu(nameInMore)}`}
                  </div>
                </header>
              `
        }
        ${!this.#barless() && (bottomFloor || this.formFactor !== "till") ? this.#transferStatus() : nothing}
        ${this.#barless() ? nothing : html`<slot name="notices"></slot>`}
        <div class="region">
          <main class="body" ?inert=${hasDrill} @floor-footer-update=${() => this.requestUpdate()}>
            <slot @slotchange=${() => this.requestUpdate()}></slot>
          </main>
          <div class="drill" ?hidden=${!hasDrill}>
            <slot name="drill" @slotchange=${() => this.requestUpdate()}></slot>
          </div>
        </div>
        ${
          bottomFloor
            ? floorControls(
                this,
                bottomFloor,
                this.#floorMenu(bottomFloor),
                this.#clock.now,
                (event, detail) => this.#emit(event, detail),
              )
            : startingFooter
              ? html`<div class="floor-controls">
                  <footer class="floor-bar">
                    <wt-button variant="secondary" disabled>${t("floor.zones")}</wt-button>
                    <wt-button variant="secondary" disabled data-view-toggle
                      >${t("floor.view_list")}</wt-button
                    >
                    ${this.#tillMenu()}
                  </footer>
                </div>`
              : nothing
        }
      </div>
      <till-guide-sheet
        .href=${this.guideHref}
        .heading=${this.guideAbout === undefined ? "" : aboutHeading(this.guideAbout)}
        @guide-close=${() => this.#onGuideClose()}
      ></till-guide-sheet>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-shell": TillShell;
  }
}
