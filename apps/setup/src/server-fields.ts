/** Fiscal-regime refusal paths, compared with the regime by scripts/setup-wizard-fiscal-fields.test.ts.
 * VENUE_SERVER_FIELDS adds setup API paths for the shell and venue form.
 */

import { t } from "./i18n/t.js";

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
  seriesCode: {
    key: "seriesCode",
    get message() {
      return t("server_fields.series_code");
    },
  },
  fullSeriesCode: {
    key: "fullSeriesCode",
    get message() {
      return t("server_fields.series_code");
    },
  },
  correctiveSeriesCode: {
    key: "correctiveSeriesCode",
    get message() {
      return t("server_fields.series_code");
    },
  },
  fullCorrectiveSeriesCode: {
    key: "fullCorrectiveSeriesCode",
    get message() {
      return t("server_fields.series_code");
    },
  },
} as const;

/** The shell and form also handle fields refused by the setup API itself. */
export const VENUE_SERVER_FIELDS: Readonly<Record<string, ServerField | undefined>> = {
  legalName: SERVER_FIELDS.legalName,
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
