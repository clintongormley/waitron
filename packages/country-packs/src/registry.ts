import { normalizeRecipientCountryCode } from "./recipient-countries.js";
import type {
  CountryPack,
  DatedVatRate,
  FiscalModules,
  GuestBillLabels,
  ReceiptLabels,
  ReceiptLanguageRules,
  RequiredContentLanguageNote,
  RecipientIdentifierResult,
} from "@waitron/country";
import {
  contentLanguageRules,
  findAdministrativeArea,
  receiptLanguageRules,
  resolveCountryLocale,
  resolveCountryDemoIdentity,
  validateRecipientIdentifier,
} from "@waitron/country";
import {
  AppError,
  classifyTimeZone,
  contentLanguageCode,
  FALLBACK_LOCALE,
  isValidTelephone,
  type ContentLanguageRules,
  type ContentLanguagePresentation,
} from "@waitron/shared";
import {
  SPAIN,
  BASQUE_HOLIDAY_NAMES,
  CATALAN_HOLIDAY_NAMES,
  GALICIAN_HOLIDAY_NAMES,
  SPAIN_DOCUMENT_ISSUER_NAMES,
  SPAIN_GUEST_BILL_LABELS,
  SPAIN_RECEIPT_LABELS,
  SPAIN_RECEIPT_SAMPLE_ITEMS,
  SPAIN_RECIPIENT_REGION_NAMES,
  SPAIN_RECIPIENT_IDENTIFIER_POLICY,
  SPAIN_RECIPIENT_IDENTIFIER_LABELS,
} from "@waitron/country-es";
import { UNITED_KINGDOM } from "@waitron/country-gb";

export type { DatedVatRate, FiscalModules, RequiredContentLanguageNote } from "@waitron/country";
export type {
  RecipientIdentifier,
  RecipientIdentifierType,
  RecipientIdentifierResult,
} from "@waitron/country";
export {
  BASQUE_HOLIDAY_NAMES,
  CATALAN_HOLIDAY_NAMES,
  GALICIAN_HOLIDAY_NAMES,
  SPAIN_RECIPIENT_REGION_NAMES as RECIPIENT_REGION_NAMES,
  SPAIN_RECIPIENT_IDENTIFIER_LABELS as RECIPIENT_IDENTIFIER_LABELS,
  SPAIN_RECIPIENT_IDENTIFIER_POLICY as RECIPIENT_IDENTIFIER_POLICY,
};

export function recipientIdentifierResult(input: unknown): RecipientIdentifierResult {
  return validateRecipientIdentifier(input, SPAIN_RECIPIENT_IDENTIFIER_POLICY);
}

/** The sole registry of country implementations installed in this build. */
export const COUNTRY_PACKS: readonly CountryPack[] = [SPAIN, UNITED_KINGDOM];

function contentLanguagePresentation(): ContentLanguagePresentation {
  const names: Record<string, Readonly<Record<string, string>>> = {};
  for (const pack of COUNTRY_PACKS) {
    for (const [tag, labels] of Object.entries(pack.contentLanguageNames ?? {})) {
      names[tag] = { ...names[tag], ...labels };
    }
  }
  return {
    officialLocales: [...new Set(COUNTRY_PACKS.flatMap((pack) => pack.officialLocales ?? []))],
    names,
  };
}

const installedPresentation = contentLanguagePresentation();

export function installedContentLanguagePresentation(): ContentLanguagePresentation {
  return installedPresentation;
}

export function getCountryPack(countryCode: string): CountryPack | undefined {
  const normalized = countryCode.trim().toUpperCase();
  return COUNTRY_PACKS.find((pack) => pack.countryCode === normalized);
}

export function isValidVenueTelephone(value: string, country: string | undefined): boolean {
  if (!isValidTelephone(value)) return false;
  const rule = country === undefined ? undefined : getCountryPack(country)?.telephone;
  if (rule === undefined) return true;

  const internationalDigits = value.replace(/[ ().-]/g, "").match(/^(?:\+|00)([1-9]\d*)/)?.[1];
  if (internationalDigits !== undefined && !internationalDigits.startsWith(rule.callingCode))
    return true;
  return rule.validate(value).valid;
}

/** Packs whose fiscal selection and validators are complete enough for interactive venue creation. */
export const VENUE_SETUP_COUNTRY_PACKS: readonly CountryPack[] = COUNTRY_PACKS.filter(
  ({ availableForVenueSetup }) => availableForVenueSetup,
);

export function getVenueSetupCountryPack(countryCode: string): CountryPack | undefined {
  const normalized = countryCode.trim().toUpperCase();
  return VENUE_SETUP_COUNTRY_PACKS.find((pack) => pack.countryCode === normalized);
}

