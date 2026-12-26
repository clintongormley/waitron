import { html, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { autofillUsername, submitOnEnter } from "@waitron/ui";
import { passwordVisibility, t } from "../i18n/t.js";

type CredentialField = "new-password" | "repeat-password" | "new-pin";

export function loginRecoveryForm(input: {
  email: string;
  values: Record<CredentialField, string>;
  invitation: boolean;
  factor?: TemplateResult;
  errors: Record<string, string>;
  error: string;
  busy: boolean;
  outside: boolean;
  blocked: boolean;
  change: (field: CredentialField, value: string) => void;
  submit: () => void;
  back: () => void;
}) {
  const field = (
    name: CredentialField,
    label: string,
    visibility: ReturnType<typeof passwordVisibility>,
  ) => html`
    <wt-input
      class="field"
      name=${name}
      label=${label}
      required
      type="password"
      inputmode=${name === "new-pin" ? "numeric" : "text"}
      autocomplete=${name === "new-pin" ? "off" : "new-password"}
      ?disabled=${input.busy}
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
    ${autofillUsername(input.email, "login")}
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
    ${input.factor}
    <wt-form-actions stacked .error=${input.error}>
      <wt-button
        variant="primary"
        data-test="save-reset-password"
        ?loading=${input.outside && input.busy}
        ?disabled=${(!input.outside && input.busy) || input.blocked}
        @click=${input.submit}
        >${t(input.invitation ? "action.set_password" : "login.save_password")}</wt-button
      >
      <wt-button
        variant="link"
        data-test="back-to-password"
        ?disabled=${input.busy}
        @click=${input.back}
        >${t("action.back")}</wt-button
      >
    </wt-form-actions>
  `;
}
