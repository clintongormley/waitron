import type { CountryWorkRules } from "./work-rules.js";
import type { CountryHolidayCalendar } from "./holidays.js";

export type ValidationFailureReason = "empty" | "format" | "checksum" | "unsupported";

export type ValidationResult<Kind extends string> =
  | { readonly valid: true; readonly normalized: string; readonly kind: Kind }
  | { readonly valid: false; readonly reason: ValidationFailureReason };

export interface ValueValidator<Kind extends string> {
  readonly label?: string;
  validate(value: string): ValidationResult<Kind>;
}

/** A foreign-language requirement the venue is told about, never enforced: Waitron cannot see
 * whether it applies. `text` is keyed by the dashboard's language code and says when it applies. */
export interface ForeignLanguageNotice {
  readonly minimumForeign: number;
  readonly text: Readonly<Record<string, string>>;
}

export interface RequiredContentLanguageNote {
  readonly area: Readonly<Record<string, string>>;
  readonly reason: Readonly<Record<string, string>>;
}

export interface AdministrativeArea {
  readonly code: string;
  readonly name: string;
  readonly aliases?: readonly string[];
  readonly postalPrefixes: readonly string[];
  readonly demo?: { readonly dataSet: string; readonly venueName: string };
  /** Not the content languages a venue here must keep: those are `requiredContentLocales`. */
  readonly defaultLocale?: string;
  readonly timeZone?: string;
  /** Locales Waitron keeps enabled for a venue in this area. */
  readonly requiredContentLocales?: readonly string[];
  readonly requiredContentLanguageNote?: RequiredContentLanguageNote;
  /** A new venue's default content language in this area. */
  readonly defaultContentLocale?: string;
  readonly foreignLanguageNotice?: ForeignLanguageNotice;
  /** The one receipt language the law gives a venue here. `reason` is keyed by the dashboard's
   * language code and says why. */
  readonly fixedReceiptLocale?: FixedReceiptLocale;
}

export interface FixedReceiptLocale {
  readonly locale: string;
  readonly reason: Readonly<Record<string, string>>;
}

export interface FiscalModules {
  readonly filing: string;
  readonly tax: string;
}

/** A rate and the local calendar date (`YYYY-MM-DD`, inclusive) it takes effect; `from: null` is
 * the first entry only. */
export interface DatedVatRate {
  readonly from: string | null;
  readonly rate: string;
}

export interface FiscalJurisdiction {
  readonly id: string;
  readonly areaCodes: readonly string[];
  readonly supported: boolean;
  readonly modules?: FiscalModules;
  /** Food and drink taken away may be charged at a different VAT rate from eaten in. */
  readonly takeawayVat?: true;
  /** The rate for everything eaten or drunk on the premises, oldest first. */
  readonly dineInVatRates?: readonly DatedVatRate[];
  /** The rates a person may choose for a product taken away. */
  readonly pickableVatRates?: readonly string[];
  readonly defaultTakeawayVatRate?: string;
}

/** The fixed words a printed receipt carries, one set per receipt language. */
export const RECEIPT_LABEL_KEYS = [
  "nif",
  "invoice",
  "fullInvoice",
  "netUnitPrice",
  "date",
  "order",
  "base",
  "vat",
  "total",
  "cash",
  "cashTendered",
  "change",
  "card",
  "otherPayment",
  "deferredPayment",
  "paymentMethodHeading",
  "paid",
  "transferInstruction",
  "iban",
  "bankName",
  "tip",
  "fromTip",
  "charged",
  "refund",
  "givenBackInCash",
  "discount",
  "reduction",
  "vatIncluded",
  "reference",
  "duplicate",
  "practice",
  "noRealCharge",
  "phone",
  "simplifiedInvoice",
  "invoiceHeading",
  "correctiveInvoice",
  "correctsInvoice",
  "correctsInvoiceInFull",
  "replacesInvoiceInFull",
  "replacesSimplifiedInvoice",
  "creditsSimplifiedInvoice",
  "rectificationAmount",
  "advanceNoLongerTakenOff",
  "saleDate",
  "customer",
  "unitsColumn",
  "itemColumn",
  "priceColumn",
  "amountColumn",
  "rateColumn",
  "descriptionColumn",
  "quantityColumn",
  "unitPriceExVatColumn",
  "totalExVatColumn",
  "vatColumn",
  "totalWithVatColumn",
  "continuedPage",
  "pricesExcludeVat",
  "taxableBase",
  "taxRateColumn",
  "taxBaseColumn",
  "taxAmountColumn",
  "taxTotalColumn",
  "vatSummaryBaseColumn",
  "vatSummaryAmountColumn",
  "registeredAddress",
  "guest",
  "guests",
  "perPerson",
  "perUnit",
  "takeAway",
  "restaurantService",
  "takeawayGoods",
  "paymentHeading",
  "paymentNotice",
  "paymentEntry",
  "paymentContactless",
  "paymentChip",
  "paymentSwipe",
  "paymentAuthorization",
  "paymentAmount",
  "owed",
  "refundHeading",
  "refundNotice",
  "refundReference",
  "refundAmount",
  "refundTip",
  "refundTotal",
  "paymentOnAccount",
  "paymentOnAccountForBooking",
  "advanceTakenOff",
  "advanceOwnFigures",
  "sampleIssuerName",
  "sampleInvoiceNumber",
  "sampleTableLabel",
  "sampleItemName",
] as const;

