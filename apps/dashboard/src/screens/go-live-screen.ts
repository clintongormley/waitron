import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { createRef } from "lit/directives/ref.js";
import {
  signInInPlace,
  type DashboardPermissionContinuation,
  type GoLiveCertificatePart,
} from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import {
  EMPTY_REQUIRED,
  FormFeedback,
  MediaQueryController,
  baseStyles,
  draftScopeFor,
  formMessage,
  formMessageStyles,
  pageTitleStyles,
  tickGroup,
  tickListStyles,
  type DraftScope,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import type { DashboardApi } from "../api/client.js";
import type { GoLiveForm } from "../api/servers-api.js";
import { codeOf, paramsOf } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { DRAWER_BREAKPOINT } from "../sidebar-fold.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import {
  goLiveActionLabel,
  goLiveCause,
  type GoLiveAction,
  type GoLiveCause,
  type GoLiveError,
} from "./go-live-causes.js";
import { staffPersonHref } from "./staff-address.js";

const certificatePart = DASHBOARD_MODULES.find(
  (module) => module.goLiveCertificate,
)?.goLiveCertificate;
const contributed = DASHBOARD_MODULES.find((module) => module.goLiveCause)?.goLiveCause;

const DETAILS = "/venue-settings/view/business";
/** Where each action's own page is. `check_time` has none yet. */
const PAGES: Partial<Record<GoLiveAction, string>> = {
  check_card_payments: "/check-card-payments",
  free_space: "/box-status",
  see_space: "/box-status",
  open_venue_settings: "/venue-settings",
  change_details: DETAILS,
  card_readers: "/payments",
  servers: "/servers",
  users: "/staff",
  open_box_status: "/box-status",
  cloud_services: "/cloud",
};

const asRefusal = (error: unknown): GoLiveError => ({
  code: codeOf(error),
  params: paramsOf(error) ?? {},
});

/** Going live on the same box, up to the press. It has no address: nothing opens it yet. Emits
 * `go-live-cancelled` once Cancel has emptied the form. */
