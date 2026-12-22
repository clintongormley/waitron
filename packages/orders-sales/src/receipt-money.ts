import { formatPercent, numberFormat } from "@waitron/shared";

export type MoneyPaper = "roll" | "a4";

export function moneySpacing(value: string, locale: string): string {
  return /^gl(?:-|$)/i.test(locale)
    ? value.replace(/[\u{a0}\u{202f}](?=€)/gu, " ")
    : value.replace(/[\u{a0}\u{202f}]/gu, " ");
}

function paperText(value: string, locale: string, paper: MoneyPaper): string {
  // The roll's glyph table cannot draw U+2212.
  return moneySpacing(value, locale).replace(/[-−]/gu, paper === "a4" ? "−" : "-");
}

/** Number(value) renders to the cent up to fifteen significant digits. Use it only for display. */
export function formatMoney(value: string, locale: string, paper: MoneyPaper = "roll"): string {
  const formatter = numberFormat(locale, { style: "currency", currency: "EUR" });
  return paperText(formatter.format(Number(value)), locale, paper);
}

/**
 * Unlike formatMoney, keeps the no-break space between the number and "%": the roll and A4
 * wrappers do not break at it.
 */
export function formatVatRate(rate: string, locale: string): string {
  return formatPercent(Number(rate), locale);
}

export function formatAmount(value: string, locale: string, paper: MoneyPaper = "roll"): string {
  const formatter = numberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return paperText(formatter.format(Number(value)), locale, paper);
}
