import { tipsPersonalData } from "./personal-data-tips.js";
import "./errors.js";
import { admitsInspector } from "./inspector-admission.js";
import type { Context, Hono } from "hono";
import { eq } from "drizzle-orm";
import { readTaxpayer, readVenue, type Database, type Transaction } from "@waitron/db";
import {
  authorizeManager,
  holds,
  requireFreshManagementSignIn,
  persons,
  resolveManagementSession,
} from "@waitron/identity";
import {
  personalDataParts,
  preparePersonalData,
  type PersonalDataPart,
  type WaitronModule,
} from "@waitron/module";
import { readPrivacyContact } from "@waitron/provisioning";
import { civilDateOf } from "@waitron/reporting";
import { AppError, isUuid, resolveActiveLocale } from "@waitron/shared";
import { createErrorBoundary, requireManagementSession } from "@waitron/server-kit";
import { archiveFileName, zipArchive } from "./download-archive.js";
import { outputLanguage, type OutputLanguage } from "./i18n/output-language.js";
import { resolveLoginLocale } from "./login-locale.js";
import type { Logger } from "./logger.js";
import { actionsPersonalData } from "./personal-data-actions.js";
import { orderActionsPersonalData } from "./personal-data-order-actions.js";
import { serviceActionsPersonalData } from "./personal-data-service-actions.js";
import { staffActionsPersonalData } from "./personal-data-staff-actions.js";
import { workforceDecisionsPersonalData } from "./personal-data-workforce-decisions.js";
import { personalDataReadme } from "./personal-data-readme.js";
import { timeRecordPersonalData } from "./personal-data-time-record.js";
import { knownZone } from "./venue-time-zone.js";

export interface PersonalDataExportDeps {
  db: Database;
  modules: readonly WaitronModule[];
  /** Parts the server adds itself. */
  serverParts: readonly PersonalDataPart[];
  venueLocale: string;
  now?: () => Date;
}
export function personalDataServerParts(
  modules: readonly WaitronModule[],
  db: Database,
): PersonalDataPart[] {
  return [
    ...timeRecordPersonalData(modules),
    ...actionsPersonalData(db),
    ...serviceActionsPersonalData(db),
    ...orderActionsPersonalData(modules, db),
    ...staffActionsPersonalData(db),
    ...workforceDecisionsPersonalData(modules, db),
    ...tipsPersonalData(modules, db),
  ];
}

export type PersonalDataAuthorize = (
  tx: Transaction,
) => Promise<{ personId: string; label: string; language: OutputLanguage; includePay: boolean }>;

export const withPersonalDataErrors = createErrorBoundary(
  {
    "management_session.required": 401,
    "management_session.expired": 401,
    "person.suspended": 403,
    "authorization.not_permitted": 403,
    "person.not_found": 404,
    "invoice_customer.not_found": 404,
    "customer_copy.nobody_named": 409,
    "node.read_only": 403,
    "module.config_invalid": 500,
  },
  "personal_data.failed",
);

export async function venuePlace(tx: Transaction) {
  return { timeZone: knownZone((await readVenue(tx)).timeZone) };
}

