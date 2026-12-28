import type { OutputLanguage } from "@waitron/shared";
import type { RegionalMailLocale } from "./i18n/mail-words.js";
import { and, eq, exists, isNotNull, or, sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import {
  webauthnCredentials,
  persons,
  listActivePersonsWithPermission,
  type Permission,
} from "@waitron/identity";

export type OutsideMail =
  | { outsideHostname?: undefined; signInMail?: undefined }
  | {
      outsideHostname: (() => string | undefined | Promise<string | undefined>) | undefined;
      signInMail: (tx: Transaction) => Promise<boolean>;
    };

export interface ManagerEmailRecipient {
  readonly outsideOrigin?: string;
  readonly personId: string;
  readonly email: string;
  readonly regionalLocale?: RegionalMailLocale;
  readonly language: "en" | "es";
}

export async function readStaffEmailRecipients(
  tx: Transaction,
  venueLanguage: string,
  permission: Permission | (string & {}),
  personId?: string,
  links: OutsideMail = {},
): Promise<(ManagerEmailRecipient & { displayName: string; localLanguage: OutputLanguage })[]> {
  const admitted = new Map(
    (await listActivePersonsWithPermission(tx, permission)).map(({ personId, displayName }) => [
      personId,
      displayName,
    ]),
  );
  const outsideHostname = await links.outsideHostname?.();
  const outside =
    outsideHostname && personId
      ? or(
          and(
            isNotNull(persons.passwordHash),
            (await links.signInMail?.(tx)) ? undefined : isNotNull(persons.totpSecret),
          ),
          exists(
            tx
              .select({ id: webauthnCredentials.id })
              .from(webauthnCredentials)
              .where(
                and(
                  eq(webauthnCredentials.personId, personId),
                  eq(webauthnCredentials.outsideAddress, outsideHostname),
                ),
              ),
          ),
        )
      : undefined;
  const people = await tx
    .select({
      id: persons.id,
      ...(outside && { canSignInOutside: outside.mapWith(Boolean) }),
      email: persons.email,
      locale: persons.locale,
    })
    .from(persons)
    .where(
      and(
        personId === undefined ? undefined : eq(persons.id, personId),
        eq(persons.status, "active"),
        isNotNull(persons.email),
        sql`length(trim(${persons.email})) > 0`,
      ),
    );
  return people
    .filter((person) => admitted.has(person.id))
    .map((person) => ({
      personId: person.id,
      ...(person.canSignInOutside && { outsideOrigin: `https://${outsideHostname}` }),
      displayName: admitted.get(person.id)!,
      email: person.email!.trim(),
      ...mailPreference(venueLanguage, person.locale),
    }));
}

function managerRecipient({
  personId,
  email,
  language,
  regionalLocale,
}: ManagerEmailRecipient): ManagerEmailRecipient {
  return { personId, email, language, ...(regionalLocale && { regionalLocale }) };
}

export async function readManagerEmailRecipients(
  tx: Transaction,
  venueLanguage: string,
): Promise<ManagerEmailRecipient[]> {
  return (await readStaffEmailRecipients(tx, venueLanguage, "system.manage")).map(managerRecipient);
}
export async function readManagerEmailRecipient(
  tx: Transaction,
  personId: string,
  venueLanguage: string,
  permission: Permission = "system.manage",
  links: OutsideMail = {},
): Promise<(ManagerEmailRecipient & { localLanguage: OutputLanguage }) | undefined> {
  const [recipient] = await readStaffEmailRecipients(
    tx,
    venueLanguage,
    permission,
    personId,
    links,
  );
  return (
    recipient && {
      ...managerRecipient(recipient),
      ...(recipient.outsideOrigin && { outsideOrigin: recipient.outsideOrigin }),
      localLanguage: recipient.localLanguage,
    }
  );
}

export function mailPreference(
  venueLanguage: string,
  locale: string | null,
): Pick<ManagerEmailRecipient, "language" | "regionalLocale"> & { localLanguage: OutputLanguage } {
  if (locale === "es-ES") return { language: "es", localLanguage: "es" };
  if (locale === "en-GB") return { language: "en", localLanguage: "en" };
  const language = venueLanguage === "es" || venueLanguage === "es-ES" ? "es" : "en";
  const regionalLocale =
    locale === "gl-ES" || locale === "ca-ES" || locale === "ca-ES-valencia"
      ? locale
      : venueLanguage;
  if (regionalLocale === "gl-ES") return { language, localLanguage: regionalLocale };
  return regionalLocale === "ca-ES" || regionalLocale === "ca-ES-valencia"
    ? { language, regionalLocale, localLanguage: regionalLocale }
    : { language, localLanguage: language };
}
