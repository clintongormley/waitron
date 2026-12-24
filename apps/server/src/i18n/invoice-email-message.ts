import { guestMenuWords } from "@waitron/shared";

export function invoiceOrderLabel(locale: string): string {
  return locale === "eu-ES" ? "Ikusi eskaera" : guestMenuWords(locale, "es").text.viewOrder!;
}
