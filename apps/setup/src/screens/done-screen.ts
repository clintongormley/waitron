import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  TickingClock,
  focusFirstInvalid,
  submitOnEnter,
  baseStyles,
  pageTitleStyles,
} from "@waitron/ui";
import { formatAbsoluteTime } from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-choice-row.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-master-key-box.js";
import "@waitron/ui/src/components/wt-spinner.js";
import { helpLinkStyles, introStyles, statusStyles } from "../form-styles.js";
import { modePill } from "../mode-pill.js";
import type { JoinCopyStage, SetupApi } from "../api/client.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import { markPackUsed, replacementPack } from "@waitron/dashboard-kit/src/replacement-pack.js";
import { initialOwnerWords } from "./initial-owner-strings.js";
import { wordsLanguage } from "../i18n/master-key-words.js";
import "@waitron/ui/src/components/wt-input.js";
import { currentLocale, format, passwordVisibility, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import "../widgets/box-label.js";

const packErrors = new Map<string, StringKey>([
  ["password.invalid", "done.pack.invalid"],
  ["password.throttled", "emergency.throttled"],
  ["storage.disk_full", "shell.configuration.disk_full"],
  ["management_session.expired", "done.pack.expired"],
  ["authorization.not_permitted", "done.pack.permission"],
  ["recovery.pack_connection_insecure", "shell.connection.provision_secure"],
]);

const HEADINGS = {
  none: "done.heading",
  bucket: "done.heading_rebuilt",
  archive: "done.heading_restored",
  cloud: "done.heading_restored",
} as const;

const EXTENDED_RESTART_MS = 10 * 60_000;

/** The waiting app's answer; its `confirmed` says whether it holds a confirmation the start has not refused. */
function waitingForClock(error: unknown): { confirmed: boolean } | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  if (error.code !== "server.waiting_for_clock") return undefined;
  const params =
    "params" in error ? (error.params as { confirmed?: unknown } | undefined) : undefined;
  return { confirmed: params?.confirmed === true };
}

type ClockAnswer = { result?: string; status?: string; deviceMs?: number; serverMs?: number };
type ClockNote =
  | "done.clock.on_box"
  | "done.clock.set_refused"
  | "done.clock.key_refused"
  | "done.clock.unanswered";
/** No answer to show: the key was refused, the request failed, or the screen left the page. */
type ClockMiss = "key_refused" | "failed" | "gone";

/** The JSON the page of a box whose start failed answers (`recovery-surface.ts`). */
function isRecoveryAnswer(answer: unknown): boolean {
  if (typeof answer !== "object" || answer === null) return false;
  const { failures, level } = answer as { failures?: unknown; level?: unknown };
  return typeof failures === "number" && typeof level === "string";
}

/**
 * A rejection that carries an HTTP status, or a body that would not parse, means something answered
 * at this address.
 */
function boxAnswered(error: unknown): boolean {
  if (error instanceof SyntaxError) return true;
  return typeof error === "object" && error !== null && "status" in error;
}

function isServerError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("status" in error)) return false;
  return typeof error.status === "number" && error.status >= 500;
}

