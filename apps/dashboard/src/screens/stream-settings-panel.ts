import { BUCKET_FIELDS, missingBucketField, renderBucketField } from "./backup-bucket-fields.js";
import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { subscribeLocalDay, isPlainWebAddress, formatRecentMinute } from "@waitron/shared";
import {
  ChangeObserver,
  baseStyles,
  formMessage,
  formMessageStyles,
  draftScopeFor,
  FormFeedback,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { DashboardQueries } from "../api/query-controller.js";
import type { DashboardApi } from "../api/client.js";
import type { StreamBucketBody, StreamSettingsView, StreamStatusView } from "../api/backup-api.js";
import { alertMessage } from "../i18n/alerts.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, t } from "../i18n/t.js";
import { canRetryStream, streamFailureAlert } from "./stream-status-guidance.js";
import { BackupReadReport } from "./backup-read-group.js";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { goToLabel, streamAlertSuggestsDiagnostics } from "../widgets/alert-format.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";

type Field = keyof StreamBucketBody;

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

function stateKey(status: StreamStatusView): StringKey {
  switch (status.state) {
    case "streaming":
      return "stream.state.streaming";
    case "opening":
      return "stream.state.opening";
    case "paused":
      return "stream.state.paused";
    default:
      return "stream.state.not_running";
  }
}

/** Of a refusal's params, only a probe reason with a sentence of its own is ever shown, and then as
 * that sentence, never as the param's own text. */
interface Failure {
  code: string;
  reason: string | null;
}

function failureOf(error: unknown): Failure {
  const reason = (error as { params?: Record<string, unknown> }).params?.reason;
  return { code: codeOf(error), reason: typeof reason === "string" ? reason : null };
}

/** The bucket copy on the Backups screen: the bucket settings, Test, and how current the copy is. */
@customElement("dashboard-stream-settings")
export class StreamSettingsPanel extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
  }

  static override styles = [
    baseStyles,
    formMessageStyles,
    dashboardReadNoticeStyles,
    css`
      :host {
        display: block;
      }
      section,
      .form {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
      }
      h2 {
        margin: var(--wt-space-6) 0 0;
        font-size: var(--wt-font-size-md);
        color: var(--wt-color-text);
      }
      section {
        container: stream-panel / inline-size;
      }
      /* The section's 12 px gap gives the line part of its 16 px above and all of its 12 px below. */
      section > .form-message {
        --wt-form-message-margin: calc(var(--wt-space-4) - var(--wt-space-3)) 0 0;
      }
      p {
        margin: 0;
      }
      .hint {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .status {
        margin: 0;
        padding: var(--wt-space-3);
        background: var(--wt-color-surface);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        display: grid;
        gap: var(--wt-space-1);
      }
      .status dt {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .status dd {
        margin: 0 0 var(--wt-space-2);
        color: var(--wt-color-text);
      }
      .actions {
        display: flex;
        gap: var(--wt-space-2);
        align-items: center;
        flex-wrap: wrap;
      }
      @container stream-panel (max-width: 440px) {
        .actions {
          flex-direction: column;
          align-items: stretch;
        }
      }
      .status-action {
        margin-block-start: var(--wt-space-2);
      }
      .error {
        color: var(--wt-color-danger);
      }
      .passed {
        color: var(--wt-color-text);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  /** Set while another failed-load panel on the Backups screen stands for this panel's failed read. */
  @property({ type: Boolean }) hideReadFailure = false;

  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.readFailure = { error };
    },
  );
  readonly #readReport = new BackupReadReport(this);

  @state() private settings?: StreamSettingsView;
  @state() private draft: StreamBucketBody = { ...EMPTY };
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

  #scope?: DraftScope<StreamBucketBody>;
  #leave?: LeaveCoordinator;
  #generation = 0;

  #trackForm(): void {
    if (this.#scope) return;
    const { coordinator, scope } = draftScopeFor<StreamBucketBody>(this, {
      id: this,
      current: () => this.#body(),
      snapshot: (body) => ({ ...body }),
      equal: (a, b) => (Object.keys(EMPTY) as Field[]).every((field) => a[field] === b[field]),
      restore: (body) => {
        this.draft = { ...body };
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

  #cancel(): void {
    const proceed = () => {
      this.editing = false;
      this.draft = { ...EMPTY };
      this.#releaseForm();
      this.#resetForm();
      this.#clearMessages();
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
    this.#readReport.send(isUnreachableReadError(this.#firstReadFailure?.error));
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
  retryRead(): Promise<void> {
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
    if (!value.configured) this.turnOffArmed = false;
    this.readFailure = null;
  }

  #fail(error: unknown): void {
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
    this.failure = failureOf(error);
  }

  #clearMessages(): void {
    this.failure = null;
    this.testPassed = false;
    this.turnOffArmed = false;
  }

  #validate(): Partial<Record<Field, string>> {
    const errors: Partial<Record<Field, string>> = {};
    for (const f of BUCKET_FIELDS) {
      if (missingBucketField(this.draft, f, true)) errors[f.field] = t(f.requiredKey!);
    }
    const endpoint = this.draft.endpoint.trim();
    if (endpoint !== "" && !isPlainWebAddress(endpoint)) {
      errors.endpoint = t("stream.form.endpoint_invalid");
    }
    return errors;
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
      if (current()) this.submitting = false;
    }
  }

  async #save(): Promise<void> {
    if (saveActionState(this.#scope).unchanged) return;
    if (!this.#ready()) return;
    this.submitting = true;
    const generation = this.#generation;
    const current = () => this.isConnected && generation === this.#generation;
    const submitted = this.#body();
    try {
      const settings = await this.api.saveStreamSettings(submitted);
      if (!current()) return;
      this.settings = settings;
      this.#scope?.commit(submitted);
      this.api.liveData.invalidate([{ type: "backup_status" }]);
      this.editing = (Object.keys(EMPTY) as Field[]).some(
        (field) => this.#body()[field] !== submitted[field],
      );
      if (!this.editing) {
        this.draft = { ...EMPTY };
        this.#releaseForm();
      }
      this.#resetForm();
    } catch (error) {
      if (current()) this.#fail(error);
    } finally {
      if (current()) this.submitting = false;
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
      if (current()) this.busy = false;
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
      if (current()) this.#fail(error);
    } finally {
      if (current()) this.busy = false;
    }
  }

  #startEdit(): void {
    // A new-bucket form a read replaced keeps its scope, whose baseline is not the stored bucket.
    this.#releaseForm();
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
  }

  #failureText(failure: Failure): string {
    const panelKey = PANEL_CODE_KEYS[failure.code];
    if (panelKey !== undefined) return t(panelKey);
    const reasonKey = failure.reason === null ? undefined : PROBE_REASON_KEYS[failure.reason];
    const message = codeMessage(failure.code);
    return reasonKey === undefined ? message : `${message} ${t(reasonKey)}`;
  }

  /** A failed read with no settings yet to show, drawn as the failed-load panel. */
  get #firstReadFailure(): { error: unknown } | null {
    const failure = this.readFailure;
    return this.settings === undefined && codeOf(failure?.error) !== "authorization.not_permitted"
      ? failure
      : null;
  }

  override render(): TemplateResult {
    const s = this.settings;
    const firstReadFailure = this.#firstReadFailure;
    const refusal = this.failure === null ? "" : this.#failureText(this.failure);
    return html`
      <section aria-labelledby="stream-title">
        <h2 id="stream-title">${t("stream.title")}</h2>
        <p class="hint">${t("stream.explanation")}</p>
        ${s === undefined ? nothing : this.#renderBody(s, refusal)}
        ${refusal && !s?.isPrimary ? html`<p class="error" role="alert">${refusal}</p>` : nothing}
        ${
          this.readFailure === null
            ? nothing
            : firstReadFailure !== null
              ? this.hideReadFailure
                ? nothing
                : dashboardReadNotice(
                    firstReadFailure.error,
                    () => this.retryRead(),
                    t("stream.settings_load_error"),
                  )
              : html`<p class="error" role="alert" data-test="read-failure">
                  ${this.#failureText(failureOf(this.readFailure.error))}
                </p>`
        }
      </section>
    `;
  }

  #renderBody(s: StreamSettingsView, refusal: string): TemplateResult {
    if (!s.isPrimary) {
      return html`<p class="hint" data-test="not-primary">${t("stream.not_primary")}</p>`;
    }
    return html`
      ${s.configured ? this.#renderStatus(s.status) : nothing}
      ${
        s.configured && s.bucket === null
          ? html`<p class="hint" data-test="settings-incomplete">
              ${t("stream.settings_incomplete")}
            </p>`
          : nothing
      }
      ${
        !s.configured || this.editing
          ? this.#renderForm(s.configured, refusal)
          : html`${formMessage(refusal)}
              <div class="actions">
                ${
                  canRetryStream(s.status)
                    ? html`<wt-button
                        variant="primary"
                        data-test="restart"
                        ?disabled=${this.busy}
                        @click=${() => void this.#restart()}
                        >${t("stream.restart")}</wt-button
                      >`
                    : nothing
                }
                <wt-button variant="secondary" data-test="change" @click=${() => this.#startEdit()}
                  >${t("stream.change")}</wt-button
                >
                <wt-button
                  variant=${this.turnOffArmed ? "danger" : "secondary"}
                  data-armed=${this.turnOffArmed ? "true" : nothing}
                  data-test="turn-off"
                  ?disabled=${this.busy}
                  @click=${() => void this.#turnOff()}
                  >${t(this.turnOffArmed ? "stream.turn_off_confirm" : "stream.turn_off")}</wt-button
                >
              </div>`
      }
    `;
  }

  #renderStatus(status: StreamStatusView): TemplateResult {
    const failure = streamFailureAlert(status);
    return html`
      <dl class="status" data-test="stream-status">
        <dt>${t("stream.status.state")}</dt>
        <dd>
          <span data-test="stream-state"
            >${
              failure === undefined
                ? t(stateKey(status))
                : alertMessage(failure.code, failure.params, currentLocale())
            }</span
          >
          ${
            failure !== undefined && streamAlertSuggestsDiagnostics(failure)
              ? html`<div class="status-action">
                  <wt-button
                    size="sm"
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
        </dd>
        ${"lagMs" in status ? this.#renderFreshness(status.lagMs, status.lastConfirmedUploadAt) : nothing}
        ${
          "bucketProblem" in status && status.bucketProblem !== null
            ? html`<dt>${t("stream.status.bucket_check")}</dt>
                <dd data-test="bucket-problem">
                  ${this.#bucketProblemText(status.bucketProblem.reason)}
                </dd>`
            : nothing
        }
      </dl>
    `;
  }

  #renderFreshness(lagMs: number, last: string | null): TemplateResult {
    const minutes = Math.floor(lagMs / 60_000);
    const lag =
      lagMs === 0
        ? t("stream.status.lag_none")
        : minutes === 0
          ? t("stream.status.lag_under_minute")
          : t("stream.status.lag_minutes").replace("{minutes}", String(minutes));
    return html`
      <dt>${t("stream.status.lag")}</dt>
      <dd data-test="stream-lag">${lag}</dd>
      <dt>${t("stream.status.last")}</dt>
      <dd data-test="stream-last">
        ${last === null ? t("stream.status.never") : formatRecentMinute(last, currentLocale())}
      </dd>
    `;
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
      <div class="form" @keydown=${(event: KeyboardEvent) => submitOnEnter(event, save())}>
        ${BUCKET_FIELDS.map((f) => this.#renderField(f, errors[f.field] ?? ""))}
        ${
          this.testPassed
            ? html`<p class="passed" data-test="test-passed" role="status">
                ${t("stream.form.test_passed")}
              </p>`
            : nothing
        }
        <p class="hint" data-test="encryption-setting">${t("stream.form.encryption_setting")}</p>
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
          <wt-button
            slot="secondary"
            variant="secondary"
            data-test="test"
            ?disabled=${this.submitting || invalid}
            @click=${() => void this.#test()}
            >${t("stream.form.test")}</wt-button
          >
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
      required: f.requiredKey !== undefined,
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