const supportedJurisdictions = COUNTRY_PACKS.flatMap((pack) =>
  pack.fiscalJurisdictions.flatMap(({ id, supported, modules }) =>
    supported && modules !== undefined
      ? [{ id, modules: Object.freeze({ filing: modules.filing, tax: modules.tax }) }]
      : [],
  ),
);

export const FISCAL_TERRITORIES: readonly string[] = supportedJurisdictions.map(({ id }) => id);

export function findFiscalModules(territory: string): FiscalModules | undefined {
  return supportedJurisdictions.find(({ id }) => id === territory)?.modules;
}

export function chargesTakeawayVat(country: string, territory: string): boolean {
  return (
    getCountryPack(country)?.fiscalJurisdictions.find(({ id }) => id === territory)?.takeawayVat ===
    true
  );
}

export interface AreaVatRates {
  readonly dineIn: readonly DatedVatRate[];
  readonly pickable: readonly string[];
  readonly defaultTakeaway: string;
}

/** The area's VAT rates, or `undefined` when the area is unknown or lacks its dine-in or pickable rates, or its takeaway default. */
export function vatRatesFor(country: string, territory: string): AreaVatRates | undefined {
  const jurisdiction = getCountryPack(country)?.fiscalJurisdictions.find(
    ({ id }) => id === territory,
  );
  if (
    jurisdiction?.dineInVatRates === undefined ||
    jurisdiction.pickableVatRates === undefined ||
    jurisdiction.defaultTakeawayVatRate === undefined
  ) {
    return undefined;
  }
  return {
    dineIn: jurisdiction.dineInVatRates,
    pickable: jurisdiction.pickableVatRates,
    defaultTakeaway: jurisdiction.defaultTakeawayVatRate,
  };
}

export function resolveInstalledCountryLocale<Locale extends string>(
  availableLocales: readonly Locale[],
  input: {
    readonly override?: string | null;
    readonly area?: string | null;
    readonly country?: string | null;
    readonly fallback: Locale;
  },
): Locale {
  const pack = input.country == null ? undefined : getCountryPack(input.country);
  if (pack === undefined) {
    return (
      [input.override, input.fallback].find(
        (candidate): candidate is Locale =>
          candidate !== null &&
          candidate !== undefined &&
          (availableLocales as readonly string[]).includes(candidate),
      ) ??
      availableLocales[0] ??
      input.fallback
    );
  }
  return resolveCountryLocale(pack, availableLocales, {
    override: input.override,
    area: input.area,
    fallback: input.fallback,
  });
}

export interface VenueGeography {
  readonly country?: string | null;
  readonly area?: string | null;
}

export function resolveInstalledDemoIdentity(input: VenueGeography) {
  const pack = packFor(input);
  return pack === undefined ? undefined : resolveCountryDemoIdentity(pack, input.area);
}

function packFor(input: VenueGeography): CountryPack | undefined {
  return input.country == null ? undefined : getCountryPack(input.country);
}

function codes(locales: readonly string[]): string[] {
  return [...new Set(locales.map(contentLanguageCode))];
}

/** The venue's content-language rules from its installed country pack, as language codes. */
export function resolveInstalledContentLanguageRules(input: VenueGeography): ContentLanguageRules {
  const pack = packFor(input);
  if (pack === undefined) return { required: [], official: [] };
  const rules = contentLanguageRules(pack, input.area);
  return {
    required: codes(rules.required),
    official: codes(rules.official),
    ...(rules.foreignLanguageNotice === undefined
      ? {}
      : { foreignLanguageNotice: rules.foreignLanguageNotice }),
  };
}

export function resolveInstalledContentLanguageNote(
  input: VenueGeography,
): RequiredContentLanguageNote | null {
  const pack = packFor(input);
  if (!pack) return null;
  const area = input.area == null ? undefined : findAdministrativeArea(pack, input.area);
  return area?.requiredContentLanguageNote ?? pack.requiredContentLanguageNote ?? null;
}

export interface StartingContentLanguages {
  readonly defaultLanguage: string;
  /** The default first, then the area's required languages, then English. */
  readonly languages: readonly string[];
  readonly required: readonly string[];
}

/** Switched on for every new venue, required nowhere (owner, 2026-10-06;
 * docs/developers/products.md → "Content languages per region"). */
const ENGLISH = "en";

/** The content languages a NEW venue starts with in this area, as language codes. */
export function resolveInstalledStartingContentLanguages(
  input: VenueGeography,
): StartingContentLanguages {
  const pack = packFor(input);
  const rules = pack === undefined ? undefined : contentLanguageRules(pack, input.area);
  const required = rules === undefined ? [] : codes(rules.required);
  const defaultLanguage = contentLanguageCode(
    rules?.defaultContentLocale ?? pack?.defaultLocale ?? FALLBACK_LOCALE,
  );
  return {
    defaultLanguage,
    languages: [...new Set([defaultLanguage, ...required, ENGLISH])],
    required,
  };
}