export type ReceiptLabels = Readonly<Record<(typeof RECEIPT_LABEL_KEYS)[number], string>>;

/** The fixed words of the bill a waiter turns round for the guest to read, one set per receipt
 * language. `table` holds `{table}`, the table's label; `customOnBill` and `customBill`
 * hold `{amount}`, the bill's total; `customTip` holds `{amount}`, the tip above it. `shareLine` holds
 * `{table}`, `{guest}` of `{guests}` and `{amount}`, the bill's total, in parts set apart by " · ", the
 * bill's a part of its own; `itemsLine`, a guest paying for dishes, is `shareLine` without the
 * guest's part; `customOnShare` and `customShareBill` hold `{amount}`, the guest's share. */
export const GUEST_BILL_LABEL_KEYS = [
  "heading",
  "table",
  "total",
  "handBack",
  "language",
  "leaveTip",
  "noTip",
  "tipHeading",
  "tipDone",
  "back",
  "customAmount",
  "customHeading",
  "customOnBill",
  "customPays",
  "customBill",
  "customTip",
  "customInvalid",
  "customShort",
  "shareHeading",
  "shareLine",
  "itemsLine",
  "customOnShare",
  "customShareBill",
  "customShareShort",
  "failed",
] as const;

export type GuestBillLabels = Readonly<Record<(typeof GUEST_BILL_LABEL_KEYS)[number], string>>;

/** The made-up business a Demo venue in this country is set up as, the same in every seed language.
 * Never for Prepare or Live. */
export interface CountryDemoIdentity {
  readonly legalName: string;
  readonly taxId: string;
  readonly venueName: string;
  readonly departmentTradingNames: { readonly restaurant: string; readonly deli: string };
  /** The id of the server-side demo data set (menus, floor, staff) the seed writes; absent, the
   * demo seeds the fallback set with English as its default. */
  readonly dataSet?: string;
}

type WorkRuleText = {
  en: string;
  es: string;
  "ca-ES": string;
  "gl-ES": string;
  "eu-ES": string;
  "ca-ES-valencia"?: string;
};

export interface CountryPack {
  readonly additionalYearLabel?: WorkRuleText;
  readonly holidayPayWarning?: { note: WorkRuleText; summary: WorkRuleText };
  readonly work?: CountryWorkRules;
  readonly countryCode: string;
  readonly defaultLocale: string;
  readonly defaultTimeZone: string;
  readonly timeZones: readonly string[];
  readonly invoiceLocales: readonly string[];
  /** Resource locales can include display translations beyond the offered invoice locales. */
  readonly receiptLabels?: Readonly<Record<string, ReceiptLabels>>;
  readonly guestBillLabels?: Readonly<Record<string, GuestBillLabels>>;
  /** Dish names a sample receipt adds, per receipt language, using between them every accented letter the language writes. */
  readonly receiptSampleItems?: Readonly<Record<string, readonly string[]>>;
  readonly officialLocales?: readonly string[];
  readonly contentLanguageNames?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly requiredContentLocales?: readonly string[];
  readonly requiredContentLanguageNote?: RequiredContentLanguageNote;
  readonly moduleIds: readonly string[];
  readonly starterCourses?: readonly {
    readonly name: string;
    readonly heldUntilFired: boolean;
    readonly fireAnyTime?: boolean;
    readonly starterKey?: string;
  }[];
  /** Whether this pack has enough validated fiscal behavior to create a venue in the setup wizard. */
  readonly availableForVenueSetup: boolean;
  readonly administrativeAreas: readonly AdministrativeArea[];
  readonly fiscalJurisdictions: readonly FiscalJurisdiction[];
  readonly defaultFiscalJurisdictionId?: string;
  readonly demo?: CountryDemoIdentity;
  /** Completeness of a recipient postal address stored separately from its country code. */
  readonly postalAddress?: { isComplete(address: string): boolean };
  readonly addressSearchIgnoredWords?: readonly string[];
  readonly countryNames?: Readonly<Record<string, string>>;
  readonly taxIdentifier?: ValueValidator<string>;
  readonly postalCode?: ValueValidator<"postal-code">;
  readonly telephone?: ValueValidator<string> & { readonly callingCode: string };
  readonly holidayCalendar?: CountryHolidayCalendar;
}

export interface AddressSuggestion {
  readonly id: string;
  readonly label: string;
  readonly secondaryLabel?: string;
}

export interface ResolvedAddress {
  readonly attribution?: string;
  readonly lines: readonly string[];
  readonly locality: string;
  readonly administrativeAreaCode?: string;
  readonly postalCode: string;
  readonly countryCode: string;
}

