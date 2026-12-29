import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { createRef, ref } from "lit/directives/ref.js";
import {
  isUnreachableReadError,
  signInInPlace,
  type DashboardPermissionContinuation,
  type GoLiveCertificatePart,
} from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import {
  EMPTY_REQUIRED,
  FormFeedback,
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
import type { OpenTask } from "../api/backup-api.js";
import type { DashboardApi } from "../api/client.js";
import type { GoLiveForm, GoLiveView } from "../api/servers-api.js";
import { codeMessage, codeOf, paramsOf } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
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
  lacksTheRight,
  lostTheRight,
  type GoLiveAction,
  type GoLiveCause,
  type GoLiveError,
} from "./go-live-causes.js";
import "./go-live-pack.js";
import { UNKNOWN, type GoLiveEnded } from "./go-live-progress.js";
import { staffPersonHref } from "./staff-address.js";

const certificatePart = DASHBOARD_MODULES.find(
  (module) => module.goLiveCertificate,
)?.goLiveCertificate;
const contributed = DASHBOARD_MODULES.find((module) => module.goLiveCause)?.goLiveCause;

/** What a sign-in for the way back hands over: whoever takes it goes back. */
const GO_BACK = "go-live.back";
const ASK_AGAIN_MS = 2_000;
const REPORT_LIMIT_MS = 5_000;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

const asRefusal = (error: unknown): GoLiveError => ({
  code: codeOf(error),
  params: paramsOf(error) ?? {},
});

