import { LitElement, type PropertyValues, type TemplateResult, html, nothing } from "lit";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-switch.js";
import { customElement, property, queryAssignedElements, state } from "lit/decorators.js";
import { TickingClock, ThemeChoiceController, VenueLogoController, baseStyles } from "@waitron/ui";
// `baseStyles` pulls `@waitron/ui`'s module graph, which registers `wt-button` as a side effect.
import { t } from "../i18n/t.js";
import type { TillFloorScreen } from "../screens/till-floor-screen.js";
import {
  drillControls,
  floorBarTable,
  floorControls,
  pageFromCounter,
  floorMoreRow,
  measureFloorControls,
  type CounterFloorContext,
  type FloorKitchenRow,
} from "./floor-bar.js";
import { floorBarStyles } from "./floor-bar-styles.js";
import { floorClockStyles } from "./floor-clock-controls.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { MediaQueryController } from "@waitron/ui";
import { PressBuzzController } from "../press-buzz-choice.js";
import { HelpIdleController } from "../state/help-idle.js";
import type { FormFactor } from "../layout.js";
import type { BuiltInScreen } from "../built-in-screens.js";
import type { TillClockState } from "../api/attendance-api.js";
import type { ManagerPinStaff } from "../api/device-session-api.js";
import type { BarTable } from "../state/bar-tables.js";
import "@waitron/ui/src/components/wt-language-chooser.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-count-badge.js";
import "@waitron/ui/src/components/wt-help-switch.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-venue-logo.js";
import "@waitron/ui/src/components/wt-powered-by.js";
import { PHONE_WIDTH, POS_WIDE, chooserStyles } from "./chooser-styles.js";
import {
  brandMark,
  chooser,
  counterLogo,
  floorMenu,
  helpSwitch,
  operatorName,
  transferStatus,
  type ShellMenus,
} from "./till-shell-menus.js";
import { tillShellStyles } from "./till-shell-styles.js";
import { edgeHidesHeader, markCounterRise, markOrderEdge, shellEdgeStyles } from "./shell-edge.js";
import { edgeFadeStyles, markOverflow, oncePerFrame } from "./edge-fade.js";
import { themeChooser } from "./theme-chooser.js";
import "./guide-sheet.js";
import { WaiterFloatReader, type WaiterFloatMenuOptions } from "./till-waiter-float-menu.js";
import type { ManagerPinOptions } from "./till-manager-pin.js";
import { aboutHeading, readLegalAbout } from "../legal-about.js";
import type { LegalAbout } from "@waitron/shared";
import { signedInAccountStyles, type SignedInAccount } from "./till-signed-in-account.js";

/** The table buttons' fade spans this many `--wt-space-6`, as `wt-tabs`'s does. */
const FADE_SPACES = 2;

export type ShellAffordance = "station" | "expo" | "schedule" | "find-bill";

/**
 * Presentational: `till-app` owns data, active screen state and the drill-in stack; the shell only emits
 * intent; the one read it makes itself is About Waitron's `/legal/about`, from the page's own server.
 * While the `drill` slot has assigned nodes the body is `inert`, so nothing behind the overlay is
 * focusable or clickable.
 */
@customElement("till-shell")
export class TillShell extends LitElement {
  @property({ attribute: false }) managerPin?: ManagerPinOptions;
  @state() private managerPinSelection?: { person: ManagerPinStaff; session: number };

  readonly chooseManagerPin = (person: ManagerPinStaff): void => {
    const options = this.managerPin;
    if (options === undefined) return;
    const open = () => {
      if (this.isConnected && this.managerPin?.session === options.session)
        this.managerPinSelection = { person, session: options.session };
    };
    if (options.prepare) options.prepare(open);
    else open();
  };

