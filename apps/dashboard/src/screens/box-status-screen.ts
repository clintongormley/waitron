import type { WtDialog } from "@waitron/ui/src/components/wt-dialog.js";
import { LitElement, type TemplateResult, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formatBytes, isUnreachableReadError } from "@waitron/dashboard-kit";
import { subscribeLocalDay } from "@waitron/shared";
import {
  formMessage,
  formMessageStyles,
  baseStyles,
  ChangeObserver,
  pageTitleStyles,
} from "@waitron/ui";
import { keptRead } from "@waitron/ui/src/first-read-notice.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import { DashboardQueries } from "../api/query-controller.js";
import type { DashboardApi } from "../api/client.js";
import type {
  AlertView,
  BoxHealth,
  BoxNetwork,
  FiscalRetryView,
  ShutdownDecision,
  ShutdownStaffMember,
} from "../api/servers-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import {
  goToLabel,
  streamAlertSuggestsDiagnostics,
  wholeTimes,
  wholeTimesStyles,
} from "../widgets/alert-format.js";
import { streamFailureAlert } from "./stream-status-guidance.js";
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
import { renderShutdownPauseActions } from "./box-shutdown-actions.js";
import { renderShutdownStatus } from "./box-shutdown-status.js";
import { renderBoxStatusAlertWords } from "./box-status-alerts.js";
import { focusedRetryPanel, refocusGoneRetry } from "./box-status-retry-focus.js";
import { wifiRequestError } from "./box-wifi-dialog.js";
import {
  boxStatusAbsoluteTime,
  boxStatusRecentTime,
  boxStatusRows,
  cloudConnectionEnded,
  ssidName,
  networkOutcome,
  type PartRow,
} from "./box-status-rows.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { boxStatusStyles } from "./box-status-styles.js";

/** The least `formatBytes` writes in megabytes. */
const LEAST_TO_FREE = 500_000;

/** After a restart, a read this long after it was accepted counts as the box being back, even
 * when no read caught the box away: the whole outage can fall between two health reads. */
const RESTART_AWAY_MS = 30_000;

type ReadName = "getBoxHealth" | "listAlerts";

