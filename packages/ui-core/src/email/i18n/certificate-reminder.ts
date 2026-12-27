import { formatAbsoluteDate } from "@waitron/shared/src/date-time.js";
import type { mailLanguage } from "./mail-words.js";
import { catalanPrefix } from "./catalan-mail.js";

const DAY_LOCALES = { en: "en-GB", es: "es-ES" };

export function certificateReminderEmail(
  language: ReturnType<typeof mailLanguage>,
  facts: { date: string } & ({ stage: "due"; daysLeft: number } | { stage: "expired" }),
): { subject: string; text: string } {
  const date = formatAbsoluteDate(
    facts.date,
    language === "en" || language === "es" ? DAY_LOCALES[language] : language,
  );
  const expired = facts.stage === "expired";
  const days = expired ? 0 : facts.daysLeft;
  const today = !expired && days === 0;
  if (language === "gl-ES") {
    if (today) {
      const subject = `O certificado da AEAT caduca hoxe (${date})`;
      return {
        subject,
        text: `${subject}. Instala o novo certificado en «Axustes do local» antes de que caduque ou os rexistros fiscais quedarán en espera.`,
      };
    }
    const subject = `O certificado da AEAT ${expired ? "caducou" : "caduca"} o ${date}`;
    return {
      subject,
      text: expired
        ? `${subject}. As vendas continúan, pero os rexistros fiscais quedan en espera ata que instales un novo certificado en «Axustes do local».`
        : `${subject}, dentro de ${days} ${days === 1 ? "día" : "días"}. Instala o novo certificado en «Axustes do local» antes desa data ou os rexistros fiscais quedarán en espera.`,
    };
  }
  if (language === "ca-ES" || language === "ca-ES-valencia") {
    const valencian = language === "ca-ES-valencia";
    if (today) {
      const subject = `El certificat de l’AEAT caduca ${valencian ? "hui" : "avui"} (${date})`;
      return {
        subject,
        text: `${subject}. Instal·la el nou certificat a «Ajustos del local» abans que ${valencian ? "caduque" : "caduqui"} o els registres fiscals quedaran en espera.`,
      };
    }
    const subject = `El certificat de l’AEAT ${expired ? "va caducar" : "caduca"} ${catalanPrefix("el", date)}${date}`;
    return {
      subject,
      text: expired
        ? `${subject}. Les vendes continuen, però els registres fiscals queden en espera fins que ${valencian ? "n’instal·les" : "n’instal·lis"} un de nou a «Ajustos del local».`
        : `${subject}, ${valencian ? "d’ací" : "d’aquí"} a ${days} ${days === 1 ? "dia" : "dies"}. Instal·la el nou certificat a «Ajustos del local» abans ${valencian ? "d’esta" : "d’aquesta"} data o els registres fiscals quedaran en espera.`,
    };
  }
  if (today) {
    if (language === "es") {
      const subject = `El certificado de la AEAT caduca hoy (${date})`;
      return {
        subject,
        text: `${subject}. Instala el nuevo en Ajustes del local antes de que caduque o los registros fiscales quedarán en espera.`,
      };
    }
    const subject = `AEAT certificate expires today (${date})`;
    return {
      subject,
      text: `The ${subject}. Install the new one in Venue settings before it expires, or fiscal records will wait.`,
    };
  }
  if (expired) {
    return language === "es"
      ? {
          subject: `El certificado de la AEAT caducó el ${date}`,
          text: `El certificado de la AEAT caducó el ${date}. Las ventas continúan, pero los registros fiscales esperan hasta que instales uno nuevo en Ajustes del local.`,
        }
      : {
          subject: `AEAT certificate expired on ${date}`,
          text: `The AEAT certificate expired on ${date}. Sales continue, but fiscal records wait until you install a new one in Venue settings.`,
        };
  }
  return language === "es"
    ? {
        subject: `El certificado de la AEAT caduca el ${date}`,
        text: `El certificado de la AEAT caduca el ${date}, dentro de ${days} ${days === 1 ? "día" : "días"}. Instala el nuevo en Ajustes del local antes de esa fecha o los registros fiscales quedarán en espera.`,
      }
    : {
        subject: `AEAT certificate expires on ${date}`,
        text: `The AEAT certificate expires on ${date}, in ${days} ${days === 1 ? "day" : "days"}. Install the new one in Venue settings before then, or fiscal records will wait.`,
      };
}
