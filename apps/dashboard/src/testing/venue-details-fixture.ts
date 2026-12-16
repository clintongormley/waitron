import { classifySavedTimeZone } from "@waitron/shared";
import type { VenueDetailsModel, VenueDetailValues } from "../api/venue-api.js";

export function venueDetailsFixture(details: Partial<VenueDetailValues> = {}): VenueDetailsModel {
  const timeZone = details.timeZone ?? "Europe/Madrid";
  return {
    businessDayClock: {
      clock: {
        timeZone,
        dayCutover: details.dayCutover ?? "06:00",
        cutoverChanges: [],
      },
      revision: 0,
      currentBusinessDay: classifySavedTimeZone(timeZone).kind === "valid" ? "2026-10-06" : null,
      pending: null,
    },
    details: {
      name: "Venue",
      addressLine1: "Calle Mayor 1",
      addressLine2: null,
      postalCode: "28001",
      city: "Madrid",
      province: "Madrid",
      timeZone: "Europe/Madrid",
      dayCutover: "06:00",
      ...details,
    },
    issuer: { country: "ES", legalName: "Issuer SL", taxId: "B12345678" },
    taxpayerDomicile: "Calle Fiscal 8, 28013 Madrid",
    bankAccount: null,
    hasSales: false,
    policy: {
      name: { decision: "allow_with_warning", reasons: ["current_details_only"] },
      addressLine1: { decision: "allow", reasons: [] },
      addressLine2: { decision: "allow", reasons: [] },
      postalCode:
        details.province === null
          ? { decision: "refuse", reasons: ["geography_context"] }
          : { decision: "allow_with_warning", reasons: ["current_details_only"] },
      city: { decision: "allow_with_warning", reasons: ["holiday_geography"] },
      province: { decision: "refuse", reasons: ["geography_context"] },
      timeZone: { decision: "refuse", reasons: ["geography_context"] },
      dayCutover: { decision: "allow_with_warning", reasons: ["clock_effects"] },
    },
  };
}
