import { requireCountryTimeZone } from "@waitron/country-packs";
import { AppError, assertSupportedLocale, type StarterStaffLanguage } from "@waitron/shared";
import { resolveInstalledStarterLanguages, starterName } from "@waitron/country-packs";
import {
  DEFAULT_DEVICE_PROFILES,
  type CapabilityFlag,
  type FormFactor,
  type StarterProfile,
} from "@waitron/layouts";
import type { WaitronModule } from "@waitron/module";
import { resolveFiscalModules } from "./fiscal-modules.js";
import { DEFAULT_SERIES_CODES } from "./default-series-codes.js";
import {
  STARTER_PROFILE_NAMES,
  STARTER_STATION_NAMES,
  STARTER_JOB_ROLE_NAMES,
} from "./starter-content.js";
import "@waitron/fiscal"; // side-effect: registers fiscal.regime_not_implemented on ErrorParams
import "./errors.js"; // side-effect: registers provisioning.invalid_locales on ErrorParams

/** The node designated by a mirror bundle. */
export interface AdoptResult {
  nodeId: string;
}

export interface VenueRequest {
  country: string;
  taxId: string;
  legalName: string;
  taxpayerDomicile?: string | null;
  name: string;
  fiscalTerritory: string;
  invoiceLocales: string[];
  staffLanguage?: StarterStaffLanguage;
  addressLine1: string;
  addressLine2: string | null;
  postalCode: string;
  city: string;
  province: string;
  timeZone: string;
  dayCutover: string; // "HH:MM" or "HH:MM:00"
  seriesCode: string;
  fullSeriesCode?: string;
  correctiveSeriesCode: string;
  fullCorrectiveSeriesCode?: string;
  /** The initial admin. Both secrets arrive already hashed (`hashPin` / `hashPassword`), so no
   * plaintext secret enters the plan. */
  admin: {
    displayName: string;
    pinHash: string;
    passwordHash: string;
    email: string;
    firstNames?: string | null;
    lastNames?: string | null;
    /** The person's own UI language. Null or absent leaves them on the venue default. Not
     * `invoiceLocales`. */
    locale?: string | null;
  };
}

export const VENUE_FIELDS = [
  "name",
  "fiscalTerritory",
  "invoiceLocales",
  "addressLine1",
  "addressLine2",
  "postalCode",
  "city",
  "province",
  "timeZone",
  "dayCutover",
] as const satisfies readonly (keyof VenueRequest)[];

export type VenueAction =
  | {
      kind: "ensure-taxpayer";
      country: string;
      taxId: string;
      legalName: string;
      taxpayerDomicile?: string | null;
    }
  | {
      kind: "seed-admin";
      jobRoleName: string;
      displayName: string;
      // Not optional here, unlike on the request: the planner resolves "not given" to `null`, the
      // value the columns' `is null or length > 0` checks accept.
      firstNames: string | null;
      lastNames: string | null;
      locale: string | null;
      pinHash: string;
      passwordHash: string;
      email: string;
    }
  | {
      kind: "create-venue";
      name: string;
      fiscalTerritory: string;
      invoiceLocales: string[];
      addressLine1: string;
      addressLine2: string | null;
      postalCode: string;
      city: string;
      province: string;
      timeZone: string;
      dayCutover: string;
      stationName: string;
      staffLanguage: StarterStaffLanguage;
    }
  | {
      // Needs seed-admin first: the profiles are authored under the admin's management session.
      kind: "seed-device-profiles";
      profiles: {
        name: string;
        formFactor: FormFactor;
        starter: StarterProfile | null;
        capabilities: CapabilityFlag[];
        inactivityTimeoutSeconds: number | null;
      }[];
    }
  | { kind: "create-node"; name: string; filingModule: string; taxModule: string }
  | {
      kind: "create-series";
      code: string;
      purpose: "standard" | "full" | "corrective" | "full_corrective";
    }
  /** Runs `modules[module].provisioning.seed` inside the venue transaction, after every core row.
   * `summary` is the seed's own one-line description, so the plan summary reads without the list. */
  | { kind: "seed-module"; module: string; summary: string; staffLanguage?: StarterStaffLanguage };

/** The default kitchen station's English name; `src/starter-content.ts` holds its others. */
export const DEFAULT_STATION_NAME = "Kitchen";

/** Keep the two accepted spellings equal when an existing venue is provisioned again. */
export function normalizeDayCutover(value: string): string {
  if (!/^([01]\d|2[0-3]):[0-5]\d(?::00)?$/.test(value)) {
    throw new AppError("venue.detail_invalid", { field: "dayCutover", reason: "cutover" });
  }
  return value.length === 5 ? `${value}:00` : value;
}

/**
 * Pure: request → the flat action list applyVenue runs, or a throw.
 *
 * No ids are in the actions: they are generated at apply time and threaded by order.
 */
