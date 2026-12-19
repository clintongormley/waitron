import { LitElement, type PropertyValues, type TemplateResult, html, nothing } from "lit";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-switch.js";
import { customElement, property, queryAssignedElements, state } from "lit/decorators.js";
import { TickingClock, ThemeChoiceController, VenueLogoController, baseStyles } from "@waitron/ui";
// `baseStyles` pulls `@waitron/ui`'s module graph, which registers `wt-button` as a side effect.
import { t } from "../i18n/t.js";
import type { TillFloorScreen } from "../screens/till-floor-screen.js";
import {
  navigationBar,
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
import { themeChooser } from "./theme-chooser.js";
import "./guide-sheet.js";
import { WaiterFloatReader, type WaiterFloatMenuOptions } from "./till-waiter-float-menu.js";
import type { ManagerPinOptions } from "./till-manager-pin.js";
import { aboutHeading, readLegalAbout } from "../legal-about.js";
import type { LegalAbout } from "@waitron/shared";
import { signedInAccountStyles, type SignedInAccount } from "./till-signed-in-account.js";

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
  @property({ attribute: false }) orderStart?: {
    settings: TemplateResult;
    counters?: TemplateResult;
  };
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
  @state() clockMessageClosed = false;
  @property({ attribute: false }) transferCount?: number;
  @property({ type: Boolean }) transferAvailable = false;
  @property({ attribute: false }) floorTransferActionable?: boolean;
  @property({ attribute: false }) affordances: ShellAffordance[] = [];
  @property({ attribute: false }) loadLocales?: () => Promise<{ code: string; label: string }[]>;
  /** Suppresses the whole operator `<header>`: a kitchen display shows its board, no operator
   * chrome (owner decision 2026-09-04). */
  @property({ type: Boolean }) kiosk = false;
  @property({ type: Boolean }) kitchenDeviceHeader = false;
  @property({ type: Boolean }) canSwitchProfile = false;
  @property() floorProfileName = "";
  @property({ type: Boolean }) canCloseDrawer = false;
  @property() modeLabel = "";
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
  }

  @state() private counterLogoRoom = false;
  readonly #venueLogo = new VenueLogoController(this);
  #observer?: ResizeObserver;

  override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (changed.has("clockError") || (changed.has("clockBusy") && this.clockBusy))
      this.clockMessageClosed = false;
    this.floatReader.update(this.waiterFloat);
    markOrderEdge(this, this.drillNodes ?? [], this.drillEdge);
  }

  override updated(changed: PropertyValues): void {
    super.updated(changed);
    this.#observe();
    markCounterRise(this);
    void this.#measureCounterLogo();
  }

  #observe(): void {
    if (!this.isConnected) return;
    if (this.#observer === undefined) {
      this.#observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          if (entry.target !== this) {
            if (entry.target !== this.#floorControls) continue;
            const height = measureFloorControls(this.#floorControls);
            this.style.setProperty("--wt-floor-controls-height", `${height}px`);
            this.#emit("floor-controls-resized", height);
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
      else {
        this.style.removeProperty("--wt-floor-controls-height");
        this.#emit("floor-controls-resized", 0);
      }
      this.#floorControls = controls;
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

  openOrderMenu(): void {
    const order = this.drillNodes.length
      ? this.querySelector<HTMLElementTagNameMap["till-table-order-screen"]>(
          ':scope > till-table-order-screen[slot="drill"]',
        )
      : this.querySelector<
          HTMLElementTagNameMap["till-table-order-screen" | "till-counter-screen"]
        >(
          ":scope > till-table-order-screen, :scope > till-counter-screen:is([data-live-ticket], [data-counter-floor])",
        );
    if (order) return order.openOrderMenu();
    if (!this.showCounter) return;
    const zone =
      this.counterZones.find(({ id }) => id === this.selectedCounterZoneId) ?? this.counterZones[0];
    if (zone) this.#emit("start-counter-menu", { zoneId: zone.id });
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
    const orderBar =
      !this.#barless() &&
      (hasDrill
        ? this.drillNodes.some((node) => node.matches("till-table-order-screen"))
        : !!this.querySelector(
            ":scope > till-table-order-screen, :scope > till-counter-screen[data-live-ticket]",
          ));
    const showFooter = !hasDrill && !this.#barless();
    const drillFooter = hasDrill && this.drillMenu && !this.#barless();
    const bottomFloor = showFooter ? floor : null;
    const counterFooter =
      showFooter &&
      this.activeScreen === "counter" &&
      (this.counterZones.length > 0 || this.floorKitchenRows.length > 0);
    const fallbackFooter = showFooter && !bottomFloor && !counterFooter && !edgeHidesHeader(this);
    if (floor) {
      floor.kitchenDisabled = this.starting || this.openingZones;
      floor.kitchenRows = hasDrill ? [] : this.floorKitchenRows;
      floor.useFloorFooter = !this.#barless();
      floor.wideFloor = !this.isNarrowFloor;
      floor.openCounterFromCard = this.openFloorCounter;
    }
    const till = this.formFactor === "till";
    const counterSession = counterFooter && till && !this.phone && this.operatorName !== "";
    const wideFloor = bottomFloor !== null && !this.isNarrowFloor;
    const barSession = wideFloor || counterSession || (fallbackFooter && !this.isNarrowFloor);
    const brand =
      counterFooter && till
        ? counterLogo(this.#venueLogo.state, this.legalName, this.counterLogoRoom)
        : !till && fallbackFooter && !this.phone && !this.starting
          ? brandMark(this.#venueLogo.state, this.legalName)
          : nothing;
    const { managerPin, managerPinSelection } = this;
    return html`
      <div class="shell" ?data-fallback-controls=${fallbackFooter}>
        ${
          brand !== nothing
            ? html`<header class="head" ?data-logo-header=${till}>${brand}</header>`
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
        <div
          class="region"
          ?data-bar-below=${orderBar || bottomFloor || counterFooter || fallbackFooter}
        >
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
          orderBar || drillFooter
            ? html`<div class="floor-controls" ?data-drill-controls=${hasDrill}>
                ${navigationBar(this, orderBar, floorMenu(menus), menus.emit, this.operatorName ? operatorName(this) : nothing)}
              </div>`
            : bottomFloor || counterFooter || fallbackFooter
              ? floorControls(
                  this,
                  bottomFloor ?? undefined,
                  floorMenu(menus, bottomFloor),
                  barSession && this.operatorName ? operatorName(this) : nothing,
                  this.#clock.now,
                  (event, detail) => this.#emit(event, detail),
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
