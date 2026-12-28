import { EMPTY_REQUIRED } from "@waitron/ui";
import { t } from "../i18n/t.js";

export function deliveryEmailError(address: string | undefined): string {
  return address?.trim() ? t("invoice.email_invalid") : EMPTY_REQUIRED;
}