/** Going live on the same box, from the form to the recovery pack. It has no address: nothing opens it
 * yet. Emits `go-live-cancelled` when the person goes back to Preparation, with the form empty, and
 * `go-live-done` when they go to the live Dashboard. */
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
  @property() venueName = "";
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
  /** Going live runs. `from` is the box's answer that said so, where that says how far it is. */
  @state() private run?: { from?: GoLiveView };
  /** The person may no longer follow `run`, which may go on. */
  @state() private shutOut = false;
  /** The run failed. `stopped`: the box still holds Preparation closed. */
  @state() private ended?: Extract<GoLiveEnded, { failed: unknown }>;
  /** Why the way back did not work, in place of why the run failed. */
  @state() private backRefused?: unknown;
  /** The restaurant is live: "live" at the end of the run, "again" when opened later. */
  @state() private live?: "live" | "again";
  /** Cancel and the button beside it do not fit on one line. */
  @state() private stacked = false;
  readonly #certificate = createRef<GoLiveCertificatePart>();
  readonly #feedback = new FormFeedback(this);
  readonly #firstRead = new FirstListRead(
    this,
    () =>
      ![this.form, this.failedRead, this.refused, this.run, this.ended, this.live].some(Boolean),
  );
  /** Watches the heading: as wide as the buttons' row, and stacking never changes its size. */
  readonly #width = new ResizeObserver(() => void this.#fitButtons());
  #scope?: DraftScope<boolean>;
  #generation = 0;
  /** Outlive the form: the sentences about a failed run name them. */
  #names?: { legalName: string; taxId: string };
  /** Why the last run failed, until another begins. */
  #failure?: GoLiveError;
  /** The box already spoke of a failed run when the form was read. */
  #failedBefore = false;
  readonly #watch = (heading?: Element) =>
    heading ? this.#width.observe(heading) : this.#width.disconnect();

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
    if (!this.hasUpdated) return;
    void this.#load();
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

  override updated(): void {
    void this.#fitButtons();
  }

  async #focusHeading(): Promise<void> {
    await this.updateComplete;
    const heading = this.renderRoot.querySelector("h1");
    if (heading && document.activeElement === document.body) focusAsHeading(heading);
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
  async #load(retried = false): Promise<void> {
    const generation = ++this.#generation;
    this.#empty();
    this.form = undefined;
    this.failedRead = undefined;
    this.refused = undefined;
    this.run = undefined;
    this.shutOut = false;
    this.ended = undefined;
    this.backRefused = undefined;
    this.live = undefined;
    this.busy = false;
    this.fieldRefused = false;
    this.#feedback.reset();
    this.#scope?.commit(false);
    await this.#read();
    if (!retried && generation === this.#generation) await this.#focusHeading();
  }

  /** `pressed`: Go live was pressed and its answer lost, so this asks what became of it. */
  async #read(pressed = false): Promise<void> {
    const generation = this.#generation;
    try {
      const run = await this.api.getGoLive();
      if (generation !== this.#generation) return;
      if (run.status === "running" || run.status === "saved") return this.#follow(run);
      const stopped = run.shutdown.goLive === true;
      const failed = run.status === "failed";
      if (stopped || (pressed && failed && !this.#failedBefore)) {
        await this.#fail({ failed: run.error ?? UNKNOWN, stopped });
        if (stopped && this.permissionContinuation?.takeHandOver(GO_BACK)) await this.#goBack();
        return;
      }
      this.#failedBefore = failed;
      const page = await this.api.getGoLivePage();
      if (generation !== this.#generation) return;
      if ("running" in page) return this.#follow();
      if ("live" in page) return await this.#opened(pressed);
      this.form = "legalName" in page ? page : undefined;
      this.#names = this.form ?? this.#names;
      if ("refusal" in page) this.refused = page.refusal;
      else if (!this.form) this.failedRead = { error: page };
    } catch (error) {
      if (generation !== this.#generation) return;
      const refused = asRefusal(error);
      if (pressed && !lacksTheRight(refused.code)) {
        await pause(ASK_AGAIN_MS);
        return generation === this.#generation ? this.#read(pressed) : undefined;
      }
      if (this.#cause(refused).action === "sign_in_administrator") {
        this.form = undefined;
        this.refused = refused;
      } else if (!this.form) this.failedRead = { error };
    }
  }

  /** Nothing typed is kept, so leaving asks no question. */
  #dropForm(): void {
    this.#empty();
    this.form = undefined;
    this.busy = false;
    this.#scope?.commit(false);
  }

  #follow(from?: GoLiveView): void {
    this.#dropForm();
    this.#failure = undefined;
    this.run = { from };
  }

  /** The restaurant is live already. */
  async #opened(pressed: boolean): Promise<void> {
    const generation = this.#generation;
    // Somebody who may not see what is still to do is offered no pack.
    const unseen = (error: unknown): OpenTask[] => {
      if (codeOf(error) === "authorization.not_permitted") return [];
      throw error;
    };
    const unsaved = pressed || (await this.api.getStillToDo().catch(unseen)).includes("pack");
    if (generation !== this.#generation) return;
    if (!unsaved) return this.#emit("go-live-done");
    this.#dropForm();
    this.live = pressed ? "live" : "again";
  }

  async #end(ended: GoLiveEnded): Promise<void> {
    if ("failed" in ended) await this.#fail(ended);
    else if ("live" in ended) this.live = "live";
    else this.shutOut = true;
    await this.#focusHeading();
  }

  async #fail(ended: Extract<GoLiveEnded, { failed: unknown }>): Promise<void> {
    const generation = this.#generation;
    this.#dropForm();
    this.#failure = ended.failed;
    if (!ended.stopped && !this.#names) {
      const page = await this.api.getGoLivePage().catch(() => undefined);
      if (generation !== this.#generation) return;
      if (page && "legalName" in page) this.#names = page;
    }
    this.run = undefined;
    this.ended = ended;
  }

  /** Opens Preparation again. */
  async #goBack(): Promise<void> {
    if (this.busy) return;
    const generation = this.#generation;
    this.busy = true;
    this.backRefused = undefined;
    try {
      await this.api.cancelBoxShutdown();
      if (generation === this.#generation) this.#emit("go-live-cancelled");
    } catch (error) {
      if (generation !== this.#generation) return;
      this.busy = false;
      const continuation = this.permissionContinuation;
      if (continuation && lacksTheRight(codeOf(error))) await this.#signInToGoBack(continuation);
      else this.backRefused = error;
    }
  }

  /** A sign-in can start the page afresh, and then `#read` takes the hand-over. */
  async #signInToGoBack(continuation: DashboardPermissionContinuation): Promise<void> {
    const handOver = { key: GO_BACK, value: true };
    const outcome = await signInInPlace(continuation, "node.manage", handOver);
    if (outcome !== "signed-in" || !this.isConnected) return;
    if (continuation.takeHandOver(GO_BACK)) await this.#goBack();
  }

  /** Waits a while for the report that the pack was used, which leaving could cut off. */
  async #leaveForLive(event: CustomEvent<Promise<unknown> | undefined>): Promise<void> {
    event.stopPropagation();
    if (this.busy) return;
    this.busy = true;
    const generation = this.#generation;
    await Promise.race([event.detail?.catch(() => undefined), pause(REPORT_LIMIT_MS)]);
    if (generation === this.#generation) this.#emit("go-live-done");
  }

  #emit(name: "go-live-cancelled" | "go-live-done"): void {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
  }

  #cause(error: GoLiveError, when: "before" | "failed" = "before"): GoLiveCause {
    const { legalName = "", taxId = "" } = this.form ?? this.#names ?? {};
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
      const run = await this.api.goLive({
        shown: { legalName, taxId },
        ...(aeatCert === undefined ? {} : { aeatCert }),
      });
      if (generation !== this.#generation) return;
      this.#follow(run);
      await this.#focusHeading();
    } catch (error) {
      if (generation !== this.#generation) return;
      this.busy = false;
      if (isUnreachableReadError(error)) {
        this.busy = true;
        await this.#read(true);
        if (generation !== this.#generation) return;
        if (!this.form) return await this.#focusHeading();
        this.busy = false;
        this.refused = asRefusal(error);
        return;
      }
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
    this.#emit("go-live-cancelled");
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
    if (action === "try_again" || action === "start_again") return button(() => this.#load());
    const continuation = this.permissionContinuation;
    if (action === "sign_in_administrator")
      return continuation ? button(() => this.#signIn(continuation)) : nothing;
    const page = action === "users" && this.personId ? staffPersonHref(this.personId) : address;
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

  #refusal({ text, action }: GoLiveCause) {
    return html`<wt-form-actions .error=${text} .stacked=${this.stacked}
      >${this.#cancelButton()}${this.#action(action, "primary")}</wt-form-actions
    >`;
  }

  #failed({ failed, stopped }: Extract<GoLiveEnded, { failed: unknown }>) {
    const { text, action } = this.#cause(failed, "failed");
    // While the box is stopped no other page can save anything.
    const helps = !stopped || action === "free_space" || action === "see_space";
    const way = helps ? this.#action(action, "primary") : nothing;
    const { backRefused: refused } = this;
    const error =
      refused === undefined
        ? text
        : codeMessage(codeOf(refused), currentLocale(), paramsOf(refused));
    const back = helps
      ? { slot: "cancel", variant: "secondary" as const }
      : { slot: nothing, variant: "primary" as const };
    return html`<wt-form-actions .error=${error} .stacked=${this.stacked}
      ><wt-button
        data-test="back"
        slot=${back.slot}
        variant=${back.variant}
        href=${stopped ? nothing : "/overview"}
        ?loading=${this.busy}
        @click=${() => stopped && void this.#goBack()}
        >${t("go_live.back")}</wt-button
      >${way}</wt-form-actions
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
    return html`<p>${t(certificate === null ? "go_live.lead_no_agency" : "go_live.lead")}</p>
      <p class="business"><strong>${legalName}</strong> ${t("venue_details.tax_id")} ${taxId}</p>
      ${
        certificatePart && certificate !== null
          ? certificatePart.render(
              { certificate, legalName, taxId, busy, pressed, changed, failure: this.#failure },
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
    if (this.live)
      return html`<dashboard-go-live-pack
        .api=${this.api}
        .name=${this.venueName}
        .opened=${this.live}
        @go-live-done=${(event: CustomEvent<Promise<unknown> | undefined>) => this.#leaveForLive(event)}
      ></dashboard-go-live-pack>`;
    const heading = this.run || this.ended ? "go_live.running_title" : "go_live.title";
    return html`<h1 ${ref(this.#watch)}>${t(heading)}</h1>
      ${this.#firstRead.render()}
      ${
        this.shutOut
          ? this.#refusal(lostTheRight())
          : this.run
            ? html`<dashboard-go-live-progress
                .api=${this.api}
                .from=${this.run.from}
                @go-live-ended=${({ detail }: CustomEvent<GoLiveEnded>) => this.#end(detail)}
              ></dashboard-go-live-progress>`
            : this.ended
              ? this.#failed(this.ended)
              : this.failedRead
                ? dashboardReadNotice(this.failedRead.error, () => this.#load(true))
                : this.form
                  ? this.#form(this.form)
                  : this.refused
                    ? this.#refusal(this.#cause(this.refused))
                    : nothing
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-go-live": GoLiveScreen;
  }
}
