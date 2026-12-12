import { html } from "lit";
import { autofillUsername, submitOnEnter } from "@waitron/ui";
import { fill, passwordVisibility, t } from "../i18n/t.js";

export const resetCodeFields = ["reset-code", "new-password", "repeat-password"] as const;
type ResetCodeField = (typeof resetCodeFields)[number];

export function loginRecoveryForm(input: {
  email: string;
  values: Record<ResetCodeField, string>;
  errors: Record<string, string>;
  error: string;
  busy: boolean;
  blocked: boolean;
  resendSeconds: number;
  change: (field: ResetCodeField, value: string) => void;
  submit: () => void;
  resend: () => void;
  changeAccount: () => void;
}) {
  const field = (
    name: ResetCodeField,
    label: string,
    visibility?: ReturnType<typeof passwordVisibility>,
  ) => html`
    <wt-input
      class="field"
      name=${name}
      label=${label}
      required
      type=${visibility ? "password" : "text"}
      inputmode=${visibility ? "text" : "numeric"}
      autocomplete=${visibility ? "new-password" : "one-time-code"}
      .maxlength=${visibility ? undefined : 6}
      .passwordVisibility=${visibility}
      .value=${input.values[name]}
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
    <h1>${t("login.check_email")}</h1>
    <p data-test="reset-sent" role="status">${fill("login.reset_sent", { email: input.email })}</p>
    ${autofillUsername(input.email, "login")} ${field("reset-code", t("login.reset_code"))}
    ${field("new-password", t("account.new_password"), {
      ...passwordVisibility(),
      show: t("account.show_new_password"),
      hide: t("account.hide_new_password"),
    })}
    ${field("repeat-password", t("login.repeat_password"), {
      ...passwordVisibility(),
      show: t("account.show_confirm_password"),
      hide: t("account.hide_confirm_password"),
    })}
    <wt-form-actions stacked .error=${input.error}>
      <wt-button
        variant="primary"
        data-test="save-reset-password"
        ?disabled=${input.busy || input.blocked}
        @click=${input.submit}
        >${t("login.save_password")}</wt-button
      >
      <wt-button
        variant="link"
        data-test="resend-reset"
        ?disabled=${input.busy || input.resendSeconds > 0}
        @click=${input.resend}
        >${input.resendSeconds > 0 ? fill("login.resend_countdown", { seconds: String(input.resendSeconds) }) : t("login.resend_code")}</wt-button
      >
      <wt-button
        variant="link"
        data-test="change-account"
        ?disabled=${input.busy}
        @click=${input.changeAccount}
        >${t("login.change_email")}</wt-button
      >
    </wt-form-actions>
  `;
}
