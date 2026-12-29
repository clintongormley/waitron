import type { Hono } from "hono";
import { eq, sql, isNull } from "drizzle-orm";
import {
  checkedContentLanguages,
  contentLanguagesOr,
  readMenuSettings,
  readVenueVatRates,
  saveMenuDefaultTakeawayVatRate,
  savedContentLanguagesIn,
} from "@waitron/menu";
import {
  readVenueSettings,
  readTaxpayer,
  venueCredentials,
  saveVenueFields,
  taxpayer,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import type { ReceiptLanguageRules, RequiredContentLanguageNote } from "@waitron/country";
import { getCountryPack } from "@waitron/country-packs";
import type { FiscalContribution } from "@waitron/fiscal";
import { authorizeManager, requireFreshManagementSignIn } from "@waitron/identity";
import {
  changeTaxpayerDomicile,
  readPrivacyContact,
  readBankAccount,
  renameTaxpayer,
  saveBankAccount,
  savePrivacyContact,
} from "@waitron/provisioning";
import {
  AppError,
  type NodeId,
  FALLBACK_LOCALE,
  hasCode,
  isAppError,
  normalizeIban,
  offeredReceiptLanguages,
  sameContentLanguages,
  timeZoneOffsetMinutes,
  type ContentLanguageRules,
  type ContentLanguages,
} from "@waitron/shared";
import { createErrorBoundary, readJsonBody, requireManagementSession } from "@waitron/server-kit";
import { queueBankAccountChangedMail } from "./bank-account-mail.js";
import { KITCHEN_TICKET_WORDS } from "./i18n/kitchen-ticket.js";
import { configuredKitchenLanguage } from "./kitchen-language.js";
import type { Logger } from "./logger.js";
import { VENUE_SERVICE } from "./modules.js";
import { readVenueReceiptLanguageRules } from "./venue-locale.js";
import {
  normalizeVenueText,
  readOnlyVenueFields,
  readVenueDetails,
  writeVenueDetails,
} from "./venue-details.js";
import { previewBusinessDayStart, writeBusinessDayStart } from "./business-day-start.js";
import { registeredAddressRefusal } from "./registered-address-check.js";
import { privacyContactRequest } from "./venue-privacy.js";
import type { BackupDeadlines, VenueDefaults, VenueDetailWrite } from "./venue-detail-types.js";
import { mountAddressLookupApi, type AddressLookupAccess } from "./address-lookup-api.js";
import { deleteCredential } from "@waitron/credentials";
import { cardReaders } from "@waitron/payments";
import type { PaymentsApiDeps } from "./payments-api-deps.js";
import "./errors.js";

const run = createErrorBoundary(
  {
    "venue.time_zone_not_ready": 409,
    "venue.not_found": 409,
    "management_session.required": 401,
    "management_session.expired": 401,
    "person.suspended": 403,
    "authorization.not_permitted": 403,
    "management.request_invalid": 400,
    "product.invalid": 400,
    "receipt.language_fixed": 400,
    "receipt.language_orders_open": 409,
    "venue.business_day_invalid": 400,
    "venue.business_day_changed": 409,
    "venue.business_day_locked": 409,
    "venue.business_day_hours_conflict": 409,
    "venue.detail_invalid": 400,
    "venue.detail_read_only": 400,
    "venue.detail_locked": 409,
    "payment.provider_in_use": 409,
    "sif.identity_change_waiting": 409,
    "venue.detail_changed": 409,
  },
  "management.failed",
);

/**
 * The open orders holding a line. The till can still split or move such a line, and the line
 * triggers refuse a copy or a move of text keyed under a language the venue no longer has.
 */
async function ordersBlockingReceiptLanguage(tx: Transaction): Promise<number> {
  const { rows } = await tx.execute<{ count: number }>(sql`
    select cast(count(*) as int) as count
    from working_orders wo
    where wo.status = 'open'
      and exists (select 1 from working_order_lines l where l.working_order_id = wo.id)`);
  return rows[0]!.count;
}

async function receiptLanguageChanges(
  tx: Transaction,
  stored: string[],
  rules: ReceiptLanguageRules,
  language: string,
): Promise<boolean> {
  if (!rules.choices.includes(language)) {
    throw new AppError("management.request_invalid", { field: "receiptLanguage" });
  }
  if (rules.fixed !== undefined && language !== rules.fixed.locale) {
    throw new AppError("receipt.language_fixed", {
      field: "receiptLanguage",
      language: rules.fixed.locale,
    });
  }
  if (stored.length === 1 && stored[0] === language) return false;
  const count = await ordersBlockingReceiptLanguage(tx);
  if (count > 0) {
    throw new AppError("receipt.language_orders_open", { field: "receiptLanguage", count });
  }
  return true;
}

function objectIn(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function contentLanguageRequest(input: unknown): ContentLanguages {
  const { defaultLanguage, languages } = objectIn(input);
  if (
    typeof defaultLanguage !== "string" ||
    !Array.isArray(languages) ||
    !languages.every((language): language is string => typeof language === "string")
  )
    throw new AppError("management.request_invalid", { field: "languages" });
  return { defaultLanguage, languages };
}

async function readVenueDefaults(tx: Transaction): Promise<VenueDefaults> {
  const rates = await readVenueVatRates(tx);
  const { defaultTakeawayVatRate } = await readMenuSettings(tx, rates);
  return {
    defaultTakeawayVatRate,
    takeawayVat: await VENUE_SERVICE.venueChargesTakeawayVat(tx),
    vatRates: [...rates.pickable],
  };
}

function venueDefaultTakeawayRate(input: unknown): unknown {
  const body = objectIn(input);
  if (Object.keys(body).length !== 1 || !("defaultTakeawayVatRate" in body))
    throw new AppError("management.request_invalid", { field: "body" });
  return body.defaultTakeawayVatRate;
}

interface StoredTaxpayerFields {
  legalName: string;
  taxpayerDomicile: string | null;
}

/** The new value of one taxpayer field and the value the page showed, both normalised. */
function taxpayerFieldRequest(
  body: unknown,
  field: keyof StoredTaxpayerFields | "taxId",
): { value: string; expected: string } {
  const invalid = (name: string, reason: string) =>
    new AppError("venue.detail_invalid", { field: name, reason });
  if (typeof body !== "object" || body === null || Array.isArray(body))
    throw invalid("body", "type");
  for (const key of Object.keys(body))
    if (key !== field && readOnlyVenueFields.has(key))
      throw new AppError("venue.detail_read_only", { field: key });
  if (Object.keys(body).some((key) => key !== field && key !== "expected"))
    throw invalid("body", "unknown_field");
  const { [field]: value, expected } = body as Record<string, unknown>;
  if (typeof value !== "string") throw invalid(field, "type");
  if (typeof expected !== "string") throw invalid("expected", "type");
  return { value: normalizeVenueText(value), expected: normalizeVenueText(expected) };
}

interface BankAccountRequest {
  iban: string;
  bankName: string;
  expected: { iban: string; bankName: string };
}

/** The bank-account body, refused as `taxpayerFieldRequest` refuses a taxpayer field's. */
function bankAccountRequest(body: unknown): BankAccountRequest {
  const invalid = (name: string, reason: string) =>
    new AppError("venue.detail_invalid", { field: name, reason });
  const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);
  if (!isObject(body)) throw invalid("body", "type");
  for (const key of Object.keys(body))
    if (readOnlyVenueFields.has(key)) throw new AppError("venue.detail_read_only", { field: key });
  const fields = ["iban", "bankName"];
  if (Object.keys(body).some((key) => !fields.includes(key) && key !== "expected"))
    throw invalid("body", "unknown_field");
  for (const field of fields) if (typeof body[field] !== "string") throw invalid(field, "type");
  const { expected } = body;
  if (!isObject(expected)) throw invalid("expected", "type");
  if (Object.keys(expected).some((key) => !fields.includes(key)))
    throw invalid("expected", "unknown_field");
  if (typeof expected.iban !== "string" || typeof expected.bankName !== "string")
    throw invalid("expected", "type");
  return {
    iban: body.iban as string,
    bankName: body.bankName as string,
    expected: {
      iban: normalizeIban(expected.iban),
      bankName: normalizeVenueText(expected.bankName),
    },
  };
}

function withTaxpayer<T>(contact: T | null): T {
  if (contact === null) throw new AppError("venue.not_found", {});
  return contact;
}

export function mountVenueSettingsApi(
  app: Hono,
  deps: {
    db: Database;
    fiscal: FiscalContribution;
    taxIdChange?: Pick<PaymentsApiDeps, "providers" | "pool"> & {
      nodeId: NodeId;
      readClock: () => Promise<boolean>;
      busy: () => boolean;
      alone: (tx: Transaction) => Promise<boolean>;
    };
    addressLookup?: AddressLookupAccess;
    now?: () => Date;
    readBackupDeadlines?: () => BackupDeadlines;
    venueLocale?: string;
    contentLanguageRules?: ContentLanguageRules;
    contentLanguageNote?: RequiredContentLanguageNote | null;
  },
  log: Logger,
): void {
  const gated = <T>(
    sessionId: string,
    fn: (tx: Transaction, personId: string) => Promise<T>,
    permission: "venue.configure" | "venue.view" = "venue.configure",
  ) =>
    withTransaction(deps.db, async (tx) => {
      const { authorizedBy } = await authorizeManager(tx, {
        managementSessionId: sessionId,
        permission,
      });
      return fn(tx, authorizedBy);
    });
  const contentRules = deps.contentLanguageRules ?? { required: [], official: [] };
  const contentFor = (configured: ContentLanguages | undefined) =>
    contentLanguagesOr(configured, deps.venueLocale ?? FALLBACK_LOCALE);
  const languageAnswer = (
    configured: ContentLanguages | undefined,
    language: string,
    rules: ReceiptLanguageRules,
  ) => ({
    content: contentFor(configured),
    contentSaved: configured !== undefined,
    contentRules,
    requiredNote: deps.contentLanguageNote ?? null,
    kitchenLanguage: configuredKitchenLanguage(configured),
    kitchenLanguages: Object.keys(KITCHEN_TICKET_WORDS),
    receiptLanguage: {
      language,
      choices: rules.choices,
      fixed: rules.fixed ?? null,
      copies: offeredReceiptLanguages(
        language,
        rules.choices,
        contentLanguagesOr(configured, language).languages,
      ).slice(1),
    },
  });
  app.get("/management-api/venue-languages", (c) =>
    run(c, log, async () => {
      const answer = await gated(
        requireManagementSession(c),
        async (tx) => {
          const { doc } = await readVenueSettings(tx);
          const rules = await readVenueReceiptLanguageRules(tx, doc);
          return languageAnswer(savedContentLanguagesIn(doc), doc.invoiceLocales[0]!, rules);
        },
        "venue.view",
      );
      return c.json(answer);
    }),
  );
  app.put("/management-api/venue-languages", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = objectIn(await readJsonBody<unknown>(c));
      const answer = await gated(sessionId, async (tx, personId) => {
        const keys = Object.keys(body);
        if (keys.length === 0 || keys.some((key) => key !== "content" && key !== "receiptLanguage"))
          throw new AppError("management.request_invalid", { field: "body" });
        const { doc } = await readVenueSettings(tx);
        const rules = await readVenueReceiptLanguageRules(tx, doc);
        let configured = savedContentLanguagesIn(doc);
        let language = doc.invoiceLocales[0]!;
        let content: ContentLanguages | undefined;
        let invoiceLocales: string[] | undefined;
        if ("content" in body) {
          const request = objectIn(body.content);
          const expected = contentLanguageRequest(request.expected);
          const requested = contentLanguageRequest(request.value);
          if (!sameContentLanguages(contentFor(configured), expected))
            throw new AppError("venue.detail_changed", { field: "languages" });
          content = checkedContentLanguages(requested, contentRules.required);
          configured = content;
        }
        if ("receiptLanguage" in body) {
          const { expected, value } = objectIn(body.receiptLanguage);
          if (typeof expected !== "string" || typeof value !== "string")
            throw new AppError("management.request_invalid", { field: "receiptLanguage" });
          if (expected !== language)
            throw new AppError("venue.detail_changed", { field: "receiptLanguage" });
          if (await receiptLanguageChanges(tx, doc.invoiceLocales, rules, value)) {
            invoiceLocales = [value];
            language = value;
          }
        }
        if (content || invoiceLocales) {
          await saveVenueFields(
            tx,
            {
              ...(content && {
                defaultContentLanguage: content.defaultLanguage,
                contentLanguages: content.languages,
              }),
              ...(invoiceLocales && { invoiceLocales }),
            },
            personId,
          );
        }
        return languageAnswer(configured, language, rules);
      });
      return c.json(answer);
    }),
  );
  if (deps.addressLookup)
    mountAddressLookupApi(
      app,
      "/management-api/address-lookup",
      deps.addressLookup,
      (c) => gated(requireManagementSession(c), async () => {}),
      {
        "management_session.required": 401,
        "management_session.expired": 401,
        "person.suspended": 403,
        "authorization.not_permitted": 403,
      },
      log,
    );
  app.get("/management-api/venue-details", (c) =>
    run(c, log, async () => {
      const model = await gated(
        requireManagementSession(c),
        (tx) => readVenueDetails(tx, (deps.now ?? (() => new Date()))()),
        "venue.view",
      );
      return c.json(model);
    }),
  );
  app.get("/management-api/venue-details/business-day-start/preview", (c) =>
    run(c, log, async () => {
      const query = c.req.query();
      const model = await gated(
        requireManagementSession(c),
        (tx) =>
          previewBusinessDayStart(
            tx,
            {
              ...query,
              expectedClockRevision: /^\d+$/.test(query.expectedClockRevision ?? "")
                ? Number(query.expectedClockRevision)
                : query.expectedClockRevision,
            },
            (deps.now ?? (() => new Date()))(),
          ),
        "venue.view",
      );
      return c.json({
        ...model,
        backupDeadlines: deps.readBackupDeadlines?.() ?? model.backupDeadlines,
      });
    }),
  );
  app.put("/management-api/venue-details/business-day-start", (c) =>
    run(c, log, async () => {
      const session = requireManagementSession(c);
      const body = await readJsonBody<unknown>(c);
      const result = await gated(session, (tx, personId) =>
        writeBusinessDayStart(tx, body, (deps.now ?? (() => new Date()))(), personId),
      );
      return c.json(result);
    }),
  );
  app.patch("/management-api/venue-details", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<unknown>(c);
      const result = await gated(sessionId, (tx, personId) =>
        writeVenueDetails(
          tx,
          body as VenueDetailWrite,
          (deps.now ?? (() => new Date()))(),
          personId,
        ),
      );
      return c.json(result);
    }),
  );
  const taxpayerFieldRoute = <F extends keyof StoredTaxpayerFields>(route: {
    path: string;
    field: F;
    /** The refusal reason for a value this field's own rules refuse, if any; `country` is the
     *  taxpayer's, when there is one. */
    check?: (value: string, country: string | undefined) => string | undefined;
    write: (
      tx: Transaction,
      change: { expected: StoredTaxpayerFields[F] | string; value: string; personId: string },
    ) => Promise<boolean>;
  }) =>
    app.put(route.path, (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const body = await readJsonBody<unknown>(c);
        const result = await gated(sessionId, async (tx, personId) => {
          await requireFreshManagementSignIn(tx, sessionId);
          const { value, expected } = taxpayerFieldRequest(body, route.field);
          const refuse = (reason: string) =>
            new AppError("venue.detail_invalid", { field: route.field, reason });
          if (value === "") throw refuse("required");
          const [row] = await tx
            .select({
              country: taxpayer.country,
              legalName: taxpayer.legalName,
              taxpayerDomicile: taxpayer.taxpayerDomicile,
            })
            .from(taxpayer)
            .where(eq(taxpayer.id, 1));
          const refused = route.check?.(value, row?.country);
          if (refused !== undefined) throw refuse(refused);
          if (row === undefined) throw new AppError("venue.not_found", {});
          const stored: StoredTaxpayerFields[F] = row[route.field];
          const shown = normalizeVenueText(stored ?? "");
          if (value === shown && expected === shown) throw refuse("unchanged");
          // A match after normalising stands for the stored spelling, which the write compares
          // exactly; a page showing nothing sends "", which stands for a stored null.
          const written = await route.write(tx, {
            expected: expected === shown ? stored : expected,
            value,
            personId,
          });
          if (!written) throw new AppError("venue.detail_changed", { field: route.field });
          return { model: await readVenueDetails(tx, (deps.now ?? (() => new Date()))()) };
        });
        return c.json(result);
      }),
    );
  taxpayerFieldRoute({
    path: "/management-api/venue-details/legal-name",
    field: "legalName",
    check: (legalName) => {
      try {
        deps.fiscal.venueFields?.validateLegalName(legalName);
        return undefined;
      } catch (error) {
        if (
          !isAppError(error) ||
          !hasCode(error, "setup.request_invalid") ||
          error.params.field !== "legalName"
        )
          throw error;
        return "fiscal_format";
      }
    },
    write: async (tx, { expected, value, personId }) =>
      (await renameTaxpayer(tx, { expected, legalName: value, personId })).renamed,
  });
  taxpayerFieldRoute({
    path: "/management-api/venue-details/registered-address",
    field: "taxpayerDomicile",
    check: (line, country) => {
      const pack = getCountryPack(country ?? "");
      return pack === undefined ? undefined : registeredAddressRefusal(line, pack);
    },
    write: async (tx, { expected, value, personId }) =>
      (await changeTaxpayerDomicile(tx, { expected, taxpayerDomicile: value, personId })).changed,
  });
  const access = deps.taxIdChange;
  const changeId = deps.fiscal.changePreparationTaxId;
  const taxIdPath = "/management-api/venue-details/tax-id";
  async function paymentState(tx: Transaction) {
    const purposes = new Set(
      (await tx.select({ purpose: venueCredentials.purpose }).from(venueCredentials)).map(
        (row) => row.purpose,
      ),
    );
    const connected = access?.providers.filter((p) => purposes.has(p.credentialPurpose)) ?? [];
    const readers = await tx
      .select({ id: cardReaders.id })
      .from(cardReaders)
      .where(isNull(cardReaders.disabledAt));
    return { connected, readers };
  }
  app.get(taxIdPath, (c) =>
    run(c, log, async () => {
      const result = await gated(requireManagementSession(c), async (tx) => {
        if (!access || !changeId) return { available: false };
        const { connected, readers } = await paymentState(tx);
        return {
          available: true,
          connected: connected.length > 0,
          activeReader: readers.length > 0,
        };
      });
      return c.json(result);
    }),
  );
  app.put(taxIdPath, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<unknown>(c);
      const { operatorId, taxId, expected } = await gated(sessionId, async (tx, operatorId) => {
        await requireFreshManagementSignIn(tx, sessionId);
        const { value, expected } = taxpayerFieldRequest(body, "taxId");
        const current = withTaxpayer(await readTaxpayer(tx));
        if (expected !== current.taxId)
          throw new AppError("venue.detail_changed", { field: "taxId" });
        const checked = getCountryPack(current.country)?.taxIdentifier?.validate(value);
        if (!checked?.valid || checked.normalized === expected)
          throw new AppError("venue.detail_invalid", {
            field: "taxId",
            reason: !value ? "required" : checked?.valid ? "unchanged" : "invalid",
          });
        return { operatorId, taxId: checked.normalized, expected };
      });
      if (!access || !changeId)
        throw new AppError("sif.identity_change_waiting", { reason: "live" });
      const removed: string[] = [];
      await changeId(deps.db, {
        nodeId: access.nodeId,
        operatorId,
        taxId,
        expected,
        readClock: access.readClock,
        check: async (tx) => {
          await authorizeManager(tx, {
            managementSessionId: sessionId,
            permission: "venue.configure",
          });
          await requireFreshManagementSignIn(tx, sessionId);
          if (access.busy()) throw new AppError("sif.identity_change_waiting", { reason: "busy" });
          if (!(await access.alone(tx)))
            throw new AppError("sif.identity_change_waiting", { reason: "spare" });
          const { connected, readers } = await paymentState(tx);
          if (readers.length)
            throw new AppError("payment.provider_in_use", { activeReaders: readers.length });
          if (connected.length)
            await authorizeManager(tx, {
              managementSessionId: sessionId,
              permission: "hardware.manage",
            });
        },
        clearSettings: async (tx) => {
          for (const seat of access.providers) {
            if (
              await deleteCredential(tx, { personId: operatorId, purpose: seat.credentialPurpose })
            )
              removed.push(seat.providerId);
          }
          const account = await readBankAccount(tx);
          if (account)
            await writeBankAccount(tx, operatorId, {
              iban: "",
              bankName: "",
              expected: { iban: account.iban, bankName: account.bankName ?? "" },
            });
        },
      });
      for (const id of removed) access.pool.evict(id);
      return c.json({
        model: await gated(sessionId, (tx) =>
          readVenueDetails(tx, (deps.now ?? (() => new Date()))()),
        ),
      });
    }),
  );
  async function writeBankAccount(tx: Transaction, personId: string, request: BankAccountRequest) {
    const change = await saveBankAccount(tx, { ...request, personId });
    if (!change.saved) throw new AppError("venue.detail_changed", { field: "iban" });
    const now = (deps.now ?? (() => new Date()))();
    const model = await readVenueDetails(tx, now);
    await queueBankAccountChangedMail(tx, {
      editorId: personId,
      at: now.toISOString(),
      offsetMinutes: timeZoneOffsetMinutes(model.details.timeZone, now),
      before: change.before,
      after: change.after,
      activityId: change.activityId!,
      now,
    });
    return { model };
  }
  app.put("/management-api/venue-details/bank-account", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<unknown>(c);
      const result = await gated(sessionId, async (tx, personId) => {
        await requireFreshManagementSignIn(tx, sessionId);
        return writeBankAccount(tx, personId, bankAccountRequest(body));
      });
      return c.json(result);
    }),
  );
  app.get("/management-api/venue-privacy", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      return c.json(
        await gated(
          sessionId,
          async (tx) => withTaxpayer(await readPrivacyContact(tx)),
          "venue.view",
        ),
      );
    }),
  );
  app.put("/management-api/venue-privacy", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<unknown>(c);
      const answer = await gated(sessionId, async (tx, personId) =>
        withTaxpayer(await savePrivacyContact(tx, privacyContactRequest(body), personId)),
      );
      return c.json(answer);
    }),
  );
  app.get("/management-api/venue-defaults", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      return c.json(await gated(sessionId, readVenueDefaults, "venue.view"));
    }),
  );
  app.put("/management-api/venue-defaults", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<unknown>(c);
      const answer = await gated(sessionId, async (tx, personId) => {
        await saveMenuDefaultTakeawayVatRate(tx, venueDefaultTakeawayRate(body), personId);
        return readVenueDefaults(tx);
      });
      return c.json(answer);
    }),
  );
}
