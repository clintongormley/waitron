import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import {
  baseStyles,
  bottomMessage,
  draftScopeFor,
  focusFirstInvalid,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import type { DashboardApi } from "../api/client.js";
import type { FreshSignInContext } from "../api/fresh-sign-in.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import type { FreshSignIn, SignInWays } from "./fresh-sign-in.js";
import "./fresh-sign-in.js";

@customElement("dashboard-fresh-sign-in-dialog")
export class FreshSignInDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: contents;
      }

      wt-dialog[data-no-credentials]::part(dialog) {
        width: var(--wt-modal-compact-width);
        box-sizing: border-box;
      }

      /* The heading row's space below stands in for the line's own space above it: the empty
         sign-in between them is a flex box, so the two would add up rather than meet. */
      wt-dialog[data-no-credentials]::part(body) {
        --wt-form-actions-in-place: true;
        --wt-form-message-margin: 0 0 var(--wt-space-3);
      }

      wt-dialog[data-no-credentials]::part(heading-row) {
        margin-block-end: var(--wt-space-4);
      }
    `,
  ];
  @property({ attribute: false }) api!: Pick<
    DashboardApi,
    | "getProfile"
    | "freshSignInPasskeyOptions"
    | "confirmFreshSignIn"
    | "requestPasswordReset"
    | "liveData"
  >;
  @property({ attribute: false }) onSetPassword?: (email: string) => void;
  @state() private opened = false;
  @state() private allowRecoveryCode = true;
  @state() private passwordOnly = false;
  @state() private goLive = false;
  @state() private busy = false;
  @state() private ways: SignInWays | null = null;
  @state() private refusal: string | TemplateResult = "";
  @state() private resetRefusal: string | null = null;
  #scope?: DraftScope<boolean>;
  #leave?: LeaveCoordinator;
  #finish?: (value: boolean) => void;
  #generation = 0;
  #leaving?: Promise<boolean>;
  constructor() {
    super();
    new LocaleChangeController(this);
  }

  show(signal: AbortSignal, context: Partial<FreshSignInContext> = {}): Promise<boolean> {
    if (signal.aborted) return Promise.resolve(false);
    this.#close(false);
    this.opened = true;
    this.allowRecoveryCode = context.allowRecoveryCode !== false;
    this.passwordOnly = context.passwordOnly === true;
    this.goLive = context.goLive === true;
    this.ways = null;
    const { coordinator, scope } = draftScopeFor(this, {
      id: {},
      current: () => this.#signIn()?.typed ?? false,
      snapshot: (value: boolean) => value,
      equal: (a, b) => a === b,
      restore: () => this.#signIn()?.clear(),
    });
    this.#scope = scope;
    this.#leave = coordinator;
    scope.commit(false);
    return new Promise<boolean>((resolve) => {
      const abort = () => this.#close(false);
      signal.addEventListener("abort", abort, { once: true });
      this.#finish = (value) => {
        signal.removeEventListener("abort", abort);
        resolve(value);
      };
    });
  }
  #signIn(): FreshSignIn | null {
    return this.renderRoot.querySelector("dashboard-fresh-sign-in");
  }
  #dialog(): WtDialog | null {
    return this.renderRoot.querySelector("wt-dialog");
  }
  #close(success: boolean): void {
    this.#generation++;
    this.#signIn()?.clear();
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.#dialog()?.closeAfter("security");
    this.opened = false;
    this.busy = false;
    this.refusal = "";
    this.resetRefusal = null;
    const finish = this.#finish;
    this.#finish = undefined;
    finish?.(success);
  }
  override disconnectedCallback(): void {
    this.#close(false);
    super.disconnectedCallback();
  }
  // Not async: the dialog must see the answer before #confirm does.
  readonly #beforeClose = (reason: LeaveReason): Promise<boolean> =>
    (this.#leaving = this.#mayLeave(reason));
  async #mayLeave(reason: LeaveReason): Promise<boolean> {
    return (
      !this.#leave ||
      !this.#scope ||
      (await this.#leave.request({ scopes: [this.#scope.id], reason, proceed() {} })) ===
        "proceeded"
    );
  }

  async #confirm(method?: "password" | "passkey"): Promise<void> {
    const signIn = this.#signIn();
    if (!this.opened || this.busy || signIn === null) return;
    const generation = this.#generation;
    this.busy = true;
    this.refusal = "";
    let invalid = false;
    try {
      const body = await signIn.signIn(method);
      if (generation !== this.#generation) return;
      if (body === null) {
        invalid = signIn.invalid;
        return;
      }
      await this.api.confirmFreshSignIn(body);
      // While this window's own close is asking about the typed password, that answer decides.
      await this.#leaving;
      if (generation === this.#generation && this.#dialog()?.open) this.#close(true);
    } catch (error) {
      if (generation === this.#generation) this.refusal = signIn.refuse(error);
    } finally {
      if (generation === this.#generation) {
        this.busy = false;
        this.requestUpdate();
        if (invalid) {
          await this.updateComplete;
          if (generation === this.#generation) await focusFirstInvalid(signIn.shadowRoot!);
        }
      }
    }
  }

  async #setPassword(email: string): Promise<void> {
    if (this.busy) return;
    const generation = this.#generation;
    this.busy = true;
    this.resetRefusal = null;
    let refusal: string | null = null;
    try {
      await this.api.requestPasswordReset(email);
    } catch (error) {
      refusal = codeOf(error);
    }
    if (generation !== this.#generation || !this.#dialog()?.open) return;
    this.busy = false;
    this.resetRefusal = refusal;
    if (refusal !== null) return;
    this.#close(false);
    this.onSetPassword?.(email);
  }

  override render() {
    const signIn = this.#signIn();
    const noWayIn = this.ways !== null && !this.ways.password && !this.ways.passkey;
    const noCredentials = noWayIn && !this.passwordOnly;
    const recoveryEmail = noCredentials ? signIn?.recoveryEmail : null;
    const message = noCredentials
      ? this.resetRefusal !== null
        ? codeMessage(this.resetRefusal)
        : t("fresh_sign_in.no_way_in")
      : bottomMessage(this.refusal, signIn?.notice);
    const dialog = html`<wt-dialog
      .open=${this.opened}
      ?data-no-credentials=${noCredentials}
      heading=${t("fresh_sign_in.heading")}
      .beforeClose=${this.#beforeClose}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (event.target === this.#dialog()) this.#close(false);
      }}
    >
      ${
        this.opened
          ? html`<dashboard-fresh-sign-in
                .api=${this.api}
                .allowRecoveryCode=${this.allowRecoveryCode}
                .passwordOnly=${this.passwordOnly}
                .goLive=${this.goLive}
                ?disabled=${this.busy}
                @sign-in-ways=${(event: CustomEvent<SignInWays | null>) => {
                  this.ways = event.detail;
                }}
                @sign-in-change=${() => {
                  this.#scope?.changed();
                  this.requestUpdate();
                }}
                @sign-in-passkey=${() => void this.#confirm("passkey")}
                @keydown=${(event: KeyboardEvent) => {
                  submitOnEnter(event, this.renderRoot.querySelector("[data-test=confirm-proof]"));
                }}
              ></dashboard-fresh-sign-in>
              <wt-form-actions .slot=${noCredentials ? "" : "footer"} .error=${message}>
                <wt-button
                  slot="cancel"
                  variant="secondary"
                  @click=${
                    // Not requestClose: that is refused while another leave is in progress.
                    () => this.#close(false)
                  }
                  >${t("action.cancel")}</wt-button
                >
                ${
                  recoveryEmail && this.onSetPassword
                    ? html`<wt-button
                        data-test="set-password"
                        variant="primary"
                        ?loading=${this.busy}
                        @click=${() => void this.#setPassword(recoveryEmail)}
                        >${t("action.set_password")}</wt-button
                      >`
                    : noWayIn
                      ? nothing
                      : html`<wt-button
                          data-test="confirm-proof"
                          variant="primary"
                          ?disabled=${this.busy || this.ways === null || (signIn?.invalid ?? false)}
                          @click=${() => void this.#confirm()}
                          >${t("fresh_sign_in.confirm")}</wt-button
                        >`
                }
              </wt-form-actions>`
          : nothing
      }
    </wt-dialog>`;
    return keyed(this.passwordOnly, dialog);
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-fresh-sign-in-dialog": FreshSignInDialog;
  }
}
