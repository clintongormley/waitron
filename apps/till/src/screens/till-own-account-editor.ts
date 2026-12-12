import { MIN_PIN_LENGTH, SUPPORTED_LOCALES, isValidTelephone } from "@waitron/shared";
import { baseStyles, formMessage, formMessageStyles } from "@waitron/ui";
import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { TillApi } from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { CountdownController } from "../state/countdown-controller.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import { pinDots, pinDotsStyles } from "../widgets/pin-dots.js";
import { trackDialog } from "../widgets/track-dialog.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-language-chooser.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import "../widgets/numeric-pad.js";

export type OwnAccountSetting = "pin" | "language" | "phone";
const pinPrompts = ["visit.current_pin", "visit.new_pin", "visit.repeat_pin"] as const;

// Panels inside More use the button variants' own styles instead of menu row styles.
export const accountPanelButtonStyles = css`
  --wt-action-background: initial;
  --wt-action-border: initial;
  --wt-action-border-color: initial;
  --wt-action-danger-text: initial;
  --wt-action-disabled-opacity: initial;
  --wt-action-font-size: initial;
  --wt-action-gap: initial;
  --wt-action-hover: initial;
  --wt-action-icon-color: initial;
  --wt-action-padding: initial;
  --wt-action-radius: initial;
  --wt-action-text: initial;
  --wt-action-text-align: initial;
  --wt-action-weight: initial;
`;

export const accountGroupStyles = css`
  .account-group button[data-my-hours]:focus-visible {
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }
`;

export function accountTimeRows(
  hours: TemplateResult | typeof nothing,
  schedule: TemplateResult | typeof nothing,
) {
  return hours === nothing && schedule === nothing
    ? nothing
    : html`<div class="account-group">${hours}${schedule}</div>`;
}

function row(
  label: StringKey,
  setting: OwnAccountSetting,
  press: () => void,
  { value = "", divider = false, disabled = false } = {},
) {
  return html`<wt-menu-row
    action
    .chevron=${!disabled}
    .disabled=${disabled}
    ?divider=${divider}
    .label=${t(label)}
    .value=${value}
    data-account-setting=${setting}
    data-keep-open
    @click=${press}
  ></wt-menu-row>`;
}

export function accountSettingsRows(
  open: (view: OwnAccountSetting) => void,
  telephone: string | null | undefined,
  showPhonePlaceholder = false,
) {
  const language =
    SUPPORTED_LOCALES.find(({ code }) => code === currentLocale())?.label ?? currentLocale();
  return html`<div class="account-group">
    ${row("visit.change_pin", "pin", () => open("pin"), { divider: true })}
    ${row("shell.language", "language", () => open("language"), { value: language, divider: true })}
    ${row("visit.phone", "phone", () => open("phone"), {
      value: telephone ?? "",
      disabled: telephone === undefined,
    })}
    ${showPhonePlaceholder ? html`<wt-placeholder class="account-phone-placeholder"></wt-placeholder>` : nothing}
  </div>`;
}