@customElement("setup-done-screen")
export class SetupDoneScreen extends LitElement {
  static override styles = [
    helpLinkStyles,
    baseStyles,
    pageTitleStyles,
    statusStyles,
    introStyles,
    css`
      :host {
        display: block;
      }
      .mode {
        margin: 0 0 var(--wt-space-3);
      }
      .intro {
        margin: 0 0 var(--wt-space-4);
      }
      .restart-status {
        overflow-wrap: anywhere;
      }
      .choices,
      wt-card {
        margin: var(--wt-space-4) 0;
      }
      wt-card p {
        margin: 0 0 var(--wt-space-2);
      }
      wt-card ul {
        margin: 0;
      }
      .tasks {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: var(--wt-space-3);
      }
      .tasks li {
        display: flex;
        gap: var(--wt-space-3);
        align-items: flex-start;
      }
      .tasks p {
        margin: var(--wt-space-1) 0 0;
        color: var(--wt-color-text-muted);
      }
      .task-label {
        font-weight: var(--wt-font-weight-bold);
      }
      .task-state {
        margin-inline-start: var(--wt-space-2);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .card-heading {
        margin: 0 0 var(--wt-space-2);
        font-size: var(--wt-font-size-lg);
      }
      .mark {
        flex: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        inline-size: var(--wt-space-5);
        block-size: var(--wt-space-5);
        border: 2px solid var(--wt-color-text-muted);
        border-radius: var(--wt-radius-full);
        font-weight: var(--wt-font-weight-bold);
      }
      .in_progress .mark {
        border-color: var(--wt-color-primary);
      }
      .done .mark {
        border-color: var(--wt-color-success);
        background: var(--wt-color-success);
        color: var(--wt-color-on-success);
      }
      .ended .mark {
        border-color: var(--wt-color-text);
      }
      .ended .mark::before {
        content: "";
        inline-size: var(--wt-space-2);
        border-block-start: 2px solid currentColor;
      }
      .tasks .join-ended-help {
        color: var(--wt-color-text);
      }
      .tasks .join-ended-help,
      .tasks .join-ended-restart {
        margin-block-start: var(--wt-space-3);
      }
      .clock dl {
        margin: 0 0 var(--wt-space-3);
      }
      .clock dd {
        margin: 0 0 var(--wt-space-2);
        font-weight: var(--wt-font-weight-bold);
      }
      .clock {
        --wt-form-actions-in-place: true;
      }
      wt-input[name="password"] {
        margin-block-end: var(--wt-space-4);
      }
      .pack-warning {
        margin: var(--wt-space-3) 0;
        padding: var(--wt-space-3) var(--wt-space-4);
        border-inline-start: var(--wt-space-1) solid var(--wt-color-warning);
        border-radius: var(--wt-radius-sm);
        background: var(--wt-color-surface);
      }
    `,
  ];

  @property({ attribute: false }) api!: SetupApi;

  /** True after a successful adopt, where the box restarts as a joining spare, not a trading server. */
  @property({ type: Boolean }) mirrorJoin = false;

  @property({ attribute: false }) recoveryPackPdf?: string;
  #recoveryPackUrl?: string;
  @property({ attribute: false }) replacementEmail?: string;
  @state() private makingPack = false;
  @state() private retrySignOut?: () => Promise<void>;
  @state() private packError?: StringKey;

  /** The setup's new master key, as printed; the server keeps none, so this step shows it once. */
  @property({ attribute: false }) masterKey?: string;
  @property({ attribute: false }) masterKeyName?: string;

  @state() private packUsed = false;
  #packReceipt?: Promise<boolean>;
  @state() private packContinued = false;

  @property({ type: Boolean }) cloudStaffEmailUnavailable = false;
  @property() onboardingIntent?: "demo" | "prepare" | "live";

  /** Which restore ran, if one did: each re-issues the server's certificate for this machine's
   * addresses, so devices may need pointing at this server. */
  @property() restored?: "bucket" | "archive" | "cloud";

  /** The main box's Servers page, from the address typed to join; unset when it is not a URL. */
  @property({ attribute: false }) serversUrl?: string;

  /** This box's own address, which its label opens; unset when setup's answer did not name it. */
  @property({ attribute: false }) contactUrl?: string;

  /** Passed to the box's label; tests replace them. */
  @property({ attribute: false }) drawQr?: (page: string) => Promise<string>;
  @property({ attribute: false }) printFrame?: (view: Window) => void;

  /** A pause before the first poll so the box has begun its restart. */
  @property({ type: Number }) startDelayMs = 800;

  @property({ type: Number }) pollIntervalMs = 1500;

  /** How long a polling turn waits for the box’s answers. */
  @property({ type: Number }) requestTimeoutMs = 5000;

  /** When to say the restart is taking longer, or the joining page has lost the box. */
  @property({ type: Number }) lostAfterMs = 60_000;

  @property({ type: Number }) lostPollIntervalMs = 5000;

  /** In memory only, to confirm the restore's start's time; dropped once ready or off the page. */
  @property({ attribute: false }) nodeRecoveryKey?: string;

  @state() private ready = false;

  @state() private needsAttention = false;

  @state() private restartWait?: "slow" | "extended";

