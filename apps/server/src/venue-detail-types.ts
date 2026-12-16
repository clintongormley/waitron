import type { BankAccount } from "@waitron/db";
import type { BusinessDayClock } from "@waitron/shared";
export interface VenueDetailValues {
  name: string;
  addressLine1: string | null;
  addressLine2: string | null;
  postalCode: string | null;
  city: string | null;
  province: string | null;
  timeZone: string;
  dayCutover: string;
}
export type VenueDetailField = keyof VenueDetailValues;
export type VenueDetailPatch = Partial<VenueDetailValues>;
export type DetailReason =
  "sales" | "geography_context" | "current_details_only" | "holiday_geography" | "clock_effects";
export interface VenueDetailsModel {
  businessDayClock: BusinessDayClockModel;
  details: VenueDetailValues;
  issuer: { country: string; legalName: string; taxId: string };
  /** The registered address full invoices print; null when setup stored none. */
  taxpayerDomicile: string | null;
  bankAccount: BankAccount | null;
  hasSales: boolean;
  policy: Record<
    VenueDetailField,
    { decision: "allow" | "allow_with_warning" | "refuse"; reasons: DetailReason[] }
  >;
}
export interface VenueDetailWrite {
  changes: VenueDetailPatch;
  expected: VenueDetailValues;
}
export interface VenueDefaults {
  /** The rate a new product's takeaway VAT starts at. */
  defaultTakeawayVatRate: string;
  /** Whether the venue's region charges takeaway VAT at its own rate. */
  takeawayVat: boolean;
  /** The takeaway rates a person may pick. */
  vatRates: string[];
}

export interface BackupDeadlines {
  archive: string | null;
  cloud: string | null;
}

export interface BusinessDayClockModel {
  clock: BusinessDayClock;
  revision: number;
  currentBusinessDay: string | null;
  pending: null | {
    effectiveBusinessDay: string;
    dayCutover: string;
    startsAt: string;
  };
}
export interface BusinessDayStartInput {
  effectiveBusinessDay: string;
  dayCutover: string;
  expectedClockRevision: number;
}
export interface BusinessDayStartPreview {
  revision: number;
  previousDay: { businessDay: string; dayCutover: string; startAt: string; endAt: string };
  effectiveDay: { businessDay: string; dayCutover: string; startAt: string; endAt: string };
  conflicts: readonly unknown[];
  conflictCount: number;
  unlistedCount: number;
  backupDeadlines: BackupDeadlines;
}
