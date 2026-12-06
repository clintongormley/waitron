import { LitElement, type PropertyValues, type TemplateResult, html, nothing } from "lit";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-switch.js";
import { customElement, property, queryAssignedElements, state } from "lit/decorators.js";
import {
  TickingClock,
  ThemeChoiceController,
  VENUE_LOGO_RETRY_MS,
  VenueLogoController,
  baseStyles,
  popupIndex,
  type VenueLogoState,
  type WtRowActions,
} from "@waitron/ui";
// `baseStyles` pulls `@waitron/ui`'s module graph, which registers `wt-button` as a side effect.
import { currentLocale, t } from "../i18n/t.js";
import type { TillFloorScreen } from "../screens/till-floor-screen.js";
import {
  drillControls,
  floorBarTable,
  floorControls,
  floorMoreRow,
  measureFloorControls,
  startingFloorControls,
  type CounterFloorContext,
  type FloorKitchenRow,
} from "./floor-bar.js";
import { floorBarStyles } from "./floor-bar-styles.js";
import { floorClockStyles } from "./floor-clock-controls.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { MediaQueryController } from "../state/media-query-controller.js";
import { PressBuzzController } from "../press-buzz-choice.js";
import { HelpIdleController } from "../state/help-idle.js";
import type { FormFactor } from "../layout.js";
import {
  builtInScreensFor,
  resolveBuiltInScreen,
  type BuiltInScreen,
} from "../built-in-screens.js";
import type { TillClockState } from "../api/attendance-api.js";
import type { BarTable } from "../state/bar-tables.js";
import "@waitron/ui/src/components/wt-language-chooser.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-count-badge.js";
import "@waitron/ui/src/components/wt-help-switch.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-venue-logo.js";
import "@waitron/ui/src/components/wt-powered-by.js";
import { PHONE_WIDTH, POS_WIDE, chooserStyles } from "./chooser-styles.js";
import { counterHeaderStyles, counterStripItems } from "./counter-header-styles.js";
import {
  brandMark,
  chooser,
  counterLogo,
  floorMenu,
  helpSwitch,
  menu,
  operatorMenu,
  operatorName,
  tillMenu,
  transferStatus,
  type ShellMenus,
} from "./till-shell-menus.js";
import { tillShellStyles } from "./till-shell-styles.js";
import { edgeHidesHeader, markOrderEdge, shellEdgeStyles } from "./shell-edge.js";
import { edgeFadeStyles, markOverflow, oncePerFrame } from "./edge-fade.js";
import { themeChooser } from "./theme-chooser.js";
import "./guide-sheet.js";
import { type WaiterFloatMenuOptions } from "./till-waiter-float-menu.js";
import { aboutHeading, readLegalAbout } from "../legal-about.js";
import type { LegalAbout } from "@waitron/shared";

/** The screens a tab names: a handheld draws no Order tab. */
type TabScreen = Exclude<BuiltInScreen, "order">;

