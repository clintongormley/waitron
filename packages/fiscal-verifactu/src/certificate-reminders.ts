import { enqueueMail, type Transaction } from "@waitron/db";
import type { FiscalCertificateReminder } from "@waitron/fiscal";
import {
  catalanPrefix,
  formatAbsoluteDate,
  type OutputLanguage as Language,
} from "@waitron/shared";
import {
  calendarDaysLeft,
  localDate,
  nextLocalMidnight,
  reminderPeriod,
  type CertificateStage,
} from "./certificate-dates.js";
import { venueTimeZone } from "./certificate-install.js";
import { latestInstall } from "./certificate-record.js";

const DAY_MS = 86_400_000;
const DAY_LOCALES = { en: "en-GB", es: "es-ES" };

function wording(
  language: Language,
  expired: boolean,
  date: string,
  days: number,
): { subject: string; text: string } {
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

export async function queueReminders(
  tx: Transaction,
  { nodeId }: { nodeId: string },
  personIds: readonly string[],
  now: Date,
): Promise<number> {
  const install = await latestInstall(tx, nodeId);
  if (install === null) return 0;
  const timeZone = await venueTimeZone(tx);
  const schedule = reminderPeriod(install.kind, now, install.validUntil, timeZone);
  if (schedule === null) return 0;

  const { stage, period, endsAt } = schedule;
  const params = { stage, validUntil: install.validUntil.toISOString(), timeZone };
  const notAfter = new Date(endsAt);
  let queued = 0;
  for (const personId of [...personIds].sort()) {
    const result = await enqueueMail(tx, {
      kind: "certificate_reminder",
      dedupeKey: `certificate:${install.id}:${period}:${personId}`,
      subjectId: install.id,
      personId,
      params,
      notAfter,
      now,
    });
    if (result.queued) queued++;
  }
  return queued;
}

export async function currentReminderInstall(
  tx: Transaction,
  nodeId: string,
): Promise<string | null> {
  return (await latestInstall(tx, nodeId))?.id ?? null;
}

export function wordReminder({
  params,
  language,
  now,
}: {
  params: Readonly<Record<string, unknown>>;
  language: Language;
  now: Date;
}): FiscalCertificateReminder {
  const {
    stage,
    validUntil: expiry,
    timeZone,
  } = params as {
    stage: CertificateStage;
    validUntil: string;
    timeZone: string;
  };
  const validUntil = new Date(expiry);
  const date = localDate(validUntil, timeZone);
  const days = calendarDaysLeft(now, validUntil, timeZone);
  const expired = stage === "expired";
  const deadline = expired
    ? now.getTime() + DAY_MS
    : Math.min(validUntil.getTime(), Date.parse(nextLocalMidnight(now, timeZone)));
  return {
    ...wording(
      language,
      expired,
      formatAbsoluteDate(
        date,
        language === "en" || language === "es" ? DAY_LOCALES[language] : language,
      ),
      days,
    ),
    notice: {
      language,
      timeZone,
      expiresAt: new Date(deadline).toISOString(),
      facts: expired ? { stage: "expired", date } : { stage: "due", date, daysLeft: days },
    },
  };
}
