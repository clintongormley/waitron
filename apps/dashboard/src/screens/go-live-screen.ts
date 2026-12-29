import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { createRef } from "lit/directives/ref.js";
import type { GoLiveCertificatePart } from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import {
  EMPTY_REQUIRED,
  FormFeedback,
  baseStyles,
  draftScopeFor,
  pageTitleStyles,
  tickGroup,
  tickListStyles,
  type DraftScope,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import type { DashboardApi } from "../api/client.js";
import type { GoLiveForm } from "../api/servers-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";

const certificatePart = DASHBOARD_MODULES.find(
  (module) => module.goLiveCertificate,
)?.goLiveCertificate;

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
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  /** Another value is another sign-in: the page starts afresh. */
  @property() sessionKey = "";
  @state() private form?: GoLiveForm;
  /** What stands in the form's place. */
  @state() private stopped?: { error: unknown };
  @state() private understood = false;
  @state() private busy = false;
  @state() private refusal = "";
  readonly #certificate = createRef<GoLiveCertificatePart>();
  readonly #feedback = new FormFeedback(this);
  readonly #firstRead = new FirstListRead(this, () => !this.form && !this.stopped);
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
    const generation = ++this.#generation;
    this.#empty();
    this.form = undefined;
    this.stopped = undefined;
    this.busy = false;
    this.refusal = "";
    this.#feedback.reset();
    this.#scope?.commit(false);
    try {
      const page = await this.api.getGoLivePage();
      if (generation !== this.#generation) return;
      if ("legalName" in page) this.form = page;
      else this.stopped = { error: "refusal" in page ? page.refusal : page };
    } catch (error) {
      if (generation === this.#generation) this.stopped = { error };
    }
  }

  async #press(): Promise<void> {
    if (this.busy || !this.form) return;
    this.#feedback.press();
    this.refusal = "";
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
        this.refusal = codeMessage("server.internal");
        return;
      }
      this.refusal = t("go_live.not_started");
      const field = await this.#feedback.focus(this.renderRoot);
      if (field instanceof HTMLInputElement) field.select();
    }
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

  #form({ legalName, taxId, certificate, stripe }: GoLiveForm) {
    const { busy } = this;
    const pressed = this.#feedback.attempted;
    const changed = () => this.#edited();
    const link = html`<a href="/venue-settings/view/business">${t("go_live.change")}</a>`;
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
      <wt-form-actions .error=${this.refusal}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${busy}
          @click=${() => this.#cancel()}
          >${t("action.cancel")}</wt-button
        >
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
      ${this.stopped ? dashboardReadNotice(this.stopped.error, () => this.#load()) : nothing}
      ${this.form ? this.#form(this.form) : nothing}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-go-live": GoLiveScreen;
  }
}