export function planVenue(request: VenueRequest, modules: readonly WaitronModule[]): VenueAction[] {
  // Canonicalized here, for every caller, because `assertNoForeignTaxpayer` compares the stored
  // `taxpayer (country, tax_id)` byte-for-byte: a raw `es`/`ES` or stray surrounding space would
  // refuse a same-venue retry as a foreign taxpayer. Internal whitespace is deliberately left
  // alone: a tax id's inner content is not ours to alter.
  const country = request.country.trim().toUpperCase();
  const taxId = request.taxId.trim().toUpperCase();
  const locales = request.invoiceLocales;
  const dayCutover = normalizeDayCutover(request.dayCutover);
  if (locales.length < 1 || locales.length > 2) {
    throw new AppError("provisioning.invalid_locales", { count: locales.length });
  }
  // One code per purpose: applyVenue treats a repeated (node, code) as an existing row.
  const seriesCodes = [
    { code: request.seriesCode, field: "seriesCode" },
    {
      code: request.fullSeriesCode ?? DEFAULT_SERIES_CODES.fullSeriesCode,
      field: "fullSeriesCode",
    },
    { code: request.correctiveSeriesCode, field: "correctiveSeriesCode" },
    {
      code: request.fullCorrectiveSeriesCode ?? DEFAULT_SERIES_CODES.fullCorrectiveSeriesCode,
      field: "fullCorrectiveSeriesCode",
    },
  ];
  const repeated = seriesCodes.find((entry, index) =>
    seriesCodes.slice(0, index).some((prior) => prior.code === entry.code),
  );
  if (repeated !== undefined) {
    throw new AppError("provisioning.duplicate_series_code", repeated);
  }
  const fiscal = resolveFiscalModules(request.fiscalTerritory); // throws for unimplemented
  // The territory must belong to the taxpayer's country: applyVenue writes tax_id into
  // `verifactu_identities.nif` (a Spanish-NIF field), so `country=PT` + `ES-common` would file under a
  // non-NIF identity, a mis-filing that a hash-chained record cannot take back. Checked after
  // resolveFiscalModules so an unimplemented territory fails first with the more specific code.
  if (!request.fiscalTerritory.toUpperCase().startsWith(`${country}-`)) {
    throw new AppError("provisioning.territory_country_mismatch", {
      country,
      fiscalTerritory: request.fiscalTerritory,
    });
  }
  const timeZone = requireCountryTimeZone(country, request.timeZone);
  // `persons.locale` only refuses an empty string, so a code the apps have no menu for would
  // be stored. `setPersonLocale` refuses one too.
  const adminLocale =
    request.admin.locale == null ? null : assertSupportedLocale(request.admin.locale);

  const { staffLanguage } = resolveInstalledStarterLanguages({
    country,
    area: request.province,
    receiptLocale: locales[0],
    staffLanguage: request.staffLanguage,
  });

  return [
    {
      kind: "ensure-taxpayer",
      country,
      taxId,
      legalName: request.legalName,
      taxpayerDomicile: request.taxpayerDomicile ?? null,
    },
    {
      kind: "seed-admin",
      jobRoleName: starterName(STARTER_JOB_ROLE_NAMES, "Team", staffLanguage),
      displayName: request.admin.displayName,
      firstNames: request.admin.firstNames ?? null,
      lastNames: request.admin.lastNames ?? null,
      locale: adminLocale,
      pinHash: request.admin.pinHash,
      passwordHash: request.admin.passwordHash,
      email: request.admin.email,
    },
    {
      kind: "seed-device-profiles",
      profiles: DEFAULT_DEVICE_PROFILES.map((profile) => ({
        name: starterName(STARTER_PROFILE_NAMES, profile.name, staffLanguage),
        formFactor: profile.formFactor,
        starter: profile.starter ?? null,
        capabilities: profile.capabilities,
        inactivityTimeoutSeconds: profile.inactivityTimeoutSeconds ?? null,
      })),
    },
    {
      kind: "create-venue",
      name: request.name,
      fiscalTerritory: request.fiscalTerritory,
      invoiceLocales: locales,
      addressLine1: request.addressLine1,
      addressLine2: request.addressLine2,
      postalCode: request.postalCode,
      city: request.city,
      province: request.province,
      timeZone,
      dayCutover,
      stationName: starterName(STARTER_STATION_NAMES, DEFAULT_STATION_NAME, staffLanguage),
      staffLanguage,
    },
    {
      kind: "create-node",
      name: request.name,
      filingModule: fiscal.filing,
      taxModule: fiscal.tax,
    },
    { kind: "create-series", code: request.seriesCode, purpose: "standard" },
    {
      kind: "create-series",
      code: request.fullSeriesCode ?? DEFAULT_SERIES_CODES.fullSeriesCode,
      purpose: "full",
    },
    { kind: "create-series", code: request.correctiveSeriesCode, purpose: "corrective" },
    {
      kind: "create-series",
      code: request.fullCorrectiveSeriesCode ?? DEFAULT_SERIES_CODES.fullCorrectiveSeriesCode,
      purpose: "full_corrective",
    },
    // Module seeds run LAST, once every core row exists.
    ...modules.flatMap((m) =>
      m.provisioning?.seed === undefined
        ? []
        : [
            {
              kind: "seed-module",
              module: m.name,
              summary: m.provisioning.seed.summary,
              ...(request.staffLanguage === undefined
                ? {}
                : { staffLanguage: request.staffLanguage }),
            } as const,
          ],
    ),
  ];
}

/** One action as a line an operator can check in the plan summary. */
export function describeVenueAction(action: VenueAction): string {
  switch (action.kind) {
    case "ensure-taxpayer":
      return `ensure taxpayer ${action.country}/${action.taxId} (${action.legalName})`;
    case "seed-admin": {
      // Never a hash: this line is shown to the operator.
      const realName = [action.firstNames, action.lastNames].filter(Boolean).join(" ");
      const details = [realName, action.locale].filter(Boolean).join(", ");
      return details === ""
        ? `seed admin ${action.displayName}`
        : `seed admin ${action.displayName} (${details})`;
    }
    case "seed-device-profiles":
      return `seed device profiles ${action.profiles.map((p) => p.name).join(", ")}`;
    case "create-venue":
      return `create venue ${action.name} in ${action.fiscalTerritory} (${action.invoiceLocales.join(", ")})`;
    case "create-node":
      return `create node ${action.name} filing=${action.filingModule} tax=${action.taxModule}`;
    case "create-series":
      return `create ${action.purpose} series ${action.code}`;
    case "seed-module":
      return `seed module ${action.module}: ${action.summary}`;
  }
}
