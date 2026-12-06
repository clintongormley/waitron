import { formatInvalidFieldsMessage } from "@waitron/shared";
import { currentLocale } from "./i18n.js";

export function invalidFieldsMessage(count: number, locale: string = currentLocale()): string {
  return formatInvalidFieldsMessage(count, locale);
}