/** Does not catch: wrap the call in `withPersonalDataErrors`. */
export async function sendPersonalData(
  c: Context,
  deps: PersonalDataExportDeps,
  authorize: PersonalDataAuthorize,
): Promise<Response> {
  const at = (deps.now ?? (() => new Date()))();
  const parts = [...personalDataParts(deps.modules), ...deps.serverParts];
  // Write-lock turns, not `withTransaction`: its closing change-log drain is a write a full disk
  // refuses even though this route changes nothing. A stated exception to one `withTransaction` per
  // route.
  const tx = deps.db;
  const snapshot = await deps.db.withWriteLock(async () => {
    const who = await authorize(tx);
    const place = await venuePlace(tx);
    const taxpayer = await readTaxpayer(tx);
    const privacyNoticeUrl = (await readPrivacyContact(tx))?.privacyNoticeUrl ?? null;
    const build = await preparePersonalData(tx, parts, {
      personId: who.personId,
      includePay: who.includePay,
      language: who.language,
      at,
      ...place,
    });
    return { who, place, taxpayer, privacyNoticeUrl, build };
  });
  // Building outlives the snapshot turn, so authority is checked again before any bytes go.
  const files = await snapshot.build();
  await deps.db.withWriteLock(async () => {
    const again = await authorize(tx);
    if (snapshot.who.includePay && !again.includePay)
      throw new AppError("authorization.not_permitted", { permission: "staff_pay.manage" });
    if (again.personId !== snapshot.who.personId)
      throw new Error("personal-data authorisation named a different person after building");
  });
  const readme = personalDataReadme({
    language: snapshot.who.language,
    payOmitted: !snapshot.who.includePay,
    venue: snapshot.taxpayer?.legalName ?? null,
    person: snapshot.who.label,
    date: civilDateOf(at, snapshot.place.timeZone),
    ...(snapshot.privacyNoticeUrl === null ? {} : { privacyNoticeUrl: snapshot.privacyNoticeUrl }),
    files: files.map((f) => f.name),
  });
  const body = zipArchive([{ name: "README.txt", content: readme }, ...files], at);
  c.header("Content-Type", "application/zip");
  c.header(
    "Content-Disposition",
    `attachment; filename="${archiveFileName(snapshot.who.label, at, snapshot.place.timeZone)}"`,
  );
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  return c.body(body);
}

export function mountPersonalDataExportApi(
  app: Hono,
  deps: PersonalDataExportDeps,
  log: Logger,
): void {
  app.get("/management-api/me/personal-data/export", admitsInspector, (c) =>
    withPersonalDataErrors(c, log, () => {
      const token = requireManagementSession(c);
      const hasQuery = new URL(c.req.url).search !== "";
      const browserLocale = resolveLoginLocale(c.req.header("Accept-Language"), deps.venueLocale);
      return sendPersonalData(c, deps, async (tx) => {
        const viewer = await resolveManagementSession(tx, token, { touch: false });
        if (hasQuery) throw new AppError("management.request_invalid", { field: "query" });
        // The rule the dashboard uses to pick its own language, so the README matches the screen.
        const locale = resolveActiveLocale(viewer.locale, browserLocale);
        return {
          personId: viewer.personId,
          label: viewer.displayName,
          includePay: true,
          language: outputLanguage(locale),
        };
      });
    }),
  );

  app.get("/management-api/staff/:id/personal-data/export", (c) =>
    withPersonalDataErrors(c, log, () => {
      const token = requireManagementSession(c);
      const hasQuery = new URL(c.req.url).search !== "";
      const id = c.req.param("id");
      return sendPersonalData(c, deps, async (tx) => {
        // Permission before the id: a caller without it gets one answer for any id, real or not.
        const { authority, authorizedBy } = await authorizeManager(tx, {
          managementSessionId: token,
          permission: "personal_data.export",
          touch: false,
        });
        await requireFreshManagementSignIn(tx, token);
        if (hasQuery) throw new AppError("management.request_invalid", { field: "query" });
        if (!isUuid(id)) throw new AppError("person.not_found", { personId: id });
        const [target] = await tx
          .select({ id: persons.id, displayName: persons.displayName, locale: persons.locale })
          .from(persons)
          .where(eq(persons.id, id));
        if (target === undefined) throw new AppError("person.not_found", { personId: id });
        // The target's language, not the admin's browser: the README is addressed to them.
        const locale = resolveActiveLocale(target.locale, deps.venueLocale);
        return {
          includePay: authorizedBy === target.id || holds(authority, "staff_pay.manage"),
          personId: target.id,
          label: target.displayName,
          language: outputLanguage(locale),
        };
      });
    }),
  );
}
