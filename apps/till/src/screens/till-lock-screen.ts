import {
  LitElement,
  css,
  html,
  nothing,
  unsafeCSS,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { MIN_PIN_LENGTH } from "@waitron/shared";
import {
  ThemeChoiceController,
  VenueLogoController,
  baseStyles,
  reportVenueLogoFailure,
  reportVenueLogoLoaded,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-language-chooser.js";
import "@waitron/ui/src/components/wt-icon-button.js";
import "@waitron/ui/src/components/wt-powered-by.js";
import "@waitron/ui/src/components/wt-stop-screen.js";
import "@waitron/ui/src/components/wt-venue-logo.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { CountdownController } from "../state/countdown-controller.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  failedTillRead,
  watchFirstRead,
  startFirstRead,
  type FirstReadView,
} from "../state/first-read.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import type { StringKey } from "../i18n/strings.js";
import "../widgets/numeric-pad.js";
import { pinDots, pinDotsStyles } from "../widgets/pin-dots.js";
import { chooserStyles, PHONE_WIDTH } from "../widgets/chooser-styles.js";
import { listReadShapes } from "@waitron/ui/src/first-read-notice.js";
import { firstReadNotice, firstReadNoticeStyles } from "../widgets/first-read-notice.js";
import { themeChooser } from "../widgets/theme-chooser.js";
import "../widgets/about-button.js";
import "../widgets/main-server-strip.js";
import { trackDialog } from "../widgets/track-dialog.js";
import { noticeLine, noticeLineStyles } from "../widgets/notice-strip.js";
import {
  serverConnectionNotice,
  serverConnectionNoticeStyles,
  floatingServerNotice,
} from "../widgets/server-connection-notice.js";
import type { TillApi } from "../api/client.js";
import type { SalesWait } from "../api/server-router.js";
import type { SessionResult, StaffMember, StaffNotice } from "../api/device-session-api.js";
import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import { queuedLiveRefresh } from "../state/live-gate.js";
import {
  loadingRoster,
  operatorRoster,
  someoneElseButton,
  visitPicker,
  visitPickerStyles,
} from "./till-account-visit-picker.js";
import { visitPanelStyles, type AccountVisitor } from "./till-account-visit-screen.js";
import * as pageSignIn from "../state/page-sign-in.js";

/** Keyed by deviceId so two enrolled browsers at one venue remember their last operator independently. */
const lastOperatorKey = (deviceId: string): string => `waitron.lastOperator.${deviceId}`;

export interface LoggedInDetail extends SessionResult {
  displayName: string;
}

/** Account-specific causes stay private at sign-in. */
function loginErrorKey(code: string): StringKey | "storage.disk_full" {
  if (code === "storage.disk_full") return code;
  if (code === "pin.invalid") return "pin.invalid";
  return "login.error";
}

/**
 * The staff-picker + PIN login screen. The `till-numeric-pad` runs in `mode="pin"`, so the entered
 * string is captured raw and leading zeros survive — a PIN like `"0123"` round-trips.
 */
@customElement("till-lock-screen")
export class TillLockScreen extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
    new ThemeChoiceController(this);
  }

  static override styles = [
    baseStyles,
    chooserStyles,
    noticeLineStyles,
    firstReadNoticeStyles,
    serverConnectionNoticeStyles,
    visitPickerStyles,
    visitPanelStyles,
    pinDotsStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        --pin-key-row-at-layout-height: var(--wt-till-keypad-row-height);
      }

      /* Cap the login form and centre it — a wide till never stretches the roster or pad edge to edge. */
      .screen {
        inline-size: 100%;
        max-width: var(--wt-till-form-column-width);
        margin-inline: auto;
      }

      @media ${unsafeCSS(PHONE_WIDTH)} {
        .pin-screen {
          min-block-size: 0;
        }

        /* The notice has the loose space. The pad can give up room after that space runs out. */
        .pin-screen .pad-wrap {
          --pin-key-min: max(
            calc(var(--wt-tap-min) + var(--wt-space-1)),
            calc(var(--pin-key-row-at-layout-height) - var(--wt-till-page-bottom, 0px))
          );
          flex: 0 1 calc(4 * var(--pin-key-row-at-layout-height) + 3 * var(--wt-space-2));
          min-block-size: calc(4 * var(--pin-key-min) + 3 * var(--wt-space-2));
          container-type: size;
        }

        .pin-screen .pad-wrap > till-numeric-pad {
          --wt-till-keypad-row-height: calc((100cqb - 3 * var(--wt-space-2)) / 4);
        }

        .pin-screen .switch-place {
          padding-block-start: max(
            var(--wt-space-3),
            calc(var(--wt-space-6) - var(--wt-till-page-bottom, 0px) / 8)
          );
        }

        /* The page pads a phone less than the till keeps its text from the edge. */
        .language-corner,
        .screen {
          inline-size: auto;
          margin-inline: calc(var(--wt-space-4) - var(--wt-page-padding, 0px));
        }
      }

      /* Both full-screen steps fill the window, so the device choice sits in one place on each. */
      .pin-screen,
      .chooser-screen {
        display: flex;
        flex: 1;
        flex-direction: column;
      }

      /* A live notice scrolls within its own space so it cannot move keys under a finger. */
      .pin-notices {
        flex: 1;
        min-block-size: var(--wt-tap-min);
        overflow: auto;
        contain: size;
      }

      ${floatingServerNotice("wt-banner[data-server-notice]")}

      /* Under Choose your name the panel overlaps only the card's top edge, whatever its words wrap
         to, and the card's grey shapes start below it. */
      .heading + wt-banner[data-server-notice] {
        block-size: auto;
        margin-block-end: calc(-1 * var(--wt-space-5));
      }

      .heading + wt-banner[data-server-notice] + .first-content-read .read-list-shapes {
        padding-block-start: calc(var(--wt-space-4) + var(--wt-space-5));
      }

      .switch-place {
        margin-block-start: auto;
        padding-block-start: var(--wt-space-6);
      }

      .pin-notices > :first-child {
        margin-block-start: 0;
      }

      .pin-notices:focus-visible {
        outline-offset: calc(-2 * var(--wt-focus-offset));
      }

      .logo-place {
        display: flex;
        justify-content: center;
        margin-block-end: var(--wt-space-4);
      }

      .logo-place:has(> wt-venue-logo[failed]) {
        margin-block-end: 0;
      }

      .powered-by {
        margin-block-start: var(--wt-space-4);
      }

      .heading {
        margin: 0 0 var(--wt-space-4);
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }

      .status {
        margin: 0;
        color: var(--wt-color-text-muted);
      }

      .pin-status {
        block-size: var(--wt-till-pin-status-height);
        flex: none;
        margin-block-end: var(--wt-space-3);
        line-height: 1.35;
        color: var(--wt-color-text-muted);
      }

      .pin-status .error {
        color: var(--wt-color-danger);
      }

      .pin-screen .pin-heading {
        overflow-wrap: anywhere;
        text-align: center;
        margin-block-end: var(--wt-space-3);
      }

      .pin-screen .pin-status {
        text-align: center;
        margin-block-end: 0;
      }

      .clock {
        margin-top: var(--wt-space-4);
      }

      wt-stop-screen > wt-banner {
        text-wrap: balance;
      }

      .box-check {
        display: grid;
        grid-template-columns: minmax(0, max-content) auto;
        align-items: center;
        gap: var(--wt-space-2);
        max-inline-size: 100%;
        margin-block-start: var(--wt-space-4);
        font-variant-numeric: tabular-nums;
        text-align: end;
      }

      .box-check > span,
      .box-check::before {
        grid-area: 1 / 1;
      }

      .box-check::before {
        /* The retry tops out at 30 seconds. Reserve two digits so the button stays in place. */
        content: attr(data-width-text);
        visibility: hidden;
      }

      .box-check wt-icon-button {
        grid-area: 1 / 2;
        color: inherit;
      }

      .box-check wt-icon-button::part(button) {
        --wt-font-size-md: var(--wt-font-size-xl);
        border-radius: var(--wt-radius-full);
        border-color: currentColor;
        background: transparent;
        color: inherit;
      }

      .box-check wt-icon-button::part(button):focus-visible {
        outline-color: currentColor;
      }

      till-main-server-strip .servers {
        width: 100%;
        max-width: var(--wt-till-form-column-width);
        margin: 0;
      }

      /* The strip's own panel-button rules cannot reach this slotted button; these match them. */
      till-main-server-strip .servers wt-button {
        width: 100%;
        margin-left: 0;
      }

      till-main-server-strip wt-button::part(button) {
        background: var(--wt-color-on-danger);
        color: var(--wt-color-danger);
        border-color: var(--wt-color-on-danger);
      }

      till-main-server-strip wt-button::part(button):hover:not(:disabled) {
        border-color: var(--wt-color-danger);
      }

      .roster {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(var(--wt-till-roster-card-min-width), 1fr));
        gap: var(--wt-space-2);
      }

      .chooser-screen .roster {
        grid-auto-rows: minmax(var(--wt-till-keypad-row-height), auto);
      }

      .actions .cancel::part(button) {
        overflow-wrap: anywhere;
      }

      .status.error {
        margin: 0 0 var(--wt-space-3);
        padding: var(--wt-space-2) var(--wt-space-3);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-danger);
        color: var(--wt-color-on-danger);
        font-weight: var(--wt-font-weight-bold);
      }

      .actions {
        display: flex;
        gap: var(--wt-space-2);
        margin-top: var(--wt-space-3);
      }

      .actions wt-button {
        flex: 1;
        min-inline-size: 0;
      }

      /* Half a phone row wraps a long "Not {name}?" onto lines that push Log in off the screen. */
      @media ${unsafeCSS(PHONE_WIDTH)} {
        .actions .submit {
          flex: none;
        }
      }

      .pin-screen .actions wt-button::part(button) {
        block-size: 100%;
      }
    `,
  ];

  /** The HTTP face of the till. Set before the element connects (its lifecycle fetches the roster). */
  @property({ attribute: false }) api!: TillApi;

  /** What a sign-in waits for before it asks the server for a session; it never rejects. */
  @property({ attribute: false }) untilSignedOut: () => Promise<void> | undefined = () => undefined;

  @property({ attribute: false }) live?: TillLiveConnection;

  @property({ type: Boolean }) kitchenLoading = false;
  @property({ type: Boolean }) kitchenUnavailable = false;

  @property() deviceName?: string;

  /** Names the venue's logo for a screen reader. */
  @property() legalName = "";

  /** Absent → no remembered operator, read or written: there is nowhere venue-stable to keep one. */
  @property() deviceId?: string;

  @property({ type: Boolean }) canChooseDevice = false;

  @property({ type: Boolean }) serverWaiting = false;
  @property({ attribute: false }) salesWait?: SalesWait;
  @property({ type: Boolean }) noBoxAnswering = false;
  /** The till's own start read failed; while no box answers, the screen names that cause instead. */
  @property({ type: Boolean }) bootFailed = false;

  @property({ type: Boolean }) mainServerSilent = false;
  @property({ attribute: false }) mainSilentSince: number | null = null;
  @property({ attribute: false }) mainLastAnsweredAt: number | null = null;
  @property({ type: Boolean }) spareAnswering = false;
  @property({ type: Boolean }) mainServerRefused = false;
  @property({ type: Boolean }) spareSwitchBusy = false;
  @property({ type: Boolean }) showCloudEmergency = false;
  @property({ type: Boolean }) cloudEmergencyBusy = false;
  @property({ type: Boolean }) cloudEmergencyRefused = false;

  @property({ type: Boolean }) loggedOutByOther = false;
  @property({ type: Boolean }) clockingAvailable = true;
  @property({ attribute: false }) clockNotice?: StaffNotice;
  @property({ attribute: false }) notices: readonly StaffNotice[] = [];
  @property({ attribute: false }) pinFeedback?: "visit.pin_changed" | "manager_pin.saved" | "";

  /** `undefined` while the fetch is in flight. */
  @state() private staff?: StaffMember[];
  /** Its presence is what puts the screen in PIN mode. */
  @state() private selected?: StaffMember;
  @state() private pin = "";
  @state() private errorKey?: StringKey | "storage.disk_full";
  /** Stays set after a successful login: the till keeps this screen up while its first reads wait. */
  @state() private signingIn = false;
  @state() private kitchenRead: FirstReadView = "quiet";
  @state() private finding = false;
  @property() changedOwnPinFor?: string;
  @state() private visitStaff?: StaffMember[];
  @state() private visitSearch = "";
  @state() private staffRead: FirstReadView = "quiet";
  @state() private visitStaffRead: FirstReadView = "quiet";
  @state() private visit?: AccountVisitor;
  #visitApi?: TillApi;

  readonly #venueLogo = new VenueLogoController(this);
  /** A `pin.throttled` back-off. */
  readonly #throttle = new CountdownController(this);
  readonly #boxCheck = new CountdownController(this);
  #connection = 0;
  /** Advanced by Cancel and by leaving the page, so a sign-in still waiting to be sent is dropped. */
  #submission = 0;
  #staffLive?: { stop(): void };
  #initialStaffRead?: Promise<void>;
  #stopKitchenRead?: () => void;
  #cancelVisitRead?: () => void;
  #visitIdle?: pageSignIn.AccountVisitIdle;
  #endingVisit?: Promise<void>;

  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.live?.up) this.#initialStaffRead = this.#loadStaff();
    if (this.hasUpdated) this.#watchKitchenRead();
  }

  #watchKitchenRead(): void {
    this.#stopKitchenRead?.();
    this.#stopKitchenRead = undefined;
    this.kitchenRead = "quiet";
    if (this.kitchenLoading && this.isConnected)
      this.#stopKitchenRead = watchFirstRead((stage) => (this.kitchenRead = stage));
  }

  override willUpdate(changed: PropertyValues): void {
    if (changed.has("kitchenLoading")) this.#watchKitchenRead();
    const salesResumed = changed.get("salesWait") !== undefined && this.salesWait === undefined;
    if ((salesResumed || this.#boxAnswersAgain(changed)) && this.errorKey === "login.load_failed") {
      this.staff = undefined;
      this.errorKey = undefined;
      this.#initialStaffRead = this.#loadStaff();
    }

    if (
      changed.has("salesWait") ||
      changed.has("mainServerSilent") ||
      changed.has("kitchenLoading") ||
      changed.has("kitchenUnavailable")
    ) {
      const deadline = this.#visibleSalesWait()?.nextCheckAt;
      if (deadline === undefined) this.#boxCheck.stop();
      else this.#boxCheck.start((deadline - performance.now()) / 1000);
    }
  }

  #boxAnswersAgain(changed: PropertyValues): boolean {
    return changed.get("noBoxAnswering") === true && !this.noBoxAnswering;
  }

  override updated(changed: PropertyValues): void {
    if (changed.has("deviceId") && this.deviceId && !this.#kitchen()) void this.#resumeVisit();
    if (this.#boxAnswersAgain(changed) && this.bootFailed)
      this.dispatchEvent(new CustomEvent("box-answers-again", { bubbles: true, composed: true }));
    if (changed.has("live")) {
      this.#staffLive?.stop();
      this.#staffLive = undefined;
    }
    if (this.isConnected && this.live && !this.#staffLive)
      this.#staffLive = queuedLiveRefresh(this.live, {
        types: TILL_LIVE_TYPES.signIn!,
        beforeRun: () => this.#initialStaffRead,
        run: () => this.#loadStaff(),
      });
  }

  override disconnectedCallback(): void {
    this.#cancelVisitRead?.();
    this.#stopKitchenRead?.();
    this.#stopKitchenRead = undefined;
    this.#staffLive?.stop();
    this.#staffLive = undefined;
    this.#initialStaffRead = undefined;
    super.disconnectedCallback();
    this.#connection++;
    this.#submission++;
    this.pin = "";
    this.selected = undefined;
    this.staff = undefined;
    this.errorKey = undefined;
    this.signingIn = false;
    this.finding = false;
    this.#visitIdle?.stop();
    this.visit = undefined;
  }

  async #loadStaff(): Promise<void> {
    const initial = this.staff === undefined;
    const connection = this.#connection;
    if (initial) this.staffRead = "quiet";
    const stop =
      initial &&
      watchFirstRead((stage) => {
        if (connection === this.#connection) this.staffRead = stage;
      });
    try {
      const staff = await this.api.listStaff().finally(stop || undefined);
      if (!this.isConnected || connection !== this.#connection) return;
      this.staff = staff;
    } catch {
      if (!this.isConnected || connection !== this.#connection) return;
      if (!initial) return;
      this.staff = [];
      this.errorKey = "login.load_failed";
      return;
    }
    if (initial) this.#preselectRemembered();
  }

  /** The read is wrapped because localStorage can throw in a private window. */
  #preselectRemembered(): void {
    if (this.deviceId === undefined || this.staff === undefined || this.pinFeedback !== undefined)
      return;
    let remembered: string | null = null;
    try {
      remembered = localStorage.getItem(lastOperatorKey(this.deviceId));
    } catch {
      return; // no storage → no default
    }
    if (remembered === null) return;
    const person = this.staff.find((s) => s.personId === remembered);
    if (person !== undefined) this.#select(person);
  }

  #select(person: StaffMember): void {
    this.pinFeedback = undefined;
    this.selected = person;
    this.pin = "";
    this.errorKey = undefined;
  }

  #cancel(): void {
    if (this.finding && this.signingIn) return;
    this.#submission++;
    this.selected = undefined;
    this.pin = "";
    this.errorKey = undefined;
    this.signingIn = false;
    this.#throttle.stop();
  }

  async #findYourself(): Promise<void> {
    this.#cancelVisitRead?.();
    this.finding = true;
    this.pinFeedback = undefined;
    this.visitStaff = undefined;
    this.visitStaffRead = "quiet";
    const { result, cancel } = startFirstRead(
      (signal) => this.api.listVisitStaff(signal),
      (stage) => (this.visitStaffRead = stage),
    );
    this.#cancelVisitRead = cancel;
    try {
      const staff = await result;
      if (this.#cancelVisitRead === cancel) this.visitStaff = staff;
    } catch (error) {
      if (this.finding && this.isConnected && this.#cancelVisitRead === cancel)
        this.visitStaffRead = failedTillRead(error, "login.load_failed");
    }
  }

  async #closeVisitPicker(): Promise<void> {
    this.#cancelVisitRead?.();
    this.finding = false;
    this.visitSearch = "";
    await this.updateComplete;
    this.#button(".someone-else")?.focus();
  }

  #endVisit(pinChanged?: true): void {
    const visit = this.visit;
    if (visit === undefined) return;
    this.#visitIdle?.stop();
    this.visit = undefined;
    this.pinFeedback = pinChanged ? "visit.pin_changed" : undefined;
    pageSignIn.clear(pageSignIn.VISIT_KEY);
    const ending = this.api
      .logout(visit)
      .catch(() => undefined)
      .finally(() => {
        if (this.#endingVisit === ending) this.#endingVisit = undefined;
      });
    this.#endingVisit = ending;
    void this.#closeVisitPicker();
  }

  #showVisit(visit: AccountVisitor, idleBy: number): void {
    this.selected = undefined;
    this.pin = "";
    this.signingIn = false;
    this.#visitApi = this.api.forAccountVisit(visit, () => {
      if (this.visit === visit) this.#endVisit();
    });
    this.visit = visit;
    this.#visitIdle = new pageSignIn.AccountVisitIdle(this.api, visit, () => this.#endVisit());
    this.#visitIdle.arm(idleBy);
  }

  async #resumeVisit(): Promise<void> {
    const connection = this.#connection;
    const submission = this.#submission;
    const restored = await pageSignIn.resumeAccountVisit(this.api);
    if (
      restored &&
      connection === this.#connection &&
      submission === this.#submission &&
      !this.finding
    )
      this.#showVisit(restored.person, restored.idleBy);
  }

  #onPadChange(event: Event): void {
    event.stopPropagation();
    this.pin = (event as CustomEvent<{ value: string }>).detail.value;
    this.errorKey = undefined;
  }

  async #submit(): Promise<void> {
    const person = this.selected;
    if (
      person === undefined ||
      this.pin.length < MIN_PIN_LENGTH ||
      this.#throttle.remaining > 0 ||
      this.signingIn
    )
      return;
    const connection = this.#connection;
    const submission = ++this.#submission;
    const submitted = this.pin;
    const visit = this.finding;
    this.signingIn = true;
    try {
      const signedOut = this.#endingVisit ?? this.untilSignedOut();
      if (signedOut !== undefined) {
        await signedOut;
        if (!this.isConnected || submission !== this.#submission) return;
      }
      const { personId, permissions, locale, dashboardEnrolled } = await (visit
        ? this.api.loginVisit(person.personId, submitted)
        : this.api.login(person.personId, submitted));
      if (!this.isConnected || connection !== this.#connection) return;
      this.pin = "";
      if (visit) {
        this.#showVisit(
          { personId, displayName: person.displayName, locale },
          Date.now() + pageSignIn.VISIT_IDLE_MS,
        );
        return;
      }
      this.#remember(personId);
      this.dispatchEvent(
        new CustomEvent<LoggedInDetail>("logged-in", {
          detail: {
            personId,
            displayName: person.displayName,
            permissions,
            locale,
            dashboardEnrolled,
          },
          bubbles: true,
          composed: true,
        }),
      );
    } catch (error) {
      if (!this.isConnected || connection !== this.#connection || submission !== this.#submission)
        return;
      this.signingIn = false;
      const code = (error as { code?: string }).code ?? "server.internal";
      if (code === "pin.throttled") {
        this.#startThrottle((error as { retryAfterSeconds?: number }).retryAfterSeconds);
        return;
      }
      this.errorKey = loginErrorKey(code);
      this.pin = "";
    }
  }

  /** A private-window throw is swallowed: the memory is a convenience the login does not depend on. */
  #remember(personId: string): void {
    if (this.deviceId === undefined) return;
    try {
      localStorage.setItem(lastOperatorKey(this.deviceId), personId);
    } catch {
      // no storage → the default is simply not remembered
    }
  }

  /** The PIN is kept so entry resumes with what was typed. */
  #startThrottle(retryAfterSeconds: number | undefined): void {
    this.errorKey = undefined;
    this.#throttle.start(
      typeof retryAfterSeconds === "number" && retryAfterSeconds > 0 ? retryAfterSeconds : 1,
    );
  }

  #switchDevice(): void {
    this.dispatchEvent(new CustomEvent("switch-device", { bubbles: true, composed: true }));
  }

  override render() {
    if (this.visit)
      return html`<till-account-visit
        class="visit-edge"
        .person=${this.visit}
        .api=${this.#visitApi!}
        .clockingAvailable=${this.clockingAvailable}
        .done=${(pinChanged?: true) => this.#endVisit(pinChanged)}
        @pointerdown=${() => this.#visitIdle?.touch()}
        @keydown=${() => this.#visitIdle?.touch()}
        @wt-change=${() => this.#visitIdle?.touch()}
      ></till-account-visit>`;
    if (this.mainServerSilent) return this.#renderMainServer();
    const salesWait = this.#visibleSalesWait();
    if (salesWait !== undefined) return this.#renderSalesWait(salesWait);
    if (this.finding && !this.selected && !this.#kitchen())
      return visitPicker({
        staff: this.visitStaff,
        read: this.visitStaffRead,
        query: this.visitSearch,
        search: (value) => (this.visitSearch = value),
        choose: (person) => this.#select(person),
        back: () => void this.#closeVisitPicker(),
        retry: () => void this.#findYourself(),
      });
    const pinScreen = this.selected !== undefined && !this.#kitchen();
    const noBox = this.#noBoxCausedFailure()
      ? serverConnectionNotice(true, undefined, {
          label: "server.try_again",
          run: this.#checkAgain,
        })
      : nothing;
    const list = !this.#kitchen() && this.selected === undefined;
    return html`
      <div class="language-corner">
        <till-about-button></till-about-button>
        ${themeChooser()}
        <wt-language-chooser
          active=${currentLocale()}
          .loadLocales=${() => this.api.getLocales().then((r) => r.locales)}
        ></wt-language-chooser>
      </div>
      <div
        class=${pinScreen ? "screen pin-screen" : "screen chooser-screen"}
        ?data-paired-till=${list && this.deviceId !== undefined}
      >
        ${this.#renderLogo()} ${list || this.kitchenUnavailable ? nothing : noBox}
        ${
          this.kitchenUnavailable
            ? firstReadNotice(
                this.noBoxAnswering ? "box-unreachable" : { failed: "login.kitchen_unavailable" },
                () => this.dispatchEvent(new Event("kitchen-retry")),
                true,
              )
            : this.kitchenLoading
              ? html`<div class="first-content-read">${firstReadNotice(this.kitchenRead)}</div>`
              : this.selected
                ? this.#renderPin(this.selected)
                : this.#renderList(noBox)
        }
        ${pinScreen ? nothing : this.#renderNotices()}
        ${
          this.canChooseDevice
            ? html`<div class="switch-place">
                <wt-button
                  data-switch-device
                  variant="secondary"
                  @click=${() => this.#switchDevice()}
                >
                  ${t("device.switch")}
                </wt-button>
              </div>`
            : nothing
        }
        ${this.#renderPoweredBy()}
      </div>
    `;
  }

  #renderNotices() {
    return html`
      ${this.notices.map(
        (notice) =>
          html`<div
            class="clock"
            role="status"
            ?data-storage-notice=${notice.owner === "box"}
            ?data-office-invoice-notice=${notice.owner === "office-invoices"}
          >
            ${noticeLine(notice)}
          </div>`,
      )}
      ${
        this.loggedOutByOther
          ? html`<p class="clock status" role="status" data-logged-out-by-other>
              ${t("login.logged_out_by_other")}
            </p>`
          : nothing
      }
      ${
        this.clockNotice === undefined
          ? nothing
          : html`<div class="clock" role="status" data-clock-notice>
              ${noticeLine(this.clockNotice, { hint: false })}
            </div>`
      }
    `;
  }

  #renderLogo() {
    const state = this.#venueLogo.state;
    if (state.kind === "none") return nothing;
    if (state.kind === "waiting") {
      return html`<div class="logo-place"><wt-venue-logo size="sign-in"></wt-venue-logo></div>`;
    }
    const { logo } = state;
    return html`<div class="logo-place">
      <wt-venue-logo
        size="sign-in"
        light=${logo.light}
        dark=${logo.dark ?? nothing}
        alt=${this.legalName}
        @wt-logo-error=${() => reportVenueLogoFailure(logo)}
        @wt-logo-load=${() => reportVenueLogoLoaded(logo)}
      ></wt-venue-logo>
    </div>`;
  }

  #renderPoweredBy() {
    const state = this.#venueLogo.state;
    return state.kind === "logo" && !state.failed
      ? html`<wt-powered-by class="powered-by" label=${t("login.powered_by")}></wt-powered-by>`
      : nothing;
  }

  #renderMainServer() {
    return html`<till-main-server-strip
      .noBoxAnswering=${this.noBoxAnswering}
      panel
      .spareAnswering=${this.spareAnswering}
      .showSwitch=${true}
      .refused=${this.mainServerRefused}
      .switchBusy=${this.spareSwitchBusy}
      .showCloud=${this.showCloudEmergency}
      .cloudBusy=${this.cloudEmergencyBusy}
      .cloudRefused=${this.cloudEmergencyRefused}
      .silentSince=${this.mainSilentSince}
      .lastAnsweredAt=${this.mainLastAnsweredAt}
      >${
        this.serverWaiting
          ? html`<p class="servers status" role="status" data-server-status>
              <wt-button variant="secondary" size="lg" data-check-again @click=${this.#checkAgain}
                >${t("server.try_again")}</wt-button
              >
            </p>`
          : nothing
      }</till-main-server-strip
    >`;
  }

  /** A load failure that no box answering explains; the screen shows that cause instead. */
  #noBoxCausedFailure(): boolean {
    return this.noBoxAnswering && (this.bootFailed || this.errorKey === "login.load_failed");
  }

  #visibleSalesWait(): SalesWait | undefined {
    return this.mainServerSilent || this.#kitchen() ? undefined : this.salesWait;
  }

  #kitchen(): boolean {
    return this.kitchenLoading || this.kitchenUnavailable;
  }

  readonly #checkAgain = (): void => {
    this.dispatchEvent(new CustomEvent("check-again", { bubbles: true, composed: true }));
  };

  #renderSalesWait({ reason, checking, nextCheckAt }: SalesWait) {
    const countdown = t("server.cover.countdown");
    const unreachable = reason === "unreachable";
    const message = unreachable ? t("server.none_answering") : t(`server.cover.${reason}.heading`);
    return html`<wt-stop-screen
      ${trackDialog()}
      open
      tone=${reason === "waiting" ? "danger" : "neutral"}
      .heading=${unreachable ? "" : message}
      .ariaLabel=${unreachable ? message : null}
      .description=${reason === "bucket" ? t("server.cover.bucket.description") : ""}
    >
      ${unreachable ? html`<wt-banner role="presentation" variant="panel" danger-icon="no-wifi" .message=${message}></wt-banner>` : nothing}
      <div class="box-check" data-width-text=${countdown.replace("{n}", "00")}>
        <span
          >${
            checking || nextCheckAt === undefined
              ? t("server.cover.checking")
              : countdown.replace("{n}", String(this.#boxCheck.remaining))
          }</span
        >
        <wt-icon-button
          icon="menu-retry"
          label=${t("server.cover.check_now")}
          @click=${this.#checkAgain}
        ></wt-icon-button>
      </div>
    </wt-stop-screen>`;
  }

  #renderHeading(fallback: StringKey) {
    return html`<h1 class="heading">${this.deviceName ?? t(fallback)}</h1>`;
  }

  #renderList(notice: TemplateResult | typeof nothing) {
    const pinFeedback = this.pinFeedback || (this.changedOwnPinFor && "visit.pin_changed");
    return html`
      ${this.#renderHeading("login.pick_operator")} ${notice}
      ${pinFeedback ? html`<p class="status pin-changed" role="status">${t(pinFeedback)}</p>` : nothing}
      ${this.#renderRoster()}
      ${this.deviceId !== undefined && this.staff !== undefined ? someoneElseButton(() => void this.#findYourself()) : nothing}
    `;
  }

  #renderRoster() {
    if (this.staff === undefined) return loadingRoster(this.staffRead);
    if (this.staff.length === 0) {
      if (this.errorKey === "login.load_failed" && this.#noBoxCausedFailure())
        return html`<div class="first-content-read">${listReadShapes()}</div>`;
      return this.errorKey
        ? html`<p class="status error" role="alert">
            ${this.errorKey === "storage.disk_full" ? codeMessage(this.errorKey) : t(this.errorKey)}
          </p>`
        : html`<p class="status">${t("login.no_staff")}</p>`;
    }
    return operatorRoster(this.staff, (person) => this.#select(person));
  }

  #button(selector: string): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(selector);
  }

  #renderPin(person: StaffMember) {
    const throttled = this.#throttle.remaining > 0;
    const error = this.errorKey;
    const changedOwnPin = this.changedOwnPinFor === person.personId;
    const hasNotices =
      this.notices.length > 0 || this.loggedOutByOther || this.clockNotice !== undefined;
    let status = "";
    if (throttled) status = t("pin.throttled");
    else if (this.signingIn) status = t("login.signing_in");
    else if (error === "storage.disk_full") status = codeMessage(error);
    else if (error) status = t(error);
    else if (this.pin === "") status = t(changedOwnPin ? "visit.pin_changed" : "login.enter_pin");
    return html`
      <h1 class="heading pin-heading">${person.displayName}</h1>
      <div class="pin-status">
        <span role="status" class=${error || throttled ? "error" : nothing}>${status}</span>
        ${pinDots(this.pin, status !== "")}
        ${throttled ? html`<span class="pin-countdown" aria-hidden="true">${t("login.throttled").replace("{n}", String(this.#throttle.remaining))}</span>` : nothing}
      </div>
      <div
        class="pin-notices"
        role=${hasNotices ? "region" : nothing}
        aria-label=${hasNotices ? t("staff_notice.list") : nothing}
        tabindex=${hasNotices ? 0 : nothing}
      >
        ${this.#renderNotices()}
      </div>
      <div class="pad-wrap" ?inert=${throttled}>
        <till-numeric-pad
          mode="pin"
          data-buzz-on-click
          .value=${this.pin}
          @wt-change=${(event: Event) => this.#onPadChange(event)}
          @pad-enter=${() => pressIfEnabled(this.#button(".submit"))}
          @pad-escape=${() => pressIfEnabled(this.#button(".cancel"))}
        ></till-numeric-pad>
      </div>
      <div class="actions">
        <wt-button
          class="cancel"
          size="lg"
          variant="secondary"
          .disabled=${this.finding && this.signingIn}
          @click=${() => this.#cancel()}
        >
          ${t("login.not_person").replace("{name}", () => person.displayName)}
        </wt-button>
        <wt-button
          class="submit"
          data-buzz-on-click
          size="lg"
          variant="primary"
          ?disabled=${this.pin.length < MIN_PIN_LENGTH || throttled}
          .loading=${this.signingIn}
          @click=${() => void this.#submit()}
        >
          ${t("action.login")}
        </wt-button>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-lock-screen": TillLockScreen;
  }
}
