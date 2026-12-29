import { LitElement, css, html, nothing } from "lit";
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
import { packWarningStyles } from "@waitron/ui/src/components/wt-master-key-box.js";
import { focusAsHeading } from "@waitron/ui/src/heading-focus.js";
import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { largeSuccessMark, largeSuccessMarkStyles } from "@waitron/ui/src/success-mark.js";
import { packCoverLocaleFor } from "@waitron/recovery-pack/src/i18n/pack-words.js";
import { alertMessage } from "../i18n/alerts.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { NewRecoveryPack, packRefusalText, type PackApi } from "../widgets/new-recovery-pack.js";

/** The live restaurant's recovery pack, as a page. Emits `go-live-done` when the person goes to the
 * Dashboard; its detail is the report of the pack's use, if one was sent. */
@customElement("dashboard-go-live-pack")
export class GoLivePack extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    packWarningStyles,
    largeSuccessMarkStyles,
    css`
      :host {
        display: block;
      }
      h1,
      p {
        margin: 0 0 var(--wt-space-3);
      }
      .large-success-mark {
        inline-size: calc(var(--wt-font-size-news) * 1.5);
        block-size: calc(var(--wt-font-size-news) * 1.5);
        margin-block: var(--wt-space-3) var(--wt-space-4);
      }
      .large-success-mark wt-icon {
        inline-size: 60%;
        block-size: 60%;
      }
      .news h1 {
        margin: 0;
        font-size: var(--wt-font-size-news);
        font-weight: var(--wt-font-weight-bold);
        line-height: 1.08;
        text-wrap: balance;
      }
      .news h1 span {
        display: block;
      }
      .news + wt-form-actions {
        margin-block-start: var(--wt-space-5);
      }
      /* A phone held sideways: the button stays on the screen. */
      @media (width >= 40rem) and (height <= 30rem) {
        .news {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr);
          column-gap: var(--wt-space-4);
          align-items: start;
          padding-block-start: var(--wt-space-3);
        }
        .large-success-mark {
          margin-block: 0;
        }
      }
    `,
  ];

  @property({ attribute: false }) api!: PackApi;
  /** The restaurant's name. */
  @property() name = "";
  /** "live": going live has just ended; "again": opened later, while nobody saved the pack, so a
   * page that says so stands before the making. */
  @property() opened: "live" | "again" = "live";
  @state() private step: "start" | "unsaved" | "shown" | "not-known" | "taken" = "start";
  @state() private busy = false;
  @state() private refusal = "";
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
      else if (outcome === "shown" && this.opened === "again")
        this.renderRoot.querySelector("wt-master-key-box")?.download();
      return;
    }
    this.step = this.opened === "again" ? "unsaved" : "start";
    this.refusal =
      typeof outcome === "object" && "refused" in outcome
        ? packRefusalText(outcome.refused)
        : codeMessage("server.internal");
  }

  /** The button that was pressed is gone, so the focus goes to the heading. */
  async #show(step: "unsaved" | "shown" | "not-known" | "taken"): Promise<void> {
    this.step = step;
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
    const ask = this.step === "start" && this.opened === "again";
    return html`${used || this.refusal ? this.#toDashboard(true) : nothing}
    ${
      again
        ? this.#button("retry-pack", t("recovery_pack_dialog.try_again"), () =>
            this.#confirmAgain(),
          )
        : this.#button(
            "make-pack",
            t(this.step === "start" ? "go_live.next_pack" : "todo.pack_action"),
            () => (ask ? this.#show("unsaved") : this.#make()),
          )
    }`;
  }

  #body() {
    if (this.step === "shown") return this.#pack.renderShown(true, this.#used);
    if (this.step === "not-known") return this.#pack.renderNotKnown(this.#used);
    if (this.step === "taken") return nothing;
    return html`<wt-banner tone="warning"
        ><span slot="message"
          >${alertMessage("backup.recovery_pack_not_received", {})}</span
        ></wt-banner
      >
      <p>${t("master_key_shown.earlier")}</p>`;
  }

  /** One sentence in one heading, with the name on a line of its own and the mode's name on one line. */
  #news() {
    const mode = t("mode.live");
    const [before, after] = t("go_live.is_live")
      .replace(mode, mode.replaceAll(" ", "\u00a0"))
      .split("{name}");
    return html`<div class="news">
      ${largeSuccessMark}
      <h1>${before}<span>${this.name}</span>${after}</h1>
    </div>`;
  }

  override render() {
    return html`${
        this.step === "start"
          ? this.#news()
          : html`<h1>${t("master_key_shown.heading")}</h1>
              ${this.#body()}`
      }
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