  @state() private labelPrinted = false;

  @state() private joined = false;

  @state() private lost = false;

  /** Never cleared, so the QR code task stays offered after a lost box answers as joining again. */
  @state() private revealed = false;

  @state() private copyStage?: JoinCopyStage | "removed";

  #openedAt = performance.now();

  /** The join request answered just before this screen shows, so its start counts as an answer. */
  #lastAnswerMs = Date.now();

  #joinRequest?: AbortController;

  @state() private startFailed = false;

  @state() private waitingForClock = false;

  @state() private clockTimes?: { deviceMs: number; serverMs: number };

  @state() private confirmed = false;

  /** Confirmations this screen has made; a poll sent before the latest one cannot report it. */
  #confirmations = 0;

  @state() private clockNote?: ClockNote;

  @state() private clockPress?: "confirm" | "set";

  /** Set when the latest comparison got no answer, so the next poll compares again. */
  #compareAgain = false;

  #compares = 0;

  /**
   * Moves on when the screen leaves the page or the start fails, so clock work begun before then
   * sends no keyed request and its answer is dropped.
   */
  #life = 0;

  readonly #pollClock = new TickingClock(this, undefined, undefined, { startOnConnect: false });

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate("recoveryPackPdf");
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has("recoveryPackPdf")) return;
    this.#releaseRecoveryPack();
    if (!this.isConnected || this.recoveryPackPdf === undefined) return;
    try {
      const bytes = Uint8Array.from(atob(this.recoveryPackPdf), (character) =>
        character.charCodeAt(0),
      );
      this.#recoveryPackUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    } catch {
      // The master key box then offers Copy alone.
    }
  }

  #releaseRecoveryPack(): void {
    if (this.#recoveryPackUrl !== undefined) URL.revokeObjectURL(this.#recoveryPackUrl);
    this.#recoveryPackUrl = undefined;
  }

  override firstUpdated(): void {
    const tick = this.mirrorJoin ? () => this.#joinTick() : () => this.#tick();
    this.#pollClock.schedule(() => void tick(), this.startDelayMs);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#life += 1;
    this.nodeRecoveryKey = undefined;
    this.#releaseRecoveryPack();
    this.#joinRequest?.abort();
  }

  async #joinTick(): Promise<void> {
    if (!this.isConnected || this.joined) return;
    const answer = await this.#askJoin();
    if (!this.isConnected) return;
    if (answer === "removed") {
      this.copyStage = answer;
      return;
    }
    if (answer === "none") {
      if (Date.now() - this.#lastAnswerMs >= this.lostAfterMs) this.lost = true;
    } else {
      this.#lastAnswerMs = Date.now();
      this.lost = false;
      this.joined = answer === "joined";
      if (answer !== "stage_unread")
        this.copyStage = answer === "joined" || answer === "answered" ? undefined : answer;
    }
    if (this.joined || this.lost) this.revealed = true;
    if (this.joined) return;
    this.#pollClock.schedule(
      () => void this.#joinTick(),
      this.lost ? this.lostPollIntervalMs : this.pollIntervalMs,
    );
  }

  /**
   * Asks the role probe, then, when the box refuses it (a box still joining has none:
   * boot.mirror-surface.test.ts:545), the status a box still joining answers. Each request is
   * abandoned after `requestTimeoutMs`, so one that never settles cannot stop the polling. The
   * refusal is itself an answer, so a status read that fails is `stage_unread`, not `none`.
   */
  async #askJoin(): Promise<
    "joined" | "answered" | "stage_unread" | "none" | "removed" | JoinCopyStage
  > {
    const controller = new AbortController();
    this.#joinRequest = controller;
    let limit: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      limit = setTimeout(() => {
        controller.abort();
        reject(new DOMException("No answer", "TimeoutError"));
      }, this.requestTimeoutMs);
    });
    try {
      const standing = await Promise.race([this.api.nodeStanding(controller.signal), deadline]);
      return standing === "serving-secondary" ? "joined" : "answered";
    } catch (error) {
      if (!boxAnswered(error)) return "none";
      try {
        return (
          (await Promise.race([this.api.joinCopyStage(controller.signal), deadline])) ?? "answered"
        );
      } catch {
        return "stage_unread";
      }
    } finally {
      clearTimeout(limit);
      controller.abort();
    }
  }

  async #tick(): Promise<void> {
    if (!this.isConnected || this.ready) return;
    const answer = await this.#pollOnce();
    if (!this.isConnected) return;
    this.needsAttention = answer === "needs-attention";
    if (this.ready) return;
    const elapsed = performance.now() - this.#openedAt;
    if (elapsed >= EXTENDED_RESTART_MS) this.restartWait = "extended";
    else if (elapsed >= this.lostAfterMs) this.restartWait = "slow";
    this.#pollClock.schedule(() => void this.#tick(), this.pollIntervalMs);
  }

  // Check for restore clock confirmation and failed-start pages before interpreting health.
  async #pollOnce(): Promise<"needs-attention" | undefined> {
    const signal = AbortSignal.timeout(this.requestTimeoutMs);
    const confirmationsBefore = this.#confirmations;
    try {
      await this.api.getStatus(signal);
      if (
        this.replacementEmail &&
        this.isConnected &&
        performance.now() - this.#openedAt >= this.lostAfterMs
      )
        this.dispatchEvent(new CustomEvent("setup-returned"));
    } catch (error) {
      const waiting = waitingForClock(error);
      if (waiting !== undefined && this.isConnected) {
        this.startFailed = false;
        this.needsAttention = false;
        if (waiting.confirmed) {
          this.waitingForClock = true;
          this.confirmed = true;
          return;
        }
        if (this.#confirmations !== confirmationsBefore) return;
        if (this.waitingForClock && !this.confirmed && !this.#compareAgain) return;
        if (this.confirmed) this.clockTimes = undefined;
        this.waitingForClock = true;
        this.confirmed = false;
        await this.#compare();
        return;
      }
      if (signal.aborted || error instanceof TypeError || isServerError(error)) {
        return;
      }
      if (!this.isConnected) return;
      const failed = await this.#startFailed(signal);
      if (failed === undefined || !this.isConnected) return;
      if (failed) {
        this.#failed();
        return;
      }
      const health = await this.api.getBoxHealth(signal);
      if (health === "waiting" || !this.isConnected) return;
      this.startFailed = false;
      this.waitingForClock = false;
      this.ready = health === "ready";
      if (this.ready) {
        this.nodeRecoveryKey = undefined;
        // The pack can be used before the live server accepts requests.
        void this.#packReceipt?.then((received) => {
          if (!received && this.isConnected && this.masterKey) void markPackUsed(this.masterKey);
        });
      }
      if (health === "needs-attention") return health;
    }
    return undefined;
  }

  /** A later start that waits for its time again is compared afresh. */
  #failed(): void {
    this.#life += 1;
    this.startFailed = true;
    this.waitingForClock = false;
    this.clockTimes = undefined;
    this.confirmed = false;
    this.clockNote = undefined;
    this.#compareAgain = false;
  }

  /** Undefined when the box could not be reached, or answered 5xx, so the next poll asks again. */
  async #startFailed(signal: AbortSignal): Promise<boolean | undefined> {
    try {
      return isRecoveryAnswer(await this.api.getRecoveryStatus(signal));
    } catch (error) {
      return signal.aborted || error instanceof TypeError || isServerError(error)
        ? undefined
        : false;
    }
  }

  /** This device's time against a fresh challenge. */
  async #timed(route: "compare" | "confirm" | "set"): Promise<ClockAnswer | ClockMiss> {
    const life = this.#life;
    const key = this.nodeRecoveryKey;
    try {
      const { id } = await this.api.restoreClock<{ id: string }>("challenge", { key });
      if (life !== this.#life) return "gone";
      const answer = await this.api.restoreClock<ClockAnswer>(route, {
        key,
        challengeId: id,
        instantMs: Date.now(),
      });
      return life === this.#life ? answer : "gone";
    } catch (error) {
      if (life !== this.#life) return "gone";
      const refused =
        typeof error === "object" && error !== null && "status" in error && error.status === 403;
      return refused ? "key_refused" : "failed";
    }
  }

  /** Both times are hidden after a failure, which keeps Confirm and This device off. */
  #missed(miss: "key_refused" | "failed"): void {
    if (miss === "key_refused") {
      this.clockNote = "done.clock.key_refused";
      return;
    }
    this.clockNote = "done.clock.unanswered";
    this.clockTimes = undefined;
    this.#compareAgain = true;
  }

  async #compare(): Promise<void> {
    const request = ++this.#compares;
    const answer = await this.#timed("compare");
    if (answer === "gone" || request !== this.#compares) return;
    if (typeof answer === "string") {
      this.#missed(answer);
      return;
    }
    if (answer.result === "same_machine") {
      this.#compareAgain = false;
      this.clockNote = "done.clock.on_box";
      return;
    }
    // Answered without times (`challenge`: the round trip was too slow or the box's clock moved).
    if (answer.deviceMs === undefined || answer.serverMs === undefined) {
      this.#missed("failed");
      return;
    }
    this.#compareAgain = false;
    if (this.clockNote === "done.clock.unanswered") this.clockNote = undefined;
    this.clockTimes = { deviceMs: answer.deviceMs, serverMs: answer.serverMs };
  }

  async #press(press: "confirm" | "set"): Promise<void> {
    // The host still takes a click while its button is disabled.
    if (this.clockPress !== undefined || this.clockTimes === undefined) return;
    this.clockPress = press;
    this.clockNote = undefined;
    try {
      const answer = await this.#timed(press);
      const setRefused = press === "set" && typeof answer === "object" && answer.status !== "set";
      // Choosing this device's time is the confirmation (plan D-confirm), measured against the
      // clock just set rather than assumed.
      const checked =
        typeof answer === "object" && answer.status === "set"
          ? await this.#timed("confirm")
          : answer;
      if (checked === "gone") return;
      if (typeof checked === "string") {
        this.#missed(checked);
      } else if (checked.result === "confirmed") {
        this.#confirmations += 1;
        this.confirmed = true;
      } else {
        if (setRefused) this.clockNote = "done.clock.set_refused";
        await this.#compare();
      }
    } finally {
      this.clockPress = undefined;
    }
  }

  #clockStep(): TemplateResult | typeof nothing {
    if (!this.waitingForClock || this.ready || this.confirmed) return nothing;
    const when = (ms: number | undefined) =>
      ms === undefined ? "" : formatAbsoluteTime(ms, currentLocale(), { seconds: true });
    const refusal =
      this.clockNote === "done.clock.key_refused" || this.clockNote === "done.clock.set_refused";
    return html`<section class="clock" data-test="clock-step">
      <dl ?hidden=${this.clockTimes === undefined}>
        <dt>${t("done.clock.server_time")}</dt>
        <dd data-test="clock-server">${when(this.clockTimes?.serverMs)}</dd>
        <dt>${t("done.clock.device_time")}</dt>
        <dd data-test="clock-device">${when(this.clockTimes?.deviceMs)}</dd>
      </dl>
      ${
        this.clockNote && !refusal
          ? html`<p class="intro" data-test="clock-note" role="alert">${t(this.clockNote)}</p>`
          : nothing
      }
      <wt-form-actions .error=${refusal ? t(this.clockNote!) : ""}>
        <wt-button
          slot="start"
          data-test="clock-confirm"
          variant="primary"
          ?disabled=${this.clockTimes === undefined}
          ?loading=${this.clockPress === "confirm"}
          @click=${() => void this.#press("confirm")}
          >${t("done.clock.confirm")}</wt-button
        >
        <wt-button
          slot="start"
          data-test="clock-this-device"
          variant="secondary"
          ?disabled=${this.clockTimes === undefined}
          ?loading=${this.clockPress === "set"}
          @click=${() => void this.#press("set")}
          >${t("done.clock.this_device")}</wt-button
        >
      </wt-form-actions>
    </section>`;
  }

  override render(): TemplateResult {
    return this.mirrorJoin ? this.#renderJoining() : this.#renderTrading();
  }

  #boxLabel(): TemplateResult {
    return html`<setup-box-label
      .address=${this.contactUrl!}
      .drawQr=${this.drawQr}
      .printFrame=${this.printFrame}
      @label-printed=${() => {
        this.labelPrinted = true;
      }}
    ></setup-box-label>`;
  }

  #mainLabel(): TemplateResult | typeof nothing {
    if (this.contactUrl === undefined) return nothing;
    return html`<wt-card data-test="main-label">
      <h2 class="card-heading">${t("done.task.label")}</h2>
      <p data-test="main-label-why">${t("done.label.why")}</p>
      ${this.#boxLabel()}
    </wt-card>`;
  }

  async #signOut(signOut: () => Promise<void>): Promise<void> {
    this.makingPack = true;
    try {
      await signOut();
      this.retrySignOut = undefined;
    } catch {
      this.retrySignOut = signOut;
    } finally {
      this.makingPack = false;
    }
  }

  async #makePack(email: string): Promise<void> {
    const input = this.shadowRoot!.querySelector("wt-input")!;
    if (this.makingPack) return;
    const password = input.value;
    if (!password) {
      this.packError = "admin.password.error";
      await this.updateComplete;
      if (this.isConnected) void focusFirstInvalid(this.shadowRoot!);
      return;
    }
    input.value = "";
    this.makingPack = true;
    this.packError = undefined;
    try {
      const { pdf, masterKey, signOut } = await replacementPack(
        { email, password },
        wordsLanguage(),
      );
      try {
        if (!this.isConnected) return;
        this.#recoveryPackUrl = URL.createObjectURL(pdf);
        this.masterKeyName = masterKey.name;
        this.masterKey = masterKey.key;
        await this.updateComplete;
      } finally {
        await this.#signOut(signOut);
      }
    } catch (error) {
      const code = (error as { code?: string })?.code;
      this.packError = packErrors.get(code ?? "") ?? "connect.refusal.generic";
    } finally {
      this.makingPack = false;
    }
  }

  #replacementStep(email: string): TemplateResult {
    const fieldError =
      this.packError === "admin.password.error" || this.packError === "done.pack.invalid";
    return html`<h1>${t("done.pack.heading")}</h1>
      <p>${format("done.pack.replace", { email })}</p>
      <wt-input
        type="password"
        name="password"
        required
        ?invalid=${fieldError}
        error=${fieldError && this.packError ? t(this.packError) : ""}
        @wt-change=${() => {
          if (fieldError) this.packError = undefined;
        }}
        autocomplete="current-password"
        .passwordVisibility=${passwordVisibility()}
        label=${t("admin.password.label")}
        ?disabled=${this.makingPack}
        @keydown=${(event: KeyboardEvent) => {
          submitOnEnter(
            event,
            this.shadowRoot!.querySelector<HTMLElement>("[data-test=make-pack]"),
          );
        }}
      ></wt-input>
      <wt-form-actions .error=${this.packError && !fieldError ? t(this.packError) : ""}>
        <wt-button
          variant="primary"
          data-test="make-pack"
          ?loading=${this.makingPack}
          @click=${() => void this.#makePack(email)}
          >${t("done.pack.make")}</wt-button
        >
      </wt-form-actions>
      ${this.packError === "shell.connection.provision_secure" ? html`<a href="/setup/connection">${initialOwnerWords(currentLocale()).secureConnection}</a>` : nothing}`;
  }

  #recoveryPackStep(key: string): TemplateResult {
    return html`
      <h1>${t("done.pack.heading")}</h1>
      <p data-test="pack-lead">${t("done.pack.lead")}</p>
      <p class="pack-warning" data-test="pack-warning">${t("done.pack.warning")}</p>
      <wt-master-key-box
        data-test="master-key-box"
        .masterKey=${key}
        .keyName=${this.masterKeyName}
        .pdfUrl=${this.#recoveryPackUrl}
        .copy=${{
          name: (name: string) => format("done.pack.key_name", { name }),
          download: t("done.pack.download"),
          print: t("done.pack.print"),
          copy: t("done.pack.copy"),
          copied: t("done.pack.copied"),
          copyFailed: t("done.pack.copy_failed"),
          printFailed: t("done.pack.print_failed"),
        }}
        @wt-master-key-used=${() => {
          this.packUsed = true;
          if (this.onboardingIntent === "live" || this.replacementEmail)
            this.#packReceipt = markPackUsed(key);
        }}
      ></wt-master-key-box>
      ${
        this.retrySignOut
          ? html`<wt-form-actions .error=${t("done.pack.sign_out_failed")}>
              <wt-button
                data-test="sign-out"
                ?loading=${this.makingPack}
                @click=${() => {
                  if (this.retrySignOut) void this.#signOut(this.retrySignOut);
                }}
                >${t("emergency.sign_out")}</wt-button
              >
            </wt-form-actions>`
          : this.packUsed && !this.makingPack
            ? html`<wt-form-actions
                ><wt-button
                  data-test="pack-continue"
                  variant="primary"
                  @click=${() => {
                    this.packContinued = true;
                  }}
                  >${t("done.pack.continue")}</wt-button
                ></wt-form-actions
              >`
            : nothing
      }
    `;
  }

  #renderTrading(): TemplateResult {
    if (this.masterKey !== undefined && !this.packContinued)
      return this.#recoveryPackStep(this.masterKey);
    if (this.ready && this.replacementEmail && !this.packContinued)
      return this.#replacementStep(this.replacementEmail);
    const links = this.ready
      ? this.#appLinks()
      : this.startFailed || (this.needsAttention && !this.replacementEmail)
        ? this.#serverLink()
        : nothing;
    const status = this.#statusKey();
    const checking =
      status === "done.restarting" ||
      status === "done.slow_restart" ||
      status === "done.extended_restart";
    const heading =
      this.replacementEmail && !this.ready
        ? "provisioning.heading"
        : HEADINGS[this.restored ?? "none"];
    const message =
      this.replacementEmail && (checking || this.needsAttention)
        ? this.needsAttention
          ? t("provisioning.attention")
          : this.restartWait
            ? t("provisioning.slow")
            : t("provisioning.busy") + " " + t("provisioning.keep_open")
        : status === "done.slow_restart" && !this.restored
          ? t("provisioning.slow")
          : format(status, { address: location.origin });
    return html`
      <h1>${t(heading)}</h1>
      ${
        this.onboardingIntent === undefined
          ? nothing
          : html`<div class="mode">${modePill(this.onboardingIntent, "mode-indicator")}</div>`
      }
      <p class="intro restart-status" data-test="status" role="status">
        ${checking ? html`<wt-spinner decorative size="sm"></wt-spinner>` : nothing} ${message}
      </p>
      ${
        this.cloudStaffEmailUnavailable
          ? html`<p class="status" data-test="cloud-staff-email-unavailable" role="status">
              ${t("done.cloud_staff_email_unavailable")}
              <a href="/email">${t("done.cloud_staff_email_link")}</a>
            </p>`
          : nothing
      }
      ${this.#clockStep()}
      <div class="choices" data-test="links">${links}</div>
      ${this.startFailed ? nothing : this.#mainLabel()}
      ${this.restored === undefined || this.startFailed ? nothing : this.#deviceSteps()}
    `;
  }

  #appLinks(): TemplateResult {
    return html`<wt-choice-row
        data-test="link-dashboard"
        heading=${t("done.link.dashboard")}
        href="/"
        >${t("done.description.dashboard")}</wt-choice-row
      >
      <wt-choice-row data-test="link-till" heading=${t("done.link.till")} href="/app/"
        >${t("done.description.till")}</wt-choice-row
      >
      ${
        this.onboardingIntent === "demo"
          ? html`<wt-choice-row data-test="link-email" heading=${t("done.link.email")} href="/email"
              >${t("done.description.email")}</wt-choice-row
            >`
          : nothing
      }`;
  }

  #serverLink(): TemplateResult {
    return html`<wt-choice-row data-test="link-server" heading=${t("done.link.server")} href="/"
      >${this.startFailed ? t("done.description.server") : nothing}</wt-choice-row
    >`;
  }

  #statusKey():
    | "done.ready"
    | "done.start_failed"
    | "done.clock_needed"
    | "done.waiting_for_clock"
    | "done.clock_confirmed"
    | "done.needs_attention"
    | "done.extended_restart"
    | "done.slow_restart"
    | "done.restarting" {
    if (this.ready) return "done.ready";
    if (this.startFailed) return "done.start_failed";
    if (this.waitingForClock) {
      if (this.confirmed) return "done.clock_confirmed";
      return this.clockNote === "done.clock.key_refused" && this.clockTimes === undefined
        ? "done.clock_needed"
        : "done.waiting_for_clock";
    }
    if (this.needsAttention) return "done.needs_attention";
    if (this.restartWait === "extended") return "done.extended_restart";
    return this.restartWait === "slow" ? "done.slow_restart" : "done.restarting";
  }

  #deviceSteps(): TemplateResult {
    const [before, after] = t("done.devices.ip").split("{trust}");
    const address = "/setup/trust";
    const trust =
      this.ready || this.needsAttention
        ? html`<a
            href=${address}
            target="_blank"
            rel="noopener"
            aria-label=${format("done.devices.trust_new_tab", { address })}
            >${address}</a
          >`
        : address;
    return html`<wt-card data-test="device-steps">
      <h2 class="card-heading">${t("done.devices.intro")}</h2>
      <ul>
        <li>${t("done.devices.local")}</li>
        <li>${before}${trust}${after}</li>
        <li>${t("done.devices.print_agent")}</li>
      </ul>
    </wt-card>`;
  }

  #renderJoining(): TemplateResult {
    const ended = this.copyStage === "removed";
    const labelShown = !ended && this.revealed && this.contactUrl !== undefined;
    return html`
      <h1>
        ${t(
          ended
            ? "done.joining.ended_heading"
            : this.joined
              ? "done.joined.heading"
              : "done.joining.heading",
        )}
      </h1>
      <ul class="tasks" data-test="joining-tasks">
        ${this.#task(
          "join",
          ended ? "ended" : this.joined ? "done" : "in_progress",
          t("done.task.join"),
          this.joined
            ? nothing
            : html`
                <p data-test="joining-status" role="status">${this.#joiningStatus()}</p>
                ${
                  ended
                    ? html`<p class="join-ended-help" data-test="join-ended-help">
                          ${this.#serversLink(t("done.joining.ended_help"))}
                        </p>
                        <p class="join-ended-restart">
                          <a href=${`/join-ended/start-again?lang=${currentLocale()}`}
                            >${t("connect.start_again")}</a
                          >
                        </p>`
                    : nothing
                }
              `,
        )}
        ${
          labelShown
            ? this.#task(
                "label",
                this.labelPrinted ? "done" : "to_do",
                t("done.task.label"),
                html`<p data-test="label-why">${t("done.task.label_why")}</p>
                  ${this.#boxLabel()}`,
              )
            : nothing
        }
      </ul>
    `;
  }

  #joiningStatus(): TemplateResult | string {
    if (this.copyStage === "removed") return t("done.joining.ended_status");
    if (this.lost) {
      return html`${t("done.joining.lost_before")} ${this.#serversLink()}
      ${t("done.joining.lost_after")}`;
    }
    return t(
      this.copyStage === undefined ? "done.joining.status" : `done.joining.copy_${this.copyStage}`,
    );
  }

  /** The link words alone when the main box's address is not known. */
  #serversLink(label = t("done.joining.lost_link")): TemplateResult | string {
    if (this.serversUrl === undefined) return label;
    return html`<a
      data-test="lost-servers-link"
      href=${this.serversUrl}
      target="_blank"
      rel="noopener noreferrer"
      >${label}</a
    >`;
  }

  #task(
    id: string,
    state: "done" | "in_progress" | "to_do" | "ended",
    label: string,
    detail: TemplateResult | typeof nothing,
  ): TemplateResult {
    const done = state === "done";
    return html`<li data-test=${`task-${id}`} data-done=${done ? "true" : "false"} class=${state}>
      <span class="mark" aria-hidden="true">${done ? "✓" : ""}</span>
      <div>
        <span class="task-label">${label}</span>
        <span class="task-state" data-test=${`task-${id}-state`}>${t(`done.task.${state}`)}</span>
        ${detail}
      </div>
    </li>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-done-screen": SetupDoneScreen;
  }
}
