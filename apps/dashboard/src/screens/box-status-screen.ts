import { EquipmentChoice } from "./box-status-equipment.js";
import { networkRow, networkState } from "./box-status-network.js";
import { tabMarkStyles } from "@waitron/ui/src/tab-marks.js";
import { dashboardPath } from "../navigation.js";
import {
  boxPanel,
  healthPage,
  healthSummary,
  otherAlerts,
  loadingTabs,
  localChecks,
  recoveryControl,
  focusBoxRow,
  boxStatusTabs,
  selectedTab,
  type BoxTab,
} from "./box-status-tabs.js";
import type { WtDialog } from "@waitron/ui/src/components/wt-dialog.js";
import {
  automaticUpgrades,
  settingsDialog,
  readHours,
  upgradeRisk,
} from "./box-status-upgrades.js";
import { LitElement, type TemplateResult, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formatBytes, isUnreachableReadError } from "@waitron/dashboard-kit";
import { subscribeLocalDay } from "@waitron/shared";
import {
  formMessage,
  formMessageStyles,
  fitButtonRow,
  baseStyles,
  UrlStateController,
  ChangeObserver,
  pageTitleStyles,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import { DashboardQueries } from "../api/query-controller.js";
import type { DashboardApi } from "../api/client.js";
import type {
  AlertView,
  BoxHealth,
  BoxUpgradeSettings,
  BoxNetwork,
  FiscalRetryView,
  ShutdownDecision,
  ShutdownStaffMember,
} from "../api/servers-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { goToLabel, wholeTimes, wholeTimesStyles } from "../widgets/alert-format.js";
import type { BackupStatusView } from "../api/backup-api.js";
import {
  clockDoneWords,
  clockUnusable,
  type ClockReading,
  offersConfirm,
  readBoxTime,
  SESSION_IDLE_MS,
  SET_ENDS_THE_QUESTION,
  setRefusal,
  setRefusalReason,
  STILL_SHOWN_WITHIN_MS,
} from "./box-status-clock.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { guideHref } from "../help-guide.js";
import "./upgrade-settings-dialog.js";
import {
  RESTART_AWAY_MS,
  restartAction,
  restartWindow,
  renderShutdownPauseActions,
} from "./box-shutdown-actions.js";
import { BoxSystemUpdate } from "./box-system-row.js";
import { renderShutdownStatus } from "./box-shutdown-status.js";
import {
  renderBoxStatusAlertWords,
  screensOf,
  retryAction,
  retriedWords,
} from "./box-status-alerts.js";
import { focusedRetryPanel, refocusGoneRetry } from "./box-status-retry-focus.js";
import { wifiRequestError } from "./box-wifi-dialog.js";
import {
  boxStatusAbsoluteTime,
  boxStatusRows,
  unmarkedRow,
  ssidName,
  type PartRow,
} from "./box-status-rows.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { LEAST_TO_FREE } from "../least-to-free.js";
import { boxStatusStyles } from "./box-status-styles.js";

type ReadName = "getBoxHealth" | "listAlerts" | "getBackupStatus";

@customElement("dashboard-box-status-screen")
export class BoxStatusScreen extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    pageTitleStyles,
    wholeTimesStyles,
    tabMarkStyles,
    boxStatusStyles,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) canOpen: (screen: string) => boolean = () => false;
  @property({ type: Boolean }) safeMode = false;
  @property({ attribute: false }) onboardingIntent?: "demo" | "prepare" | "live";
  get practice() {
    return this.onboardingIntent === "demo" || this.onboardingIntent === "prepare";
  }
  @property({ attribute: false }) canCheckClock = false;
  @property({ attribute: false }) canRestart = false;
  @property({ attribute: false }) canMakeRecoveryPack = false;
  @property({ attribute: false }) canManageUpgrades = false;

  @state() private networkAccepted = false;
  #networkEpoch = 0;
  @state() private forgetTarget: { ssidHex: string; wired: boolean } | null = null;
  @state() private forgetting = false;
  @state() private forgetError = "";
  @state() private network: BoxNetwork | null = null;
  @state() private networkState: "loading" | "ready" | "failed" | "unavailable" = "loading";
  readonly #networkRead = new FirstListRead(this, () => this.networkState === "loading");
  @state() private health: BoxHealth | null = null;
  readonly #healthRead = new FirstListRead(this, () => this.#healthPending);
  get #healthPending(): boolean {
    if (this.health === null) return !this.failingReads.has("getBoxHealth");
    return (
      (this.alerts === null && !this.failingReads.has("listAlerts")) ||
      (this.health.role === "main" && this.canOpen("backup") && this.scheduled === undefined)
    );
  }
  @state() private alerts: AlertView[] | null = null;
  @state() private failingReads: ReadonlySet<ReadName> = new Set();
  @state() private retrying = false;
  @state() private retryAnswer: FiscalRetryView | null = null;
  /** The retry press's refusal, drawn on the Tax agency row; no read clears it. */
  @state() private retryError: string | null = null;
  /** After a press the waiting count is stale until the box is read again. */
  @state() private awaitingRetryRead = false;
  #nothingLeftToRetry = false;
  /** The free-space press's refusal; no read clears it. */
  @state() private actionError: string | null = null;
  @state() private freeing = false;
  @state() private freedBytes: number | null = null;
  /** After a press the figure on the button is stale until the box is read again. */
  @state() private awaitingFigure = false;
  @state() private clockCheckOpen = false;
  @state() private clockReading: ClockReading | null = null;
  @state() private settingClock = false;
  @state() private clockDone: "set" | "set-sign-in" | "confirmed" | null = null;
  @state() private clockCheckError = "";
  @state() private confirmingClock = false;
  @state() private clockConfirmError = "";
  @state() private shutdownConfirmation:
    "start" | "shut-down-anyway" | { name: string; bytes: number } | null = null;
  @state() private shutdownBusy = false;
  @state() private shutdownStaff: ShutdownStaffMember[] = [];
  @state() private shutdownError = "";
  @state() private restartOpen = false;
  @state() private restarting = false;
  @state() private restartAsked = false;
  @state() private restartError = "";
  #restartAccepted: { at: number; outageSeen: boolean; system?: true } | null = null;
  /** Bumped at every opening, so an answer for a closed check is dropped. */
  #clockCheckRun = 0;
  /** When the health read now shown arrived, on this device's steady clock. */
  #healthReadAt = 0;
  #healthError: unknown;
  #alertsError: unknown;
  @state() private scheduled?: BackupStatusView | null;
  #backupMissed = false;
  readonly #backups = new DashboardQueries(
    this,
    () => this.api,
    () => {
      if (this.scheduled && !this.#backupMissed) {
        this.#backupMissed = true;
        return;
      }
      this.scheduled ??= null;
      this.#readFailed("getBackupStatus");
    },
  );
  #networkError: unknown;
  #recoverFocus: string | null = null;
  #focusedRetry: string | null = null;

  // One controller per read: a controller's error callback does not say which query failed.
  readonly #healthQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      if (this.#restartAccepted !== null) this.#restartAccepted.outageSeen = true;
      this.#healthError = error;
      this.#readFailed("getBoxHealth");
    },
  );
  readonly #networkQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.#networkError = error;
      // A repeated failure can change only the error, which words the panel and decides whether the page's one panel covers it.
      this.requestUpdate();
      this.network = null;
      this.networkState = codeOf(error) === "box_host.unavailable" ? "unavailable" : "failed";
      if (this.networkState === "unavailable") this.#networkQueries.release("getBoxNetwork");
    },
  );
  readonly #alertQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.#alertsError = error;
      this.#readFailed("listAlerts");
    },
  );
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
  }

  @state() private tab: BoxTab = "selling";
  #target: string | null = null;
  readonly #url = new UrlStateController(this, () => this.restoreTab(), dashboardPath);

  restoreTab(): void {
    if (this.#url.read("dashboard") !== "box-status") return;
    this.tab = selectedTab(this.#url.read("view"));
    this.#target = this.#url.read("row");
    this.requestUpdate();
  }

  get #stopping() {
    const shutdown = this.health?.shutdown;
    return shutdown && shutdown.phase !== "idle" ? shutdown : undefined;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#watchNetwork();
    void this.#watchHealth();
    void this.#watchAlerts();
    if (this.canOpen("backup")) void this.#watchBackups();
  }

  #watchBackups() {
    return this.#backups
      .watch("getBackupStatus", [], (answer) => {
        this.#backupMissed = false;
        this.scheduled = answer;
        this.#readSucceeded("getBackupStatus");
      })
      .catch(() => undefined);
  }

  override willUpdate(changes: Map<PropertyKey, unknown>): void {
    if (changes.has("canManageUpgrades") && this.canManageUpgrades)
      void readHours(this.api).then((hours) => {
        this.hours ??= hours;
      });
    this.#recoverFocus = recoveryControl(this.shadowRoot);
    this.#focusedRetry = focusedRetryPanel(this.shadowRoot);
    if (this.health && !this.#healthPending && this.#recoverFocus) {
      this.tab = this.#recoverFocus === "[data-test=automatic-upgrades]" ? "upgrades" : "box";
      void this.#url.write({ dashboard: "box-status", view: this.tab, row: null }, true);
    }
  }

  override updated(): void {
    if (
      !this.#healthPending &&
      this.shadowRoot &&
      focusBoxRow(this.shadowRoot, this.tab, this.#target, this.#recoverFocus)
    )
      this.#target = null;
    if (this.#focusUpgrade) {
      const button = this.renderRoot.querySelector<LitElement>(
        "[data-test=upgrade-" + this.#focusUpgrade + "]",
      );
      if (button) {
        this.#focusUpgrade = null;
        void button.updateComplete.then(() => button.focus());
      }
    }
    const panel = this.#focusedRetry;
    if (panel === null) return;
    const network = panel === "network-load-error";
    const stillFailing = network
      ? this.networkState === "failed"
      : panel === "alerts-unavailable" && this.failingReads.has("listAlerts");
    refocusGoneRetry(this.renderRoot, panel, stillFailing);
  }

  /** Each named read waits for one already in flight, and asks again only if it is still failing. */
  #retryReads(names: readonly (ReadName | "getBoxNetwork")[]): Promise<unknown> {
    return Promise.all(
      names.map(async (name) => {
        const [queries, watch] =
          name === "getBoxHealth"
            ? [this.#healthQueries, () => this.#watchHealth()]
            : name === "listAlerts"
              ? [this.#alertQueries, () => this.#watchAlerts()]
              : name === "getBackupStatus"
                ? [this.#backups, () => this.#watchBackups()]
                : [this.#networkQueries, () => this.#watchNetwork()];
        await queries.settled(name);
        if (queries.failing(name)) await watch();
      }),
    );
  }

  #watchNetwork(): Promise<void> {
    return this.#networkQueries
      .watchSent(
        "getBoxNetwork",
        [],
        async (read) => {
          const epoch = this.#networkEpoch;
          return { network: await read(), epoch };
        },
        ({ network, epoch }) => {
          if (epoch === this.#networkEpoch) this.networkAccepted = false;
          this.network = network;
          this.networkState = "ready";
        },
      )
      .catch(() => undefined);
  }

  @state() private upgradeQuestion: BoxHealth["upgradeBackup"];
  @state() private deciding = false;
  @state() private upgradeError = "";
  @state() private replaced = false;
  #focusUpgrade: "wait" | "allow" | null = null;

  async #decideUpgrade(version: string, allow: boolean) {
    if (this.deciding) return;
    this.deciding = true;
    this.upgradeError = "";
    try {
      const { result } = await this.api.setBoxUpgradePermission({ version, allow });
      if (result === "replaced") {
        this.replaced = true;
        this.upgradeError = fill("box_status.upgrade.replaced", { version });
      } else {
        this.upgradeQuestion = undefined;
        this.#focusUpgrade = allow ? "wait" : "allow";
      }
    } catch (error) {
      const code = codeOf(error);
      this.upgradeError =
        code === "upgrade.request_not_recorded"
          ? t("box_status.upgrade.not_recorded")
          : codeMessage(code);
    } finally {
      this.deciding = false;
      this.api.liveData.refresh();
    }
  }

  #upgradeAction(offer: BoxHealth["upgradeBackup"], row: PartRow) {
    if (
      !this.canManageUpgrades ||
      !offer ||
      offer.installing ||
      (!offer.permission && !row.backupFacts)
    )
      return nothing;
    const wait = !!offer.permission;
    return html`<wt-button
      variant="secondary"
      data-test=${wait ? "upgrade-wait" : "upgrade-allow"}
      ?loading=${wait && this.deciding}
      ?disabled=${this.deciding}
      @click=${() => {
        if (wait) void this.#decideUpgrade(offer.version, false);
        else {
          this.upgradeError = "";
          this.replaced = false;
          this.upgradeQuestion = offer;
        }
      }}
      >${t(wait ? "box_status.upgrade.wait" : "box_status.upgrade.allow")}</wt-button
    >`;
  }

  #upgradeDialog() {
    if (!this.canManageUpgrades) return nothing;
    const offer = this.upgradeQuestion;
    return html`<wt-dialog
      data-test="upgrade-question"
      .open=${!!offer}
      .dismissible=${!this.deciding}
      heading=${t("box_status.upgrade.question")}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.upgradeQuestion = undefined;
        this.upgradeError = "";
      }}
    >
      ${upgradeRisk(offer)}
      <wt-form-actions slot="footer" .error=${this.upgradeError}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.deciding}
          @click=${() => {
            this.upgradeQuestion = undefined;
            this.upgradeError = "";
          }}
          >${t("box_status.restart.stop")}</wt-button
        >
        <wt-button
          variant="danger"
          ?disabled=${this.deciding || this.replaced}
          ?loading=${this.deciding}
          @click=${() => offer && void this.#decideUpgrade(offer.version, true)}
          >${t("box_status.upgrade.confirm")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }

  #upgradeEpoch = 0;

  async #readHealth(read: () => Promise<BoxHealth>): Promise<BoxHealth> {
    const epoch = this.#upgradeEpoch;
    const health = await read();
    if (epoch === this.#upgradeEpoch) return health;
    const next = { ...health };
    delete next.upgradeBackup;
    return next;
  }

  #watchHealth(): Promise<void> {
    return this.#healthQueries
      .watchSent(
        "getBoxHealth",
        [],
        (read) => this.#readHealth(read),
        (health) => {
          const dialog = this.renderRoot.querySelector("dashboard-upgrade-settings-dialog");
          const before = this.hours;
          if (this.health && this.canManageUpgrades && !dialog?.isOpen)
            void readHours(this.api.background ?? this.api).then((hours) => {
              if (dialog?.isOpen || before !== this.hours) return;
              this.missedHours = hours ? 0 : this.missedHours + 1;
              this.hours = hours ?? before ?? null;
            });
          this.#equipment.read(health);
          this.#system.read(health);
          if (this.#system.checking) {
            this.restartOpen = false;
            this.shutdownConfirmation = null;
          }
          this.health = health;
          this.#healthReadAt = performance.now();
          if (health.clock.waiting === undefined) this.clockConfirmError = "";
          this.awaitingFigure = false;
          this.awaitingRetryRead = false;
          this.#nothingLeftToRetry = this.#nothingToRetry(health);
          this.#restartAnswered();
          if ((this.retryAnswer?.waiting ?? 0) > 0 && this.#nothingLeftToRetry)
            this.retryAnswer = null;
          this.#healthError = undefined;
          this.#readSucceeded("getBoxHealth");
        },
      )
      .catch(() => undefined);
  }

  #watchAlerts(): Promise<void> {
    return this.#alertQueries
      .watch("listAlerts", [], (response) => {
        // The bell shows nothing when the list is not visible.
        this.alerts = response.visible ? response.alerts : [];
        this.#readSucceeded("listAlerts");
      })
      .catch(() => undefined);
  }

  #readFailed(name: ReadName): void {
    this.failingReads = new Set([...this.failingReads, name]);
  }

  #readSucceeded(name: ReadName): void {
    if (!this.failingReads.has(name)) return;
    const failing = new Set(this.failingReads);
    failing.delete(name);
    this.failingReads = failing;
  }

  #canFree(): boolean {
    const health = this.health;
    return (
      health !== null &&
      !this.awaitingFigure &&
      health.canFree &&
      health.disk.reclaimable.bytes >= LEAST_TO_FREE
    );
  }

  async #free(): Promise<void> {
    if (this.freeing || !this.#canFree()) return;
    this.freeing = true;
    this.actionError = null;
    this.freedBytes = null;
    try {
      const freed = await this.api.freeBoxSpace();
      this.freedBytes = freed.freedBytes;
      this.awaitingFigure = true;
      // No change event reaches the box's read, so every open read, the bell's too, is read again.
      this.api.liveData.refresh();
    } catch (error) {
      this.actionError = codeOf(error);
    } finally {
      this.freeing = false;
    }
  }

  #clockCheckNeeded(health: BoxHealth): boolean {
    return clockUnusable(health) || health.clock.waiting !== undefined;
  }

  /** A set needs the box's clock service, so none is offered while the start's look hears none. */
  #clockHostSilent(health: BoxHealth | null): boolean {
    return health?.clock.waiting?.hostAnswers === false;
  }

  /** From the last read; the box judges it again when asked. */
  #canSetClock(health: BoxHealth | null): boolean {
    return (
      health !== null &&
      this.canCheckClock &&
      health.clock.sync.source === "timedatectl" &&
      !health.clock.sync.synced &&
      this.#clockCheckNeeded(health) &&
      !this.#clockHostSilent(health)
    );
  }

  #clockRefused(error: unknown): void {
    this.clockCheckError = setRefusal(error);
    this.api.liveData.refresh();
  }

  async #openClockCheck(): Promise<void> {
    const run = ++this.#clockCheckRun;
    this.clockReading = null;
    this.clockCheckError = "";
    this.clockDone = null;
    this.clockCheckOpen = true;
    try {
      const { challengeId, reading } = await readBoxTime(this.api);
      if (run !== this.#clockCheckRun) return;
      if (reading.agrees && this.health?.clock.waiting !== undefined) {
        await this.api.clockConfirm({ challengeId, asShown: true });
        if (run !== this.#clockCheckRun) return;
        this.clockDone = "confirmed";
        this.api.liveData.refresh();
      }
      this.clockReading = reading;
    } catch (error) {
      if (run === this.#clockCheckRun) this.#clockRefused(error);
    }
  }

  async #setClock(): Promise<void> {
    if (this.settingClock) return;
    this.settingClock = true;
    this.clockCheckError = "";
    let fresh: ClockReading | null = null;
    try {
      const { challengeId, reading } = await readBoxTime(this.api);
      fresh = reading;
      const { stepMs } = await this.api.clockSet({ challengeId, deviceAt: Date.now() });
      this.clockDone = Math.abs(stepMs) > SESSION_IDLE_MS ? "set-sign-in" : "set";
    } catch (error) {
      const reason = setRefusalReason(error);
      if (fresh !== null && reason === "agrees") {
        this.clockReading = { ...fresh, agrees: true };
      } else {
        if (
          codeOf(error) === "clock.set_failed" ||
          (reason !== null && SET_ENDS_THE_QUESTION.has(reason))
        )
          this.clockReading = null;
        this.clockCheckError = setRefusal(error);
      }
    } finally {
      this.api.liveData.refresh();
      this.settingClock = false;
    }
  }

  async #confirmClock(): Promise<void> {
    if (this.confirmingClock) return;
    this.confirmingClock = true;
    this.clockConfirmError = "";
    const shownAt = this.health?.clock.waiting?.boxAt;
    const readAt = this.#healthReadAt;
    try {
      const { challengeId, boxAt } = await this.api.clockChallenge();
      const expected =
        shownAt === undefined ? NaN : Date.parse(shownAt) + (performance.now() - readAt);
      if (!(Math.abs(Date.parse(boxAt) - expected) <= STILL_SHOWN_WITHIN_MS)) {
        this.clockConfirmError = t("box_status.clock.confirm_refused_moved");
        return;
      }
      await this.api.clockConfirm({ challengeId, asShown: true });
    } catch (error) {
      this.clockConfirmError =
        setRefusalReason(error) === "stale"
          ? t("box_status.clock.confirm_refused_stale")
          : setRefusal(error);
    } finally {
      this.api.liveData.refresh();
      this.confirmingClock = false;
    }
  }

  #clockActions(health: BoxHealth, row: PartRow): TemplateResult | typeof nothing {
    if (!this.#clockCheckNeeded(health)) return nothing;
    if (!this.canCheckClock) return this.#clockAdminSignIn();
    return html`${this.#clockCheckButton(health)}${
      offersConfirm(health, row)
        ? html`<span class="clock-confirm-action"
            ><wt-button
              variant="secondary"
              data-test="clock-confirm"
              ?disabled=${this.confirmingClock}
              ?loading=${this.confirmingClock}
              @click=${() => void this.#confirmClock()}
              >${t("box_status.clock.confirm")}</wt-button
            ><wt-help-tooltip
              mode="help-mode"
              data-test="clock-confirm-help"
              aria-label=${t("box_status.clock.confirm")}
              guide-href=${guideHref("box-status.clock-waiting")}
              guide-label=${t("box_status.clock_check_help_guide")}
              >${t(
                this.#clockHostSilent(health)
                  ? "box_status.clock.confirm_help_host_silent"
                  : "box_status.clock.confirm_help",
              )}</wt-help-tooltip
            >
          </span>`
        : nothing
    }`;
  }

  #closeClockCheck(): void {
    this.#clockCheckRun += 1;
    this.clockCheckOpen = false;
  }

  #clockAdminSignIn(): TemplateResult {
    return html`<wt-button
      variant="secondary"
      data-test="clock-admin-sign-in"
      @click=${() =>
        this.dispatchEvent(new CustomEvent("admin-sign-in", { bubbles: true, composed: true }))}
      >${t("staff.sign_in_as_admin")}</wt-button
    >`;
  }

  #clockCheckButton(health: BoxHealth): TemplateResult {
    return html`<span class="clock-check-action">
      <wt-button
        variant="secondary"
        data-test="clock-check"
        ?disabled=${this.confirmingClock}
        @click=${() => void this.#openClockCheck()}
        >${t("box_status.clock.admin.open")}</wt-button
      ><wt-help-tooltip
        mode="help-mode"
        aria-label=${t("box_status.clock_check_help_label")}
        guide-href=${guideHref(
          health.clock.waiting === undefined
            ? "box-status.clock-own-device"
            : "box-status.clock-waiting",
        )}
        guide-label=${t("box_status.clock_check_help_guide")}
        >${t("box_status.clock_check_help")}</wt-help-tooltip
      >
    </span>`;
  }

  #renderClockCheckDialog(): TemplateResult | typeof nothing {
    if (!this.canCheckClock) return nothing;
    const reading = this.clockReading;
    const done = this.clockDone;
    const offeringSet =
      done === null && reading !== null && !reading.agrees && this.#canSetClock(this.health);
    const cancel = html`<wt-button
      slot="cancel"
      variant="secondary"
      data-test="clock-check-cancel"
      ?disabled=${this.settingClock}
      @click=${() => this.#closeClockCheck()}
      >${t("action.cancel")}</wt-button
    >`;
    return html`<wt-dialog
      class="clock-check"
      data-test="clock-check-dialog"
      .open=${this.clockCheckOpen}
      .dismissible=${!this.settingClock}
      heading=${t("box_status.clock.admin.open")}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#closeClockCheck();
      }}
    >
      ${
        done !== null
          ? html`<p data-test=${done === "confirmed" ? "clock-confirmed" : "clock-set-done"}>
              ${clockDoneWords(done)}
            </p>`
          : reading === null
            ? nothing
            : offeringSet
              ? html`<p data-test="clock-set-question">
                  ${wholeTimes(
                    fill("box_status.clock.admin.set.question", {
                      box: boxStatusAbsoluteTime(reading.boxAt, true),
                      device: boxStatusAbsoluteTime(reading.deviceAt, true),
                    }),
                  )}
                </p>`
              : html`<p data-test="clock-check-times">
                    ${wholeTimes(
                      fill("box_status.clock.admin.times", {
                        box: boxStatusAbsoluteTime(reading.boxAt, true),
                        device: boxStatusAbsoluteTime(reading.deviceAt, true),
                      }),
                    )}
                  </p>
                  ${
                    reading.agrees
                      ? nothing
                      : html`<p data-test="clock-check-verdict">
                          ${t(
                            this.#clockHostSilent(this.health)
                              ? "box_status.clock.admin.differ_host_silent"
                              : "box_status.clock.admin.differ",
                          )}
                        </p>`
                  }`
      }
      <wt-form-actions slot="footer" .error=${this.clockCheckError}>
        ${
          offeringSet
            ? html`${cancel}
                <wt-button
                  variant="primary"
                  data-test="clock-set-confirm"
                  ?disabled=${this.settingClock}
                  ?loading=${this.settingClock}
                  @click=${() => void this.#setClock()}
                  >${t("box_status.clock.admin.set.confirm")}</wt-button
                >`
            : html`<wt-button
                slot="cancel"
                variant="secondary"
                data-test="clock-check-close"
                @click=${() => this.#closeClockCheck()}
                >${t("action.close")}</wt-button
              >`
        }
      </wt-form-actions>
    </wt-dialog>`;
  }

  readonly #equipment = new EquipmentChoice(this, () =>
    this.#healthQueries.settled("getBoxHealth"),
  );
  readonly #system = new BoxSystemUpdate(this, () => this.#restartsNow(true));
  #restartsNow(system?: true): void {
    this.restartAsked = true;
    this.#restartAccepted = { at: Date.now(), outageSeen: false, system };
  }
  #goTo(event: MouseEvent, screen: string): void {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("wt-alert-go-to", { bubbles: true, composed: true, detail: { screen } }),
    );
  }

  #goToButton(label: string, go: (event: MouseEvent) => void): TemplateResult {
    return html`<wt-button size="sm" variant="secondary" data-test="go-to" @click=${go}
      >${label}</wt-button
    >`;
  }

  #freeAction(bytes: number, urgent: boolean): TemplateResult {
    const label = fill("box_status.free", { size: formatBytes(bytes, currentLocale()) });
    return html`<span class="free">
      <wt-button
        data-test="free"
        variant=${urgent ? "primary" : "secondary"}
        ?disabled=${!this.#canFree() || this.freeing}
        ?loading=${this.freeing}
        @click=${() => void this.#free()}
        >${label}</wt-button
      ><wt-help-tooltip
        mode="help-mode"
        aria-label=${t("box_status.free_help_label")}
        guide-href=${guideHref("box-status.free-space")}
        guide-label=${t("box_status.free_help_guide")}
        >${t("box_status.free_help")}</wt-help-tooltip
      >
    </span>`;
  }

  #canRetry(health: BoxHealth): boolean {
    const outbox = health.outbox;
    return (
      !this.awaitingRetryRead &&
      outbox !== null &&
      outbox.waiting > 0 &&
      !outbox.awaitingCertificate &&
      health.notices.some((notice) => notice.code === "fiscal.records_unsent")
    );
  }

  async #retry(): Promise<void> {
    const health = this.health;
    if (this.retrying || health === null || !this.#canRetry(health)) return;
    this.retrying = true;
    this.retryError = null;
    this.retryAnswer = null;
    try {
      const answer = await this.api.retryFiscalSubmissions();
      this.retryAnswer = answer.waiting > 0 && this.#nothingLeftToRetry ? null : answer;
      this.awaitingRetryRead = true;
      this.api.liveData.refresh();
    } catch (error) {
      this.retryError = codeOf(error);
    } finally {
      this.retrying = false;
    }
  }

  /** Whether a read leaves nothing for a "will be tried again" answer to speak of. */
  #nothingToRetry(health: BoxHealth): boolean {
    return (
      health.outbox?.waiting === 0 ||
      // A read that could not check the notices has not shown the unsent notice gone.
      (health.noticesUnavailable.length === 0 &&
        !health.notices.some((notice) => notice.code === "fiscal.records_unsent"))
    );
  }

  #renderRow(row: PartRow, health: BoxHealth): TemplateResult {
    const disk = row.id === "disk";
    const cleanup = disk && health.canFree && !this.#stopping;
    const bytes = health.disk.reclaimable.bytes;
    const offerFree = cleanup && bytes >= LEAST_TO_FREE;
    const urgent =
      disk &&
      health.notices.some(
        ({ code }) => code === "storage.space_low" || code === "storage.disk_full",
      );
    const exhausted = cleanup && !offerFree && urgent;
    const outbox = row.id === "tax" && !this.practice ? health.outbox : null;
    const unmarked = unmarkedRow(row, health, this.practice);
    return html`<li data-test="row-${row.id}" data-state=${unmarked ? nothing : row.state}>
      ${
        unmarked
          ? nothing
          : html`<span class="dot ${row.state}"
              ><span class="state-words"
                >${t(`box_status.state.${row.state}` as StringKey)}</span
              ></span
            >`
      }
      <div class="name" tabindex="-1">
        ${t(row.id === "bucket" ? "nav.backup" : (`box_status.part.${row.id}` as StringKey))}
      </div>
      <div class="words" role=${row.id === "upgrade" || row.equipment ? "status" : nothing}>
        ${row.id === "bucket" && row.unread && row.line === t("backup.status_load_error") ? nothing : renderBoxStatusAlertWords(row, this.canOpen)}
        ${row.id === "bucket" && this.failingReads.has("getBackupStatus") && !this.#outage() && !this.#keptUnderPanel() ? dashboardReadNotice(this.#backups.anyFailure?.error, () => this.#retryReads(["getBackupStatus"]), t("backup.status_load_error")) : nothing}
        ${row.equipment ? this.#equipment.message(row.equipment) : nothing}
        ${row.id === "upgrade" && health.upgradeBackup?.permission && !this.upgradeQuestion && this.upgradeError ? formMessage(this.upgradeError) : nothing}
        ${
          disk && health.canFree && health.disk.reclaimable.backupRunning
            ? html`<p class="aside" data-test="backup-running">
                ${t("box_status.free_backup_running")}
              </p>`
            : nothing
        }
        ${
          row.id === "clock" && !this.canCheckClock && this.#clockCheckNeeded(health)
            ? html`<p class="aside" data-test="clock-admin-hint">
                ${t("box_status.clock.admin.sign_in_hint")}
              </p>`
            : nothing
        }
        ${
          row.id === "clock" &&
          this.canCheckClock &&
          offersConfirm(health, row) &&
          this.clockConfirmError !== ""
            ? html`<div data-test="clock-confirm-refused">
                ${formMessage(this.clockConfirmError)}
              </div>`
            : nothing
        }
        ${offerFree || exhausted ? html`<p class="aside">${t(offerFree ? "box_status.free_deletes" : "box_status.free_none")}</p>` : nothing}
        ${disk && health.disk.notLocked ? html`<p class="detail">${t("box_status.disk.not_locked")}</p>` : nothing}
        ${
          outbox?.awaitingCertificate === true &&
          row.line !== t("box_status.retry_awaiting_certificate")
            ? html`<p class="aside" data-test="awaiting-certificate">
                ${t("box_status.retry_awaiting_certificate")}
              </p>`
            : nothing
        }
        ${
          outbox !== null && this.retryAnswer !== null
            ? html`<p class="aside" role="status" data-test="retried">
                ${retriedWords(this.retryAnswer.waiting)}
              </p>`
            : nothing
        }
        ${
          outbox !== null && this.retryError !== null
            ? formMessage(codeMessage(this.retryError))
            : nothing
        }
      </div>
      <div class="actions button-row" ${fitButtonRow()}>
        ${!this.#stopping && outbox && (this.#canRetry(health) || this.retrying || this.awaitingRetryRead) ? retryAction(this.#canRetry(health), this.retrying, () => void this.#retry()) : nothing}
        ${row.target ? this.#goToButton(fill("alerts.go_to", { screen: t(`box_status.part.${row.target}`) }), () => this.#selectTab("box", row.target)) : nothing}
        ${screensOf(this.canOpen, row, health, exhausted).map((screen) => this.#goToButton(goToLabel(screen), (event) => this.#goTo(event, screen)))}
        ${!this.#stopping && row.equipment ? this.#equipment.render(row.equipment, row.state === "ok") : nothing}
        ${!this.#stopping && row.id === "upgrade" ? this.#upgradeAction(health.upgradeBackup, row) : nothing}
        ${offerFree ? this.#freeAction(bytes, urgent) : nothing}
        ${!this.#stopping && row.id === "clock" ? this.#clockActions(health, row) : nothing}
      </div>
    </li>`;
  }

  #selectTab(tab: BoxTab, row: PartRow["target"] | null = null) {
    void this.#url.write({ dashboard: "box-status", view: tab, row });
    this.restoreTab();
  }

  #renderBody(): TemplateResult | typeof nothing {
    const health = this.health;
    const alertsFailed = this.failingReads.has("listAlerts");
    const select = (tab: BoxTab) => this.#selectTab(tab);
    if (this.#healthPending)
      return loadingTabs(this.tab, select, this.#healthRead.render("box-health-loading"));
    if (health === null)
      return html`${this.#renderNetwork()}
        <div class="power button-row tools" ${fitButtonRow()}>
          ${this.#renderRestart()}${this.#automaticUpgrades()}
        </div>`;
    const alerts = this.alerts;
    const { rows, other, checksUnavailable } = boxStatusRows(
      { ...health, system: this.#system.shown },
      alerts ?? [],
      this.onboardingIntent,
      this.scheduled,
      this.safeMode,
    );
    const kept = this.#keptUnderPanel();
    const phase = this.#stopping?.phase;
    const selling =
      phase === "paused" || phase === "stalled" ? "stopped" : phase ? "hidden" : undefined;
    const header = html`
      ${healthSummary(health.at, this.freedBytes)}
      ${this.#stopping && !this.#stopping.goLive ? this.#renderShutdown(this.#stopping) : nothing}
      ${alerts && other ? otherAlerts(other, (event) => this.#goTo(event, "alerts")) : nothing}
      ${
        checksUnavailable
          ? html`<p class="note" data-test="checks-unavailable">
              ${t("box_status.checks_unavailable")}
            </p>`
          : nothing
      }
      ${
        alertsFailed && !this.#inOutage(this.#alertsError)
          ? html`<div class="load-error" data-test="alerts-unavailable">
              ${dashboardReadNotice(this.#alertsError, () => this.#retryReads(["listAlerts"]), t("box_status.alerts_unavailable"))}
            </div>`
          : nothing
      }
    `;
    if (health.role !== "main")
      return localChecks(
        header,
        health.role,
        rows,
        kept ? this.#pageNotice(false) : nothing,
        (row) => this.#renderRow(row, health),
        this.#renderNetwork(),
        this.#renderRestart(),
      );
    return healthPage(
      header,
      boxStatusTabs(
        this.tab,
        rows.filter(({ id }) => (id !== "sales" || !phase) && (id !== "system" || this.canRestart)),
        selling,
        networkState(this.network),
        kept,
        select,
        (tab, parts) =>
          boxPanel(tab, parts, {
            notice: kept && tab === this.tab ? this.#pageNotice(!parts.length) : nothing,
            row: (row) => this.#renderRow(row, health),
            network: this.#renderNetwork(),
            power: phase ? nothing : this.#renderPower(),
            automatic: this.#automaticUpgrades(),
            system: this.canRestart ? this.#system.row(!!phase) : nothing,
          }),
      ),
    );
  }

  /** The press's refusal and the page's read panel: a read's failure never replaces the refusal. */
  #renderError(): TemplateResult {
    const refused = this.actionError;
    return html`${
      refused === null
        ? nothing
        : formMessage(
            refused === "node.read_only" ? t("box_status.free_read_only") : codeMessage(refused),
          )
    }
    ${
      this.#keptUnderPanel() ||
      (this.#outage() === undefined && !this.failingReads.has("getBoxHealth"))
        ? nothing
        : html`<div class="load-error" data-test="load-error">${this.#pageNotice(true)}</div>`
    }`;
  }

  #pageNotice(inline: boolean): TemplateResult {
    return dashboardReadNotice(
      this.#outage() ?? this.#healthError ?? this.#backups.anyFailure?.error,
      () => this.#retryReads(["getBoxHealth", "listAlerts", "getBoxNetwork", "getBackupStatus"]),
      this.failingReads.has("getBoxHealth")
        ? t("box_status.read_error")
        : t("backup.status_load_error"),
      false,
      inline,
    );
  }

  #keptUnderPanel(): boolean {
    return this.health !== null && this.failingReads.has("getBoxHealth") && !this.#healthPending;
  }

  /** The first failed read's error when several failed because the box cannot be reached. */
  #outage(): unknown {
    const errors = [
      this.failingReads.has("getBoxHealth") && this.#healthError,
      this.failingReads.has("listAlerts") && this.#alertsError,
      this.networkState === "failed" && this.#networkError,
      this.#backups.anyFailure?.error,
    ].filter(isUnreachableReadError);
    return errors.length > 1 ? errors[0] : undefined;
  }

  /** Whether the page's one panel speaks for a read that failed with this error. */
  #inOutage(error: unknown): boolean {
    return isUnreachableReadError(error) && this.#outage() !== undefined;
  }

  /** Ends the restarting note at a successful read after one that failed since the box accepted
   * the restart, or at one `RESTART_AWAY_MS` after it; for an update of the box's system, at one
   * that says it is no longer restarting. */
  #restartAnswered(): void {
    const accepted = this.#restartAccepted;
    if (accepted === null) return;
    // Shutdown is bounded by the server's SHUTDOWN_DEADLINE_MS (8 s), well inside this wait.
    const away = accepted.system
      ? this.#system.restarting
      : Date.now() - accepted.at < RESTART_AWAY_MS;
    if (!accepted.outageSeen && away) return;
    this.#restartAccepted = null;
    this.restartAsked = false;
  }

  async #restart(): Promise<void> {
    if (this.restarting) return;
    this.restarting = true;
    this.restartError = "";
    try {
      await this.api.restartBox();
      this.restartOpen = false;
      this.#restartsNow();
    } catch (error) {
      const code = codeOf(error);
      this.restartError =
        code === "node.read_only" ? t("box_status.restart.read_only") : codeMessage(code);
    } finally {
      this.restarting = false;
    }
  }

  #renderRestart(): TemplateResult | typeof nothing {
    if (!this.canRestart) return nothing;
    return restartAction(this.restartAsked, this.#system.checking, () => {
      this.restartError = "";
      this.restartOpen = true;
    });
  }

  #renderRestartDialog(): TemplateResult | typeof nothing {
    if (!this.canRestart) return nothing;
    return restartWindow({
      name: "box-restart",
      open: this.restartOpen,
      busy: this.restarting,
      error: this.restartError,
      question: t("box_status.restart.question"),
      what: t("box_status.restart.what"),
      confirm: t("box_status.restart.confirm"),
      stop: () => (this.restartOpen = false),
      go: () => void this.#restart(),
    });
  }

  async #openShutdown(): Promise<void> {
    if (this.shutdownBusy) return;
    this.shutdownBusy = true;
    this.shutdownError = "";
    try {
      this.shutdownStaff = await this.api.getBoxShutdownStaff();
      if (!this.#system.checking) this.shutdownConfirmation = "start";
    } catch (error) {
      this.shutdownError = codeMessage(codeOf(error));
    } finally {
      this.shutdownBusy = false;
    }
  }

  async #shutdown(action: "start" | "cancel" | ShutdownDecision | { name: string }): Promise<void> {
    const previous = this.health?.shutdown;
    if (this.shutdownBusy) return;
    this.shutdownBusy = true;
    this.shutdownError = "";
    try {
      const status = await (action === "cancel"
        ? this.api.cancelBoxShutdown()
        : action === "start"
          ? this.api.startBoxShutdown()
          : typeof action === "object"
            ? this.api.confirmBoxShutdownDownload(action.name)
            : this.api.resolveBoxShutdown(action));
      if (this.health !== null)
        this.health = {
          ...this.health,
          shutdown: {
            ...status,
            available: previous?.available ?? false,
            downloadOnly: previous?.downloadOnly,
            paired: previous?.paired,
            directBucket: previous?.directBucket,
          },
        };
      this.shutdownConfirmation = null;
      this.api.liveData.refresh();
    } catch (error) {
      this.shutdownError = codeMessage(codeOf(error));
    } finally {
      this.shutdownBusy = false;
    }
  }

  #renderPower() {
    const status = this.health?.shutdown;
    const show = this.canCheckClock && status?.available && !this.restartAsked;
    return html`<div class="power box-restart">
      ${show && this.shutdownConfirmation === null ? formMessage(this.shutdownError) : nothing}
      <div class="button-row tools" ${fitButtonRow()}>
        ${this.#renderRestart()}
        ${
          show
            ? html`<wt-button
                variant="secondary"
                data-test="box-shutdown"
                ?disabled=${this.shutdownBusy || this.#system.checking}
                ?loading=${this.shutdownBusy}
                @click=${() => void this.#openShutdown()}
                >${t(status.paired ? "box_status.shutdown.check_and_shut_down" : "box_status.shutdown.title")}</wt-button
              >`
            : nothing
        }
        ${
          show && status.paired && this.canOpen("servers")
            ? html`<a data-test="box-shutdown-handover" href="/servers"
                >${t("box_status.shutdown.handover")}</a
              >`
            : nothing
        }
      </div>
    </div>`;
  }

  #renderShutdown(status: NonNullable<BoxHealth["shutdown"]>) {
    const message = renderShutdownStatus(status, this.canCheckClock);
    if (!this.canCheckClock)
      return html`<section class="box-restart" data-stopping>${message}</section>`;
    return html`<section class="box-restart" data-stopping>
      ${message}
      <div class="actions">
        ${this.shutdownConfirmation === null ? formMessage(this.shutdownError) : nothing}
        ${
          status.phase === "ready"
            ? nothing
            : html`<div class="with-button-row">
                ${
                  status.phase === "download"
                    ? html`<a
                        href=${`/api/box/shutdown/download/${encodeURIComponent(status.name)}`}
                        download=${status.name}
                        >${t("box_status.shutdown.download_backup")}</a
                      >`
                    : nothing
                }
                <div class="button-row" ${fitButtonRow()}>
                  <wt-button
                    data-exit
                    variant="secondary"
                    data-test="box-shutdown-cancel"
                    ?disabled=${this.shutdownBusy}
                    @click=${() => void this.#shutdown("cancel")}
                    >${t("box_status.shutdown.cancel")}</wt-button
                  >
                  ${renderShutdownPauseActions(
                    status,
                    this.shutdownBusy,
                    (decision) => void this.#shutdown(decision),
                    () => {
                      this.shutdownError = "";
                      this.shutdownConfirmation = "shut-down-anyway";
                    },
                  )}
                  ${
                    status.phase === "download"
                      ? html`<wt-button
                          variant=${status.delivered ? "primary" : "secondary"}
                          data-test="box-shutdown-backup-saved"
                          ?disabled=${this.shutdownBusy || !status.delivered}
                          @click=${() => {
                            this.shutdownError = "";
                            this.shutdownConfirmation = { name: status.name, bytes: status.bytes };
                          }}
                          >${t("box_status.shutdown.backup_saved")}</wt-button
                        >`
                      : nothing
                  }
                </div>
              </div>`
        }
      </div>
    </section>`;
  }

  #shutdownDialog() {
    const status = this.health?.shutdown;
    if (!status || !this.canCheckClock || status.goLive) return nothing;
    const shutdownLabel = status.paired
      ? "box_status.shutdown.check_and_shut_down"
      : "box_status.shutdown.title";
    const anyway = this.shutdownConfirmation === "shut-down-anyway";
    const file = typeof this.shutdownConfirmation === "object" ? this.shutdownConfirmation : null;
    return html`<wt-dialog
      .open=${this.shutdownConfirmation !== null}
      .dismissible=${!this.shutdownBusy}
      heading=${t(file ? "box_status.shutdown.saved_question" : anyway ? "box_status.shutdown.anyway_question" : "box_status.shutdown.question")}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.shutdownConfirmation = null;
      }}
    >
      ${
        file
          ? html`<p>
                ${fill("box_status.shutdown.check_file", { name: file.name, size: formatBytes(file.bytes, currentLocale()) })}
              </p>
              <p>${t("box_status.shutdown.keys")}</p>`
          : anyway
            ? html`<p>${t("box_status.shutdown.anyway_warning")}</p>`
            : html`<p>
                  ${t(status.downloadOnly ? "box_status.shutdown.download_what" : "box_status.shutdown.what")}
                </p>
                ${status.downloadOnly ? html`<p>${t("box_status.shutdown.keys")}</p>` : nothing}
                ${status.paired ? html`<p>${t("box_status.shutdown.spare_check")}</p>` : nothing}
                ${status.directBucket ? html`<p>${t("box_status.shutdown.bucket_check")}</p>` : nothing}
                ${this.canMakeRecoveryPack ? html`<p><a href="/backup?recovery-pack=make">${t("recovery_pack.make")}</a></p>` : nothing}
                ${
                  this.shutdownStaff.length === 0
                    ? nothing
                    : html`
                        <p>${t("box_status.shutdown.clock_out_first")}</p>
                        <ul>
                          ${this.shutdownStaff.map(({ displayName, state }) => html`<li>${displayName} (${t(state === "working" ? "box_status.shutdown.working" : "clock.on_break")})</li>`)}
                        </ul>
                      `
                }
                <p>${t("box_status.shutdown.password_reason")}</p>`
      }
      <p>${t("box_status.shutdown.may_disconnect")}</p>
      <wt-form-actions slot="footer" .error=${this.shutdownError}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.shutdownBusy}
          @click=${() => (this.shutdownConfirmation = null)}
          >${t("box_status.restart.stop")}</wt-button
        >
        <wt-button
          variant=${anyway ? "danger" : "primary"}
          data-test="box-shutdown-confirm"
          ?disabled=${this.shutdownBusy}
          ?loading=${this.shutdownBusy}
          @click=${() => {
            const action = this.shutdownConfirmation;
            if (action !== null) void this.#shutdown(action);
          }}
          >${t(file ? "box_status.shutdown.backup_saved" : anyway ? "box_status.shutdown.anyway" : shutdownLabel)}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }

  #networkBusy(): boolean {
    return this.forgetting || this.networkAccepted || this.network?.change?.state === "running";
  }
  #networkAccepted(): void {
    this.#networkEpoch++;
    this.networkAccepted = true;
    this.api.liveData.refresh();
  }
  async #forgetNetwork(): Promise<void> {
    const target = this.forgetTarget;
    if (!target || this.#networkBusy() || this.networkState !== "ready") return;
    this.forgetting = true;
    this.forgetError = "";
    try {
      await this.api.forgetBoxNetwork({ ssidHex: target.ssidHex });
      this.renderRoot
        .querySelector<WtDialog>('wt-dialog[data-test="wifi-forget-dialog"]')
        ?.closeAfter("saved");
      this.forgetTarget = null;
      this.#networkAccepted();
    } catch (error) {
      this.forgetError = wifiRequestError(error);
      this.api.liveData.refresh();
    } finally {
      this.forgetting = false;
    }
  }
  #renderForgetDialog(): TemplateResult {
    const target = this.forgetTarget;
    return html`<wt-dialog
      data-test="wifi-forget-dialog"
      heading=${fill("box_status.network.forget_question", { name: target ? ssidName(target.ssidHex) : "" })}
      .open=${target !== null}
      .dismissible=${!this.forgetting}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.forgetTarget = null;
      }}
    >
      <p>${t("box_status.network.forget_what")}</p>
      <p>
        ${t("box_status.network.warning")}
        ${target && !target.wired ? t("box_status.network.recovery") : nothing}
      </p>
      <wt-form-actions slot="footer" .error=${this.forgetError}>
        <wt-button
          slot="cancel"
          variant="secondary"
          data-test="wifi-forget-stop"
          ?disabled=${this.forgetting}
          @click=${() => void this.renderRoot.querySelector<WtDialog>('wt-dialog[data-test="wifi-forget-dialog"]')?.requestClose("cancel")}
          >${t("box_status.network.stop")}</wt-button
        >
        <wt-button
          variant="danger"
          data-test="wifi-forget-confirm"
          ?disabled=${this.#networkBusy() || this.networkState !== "ready"}
          ?loading=${this.forgetting}
          @click=${() => void this.#forgetNetwork()}
          >${t("box_status.network.forget")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
  #renderNetwork(): TemplateResult | typeof nothing {
    if (
      this.networkState === "unavailable" ||
      (!this.network && this.#inOutage(this.#networkError))
    )
      return nothing;
    const network = this.network;
    const pending = network
      ? nothing
      : this.networkState !== "failed"
        ? this.#networkRead.render("box-network-loading", !this.#healthPending)
        : html`<div class="load-error" data-test="network-load-error">
            ${dashboardReadNotice(this.#networkError, () => this.#retryReads(["getBoxNetwork"]), t("box_status.network.failed"))}
          </div>`;
    return networkRow(
      network,
      pending,
      this.networkAccepted,
      this.#networkBusy(),
      !!this.#stopping || this.health?.canFree === false,
      () =>
        this.renderRoot.querySelector("dashboard-box-wifi-dialog")?.show(network!.wired.connected),
      () => {
        this.forgetError = "";
        this.forgetTarget = {
          ssidHex: network!.wifi.savedSsidHex!,
          wired: network!.wired.connected,
        };
      },
    );
  }

  #automaticUpgrades() {
    if (!this.canManageUpgrades) return nothing;
    return automaticUpgrades(
      this.health,
      this.hours,
      (button) => this.renderRoot.querySelector("dashboard-upgrade-settings-dialog")?.show(button),
      this.missedHours > 1,
    );
  }

  @state() private missedHours = 0;
  @state() private hours?: BoxUpgradeSettings | null;

  override render(): TemplateResult {
    return html`
      <h1 class="title" tabindex="-1">${t("box_status.title")}</h1>
      ${this.#renderError()} ${this.#renderBody()} ${this.#upgradeDialog()}
      ${this.#renderClockCheckDialog()} ${this.#renderRestartDialog()}
      ${this.canRestart ? this.#system.window() : nothing} ${this.#renderForgetDialog()}
      ${this.#shutdownDialog()}
      ${
        this.canManageUpgrades
          ? settingsDialog(
              this.api,
              (hours) => {
                this.missedHours = 0;
                this.hours = hours;
              },
              () => {
                this.#upgradeEpoch++;
                if (this.health?.upgradeBackup) {
                  const next = { ...this.health };
                  delete next.upgradeBackup;
                  this.health = next;
                }
              },
            )
          : nothing
      }
      <dashboard-box-wifi-dialog
        .api=${this.api}
        .blocked=${this.#networkBusy()}
        @wifi-accepted=${(event: Event) => {
          event.stopPropagation();
          this.#networkAccepted();
        }}
      ></dashboard-box-wifi-dialog>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-box-status-screen": BoxStatusScreen;
  }
}