/** A browser-facing seam; provider credentials stay behind whichever implementation supplies it. */
export interface AddressAutocompleteProvider {
  suggest(
    input: {
      readonly query: string;
      readonly countryCode: string;
      readonly sessionToken: string;
    },
    signal?: AbortSignal,
  ): Promise<readonly AddressSuggestion[]>;
  resolve(
    input: { readonly suggestionId: string; readonly sessionToken: string },
    signal?: AbortSignal,
  ): Promise<ResolvedAddress>;
}

function comparisonKey(value: string): string {
  return value
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("en")
    .replace(/[^a-z0-9]/g, "");
}

export function findAdministrativeArea(
  pack: CountryPack,
  value: string,
): AdministrativeArea | undefined {
  const key = comparisonKey(value);
  if (key === "") return undefined;
  return pack.administrativeAreas.find((area) =>
    [area.code, area.name, ...(area.aliases ?? [])].some(
      (candidate) => comparisonKey(candidate) === key,
    ),
  );
}

export function findAdministrativeAreaByPostalCode(
  pack: CountryPack,
  postalCode: string,
): AdministrativeArea | undefined {
  const normalized = postalCode.trim();
  let match: { readonly area: AdministrativeArea; readonly prefixLength: number } | undefined;
  for (const area of pack.administrativeAreas) {
    for (const prefix of area.postalPrefixes) {
      if (normalized.startsWith(prefix) && prefix.length > (match?.prefixLength ?? -1)) {
        match = { area, prefixLength: prefix.length };
      }
    }
  }
  return match?.area;
}

/** Always true in a country with no areas. */
export function postalCodeFitsArea(
  pack: CountryPack,
  postalCode: string,
  area: AdministrativeArea | undefined,
): boolean {
  if (pack.administrativeAreas.length === 0) return true;
  return (
    area !== undefined && findAdministrativeAreaByPostalCode(pack, postalCode)?.code === area.code
  );
}

export function resolveAreaTimeZone(
  pack: CountryPack,
  area: AdministrativeArea | undefined,
): string {
  return area?.timeZone ?? pack.defaultTimeZone;
}

export function resolveFiscalJurisdiction(
  pack: CountryPack,
  areaCode: string | null | undefined,
): FiscalJurisdiction | undefined {
  const areaJurisdiction =
    areaCode == null
      ? undefined
      : pack.fiscalJurisdictions.find(({ areaCodes }) => areaCodes.includes(areaCode));
  if (areaJurisdiction !== undefined) return areaJurisdiction;
  return pack.fiscalJurisdictions.find(({ id }) => id === pack.defaultFiscalJurisdictionId);
}

export function resolveCountryLocale<Locale extends string>(
  pack: CountryPack,
  availableLocales: readonly Locale[],
  input: {
    readonly override?: string | null;
    readonly area?: string | null;
    readonly fallback: Locale;
  },
): Locale {
  const area = input.area == null ? undefined : findAdministrativeArea(pack, input.area);
  const candidates = [
    input.override ?? undefined,
    area?.defaultLocale,
    pack.defaultLocale,
    input.fallback,
  ];
  return (
    candidates.find((candidate): candidate is Locale =>
      candidate === undefined ? false : (availableLocales as readonly string[]).includes(candidate),
    ) ??
    availableLocales[0] ??
    input.fallback
  );
}

export interface ContentLocaleRules {
  readonly required: readonly string[];
  readonly official: readonly string[];
  readonly defaultContentLocale?: string;
  readonly foreignLanguageNotice?: ForeignLanguageNotice;
}

export function contentLanguageRules(
  pack: CountryPack,
  areaValue: string | null | undefined,
): ContentLocaleRules {
  const area = areaValue == null ? undefined : findAdministrativeArea(pack, areaValue);
  return {
    required: [
      ...new Set([...(area?.requiredContentLocales ?? []), ...(pack.requiredContentLocales ?? [])]),
    ],
    official: pack.officialLocales ?? [],
    ...(area?.defaultContentLocale === undefined
      ? {}
      : { defaultContentLocale: area.defaultContentLocale }),
    ...(area?.foreignLanguageNotice === undefined
      ? {}
      : { foreignLanguageNotice: area.foreignLanguageNotice }),
  };
}

export interface ReceiptLanguageRules {
  readonly choices: readonly string[];
  readonly defaultLocale: string;
  readonly fixed?: FixedReceiptLocale;
}

export function receiptLanguageRules(
  pack: CountryPack,
  areaValue: string | null | undefined,
): ReceiptLanguageRules {
  const area = areaValue == null ? undefined : findAdministrativeArea(pack, areaValue);
  const fixed = area?.fixedReceiptLocale;
  return {
    choices: pack.invoiceLocales,
    defaultLocale: fixed?.locale ?? pack.defaultLocale,
    ...(fixed === undefined ? {} : { fixed }),
  };
}
