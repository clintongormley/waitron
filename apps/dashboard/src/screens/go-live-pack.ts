import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  MediaQueryController,
  baseStyles,
  draftScopeFor,
  pageTitleStyles,
  type DraftScope,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-banner.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { progressStepsStyles } from "@waitron/ui/src/progress-steps.js";
import { packWarningStyles } from "@waitron/ui/src/components/wt-master-key-box.js";
import { focusAsHeading } from "@waitron/ui/src/heading-focus.js";
import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { packCoverLocaleFor } from "@waitron/recovery-pack/src/i18n/pack-words.js";
import type { DashboardApi } from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { NewRecoveryPack, packRefusalText } from "../widgets/new-recovery-pack.js";
import { ALL_STEPS, goLiveSteps } from "./go-live-progress.js";

/** The live restaurant's recovery pack, as a page. Emits `go-live-done` when the person goes to the
 * Dashboard; its detail is the report of the pack's use, if one was sent. */
@customElement("dashboard-go-live-pack")
export class GoLivePack extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    packWarningStyles,
    progressStepsStyles,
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
    `,
  ];

  @property({ attribute: false }) api!: Pick<
    DashboardApi,
    "reportSetupPackUse" | "makeRecoveryPack" | "markRecoveryPackReceived" | "getRecoveryPackStatus"
  >;
  /** The restaurant's name. */
  @property() name = "";
  /** "live": going live has just ended; "again": opened later, while nobody saved the pack. */
  @property() opened: "live" | "again" = "live";
  @state() private step: "start" | "shown" | "not-known" | "taken" = "start";
  @state() private busy = false;
  @state() private refusal = "";
  @state() private settled = 0;
  readonly #phone = new MediaQueryController(this, "(max-width: 40rem)");
  readonly #pack = new NewRecoveryPack(this, { changed: () => this.#scope?.changed() });
  #scope?: DraftScope<boolean>;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#scope = draftScopeFor(this, {
      id: this,
      current: () => this.#pack.unkept,
      snapshot: (unkept: boolean) => unkept,
      equal: (a, b) => a === b,
      restore: () => this.#startAgain(),
    }).scope;
    this.#scope.commit(false);
  }

  override disconnectedCallback(): void {
    this.#startAgain();
    this.#scope?.dispose();
    this.#scope = undefined;
    super.disconnectedCallback();
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("api") && changed.get("api") !== undefined) this.#startAgain();
  }

  override firstUpdated(): void {
    if (document.activeElement === document.body) this.#focusHeading();
  }

  #focusHeading(): void {
    focusAsHeading(this.renderRoot.querySelector("h1")!);
  }

  #startAgain(): void {
    this.#pack.forget();
    this.step = "start";
    this.busy = false;
    this.refusal = "";
  }

  async #make(): Promise<void> {
    if (this.busy || divertToPhone()) return;
    this.refusal = "";
    await this.#settle(() =>
      this.#pack.make({
        locale: packCoverLocaleFor(currentLocale()),
        newMasterKey: true,
        pendingOnly: true,
      }),
    );
  }

  async #confirmAgain(): Promise<void> {
    if (!this.busy) await this.#settle(() => this.#pack.confirmAgain());
  }

  async #settle(ask: () => ReturnType<NewRecoveryPack["make"]>): Promise<void> {
    this.busy = true;
    const outcome = await ask();
    // Forgotten meanwhile.
    if (outcome === undefined) return;
    this.busy = false;
    if (outcome === "cancelled") return;
    if (outcome === "shown" || outcome === "not-known" || outcome === "taken") {
      await this.#show(outcome);
      // The box refuses the use of a key it has not taken yet.
      if (outcome === "shown" && this.#pack.used) await this.#report();
      return;
    }
    this.step = "start";
    this.refusal =
      typeof outcome === "object" && "refused" in outcome
        ? packRefusalText(outcome.refused)
        : codeMessage("server.internal");
  }

  /** The button that was pressed is gone, so the focus goes to the heading. */
  async #show(step: "shown" | "not-known" | "taken"): Promise<void> {
    this.step = step;
    this.settled++;
    await this.updateComplete;
    if (this.isConnected) this.#focusHeading();
  }

  /** Reports the use, and takes the key away when a colleague's pack has replaced it. */
  async #report(): Promise<void> {
    this.#pack.reportShown();
    const accepted = await this.#pack.reported;
    if (accepted || this.step !== "shown" || !(await this.#pack.replaced())) return;
    this.#pack.forget();
    await this.#show("taken");
  }

  readonly #used = () => {
    this.#pack.keep();
    void this.#report();
  };

  #button(
    name: "make-pack" | "retry-pack" | "to-dashboard",
    label: string,
    press: () => unknown,
    secondary = false,
  ) {
    return html`<wt-button
      data-test=${name}
      slot=${secondary ? "cancel" : nothing}
      variant=${secondary ? "secondary" : "primary"}
      ?loading=${!secondary && this.busy}
      ?disabled=${secondary && this.busy}
      @click=${press}
      >${label}</wt-button
    >`;
  }

  #toDashboard(secondary = false) {
    const leave = () =>
      this.dispatchEvent(
        new CustomEvent("go-live-done", {
          detail: this.#pack.reported,
          bubbles: true,
          composed: true,
        }),
      );
    return this.#button("to-dashboard", t("go_live.to_dashboard"), leave, secondary);
  }

  #buttons() {
    const { used } = this.#pack;
    if (this.step === "taken") return this.#toDashboard();
    if (this.step === "shown") return used ? this.#toDashboard() : nothing;
    const again = this.step === "not-known";
    return html`${used || this.refusal ? this.#toDashboard(true) : nothing}
    ${
      again
        ? this.#button("retry-pack", t("recovery_pack_dialog.try_again"), () =>
            this.#confirmAgain(),
          )
        : this.#button(
            "make-pack",
            t(this.opened === "live" ? "go_live.next_pack" : "todo.pack_action"),
            () => this.#make(),
          )
    }`;
  }

  #body() {
    if (this.step === "shown") return this.#pack.renderShown(true, this.#used);
    if (this.step === "not-known") return this.#pack.renderNotKnown(this.settled, this.#used);
    if (this.step === "taken") return nothing;
    if (this.opened === "live") return goLiveSteps(ALL_STEPS);
    return html`<wt-banner tone="warning"
        ><span slot="message">${t("go_live.pack_unsaved")}</span></wt-banner
      >
      <p>${t("master_key_shown.earlier")}</p>`;
  }

  override render() {
    const live = this.step === "start" && this.opened === "live";
    return html`<h1>
        ${live ? fill("go_live.is_live", { name: this.name }) : t("master_key_shown.heading")}
      </h1>
      ${this.#body()}
      <wt-form-actions
        .error=${this.step === "taken" ? t("master_key_dialog.taken") : this.refusal}
        .stacked=${this.#phone.matches && this.step !== "shown" && (this.refusal !== "" || this.#pack.used)}
        >${this.#buttons()}</wt-form-actions
      >`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-go-live-pack": GoLivePack;
  }
}