@customElement("dashboard-go-live")
export class GoLiveScreen extends LitElement {
  static override styles = [
    FirstListRead.styles,
    baseStyles,
    pageTitleStyles,
    dashboardReadNoticeStyles,
    tickListStyles,
    formMessageStyles,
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
      .business {
        margin-block-end: var(--wt-space-2);
      }
      .business strong {
        display: block;
        font-size: var(--wt-font-size-lg);
      }
      a {
        display: inline-flex;
        align-items: center;
        min-height: var(--wt-tap-min);
        color: var(--wt-color-primary-text);
      }
      section {
        margin-block-start: var(--wt-space-5);
      }
      .changes {
        margin: 0 0 var(--wt-space-3);
        padding-inline-start: var(--wt-space-5);
      }
      .changes li + li {
        margin-block-start: var(--wt-space-2);
      }
      .tick-list {
        margin-block-end: var(--wt-space-2);
      }
      /* The line leaves 12px below itself; its own button stands 8px below. */
      .refusal-action {
        display: flex;
        margin-block: calc(-1 * var(--wt-space-1)) var(--wt-space-3);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  /** Another value is another sign-in: the page starts afresh. */
  @property() sessionKey = "";
  /** Who is signed in. */
  @property() personId?: string;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  @state() private form?: GoLiveForm;
  /** A failed read, in the form's place. */
  @state() private failedRead?: { error: unknown };
  /** Why going live cannot start: above the form's buttons, or alone where there is no form. */
  @state() private refused?: GoLiveError;
  @state() private understood = false;
  @state() private busy = false;
  /** The certificate's own field says what is wrong. */
  @state() private fieldRefused = false;
  readonly #certificate = createRef<GoLiveCertificatePart>();
  readonly #feedback = new FormFeedback(this);
  readonly #firstRead = new FirstListRead(
    this,
    () => !this.form && !this.failedRead && !this.refused,
  );
  readonly #phone = new MediaQueryController(this, DRAWER_BREAKPOINT);
  #scope?: DraftScope<boolean>;
  #generation = 0;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#scope = draftScopeFor(this, {
      id: this,
      current: () => this.understood || (this.#certificate.value?.typed ?? false),
      snapshot: (typed: boolean) => typed,
      equal: (a, b) => a === b,
      restore: () => this.#empty(),
    }).scope;
    // The first update starts the first read.
    if (this.hasUpdated) void this.#load();
  }

  override disconnectedCallback(): void {
    this.#generation++;
    this.#scope?.dispose();
    this.#scope = undefined;
    super.disconnectedCallback();
  }

  override willUpdate(changed: PropertyValues): void {
    if (changed.has("api") || changed.has("sessionKey")) void this.#load();
  }

  get #invalid(): boolean {
    return !this.understood || (this.#certificate.value?.failsOwnChecks ?? false);
  }

  #empty(): void {
    this.understood = false;
    this.#certificate.value?.clear();
  }

  async #load(): Promise<void> {
    this.#generation++;
    this.#empty();
    this.form = undefined;
    this.failedRead = undefined;
    this.refused = undefined;
    this.busy = false;
    this.fieldRefused = false;
    this.#feedback.reset();
    this.#scope?.commit(false);
    await this.#read();
  }

  async #read(): Promise<void> {
    const generation = this.#generation;
    try {
      const page = await this.api.getGoLivePage();
      if (generation !== this.#generation) return;
      this.form = "legalName" in page ? page : undefined;
      if ("refusal" in page) this.refused = page.refusal;
      else if (!this.form) this.failedRead = { error: page };
    } catch (error) {
      if (generation !== this.#generation) return;
      this.form = undefined;
      const refused = asRefusal(error);
      if (this.#cause(refused).action === "sign_in_administrator") this.refused = refused;
      else this.failedRead = { error };
    }
  }

  #cause(error: GoLiveError): GoLiveCause {
    const { legalName = "", taxId = "" } = this.form ?? {};
    return goLiveCause(error, { when: "before", legalName, taxId, contributed });
  }

  async #signIn(continuation: DashboardPermissionContinuation): Promise<void> {
    const generation = this.#generation;
    const outcome = await signInInPlace(continuation, "node.manage");
    // Another generation has read again already, or is no longer on the page.
    if (outcome === "signed-in" && generation === this.#generation) await this.#load();
  }

  async #press(): Promise<void> {
    if (this.busy || !this.form) return;
    this.#feedback.press();
    this.refused = undefined;
    this.fieldRefused = false;
    if (this.#invalid) {
      await this.#feedback.focus(this.renderRoot);
      return;
    }
    const generation = this.#generation;
    const { legalName, taxId } = this.form;
    this.busy = true;
    try {
      const aeatCert = await this.#certificate.value?.value();
      if (generation !== this.#generation) return;
      await this.api.goLive({
        shown: { legalName, taxId },
        ...(aeatCert === undefined ? {} : { aeatCert }),
      });
      // `busy` stays: going live has started.
      if (generation === this.#generation) this.#scope?.commit(true);
    } catch (error) {
      if (generation !== this.#generation) return;
      this.busy = false;
      // The person closed the sign-in that the press asked for.
      if (codeOf(error) === "management_session.proof_required") return;
      if (!this.#certificate.value?.refuse(error)) {
        this.refused = asRefusal(error);
        if (paramsOf(error)?.reason === "details_changed") await this.#showNewDetails();
        return;
      }
      this.fieldRefused = true;
      const field = await this.#feedback.focus(this.renderRoot);
      if (field instanceof HTMLInputElement) field.select();
    }
  }

  /** Nobody has agreed to the new details, so the tick goes; the file and the password stay. */
  async #showNewDetails(): Promise<void> {
    const generation = this.#generation;
    this.understood = false;
    this.#feedback.reset();
    this.#scope?.changed();
    this.busy = true;
    await this.#read();
    if (generation === this.#generation) this.busy = false;
  }

  #cancel(): void {
    this.#empty();
    this.#scope?.changed();
    this.dispatchEvent(new CustomEvent("go-live-cancelled", { bubbles: true, composed: true }));
  }

  #edited(): void {
    this.#scope?.changed();
    this.requestUpdate();
  }

  /** The control for `action`; nothing where there is none to give. */
  #action(action: GoLiveAction | undefined, variant: "primary" | "secondary") {
    if (action === undefined) return nothing;
    const label = goLiveActionLabel(action);
    const button = (press: () => unknown) =>
      html`<wt-button variant=${variant} @click=${press}>${label}</wt-button>`;
    if (action === "try_again" || action === "start_again") return button(() => this.#load());
    const continuation = this.permissionContinuation;
    if (action === "sign_in_administrator")
      return continuation ? button(() => this.#signIn(continuation)) : nothing;
    const page =
      action === "users" && this.personId ? staffPersonHref(this.personId) : PAGES[action];
    return page ? html`<wt-button variant=${variant} href=${page}>${label}</wt-button>` : nothing;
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

  #refusal(error: GoLiveError) {
    const { text, action } = this.#cause(error);
    const stacked = this.#phone.matches && action === "sign_in_administrator";
    return html`<wt-form-actions .error=${text} .stacked=${stacked}
      >${this.#cancelButton()}${this.#action(action, "primary")}</wt-form-actions
    >`;
  }

  #form({ legalName, taxId, certificate, stripe }: GoLiveForm) {
    const { busy } = this;
    const pressed = this.#feedback.attempted;
    const changed = () => this.#edited();
    const cause = this.refused && this.#cause(this.refused);
    // Go live itself tries again.
    const way = cause?.action === "try_again" ? nothing : this.#action(cause?.action, "secondary");
    const text = this.fieldRefused ? t("go_live.not_started") : (cause?.text ?? "");
    const link = html`<a href=${DETAILS}>${t("go_live.change")}</a>`;
    return html`<p>${t("go_live.lead")}</p>
      <p class="business"><strong>${legalName}</strong> ${t("venue_details.tax_id")} ${taxId}</p>
      ${
        certificatePart && certificate !== null
          ? certificatePart.render(
              { certificate, legalName, taxId, busy, pressed, changed },
              link,
              this.#certificate,
            )
          : link
      }
      <section>
        <h2>${t("go_live.changes")}</h2>
        <ul class="changes">
          <li>${t("go_live.deleted")}</li>
          <li>${t("go_live.stays")}</li>
          ${stripe ? html`<li>${t("go_live.stripe")}</li>` : nothing}
        </ul>
        ${tickGroup({
          name: "understand",
          rows: [
            {
              id: "understand",
              label: t("go_live.understand"),
              required: true,
              error: pressed && !this.understood ? EMPTY_REQUIRED : undefined,
            },
          ],
          disabled: busy,
          getSelected: () => new Set(this.understood ? ["understand"] : []),
          change: (selected) => {
            this.understood = selected.has("understand");
            changed();
          },
        })}
      </section>
      ${
        way === nothing
          ? nothing
          : html`${formMessage(text)}
              <div class="refusal-action">${way}</div>`
      }
      <wt-form-actions .error=${way === nothing ? text : ""}>
        ${this.#cancelButton()}
        <wt-button
          data-test="go-live"
          variant="primary"
          ?loading=${busy}
          ?disabled=${pressed && this.#invalid}
          @click=${() => void this.#press()}
          >${t("go_live.title")}</wt-button
        >
      </wt-form-actions>`;
  }

  override render() {
    return html`<h1>${t("go_live.title")}</h1>
      ${this.#firstRead.render()}
      ${
        this.failedRead
          ? dashboardReadNotice(this.failedRead.error, () => this.#load())
          : this.form
            ? this.#form(this.form)
            : this.refused
              ? this.#refusal(this.refused)
              : nothing
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-go-live": GoLiveScreen;
  }
}