/** The table buttons' fade spans this many `--wt-space-6`, as `wt-tabs`'s does. */
const FADE_SPACES = 2;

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
    edgeFadeStyles,
    floorBarStyles,
    floorClockStyles,
    tillShellStyles,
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
  @property({ attribute: false }) counterFloorContext?: CounterFloorContext;
  @property({ attribute: false }) floorKitchenRows: readonly FloorKitchenRow[] = [];
  @property({ attribute: false }) floorKitchenOpen = false;
  @property({ attribute: false }) drillMenu = false;
  /** The drill's screen reaches the window's edges and pads itself back by `--wt-screen-edge`
   * where it keeps the page's padding. */
  @property({ attribute: false }) drillEdge = false;
  @property() operatorName = "";
  /** Names the venue's logo for a screen reader. */
  @property() legalName = "";
  readonly #clock = new TickingClock(
    this,
    undefined,
    () =>
      this.#floorControls !== undefined &&
      this.clockAvailable &&
      this.clockState !== null &&
      this.clockState.state !== "out",
  );

  @property({ attribute: false }) clockState: TillClockState | null = null;
  @property({ type: Boolean }) clockAvailable = false;
  @property({ type: Boolean }) hoursBusy = false;
  @property({ attribute: false }) hoursApprovalCount?: number;
  @property({ type: Boolean }) floorApprovalPending = false;
  @property({ type: Boolean }) clockBusy = false;
  @property() clockError = "";
  @property({ attribute: false }) transferCount?: number;
  @property({ type: Boolean }) transferAvailable = false;
  @property({ attribute: false }) floorTransferActionable?: boolean;
  @property({ attribute: false }) affordances: ShellAffordance[] = [];
  @property({ attribute: false }) barTables: readonly BarTable[] = [];
  @property({ attribute: false }) loadLocales?: () => Promise<{ code: string; label: string }[]>;
  /** Suppresses the whole operator `<header>`: a kitchen display shows its board, no operator
   * chrome (owner decision 2026-09-04). */
  @property({ type: Boolean }) kiosk = false;
  @property({ type: Boolean }) canSwitchProfile = false;
  @property() floorProfileName = "";
  @property({ type: Boolean }) canCloseDrawer = false;
  @property({ attribute: false }) waiterFloat?: WaiterFloatMenuOptions;
  @property({ type: Boolean }) canChooseDevice = false;

  @queryAssignedElements({ slot: "drill" }) private drillNodes!: HTMLElement[];

  @state() private phone = false;
  readonly #wideFloor = new MediaQueryController(this, POS_WIDE);

  get isNarrowFloor(): boolean {
    return !this.#wideFloor.matches;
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
    markOrderEdge(this, this.drillNodes ?? [], this.drillEdge);
    if (this.formFactor !== "till") {
      this.counterLogoRoom = false;
      this.#release();
    }
  }

  override updated(changed: PropertyValues): void {
    super.updated(changed);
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
    const strip = this.renderRoot.querySelector<HTMLElement>(".bar-tables");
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
    for (const strip of this.renderRoot.querySelectorAll<HTMLElement>(
      ".head .edge-fade, [data-drill-controls] .edge-fade",
    ))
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
    const strip = this.renderRoot.querySelector(".bar-tables") ?? undefined;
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
    const logoWidth = box?.getBoundingClientRect().width ?? 0;
    if (head?.hasAttribute("data-logo-header")) {
      this.counterLogoRoom = logoWidth > 0;
      return;
    }
    if (!head || !strip || !session || !box) {
      this.counterLogoRoom = false;
      return;
    }
    const style = getComputedStyle(head);
    const gap = parseFloat(style.columnGap) || 0;
    const rects = [...head.querySelectorAll(counterStripItems)].map((child) =>
      child.getBoundingClientRect(),
    );
    const content =
      rects.length === 0
        ? 0
        : Math.max(...rects.map((r) => r.right)) - Math.min(...rects.map((r) => r.left));
    const stripWidth =
      strip.getBoundingClientRect().width + (box.hasAttribute("data-room") ? logoWidth + gap : 0);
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

  #emit(type: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  readonly openFloorCounter = (zoneId: string): void => {
    if (this.counterZones.length === 1 && zoneId === this.selectedCounterZoneId) {
      this.#emit("screen-select", { screen: "counter", counterFloor: true });
    } else {
      this.#emit("counter-zone-selected", { zoneId, counterFloor: true });
    }
  };

  #barless(): boolean {
    return this.kiosk || this.formFactor === "kds";
  }

  #drawsCorner(): boolean {
    return this.#barless() && this.loadLocales !== undefined;
  }

  #screenTitle(screen: TabScreen): string {
    return screen === "kitchen" ? "" : t(`tab.${screen}`);
  }

  #onTabsKeydown(event: KeyboardEvent): void {
    const list = event.currentTarget as HTMLElement;
    if (list.getAttribute("role") !== "tablist") return;
    const tabs = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const index = tabs.findIndex((tab) => event.composedPath().includes(tab));
    if (index < 0) return;
    const next = popupIndex(event.key, index, tabs.length, "horizontal");
    if (next === undefined) return;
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
              ${tables.map((table) => floorBarTable(table, asTabs, () => this.#emit("open-bar-table", { tableId: table.tableId, held: table.held })))}
            </div>`
          : nothing
      }
    </nav>`;
  }

  override render(): TemplateResult {
    const menus: ShellMenus = {
      shell: this,
      emit: (type, detail) => this.#emit(type, detail),
      aboutOption: (inFloorMenu) => this.#aboutOption(inFloorMenu),
      clockNow: this.#clock.now,
      logo: this.#venueLogo.state,
    };
    const hasDrill = this.floorKitchenOpen || this.drillNodes?.length > 0;
    const floor = this.querySelector<TillFloorScreen>(":scope > till-floor-screen");
    const handheld = this.formFactor === "phone-portrait";
    const showFooter = !hasDrill && !this.#barless();
    const drillFooter = hasDrill && this.drillMenu && !this.#barless();
    const bottomFloor = showFooter ? floor : null;
    const counterFooter =
      showFooter &&
      this.activeScreen === "counter" &&
      (this.counterZones.length > 0 || this.floorKitchenRows.length > 0);
    const startingFooter = this.starting && this.isNarrowFloor && showFooter;
    if (floor) {
      floor.useFloorFooter = !this.#barless();
      floor.wideFloor = !this.isNarrowFloor;
      floor.openCounterFromCue = this.openFloorCounter;
    }
    const nameInMore = this.#nameInMore();
    this.#shownName = nameInMore;
    if (this.#menuOpen()) this.#heldName = nameInMore;
    const screens = builtInScreensFor(this.formFactor).filter(
      (screen): screen is TabScreen =>
        screen !== "order" &&
        (screen === "counter"
          ? this.formFactor === "till" && this.showCounter
          : handheld || this.showFloor),
    );
    const requestedScreen = resolveBuiltInScreen(this.formFactor, this.activeScreen ?? null);
    const activeScreen = screens.find((screen) => screen === requestedScreen) ?? screens[0];
    const counterMenu =
      this.formFactor === "till" && this.showCounter && this.counterZones.length > 1;
    const counterOnPhone = this.phone && this.formFactor === "till" && activeScreen === "counter";
    const hasPass = this.affordances.includes("expo");
    const narrowCounter = counterOnPhone && this.showFloor && (counterMenu || hasPass);
    const counterName =
      this.counterZones.find((zone) => zone.id === this.selectedCounterZoneId)?.name ?? "";
    const tabs = this.#primaryTabs(screens, activeScreen, counterMenu, counterName);
    const shortcuts =
      bottomFloor && this.formFactor !== "till"
        ? this.barTables.filter(
            ({ current, tableId }) =>
              !this.isNarrowFloor || current || !bottomFloor.coversDraft(tableId),
          )
        : [];
    const till = this.formFactor === "till";
    const counterSession = counterFooter && till && !this.phone && this.operatorName !== "";
    const findBillShortcuts =
      !till &&
      this.barTables.length > 0 &&
      this.drillNodes?.some((node) => node.matches("till-find-bill-screen:not([hidden])"));
    const wideFloor = bottomFloor !== null && !this.isNarrowFloor;
    const barSession = wideFloor || counterSession;
    const brand =
      counterFooter && till
        ? counterLogo(this.#venueLogo.state, this.legalName, this.counterLogoRoom)
        : nothing;
    const floorShortcuts = shortcuts.length
      ? this.#primaryTabs([], undefined, false, "", shortcuts)
      : nothing;
    return html`
      <div class="shell">
        ${
          brand !== nothing || (!wideFloor && floorShortcuts !== nothing)
            ? html`<header class="head" ?data-logo-header=${till}>
                ${brand} ${wideFloor ? nothing : floorShortcuts}
              </header>`
            : nothing
        }
        ${
          this.#barless() ||
          bottomFloor ||
          counterFooter ||
          startingFooter ||
          drillFooter ||
          this.floorKitchenOpen ||
          edgeHidesHeader(this) ||
          (this.phone &&
            this.drillNodes?.some((node) => node.localName === "till-hours-approval-screen"))
            ? this.#drawsCorner()
              ? html`<div class="language-corner">
                  ${this.canChooseDevice ? html`<wt-button data-switch-device variant="secondary" @click=${() => this.#emit("switch-device")}>${t("device.switch")}</wt-button>` : nothing}
                  ${helpSwitch()}${this.#aboutCorner()}${themeChooser()}${chooser(this)}
                </div>`
              : nothing
            : html`
                <header
                  class=${this.phone ? "head phone" : "head"}
                  ?data-narrow-counter=${narrowCounter}
                  ?data-inline-counter=${counterOnPhone && !narrowCounter && !hasPass}
                >
                  ${this.formFactor === "till" ? counterLogo(this.#venueLogo.state, this.legalName, this.counterLogoRoom) : this.steps > 0 || this.phone ? nothing : brandMark(this.#venueLogo.state, this.legalName)}
                  ${
                    this.formFactor === "till"
                      ? html`<div class=${narrowCounter ? "counter-navigation" : "till-strip"}>
                          ${tabs}
                          <div
                            class=${narrowCounter ? "counter-shortcuts till-strip edge-fade" : "counter-shortcuts"}
                            @scroll=${this.#overflowFrame.schedule}
                          >
                            ${hasPass ? html`<wt-button class="expo" variant="secondary" @click=${() => this.#emit("show-expo")}>${t("expo.open")}</wt-button>` : nothing}
                          </div>
                        </div>`
                      : tabs
                  }
                  <div class="session">
                    ${this.formFactor === "till" ? html`${helpSwitch()}${operatorMenu(menus)}${tillMenu(menus)}` : html`${nameInMore ? nothing : operatorMenu(menus)}${helpSwitch()}${menu(menus, nameInMore)}`}
                  </div>
                </header>
              `
        }
        ${!this.#barless() ? transferStatus(this) : nothing}
        ${this.#barless() ? nothing : html`<slot name="notices"></slot>`}
        <div class="region" ?data-bar-below=${bottomFloor || counterFooter || startingFooter}>
          <main class="body" ?inert=${hasDrill} @floor-footer-update=${() => this.requestUpdate()}>
            <slot @slotchange=${() => this.requestUpdate()}></slot>
          </main>
          <div class="drill" ?hidden=${!hasDrill}>
            <slot name="drill" @slotchange=${() => this.requestUpdate()}></slot>
          </div>
        </div>
        ${
          bottomFloor || counterFooter
            ? floorControls(
                this,
                bottomFloor ?? undefined,
                html`${barSession ? html`${this.operatorName ? operatorName(this) : nothing}${helpSwitch()}` : nothing}
                ${floorMenu(menus, barSession)}`,
                this.#clock.now,
                (event, detail) => this.#emit(event, detail),
                wideFloor ? floorShortcuts : nothing,
              )
            : drillFooter
              ? drillControls(
                  floorMenu(menus),
                  findBillShortcuts ? this.#primaryTabs([], undefined, false, "") : nothing,
                )
              : startingFooter
                ? startingFloorControls(tillMenu(menus))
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
