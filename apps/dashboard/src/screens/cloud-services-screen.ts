import { LitElement, html, css, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  ChangeObserver,
  formMessage,
  formMessageStyles,
  baseStyles,
  pageTitleStyles,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-notice.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-text-preview.js";
import { QueryController, type DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import { subscribeLocalDay, formatRecentMinute } from "@waitron/shared";
import type { DashboardApi } from "../api/client.js";
import type {
  CloudOwnerRecoveryRequest,
  CloudBilling,
  CloudEmergency,
  CloudEmergencyPerson,
  CloudConnectionStatus,
} from "../api/cloud-api.js";
import { dashboardQuery } from "../api/live-queries.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage, codeOf, paramsOf, refusedPermission } from "../i18n/codes.js";
import { linkedCodeMessage } from "../passkey-errors.js";
import { lastIncludedDay } from "./cloud-billing-day.js";
import { cloudEndingMenus, cloudEndingMenusStyles } from "./cloud-ending-menus.js";
import { cloudEnded } from "./cloud-ended.js";
import { priceDisplay } from "./cloud-price-display.js";
import { cloudRefusalAction } from "./cloud-refusal-action.js";
import { cloudStopQuestion } from "./cloud-stop-question.js";
import { cloudRequestAction, cloudVenueRefused } from "./cloud-venue-refused.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import {
  dashboardReadError,
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";

/** Billing is read only where the server answers it: a live connection, on the primary. */
const readsBilling = (s: CloudConnectionStatus | undefined) =>
  s?.state === "complete" && s.isPrimary && s.installation?.state !== "revoked";
@customElement("dashboard-cloud-services-screen")
export class CloudServicesScreen extends LitElement {
  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
  }

  static override styles = [
    baseStyles,
    formMessageStyles,
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    emptyReadMessageStyles,
    pageTitleStyles,
    cloudEndingMenusStyles,
    css`
      :host {
        display: block;
      }
      h1 {
        margin: 0 0 var(--wt-space-4);
      }
      h2 {
        font-size: var(--wt-font-size-md);
        margin: var(--wt-space-5) 0 0;
      }
      h1 + [data-first-read-failed] {
        margin-block-end: var(--wt-space-3);
      }
      h1 + [data-first-read-failed],
      wt-card,
      .status-read {
        max-width: calc(var(--wt-space-6) * 18);
      }
      /* Only script focuses this, and it is not a control, so it draws no ring. */
      [data-test="cloud-error"]:focus-visible {
        outline: none;
      }
      /* The line leaves 12px below itself; its own button stands 8px below. */
      .refusal-action {
        display: flex;
        margin-block: calc(-1 * var(--wt-space-1)) var(--wt-space-3);
      }
      .refusal-action + wt-form-actions,
      :is([data-test="cloud-error"], [data-test="cloud-refusal"]) + wt-form-actions {
        /* The line already leaves the full gap. Offset the sticky bar's padding and border. */
        margin-block-start: calc(-1 * var(--wt-space-2) - 1px);
      }
      p,
      dl {
        margin-block: var(--wt-space-4);
      }
      section > .first-content-read,
      section > [data-first-read-failed],
      [data-first-read-failed] + #recovery-sign-in {
        margin-block-start: var(--wt-space-3);
      }
      dt {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-normal);
      }
      dd {
        margin: 0 0 var(--wt-space-3);
        overflow-wrap: anywhere;
        color: var(--wt-color-text);
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-bold);
      }
      .code {
        font-size: var(--wt-font-size-xl);
        font-weight: var(--wt-font-weight-bold);
      }
      .muted {
        color: var(--wt-color-text-muted);
      }
      h3 {
        font-size: var(--wt-font-size-sm);
        margin: var(--wt-space-4) 0 0;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-3);
      }
      @media (width <= 480px) {
        .reconnection-actions {
          flex-direction: column;
          align-items: flex-start;
        }
      }
      #connection-actions {
        margin-block-start: var(--wt-space-3);
      }
      #connection-actions > [role="group"] {
        flex-basis: 100%;
      }
      a {
        color: var(--wt-color-primary-text);
        display: inline-flex;
        align-items: center;
        min-height: var(--wt-tap-min);
      }
      .form-message a {
        min-height: 0;
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) canManageEmergency = false;
  @property({ attribute: false }) canManageMenus = false;
  @state() private emergencyPeople: CloudEmergencyPerson[] | undefined;
  @state() private peopleError: string | undefined;
  readonly #peopleQueries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      this.emergencyPeople = undefined;
      this.peopleError = codeOf(error);
    },
  );
  @state() private recoveryRequests?: CloudOwnerRecoveryRequest[];
  @state() private recoveryChoice?: {
    action: "approve" | "refuse";
    request: CloudOwnerRecoveryRequest;
  };
  @state() private recoveryBusy = false;
  @state() private recoveryReadError?: { error: unknown };
  readonly #recoveryRead = new FirstListRead(
    this,
    () => this.recoveryBusy && !this.recoveryChoice && !this.recoveryReadError,
  );
  @state() private recoveryActionError?: string;
  @state() private recoveryNotice?: "cloud.recovery_approved" | "cloud.recovery_refused";
  #recoveryGeneration = 0;
  #recoveryKey = "";
  #recoveryBinding() {
    const s = this.status,
      r = s?.registration;
    return this.isConnected && readsBilling(s) && !s?.isRemote && r
      ? JSON.stringify([
          s.requestId,
          s.environment,
          r.organisationId,
          r.legalBusinessId,
          r.venueId,
          r.installationId,
        ])
      : "";
  }
  #clearRecovery() {
    this.#recoveryGeneration++;
    this.recoveryRequests = undefined;
    this.recoveryChoice = undefined;
    this.recoveryBusy = false;
    this.recoveryReadError = this.recoveryActionError = this.recoveryNotice = undefined;
  }
  async #onRecoveryLoad() {
    this.recoveryActionError = this.recoveryNotice = undefined;
    await this.#loadRecovery();
    await this.updateComplete;
    if (
      (document.activeElement === document.body ||
        this.shadowRoot?.activeElement?.id === "recovery-load") &&
      this.recoveryReadError
    )
      this.shadowRoot
        ?.querySelector<HTMLElement>(
          dashboardReadError(this.recoveryReadError.error).unreachable
            ? "h1 + [data-first-read-failed] [data-first-read-retry]"
            : "#recovery-load ~ [data-first-read-failed] [data-first-read-retry]",
        )
        ?.focus();
  }
  async #loadRecovery() {
    const key = this.#recoveryBinding();
    if (!key || this.recoveryBusy) return;
    const generation = ++this.#recoveryGeneration;
    this.recoveryBusy = true;
    this.recoveryRequests = undefined;
    try {
      const { requests } = await this.api.readCloudOwnerRecovery();
      if (generation !== this.#recoveryGeneration || key !== this.#recoveryBinding()) return;
      const r = this.status!.registration!;
      if (
        requests.some(
          (v) =>
            v.organisationId !== r.organisationId ||
            v.legalBusinessId !== r.legalBusinessId ||
            v.venueId !== r.venueId ||
            v.installationId !== r.installationId ||
            v.environment !== this.status!.environment,
        )
      ) {
        this.recoveryReadError = { error: { code: "cloud.binding_conflict" } };
        return;
      }
      this.recoveryReadError = undefined;
      this.recoveryRequests = requests;
    } catch (error) {
      if (generation === this.#recoveryGeneration) this.recoveryReadError = { error };
    } finally {
      if (generation === this.#recoveryGeneration) this.recoveryBusy = false;
    }
  }
  async #decideRecovery() {
    const choice = this.recoveryChoice,
      key = this.#recoveryBinding();
    if (!choice || !key || this.recoveryBusy) return;
    const generation = ++this.#recoveryGeneration;
    this.recoveryBusy = true;
    this.recoveryActionError = this.recoveryNotice = undefined;
    let saved = false;
    try {
      await this.api.decideCloudOwnerRecovery(choice.action, choice.request);
      if (generation !== this.#recoveryGeneration || key !== this.#recoveryBinding()) return;
      this.recoveryChoice = undefined;
      this.recoveryNotice =
        choice.action === "approve" ? "cloud.recovery_approved" : "cloud.recovery_refused";
      saved = true;
    } catch (error) {
      if (generation === this.#recoveryGeneration) {
        this.recoveryActionError = codeOf(error);
        if (this.recoveryActionError === "cloud.request_unavailable") {
          this.recoveryChoice = undefined;
          this.recoveryRequests = this.recoveryRequests?.filter(
            (r) => r.requestId !== choice.request.requestId,
          );
          if (!this.recoveryRequests?.length) this.recoveryRequests = undefined;
        }
      }
    } finally {
      if (generation === this.#recoveryGeneration) this.recoveryBusy = false;
    }
    if (saved) void this.#loadRecovery();
  }
  #askRecovery(action: "approve" | "refuse", request: CloudOwnerRecoveryRequest) {
    this.recoveryActionError = undefined;
    this.recoveryChoice = { action, request };
  }
  #recoveryIdentity(r: CloudOwnerRecoveryRequest) {
    return html`<dl>
      <dt>${t("cloud.recovery_account")}</dt>
      <dd>${r.email}<br />${r.accountId}</dd>
      <dt>${t("cloud.organisation")}</dt>
      <dd>
        ${this.status?.organisationName ? html`${this.status.organisationName}<br />` : nothing}${r.organisationId}
      </dd>
      <dt>${t("cloud.business")}</dt>
      <dd>
        ${this.status?.legalBusinessName ? html`${this.status.legalBusinessName}<br />` : nothing}${r.legalBusinessId}
      </dd>
      <dt>${t("cloud.recovery_venue")}</dt>
      <dd>${r.venueId}</dd>
      <dt>${t("cloud.recovery_expires")}</dt>
      <dd>
        <time datetime=${r.expiresAt}>${formatRecentMinute(r.expiresAt, currentLocale())}</time>
      </dd>
    </dl>`;
  }
  #recoveryPanel(s: CloudConnectionStatus) {
    const read = this.recoveryReadError;
    const readCode = read && codeOf(read.error);
    const action = this.recoveryActionError;
    const choice = this.recoveryChoice;
    const refusal = !action
      ? ""
      : action === "cloud.request_unavailable"
        ? t("cloud.recovery_changed")
        : codeMessage(action);
    const readState = html`${read ? this.#detailNotice("recovery") : this.#recoveryRead.render("recovery-loading")}
    ${[action, readCode].includes("cloud.owner_recovery_admin_required") ? html`<wt-button id="recovery-sign-in" @click=${() => this.dispatchEvent(new CustomEvent("admin-sign-in", { bubbles: true, composed: true }))}>${t("cloud.recovery_sign_in")}</wt-button>` : nothing}`;
    return html`<section>
      <h2>${t("cloud.recovery_title")}</h2>
      <p>${t(s.isRemote ? "cloud.recovery_local" : "cloud.recovery_help")}</p>
      ${
        s.isRemote
          ? nothing
          : html` <wt-button
                id="recovery-load"
                variant="primary"
                .disabled=${this.recoveryBusy}
                @click=${this.#onRecoveryLoad}
                >${t("cloud.recovery_load")}</wt-button
              >
              ${this.recoveryNotice ? html`<p role="status">${t(this.recoveryNotice)}</p>` : nothing}
              ${choice ? nothing : html`${formMessage(refusal)}${readState}`}
              ${this.recoveryRequests?.length === 0 ? emptyReadMessage(t("cloud.recovery_empty")) : nothing}
              ${this.recoveryRequests?.map(
                (r) =>
                  html`<div style="--wt-form-actions-in-place: true">
                    ${this.#recoveryIdentity(r)}
                    <wt-form-actions
                      ><wt-button
                        id=${`recovery-refuse-${r.requestId}`}
                        aria-label=${`${t("cloud.recovery_refuse")}: ${r.email}`}
                        variant="danger"
                        .disabled=${this.recoveryBusy}
                        @click=${() => this.#askRecovery("refuse", r)}
                        >${t("cloud.recovery_refuse")}</wt-button
                      >
                      <wt-button
                        id=${`recovery-approve-${r.requestId}`}
                        aria-label=${`${t("cloud.recovery_approve")}: ${r.email}`}
                        variant="primary"
                        .disabled=${this.recoveryBusy}
                        @click=${() => this.#askRecovery("approve", r)}
                        >${t("cloud.recovery_approve")}</wt-button
                      ></wt-form-actions
                    >
                  </div>`,
              )}
              <wt-modal
                id="recovery-dialog"
                size="compact"
                .open=${!!choice}
                .dismissible=${!this.recoveryBusy}
                heading=${t(choice?.action === "refuse" ? "cloud.recovery_refuse" : "cloud.recovery_approve")}
                @wt-close=${(e: Event) => {
                  e.stopPropagation();
                  this.recoveryChoice = undefined;
                }}
              >
                ${
                  choice
                    ? html`${this.#recoveryIdentity(choice.request)}
                        <p>
                          ${t(choice.action === "approve" ? "cloud.recovery_approve_help" : "cloud.recovery_refuse_help")}
                        </p>
                        ${readState}`
                    : nothing
                }
                <wt-form-actions slot="footer" .error=${refusal}>
                  <wt-button
                    slot="cancel"
                    id="recovery-cancel"
                    .disabled=${this.recoveryBusy}
                    @click=${() => (this.recoveryChoice = undefined)}
                    >${t("action.cancel")}</wt-button
                  >
                  <wt-button
                    id="recovery-confirm"
                    variant=${choice?.action === "refuse" ? "danger" : "primary"}
                    .loading=${this.recoveryBusy}
                    @click=${() => void this.#decideRecovery()}
                    >${t(choice?.action === "refuse" ? "cloud.recovery_refuse" : "cloud.recovery_approve")}</wt-button
                  >
                </wt-form-actions>
              </wt-modal>`
      }
    </section>`;
  }
  @state() private status: CloudConnectionStatus | undefined;
  @state() private busy = false;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  private actionFailure?: unknown;
  #connecting?: string;
  @state() private error: string | undefined;
  @state() private requestUnavailable = false;
  @state() private signInResult?: "retry" | "cancelled";
  @state() private confirmingStop = false;
  @state() private confirmingRemoteOff = false;
  #generation = 0;
  #clock: ReturnType<typeof setTimeout> | undefined;
  /** The status read's own failure, kept apart from `error` so its recovery never clears an action's. */
  @state() private readError: { error: unknown } | null = null;
  readonly #statusRead = new FirstListRead(
    this,
    () => !this.status && !this.readError && !this.error,
  );
  /** Counts applied action results, so a read that started before one cannot replace it. */
  #actionResults = 0;
  readonly #queries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      this.readError = { error };
    },
  );
  /** Undefined until the first answer, and again after a failure, so no old value stays shown; null
   * once Cloud says it does not offer this, which a failure leaves alone. */
  @state() private billing: CloudBilling | null | undefined;
  get #billingFailure() {
    return this.#billingQueries.failure("getCloudBilling");
  }
  #billingKey: string | undefined;
  // Its own controller, so a billing failure never becomes the status read's `readError`.
  readonly #billingQueries = new QueryController(
    this,
    () => this.api.liveData,
    () => {
      if (this.billing !== null) this.billing = undefined;
    },
  );
  @state() private emergency: CloudEmergency | null | undefined;
  get #emergencyFailure() {
    return this.#emergencyQueries.failure("getCloudEmergency");
  }
  #emergencyKey: string | undefined;
  readonly #emergencyQueries = new QueryController(
    this,
    () => this.api.liveData,
    () => {
      if (this.emergency !== null) this.emergency = undefined;
    },
  );
  readonly #peopleRead = new FirstListRead(
    this,
    () =>
      !!this.#emergencyKey &&
      this.emergency !== null &&
      this.canManageEmergency &&
      !this.emergencyPeople &&
      !this.peopleError,
  );
  #detailNotice(name?: "status" | "recovery" | "billing" | "emergency" | "people") {
    const key = this.#emergencyKey,
      billingKey = this.#billingKey;
    const reads = {
      status: [this.readError, t("cloud.status_load_error"), () => this.#watchStatus()],
      recovery: [
        this.recoveryReadError,
        t("cloud.recovery_load_error"),
        () => this.#loadRecovery(),
      ],
      billing: [
        this.#billingFailure,
        t("cloud.billing_load_error"),
        () => billingKey && this.#loadBilling(billingKey),
      ],
      emergency: [
        this.#emergencyFailure,
        t("cloud.emergency_load_error"),
        () => key && this.#loadEmergency(key),
      ],
      people: [
        this.#peopleQueries.failure("getCloudEmergencyPeople"),
        t("cloud.emergency_people_unavailable"),
        () => key && this.#loadPeople(key),
      ],
    } as const;
    const offline = Object.values(reads).filter(
      ([f]) => f && dashboardReadError(f.error).unreachable,
    );
    const read = name ? reads[name] : offline[0];
    if (!read || (name && offline.includes(read))) return nothing;
    const [failure, subject, retry] = read;
    if (!failure) return nothing;
    return dashboardReadNotice(
      failure.error,
      () => (name ? retry() : Promise.all(offline.map(([, , load]) => load()))),
      subject,
      name === "recovery" && this.recoveryBusy,
    );
  }
  #stopPeople() {
    this.emergencyPeople = undefined;
    this.peopleError = undefined;
    this.#peopleQueries.release("getCloudEmergencyPeople");
  }
  #stopEmergency() {
    this.#stopPeople();
    this.#emergencyQueries.release("getCloudEmergency");
    this.#emergencyKey = undefined;
    this.emergency = undefined;
  }
  #watchEmergency() {
    if (!this.isConnected) return;
    const key =
      readsBilling(this.status) && this.status?.registration
        ? JSON.stringify([this.status?.registration, this.canManageEmergency])
        : undefined;
    if (key === this.#emergencyKey) return;
    this.#stopEmergency();
    if (key === undefined) return;
    this.#emergencyKey = key;
    if (this.canManageEmergency) void this.#loadPeople(key);
    void this.#loadEmergency(key);
  }
  #loadPeople(key: string) {
    return this.#peopleQueries
      .watch(
        "getCloudEmergencyPeople",
        dashboardQuery(this.api, "getCloudEmergencyPeople", []),
        (value) => {
          if (key === this.#emergencyKey) {
            this.emergencyPeople = value;
            this.peopleError = undefined;
          }
        },
      )
      .catch(() => undefined);
  }
  #loadEmergency(key: string) {
    const query = dashboardQuery(this.api, "getCloudEmergency", []);
    return this.#emergencyQueries
      .watch("getCloudEmergency", { ...query, key: `${query.key}:${key}` }, (value) => {
        if (key !== this.#emergencyKey) return;
        if (value === null) this.#stopPeople();
        else if (this.emergency === null && this.canManageEmergency) void this.#loadPeople(key);
        this.emergency = value;
      })
      .catch(() => undefined);
  }
  override connectedCallback() {
    super.connectedCallback();
    this.signInResult = undefined;
    try {
      const result = sessionStorage.getItem("waitron-cloud-sign-in-result");
      sessionStorage.removeItem("waitron-cloud-sign-in-result");
      if (result === "retry" || result === "cancelled") this.signInResult = result;
    } catch {
      // The connection status is still available when the browser blocks tab storage.
    }
    this.busy = false;
    this.confirmingStop = false;
    this.confirmingRemoteOff = false;
    void this.#watchStatus(true);
  }
  #watchStatus(opening = false): Promise<void> {
    const generation = this.#generation;
    const query = dashboardQuery(this.api, "getCloudStatus", []);
    return (
      this.#queries
        .watch(
          "getCloudStatus",
          {
            ...query,
            key: `${query.key}:action-stamped`,
            read: async () => {
              const actionResults = this.#actionResults;
              return { actionResults, status: await query.read() };
            },
          },
          ({ actionResults, status }) => {
            this.readError = null;
            if (this.busy || actionResults !== this.#actionResults) return;
            this.status = status;
            if (status.installation?.state === "revoked") this.confirmingStop = false;
          },
        )
        // Only the opening read takes focus: a background read fails again on every retry.
        .catch(() => (opening ? this.#focusError(generation, true) : undefined))
    );
  }
  #retryStatus(): Promise<void> {
    this.readError = null;
    return this.#watchStatus();
  }
  override disconnectedCallback() {
    this.#clearRecovery();
    this.#recoveryKey = "";
    clearTimeout(this.#clock);
    this.#generation++;
    this.#stopBilling();
    this.#stopEmergency();
    super.disconnectedCallback();
  }
  protected override willUpdate() {
    const { state, requestId } = this.status ?? {};
    if (state === "complete" && requestId && requestId === this.#connecting)
      this.error = this.actionFailure = undefined;
    const key = this.#recoveryBinding();
    if (key !== this.#recoveryKey) {
      this.#clearRecovery();
      this.#recoveryKey = key;
    }
    this.#watchEmergency();
    this.#watchBilling();
  }
  #watchBilling() {
    // A detached screen's last update must not start a watch nobody releases.
    if (!this.isConnected) return;
    // An unchanged key returns early: `watch` would replace the slot and read again.
    const key = readsBilling(this.status)
      ? JSON.stringify(this.status?.registration ?? null)
      : undefined;
    if (key === this.#billingKey) return;
    this.#stopBilling();
    if (key === undefined) return;
    this.#billingKey = key;
    void this.#loadBilling(key);
  }
  #loadBilling(key: string) {
    const query = dashboardQuery(this.api, "getCloudBilling", []);
    return this.#billingQueries
      .watch("getCloudBilling", { ...query, key: `${query.key}:${key}` }, (billing) => {
        if (key === this.#billingKey) this.billing = billing;
      })
      .catch(() => undefined);
  }
  #stopBilling() {
    this.#billingQueries.release("getCloudBilling");
    this.#billingKey = undefined;
    this.billing = undefined;
  }
  protected override updated() {
    clearTimeout(this.#clock);
    if (this.isConnected && this.status?.state === "complete")
      this.#clock = setTimeout(() => this.requestUpdate(), 1000);
  }
  #showResult(result: CloudConnectionStatus) {
    this.#actionResults++;
    this.status = {
      errorReportsEnabled: this.status?.errorReportsEnabled,
      errorReportExample: this.status?.errorReportExample,
      ...result,
    };
    if (result.installation?.state === "revoked") this.confirmingStop = false;
  }
  async #run(
    request: () => Promise<CloudConnectionStatus>,
    readAfterFailure = false,
    connecting?: string,
  ) {
    if (this.busy) return;
    this.busy = true;
    this.#connecting = connecting;
    this.actionFailure = undefined;
    this.error = undefined;
    this.readError = null;
    const generation = this.#generation;
    try {
      const result = await request();
      if (generation === this.#generation) {
        this.#showResult(result);
        this.requestUnavailable = false;
      }
    } catch (error) {
      if (generation === this.#generation) {
        this.actionFailure = error;
        this.error = codeOf(error);
        if (this.error === "cloud.request_unavailable") this.requestUnavailable = true;
        if (readAfterFailure || this.error === "cloud.request_not_found") {
          // Only a check asks Cloud: the box misses a connection whose reply never reached it.
          // With no saved request, only the status says whether the venue can connect again.
          const asksCloud = connecting && this.error !== "cloud.request_not_found";
          const read = asksCloud ? this.api.checkCloudConnection() : this.api.getCloudStatus();
          const status = await read
            .catch(() => (asksCloud ? this.api.getCloudStatus() : undefined))
            .catch(() => undefined);
          if (status && generation === this.#generation) this.#showResult(status);
        }
      }
    } finally {
      if (generation === this.#generation) {
        this.busy = false;
        if (this.error) await this.#focusError(generation);
      }
    }
  }
  async #focusError(generation: number, opening = false) {
    await this.updateComplete;
    if (generation !== this.#generation) return;
    const target =
      opening && this.status
        ? "h1 + [data-first-read-failed] [data-first-read-retry], wt-card > [data-first-read-failed] [data-first-read-retry]"
        : "[data-test=cloud-error]";
    this.shadowRoot?.querySelector<HTMLElement>(target)?.focus();
  }
  #connect() {
    const status = this.status!;
    if (!status.sameTabSignIn) return this.api.startCloudConnection();
    this.signInResult = undefined;
    const key = "waitron-cloud-sign-in-tab";
    const tab = sessionStorage.getItem(key) ?? crypto.randomUUID();
    sessionStorage.setItem(key, tab);
    const generation = this.#generation;
    return this.api.startCloudSignIn(tab).then(({ authorizationUrl }) => {
      if (authorizationUrl) {
        if (generation === this.#generation) location.assign(authorizationUrl);
        return status;
      }
      return this.api.getCloudStatus();
    });
  }
  #complete(s: CloudConnectionStatus) {
    if (!s.requestId || !s.organisationId || !s.legalBusinessId) return;
    const { requestId, organisationId, legalBusinessId } = s;
    void this.#run(
      () => this.api.completeCloudConnection({ requestId, organisationId, legalBusinessId }),
      true,
      requestId,
    );
  }
  #emergency(s: CloudConnectionStatus) {
    const answer = this.emergency;
    if (answer === null || (!answer && !this.#emergencyFailure)) return nothing;
    const facts = answer?.emergency,
      prices = answer?.prices;
    const { money, vat } = priceDisplay(prices);
    const address = facts?.status === "ready" ? facts.address : null;
    const people =
      this.canManageEmergency && this.peopleError !== "authorization.not_permitted"
        ? this.emergencyPeople
        : undefined;
    const names = (withAuthenticator: boolean) =>
      people!
        .filter((p) => p.hasAuthenticator === withAuthenticator)
        .map((p) => p.displayName)
        .join(", ") || t("cloud.emergency_nobody");
    return html`<section data-test="cloud-emergency" aria-labelledby="cloud-emergency-heading">
      <h2 id="cloud-emergency-heading">${t("cloud.emergency")}</h2>
      ${this.#emergencyFailure ? this.#detailNotice("emergency") : nothing}
      ${facts?.status === "unavailable" ? html`<p>${t("cloud.emergency_unavailable")}</p>` : nothing}
      ${answer?.stale ? html`<p>${t("cloud.emergency_stale")}</p>` : nothing}
      ${
        facts?.status === "ready"
          ? html`<p>
              ${facts.open ? t("cloud.emergency_open") : t(`cloud.emergency_${facts.closedReason!}`)}
            </p>`
          : nothing
      }
      ${address && facts?.status === "ready" && facts.open ? html`<p>${t("cloud.emergency_first_step")}</p>` : nothing}
      ${
        address || people
          ? html`<dl>
              ${
                address
                  ? html`<dt>${t("cloud.emergency_address")}</dt>
                      <dd>
                        <a href=${address} target="_blank" rel="noopener noreferrer"
                          >${new URL(address).hostname}</a
                        >
                      </dd>`
                  : nothing
              }
              ${
                people
                  ? html`<dt>${t("cloud.emergency_people")}</dt>
                      <dd>${names(true)}</dd>
                      <dt>${t("cloud.emergency_needs_authenticator")}</dt>
                      <dd data-test="emergency-needs-authenticator">${names(false)}</dd>`
                  : nothing
              }
            </dl>`
          : nothing
      }
      ${
        facts?.status === "ready"
          ? html`<p class="muted">
              ${t("cloud.emergency_checked")}:
              <time datetime=${answer!.asOf}
                >${formatRecentMinute(answer!.asOf, currentLocale())}</time
              >
            </p>`
          : nothing
      }
      ${prices?.status === "published" ? html`<p>${fill("cloud.emergency_daily", { amount: money(Number((BigInt(prices.hostedMonthlyCents) + 15n) / 30n)), vat })}</p>` : prices?.status === "unavailable" ? html`<p>${t("cloud.billing_prices_unpublished")}</p>` : nothing}
      ${
        this.canManageEmergency && this.peopleError !== "authorization.not_permitted"
          ? this.peopleError
            ? this.#detailNotice("people")
            : this.#peopleRead.render("people-loading")
          : html`<p>${t("cloud.emergency_permission")}</p>
              <wt-button
                @click=${() => this.dispatchEvent(new CustomEvent("admin-sign-in", { bubbles: true, composed: true }))}
                >${t("cloud.emergency_sign_in")}</wt-button
              >`
      }
      <div class="actions">
        <a href="/backup?recovery-pack=make">${t("cloud.emergency_print_pack")}</a>
        ${s.accountUrl ? html`<a href=${s.accountUrl} target="_blank" rel="noopener noreferrer">${t("cloud.account")}</a>` : nothing}
      </div>
    </section>`;
  }
  #billing(s: CloudConnectionStatus) {
    const answer = this.billing;
    if (answer === null || (!answer && !this.#billingFailure)) return nothing;
    const locale = currentLocale();
    const level = (value: string) =>
      t(`cloud.billing_level_${value}` as "cloud.billing_level_hosted");
    const facts = answer?.billing;
    const prices = answer?.prices;
    const { money, vat } = priceDisplay(prices);
    return html`<section data-test="cloud-billing" aria-labelledby="cloud-billing-heading">
      <h2 id="cloud-billing-heading">${t("cloud.billing")}</h2>
      ${this.#billingFailure ? this.#detailNotice("billing") : nothing}
      ${
        facts?.status === "unavailable"
          ? html`<p>${t("cloud.billing_unavailable")}</p>`
          : facts?.status === "ready"
            ? html`<dl>
                <dt>${t("cloud.billing_plan")}</dt>
                <dd>${level(facts.level)}</dd>
                <dt>${t("cloud.billing_status")}</dt>
                <dd>${t(`cloud.billing_state_${facts.state}`)}</dd>
                ${
                  facts.period
                    ? html`<dt>
                          ${t(facts.period.kind === "trial" ? "cloud.billing_last_trial" : "cloud.billing_last_paid")}
                        </dt>
                        <dd>
                          ${lastIncludedDay(facts.period.until, locale)}${
                            facts.period.level === facts.level
                              ? ""
                              : ` (${level(facts.period.level)})`
                          }
                        </dd>`
                    : nothing
                }
              </dl>`
            : nothing
      }
      ${
        prices?.status === "published"
          ? html`<dl>
              <dt>${level("registered")}</dt>
              <dd>${t("cloud.billing_free")}</dd>
              <dt>${level("connected")}</dt>
              <dd>
                ${fill("cloud.billing_monthly", { price: money(prices.connectedMonthlyCents), vat })}
              </dd>
              <dt>${level("hosted")}</dt>
              <dd>
                ${fill("cloud.billing_daily", { price: money(prices.hostedMonthlyCents), vat })}
              </dd>
            </dl>`
          : prices?.status === "unavailable"
            ? html`<p>${t("cloud.billing_prices_unpublished")}</p>`
            : nothing
      }
      ${
        s.accountUrl
          ? html`<a
              id="cloud-account"
              href=${s.accountUrl}
              target="_blank"
              rel="noopener noreferrer"
              >${t("cloud.account")}</a
            >`
          : nothing
      }
    </section>`;
  }
  #installation(
    s: CloudConnectionStatus,
    installation: Exclude<CloudConnectionStatus["installation"], { state: "revoked" }>,
  ) {
    const date = (value: string | null | undefined) =>
      value
        ? html`<time datetime=${value}>${formatRecentMinute(value, currentLocale())}</time>`
        : t("cloud.never_contacted");
    const names = {
      remote_access: "cloud.remote",
      continuous_backup: "cloud.continuous",
      retained_snapshots: "cloud.snapshots",
      content_translation: "cloud.translation",
    } as const;
    const services = installation?.services.length
      ? installation.services
      : (["remote_access", "continuous_backup", "retained_snapshots"] as const).map((service) => ({
          service,
          state: "unconfigured" as const,
          health: "unknown" as const,
          observedAt: null,
        }));
    const remoteHelp = t(
      s.environment !== "production"
        ? "cloud.remote_help"
        : s.remoteAccessEnabled
          ? "cloud.remote_menu_help"
          : "cloud.remote_off_menu_help",
    );
    return html`<p role="status">${t(`cloud.access_${installation?.state ?? "pending"}`)}</p>
      <dl>
        <dt>${t("cloud.last_contact")}</dt>
        <dd>${date(installation?.lastContactAt)}</dd>
        <dt>${t("cloud.access_expires")}</dt>
        <dd>${date(installation?.leaseExpiresAt)}</dd>
        ${services.map(
          (service) =>
            html`<dt>${t(names[service.service])}</dt>
              <dd>
                ${
                  service.service === "remote_access" && s.remoteAccessEnabled === false
                    ? t("cloud.remote_off")
                    : html`${t(`cloud.state_${service.state}`)} ·
                      ${t(`cloud.health_${!service.observedAt || Date.parse(service.observedAt) <= Date.now() - 300000 ? "unknown" : service.health}`)}`
                }
              </dd>`,
        )}
      </dl>
      ${
        typeof s.remoteAccessEnabled === "boolean"
          ? html`<section aria-labelledby="remote-access-heading">
              <h2 id="remote-access-heading">${t("cloud.remote_local")}</h2>
              <p data-test="remote-access-status" role="status">
                ${
                  s.remoteAccessPlanRequired && this.error !== "cloud.tunnel_plan_required"
                    ? codeMessage("cloud.tunnel_plan_required")
                    : t(s.remoteAccessEnabled ? "cloud.remote_on" : "cloud.remote_off")
                }
              </p>
              <p>${remoteHelp}</p>
              ${
                s.isPrimary
                  ? html`<wt-button
                      id="remote-access"
                      variant="primary"
                      .disabled=${this.busy}
                      @click=${() => {
                        if (s.isRemote && s.remoteAccessEnabled) this.confirmingRemoteOff = true;
                        else
                          void this.#run(
                            () => this.api.setCloudRemoteAccess(!s.remoteAccessEnabled),
                            true,
                          );
                      }}
                      >${t(s.remoteAccessEnabled ? "cloud.remote_turn_off" : "cloud.remote_turn_on")}</wt-button
                    >`
                  : nothing
              }
              <wt-modal
                id="remote-off-dialog"
                size="compact"
                .open=${this.confirmingRemoteOff}
                heading=${t("cloud.remote_turn_off")}
                @wt-close=${(event: Event) => {
                  event.stopPropagation();
                  this.confirmingRemoteOff = false;
                }}
              >
                <p>${remoteHelp}</p>
                <wt-form-actions slot="footer">
                  <wt-button
                    slot="cancel"
                    id="remote-off-cancel"
                    @click=${() => (this.confirmingRemoteOff = false)}
                    >${t("action.cancel")}</wt-button
                  >
                  <wt-button
                    id="remote-off-confirm"
                    variant="primary"
                    @click=${() => {
                      this.confirmingRemoteOff = false;
                      void this.#run(() => this.api.setCloudRemoteAccess(false), true);
                    }}
                    >${t("cloud.remote_turn_off")}</wt-button
                  >
                </wt-form-actions>
              </wt-modal>
            </section>`
          : nothing
      }
      <div class="actions" id="connection-actions">
        ${
          s.isPrimary
            ? html`<wt-button
                id="refresh"
                .disabled=${this.busy}
                @click=${() => {
                  void this.#run(() => this.api.refreshCloudConnection());
                }}
                >${t("cloud.refresh")}</wt-button
              >`
            : nothing
        }
        ${cloudStopQuestion(
          s,
          this.confirmingStop,
          this.busy,
          (asking) => (this.confirmingStop = asking),
          () => void this.#run(() => this.api.revokeCloudConnection()),
        )}
        ${
          // Only once both cards are known to be absent, so no first answer moves the link into a card.
          s.accountUrl &&
          readsBilling(s) &&
          this.billing === null &&
          (this.emergency === null || !this.#emergencyKey)
            ? html`<a href=${s.accountUrl} target="_blank" rel="noopener noreferrer"
                >${t("cloud.account")}</a
              >`
            : nothing
        }
      </div>`;
  }
  #errorLine(code: string | null | undefined) {
    if (!code) return nothing;
    const permission = this.actionFailure ? refusedPermission(this.actionFailure) : undefined;
    return html`<div tabindex="-1" data-test="cloud-error">
        ${formMessage(permission === "menu.manage" ? t("cloud.menu_permission") : linkedCodeMessage(code, paramsOf(this.actionFailure)))}
      </div>
      ${cloudRefusalAction(this.actionFailure, this.canManageMenus, this.permissionContinuation)}`;
  }
  override render() {
    // One heading for both views, so a successful Try again can still move focus to it.
    return html`<h1>${t("nav.cloud")}</h1>
      ${this.status ? this.#detailNotice() : nothing}
      ${this.status ? this.#renderStatus(this.status) : this.#renderStatusRead()}`;
  }
  #renderStatusRead() {
    return html`<div class="status-read">
      ${this.#errorLine(this.error)}
      ${
        this.readError
          ? html`<div data-test="cloud-error" tabindex="-1">
              ${dashboardReadNotice(
                this.readError.error,
                () => this.#retryStatus(),
                t("cloud.status_load_error"),
              )}
            </div>`
          : this.#statusRead.render()
      }
    </div>`;
  }
  #renderStatus(s: CloudConnectionStatus) {
    const button = (
      id: string,
      label: string,
      request: () => Promise<CloudConnectionStatus>,
      variant = "secondary",
    ) =>
      html`<wt-button
        id=${id}
        variant=${variant}
        .disabled=${this.busy}
        @click=${() => {
          void this.#run(request);
        }}
        >${label}</wt-button
      >`;
    const reconnect = () => this.api.reconnectCloudConnection();
    const error = this.error || s.replacementError;
    const checking = s.configured && (s.state === "awaiting_cloud" || s.state === "awaiting_local");
    return html`<wt-card>
      ${this.#detailNotice("status")} ${checking ? nothing : this.#errorLine(error)}
      ${
        !s.configured
          ? html`<p>${t("cloud.not_configured")}</p>`
          : html` ${!s.isPrimary ? html`<p>${t("cloud.not_primary")}</p>` : nothing}
            ${
              s.state === "not_connected"
                ? s.replacementError
                  ? s.replacementError === "cloud.replacement_state_invalid" && s.isPrimary
                    ? button("reissue-reconnection", t("cloud.replacement_reissue"), () =>
                        this.api.reissueCloudReplacement(),
                      )
                    : nothing
                  : s.replacement || s.replacementPending || s.replacementEligible
                    ? html`<p>${t("cloud.replacement_intro")}</p>
                        ${
                          s.replacement
                            ? html`
                                <p role="status">
                                  ${t(s.replacement.state === "complete" ? "cloud.replacement_approved" : "cloud.replacement_waiting")}
                                </p>
                                <dl>
                                  <dt>${t("cloud.replacement_old")}</dt>
                                  <dd>${s.replacement.oldInstallationId}</dd>
                                  <dt>${t("cloud.organisation")}</dt>
                                  <dd>${s.replacement.organisationName}</dd>
                                  <dt>${t("cloud.business")}</dt>
                                  <dd>${s.replacement.legalBusinessName}</dd>
                                </dl>
                                <p>${t("cloud.replacement_warning")}</p>
                                ${
                                  s.replacement.state === "awaiting_owner" && s.replacementApproval
                                    ? html`
                                        <p>${t("cloud.replacement_code")}</p>
                                        <p class="code">${s.replacementApproval.code}</p>
                                        <a
                                          id="replacement-open-cloud"
                                          href=${s.replacementApproval.openCloudUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          >${t("cloud.open")}</a
                                        >
                                      `
                                    : nothing
                                }
                              `
                            : s.replacementPending
                              ? html`<p role="status">${t("cloud.replacement_pending")}</p>
                                  ${
                                    s.replacementApproval
                                      ? html`
                                          <p>${t("cloud.replacement_code")}</p>
                                          <p class="code">${s.replacementApproval.code}</p>
                                          <a
                                            id="replacement-open-cloud"
                                            href=${s.replacementApproval.openCloudUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            >${t("cloud.open")}</a
                                          >
                                        `
                                      : nothing
                                  } `
                              : nothing
                        }
                        ${
                          s.isPrimary
                            ? html`<div class="actions reconnection-actions">
                                ${
                                  s.replacement || s.replacementPending
                                    ? button(
                                        "check-reconnection",
                                        t("cloud.replacement_check"),
                                        () => this.api.checkCloudReplacement(),
                                        "primary",
                                      )
                                    : button(
                                        "request-reconnection",
                                        t("cloud.replacement_request"),
                                        () => this.api.prepareCloudReplacement(),
                                        "primary",
                                      )
                                }
                                ${s.replacement?.state === "complete" ? nothing : button("connect", t("cloud.connect"), () => this.#connect())}
                              </div>`
                            : nothing
                        }`
                    : html`<p>${t("cloud.intro")}</p>
                        ${
                          s.sameTabSignIn && this.signInResult
                            ? html`<p role="status">
                                ${t(this.signInResult === "cancelled" ? "cloud.sign_in_cancelled" : "cloud.sign_in_retry")}
                              </p>`
                            : nothing
                        }
                        ${cloudEndingMenus(s)}
                        ${s.isPrimary ? button("connect", t(s.sameTabSignIn ? "cloud.sign_in" : "cloud.connect"), () => this.#connect()) : nothing}
                        ${
                          s.signupUrl
                            ? html`<a
                                id="cloud-signup"
                                href=${s.signupUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                >${t("cloud.signup")}</a
                              >`
                            : nothing
                        }`
                : s.state === "complete"
                  ? s.installation?.state === "revoked"
                    ? cloudEnded(
                        s,
                        s.installation,
                        () => button("connect-again", t("cloud.connect_again"), reconnect),
                        this.busy,
                        () => void this.#run(reconnect),
                      )
                    : html`<p role="status">${t("cloud.connected")}</p>
                        ${s.skippedMenus?.map((menu) => html`<p><wt-notice duration="0">${fill("cloud.skipped_menu", { menu })}</wt-notice></p>`)}
                        ${s.legalBusinessName ? html`<p>${s.legalBusinessName}</p>` : nothing}
                        ${this.#installation(s, s.installation)}
                        ${readsBilling(s) ? html`${this.#recoveryPanel(s)}${this.#billing(s)}${this.#emergency(s)}` : nothing}`
                  : html`
                      ${
                        s.state === "awaiting_cloud"
                          ? html`<p>${t("cloud.code")}</p>
                              <p class="code">${s.code}</p>
                              ${s.expiresAt ? html`<p>${t("cloud.expires")}: <time datetime=${s.expiresAt}>${formatRecentMinute(s.expiresAt, currentLocale())}</time></p>` : nothing}
                              ${s.openCloudUrl ? html`<a href=${s.openCloudUrl} target="_blank" rel="noopener noreferrer">${t("cloud.open")}</a>` : nothing}`
                          : html`<p>${t("cloud.confirm_help")}</p>
                              <dl>
                                <dt>${t("cloud.organisation")}</dt>
                                <dd>${s.organisationName}</dd>
                                <dt>${t("cloud.business")}</dt>
                                <dd>${s.legalBusinessName}</dd>
                              </dl>
                              ${
                                s.replacesPreparation && s.isPrimary
                                  ? html`<p>${t("cloud.switch_ends")}</p>
                                      <p><strong>${t("printers.delete_irreversible")}</strong></p>`
                                  : nothing
                              }`
                      }
                      ${cloudEndingMenus(s)}
                      ${cloudVenueRefused(s, this.requestUnavailable || this.busy)}
                      ${this.#errorLine(error)}
                      <wt-form-actions
                        >${button("check", t("cloud.check"), () => this.api.checkCloudConnection())}
                        ${s.state === "awaiting_local" && s.isPrimary ? html`<wt-button id="confirm" variant="primary" .disabled=${this.busy && !this.#connecting} .loading=${this.busy && !!this.#connecting} @click=${() => this.#complete(s)}>${t("cloud.confirm")}</wt-button>` : nothing}
                      </wt-form-actions>
                      ${s.isPrimary && !s.expiresAt ? button("retry-start", t("cloud.retry_start"), () => this.api.startCloudConnection()) : nothing}
                      ${cloudRequestAction(s, this.requestUnavailable, button, this.api, this.busy, (request) => this.#run(request))}
                    `
            }`
      }
      ${
        s?.errorReportsEnabled === undefined
          ? nothing
          : html` <section aria-labelledby="error-reports-heading">
              <h2 id="error-reports-heading">${t("cloud.error_reports")}</h2>
              <p>${t("cloud.error_reports_help")}</p>
              ${
                s.errorReportExample === undefined
                  ? html`<p>${t("cloud.error_reports_no_example")}</p>`
                  : html`<h3>${t("cloud.error_reports_example")}</h3>
                      <wt-text-preview
                        .label=${t("cloud.error_reports_example")}
                        .text=${JSON.stringify(JSON.parse(s.errorReportExample), null, 2)}
                      ></wt-text-preview>`
              }
              <p role="status">
                ${t(s.errorReportsEnabled ? "cloud.error_reports_on" : "cloud.error_reports_off")}
              </p>
              ${
                s.isPrimary
                  ? button(
                      "error-reports-toggle",
                      t(
                        s.errorReportsEnabled
                          ? "cloud.error_reports_turn_off"
                          : "cloud.error_reports_turn_on",
                      ),
                      async () => {
                        const { enabled } = await this.api.setCloudErrorReports(
                          !s.errorReportsEnabled,
                        );
                        return { ...(this.status ?? s), errorReportsEnabled: enabled };
                      },
                    )
                  : nothing
              }
            </section>`
      }
    </wt-card>`;
  }
}