  constructor() {
    super();
    new LocaleChangeController(this);
    new ThemeChoiceController(this);
    new PressBuzzController(this);
    // A kitchen screen never waits at the lock screen, so help and a sheet left open go after two
    // idle minutes.
    new HelpIdleController(this, {
      applies: () => this.kitchenDeviceHeader || this.#drawsCorner(),
      held: () => this.guideHref !== "",
      onIdle: () => void this.#hideGuide(),
    });
    this.addEventListener("wt-logo-load", () => void this.#measureCounterLogo());
    this.addEventListener("wt-logo-error", () => void this.#measureCounterLogo());
    this.addEventListener("wt-guide-open", (event) =>
      this.#onGuideOpen(event as CustomEvent<{ href: string }>),
    );
    this.addEventListener("kitchen-about", (event) =>
      this.#openAbout((event as CustomEvent<{ opener: HTMLElement }>).detail.opener),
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
    shellEdgeStyles,
    signedInAccountStyles,
  ];

  @property() formFactor: FormFactor = "till";
  @property() activeScreen?: BuiltInScreen;
  @property({ type: Boolean }) starting = false;
  @property({ type: Boolean }) openingZones = false;
  @property({ attribute: false }) counterZones: readonly { id: string; name: string }[] = [];
  @property() selectedCounterZoneId = "";
  @property({ type: Boolean }) showCounter = true;
  @property({ attribute: false }) counterFloorContext?: CounterFloorContext;
  @property({ attribute: false }) floorKitchenRows: readonly FloorKitchenRow[] = [];
  @property({ attribute: false }) allowedZoneCount?: number;
  @property({ attribute: false }) floorKitchenOpen = false;
  @property({ attribute: false }) drillMenu = false;
  /** The drill's screen has its own top bar: the drill box reaches the window's top and sides and
   * sets `--wt-screen-edge` for the screen to pad its content back by. */
  @property({ attribute: false }) drillEdge = false;
  @property() operatorName = "";
  @property({ attribute: false }) dashboardHref?: string;
  @property({ attribute: false }) ownAccount?: SignedInAccount;
  @state() private pinAccount?: SignedInAccount;

  #closePin = async (): Promise<void> => {
    const account = this.pinAccount;
    this.pinAccount = undefined;
    await this.updateComplete;
    if (!this.isConnected || account?.session !== this.ownAccount?.session) return;
    const layers = this.renderRoot
      .querySelector("wt-row-actions.floor-menu")
      ?.querySelector("till-floor-menu-layers");
    await layers?.openLayer("you");
    const panel = layers?.querySelector("till-signed-in-account");
    await panel?.updateComplete;
    const row = panel?.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
      'wt-menu-row[data-account-setting="pin"]',
    );
    await row?.updateComplete;
    row?.shadowRoot?.querySelector("button")?.focus();
  };
  /** Names the venue's logo for a screen reader. */
  @property() legalName = "";
  readonly #clock = new TickingClock(this, undefined, () => {
    if (this.#floorControls === undefined) return false;
    if (this.clockAvailable && this.clockState !== null && this.clockState.state !== "out")
      return true;
    const counters =
      this.counterFloorContext?.counters ??
      this.querySelector<TillFloorScreen>(":scope > till-floor-screen")?.counterCards;
    return counters?.some(({ timedPreparing }) => timedPreparing?.length) ?? false;
  });

