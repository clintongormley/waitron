import type { AlertView } from "../api/servers-api.js";
import { turnOffActions, turnOffStyles } from "./backup-turn-off.js";
import { BUCKET_FIELDS, missingBucketField, renderBucketField } from "./backup-bucket-fields.js";
import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { isPlainWebAddress } from "@waitron/shared";
import {
  baseStyles,
  cardFrameStyles,
  visuallyHiddenStyles,
  formMessage,
  formMessageStyles,
  draftScopeFor,
  EMPTY_REQUIRED,
  FormFeedback,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { DashboardQueries } from "../api/query-controller.js";
import type { DashboardApi } from "../api/client.js";
import type { BackupStatusView, StreamBucketBody, StreamSettingsView } from "../api/backup-api.js";
import { alertMessage } from "../i18n/alerts.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import { confirmedAge, copyRowStyles, faultLine } from "./backup-copy-rows.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { continuousDetail } from "./backup-faults.js";
import { canRetryStream } from "./stream-status-guidance.js";
import { openHere } from "../navigation.js";
import { goToLabel, streamAlertSuggestsDiagnostics } from "../widgets/alert-format.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";

type Field = keyof StreamBucketBody;
type Destination = "cloud" | StreamBucketBody;

function sameDestination(a: Destination, b: Destination): boolean {
  if (a === "cloud" || b === "cloud") return a === b;
  return (Object.keys(EMPTY) as Field[]).every((field) => a[field] === b[field]);
}

const EMPTY: StreamBucketBody = {
  endpoint: "",
  region: "",
  bucket: "",
  prefix: "",
  accessKeyId: "",
  secretAccessKey: "",
};

/** `ProbeFailure` in `packages/stream/src/probe.ts`. */
const PROBE_REASON_KEYS: Readonly<Record<string, StringKey>> = {
  encryption_blocked: "stream.probe.encryption_blocked",
  encryption_unavailable: "stream.probe.encryption_unavailable",
  encryption_ignored: "stream.probe.encryption_ignored",
  access_denied: "stream.probe.access_denied",
  conditional_write_unsupported: "stream.probe.conditional_write_unsupported",
  write_failed: "stream.probe.write_failed",
  read_mismatch: "stream.probe.read_mismatch",
  list_failed: "stream.probe.list_failed",
  create_only_ignored: "stream.probe.create_only_ignored",
  fresh_version_refused: "stream.probe.fresh_version_refused",
  if_match_ignored: "stream.probe.if_match_ignored",
  delete_failed: "stream.probe.delete_failed",
  batch_delete_refused: "stream.probe.batch_delete_refused",
};

/** What `checkLitestreamSettings` (`packages/stream/src/litestream.ts`) refuses in each field. */
const UNSAFE_FIELD_KEYS: Partial<Record<Field, StringKey>> = {
  bucket: "stream.field.bucket_characters",
  prefix: "stream.field.prefix_folders",
  accessKeyId: "stream.field.key_characters",
  secretAccessKey: "stream.field.key_characters",
};

/** Refusals whose wording elsewhere does not fit what this panel was doing. */
const PANEL_CODE_KEYS: Readonly<Record<string, StringKey>> = {
  "backup.recovery_key_too_short": "stream.error.recovery_key_too_short",
};

function isField(value: unknown): value is Field {
  return typeof value === "string" && Object.hasOwn(EMPTY, value);
}

/** Of a refusal's params, only a probe reason with a sentence of its own is ever shown, and then as
 * that sentence, never as the param's own text. */
interface Failure {
  code: string;
  reason: string | null;
  restart?: boolean;
}

function failureOf(error: unknown): Failure {
  const reason = (error as { params?: Record<string, unknown> }).params?.reason;
  return { code: codeOf(error), reason: typeof reason === "string" ? reason : null };
}

/** The bucket copy on the Backups screen: the bucket settings, Test, and how current the copy is. */
@customElement("dashboard-stream-settings")
export class StreamSettingsPanel extends LitElement {
  static override styles = [
    baseStyles,
    FirstListRead.styles,
    formMessageStyles,
    dashboardReadNoticeStyles,
    copyRowStyles,
    turnOffStyles,
    css`
      :host {
        display: block;
      }
      section,
      .box,
      .retry {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
      }
      section {
        gap: var(--wt-space-5);
      }
      .box {
        ${cardFrameStyles}
        --wt-field-max-width: none;
      }
      .location {
        overflow-wrap: anywhere;
      }
      .box > .form-message,
      .retry > .form-message {
        --wt-form-message-margin: calc(var(--wt-space-4) - var(--wt-space-3)) 0 0;
      }
      p {
        margin: 0;
      }
      .hint {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .state:not(:first-child) {
        margin-block-start: var(--wt-space-3);
      }
      .running {
        ${visuallyHiddenStyles}
      }
      .rows {
        margin-block-start: calc(-1 * var(--wt-space-3));
      }
      .rows > .entry:first-child::before {
        border: 0;
      }
      wt-menu-row {
        --wt-menu-row-padding-end: var(--wt-space-4);
      }
      wt-menu-row::part(trailing) {
        white-space: normal;
        text-align: end;
      }
      .end {
        align-self: flex-end;
      }
      .turn-off-actions {
        margin-block-start: var(--wt-space-2);
      }
      [data-test="encryption-setting"] {
        text-wrap: pretty;
      }
      h2 {
        margin: 0;
        font-size: var(--wt-font-size-md);
      }
      .passed {
        color: var(--wt-color-text);
      }
    `,
  ];

  @property({ attribute: false }) scheduled?: BackupStatusView;
  @property({ attribute: false }) behind?: AlertView;
  @property({ attribute: false }) api!: DashboardApi;
  /** Opens the form that changes the location, once the settings have loaded. */
  @property({ type: Boolean }) openRequested = false;

  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.readFailure = { error };
    },
  );

  @state() private settings?: StreamSettingsView;
  @state() private draft: StreamBucketBody = { ...EMPTY };
  @state() private cloud = false;
  @state() private editing = false;
  readonly #feedback = new FormFeedback(this);
  /** Fields the server refused, each shown until the owner changes it. */
  @state() private refused: Partial<Record<Field, string>> = {};
  @state() private submitting = false;
  @state() private testPassed = false;
  /** A refusal of something the owner did; `#clearMessages` takes it away. */
  @state() private failure: Failure | null = null;
  /** A failed read of the settings; the next successful read takes it away. */
  @state() private readFailure: { error: unknown } | null = null;
  @state() private turnOffArmed = false;
  @state() private busy = false;

  #scope?: DraftScope<Destination>;
  #leave?: LeaveCoordinator;
  #generation = 0;

  #trackForm(): void {
    if (this.#scope) return;
    const { coordinator, scope } = draftScopeFor<Destination>(this, {
      id: this,
      current: () => this.#destination(),
      snapshot: (body) => (body === "cloud" ? body : { ...body }),
      equal: sameDestination,
      restore: (body) => {
        this.cloud = body === "cloud";
        this.draft = { ...(body === "cloud" ? EMPTY : body) };
      },
    });
    this.#leave = coordinator;
    this.#scope = scope;
  }

  /** Save reads the scope, so a form on screen without one could never be saved. */
  #trackShownForm(value: StreamSettingsView): void {
    if (value.isPrimary && (!value.configured || this.editing)) this.#trackForm();
  }

  #releaseForm(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
  }

  readonly #initial = new FirstListRead(
    this,
    () => this.settings === undefined && !this.readFailure,
  );
  async #focus(action?: string): Promise<void> {
    await this.updateComplete;
    this.shadowRoot!.querySelector<HTMLElement>(
      action ? `[data-test=${action}]` : "wt-combobox, wt-input",
    )?.focus({ preventScroll: true });
  }

  #cancel(): void {
    const proceed = () => {
      this.editing = false;
      this.draft = { ...EMPTY };
      this.#releaseForm();
      this.#resetForm();
      this.#clearMessages();
      void this.#focus("change");
    };
    if (this.#leave) void this.#leave.request({ scopes: [this], reason: "cancel", proceed });
    else proceed();
  }

  protected override updated(changed: PropertyValues): void {
    if (changed.has("failure") || changed.has("readFailure")) {
      this.dispatchEvent(
        new CustomEvent("stream-permission-refused", {
          bubbles: true,
          composed: true,
          detail: {
            refused:
              this.failure?.code === "authorization.not_permitted" ||
              codeOf(this.readFailure?.error) === "authorization.not_permitted",
          },
        }),
      );
    }
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }

  override disconnectedCallback(): void {
    this.#generation++;
    this.#releaseForm();
    this.settings = undefined;
    this.draft = { ...EMPTY };
    this.editing = false;
    this.submitting = false;
    this.busy = false;
    this.shadowRoot
      ?.querySelector<HTMLElementTagNameMap["wt-input"]>(
        'wt-input[name="bucket-secret-access-key"]',
      )
      ?.maskPassword();
    this.readFailure = null;
    this.#resetForm();
    this.#clearMessages();
    super.disconnectedCallback();
  }

  /** Reads the settings again after a failed read; with none, does nothing. */
  #retryRead(): Promise<void> {
    return this.readFailure === null ? Promise.resolve() : this.#load();
  }

  async #load(): Promise<void> {
    try {
      await this.#queries.watch("getStreamSettings", [], (value) => this.#arrived(value));
    } catch (error) {
      this.readFailure = { error };
    }
  }

  #arrived(value: StreamSettingsView): void {
    this.settings = value;
    this.#trackShownForm(value);
    if (this.openRequested) {
      this.openRequested = false;
      if (value.isPrimary && value.configured) this.#startEdit();
    }
    if (!value.configured) this.turnOffArmed = false;
    this.readFailure = null;
  }

  #fail(error: unknown, restart = false): void {
    const code = codeOf(error);
    const named = (error as { params?: Record<string, unknown> }).params?.field;
    if (
      (code === "backup.stream_config_unsafe" || code === "backup.request_invalid") &&
      isField(named)
    ) {
      const key =
        code === "backup.stream_config_unsafe"
          ? UNSAFE_FIELD_KEYS[named]
          : named === "endpoint"
            ? "stream.form.endpoint_invalid"
            : undefined;
      this.#feedback.newRefusal();
      this.refused = { [named]: t(key ?? "stream.field.check") };
      void this.#feedback.focus(this.shadowRoot!);
      return;
    }
    this.failure = { ...failureOf(error), restart };
  }

  #clearMessages(): void {
    this.failure = null;
    this.testPassed = false;
    this.turnOffArmed = false;
  }

  #validate(): Partial<Record<Field, string>> {
    if (this.#useCloud) return {};
    const errors: Partial<Record<Field, string>> = {};
    for (const f of BUCKET_FIELDS) {
      if (missingBucketField(this.draft, f, true)) errors[f.field] = EMPTY_REQUIRED;
    }
    const endpoint = this.draft.endpoint.trim();
    if (endpoint !== "" && !isPlainWebAddress(endpoint)) {
      errors.endpoint = t("stream.form.endpoint_invalid");
    }
    return errors;
  }

  get #offerCloud(): boolean {
    return !!(this.settings?.cloudAvailable || this.settings?.status.toCloud);
  }

  get #useCloud(): boolean {
    return this.#offerCloud && this.cloud;
  }

  #destination(): Destination {
    return this.#useCloud ? "cloud" : this.#body();
  }

  #body(): StreamBucketBody {
    return {
      endpoint: this.draft.endpoint.trim(),
      region: this.draft.region.trim(),
      bucket: this.draft.bucket.trim(),
      prefix: this.draft.prefix.trim(),
      accessKeyId: this.draft.accessKeyId.trim(),
      secretAccessKey: this.draft.secretAccessKey,
    };
  }

  #resetForm(): void {
    this.#feedback.reset();
    this.refused = {};
  }

  /** False when the draft has a problem, which it marks, or a request is already running. */
  #ready(): boolean {
    this.#clearMessages();
    this.#feedback.press();
    this.refused = {};
    if (Object.keys(this.#validate()).length === 0) return !this.submitting;
    void this.#feedback.focus(this.shadowRoot!);
    return false;
  }

  async #test(): Promise<void> {
    if (!this.#ready()) return;
    this.submitting = true;
    const body = this.#body();
    const tested = JSON.stringify(body);
    const generation = this.#generation;
    const current = () => this.isConnected && generation === this.#generation;
    try {
      await this.api.testStreamBucket(body);
      if (current()) this.testPassed = JSON.stringify(this.#body()) === tested;
    } catch (error) {
      if (current()) this.#fail(error);
    } finally {
      if (current()) {
        this.submitting = false;
        if (this.failure) void this.#focus("test");
      }
    }
  }

  async #save(): Promise<void> {
    if (saveActionState(this.#scope).unchanged) return;
    if (!this.#ready()) return;
    this.submitting = true;
    const generation = this.#generation;
    const current = () => this.isConnected && generation === this.#generation;
    const submitted = this.#destination();
    try {
      const settings =
        submitted === "cloud"
          ? await this.api.turnOffStream("cloud")
          : await this.api.saveStreamSettings(submitted);
      if (!current()) return;
      this.settings = settings;
      this.#scope?.commit(submitted);
      this.api.liveData.invalidate([{ type: "backup_status" }]);
      this.editing = !sameDestination(this.#destination(), submitted);
      if (!this.editing) {
        this.draft = { ...EMPTY };
        this.#releaseForm();
      }
      this.#resetForm();
    } catch (error) {
      if (current()) this.#fail(error);
    } finally {
      if (current()) {
        this.submitting = false;
        if (this.failure) void this.#focus("save");
        else if (this.settings?.configured && !this.editing) void this.#focus("change");
      }
    }
  }

  async #turnOff(): Promise<void> {
    if (this.busy) return;
    const confirmed = this.turnOffArmed;
    this.#clearMessages();
    if (!confirmed) {
      this.turnOffArmed = true;
      return;
    }
    this.busy = true;
    const generation = this.#generation;
    const current = () => this.isConnected && generation === this.#generation;
    try {
      const settings = await this.api.turnOffStream();
      if (!current()) return;
      this.settings = settings;
      this.#trackShownForm(settings);
      // The Backups screen offers this bucket as a destination, so it must see it go now.
      this.api.liveData.invalidate([{ type: "backup_status" }]);
    } catch (error) {
      if (current()) this.#fail(error);
    } finally {
      if (current()) {
        this.busy = false;
        void this.#focus(this.failure ? "turn-off" : undefined);
      }
    }
  }

  async #restart(): Promise<void> {
    if (this.busy) return;
    this.#clearMessages();
    this.busy = true;
    const generation = this.#generation;
    const current = () => this.isConnected && generation === this.#generation;
    try {
      const settings = await this.api.restartStream();
      if (!current()) return;
      this.settings = settings;
      this.#trackShownForm(settings);
      this.api.liveData.invalidate([{ type: "backup_status" }]);
    } catch (error) {
      if (current()) this.#fail(error, true);
    } finally {
      if (current()) {
        this.busy = false;
        void this.#focus(this.failure ? "restart" : "change");
      }
    }
  }

  #startEdit(): void {
    // A new-bucket form a read replaced keeps its scope, whose baseline is not the stored bucket.
    this.#releaseForm();
    this.cloud = !!this.settings!.status.toCloud;
    const b = this.settings!.bucket;
    this.draft = {
      endpoint: b?.endpoint ?? "",
      region: b?.region ?? "",
      bucket: b?.bucket ?? "",
      prefix: b?.prefix ?? "",
      accessKeyId: b?.accessKeyId ?? "",
      secretAccessKey: "",
    };
    this.#resetForm();
    this.#clearMessages();
    this.editing = true;
    this.#trackForm();
    void this.#focus();
  }

  #failureText(failure: Failure): string {
    const panelKey = PANEL_CODE_KEYS[failure.code];
    if (panelKey !== undefined) return t(panelKey);
    const reasonKey = failure.reason === null ? undefined : PROBE_REASON_KEYS[failure.reason];
    const message = codeMessage(failure.code);
    return reasonKey === undefined ? message : `${message} ${t(reasonKey)}`;
  }

  override render(): TemplateResult {
    const s = this.settings;
    const failure = this.readFailure;
    const denied = codeOf(failure?.error) === "authorization.not_permitted";
    const refusal = this.failure === null ? "" : this.#failureText(this.failure);
    return html`
      <section>
        ${
          failure && !denied
            ? html`<div data-test=${s ? "read-failure" : nothing}>
                ${dashboardReadNotice(failure.error, () => this.#retryRead(), t("stream.settings_load_error"))}
              </div>`
            : nothing
        }
        ${s ? this.#renderBody(s, refusal) : failure ? nothing : this.#initial.render()}
        ${!s?.isPrimary ? formMessage(refusal) : nothing}
        ${denied ? formMessage(codeMessage("authorization.not_permitted")) : nothing}
      </section>
    `;
  }

  #renderBody(s: StreamSettingsView, refusal: string): TemplateResult {
    if (!s.isPrimary) {
      return html`<div class="box"><p data-test="not-primary">${t("stream.not_primary")}</p></div>`;
    }
    const detail = continuousDetail(s, this.behind, this.scheduled);
    const connect = detail.fault?.action === "connect_cloud";
    const cloudAction = connect || detail.fault?.action === "open_cloud";
    const retry = s.configured && !this.editing && !cloudAction && canRetryStream(s.status);
    const location =
      s.bucket || s.status.toCloud
        ? html`<div>
            <p class="hint">${t("stream.location")}</p>
            <p class="location" data-test="location">${s.bucket?.bucket ?? "Waitron Cloud"}</p>
          </div>`
        : nothing;
    return html`
      ${
        s.configured
          ? html`<div class="box">
              ${this.#renderStatus(s, detail)}
              ${this.editing && this.#useCloud && refusal ? location : nothing}
              ${s.bucket === null && !s.status.toCloud ? html`<p data-test="settings-incomplete">${t("stream.settings_incomplete")}</p>` : nothing}
              ${
                retry
                  ? html`<div class="retry">
                      ${this.failure?.restart ? formMessage(refusal) : nothing}
                      <wt-button
                        class="end"
                        variant="primary"
                        data-test="restart"
                        ?loading=${this.busy}
                        ?disabled=${this.busy}
                        @click=${() => void this.#restart()}
                        >${t("stream.restart")}</wt-button
                      >
                    </div>`
                  : !this.editing && cloudAction
                    ? html`<div class="retry">
                        <wt-button
                          class="end"
                          variant=${connect ? "primary" : "secondary"}
                          href="/cloud"
                          @click=${openHere(() => this.dispatchEvent(new CustomEvent("wt-alert-go-to", { bubbles: true, composed: true, detail: { screen: "cloud" } })))}
                          >${connect ? t("cloud.connect_again") : goToLabel("cloud")}</wt-button
                        >
                      </div>`
                    : nothing
              }
            </div>`
          : nothing
      }
      ${
        !s.configured || this.editing
          ? this.#renderForm(s.configured, refusal)
          : html` <div class="box">
              ${location}
              <wt-button
                class="end"
                variant="secondary"
                data-test="change"
                @click=${() => this.#startEdit()}
              >
                ${t("backup.front.change_location")}</wt-button
              >
              ${retry && this.failure?.restart ? nothing : formMessage(refusal)}
              ${
                this.#offerCloud
                  ? nothing
                  : turnOffActions({
                      armed: this.turnOffArmed,
                      disabled: this.busy,
                      label: t(this.turnOffArmed ? "stream.turn_off_confirm" : "stream.turn_off"),
                      cancel: () => this.#clearMessages(),
                      press: () => void this.#turnOff(),
                    })
              }
            </div>`
      }
    `;
  }

  #visibleReason(reason: string): string {
    if (!this.editing) return reason;
    const hidden = [
      t("backup.fault.cloud_elsewhere_action.reason"),
      t("backup.front.change_location"),
      t("stream.restart"),
      t("cloud.connect_again"),
    ];
    return reason
      .split(/(?<=\.) /)
      .filter((sentence) => !hidden.some((label) => sentence.includes(label)))
      .join(" ");
  }

  #renderStatus(
    s: StreamSettingsView,
    detail: ReturnType<typeof continuousDetail>,
  ): TemplateResult {
    const { status } = s;
    const { failure, fault, starting } = detail;
    const last = "lastConfirmedUploadAt" in status ? status.lastConfirmedUploadAt : null;
    const problem = !status.toCloud && "bucketProblem" in status ? status.bucketProblem : null;
    const lag =
      "lagMs" in status && failure?.code !== "backup.stream_stopped" && !starting
        ? this.#renderLag(status.lagMs)
        : nothing;
    const badge =
      fault && t(fault.trouble === "failed" ? "backup.front.failed" : `stream.${fault.trouble}`);
    const warning = fault
      ? html`<div data-test="stream-state">
          ${faultLine(html`<wt-lozenge tone="danger">${badge}</wt-lozenge>`, this.#visibleReason(fault.reason ?? fault.line + "."))}
        </div>`
      : nothing;
    return html`
      <div data-test="stream-status">
        ${
          starting
            ? html`<div class="rows">
                <wt-menu-row
                  class="quiet"
                  data-test="stream-state"
                  .label=${t("stream.status.state")}
                  .value=${t("stream.state.opening")}
                ></wt-menu-row>
              </div>`
            : html`
                ${
                  last || lag !== nothing
                    ? html`<div class="rows">
                        ${
                          last
                            ? html`<div class="entry">
                                <wt-menu-row
                                  data-test="stream-last"
                                  .label=${t("stream.status.last")}
                                  >${confirmedAge(last)}${fault ? html`<div slot="below" class="under">${warning}</div>` : nothing}</wt-menu-row
                                >
                              </div>`
                            : nothing
                        }
                        ${lag}
                      </div>`
                    : nothing
                }
                ${
                  fault
                    ? last
                      ? nothing
                      : warning
                    : html`<div
                        class=${status.state === "streaming" ? "running" : "state"}
                        data-test="stream-state"
                      >
                        ${t(status.state === "streaming" ? "stream.state.streaming" : "stream.state.not_running")}
                      </div>`
                }
              `
        }
        ${
          problem
            ? html`<div class="state" data-test="bucket-problem">
                ${faultLine(html`<wt-lozenge tone="danger">${t("backup.front.failed")}</wt-lozenge>`, this.#visibleReason(this.#bucketProblemText(problem.reason)))}
              </div>`
            : nothing
        }
        ${
          failure && streamAlertSuggestsDiagnostics(failure)
            ? html`<div class="state">
                <wt-button
                  variant="secondary"
                  data-test="go-to-diagnostics"
                  @click=${() =>
                    this.dispatchEvent(
                      new CustomEvent("wt-alert-go-to", {
                        bubbles: true,
                        composed: true,
                        detail: { screen: "diagnostics" },
                      }),
                    )}
                  >${goToLabel("diagnostics")}</wt-button
                >
              </div>`
            : nothing
        }
      </div>
    `;
  }

  #renderLag(lagMs: number): TemplateResult {
    const minutes = Math.floor(lagMs / 60_000);
    const lag =
      lagMs === 0
        ? t("stream.status.lag_none")
        : minutes === 0
          ? t("stream.status.lag_under_minute")
          : t("stream.status.lag_minutes").replace("{minutes}", String(minutes));
    return html`<div class="entry">
      <wt-menu-row
        data-test="stream-lag"
        .label=${t("stream.status.lag")}
        .value=${lag}
      ></wt-menu-row>
    </div>`;
  }

  /** An unknown reason takes the sentence the server's alert for a failing bucket check shows. */
  #bucketProblemText(reason: string): string {
    const key = PROBE_REASON_KEYS[reason];
    return key === undefined ? alertMessage("backup.stream_bucket_unusable", {}) : t(key);
  }

  #renderForm(canCancel: boolean, refusal: string): TemplateResult {
    const save = () => this.shadowRoot!.querySelector<HTMLElement>("[data-test=save]");
    const checked = this.#feedback.attempted ? this.#validate() : {};
    const errors = { ...this.#feedback.remaining(this.refused), ...checked };
    const invalid = Object.keys(checked).length > 0;
    const saveAction = saveActionState(this.#scope);
    return html`
      <div class="box form" @keydown=${(event: KeyboardEvent) => submitOnEnter(event, save())}>
        <h2>${t("backup.destination.title")}</h2>
        ${
          this.#offerCloud
            ? html`<wt-combobox
                name="where"
                search="never"
                label=${t("stream.location")}
                .options=${[
                  { value: "cloud", fixed: true, label: "Waitron Cloud" },
                  { value: "own", label: t("backup.destination.choice_custom") },
                ]}
                .value=${this.cloud ? "cloud" : "own"}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  this.cloud = event.detail.value === "cloud";
                  this.#resetForm();
                  this.#clearMessages();
                  this.#scope?.changed();
                }}
              ></wt-combobox>`
            : nothing
        }
        ${this.#useCloud ? nothing : BUCKET_FIELDS.map((f) => this.#renderField(f, errors[f.field] ?? ""))}
        ${
          this.testPassed
            ? html`<p class="passed" data-test="test-passed" role="status">
                ${t("stream.form.test_passed")}
              </p>`
            : nothing
        }
        ${this.#useCloud ? nothing : html`<p data-test="encryption-setting">${t("stream.form.encryption_setting")}</p>`}
        <wt-form-actions .error=${refusal}>
          ${
            canCancel
              ? html`<wt-button
                  slot="cancel"
                  variant="ghost"
                  data-test="cancel"
                  @click=${() => this.#cancel()}
                  >${t("stream.form.cancel")}</wt-button
                >`
              : nothing
          }
          ${
            this.#useCloud
              ? nothing
              : html`<wt-button
                  slot="secondary"
                  variant="secondary"
                  data-test="test"
                  ?disabled=${this.submitting || invalid}
                  @click=${() => void this.#test()}
                  >${t("stream.form.test")}</wt-button
                >`
          }
          <wt-button
            variant=${saveAction.variant}
            data-test="save"
            ?disabled=${saveAction.unchanged || this.submitting || invalid}
            @click=${() => void this.#save()}
            >${t("stream.form.save")}</wt-button
          >
        </wt-form-actions>
      </div>
    `;
  }

  #renderField(f: (typeof BUCKET_FIELDS)[number], error: string): TemplateResult {
    return renderBucketField(f, {
      namePrefix: "bucket-",
      value: this.draft[f.field],
      error,
      required: f.required === true,
      change: (value) => {
        this.draft = { ...this.draft, [f.field]: value };
        this.#scope?.changed();
        this.#feedback.dismiss(f.field);
        this.testPassed = false;
      },
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-stream-settings": StreamSettingsPanel;
  }
}
