import { emailInput } from "./carry-on.js";
import { WAITING_PAGE_WORDS } from "./i18n/waiting-page.js";
import { administratorPasswordField, type AdministratorView } from "./recovery-administrator.js";
import { address } from "./start-failure-page.js";
import { bottomText } from "./recovery-start-again.js";
import { formLine } from "./guide-pages.js";
import { escapeHtml as e } from "./html-page.js";
import { RESTORE_DISCARD_WORDS } from "./i18n/recovery-actions.js";
import { RECOVERY_SIGN_IN } from "./i18n/recovery-sign-in.js";
import { RECOVERY_BACKUP_WORDS } from "./i18n/recovery-backup.js";
import { START_CLOCK_WAITING_WORDS } from "./i18n/start-clock-waiting.js";

export const SIGN_IN_STYLE = `
.box-form .other { margin-block-start: var(--wt-space-2); }
.box-form .other .quiet { padding-inline: var(--wt-space-2); margin-inline-start: calc(-1 * var(--wt-space-2) - 1px); }
setup-recovery-key { display: block; margin-block-start: var(--wt-space-4); }
.box-form:has(setup-recovery-key) { max-width: none; }
.box-form .hint { margin: var(--wt-space-1) 0 0; color: var(--wt-color-text-muted); font-size: var(--wt-font-size-sm); }
.box-form .foot button { margin: 0; }
.form-message + .foot { margin-block-start: 0; }
`;

export function recoverySignInFields(
  view: AdministratorView,
  query: string | undefined,
  field: string | { backupPassword: string },
  refusal?: string,
): string {
  const { locale, message, email } = view;
  const useKey = query && view.useKey;
  const backup = typeof field === "object" ? field.backupPassword : undefined;
  const words = RECOVERY_SIGN_IN[locale];
  const wrong = !backup && message?.kind === "wrongPassword";
  const error =
    refusal ?? (wrong && !useKey ? words.wrongEmail : message ? bottomText(message, locale) : "");
  const fields = useKey
    ? recoveryKeyField(view, "recovery-key")
    : typeof field === "object"
      ? administratorPasswordField(locale, message, undefined, undefined, false, backup)
      : `<div class="field"><label for="recovery-email">${e(WAITING_PAGE_WORDS[locale].carryOn.email)} <span class="required">*</span></label>
${emailInput("recovery-email", email ?? "", "")}</div>` +
        administratorPasswordField(locale, wrong ? undefined : message, field, undefined, wrong);
  if (!query) return fields + (error ? formLine(error) : "");
  const href = address(locale, undefined, { [query]: "", ...(!useKey ? { key: "" } : {}) });
  return (
    fields +
    `<div class="other"><a class="quiet" href="${href}">${e(useKey ? (backup ? RESTORE_DISCARD_WORDS[locale].usePassword : words.useEmail) : words.useKey)}</a></div>` +
    (error ? formLine(error) : "")
  );
}

export function recoveryKeyField({ locale, message, setupEntry }: AdministratorView, id: string) {
  return (
    `<setup-recovery-key lang="${locale}">` +
    administratorPasswordField(locale, message, id, START_CLOCK_WAITING_WORDS[locale]) +
    `<p slot="hint" class="hint">${e(RECOVERY_BACKUP_WORDS[locale].keyWhere)}</p></setup-recovery-key>${setupEntry ? `<script type="module" src="/recovery-ui/${e(setupEntry)}"></script>` : ""}`
  );
}