export const FALLBACK_RECEIPT_LOCALE = SPAIN.defaultLocale;
const FALLBACK_RECEIPT_LABELS: ReceiptLabels =
  SPAIN_RECEIPT_LABELS[SPAIN.defaultLocale as keyof typeof SPAIN_RECEIPT_LABELS];
const FALLBACK_GUEST_BILL_LABELS: GuestBillLabels =
  SPAIN_GUEST_BILL_LABELS[SPAIN.defaultLocale as keyof typeof SPAIN_GUEST_BILL_LABELS];
const FALLBACK_RECEIPT_SAMPLE_ITEMS: readonly string[] =
  SPAIN_RECEIPT_SAMPLE_ITEMS[SPAIN.defaultLocale as keyof typeof SPAIN_RECEIPT_SAMPLE_ITEMS];

/** The receipt languages the venue's installed country pack offers, and the one it fixes, if any. */
export function resolveInstalledReceiptLanguageRules(input: VenueGeography): ReceiptLanguageRules {
  const pack = packFor(input);
  if (pack === undefined) return { choices: [], defaultLocale: FALLBACK_RECEIPT_LOCALE };
  return receiptLanguageRules(pack, input.area);
}

/** The first installed pack's own entry for exactly `locale`, else `fallback`: an inherited name
 * such as `constructor` is no locale. */
function packResource<T>(
  resources: (pack: CountryPack) => Readonly<Record<string, T>> | undefined,
  locale: string,
  fallback: T,
): T {
  for (const pack of COUNTRY_PACKS) {
    const byLocale = resources(pack);
    if (byLocale !== undefined && Object.hasOwn(byLocale, locale)) return byLocale[locale]!;
  }
  return fallback;
}

/** Exact resource lookup; unlabelled locales use Spain's Spanish words. */
export function receiptLabelsFor(locale: string): ReceiptLabels {
  return packResource((pack) => pack.receiptLabels, locale, FALLBACK_RECEIPT_LABELS);
}

/** Exact resource lookup, falling back as `receiptLabelsFor` does. */
export function guestBillLabelsFor(locale: string): GuestBillLabels {
  return packResource((pack) => pack.guestBillLabels, locale, FALLBACK_GUEST_BILL_LABELS);
}

/** Exact resource lookup, falling back as `receiptLabelsFor` does. */
export function receiptSampleItemsFor(locale: string): readonly string[] {
  return packResource((pack) => pack.receiptSampleItems, locale, FALLBACK_RECEIPT_SAMPLE_ITEMS);
}

function regionNameFor(code: string, locale: string): string | undefined {
  try {
    const language = new Intl.Locale(locale).language;
    const stored = SPAIN_RECIPIENT_REGION_NAMES[language]?.[code];
    return stored ?? new Intl.DisplayNames([locale], { type: "region", fallback: "none" }).of(code);
  } catch {
    return undefined;
  }
}

export function countryNameFor(countryCode: string, locale: string): string {
  const code = normalizeRecipientCountryCode(countryCode);
  if (code === undefined) return countryCode;
  const pack = getCountryPack(code);
  return (
    pack?.countryNames?.[locale] ??
    regionNameFor(code, locale) ??
    pack?.countryNames?.["en-GB"] ??
    regionNameFor(code, "en-GB") ??
    code
  );
}

export function documentCountryNameFor(countryCode: string, locale: string): string {
  if (!Object.hasOwn(SPAIN_DOCUMENT_ISSUER_NAMES.en, countryCode)) {
    return countryNameFor(countryCode, locale);
  }
  const names =
    languageOf(locale) === "es" ? SPAIN_DOCUMENT_ISSUER_NAMES.es : SPAIN_DOCUMENT_ISSUER_NAMES.en;
  return names[countryCode]!;
}

function languageOf(locale: string): string | undefined {
  try {
    return new Intl.Locale(locale).language;
  } catch {
    return undefined;
  }
}

export function receiptCountryNameFor(countryCode: string, locale: string): string {
  const receiptLocale = COUNTRY_PACKS.some(
    (pack) => pack.receiptLabels !== undefined && Object.hasOwn(pack.receiptLabels, locale),
  )
    ? locale
    : FALLBACK_RECEIPT_LOCALE;
  return countryNameFor(countryCode, receiptLocale);
}

export function requireCountryTimeZone(country: string, value: unknown): string {
  const saved = classifyTimeZone(value);
  if (saved.kind !== "valid") {
    throw new AppError("venue.time_zone_invalid", { reason: saved.kind });
  }
  const pack = getCountryPack(country);
  if (
    pack === undefined ||
    !pack.timeZones.some((zone) => {
      const allowed = classifyTimeZone(zone);
      return allowed.kind === "valid" && allowed.timeZone === saved.timeZone;
    })
  ) {
    throw new AppError("venue.time_zone_invalid", { reason: "country" });
  }
  return saved.timeZone;
}
