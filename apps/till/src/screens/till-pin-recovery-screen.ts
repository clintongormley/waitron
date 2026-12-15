import { formMessage } from "@waitron/ui";
import { MIN_PIN_LENGTH } from "@waitron/shared";
import "@waitron/ui/src/components/wt-initials.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { html, nothing } from "lit";
import type { TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { CountdownController } from "../state/countdown-controller.js";
import { pinLine, pinCircles, pinCountdown } from "../widgets/pin-dots.js";
import { EMAIL_CODE_LENGTH, emailCodeDots } from "../widgets/till-email-code-dots.js";
import { NewPinStep } from "../widgets/till-new-pin-step.js";

const RESEND_SECONDS = 60;

interface RecoveryView {
  person: StaffMember;
  api: TillApi;
  wait: CountdownController;
  resend: CountdownController;
  resendDeadlines: Map<string, number>;
  redraw: () => void;
  shake: () => void;
  done: (saved: boolean, pin?: string) => void;
}

export class TillPinRecoveryScreen {
  readonly #view: RecoveryView;
  readonly #abort = new AbortController();
  readonly #newPin: NewPinStep;
  #draft = "";
  #sent = 0;
  #code?: string;
  #error = "";
  #codeError = "";
  #pending?: "request" | "check" | "complete";

  constructor(view: RecoveryView) {
    this.#view = view;
    this.#newPin = new NewPinStep(view.redraw);
    const remaining = (view.resendDeadlines.get(view.person.personId) ?? 0) - performance.now();
    if (remaining > 0) view.resend.start(remaining / 1000);
    else if (!view.person.invitation) void this.#run("request");
  }

  dispose(): void {
    this.#abort.abort();
    this.#view.wait.stop();
    this.#view.resend.stop();
  }

  async #run(step: "request" | "check" | "complete", pin?: string): Promise<void> {
    const { api, person, wait, resend, redraw, done } = this.#view;
    if (this.#pending || wait.remaining > 0) return;
    if (step === "request" && resend.remaining > 0) return;
    const code = step === "check" ? this.#draft : this.#code;
    this.#pending = step;
    this.#error = this.#codeError = "";
    if (step !== "complete") this.#draft = "";
    redraw();
    try {
      await api.recoverPin(step, { personId: person.personId, code, pin }, this.#abort.signal);
      if (this.#abort.signal.aborted) return;
      if (step === "request") {
        this.#view.resendDeadlines.set(person.personId, performance.now() + RESEND_SECONDS * 1000);
        resend.start(RESEND_SECONDS);
      }
      if (step === "check") this.#code = code;
      if (step === "complete") done(true, pin);
    } catch (error) {
      if (this.#abort.signal.aborted) return;
      const { code: reason, retryAfterSeconds } = error as {
        code?: string;
        retryAfterSeconds?: number;
      };
      if (reason === "account_action.invalid") this.#codeError = t("pin_recovery.invalid");
      else if (step !== "complete" && reason === "account_action.rate_limited")
        this.#codeError = t("pin_recovery.too_many");
      else if (reason === "account_action.delivery_unavailable") {
        const message = t("pin_recovery.mail_unavailable");
        if (step === "complete") this.#error = message;
        else this.#codeError = message;
      } else this.#error = codeMessage(reason ?? "server.internal");
      if (retryAfterSeconds && retryAfterSeconds > 0) wait.start(retryAfterSeconds);
      if (step === "complete" && reason === "account_action.invalid") {
        this.#code = undefined;
        this.#draft = "";
        this.#newPin.reset();
      }
    } finally {
      this.#pending = undefined;
      if (!this.#abort.signal.aborted) redraw();
    }
  }

  #type(value: string): void {
    if (this.#pending || this.#view.wait.remaining > 0) return;
    this.#error = this.#codeError = "";
    this.#draft = value;
    if (this.#code === undefined && value.length === EMAIL_CODE_LENGTH) void this.#run("check");
    this.#view.redraw();
  }

  #next(): void {
    if (this.#pending || this.#code === undefined || this.#draft.length < MIN_PIN_LENGTH) return;
    const result = this.#newPin.advance(this.#draft);
    if (result && "pin" in result) return void this.#run("complete", result.pin);
    if (result) {
      this.#sent = this.#draft.length;
      this.#view.shake();
    }
    this.#draft = "";
    this.#error = result ? t("visit.pin_mismatch") : "";
    this.#view.redraw();
  }

  #back = (): void => {
    if (this.#pending === "complete") return;
    if (this.#code === undefined) return this.#view.done(false);
    if (this.#newPin.repeating) this.#newPin.reset();
    else this.#code = undefined;
    this.#draft = this.#error = "";
    this.#view.redraw();
  };

  render() {
    const codeStep = this.#code === undefined;
    const { person, wait, resend } = this.#view;
    const disabled = this.#pending !== undefined || wait.remaining > 0;
    const codePrompt = person.invitation ? "pin_recovery.invitation_prompt" : "pin_recovery.prompt";
    const prompt = codeStep
      ? codePrompt
      : this.#newPin.repeating
        ? "visit.repeat_pin"
        : "visit.new_pin";
    return html`
      <wt-top-bar
        class="recovery-back"
        .backLabel=${t("action.back")}
        .backDisabled=${this.#pending === "complete"}
        @wt-back=${this.#back}
      ></wt-top-bar>
      <wt-initials
        class="recovery-initials"
        size="lg"
        .name=${person.displayName}
        .locale=${currentLocale()}
      ></wt-initials>
      <h1 class="heading pin-heading">${person.displayName}</h1>
      ${
        codeStep
          ? pinLine({ prompt: t(prompt), line: this.#codeError, countdown: wait.remaining })
          : pinCircles({
              typed: this.#draft.length,
              prompt: t(prompt),
              sent: this.#sent,
              line: this.#newPin.repeating ? "" : this.#error,
            })
      }
      ${codeStep ? emailCodeDots(this.#draft) : nothing}
      <div class="pad-wrap" ?inert=${wait.remaining > 0}>
        <till-numeric-pad
          mode="pin"
          .value=${this.#draft}
          .disabled=${disabled}
          @wt-change=${(event: CustomEvent<{ value: string }>) => this.#type(event.detail.value)}
          @pad-enter=${() => this.#next()}
          @pad-escape=${this.#back}
        ></till-numeric-pad>
      </div>
      ${
        codeStep
          ? html`${formMessage(this.#error)}<wt-button
                class="recovery-link"
                variant="ghost"
                .disabled=${disabled || resend.remaining > 0}
                @click=${() => void this.#run("request")}
                >${resend.remaining > 0 ? fill(t("pin_recovery.resend_countdown"), { seconds: String(resend.remaining) }) : t("pin_recovery.resend")}</wt-button
              >`
          : html`${this.#newPin.repeating && this.#error ? formMessage(html`${this.#error}${pinCountdown(wait.remaining)}`) : nothing}
              <div class="actions">
                <wt-button
                  variant="primary"
                  .loading=${this.#pending === "complete"}
                  .disabled=${this.#draft.length < MIN_PIN_LENGTH || disabled}
                  @click=${() => this.#next()}
                  >${t(this.#newPin.repeating ? "visit.save" : "visit.next")}</wt-button
                >
              </div>`
      }
    `;
  }
}
