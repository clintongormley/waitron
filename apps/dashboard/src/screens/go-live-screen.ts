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
  TickingClock,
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
import { focusAsHeading } from "@waitron/ui/src/heading-focus.js";
import type { DashboardApi } from "../api/client.js";
import type { GoLiveForm, GoLivePage } from "../api/servers-api.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { boxTimeWord } from "@waitron/ui/src/i18n/box-time.js";
import { boxStatusAbsoluteTime } from "./box-status-rows.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { refusalActionStyles } from "../widgets/refusal-action.js";
import {
  DETAILS,
  goLiveAction,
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
    refusalActionStyles,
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
      wt-button[variant="link"] {
        margin-block-start: calc(-1 * var(--wt-space-4));
      }
      strong {
        font-variant-numeric: tabular-nums;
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
  /** Who is signed in. */
  @property() personId?: string;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  @state() private form?: GoLiveForm;
  /** A failed read, in the form's place. */
  @state() private failedRead?: { error: unknown };
  /** Why going live cannot start: above the form's buttons, or alone where there is no form. */
  @state() private refused?: GoLiveError;
  @state() private clocks?: { box: number; at: number };
  @state() private timeState?: "both" | "box" | "different";
  @state() private clockError?: () => string;
  @state() private understood = false;
  @state() private busy = false;
  /** The certificate's own field says what is wrong. */
  @state() private fieldRefused = false;
  /** Cancel and the button beside it do not fit on one line. */
  @state() private stacked = false;
  readonly #certificate = createRef<GoLiveCertificatePart>();
  readonly #feedback = new FormFeedback(this);
  readonly #firstRead = new FirstListRead(
    this,
    () => !this.form && !this.failedRead && !this.refused,
  );
  /** Watches the heading: as wide as the buttons' row, and stacking never changes its size. */
  readonly #width = new ResizeObserver(() => void this.#fitButtons());
  #scope?: DraftScope<boolean>;
  #generation = 0;

  constructor() {
    super();
    new LocaleChangeController(this);
    new TickingClock(this, 1000, () => !!this.clocks);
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
    if (!this.hasUpdated) return;
    this.#width.observe(this.#heading);
    void this.#load();
  }

  override disconnectedCallback(): void {
    this.#generation++;
    this.#width.disconnect();
    this.#scope?.dispose();
    this.#scope = undefined;
    super.disconnectedCallback();
  }

  override willUpdate(changed: PropertyValues): void {
    if (changed.has("api") || changed.has("sessionKey")) void this.#load();
  }

  override firstUpdated(): void {
    this.#width.observe(this.#heading);
  }

  override updated(): void {
    void this.#fitButtons();
  }

  get #heading(): HTMLElement {
    return this.renderRoot.querySelector("h1")!;
  }

  async #focusHeading(): Promise<void> {
    await this.updateComplete;
    if (document.activeElement === document.body) focusAsHeading(this.#heading);
  }

  /** Measures each button at the width of its own words, which is the same stacked or not. */
  async #fitButtons(): Promise<void> {
    const row = this.renderRoot.querySelector("wt-form-actions");
    if (!row) return;
    const buttons = [...row.querySelectorAll("wt-button")];
    await Promise.all([row, ...buttons].map((drawn) => drawn.updateComplete));
    const line = row.renderRoot.querySelector("[data-actions]")!;
    const gap = parseFloat(getComputedStyle(line).columnGap);
    let needed = -gap;
    for (const button of buttons) {
      button.style.cssText = "flex: none; width: max-content";
      needed += button.getBoundingClientRect().width + gap;
      button.style.cssText = "";
    }
    this.stacked = needed > line.getBoundingClientRect().width;
  }

  get #invalid(): boolean {
    return !this.understood || (this.#certificate.value?.failsOwnChecks ?? false);
  }

  #empty(): void {
    this.understood = false;
    this.#certificate.value?.clear();
  }

  /** `retried` from the failed read's own button, which places the focus itself. */
  async #load(retried = false, page?: GoLivePage): Promise<void> {
    const generation = ++this.#generation;
    this.#empty();
    this.clocks = undefined;
    this.timeState = undefined;
    this.clockError = undefined;
    this.form = undefined;
    this.failedRead = undefined;
    this.refused = undefined;
    this.busy = false;
    this.fieldRefused = false;
    this.#feedback.reset();
    this.#scope?.commit(false);
    await this.#read(page);
    if (!retried && generation === this.#generation) await this.#focusHeading();
  }

  async #read(answer?: GoLivePage): Promise<void> {
    const generation = this.#generation;
    try {
      const page = answer ?? (await this.api.getGoLivePage());
      if (generation !== this.#generation) return;
      this.form = "legalName" in page ? page : undefined;
      if ("refusal" in page) this.refused = page.refusal;
      else if (!this.form) this.failedRead = { error: page };
    } catch (error) {
      if (generation !== this.#generation) return;
      const refused = asRefusal(error);
      if (this.#cause(refused).action === "sign_in_administrator") {
        this.form = undefined;
        this.refused = refused;
      } else if (!this.form) this.failedRead = { error };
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

  /** Nobody has agreed to the new details, so the tick goes; the file and the password stay. Where
   * the new ones cannot be read the old ones stay drawn, and the box refuses them again. */
  async #showNewDetails(): Promise<void> {
    const generation = this.#generation;
    this.understood = false;
    this.#feedback.reset();
    this.#scope?.changed();
    this.busy = true;
    await this.#read();
    if (generation !== this.#generation) return;
    this.busy = false;
    if (!this.form) await this.#focusHeading();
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
    const { label, page: address } = goLiveAction(action);
    const button = (press: () => unknown) =>
      html`<wt-button variant=${variant} @click=${press}>${label}</wt-button>`;
    if (action === "check_time") return button(() => this.#checkTime());
    if (action === "try_again" || action === "start_again") return button(() => this.#load());
    const continuation = this.permissionContinuation;
    if (action === "sign_in_administrator")
      return continuation ? button(() => this.#signIn(continuation)) : nothing;
    const page = action === "users" && this.personId ? staffPersonHref(this.personId) : address;
    return page ? html`<wt-button variant=${variant} href=${page}>${label}</wt-button>` : nothing;
  }

  async #checkTime(confirm = false): Promise<void> {
    if (this.busy) return;
    const generation = this.#generation;
    this.busy = true;
    try {
      if (!confirm) {
        const page = await this.api.getGoLivePage();
        if (generation !== this.#generation) return;
        if (!("refusal" in page) || this.#cause(page.refusal).action !== "check_time")
          return await this.#load(false, page);
      }
      const { challengeId, boxAt } = await this.api.goLiveClockChallenge();
      if (generation !== this.#generation) return;
      const device = Date.now();
      this.clockError = undefined;
      this.clocks = { box: boxAt, at: performance.now() };
      this.timeState = Math.abs(boxAt - device) > 30_000 ? "different" : undefined;
      if (!confirm || this.timeState) return await this.#focusHeading();
      const { result } = await this.api.confirmGoLiveClock(challengeId, device);
      if (generation !== this.#generation) return;
      if (result === "confirmed") return await this.#load();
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
      this.clockError = () => this.#cause(refusal).text;
    } finally {
      if (generation === this.#generation) this.busy = false;
    }
  }

  #times({ box, at }: { box: number; at: number }) {
    const onBox = this.timeState === "box";
    const both = this.timeState === "both";
    const different = this.timeState === "different";
    const seconds = different || both;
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
      ${formMessage(this.clockError?.() || (reason ? fill("go_live.cannot_start", { cause: reason }) : t("go_live.time_needed")))}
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
        ${this.#cancelButton()}
        ${
          onBox
            ? nothing
            : html`<wt-button
                variant="primary"
                ?loading=${this.busy}
                @click=${() => this.#checkTime(confirm)}
                >${confirm ? t("go_live.confirm_time") : words("box_time.check_again")}</wt-button
              >`
        }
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

  #refusal(error: GoLiveError) {
    const { text, action } = this.#cause(error);
    return html`<wt-form-actions .error=${this.clockError?.() || text} .stacked=${this.stacked}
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
    const text =
      this.clockError?.() || (this.fieldRefused ? t("go_live.not_started") : (cause?.text ?? ""));
    const link = html`<a href=${DETAILS}>${t("go_live.change")}</a>`;
    return html`<p>${t(certificate === null ? "go_live.lead_no_agency" : "go_live.lead")}</p>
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
      <wt-form-actions .error=${way === nothing ? text : ""} .stacked=${this.stacked}>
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
        this.clocks
          ? this.#times(this.clocks)
          : this.failedRead
            ? dashboardReadNotice(this.failedRead.error, () => this.#load(true))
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