@customElement("till-own-account-editor")
export class TillOwnAccountEditor extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    pinDotsStyles,
    css`
      :host {
        display: block;
        block-size: 100%;
        ${accountPanelButtonStyles}
      }
      .editor wt-button::part(button) {
        justify-content: center;
      }
      .editor {
        display: grid;
        gap: var(--wt-space-3);
        inline-size: min(calc(100% - 2 * var(--wt-space-4)), var(--wt-form-max-width));
        margin: var(--wt-space-4) auto;
      }
      h1,
      p {
        margin: 0;
      }
      h1 {
        font-size: calc(var(--wt-font-size-xl) + var(--wt-space-1));
        font-weight: var(--wt-font-weight-bold);
      }
      .muted {
        color: var(--wt-color-text-muted);
      }
      .pin {
        justify-items: center;
        text-align: center;
      }
      .pin {
        inline-size: min(calc(100% - 2 * var(--wt-space-4)), var(--wt-till-form-column-width));
      }
      .pin-back::part(heading) {
        visibility: hidden;
      }
      .pin-status {
        margin-block: var(--wt-space-4);
        block-size: var(--wt-till-pin-status-height);
        inline-size: 100%;
        overflow: auto;
      }
      .pin-status .form-message {
        margin-block-end: 0;
        text-align: center;
      }
      .pin .pad-wrap,
      .pin-next {
        inline-size: 100%;
      }
    `,
  ];

  @property({ attribute: false }) api!: TillApi;
  @property({ attribute: false }) view!: OwnAccountSetting;
  @property({ attribute: false }) telephone: string | null = null;
  @property({ attribute: false }) done!: () => void;
  @property({ attribute: false }) phoneSaved!: (phone: string | null) => void;
  @property({ attribute: false }) pinChanged!: () => void;
  @property({ type: Boolean }) signedIn = false;
  @state() private draft = "";
  @state() private error = "";
  @state() private phoneError = "";
  @state() private busy = false;
  @state() private pinStep = 0;
  #preparedPins: string[] = [];
  readonly #throttle = new CountdownController(this);

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.view === "phone") this.draft = this.telephone ?? "";
  }

  override disconnectedCallback(): void {
    this.#preparedPins = [];
    this.draft = "";
    super.disconnectedCallback();
  }

  async #save(write: () => Promise<void>, phone = false): Promise<void> {
    if (this.busy) return;
    this.error = this.phoneError = "";
    this.busy = true;
    try {
      await write();
      if (!this.isConnected) return;
      this.busy = false;
      this.done();
    } catch (error) {
      if (!this.isConnected) return;
      const { code, retryAfterSeconds } = error as { code?: string; retryAfterSeconds?: number };
      if (phone && code === "person.telephone_invalid") this.phoneError = t("visit.phone_invalid");
      else
        this.error =
          code === "pin.invalid" || code === "pin.throttled"
            ? t(code)
            : codeMessage(code ?? "server.internal");
      if (this.view === "pin") {
        this.pinStep = 0;
        this.draft = "";
        this.#preparedPins = [];
        if (code === "pin.throttled") this.#throttle.start(retryAfterSeconds ?? 1);
      }
    } finally {
      this.busy = false;
    }
  }

  #nextPin(): void {
    if (this.draft.length < MIN_PIN_LENGTH || this.busy || this.#throttle.remaining > 0) return;
    if (this.pinStep < 2) {
      this.#preparedPins.push(this.draft);
      this.pinStep++;
      this.draft = this.error = "";
    } else if (this.draft !== this.#preparedPins[1]) {
      this.pinStep = 1;
      this.#preparedPins.length = 1;
      this.error = t("visit.pin_mismatch");
      this.draft = "";
    } else {
      const [current, pin] = this.#preparedPins;
      void this.#save(async () => {
        await this.api.putPin(current!, pin!);
        if (this.isConnected) this.pinChanged();
      });
    }
  }

  #backFromPin(): void {
    if (this.busy) return;
    if (this.pinStep === 0) this.done();
    else {
      this.#preparedPins.length = --this.pinStep;
      this.draft = this.error = "";
    }
  }

  #editor(heading: string, content: unknown, pin = false) {
    const panel = html`<wt-full-screen-panel>
      <wt-top-bar
        slot="header"
        class=${pin ? "pin-back" : nothing}
        .heading=${heading}
        .backLabel=${t("action.back")}
        .backDisabled=${this.busy}
        @wt-back=${pin ? () => this.#backFromPin() : this.done}
      ></wt-top-bar>
      <div class=${pin ? "editor pin" : "editor"}>${content}</div>
    </wt-full-screen-panel>`;
    return this.signedIn && pin
      ? html`<wt-dialog
          ${trackDialog()}
          full-screen
          .open=${true}
          .ariaLabel=${t("visit.change_pin")}
          .beforeClose=${this.#beforePinClose}
          @wt-close=${this.done}
          >${panel}</wt-dialog
        >`
      : panel;
  }

  #beforePinClose = async (): Promise<boolean> => {
    this.#backFromPin();
    return false;
  };

  override render() {
    switch (this.view) {
      case "language":
        return this.#editor(
          t("shell.language"),
          html`<wt-language-chooser
              layout="group"
              .label=${t("shell.language")}
              active=${currentLocale()}
              .loadLocales=${() => this.api.getLocales().then((answer) => answer.locales)}
              @wt-locale-selected=${(event: CustomEvent<{ code: string }>) => {
                if (this.signedIn) {
                  this.done();
                  return;
                }
                event.stopPropagation();
                const { code } = event.detail;
                void this.#save(async () => {
                  await this.api.putLocale(code);
                  if (this.isConnected) setLocale(code);
                });
              }}
            ></wt-language-chooser
            >${formMessage(this.error)}`,
        );
      case "phone": {
        const draft = this.draft.trim();
        return this.#editor(
          t("visit.phone"),
          html`<wt-input
              type="tel"
              name="telephone"
              label=${t("visit.phone")}
              .value=${this.draft}
              .error=${this.phoneError}
              @focusout=${() => {
                const value = this.draft.trim();
                if (value && !isValidTelephone(value)) this.phoneError = t("visit.phone_invalid");
              }}
              @wt-change=${(event: CustomEvent<{ value: string }>) => {
                this.draft = event.detail.value;
                this.phoneError = "";
              }}
            ></wt-input>
            ${formMessage(this.error)}
            <wt-button
              variant="primary"
              .loading=${this.busy}
              .disabled=${draft === (this.telephone ?? "") || (draft !== "" && !isValidTelephone(draft))}
              @click=${() =>
                void this.#save(async () => {
                  const { telephone } = await this.api.putTelephone(draft || null);
                  if (this.isConnected) this.phoneSaved(telephone);
                }, true)}
              >${t("visit.save")}</wt-button
            >`,
        );
      }
      case "pin":
        return this.#editor(
          "",
          html`<h1>${t(pinPrompts[this.pinStep]!)}</h1>
            <p class="muted">${fill(t("visit.pin_step"), { step: String(this.pinStep + 1) })}</p>
            <div class="pin-status">
              ${pinDots(this.draft, Boolean(this.error))}${formMessage(this.error)}
              ${this.#throttle.remaining > 0 ? html`<span aria-hidden="true">${fill(t("login.throttled"), { n: String(this.#throttle.remaining) })}</span>` : nothing}
            </div>
            <div class="pad-wrap" ?inert=${this.busy || this.#throttle.remaining > 0}>
              <till-numeric-pad
                mode="pin"
                .value=${this.draft}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  this.draft = event.detail.value;
                  this.error = "";
                }}
                @pad-enter=${() => pressIfEnabled(this.renderRoot.querySelector(".pin-next"))}
                @pad-escape=${() => this.#backFromPin()}
              ></till-numeric-pad>
            </div>
            <wt-button
              class="pin-next"
              variant="primary"
              .loading=${this.busy}
              .disabled=${this.draft.length < MIN_PIN_LENGTH || this.#throttle.remaining > 0}
              @click=${() => this.#nextPin()}
              >${t(this.pinStep === 2 ? "visit.save" : "visit.next")}</wt-button
            >`,
          true,
        );
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-own-account-editor": TillOwnAccountEditor;
  }
}
