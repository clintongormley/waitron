import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { createRef, ref } from "lit/directives/ref.js";
import {
  actionRowStyles,
  invalidFieldsMessage,
  signInInPlace,
  type DashboardPermissionContinuation,
  type GoLiveCertificate,
  type GoLiveCertificateRow,
  type GoLiveCertificateRowState,
} from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import {
  FormFeedback,
  TickingClock,
  baseStyles,
  bottomMessage,
  draftScopeFor,
  formMessage,
  formMessageStyles,
  pageTitleStyles,
  tickListStyles,
  type DraftScope,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { focusAsHeading } from "@waitron/ui/src/heading-focus.js";
import type { OpenTask } from "../api/backup-api.js";
import type { DashboardApi } from "../api/client.js";
import type { GoLiveForm, GoLivePage, GoLiveView } from "../api/servers-api.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { boxTimeWord } from "@waitron/ui/src/i18n/box-time.js";
import {
  clockDoneWords,
  readBoxTime,
  SESSION_IDLE_MS,
  setRefusalReason,
  setRefusal,
  STILL_SHOWN_WITHIN_MS,
} from "./box-status-clock.js";
import { boxStatusAbsoluteTime } from "./box-status-rows.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { answeredByBox } from "../widgets/new-recovery-pack.js";
import { refusalActionStyles } from "../widgets/refusal-action.js";
import { settingsCardStyles } from "../widgets/settings-card.js";
import { openCloudButton } from "./cloud-venue-refused.js";
import {
  asRefusal,
  DETAILS,
  failureKey,
  goLiveAction,
  goLiveCause,
  lacksTheRight,
  lostTheRight,
  sameDetails,
  type GoLiveAction,
  type GoLiveCause,
  type GoLiveError,
} from "./go-live-causes.js";
import { beforeAskingAgain, focusMainButton, mustStack, onceBack } from "./go-live-buttons.js";
import { goLiveDeleted } from "./go-live-deleted.js";
import { GoLiveLetters } from "./go-live-letters.js";
import "./go-live-pack.js";
import { progressStepsStyles } from "@waitron/ui/src/progress-steps.js";
import {
  ALL_STEPS,
  goLiveSteps,
  UNKNOWN,
  startFailed,
  type GoLiveEnded,
} from "./go-live-progress.js";
import { staffPersonHref } from "./staff-address.js";

const contributed = DASHBOARD_MODULES.find((module) => module.goLiveCause)?.goLiveCause;

/** What a sign-in for the way back hands over: whoever takes it goes back. */
const GO_BACK = "go-live.back";
type TimeAction = boolean | "set" | "after-set";

/** Going live on the same box, from the form to the recovery pack. Emits `go-live-cancelled` when the person goes back to Preparation, with the form empty, and
 * `go-live-done` when they go to the live Dashboard. From the pack page its detail is the report of
 * the pack's use, if one was sent; a full page load meanwhile drops the report's second try. */
@customElement("dashboard-go-live")
export class GoLiveScreen extends LitElement {
  static override styles = [
    FirstListRead.styles,
    progressStepsStyles,
    baseStyles,
    pageTitleStyles,
    dashboardReadNoticeStyles,
    tickListStyles,
    formMessageStyles,
    refusalActionStyles,
    settingsCardStyles,
    actionRowStyles,
    GoLiveLetters.styles,
    css`
      :host {
        display: block;
        max-width: var(--wt-form-max-width);
        margin-inline: auto;
        overflow-wrap: anywhere;
        --wt-form-actions-surface: var(--wt-color-bg);
        --wt-form-actions-in-place: true;
      }
      h1,
      p {
        margin: 0 0 var(--wt-space-3);
      }
      h2 {
        margin: 0 0 var(--wt-space-2);
        font-size: var(--wt-font-size-lg);
      }
      ol + h2 {
        margin-block-start: var(--wt-space-5);
      }
      .lead {
        margin-block-end: var(--wt-space-4);
      }
      .settings-card + .settings-card {
        margin-block-start: var(--wt-space-4);
      }
      .settings-card + :not(.settings-card) {
        margin-block-start: var(--wt-space-5);
      }
      .business,
      .settings-card h2 {
        margin: 0;
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
        line-height: 1.3;
      }
      .settings-card p:not(:where(.switch-hint)) {
        margin: 0;
      }
      .settings-card h2 + p {
        margin-block-start: var(--wt-space-1);
      }
      .caption {
        color: var(--wt-color-text-muted);
      }
      .kept {
        margin-block-start: var(--wt-space-3);
      }
      .settings-card .apart {
        margin-block-start: var(--wt-space-3);
        padding-block-start: var(--wt-space-3);
        border-block-start: 1px solid var(--wt-color-border);
      }
      .agree {
        margin-block: var(--wt-space-3) calc(-1 * var(--wt-space-2));
        padding-block-start: var(--wt-space-2);
        border-block-start: 1px solid var(--wt-color-border);
      }
      wt-button[variant="link"] {
        margin-block-start: calc(-1 * var(--wt-space-4));
      }
      .value,
      strong {
        font-variant-numeric: tabular-nums;
      }
      a {
        display: inline-flex;
        align-items: center;
        min-height: var(--wt-tap-min);
        color: var(--wt-color-primary-text);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  /** Another value is another sign-in: the page starts afresh. */
  @property() sessionKey = "";
  @property({ attribute: false }) safeMode = false;
  /** Who is signed in. */
  @property() personId?: string;
  @property() venueName = "";
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  /** The tax module's row and window; without them Change leads to Venue settings. */
  @property({ attribute: false }) certificate?: GoLiveCertificate;
  @property({ attribute: false }) page: Pick<Location, "assign"> = location;
  @state() private form?: GoLiveForm;
  /** A failed read, in the form's place. */
  @state() private failedRead?: { error: unknown };
  /** Why going live cannot start: above the form's buttons, or alone where there is no form. After a
   * run, why the way back did not work. */
  @state() private refused?: GoLiveError;
  /** The `refused` that says why the window did not open. */
  #notOpened?: GoLiveError;
  @state() private clocks?: { box: number; at: number };
  @state() private timeState?: "signed-out" | "both" | "box" | "different";
  @state() private clockError?: () => string;
  @state() private understood = false;
  @state() private busy: boolean | "check" | "set" = false;
  /** The answer to the press is lost, and the box does not say what became of it. */
  @state() private unreachable = false;
  /** The window's last Save put in a certificate. */
  @state() private installed = false;
  /** The button whose window is being opened. */
  @state() private opening?: "details" | "file";
  /** Going live runs: the box's answer that said so. */
  @state() private run?: GoLiveView;
  /** The run failed, or the person may no longer follow one that may go on. */
  @state() private ended?: Exclude<GoLiveEnded, { live: true }>;
  /** The failure's own action no longer helps, or the person is back from the Cloud account. */
  @state() private mayStart = false;
  /** The restaurant is live: "live" at the end of the run, "again" when opened later. */
  @state() private checkingLive?: "live" | "again";
  @state() private live?: "live" | "again";
  /** Cancel and the button beside it do not fit on one line. */
  @state() private stacked = false;
  readonly #row = createRef<GoLiveCertificateRow>();
  readonly #feedback = new FormFeedback(this);
  readonly #firstRead = new FirstListRead(
    this,
    () =>
      !this.checkingLive &&
      ![this.form, this.failedRead, this.refused, this.run, this.ended, this.live].some(Boolean),
  );
  /** Watches the heading: as wide as the buttons' row, and stacking never changes its size. */
  readonly #width = new ResizeObserver(() => void this.#fitButtons());
  readonly #letters = new GoLiveLetters(this, () => this.#scope?.changed());
  #scope?: DraftScope<boolean>;
  #generation = 0;
  /** The failed run this page has told of, until it follows another or opens again. */
  #failure?: GoLiveCertificateRowState["failure"];
  readonly #watch = (heading?: Element) =>
    heading ? this.#width.observe(heading) : this.#width.disconnect();

  constructor() {
    super();
    new LocaleChangeController(this);
    new TickingClock(this, 1000, () => !!this.clocks);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#scope = draftScopeFor(this, {
      id: this,
      current: () => this.understood || (!!this.form && this.#letters.edited),
      snapshot: (understood: boolean) => understood,
      equal: (a, b) => a === b,
      restore: () => {
        this.understood = false;
        this.#letters.restore();
      },
    }).scope;
    // The first update starts the first read.
    if (this.hasUpdated) void this.#load();
  }

  override disconnectedCallback(): void {
    this.#generation++;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#failure = undefined;
    this.#letters.forget();
    super.disconnectedCallback();
  }

  override willUpdate(was: PropertyValues): void {
    if (was.has("api") || was.has("sessionKey")) {
      this.#failure = undefined;
      void this.#load();
    } else if (was.get("safeMode")) void this.#safeModeEnded();
  }

  /** Only why going live cannot start is out of date. The restart made the box forget a failed run. */
  async #safeModeEnded(): Promise<void> {
    const { ended } = this;
    const going = !ended && this.run;
    if ([this.form, this.clocks, going, this.checkingLive, this.live].some(Boolean)) return;
    const other = ended && "failed" in ended && paramsOf(ended.failed)?.reason !== "safe_mode";
    await (other && !ended.stopped ? this.#end(ended, true) : this.#load());
  }

  override updated(): void {
    void this.#fitButtons();
  }

  async #focusHeading(): Promise<void> {
    await this.updateComplete;
    const heading = this.renderRoot.querySelector<HTMLElement>(this.checkingLive ? "h2" : "h1");
    const hidden = this.shadowRoot?.activeElement?.closest("[hidden]");
    if (heading && (hidden || document.activeElement === document.body)) focusAsHeading(heading);
  }

  async #fitButtons(): Promise<void> {
    const row = this.renderRoot.querySelector("wt-form-actions");
    if (row) this.stacked = await mustStack(row);
  }

  /** `retried` from the failed read's own button, which places the focus itself. */
  async #load(retried = false, page?: GoLivePage): Promise<void> {
    const generation = ++this.#generation;
    this.#dropForm();
    this.clocks = undefined;
    this.timeState = undefined;
    this.clockError = undefined;
    this.failedRead = this.refused = this.run = undefined;
    // While Preparation stays closed, the failure stands until the box says otherwise.
    if (!(this.ended && "failed" in this.ended && this.ended.stopped)) this.ended = undefined;
    this.checkingLive = undefined;
    this.live = undefined;
    this.installed = false;
    this.#feedback.reset();
    await this.#read(false, page);
    if (!retried && generation === this.#generation) await this.#focusHeading();
  }

  /** `pressed`: Go live was pressed and its answer lost, so this asks what became of it. `reread`:
   * why the page reads again without being opened. */
  async #read(pressed = false, answer?: GoLivePage, reread?: "press" | "window"): Promise<void> {
    const generation = this.#generation;
    try {
      const run = await this.api.getGoLive();
      if (generation !== this.#generation) return;
      this.ended = undefined;
      if (run.status === "running" || run.status === "saved") return this.#follow(run);
      const stopped = run.shutdown.goLive === true;
      const failed = run.error ?? UNKNOWN;
      const validSince =
        !pressed && run.pressed?.certificateAccepted && contributed?.(failed, "failed");
      const told = validSince || failureKey(failed) === failureKey(this.#failure?.error);
      if (told) this.#failure = { error: failed, pressed: run.pressed };
      if (stopped || (run.status === "failed" && !told)) {
        await this.#fail({ failed, stopped, pressed: run.pressed }, !pressed);
        if (stopped && this.permissionContinuation?.takeHandOver(GO_BACK)) await this.#goBack();
        return;
      }
      const { api } = this;
      const page =
        answer ??
        (await (pressed || reread ? api.getGoLivePage(pressed, true) : api.getGoLivePage(false)));
      if (generation !== this.#generation) return;
      if ("running" in page) return this.#follow({ ...run, status: "running" });
      if ("live" in page) return await this.#opened(pressed);
      if (this.form && !("legalName" in page)) this.#dropForm();
      if (
        this.form &&
        !reread &&
        "legalName" in page &&
        (this.form.legalName !== page.legalName || this.form.taxId !== page.taxId)
      ) {
        this.understood = false;
        this.#feedback.reset();
        this.refused = { code: "go_live.refused", params: { reason: "details_changed" } };
        this.#scope?.changed();
      }
      this.form = "legalName" in page ? page : undefined;
      if (this.form) this.#letters.open(this.form.letters, run.status === "failed");
      if (this.form && this.certificate?.needed(this.#certificateState(this.form))) {
        this.understood = false;
      }
      this.#scope?.changed();
      if ("refusal" in page) this.refused = page.refusal;
      else if (!this.form) this.failedRead = { error: page };
    } catch (error) {
      if (generation !== this.#generation || this.ended) return;
      const refused = asRefusal(error);
      if (pressed && !lacksTheRight(refused.code)) {
        this.unreachable = !answeredByBox(error);
        const over = await startFailed(this.api, error);
        if (generation !== this.#generation) return;
        if (over) {
          this.#generation++;
          // The tick is given up, so the browser asks nothing.
          this.#scope?.commit(true);
          return this.page.assign("/");
        }
        await beforeAskingAgain();
        return generation === this.#generation ? this.#read(pressed) : undefined;
      }
      if (this.#cause(refused).action === "sign_in_administrator") {
        this.form = undefined;
        this.refused = refused;
      } else if (!this.form || reread === "window") {
        this.form = undefined;
        this.failedRead = { error };
      }
    }
  }

  /** The tick is not kept, so leaving asks no question. */
  #dropForm(): void {
    this.understood = false;
    this.form = undefined;
    this.busy = false;
    this.unreachable = false;
    this.#scope?.commit(false);
  }

  #follow(run: GoLiveView): void {
    this.#dropForm();
    this.#failure = undefined;
    this.run = run;
  }

  /** The restaurant is live already. */
  async #opened(pressed: boolean): Promise<void> {
    const generation = this.#generation;
    // The Dashboard's own list offers the pack too, so an answer that fails leads there.
    const open = pressed || (await this.api.getStillToDo().catch((): OpenTask[] => []));
    if (generation !== this.#generation) return;
    if (open !== true && !open.includes("pack")) return this.#emit("go-live-done");
    this.#dropForm();
    await this.#liveTime(pressed ? "live" : "again");
  }

  async #end(ended: GoLiveEnded, opened = false): Promise<void> {
    if ("failed" in ended) await this.#fail(ended, opened);
    else if ("live" in ended) await this.#liveTime("live");
    else this.ended = ended;
    await this.#focusHeading();
  }

  async #fail(ended: Extract<GoLiveEnded, { failed: unknown }>, opened = false): Promise<void> {
    const generation = this.#generation;
    this.#dropForm();
    this.refused = undefined;
    this.mayStart = false;
    if (!ended.stopped) {
      const page = await this.api.getGoLivePage(true).catch(() => undefined);
      if (generation !== this.#generation) return;
      const now = page && "refusal" in page ? page.refusal : undefined;
      // The same cause still, with what can be freed counted by now.
      if (now && failureKey(now) === failureKey(ended.failed)) ended = { ...ended, failed: now };
      const own = this.#cause(ended.failed, "failed").action;
      // The box cannot tell that the tax agency would refuse the same details again.
      const same = own === "change_details" && sameDetails(page, ended.pressed);
      this.mayStart = opened && !!page && (now ? this.#cause(now).action !== own : !same);
    }
    this.#failure = { error: ended.failed, pressed: ended.pressed };
    this.#letters.failed = true;
    this.ended = ended;
  }

  /** Opens Preparation again. */
  async #goBack(): Promise<void> {
    if (this.busy) return;
    const generation = this.#generation;
    this.busy = true;
    this.refused = undefined;
    try {
      await this.api.cancelBoxShutdown();
      if (generation === this.#generation) this.#emit("go-live-cancelled");
    } catch (error) {
      if (generation !== this.#generation) return;
      this.busy = false;
      const continuation = this.permissionContinuation;
      if (continuation && lacksTheRight(codeOf(error))) await this.#signInToGoBack(continuation);
      else this.refused = asRefusal(error);
    }
  }

  /** A sign-in can start the page afresh, and then `#read` takes the hand-over. */
  async #signInToGoBack(continuation: DashboardPermissionContinuation): Promise<void> {
    const handOver = { key: GO_BACK, value: true };
    const outcome = await signInInPlace(
      continuation,
      "node.manage",
      "permission_sign_in.go_back",
      handOver,
    );
    if (outcome !== "signed-in" || !this.isConnected) return;
    if (continuation.takeHandOver(GO_BACK)) await this.#goBack();
  }

  #emit(name: "go-live-cancelled" | "go-live-done"): void {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
  }

  #cause(error: GoLiveError, when: "before" | "failed" = "before", shown?: GoLiveView["pressed"]) {
    const { legalName = "", taxId = "" } = shown ?? this.form ?? {};
    return goLiveCause(error, { when, legalName, taxId, contributed });
  }

  async #signIn(continuation: DashboardPermissionContinuation): Promise<void> {
    const generation = this.#generation;
    const outcome = await signInInPlace(continuation, "node.manage", "permission_sign_in.go_live");
    // Another generation has read again already, or is no longer on the page.
    if (outcome === "signed-in" && generation === this.#generation) await this.#load();
  }

  async #press(): Promise<void> {
    if (this.busy || !this.form) return;
    this.#feedback.press();
    this.#letters.tidy();
    this.clockError = undefined;
    this.refused = undefined;
    this.installed = false;
    if (!this.understood || this.#letters.error) {
      await this.#feedback.focus(this.renderRoot);
      return;
    }
    const generation = this.#generation;
    const { legalName, taxId } = this.form;
    const letters = this.#letters.sent;
    this.busy = true;
    try {
      const run = await this.api.goLive({ shown: { legalName, taxId }, letters });
      if (generation !== this.#generation) return;
      // An answer cut off before its first letter reads as no body.
      if (!run) throw UNKNOWN;
      this.#follow(run);
      await this.#focusHeading();
    } catch (error) {
      if (generation !== this.#generation) return;
      const cancelled = codeOf(error) === "management_session.proof_required";
      const running = paramsOf(error)?.reason === "running";
      if (running || (!cancelled && !answeredByBox(error))) {
        await this.#read(true);
        if (generation !== this.#generation) return;
        if (!this.form) {
          this.#dropForm();
          return await this.#focusHeading();
        }
        this.unreachable = this.busy = false;
        this.refused = asRefusal(error);
        return;
      }
      this.busy = false;
      // The person closed the sign-in that the press asked for.
      if (cancelled) return;
      this.refused = asRefusal(error);
      if (paramsOf(error)?.reason === "details_changed") await this.#readAgain();
    }
  }

  /** The details may have changed, so nobody has agreed to what is drawn next. Where they cannot be
   * read after a refused press the old ones stay drawn, and the box refuses them again. */
  async #readAgain(afterWindow?: { installed: boolean }): Promise<void> {
    const generation = this.#generation;
    this.understood = false;
    this.installed = false;
    this.#feedback.reset();
    this.#scope?.changed();
    this.busy = true;
    await this.#read(false, undefined, afterWindow ? "window" : "press");
    if (generation !== this.#generation) return;
    this.busy = false;
    this.installed = !!afterWindow?.installed;
    if (afterWindow || !this.form) await this.#focusHeading();
    await this.updateComplete;
  }

  async #openWindow(step: "details" | "file", event: Event): Promise<void> {
    if (this.opening) return;
    const button = event.currentTarget as HTMLElement;
    this.opening = step;
    await this.#row.value?.open(step, button);
    this.opening = undefined;
  }

  #cancel(): void {
    this.understood = false;
    this.#letters.restore();
    this.#scope?.changed();
    this.#emit("go-live-cancelled");
  }

  /** The person may put the Cloud account right meanwhile, which this page cannot tell. */
  #awaitReturn(): void {
    const generation = this.#generation;
    onceBack(async () => {
      if (generation !== this.#generation) return;
      const focused = !!this.shadowRoot!.activeElement?.matches("#cloud-account");
      this.mayStart = true;
      if (focused) await focusMainButton(this);
    });
  }

  /** The control for `action`; nothing where there is none to give. */
  #action(action: GoLiveAction | undefined, variant: "primary" | "secondary", account?: string) {
    if (action === undefined) return nothing;
    if (action === "open_cloud")
      return account ? openCloudButton(account, variant, () => this.#awaitReturn()) : nothing;
    const { label, page: address } = goLiveAction(action);
    const button = (press: () => unknown) =>
      html`<wt-button variant=${variant} ?loading=${this.busy === "check"} @click=${press}
        >${label}</wt-button
      >`;
    if (action === "check_time") return button(() => this.#checkTime());
    if (action === "try_again" || action === "start_again") return button(() => this.#load());
    const continuation = this.permissionContinuation;
    if (action === "sign_in_administrator")
      return continuation ? button(() => this.#signIn(continuation)) : nothing;
    const page = action === "users" && this.personId ? staffPersonHref(this.personId) : address;
    return page ? html`<wt-button variant=${variant} href=${page}>${label}</wt-button>` : nothing;
  }

  async #liveTime(opened: "live" | "again", action: TimeAction = false): Promise<void> {
    if (this.busy) return;
    const generation = this.#generation;
    this.busy = typeof action === "string" ? "set" : "check";
    try {
      const { clock } = await this.api.getBoxHealth();
      if (generation !== this.#generation) return;
      this.refused = undefined;
      if (clock.waiting && clock.waiting.cause !== "identity_change") {
        const { challengeId, reading } = await readBoxTime(this.api);
        if (generation !== this.#generation) return;
        const shown = this.clocks;
        const at = performance.now();
        this.clocks = { box: reading.boxAt, at };
        this.clockError = undefined;
        this.timeState = reading.agrees ? undefined : "different";
        if (action === "set" && !reading.agrees) {
          const { stepMs } = await this.api.clockSet({ challengeId, deviceAt: Date.now() });
          if (generation !== this.#generation) return;
          if (Math.abs(stepMs) > SESSION_IDLE_MS) {
            this.clocks = undefined;
            this.timeState = "signed-out";
            return;
          }
          this.busy = false;
          return await this.#liveTime(opened, "after-set");
        } else if (
          action === true &&
          reading.agrees &&
          shown &&
          Math.abs(reading.boxAt - (shown.box + at - shown.at)) <= STILL_SHOWN_WITHIN_MS
        )
          await this.api.clockConfirm({ challengeId, asShown: true });
        else return;
        if (generation !== this.#generation) return;
      }
      this.clocks = undefined;
      this.live = opened;
    } catch (error) {
      if (generation !== this.#generation) return;
      this.clocks = undefined;
      if (setRefusalReason(error) === "agrees") {
        this.busy = false;
        return await this.#liveTime(opened, "after-set");
      }
      if (lacksTheRight(codeOf(error))) this.refused = asRefusal(error);
      this.clockError = () => (this.refused ? lostTheRight().text : setRefusal(error));
    } finally {
      if (generation === this.#generation) {
        this.busy = false;
        this.checkingLive = this.live ? undefined : opened;
        this.run = undefined;
        if (!this.live) await this.#focusHeading();
      }
    }
  }

  async #resume(page?: GoLivePage) {
    if (!this.form) return this.#load(false, page);
    this.clocks = undefined;
    this.clockError = this.refused = undefined;
    await this.#read(false, page);
    await this.#focusHeading();
  }

  get #notice() {
    if (this.timeState === "signed-out") return html`<p>${clockDoneWords("set-sign-in")}</p>`;
  }

  async #checkTime(confirm: TimeAction = false): Promise<void> {
    if (this.busy) return;
    if (this.timeState === "signed-out") this.timeState = undefined;
    if (this.checkingLive) return this.#liveTime(this.checkingLive, confirm);
    const generation = this.#generation;
    this.busy = typeof confirm === "string" ? "set" : "check";
    try {
      if (!confirm || confirm === "after-set") {
        const page = await this.api.getGoLivePage();
        if (generation !== this.#generation) return;
        if (!("refusal" in page) || this.#cause(page.refusal).action !== "check_time")
          return await this.#resume(page);
      }
      const { challengeId, boxAt } = await this.api.goLiveClockChallenge();
      if (generation !== this.#generation) return;
      const shown = this.clocks;
      const device = Date.now();
      this.clockError = undefined;
      this.clocks = { box: boxAt, at: performance.now() };
      this.timeState = Math.abs(boxAt - device) > 30_000 ? "different" : undefined;
      if (confirm === "set" && this.timeState === "different") {
        const { result } = await this.api.setGoLiveClock(challengeId, device);
        if (generation !== this.#generation) return;
        if (result === "set" && Math.abs(boxAt - device) > SESSION_IDLE_MS) {
          this.clocks = undefined;
          this.timeState = "signed-out";
        } else if (result === "set" || result === "agrees" || result === "synchronised") {
          this.busy = false;
          return await this.#checkTime("after-set");
        } else if (result === "same_machine") {
          this.timeState = "box";
        } else {
          this.clocks = undefined;
          this.clockError = () =>
            setRefusal({
              code:
                result === "refused" || result === "unverified"
                  ? "clock.set_failed"
                  : "clock.set_refused",
              params: { reason: result },
            });
        }
        return await this.#focusHeading();
      }
      if (
        confirm !== true ||
        this.timeState ||
        !shown ||
        Math.abs(boxAt - (shown.box + this.clocks.at - shown.at)) > STILL_SHOWN_WITHIN_MS
      )
        return await this.#focusHeading();
      const { result } = await this.api.confirmGoLiveClock(challengeId, device);
      if (generation !== this.#generation) return;
      if (result === "confirmed") return await this.#resume();
      if (result === "same_machine") {
        this.timeState = "box";
        await this.#focusHeading();
      } else if (result === "differs") this.timeState = "different";
      else
        this.clockError = () =>
          result === "boot_unavailable"
            ? this.#cause({ code: "go_live.refused", params: { reason: "time_not_synchronised" } })
                .text
            : codeMessage("server.internal");
    } catch (error) {
      if (generation !== this.#generation || codeOf(error) === "management_session.proof_required")
        return;
      const refusal = asRefusal(error);
      if (this.#cause(refusal).action === "sign_in_administrator") {
        this.form = undefined;
        this.clocks = undefined;
        this.clockError = undefined;
        this.refused = refusal;
        await this.#focusHeading();
        return;
      }
      this.clockError = () =>
        paramsOf(error)?.reason === "running" ? t("go_live.clock_busy") : this.#cause(refusal).text;
      await this.#focusHeading();
    } finally {
      if (generation === this.#generation) this.busy = false;
    }
  }

  #checkButton(confirm = false, secondary = false) {
    return html`<wt-button
      variant=${secondary ? "secondary" : "primary"}
      ?loading=${this.busy === "check"}
      ?disabled=${this.busy === "set"}
      @click=${() => this.#checkTime(confirm)}
      >${confirm ? t("go_live.confirm_time") : boxTimeWord(currentLocale(), "box_time.check_again")}</wt-button
    >`;
  }

  #times({ box, at }: { box: number; at: number }) {
    const onBox = this.timeState === "box";
    const both = this.timeState === "both";
    const different = this.timeState === "different";
    const seconds = different || both;
    const offerSet = different && !this.clockError;
    const confirm = !this.timeState && !this.clockError;
    const words = (key: Parameters<typeof boxTimeWord>[1]) => boxTimeWord(currentLocale(), key);
    const reason = onBox ? words("box_time.on_box") : different ? t("go_live.time_wrong") : "";
    const intro = both ? words("box_time.correct_device") : confirm ? t("go_live.time_intro") : "";
    return html`${intro ? html`<p>${intro}</p>` : nothing}
      <p>
        ${t("go_live.box_time")}<br /><strong
          >${boxStatusAbsoluteTime(box + performance.now() - at, seconds)}</strong
        >
      </p>
      <p>
        ${t("go_live.device_time")}<br /><strong
          >${boxStatusAbsoluteTime(Date.now(), seconds)}</strong
        >
      </p>
      ${formMessage(this.clockError?.() || (this.checkingLive ? reason : reason ? fill("go_live.cannot_start", { cause: reason }) : t("go_live.time_needed")))}
      ${
        both || onBox
          ? nothing
          : html`<wt-button
              variant="link"
              ?disabled=${this.busy}
              @click=${() => {
                this.clockError = undefined;
                this.timeState = "both";
                void this.#focusHeading();
              }}
              >${words("box_time.both_wrong")}</wt-button
            >`
      }
      <wt-form-actions .stacked=${this.stacked}>
        ${this.checkingLive ? nothing : this.#cancelButton()}
        ${onBox ? nothing : this.#checkButton(confirm, offerSet)}
        ${offerSet ? html`<wt-button data-test="set-clock" variant="primary" ?loading=${this.busy === "set"} ?disabled=${this.busy === "check"} @click=${() => this.#checkTime("set")}>${t("go_live.set_time")}</wt-button>` : nothing}
      </wt-form-actions>`;
  }

  #cancelButton() {
    return html`<wt-button
      slot="cancel"
      variant="secondary"
      ?disabled=${this.busy}
      @click=${() => this.#cancel()}
      >${t("action.cancel")}</wt-button
    >`;
  }

  #refusal({ text, action }: GoLiveCause) {
    return html`${this.#notice}<wt-form-actions
        .error=${this.timeState === "signed-out" ? "" : this.clockError?.() || text}
        .stacked=${this.stacked}
        >${this.#cancelButton()}${this.#action(action, "primary")}</wt-form-actions
      >`;
  }

  #ended(ended: Exclude<GoLiveEnded, { live: true }>) {
    if ("refused" in ended) return this.#refusal(lostTheRight());
    const { failed, stopped, pressed } = ended;
    const { text, action: own, account } = this.#cause(failed, "failed", pressed);
    const action = this.mayStart ? "start_again" : own;
    // While the box is stopped no other page can save anything.
    const helps = !stopped || action === "free_space" || action === "see_space";
    const way = helps ? this.#action(action, "primary", account) : nothing;
    const { refused } = this;
    const error = refused ? codeMessage(refused.code, currentLocale(), refused.params) : text;
    return html`<wt-form-actions .error=${this.clockError?.() || error} .stacked=${this.stacked}
      ><wt-button
        data-test="back"
        slot=${helps ? "cancel" : nothing}
        variant=${helps ? "secondary" : "primary"}
        href=${stopped ? nothing : "/overview"}
        ?loading=${this.busy}
        @click=${() => stopped && void this.#goBack()}
        >${t("go_live.back")}</wt-button
      >${way}</wt-form-actions
    >`;
  }

  #certificateState({ certificate, legalName, taxId }: GoLiveForm): GoLiveCertificateRowState {
    return {
      ...{ certificate, legalName, taxId, failure: this.#failure },
      busy: !!this.busy,
      installed: this.installed,
      readAgain: (installed) => {
        this.refused = undefined;
        this.clockError = undefined;
        return this.#readAgain({ installed });
      },
      openFailed: (error) => {
        this.refused = this.#notOpened = asRefusal(error);
      },
      opened: () => {
        if (this.refused === this.#notOpened) this.refused = undefined;
      },
    };
  }

  #business(form: GoLiveForm, needed: boolean) {
    return html`<section class="settings-card" aria-label=${t("venue_settings.card.business")}>
      <div class="action-row">
        <div class="fact">
          <div class="business">${form.legalName}</div>
          <div class="value">${t("venue_details.tax_id")} ${form.taxId}</div>
        </div>
        ${
          this.certificate
            ? html`<wt-button
                data-test="change-tax-details"
                variant="secondary"
                aria-label=${t("venue_details.change_tax_details")}
                ?disabled=${!!this.busy}
                ?loading=${this.opening === "details"}
                @click=${(event: Event) => this.#openWindow("details", event)}
                >${t("action.change")}</wt-button
              >`
            : html`<a href=${DETAILS}>${t("go_live.change")}</a>`
        }
      </div>
      ${needed ? nothing : this.#letters.render(this.#feedback.attempted, !!this.busy)}
      ${this.certificate?.render(this.#certificateState(form), this.#row)}
    </section>`;
  }

  #deleted({ stripe }: GoLiveForm) {
    return goLiveDeleted({
      stripe,
      understood: this.understood,
      attempted: this.#feedback.attempted,
      disabled: !!this.busy,
      change: (understood) => {
        this.understood = understood;
        this.#scope?.changed();
      },
    });
  }

  #form(form: GoLiveForm) {
    const needed = this.certificate?.needed(this.#certificateState(form));
    const cause = this.refused && this.#cause(this.refused);
    // Go live itself tries again.
    const way = cause?.action === "try_again" ? nothing : this.#action(cause?.action, "secondary");
    const text = this.unreachable
      ? readStateCopy(currentLocale()).unreachable
      : this.clockError?.() || (cause?.text ?? "");
    const { attempted } = this.#feedback;
    const wrong = !needed && attempted && this.#letters.error !== "";
    // The tick alone has no line.
    const count = wrong ? invalidFieldsMessage(this.understood ? 1 : 2) : "";
    return html`${this.#business(form, !!needed)}${needed ? nothing : this.#deleted(form)}
      ${
        way === nothing
          ? nothing
          : html`${this.#notice ?? formMessage(text)}
              <div class="refusal-action">${way}</div>`
      }
      <wt-form-actions
        .error=${bottomMessage(way === nothing ? text : "", count)}
        .stacked=${this.stacked}
      >
        ${this.#cancelButton()}
        ${
          needed
            ? html`<wt-button
                data-test="certificate-needed"
                variant="primary"
                ?disabled=${!!this.busy}
                ?loading=${this.opening === "file"}
                @click=${(event: Event) => this.#openWindow("file", event)}
                >${needed}</wt-button
              >`
            : html`<wt-button
                data-test="go-live"
                variant="primary"
                ?loading=${this.busy === true}
                ?disabled=${this.busy === "check" || (attempted && (!this.understood || wrong))}
                @click=${() => void this.#press()}
                >${t("go_live.title")}</wt-button
              >`
        }
      </wt-form-actions>`;
  }

  override render() {
    if (this.live)
      return html`<dashboard-go-live-pack
        .api=${this.api}
        .name=${this.venueName}
        .opened=${this.live}
      ></dashboard-go-live-pack>`;
    if (this.checkingLive)
      return html`<h1 ${ref(this.#watch)}>${t("go_live.running_title")}</h1>
        ${goLiveSteps(ALL_STEPS)}
        <h2>${boxTimeWord(currentLocale(), "box_time.title")}</h2>
        ${
          this.clocks
            ? this.#times(this.clocks)
            : html`${this.#notice}<wt-form-actions .error=${this.clockError?.()}>
                  ${this.refused ? this.#action("sign_in_administrator", "primary") : this.#checkButton()}
                </wt-form-actions>`
        }`;
    const lead = this.form?.certificate === null ? "go_live.lead_no_agency" : "go_live.lead";
    const heading = this.run || this.ended ? "go_live.running_title" : "go_live.title";
    return html`<h1 ${ref(this.#watch)}>${t(heading)}</h1>
      ${this.#firstRead.render()}
      ${
        this.clocks
          ? this.#times(this.clocks)
          : this.ended
            ? this.#ended(this.ended)
            : this.run
              ? html`<dashboard-go-live-progress
                  .api=${this.api}
                  .from=${this.run}
                  @go-live-ended=${({ detail }: CustomEvent<GoLiveEnded>) => this.#end(detail)}
                ></dashboard-go-live-progress>`
              : this.failedRead
                ? dashboardReadNotice(this.failedRead.error, () => this.#load(true))
                : this.form
                  ? html`<p class="lead">${t(lead)}</p>`
                  : this.refused
                    ? this.#refusal(this.#cause(this.refused))
                    : nothing
      }
      ${this.form ? html`<div ?hidden=${!!this.clocks}>${this.#form(this.form)}</div>` : nothing}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-go-live": GoLiveScreen;
  }
}