  @property({ attribute: false }) clockState: TillClockState | null = null;
  @property({ type: Boolean }) clockAvailable = false;
  @property({ type: Boolean }) hoursBusy = false;
  /** Open Check your times questions, counted on the name and My hours. */
  @property({ type: Number }) checkTimesCount = 0;
  @property({ attribute: false }) hoursApprovalCount?: number;
  @property({ type: Boolean }) floorApprovalPending = false;
  @property({ type: Boolean }) clockBusy = false;
  @property() clockError = "";
  @property({ attribute: false }) transferCount?: number;
  @property({ type: Boolean }) transferAvailable = false;
  @property({ attribute: false }) floorTransferActionable?: boolean;
  @property({ attribute: false }) affordances: ShellAffordance[] = [];
  @property({ attribute: false }) barTables: readonly BarTable[] = [];
  @property({ attribute: false }) tableShortcutsDisabled = false;
  @property({ attribute: false }) loadLocales?: () => Promise<{ code: string; label: string }[]>;
  /** Suppresses the whole operator `<header>`: a kitchen display shows its board, no operator
   * chrome (owner decision 2026-09-04). */
  @property({ type: Boolean }) kiosk = false;
  @property({ type: Boolean }) kitchenDeviceHeader = false;
  @property({ type: Boolean }) canSwitchProfile = false;
  @property() floorProfileName = "";
  @property({ type: Boolean }) canCloseDrawer = false;
  @property({ attribute: false }) modeBadge?: { label: string; content: TemplateResult };
  readonly floatReader = new WaiterFloatReader(this);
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
    if (this.hasUpdated) this.#observe();
  }

  override disconnectedCallback(): void {
    this.floatReader.close();
    super.disconnectedCallback();
    this.#phoneWidth?.removeEventListener("change", this.#onPhoneWidth);
    this.#phoneWidth = undefined;
    this.#observer?.disconnect();
    this.#observer = undefined;
    if (this.#floorControls) this.#emit("floor-controls-resized", 0);
    this.#floorControls = undefined;
    this.#stripObserver?.disconnect();
    this.#stripObserver = undefined;
    this.#watchedStrip = undefined;
    this.#watchedTable = undefined;
    this.#overflowFrame.cancel();
  }

  @state() private counterLogoRoom = false;
  readonly #venueLogo = new VenueLogoController(this);
  #revealedBar?: string;
  #observer?: ResizeObserver;
  #stripObserver?: ResizeObserver;
  readonly #overflowFrame = oncePerFrame(() => this.#markOverflow());
  #watchedStrip?: Element;
  #watchedTable?: Element;

  override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    this.floatReader.update(this.waiterFloat);
    markOrderEdge(this, this.drillNodes ?? [], this.drillEdge);
  }

  override updated(changed: PropertyValues): void {
    super.updated(changed);
    this.#observe();
    markCounterRise(this);
    void this.#measureCounterLogo();
    if (changed.has("barTables")) {
      void this.#revealSelectedTable();
      this.#overflowFrame.schedule();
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
    await this.updateComplete;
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
    const selected = strip.querySelector('[aria-current="true"]');
    const room = selected
      ? strip.getBoundingClientRect().width - selected.getBoundingClientRect().width
      : Infinity;
    const fade = Math.max(0, Math.min(full, room / 2));
    strip.style.setProperty("--fade-width", `${fade}px`);
    return fade;
  }

  #markOverflow(): void {
    for (const strip of this.renderRoot.querySelectorAll<HTMLElement>(".bar-tables.edge-fade"))
      markOverflow(strip);
  }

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
        }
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
    this.#observeStrip();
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
    const table = strip?.querySelector('[aria-current="true"]') ?? undefined;
    if (table !== this.#watchedTable) {
      if (this.#watchedTable) this.#stripObserver.unobserve(this.#watchedTable);
      if (table) this.#stripObserver.observe(table, { box: "border-box" });
      this.#watchedTable = table;
    }
  }

  async #measureCounterLogo(): Promise<void> {
    const logo = this.renderRoot.querySelector<HTMLElementTagNameMap["wt-venue-logo"]>(
      ".head > wt-venue-logo.counter-logo",
    );
    await logo?.updateComplete;
    if (!this.isConnected || (logo !== null && !logo.isConnected)) return;
    this.counterLogoRoom = (logo?.getBoundingClientRect().width ?? 0) > 0;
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
    return this.#barless() && !this.kitchenDeviceHeader && this.loadLocales !== undefined;
  }

  #tableShortcuts(tables: readonly BarTable[]): TemplateResult | typeof nothing {
    if (tables.length === 0) return nothing;
    return html`<nav class="table-shortcuts" aria-label=${t("floor.table_shortcuts")}>
      <div class="bar-tables edge-fade" @scroll=${this.#overflowFrame.schedule}>
        ${tables.map((table) => floorBarTable(table, () => this.#emit("open-bar-table", { tableId: table.tableId, held: table.held }), this.tableShortcutsDisabled))}
      </div>
    </nav>`;
  }

  override render(): TemplateResult {
    const pin = this.pinAccount;
    const menus: ShellMenus = {
      shell: this,
      emit: (type, detail) => this.#emit(type, detail),
      aboutOption: () =>
        floorMoreRow(
          t("about.title"),
          (event) => {
            this.#openAbout((event.currentTarget as HTMLElement).closest("wt-row-actions")!);
          },
          { className: "about" },
        ),
      logo: this.#venueLogo.state,
      openPin: () => {
        const account = this.ownAccount;
        account?.confirmPinChange(() => {
          if (this.isConnected && this.ownAccount?.session === account.session)
            this.pinAccount = account;
        });
      },
    };
    const hasDrill = this.floorKitchenOpen || this.drillNodes?.length > 0;
    const floor = this.querySelector<TillFloorScreen>(":scope > till-floor-screen");
    const orderHasHome = this.querySelector<HTMLElementTagNameMap["till-counter-screen"]>(
      ":scope > till-counter-screen[data-live-ticket]",
    )?.counterFloor;
    const showFooter = !hasDrill && !this.#barless() && !orderHasHome;
    const drillFooter = hasDrill && this.drillMenu && !this.#barless();
    const bottomFloor = showFooter ? floor : null;
    const counterFooter =
      showFooter &&
      this.activeScreen === "counter" &&
      (this.counterZones.length > 0 || this.floorKitchenRows.length > 0);
    const fallbackFooter = showFooter && !bottomFloor && !counterFooter && !edgeHidesHeader(this);
    if (floor) {
      floor.useFloorFooter = !this.#barless();
      floor.wideFloor = !this.isNarrowFloor;
      floor.openCounterFromCard = this.openFloorCounter;
    }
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
    const barSession = wideFloor || counterSession || (fallbackFooter && !this.isNarrowFloor);
    const brand =
      counterFooter && till
        ? counterLogo(this.#venueLogo.state, this.legalName, this.counterLogoRoom)
        : !till && fallbackFooter && !this.phone && !this.starting
          ? brandMark(this.#venueLogo.state, this.legalName)
          : nothing;
    const floorShortcuts = this.#tableShortcuts(shortcuts);
    const { managerPin, managerPinSelection } = this;
    return html`
      <div class="shell" ?data-fallback-controls=${fallbackFooter}>
        ${
          brand !== nothing || (!wideFloor && floorShortcuts !== nothing)
            ? html`<header class="head" ?data-logo-header=${till}>
                ${brand} ${wideFloor ? nothing : floorShortcuts}
              </header>`
            : nothing
        }
        ${
          this.#drawsCorner()
            ? html`<div class="language-corner">
                ${this.canChooseDevice ? html`<div class="switch-row"><wt-button data-switch-device variant="secondary" @click=${() => this.#emit("switch-device")}>${t("device.switch")}</wt-button></div>` : nothing}
                ${helpSwitch()}${this.#aboutCorner()}${themeChooser()}${chooser(this)}
              </div>`
            : nothing
        }
        ${!this.#barless() ? transferStatus(this) : nothing}
        ${this.#barless() ? nothing : html`<slot name="notices"></slot>`}
        <div class="region" ?data-bar-below=${bottomFloor || counterFooter || fallbackFooter}>
          <main
            class="body"
            ?inert=${hasDrill}
            @floor-footer-update=${() => this.requestUpdate()}
            @counter-ticket-change=${() => this.requestUpdate()}
            @zone-page=${(event: CustomEvent<{ direction: -1 | 1 }>) => {
              if (
                pageFromCounter(this, event.detail.direction, (type, detail) =>
                  this.#emit(type, detail),
                )
              )
                event.preventDefault();
            }}
          >
            <slot @slotchange=${() => this.requestUpdate()}></slot>
          </main>
          <div class="drill" ?hidden=${!hasDrill}>
            <slot name="drill" @slotchange=${() => this.requestUpdate()}></slot>
          </div>
        </div>
        ${
          bottomFloor || counterFooter || fallbackFooter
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
                  findBillShortcuts ? this.#tableShortcuts(this.barTables) : nothing,
                )
              : nothing
        }
      </div>
      ${
        pin !== undefined && pin.session === this.ownAccount?.session
          ? html`<till-own-account-editor
              signedIn
              .api=${pin.api}
              .view=${"pin"}
              .done=${this.#closePin}
              .pinChanged=${pin.pinChanged}
            ></till-own-account-editor>`
          : nothing
      }
      ${
        managerPin && managerPinSelection?.session === managerPin.session
          ? html`<till-manager-pin
              .api=${managerPin.api}
              .person=${managerPinSelection.person}
              .manager=${this.operatorName}
              .finish=${(saved: boolean) => {
                this.managerPinSelection = undefined;
                managerPin.finish?.(saved);
              }}
            ></till-manager-pin>`
          : nothing
      }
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
