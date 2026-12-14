import { MIN_PIN_LENGTH } from "@waitron/shared";
import "@waitron/ui/src/components/wt-initials.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { html, nothing } from "lit";
import type { TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import type { CountdownController } from "../state/countdown-controller.js";
import { pinDots } from "../widgets/pin-dots.js";
import { EMAIL_CODE_LENGTH, emailCodeDots } from "../widgets/till-email-code-dots.js";
import { NewPinStep } from "../widgets/till-new-pin-step.js";

export function pinWaitLine(seconds: number) {
  return seconds > 0
    ? html`<span class="pin-countdown" aria-hidden="true"
        >${t("login.throttled").replace("{n}", String(seconds))}</span
      >`
    : nothing;
}

interface RecoveryView {
  person: StaffMember;
  api: TillApi;
  wait: CountdownController;
  redraw: () => void;
  done: (saved: boolean) => void;
}

export class TillPinRecoveryScreen {
  readonly #view: RecoveryView;
  readonly #abort = new AbortController();
  readonly #newPin: NewPinStep;
  #draft = "";
  #code?: string;
  #error = "";
  #busy = false;

  constructor(view: RecoveryView) {
    this.#view = view;
    this.#newPin = new NewPinStep(view.redraw);
    void this.#run("request");
  }

  dispose(): void {
    this.#abort.abort();
    this.#view.wait.stop();
  }

  async #run(step: "request" | "check" | "complete", pin?: string): Promise<void> {
    const { api, person, wait, redraw, done } = this.#view;
    if (this.#busy || wait.remaining > 0) return;
    const code = step === "check" ? this.#draft : this.#code;
    this.#busy = true;
    this.#error = "";
    this.#draft = "";
    redraw();
    try {
      const body =
        step === "request"
          ? { personId: person.personId }
          : { personId: person.personId, code, pin };
      await api.recoverPin(step, body, this.#abort.signal);
      if (this.#abort.signal.aborted) return;
      if (step === "check") this.#code = code;
      if (step === "complete") done(true);
    } catch (error) {
      if (this.#abort.signal.aborted) return;
      const { code: reason, retryAfterSeconds } = error as {
        code?: string;
        retryAfterSeconds?: number;
      };
      this.#error =
        reason === "account_action.invalid"
          ? t("pin_recovery.invalid")
          : reason === "account_action.delivery_unavailable"
            ? t("pin_recovery.mail_unavailable")
            : reason === "account_action.rate_limited"
              ? t("pin_recovery.throttled")
              : codeMessage(reason ?? "server.internal");
      if (retryAfterSeconds && retryAfterSeconds > 0) wait.start(retryAfterSeconds);
      if (step === "complete") {
        this.#code = undefined;
        this.#newPin.reset();
      }
    } finally {
      this.#busy = false;
      if (!this.#abort.signal.aborted) redraw();
    }
  }

  #type(value: string): void {
    if (this.#busy || this.#view.wait.remaining > 0) return;
    this.#error = "";
    this.#draft = value;
    if (this.#code === undefined && value.length === EMAIL_CODE_LENGTH) void this.#run("check");
    this.#view.redraw();
  }

  #next(): void {
    if (this.#busy || this.#code === undefined || this.#draft.length < MIN_PIN_LENGTH) return;
    const result = this.#newPin.advance(this.#draft);
    this.#draft = "";
    this.#error = result && "mismatch" in result ? t("visit.pin_mismatch") : "";
    if (result && "pin" in result) void this.#run("complete", result.pin);
    this.#view.redraw();
  }

  render() {
    const codeStep = this.#code === undefined;
    const { person, wait, done } = this.#view;
    const disabled = this.#busy || wait.remaining > 0;
    const heading = codeStep
      ? person.displayName
      : t(this.#newPin.repeating ? "visit.repeat_pin" : "visit.new_pin");
    return html`
      <wt-top-bar .backLabel=${t("action.back")} @wt-back=${() => done(false)}></wt-top-bar>
      <wt-initials
        class="recovery-initials"
        size="lg"
        .name=${person.displayName}
        .locale=${currentLocale()}
      ></wt-initials>
      <h1 class="heading pin-heading">${heading}</h1>
      <div class="pin-status">
        <span role="status" class=${this.#error ? "error" : nothing}
          >${this.#error || (codeStep ? t("pin_recovery.prompt") : "")}</span
        >
        ${codeStep ? nothing : pinDots(this.#draft, Boolean(this.#error))}
        ${pinWaitLine(wait.remaining)}
      </div>
      ${codeStep ? emailCodeDots(this.#draft) : nothing}
      <div class="pad-wrap">
        <till-numeric-pad
          mode="pin"
          .value=${this.#draft}
          .disabled=${disabled}
          @wt-change=${(event: CustomEvent<{ value: string }>) => this.#type(event.detail.value)}
          @pad-enter=${() => this.#next()}
          @pad-escape=${() => done(false)}
        ></till-numeric-pad>
      </div>
      ${
        codeStep
          ? html`<wt-button
              class="recovery-link"
              variant="ghost"
              .disabled=${disabled}
              @click=${() => void this.#run("request")}
              >${t("pin_recovery.resend")}</wt-button
            >`
          : html`<div class="actions">
              <wt-button
                variant="primary"
                .loading=${this.#busy}
                .disabled=${this.#draft.length < MIN_PIN_LENGTH || disabled}
                @click=${() => this.#next()}
                >${t(this.#newPin.repeating ? "visit.save" : "visit.next")}</wt-button
              >
            </div>`
      }
    `;
  }
}
