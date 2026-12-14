import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { autofillUsername, submitOnEnter } from "@waitron/ui";
import { fill, passwordVisibility, t } from "../i18n/t.js";

export const resetCodeFields = ["reset-code", "new-password", "repeat-password"] as const;
type CodeField = (typeof resetCodeFields)[number] | "email" | "new-pin";

export function loginRecoveryForm(input: {
  email: string;
  values: Record<CodeField, string>;
  invitation: boolean;
  canResend: boolean;
  showSent: boolean;
  errors: Record<string, string>;
  error: string;
  busy: boolean;
  blocked: boolean;
  resendSeconds: number;
  change: (field: CodeField, value: string) => void;
  submit: () => void;
  resend: () => void;
  changeAccount: () => void;
  switchCodeForm: () => void;
}) {
  const field = (
    name: CodeField,
    label: string,
    visibility?: ReturnType<typeof passwordVisibility>,
  ) => html`
    <wt-input
      class="field"
      name=${name}
      label=${label}
      required
      type=${visibility ? "password" : name === "email" ? "email" : "text"}
      inputmode=${name === "reset-code" || name === "new-pin" ? "numeric" : name === "email" ? "email" : "text"}
      autocomplete=${name === "email" ? "username" : name === "new-pin" ? "off" : visibility ? "new-password" : "one-time-code"}
      ?disabled=${input.invitation && input.busy}
      .passwordVisibility=${visibility}
      .value=${live(input.values[name])}
      error=${input.errors[name] ?? ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        input.change(name, event.detail.value);
      }}
      @keydown=${(event: KeyboardEvent) => {
        const root = (event.currentTarget as HTMLElement).getRootNode() as ShadowRoot;
        submitOnEnter(event, root.querySelector<HTMLElement>("[data-test=save-reset-password]"));
      }}
    ></wt-input>
  `;
  return html`
    ${input.showSent ? html`<p data-test="reset-sent" role="status">${fill("login.reset_sent", { email: input.email })}</p>` : nothing}
    ${input.invitation ? field("email", t("login.email")) : autofillUsername(input.email, "login")}
    ${field("reset-code", t("login.reset_code"))}
    ${field("new-password", t("account.new_password"), {
      ...passwordVisibility(),
      show: t("account.show_new_password"),
      hide: t("account.hide_new_password"),
    })}
    ${
      input.invitation
        ? field("new-pin", t("account.new_pin"), {
            ...passwordVisibility(),
            show: t("account.show_new_pin"),
            hide: t("account.hide_new_pin"),
          })
        : field("repeat-password", t("login.repeat_password"), {
            ...passwordVisibility(),
            show: t("account.show_confirm_password"),
            hide: t("account.hide_confirm_password"),
          })
    }
    <wt-form-actions stacked .error=${input.error}>
      <wt-button
        variant="primary"
        data-test="save-reset-password"
        ?disabled=${input.busy || input.blocked}
        @click=${input.submit}
        >${t(input.invitation ? "action.set_password" : "login.save_password")}</wt-button
      >
      <wt-button
        variant="link"
        data-test="resend-reset"
        ?disabled=${input.busy || !input.canResend || input.resendSeconds > 0}
        @click=${input.resend}
        >${input.resendSeconds > 0 ? fill("login.resend_countdown", { seconds: String(input.resendSeconds) }) : t("login.resend_code")}</wt-button
      >
      <wt-button
        variant="link"
        data-test="change-account"
        ?disabled=${input.busy}
        @click=${input.changeAccount}
        >${t(input.invitation ? "action.cancel" : "login.change_email")}</wt-button
      >
      ${
        input.invitation
          ? html`<wt-button
              variant="link"
              data-test="use-password-reset-code"
              ?disabled=${input.busy || !input.canResend}
              @click=${input.switchCodeForm}
              >${t("login.use_password_reset_code")}</wt-button
            >`
          : haveInvitationCode(input.busy, input.switchCodeForm)
      }
    </wt-form-actions>
  `;
}

export function haveInvitationCode(busy: boolean, open: () => void) {
  return html`<wt-button variant="link" data-test="have-code" ?disabled=${busy} @click=${open}
    >${t("login.have_code")}</wt-button
  >`;
}
