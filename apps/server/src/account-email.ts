import { accountEmail } from "@waitron/ui-core/email";
import { SERVER_THEME_DEFAULTS } from "./theme-defaults.js";
import type { MailMessage } from "./mail-sender.js";
import type { AccountActionPurpose, BuiltInRoleKey } from "@waitron/identity";

export interface AccountEmail {
  purpose: AccountActionPurpose;
  email: string;
  displayName: string;
  actionUrl: string;
  code: string;
  codeExpiresAt: string;
  expiresAt: string;
  locale: string;
  customRoles?: AccountEmail["roles"];
  roles?: readonly { builtInKey: BuiltInRoleKey | null; name: string | null }[];
}

export function composeAccountEmail(
  message: AccountEmail,
  config: Parameters<typeof accountEmail>[2],
): MailMessage {
  return accountEmail(SERVER_THEME_DEFAULTS, message, config);
}
