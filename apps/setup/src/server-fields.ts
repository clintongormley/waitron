/** Editable fiscal-regime refusal paths, compared with the regime by scripts/setup-wizard-fiscal-fields.test.ts.
 * VENUE_SERVER_FIELDS adds setup API paths for the shell and venue form.
 */

import { formatDayAndMonth, formatWeekday, formatWeekdayDate } from "@waitron/shared";
import { DEFAULT_SERIES_CODES } from "./default-series-codes.js";
import { say, sayWith, type Message } from "./restore-refusal.js";
import type { StringKey } from "./i18n/strings.js";
import { importHoursDay } from "./i18n/strings/shell.js";
import { currentLocale, t } from "./i18n/t.js";

export type ServerFieldKey =
  "taxId" | "legalName" | "taxpayerDomicile" | "staffLanguage" | "dayCutover";

export interface ServerField {
  readonly key: ServerFieldKey;
  /** Translated on each read, so it follows a language switch. */
  readonly message: string;
}

export const SERVER_FIELDS = {
  legalName: {
    key: "legalName",
    get message() {
      return t("server_fields.legal_name");
    },
  },
} as const;

/** The shell and form also handle fields refused by the setup API itself. */
export const VENUE_SERVER_FIELDS: Readonly<Record<string, ServerField | undefined>> = {
  ...SERVER_FIELDS,
  staffLanguage: {
    key: "staffLanguage",
    get message() {
      return t("venue.error.staff_language");
    },
  },
  taxId: {
    key: "taxId",
    get message() {
      return t("server_fields.tax_id");
    },
  },
  taxpayerDomicile: {
    key: "taxpayerDomicile",
    get message() {
      return t("server_fields.taxpayer_domicile");
    },
  },
  dayCutover: {
    key: "dayCutover",
    get message() {
      return t("server_fields.day_cutover");
    },
  },
};

const VENUE_ERROR_MESSAGES: Record<string, StringKey> = {
  "provisioning.territory_country_mismatch": "shell.venue_error.territory_country_mismatch",
  "provisioning.invalid_locales": "shell.venue_error.invalid_locales",
  "fiscal.regime_not_implemented": "shell.venue_error.regime_not_implemented",
};

/**
 * A refusal of the venue details, as the venue form shows it: under a field the form shows when the
 * refusal names one, otherwise above Next. Undefined for a refusal that is not about those details.
 */
export function venueRefusal(error: unknown): { field: string } | { message: Message } | undefined {
  const { code, params } = (error ?? {}) as { code?: unknown; params?: Record<string, unknown> };
  if (typeof code !== "string") return undefined;
  if (code === "setup.import_hours" && params) {
    return {
      message: () => {
        if (typeof params.date === "string") {
          const day = (params.repeats ? formatDayAndMonth : formatWeekdayDate)(
            params.date,
            currentLocale(),
          );
          return sayWith("shell.venue_error.import_hours", {
            day: importHoursDay(day, currentLocale()),
          })();
        }
        const weekday = formatWeekday(
          new Date(Date.UTC(2023, 0, 1 + Number(params.weekday))),
          currentLocale(),
          "long",
        );
        return sayWith("shell.venue_error.import_week", {
          weekday,
          season: String(params.seasonName),
        })();
      },
    };
  }
  const field = typeof params?.field === "string" ? params.field : undefined;
  if (field !== undefined && Object.hasOwn(DEFAULT_SERIES_CODES, field))
    return { message: say("shell.review.request_invalid") };
  const venueData = code.startsWith("provisioning.") || code.startsWith("fiscal.");
  // The same list the venue form marks and explains from, so a path can never route back to a form
  // that has nothing to say about it.
  if (
    (venueData || code === "setup.request_invalid" || code === "venue.detail_invalid") &&
    field !== undefined &&
    Object.hasOwn(VENUE_SERVER_FIELDS, field)
  )
    return { field };
  if (!venueData) return undefined;
  const key = VENUE_ERROR_MESSAGES[code];
  return { message: key === undefined ? sayWith("shell.venue_error.other", { code }) : say(key) };
}
