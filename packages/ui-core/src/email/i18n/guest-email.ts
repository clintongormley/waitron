import { guestMenuWords } from "@waitron/shared/src/i18n/guest-menu.js";

export function invoiceOrderLabel(locale: string): string {
  return locale === "eu-ES" ? "Ikusi eskaera" : guestMenuWords(locale, "es").text.viewOrder!;
}

export function cancellationOpening(locale: string, number: number, price: string) {
  if (locale === "eu-ES")
    return {
      title: `Zure ${number}. eskaera bertan behera utzi da`,
      sentence: `${price} itzuli dira zure txartelera.`,
    };
  if (locale === "ca-ES-valencia")
    return {
      title: `La teua comanda ${number} s’ha cancel·lat`,
      sentence: `S’han retornat ${price} a la teua targeta.`,
    };
  const { language, text } = guestMenuWords(locale, "es");
  const titles: Record<string, string> = {
    en: `Your order ${number} was cancelled`,
    es: `Tu pedido ${number} se ha cancelado`,
    ca: `La teva comanda ${number} s’ha cancel·lat`,
    gl: `O teu pedido ${number} foi cancelado`,
  };
  return { title: titles[language]!, sentence: text.cardReturn!.replace("{price}", price) + "." };
}

export function collectionReadyEmail(
  language: string,
  fallback: string,
  orderNumber: number,
  sender: string,
  message?: string,
) {
  const words = guestMenuWords(language, fallback);
  const number = String(orderNumber);
  const valencian = language === "ca-ES-valencia";
  const subject =
    message ??
    (valencian
      ? `La teua comanda ${number} està a punt`
      : words.text.collectionReady!.replace("{number}", number));
  return {
    subject,
    text: subject + "\n" + sender,
    menuLanguage: words.language,
    mail: {
      sender,
      language: message || valencian ? language : words.language,
      title: message ?? (valencian ? "La teua comanda està a punt" : words.text.orderReady!),
      highlight: { label: words.text.yourNumber!, value: number },
    },
  };
}
