import type { ConfigurationBundle } from "../src/configuration-transfer.js";

export function configurationBundle(): ConfigurationBundle {
  return {
    version: 74,
    contentLanguages: null,
    holidayArea: null,
    bankAccount: null,
    settings: {},
    createdAt: "2026-10-16T11:40:00Z",
    sourceOperatorId: "00000000-0000-4000-8000-0000000000ad",
    venue: {
      country: "GB",
      taxId: "123456789",
      legalName: "Synthetic restaurant",
      taxpayerDomicile: null,
      seriesCode: "A",
      fullSeriesCode: "FF",
      correctiveSeriesCode: "R",
      fullCorrectiveSeriesCode: "RF",
      name: "Synthetic source",
      invoiceLocales: ["en-GB"],
      fiscalTerritory: "GB-vat",
      addressLine1: null,
      addressLine2: null,
      postalCode: null,
      city: null,
      province: null,
      timeZone: "Europe/London",
      dayCutover: "06:00:00",
    },
    privacyContact: {
      privacyNoticeUrl: "https://example.com/privacy",
      privacyEmail: "privacy@example.com",
    },
    modules: {},
    tables: {},
    reconnect: [],
  };
}
