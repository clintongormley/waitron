import { departmentChoice } from "@waitron/workforce/department-choice";
import type { TillOwnTime } from "./till-own-time.js";
import { MIN_PIN_LENGTH, SUPPORTED_LOCALES, isValidTelephone } from "@waitron/shared";
import { baseStyles, formMessage, formMessageStyles } from "@waitron/ui";
import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { TillApi } from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { renderInLocale, currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { CountdownController } from "../state/countdown-controller.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import { menuPanelButtonStyles } from "../widgets/menu-panel-button-styles.js";
import { pinCircles, pinCirclesStyles, PinShake } from "../widgets/pin-dots.js";
import { NewPinStep } from "../widgets/till-new-pin-step.js";
import { trackDialog } from "../widgets/track-dialog.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-language-chooser.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import "../widgets/numeric-pad.js";

export type OwnAccountSetting = "pin" | "language" | "phone" | "department";
const pinPrompts = ["visit.current_pin", "visit.new_pin", "visit.repeat_pin"] as const;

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
    pinCirclesStyles,
    css`
      :host {
        display: block;
        block-size: 100%;
        ${menuPanelButtonStyles}
      }
      .departments {
        display: grid;
        gap: var(--wt-space-2);
        --wt-menu-row-label-size: var(--wt-menu-row-default-label-size);
        --wt-menu-row-height: calc(var(--wt-tap-min) + var(--wt-space-2));
      }
      .editor wt-button::part(button) {
        justify-content: center;
      }
      .editor {
        display: grid;
        gap: var(--wt-space-3);
        /* With the 12 px gap, the line sits 16 px under what is above it and 12 px over what follows. */
        --wt-form-message-margin: var(--wt-space-1) 0 0;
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
      .pin .pad-wrap,
      .pin-next {
        inline-size: 100%;
      }
    `,
  ];

  @property({ attribute: false }) time?: TillOwnTime;
  #assignment?: TillOwnTime["clockState"];
  @property({ attribute: false }) visitLocale?: string;
  @property({ attribute: false }) api!: TillApi;
  @property({ attribute: false }) view!: OwnAccountSetting;
  @property({ attribute: false }) telephone: string | null = null;
  @property({ attribute: false }) done!: () => void;
  @property({ attribute: false }) phoneSaved!: (phone: string | null) => void;
  @property({ attribute: false }) pinChanged!: () => void;
  @property({ attribute: false }) localeSaved = setLocale;
  @property({ type: Boolean }) signedIn = false;
  @state() private draft = "";
  @state() private error = "";
  @state() private phoneError = "";
  @state() private busy = false;
  @property({ attribute: false }) reducedMotion?: boolean;
  readonly #shake = new PinShake(this);
  @state() private wrongPin = false;
  #sent = 0;
  @state() private currentPin?: string;
  readonly #newPinStep = new NewPinStep(() => this.requestUpdate());
  readonly #throttle = new CountdownController(this);

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.view === "department") this.#assignment = this.time?.clockState;
    if (this.view === "phone") this.draft = this.telephone ?? "";
  }

  override disconnectedCallback(): void {
    this.currentPin = undefined;
    this.#newPinStep.reset();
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
      if (phone && code === "person.telephone_invalid")
        this.phoneError = t("visit.phone_invalid", this.visitLocale);
      else if (this.view === "pin" && (code === "pin.invalid" || code === "pin.throttled")) {
        this.wrongPin = code === "pin.invalid";
        this.#sent = this.currentPin?.length ?? 0;
        this.#shake.shake();
        if (code === "pin.throttled") this.#throttle.start(retryAfterSeconds ?? 1);
      } else
        this.error = renderInLocale(this.visitLocale, () => codeMessage(code ?? "server.internal"));
      if (this.view === "pin") {
        this.currentPin = undefined;
        this.draft = "";
        this.#newPinStep.reset();
      }
    } finally {
      this.busy = false;
    }
  }

  #nextPin(): void {
    if (this.draft.length < MIN_PIN_LENGTH || this.busy || this.#throttle.remaining > 0) return;
    const currentPin = this.currentPin;
    if (currentPin === undefined) {
      this.currentPin = this.draft;
      this.draft = this.error = "";
      return;
    }
    const result = this.#newPinStep.advance(this.draft);
    if (result === undefined) {
      this.draft = this.error = "";
    } else if ("mismatch" in result) {
      this.error = t("visit.pin_mismatch", this.visitLocale);
      this.#sent = this.draft.length;
      this.#shake.shake();
      this.draft = "";
    } else {
      void this.#save(async () => {
        await this.api.putPin(currentPin, result.pin);
        if (this.isConnected) this.pinChanged();
      });
    }
  }

  #backFromPin(): void {
    if (this.busy) return;
    if (this.currentPin === undefined) this.done();
    else {
      if (this.#newPinStep.repeating) this.#newPinStep.reset();
      else this.currentPin = undefined;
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
    return renderInLocale(this.visitLocale, () => this.#content());
  }

  #content() {
    switch (this.view) {
      case "department": {
        const { tipDepartments: choices, currentTipDepartment: current } = this.#assignment!;
        return this.#editor(
          t("clock.department"),
          html`<div class="departments" data-keep-open>
              ${departmentChoice(
                choices!,
                t(choices!.length === 2 ? "clock.both" : "clock.all"),
                current,
                async (id) => {
                  if (id === current) return this.done();
                  this.error = "";
                  this.busy = true;
                  const failure = await this.time!.changeDepartment(id);
                  this.busy = false;
                  if (failure) this.error = t(failure, this.visitLocale);
                  else this.done();
                },
                this.busy,
              )}
            </div>
            ${formMessage(this.error)}`,
        );
      }
      case "language":
        return this.#editor(
          t("shell.language"),
          html`<wt-language-chooser
              align="start"
              label=${t("shell.language")}
              data-keep-open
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
                  if (this.isConnected) this.localeSaved(code);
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
                if (value && !isValidTelephone(value))
                  this.phoneError = t("visit.phone_invalid", this.visitLocale);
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
      case "pin": {
        const mismatch = this.currentPin !== undefined && this.error !== "";
        const line = this.#throttle.remaining
          ? t("pin.throttled")
          : this.wrongPin
            ? t("pin.invalid")
            : "";
        const pinStep = this.currentPin === undefined ? 0 : this.#newPinStep.repeating ? 2 : 1;
        return this.#editor(
          "",
          html`<h1>${t(pinPrompts[pinStep])}</h1>
            ${pinCircles({ typed: this.draft.length, sent: this.#sent, prompt: fill(t("visit.pin_step"), { step: String(pinStep + 1) }), line: mismatch ? this.error : line, countdown: this.#throttle.remaining })}
            <div class="pad-wrap" ?inert=${this.busy || this.#throttle.remaining > 0}>
              <till-numeric-pad
                mode="pin"
                .value=${this.draft}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  this.wrongPin = false;
                  this.draft = event.detail.value;
                  this.error = "";
                }}
                @pad-enter=${() => pressIfEnabled(this.renderRoot.querySelector(".pin-next"))}
                @pad-escape=${() => this.#backFromPin()}
              ></till-numeric-pad>
            </div>
            ${mismatch ? nothing : formMessage(this.error)}
            <wt-button
              class="pin-next"
              variant="primary"
              .loading=${this.busy}
              .disabled=${this.draft.length < MIN_PIN_LENGTH || this.#throttle.remaining > 0}
              @click=${() => this.#nextPin()}
              >${t(pinStep === 2 ? "visit.save" : "visit.next")}</wt-button
            >`,
          true,
        );
      }
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-own-account-editor": TillOwnAccountEditor;
  }
}