@customElement("dashboard-box-status-screen")
export class BoxStatusScreen extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    pageTitleStyles,
    wholeTimesStyles,
    boxStatusStyles,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) canOpen: (screen: string) => boolean = () => false;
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
    return this.alerts === null && !this.failingReads.has("listAlerts");
  }
  /** The bell's own list, as last read; null until it has been read once. */
  @state() private alerts: AlertView[] | null = null;
  @state() private failingReads: ReadonlySet<ReadName> = new Set();
  @state() private retrying = false;
  @state() private retryAnswer: FiscalRetryView | null = null;
  /** The retry press's refusal, drawn on the Tax agency row; no read clears it. */
  @state() private retryError: string | null = null;
  /** After a press the waiting count is stale until the box is read again. */
  @state() private awaitingRetryRead = false;
  /** Whether the latest read left nothing to try again; a press needs it false to start. */
  #nothingLeftToRetry = false;
  /** The free-space press's refusal; no read clears it. */
  @state() private actionError: string | null = null;
  @state() private freeing = false;
  @state() private freedBytes: number | null = null;
  /** After a press the figure on the button is stale until the box is read again. */
  @state() private awaitingFigure = false;
  @state() private clockCheckOpen = false;
  /** The times the open check compares; null while it is asked for, or when it was refused. */
  @state() private clockReading: ClockReading | null = null;
  @state() private settingClock = false;
  /** What the open check did to the box's clock; null until it did anything. */
  @state() private clockDone: "set" | "set-sign-in" | "confirmed" | null = null;
  /** The check's refusal, shown above the dialog's buttons. */
  @state() private clockCheckError = "";
  @state() private confirmingClock = false;
  /** The Clock row's confirmation refusal; the next press clears it. */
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
  /** When the box accepted the restart, and whether a health read has failed since. */
  #restartAccepted: { at: number; outageSeen: boolean } | null = null;
  /** Bumped at every opening, so an answer for a closed check is dropped. */
  #clockCheckRun = 0;
  /** When the health read now shown arrived, on this device's steady clock. */
  #healthReadAt = 0;
  #healthError: unknown;
  #alertsError: unknown;
  #networkError: unknown;
  /** The `data-test` of the panel whose Try again had focus as this update began. */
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

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#watchNetwork();
    void this.#watchHealth();
    void this.#watchAlerts();
  }

  override willUpdate(): void {
    this.#focusedRetry = focusedRetryPanel(this.shadowRoot);
  }

  override updated(): void {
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
      ${
        offer
          ? html`<p>
                ${fill("box_status.upgrade.when", { version: offer.version, start: offer.start, end: offer.end })}
              </p>
              <p>
                ${offer.lastAt ? fill("box_status.upgrade.risk_time", { time: boxStatusRecentTime(offer.lastAt) }) : t("box_status.upgrade.risk")}
              </p>`
          : nothing
      }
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
          this.health = health;
          this.#healthReadAt = performance.now();
          if (health.clock.waiting === undefined) this.clockConfirmError = "";
          this.awaitingFigure = false;
          this.awaitingRetryRead = false;
          this.#nothingLeftToRetry = this.#nothingToRetry(health);
          this.#restartAnswered();
          if ((this.retryAnswer?.waiting ?? 0) > 0 && this.#nothingLeftToRetry)
            this.retryAnswer = null;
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
    return html`${
      offersConfirm(health, row)
        ? html`<wt-button
            variant="secondary"
            data-test="clock-confirm"
            ?disabled=${this.confirmingClock}
            ?loading=${this.confirmingClock}
            @click=${() => void this.#confirmClock()}
            >${t("box_status.clock.confirm")}</wt-button
          >`
        : nothing
    }${this.#clockCheckButton(health)}`;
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

  #goTo(event: MouseEvent, screen: string): void {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("wt-alert-go-to", { bubbles: true, composed: true, detail: { screen } }),
    );
  }

  #goToButton(screen: string): TemplateResult {
    return html`<wt-button
      size="sm"
      variant="secondary"
      data-test="go-to"
      @click=${(event: MouseEvent) => this.#goTo(event, screen)}
      >${goToLabel(screen)}</wt-button
    >`;
  }

  /** The row's own screen, then its alerts' screens, each once; never this page. */
  #screensOf(row: PartRow, health: BoxHealth): string[] {
    const ended = row.alerts.find(cloudConnectionEnded);
    if (ended?.screen) return this.canOpen(ended.screen) ? [ended.screen] : [];
    const screens = [row.screen, ...row.alerts.map((alert) => alert.screen ?? null)];
    const failure = row.id === "bucket" ? streamFailureAlert(health.stream) : undefined;
    if (
      row.alerts.some(streamAlertSuggestsDiagnostics) ||
      (failure !== undefined && streamAlertSuggestsDiagnostics(failure))
    )
      screens.push("diagnostics");
    return [
      ...new Set(
        screens.filter(
          (screen): screen is string =>
            screen !== null && screen !== "box-status" && this.canOpen(screen),
        ),
      ),
    ];
  }

  #freeAction(health: BoxHealth): TemplateResult {
    const can = this.#canFree();
    const bytes = health.disk.reclaimable.bytes;
    const label =
      bytes >= LEAST_TO_FREE
        ? fill("box_status.free", { size: formatBytes(bytes, currentLocale()) })
        : t("box_status.free_nothing");
    return html`<span class="free">
      <wt-button
        data-test="free"
        variant=${can || this.freeing ? "primary" : "secondary"}
        ?disabled=${!can || this.freeing}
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

  #retriedWords(waiting: number): string {
    if (waiting === 0) return t("box_status.retried_none");
    if (waiting === 1) return t("box_status.retried_one");
    return fill("box_status.retried", { count: String(waiting) });
  }

  #retryAction(health: BoxHealth): TemplateResult {
    const can = this.#canRetry(health);
    return html`<span class="retry">
      <wt-button
        data-test="retry"
        variant=${can || this.retrying ? "primary" : "secondary"}
        ?disabled=${!can || this.retrying}
        ?loading=${this.retrying}
        @click=${() => void this.#retry()}
        >${t("box_status.retry")}</wt-button
      ><wt-help-tooltip
        mode="help-mode"
        aria-label=${t("box_status.retry_help_label")}
        guide-href=${guideHref("box-status.retry-now")}
        guide-label=${t("box_status.retry_help_guide")}
        >${t("box_status.retry_help")}</wt-help-tooltip
      >
    </span>`;
  }

  #renderRow(row: PartRow, health: BoxHealth): TemplateResult {
    const disk = row.id === "disk";
    const outbox = row.id === "tax" ? health.outbox : null;
    const historical = row.id === "upgrade" && row.alerts.length === 0;
    return html`<li data-test="row-${row.id}" data-state=${historical ? nothing : row.state}>
      ${
        historical
          ? nothing
          : html`<span class="dot ${row.state}"
              ><span class="state-words"
                >${t(`box_status.state.${row.state}` as StringKey)}</span
              ></span
            >`
      }
      <div class="name">${t(`box_status.part.${row.id}` as StringKey)}</div>
      <div class="words" role=${row.id === "upgrade" ? "status" : nothing}>
        ${renderBoxStatusAlertWords(row, this.canOpen)}
        ${row.id === "upgrade" && health.upgradeBackup?.permission && !this.upgradeQuestion && this.upgradeError ? formMessage(this.upgradeError) : nothing}
        ${
          disk && health.disk.reclaimable.backupRunning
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
          row.id === "clock" && this.canCheckClock && offersConfirm(health, row)
            ? html`<p class="aside" data-test="clock-confirm-help">
                  ${t(
                    this.#clockHostSilent(health)
                      ? "box_status.clock.confirm_help_host_silent"
                      : "box_status.clock.confirm_help",
                  )}
                </p>
                ${
                  this.clockConfirmError === ""
                    ? nothing
                    : html`<div data-test="clock-confirm-refused">
                        ${formMessage(this.clockConfirmError)}
                      </div>`
                }`
            : nothing
        }
        ${
          disk && !health.canFree
            ? html`<p class="aside" data-test="read-only">${t("box_status.free_read_only")}</p>`
            : nothing
        }
        ${disk && health.disk.notLocked ? html`<p class="detail">${t("box_status.disk.not_locked")}</p>` : nothing}
        ${
          outbox?.awaitingCertificate === true &&
          !row.alerts.some((alert) => alert.code === "fiscal.awaiting_certificate")
            ? html`<p class="aside" data-test="awaiting-certificate">
                ${t("box_status.retry_awaiting_certificate")}
              </p>`
            : nothing
        }
        ${
          outbox !== null && this.retryAnswer !== null
            ? html`<p class="aside" role="status" data-test="retried">
                ${this.#retriedWords(this.retryAnswer.waiting)}
              </p>`
            : nothing
        }
        ${
          outbox !== null && this.retryError !== null
            ? formMessage(codeMessage(this.retryError))
            : nothing
        }
      </div>
      <div class="actions">
        ${outbox === null ? nothing : this.#retryAction(health)}
        ${this.#screensOf(row, health).map((screen) => this.#goToButton(screen))}
        ${row.id === "upgrade" ? this.#upgradeAction(health.upgradeBackup, row) : nothing}
        ${disk ? this.#freeAction(health) : nothing}
        ${row.id === "clock" ? this.#clockActions(health, row) : nothing}
      </div>
    </li>`;
  }

  #renderBody(): TemplateResult | typeof nothing {
    const health = this.health;
    const alertsFailed = this.failingReads.has("listAlerts");
    // A pending alert read ends in an answer or a failure (it has a time limit); until then the
    // rows wait rather than look clear. A failed one must not hide the box's own read: on a full
    // disk the alert read is refused while this one answers.
    if (this.#healthPending) return this.#healthRead.render("box-health-loading");
    if (health === null) return nothing;
    const alerts = this.alerts;
    const { rows, other, checksUnavailable } = boxStatusRows(health, alerts ?? []);
    const kept = this.#keptUnderPanel();
    return html`<div class="health">
      <p class="legend" data-test="legend">
        ${wholeTimes(fill("box_status.legend", { time: boxStatusRecentTime(health.at) }))}
      </p>
      ${
        this.freedBytes === null
          ? nothing
          : html`<p role="status">
              ${fill("box_status.freed", { size: formatBytes(this.freedBytes, currentLocale()) })}
            </p>`
      }
      <div class="kept-rows" data-test=${kept ? "load-error" : nothing}>
        ${keptRead(
          kept ? this.#pageNotice(false) : nothing,
          html`<ul class="rows">
            ${rows.map((row) => this.#renderRow(row, health))}
          </ul>`,
        )}
      </div>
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
      ${
        alerts === null || other === 0
          ? nothing
          : html`<p class="other" data-test="other">
              ${
                other === 1
                  ? t("box_status.other_alerts_one")
                  : fill("box_status.other_alerts", { count: String(other) })
              }
              <wt-button
                size="sm"
                variant="secondary"
                data-test="see-all"
                @click=${(event: MouseEvent) => this.#goTo(event, "alerts")}
                >${t("alerts.see_all")}</wt-button
              >
            </p>`
      }
      <p class="note" data-test="fillers">${t("box_status.fillers")}</p>
    </div>`;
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
      this.#outage() ?? this.#healthError,
      () => this.#retryReads(["getBoxHealth", "listAlerts", "getBoxNetwork"]),
      t("box_status.read_error"),
      false,
      inline,
    );
  }

  /** Whether the rows on screen are from before the box's read failed, so the page's panel floats
   * over them and they are greyed. */
  #keptUnderPanel(): boolean {
    return this.health !== null && this.failingReads.has("getBoxHealth") && !this.#healthPending;
  }

  /** The first failed read's error when several failed because the box cannot be reached. */
  #outage(): unknown {
    const errors = [
      this.failingReads.has("getBoxHealth") && this.#healthError,
      this.failingReads.has("listAlerts") && this.#alertsError,
      this.networkState === "failed" && this.#networkError,
    ].filter(isUnreachableReadError);
    return errors.length > 1 ? errors[0] : undefined;
  }

  /** Whether the page's one panel speaks for a read that failed with this error. */
  #inOutage(error: unknown): boolean {
    return isUnreachableReadError(error) && this.#outage() !== undefined;
  }

  /** Ends the restarting note at a successful read after one that failed since the box accepted
   * the restart, or at one `RESTART_AWAY_MS` after it. */
  #restartAnswered(): void {
    const accepted = this.#restartAccepted;
    if (accepted === null) return;
    // Shutdown is bounded by the server's SHUTDOWN_DEADLINE_MS (8 s), well inside this wait.
    if (!accepted.outageSeen && Date.now() - accepted.at < RESTART_AWAY_MS) return;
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
      this.restartAsked = true;
      this.#restartAccepted = { at: Date.now(), outageSeen: false };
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
    const action = html`<span class="restart-action">
      <wt-button
        variant="secondary"
        data-test="box-restart"
        @click=${() => {
          this.restartError = "";
          this.restartOpen = true;
        }}
        >${t("box_status.restart.title")}</wt-button
      ><wt-help-tooltip
        mode="help-mode"
        aria-label=${t("box_status.restart_help_label")}
        guide-href=${guideHref("box-status.restart")}
        guide-label=${t("box_status.restart_help_guide")}
        >${t("box_status.restart_help")}</wt-help-tooltip
      >
    </span>`;
    return html`<section class="box-restart" data-test="box-restart-section">
      <h2>${t("box_status.restart.title")}</h2>
      ${
        this.restartAsked
          ? html`<p role="status" data-test="box-restart-done">${t("box_status.restart.done")}</p>`
          : nothing
      }
      ${action}
    </section>`;
  }

  #renderRestartDialog(): TemplateResult | typeof nothing {
    if (!this.canRestart) return nothing;
    return html`<wt-dialog
      data-test="box-restart-dialog"
      .open=${this.restartOpen}
      .dismissible=${!this.restarting}
      heading=${t("box_status.restart.question")}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.restartOpen = false;
      }}
    >
      <p data-test="box-restart-what">${t("box_status.restart.what")}</p>
      <wt-form-actions slot="footer" .error=${this.restartError}>
        <wt-button
          slot="cancel"
          variant="secondary"
          data-test="box-restart-stop"
          ?disabled=${this.restarting}
          @click=${() => (this.restartOpen = false)}
          >${t("box_status.restart.stop")}</wt-button
        >
        <wt-button
          variant="primary"
          data-test="box-restart-confirm"
          ?disabled=${this.restarting}
          ?loading=${this.restarting}
          @click=${() => void this.#restart()}
          >${t("box_status.restart.confirm")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }

  async #openShutdown(): Promise<void> {
    if (this.shutdownBusy) return;
    this.shutdownBusy = true;
    this.shutdownError = "";
    try {
      this.shutdownStaff = await this.api.getBoxShutdownStaff();
      this.shutdownConfirmation = "start";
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

  #renderShutdown(): TemplateResult | typeof nothing {
    const status = this.health?.shutdown;
    if (
      !this.canCheckClock ||
      status === undefined ||
      (!status.available && status.phase === "idle")
    )
      return nothing;
    const phase = status.phase;
    const shutdownLabel = status.paired
      ? "box_status.shutdown.check_and_shut_down"
      : "box_status.shutdown.title";
    const anyway = this.shutdownConfirmation === "shut-down-anyway";
    const file = typeof this.shutdownConfirmation === "object" ? this.shutdownConfirmation : null;
    return html`<section class="box-restart">
      <h2>${t("box_status.shutdown.title")}</h2>
      ${renderShutdownStatus(status)}
      ${this.shutdownConfirmation === null ? formMessage(this.shutdownError) : nothing}
      ${
        phase === "idle"
          ? html`<wt-button
                variant="secondary"
                data-test="box-shutdown"
                ?disabled=${this.shutdownBusy}
                ?loading=${this.shutdownBusy}
                @click=${() => void this.#openShutdown()}
                >${t(shutdownLabel)}</wt-button
              >
              ${
                status.paired && this.canOpen("servers")
                  ? html`
                      <a data-test="box-shutdown-handover" href="/servers"
                        >${t("box_status.shutdown.handover")}</a
                      >
                    `
                  : nothing
              }`
          : nothing
      }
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
        phase === "download"
          ? html`<p>
                <a
                  href=${`/api/box/shutdown/download/${encodeURIComponent(status.name)}`}
                  download=${status.name}
                  >${t("box_status.shutdown.download_backup")}</a
                >
              </p>
              <wt-button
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
      ${
        phase !== "idle" && phase !== "ready"
          ? html`
              <wt-button
                variant="secondary"
                data-test="box-shutdown-cancel"
                ?disabled=${this.shutdownBusy}
                @click=${() => void this.#shutdown("cancel")}
                >${t("box_status.shutdown.cancel")}</wt-button
              >
            `
          : nothing
      }
      <wt-dialog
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
      </wt-dialog>
    </section>`;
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
    if (this.networkState === "unavailable") return nothing;
    const network = this.network;
    return html`<section
      class="box-network"
      data-test="box-network"
      aria-labelledby="network-title"
    >
      <h2 id="network-title" tabindex="-1">${t("box_status.network.title")}</h2>
      ${
        network === null
          ? this.networkState === "failed"
            ? this.#inOutage(this.#networkError)
              ? nothing
              : html`<div class="load-error" data-test="network-load-error">
                  ${dashboardReadNotice(this.#networkError, () => this.#retryReads(["getBoxNetwork"]), t("box_status.network.failed"))}
                </div>`
            : this.#networkRead.render("box-network-loading", !this.#healthPending)
          : html`<dl>
                <dt>${t("box_status.network.wired")}</dt>
                <dd>
                  ${!network.wired.connected ? t("box_status.network.disconnected") : (network.wired.address ?? t("box_status.network.no_address"))}
                </dd>
                <dt>${t("box_status.network.wifi")}</dt>
                <dd>
                  ${network.wifi.connectedSsidHex === null ? t("box_status.network.disconnected") : ssidName(network.wifi.connectedSsidHex)}
                </dd>
                <dt>${t("box_status.network.saved")}</dt>
                <dd>
                  ${network.wifi.savedSsidHex === null ? t("box_status.network.not_reported") : ssidName(network.wifi.savedSsidHex)}
                </dd>
              </dl>
              ${network.change ? html`<p role="status">${networkOutcome(network)}</p>` : nothing}
              <div class="actions">
                <wt-button
                  data-test="wifi-scan"
                  variant="secondary"
                  ?disabled=${this.#networkBusy()}
                  @click=${() => this.renderRoot.querySelector("dashboard-box-wifi-dialog")?.show(network.wired.connected)}
                  >${t("box_status.network.scan")}</wt-button
                >
                ${
                  network.wifi.savedSsidHex === null
                    ? nothing
                    : html`<wt-button
                        data-test="wifi-forget"
                        variant="secondary"
                        ?disabled=${this.#networkBusy()}
                        @click=${() => {
                          this.forgetError = "";
                          this.forgetTarget = {
                            ssidHex: network.wifi.savedSsidHex!,
                            wired: network.wired.connected,
                          };
                        }}
                        >${t("box_status.network.forget")}</wt-button
                      >`
                }
              </div>`
      }
      ${this.networkAccepted ? html`<p role="status">${t("box_status.network.accepted")}</p>` : nothing}
      <a href=${guideHref("box-status.network")} target="_blank" rel="noopener"
        >${t("box_status.network.guide")}</a
      >
    </section>`;
  }

  override render(): TemplateResult {
    return html`
      <h1 class="title" tabindex="-1">${t("box_status.title")}</h1>
      ${this.#renderError()} ${this.#renderBody()}
      ${
        this.canManageUpgrades
          ? html`<div class="box-upgrades">
              <wt-button
                variant="secondary"
                data-test="automatic-upgrades"
                @click=${(event: Event) =>
                  this.renderRoot
                    .querySelector("dashboard-upgrade-settings-dialog")
                    ?.show(event.currentTarget as HTMLElement)}
                >${t("box_status.upgrade_settings.title")}</wt-button
              >
              <dashboard-upgrade-settings-dialog
                @upgrades-paused=${() => {
                  this.#upgradeEpoch++;
                  if (this.health?.upgradeBackup) {
                    const next = { ...this.health };
                    delete next.upgradeBackup;
                    this.health = next;
                  }
                }}
                .api=${this.api}
              ></dashboard-upgrade-settings-dialog>
            </div>`
          : nothing
      }
      ${this.#renderNetwork()} ${this.#renderRestart()} ${this.#renderShutdown()}
      ${this.#upgradeDialog()} ${this.#renderClockCheckDialog()} ${this.#renderRestartDialog()}
      ${this.#renderForgetDialog()}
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
