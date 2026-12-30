import type {
  CloudAddressOperation,
  CloudAddressReply,
  RequiredContentLanguageNote,
} from "@waitron/country-packs";
import type { DashboardRequest, TaxDetailsSave } from "@waitron/dashboard-kit";
import type {
  BusinessDayClock,
  ContentLanguageRules,
  ContentLanguages,
  DepartmentReceiptWrite,
  DeleteImpact,
} from "@waitron/shared";
import type { PlanPlacement } from "@waitron/ui";
import type { DepartmentReceiptModel as DepartmentReceiptSettings } from "./department-receipts.js";
import { codeOf, paramsOf } from "../i18n/codes.js";
import { waitForDelay } from "../widgets/read-after-save.js";
import { PaymentsApi } from "./payments-api.js";
import type { PrintJobPreview, PrintPaperWidth } from "./printing-api.js";

const taxIdPath = "/management-api/venue-details/tax-id";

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
  "geography_context" | "current_details_only" | "holiday_geography" | "clock_effects";

export type TradingAdmissionView = {
  state: "ready" | "unchecked" | "missing" | "invalid" | "restart_required";
};

export interface ZoneRepairView {
  category: "missing" | "invalid" | "valid";
  eligible: boolean;
  clockRevision: number;
  suggestion: string | null;
  admission: TradingAdmissionView;
  preview?: {
    civilDate: string;
    timeOfDay: string;
    businessDay: string;
    dayCutover: string;
  };
}

export interface VenueDetailsModel {
  businessDayClock: BusinessDayClockModel;
  details: VenueDetailValues;
  issuer: { country: string; legalName: string; taxId: string };
  taxpayerDomicile: string | null;
  bankAccount: { iban: string; bankName: string | null } | null;
  policy: Record<
    VenueDetailField,
    { decision: "allow" | "allow_with_warning" | "refuse"; reasons: DetailReason[] }
  >;
}

export interface VenueDetailWrite {
  changes: VenueDetailPatch;
  expected: VenueDetailValues;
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
  conflicts: readonly {
    departmentId: string;
    departmentName?: string;
    zoneId?: string;
    zoneName?: string;
    weekday?: number;
    seasonId?: string;
    seasonName?: string;
    specialDayId?: string;
    specialDayName?: string;
    date?: string;
    periodId?: string;
    periodName?: string;
    startsAt?: string;
    endsAt?: string;
    rangeIndex: number;
    reason: "range" | "endpoint_day" | "all_day" | "transition_strip" | "overlap";
  }[];
  conflictCount: number;
  unlistedCount: number;
  backupDeadlines: BackupDeadlines;
}
// ── Receipt-trim (configurable-till) types ────────────────────────────────────────────────────────

/** The parts of a receipt a preview marks. */
export type ReceiptMarkName =
  "headerSubtitle" | "footerMessage" | "phone" | "email" | "address" | "logo";
/** Blocks `[start, end)` of a print preview. */
export interface BlockRange {
  start: number;
  end: number;
}
/** A sample receipt drawn with unsaved trim, and the blocks each part adds (`null` when it prints nothing). */
export interface ReceiptPreview {
  preview: PrintJobPreview;
  marks: Record<ReceiptMarkName, BlockRange | null>;
  /** The width drawn at. */
  paperWidth: PrintPaperWidth;
  /** The widths of the active devices' receipt printers, narrowest first; empty when none. */
  paperWidths: PrintPaperWidth[];
  /** True when the logo drawn is the venue's, because the draft names none of its own. */
  venueLogo: boolean;
}
/** The language the venue's receipts print in by default, which the venue's region may fix. */
export interface ReceiptLanguage {
  /** As stored, even when it is not one of `choices`. */
  language: string;
  choices: string[];
  /** `reason` is keyed by the dashboard's language code. */
  fixed: { locale: string; reason: Record<string, string> } | null;
  copies: string[];
}

export interface VenueDefaults {
  /** The rate a new product's takeaway VAT starts at ("10.00"). */
  defaultTakeawayVatRate: string;
  /** Whether the venue's region charges takeaway VAT at its own rate. */
  takeawayVat: boolean;
  /** The takeaway rates a person may pick. */
  vatRates: string[];
}

export interface VenueLanguages {
  content: ContentLanguages;
  contentSaved: boolean;
  receiptLanguage: ReceiptLanguage;
  contentRules: ContentLanguageRules;
  kitchenLanguage: string;
  kitchenLanguages: readonly string[];
  requiredNote: RequiredContentLanguageNote | null;
}

export interface VenueLanguagesChange {
  content?: { expected: ContentLanguages; value: ContentLanguages };
  receiptLanguage?: { expected: string; value: string };
}

export interface VenuePrivacy {
  privacyNoticeUrl: string | null;
  privacyEmail: string | null;
}
// ── Floor-plan types ─────────────────────────────────────────────────────────────────────────────

export interface FloorZone {
  id: string;
  name: string;
  active: boolean;
}

export interface DashboardTable {
  id: string;
  label: string;
  zoneId: string;
  planTableId: string | null;
  createdAt: string;
}
export interface PlanType {
  id: string;
  name: string;
  seats: number;
}

/** A set's layout of a zone as the server reads it (`ZonePlan`, apps/server/src/floor-plan.ts). */
export interface FloorPlan {
  departmentId?: string;
  tableTypes?: readonly PlanType[];
  zoneId: string;
  setId: string;
  setName: string;
  /** 0 when the set has no layout of the zone yet. */
  revision: number;
  savedAt: string | null;
  tables: {
    id: string;
    liveTableId: string | null;
    label: string;
    /** null for a table with none. */
    shortName: string | null;
    typeId?: string;
    seats: number | null;
    fixed: boolean;
    placement: PlanPlacement | null;
    /** The ids of a joined table's parts; empty for any other table. */
    partIds: string[];
    /** The size a table off the plan had when it last left it. */
    keptSize: { width: number; height: number } | null;
  }[];
}
function layoutPath(setId: string, zoneId: string): string {
  return `/management-api/floor-plan-sets/${encodeURIComponent(setId)}/zones/${encodeURIComponent(zoneId)}/floor-plan`;
}
export interface FloorPlanSaved {
  revision: number;
  ids: Record<string, string>;
  bookingWarnings?: readonly {
    guestName: string;
    tableLabel: string;
    time: string;
    joined: boolean;
  }[];
}

/** A master-plan save (`ZonePlanSave`); `key` names a table within the save. */
export interface FloorPlanSave {
  revision: number;
  tables: {
    id?: string;
    key: string;
    label: string;
    shortName: string;
    typeId?: string;
    seats?: number | null;
    fixed: boolean;
    placement: PlanPlacement | null;
    /** The keys of a joined table's parts; empty for any other table. */
    partKeys: string[];
  }[];
}

export class VenueApi extends PaymentsApi {
  readonly #request: DashboardRequest;
  constructor(request: DashboardRequest) {
    super(request);
    this.#request = request;
  }
  // ── Receipt-trim configuration ────────────────────────────────────────────────────────────────

  getVenueZoneRepair(): Promise<ZoneRepairView> {
    return this.#request("/management-api/venue-details/time-zone-repair", "GET", undefined, {
      passive: true,
    });
  }
  confirmVenueZone(input: {
    timeZone: string;
    expectedClockRevision: number;
    confirmed: true;
  }): Promise<{ repaired: true; clockRevision: number; admission: "restart_required" }> {
    return this.#request("/management-api/venue-details/time-zone-repair", "POST", input);
  }
  addressLookup(operation: CloudAddressOperation): Promise<CloudAddressReply> {
    return this.#request("/management-api/address-lookup", "POST", operation);
  }
  getVenueDetails(): Promise<VenueDetailsModel> {
    return this.#request("/management-api/venue-details", "GET");
  }
  patchVenueDetails(
    input: VenueDetailWrite,
  ): Promise<{ changed: boolean; model: VenueDetailsModel }> {
    return this.#request("/management-api/venue-details", "PATCH", input);
  }
  taxIdChangeState(): Promise<{ available: boolean }> {
    return this.#request(taxIdPath, "GET", undefined, { passive: true });
  }
  saveTaxDetails(input: TaxDetailsSave, signal: AbortSignal, installed?: () => Promise<boolean>) {
    return this.#saveTaxChange(
      async () => {
        const reply = await this.#request<{ model: VenueDetailsModel }>(
          "/management-api/venue-details/tax-details",
          "PUT",
          input,
          {
            signal,
            timeLimitMs: 30_000,
            activity: "none",
          },
        );
        if (!reply?.model) throw { code: "connection.failed" };
        return reply;
      },
      () => !signal.aborted,
      (ms) => waitForDelay(ms, signal),
    ).catch(async (error: unknown) => {
      if (
        signal.aborted ||
        !["connection.failed", "connection.timed_out", "server.internal"].includes(codeOf(error))
      )
        throw error;
      const model = await this.#request<VenueDetailsModel>(
        "/management-api/venue-details",
        "GET",
        undefined,
        { passive: true, signal },
      );
      if (
        signal.aborted ||
        model.issuer.legalName !== input.legalName ||
        model.issuer.taxId !== input.taxId
      )
        throw error;
      if (input.certificate && !(await installed?.())) throw error;
      return { model };
    });
  }
  changeTaxId(
    input: { taxId: string; expected: string },
    current = () => true,
    wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ) {
    return this.#saveTaxChange(
      () => this.#request<{ model: VenueDetailsModel }>(taxIdPath, "PUT", input),
      current,
      wait,
    );
  }
  async #saveTaxChange(
    save: () => Promise<{ model: VenueDetailsModel }>,
    current: () => boolean,
    wait: (ms: number) => Promise<unknown>,
  ) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await save();
      } catch (error) {
        const code = codeOf(error);
        const reason = paramsOf(error)?.reason;
        const used =
          (code === "sif.allocation_invalid" && reason === "series_collision") ||
          (code === "sif.identity_change_waiting" && reason === "minute_in_use");
        if (!used || attempt >= 2) throw error;
        if (current()) await wait(60_000 - (Date.now() % 60_000));
        if (!current()) throw new DOMException("Dialog closed", "AbortError");
      }
    }
  }
  renameTaxpayer(input: {
    legalName: string;
    expected: string;
  }): Promise<{ model: VenueDetailsModel }> {
    return this.#request("/management-api/venue-details/legal-name", "PUT", input);
  }
  changeTaxpayerDomicile(input: {
    taxpayerDomicile: string;
    expected: string;
  }): Promise<{ model: VenueDetailsModel }> {
    return this.#request("/management-api/venue-details/registered-address", "PUT", input);
  }
  saveBankAccount(input: {
    iban: string;
    bankName: string;
    expected: { iban: string; bankName: string };
  }): Promise<{ model: VenueDetailsModel }> {
    return this.#request("/management-api/venue-details/bank-account", "PUT", input);
  }
  putBusinessDayStart(
    input: BusinessDayStartInput,
  ): Promise<{ changed: boolean; model: VenueDetailsModel }> {
    return this.#request("/management-api/venue-details/business-day-start", "PUT", input);
  }
  async getVenueDepartments(): Promise<
    { id: string; name: string; active: boolean; isDefault: boolean }[]
  > {
    const venue = await this.#request<{
      departments: { id: string; name: string; active: boolean; isDefault: boolean }[];
    }>("/management-api/venue-service/departments-and-zones", "GET");
    return venue.departments;
  }
  getDepartmentReceipt(id: string): Promise<DepartmentReceiptSettings> {
    return this.#request(`/management-api/venue-service/departments/${id}/receipt`, "GET");
  }
  putDepartmentReceipt(id: string, input: DepartmentReceiptWrite): Promise<void> {
    return this.#request(`/management-api/venue-service/departments/${id}/receipt`, "PUT", input);
  }
  getVenueLanguages(): Promise<VenueLanguages> {
    return this.#request("/management-api/venue-languages", "GET");
  }
  putVenueLanguages(changes: VenueLanguagesChange): Promise<VenueLanguages> {
    return this.#request("/management-api/venue-languages", "PUT", changes);
  }
  getVenueDefaults(): Promise<VenueDefaults> {
    return this.#request<VenueDefaults>("/management-api/venue-defaults", "GET");
  }
  putVenueDefaults(changes: Pick<VenueDefaults, "defaultTakeawayVatRate">): Promise<VenueDefaults> {
    return this.#request<VenueDefaults>("/management-api/venue-defaults", "PUT", changes);
  }
  getVenuePrivacy(): Promise<VenuePrivacy> {
    return this.#request<VenuePrivacy>("/management-api/venue-privacy", "GET");
  }
  putVenuePrivacy(changes: Partial<Record<keyof VenuePrivacy, string>>): Promise<VenuePrivacy> {
    return this.#request<VenuePrivacy>("/management-api/venue-privacy", "PUT", changes);
  }
  previewReceiptDraft(
    draft: DepartmentReceiptWrite & {
      departmentId: string;
      language?: string;
      paperWidth?: PrintPaperWidth;
    },
    options: { passive?: boolean } = {},
  ): Promise<ReceiptPreview> {
    return this.#request(
      "/management-api/receipt-preview",
      "POST",
      options.passive === true ? { ...draft, passive: true } : draft,
    );
  }
  getReceiptPaperWidths(): Promise<Pick<ReceiptPreview, "paperWidths">> {
    return this.#request("/management-api/receipt-preview/paper-widths", "GET");
  }
  // ── Floor-plan zone + table configuration ──────────────────────────────────────────────────────

  listZones(): Promise<FloorZone[]> {
    return this.#request<FloorZone[]>("/management-api/zones", "GET");
  }
  updateZone(id: string, patch: { name: string }): Promise<void> {
    return this.#request<void>(`/management-api/zones/${id}`, "PATCH", patch);
  }
  getZoneDeleteImpact(id: string): Promise<DeleteImpact> {
    return this.#request<DeleteImpact>(
      `/management-api/zones/${encodeURIComponent(id)}/delete-impact`,
      "GET",
    );
  }
  deleteZone(id: string): Promise<DeleteImpact> {
    return this.#request<DeleteImpact>(`/management-api/zones/${encodeURIComponent(id)}`, "DELETE");
  }
  getDepartmentDeleteImpact(id: string): Promise<DeleteImpact> {
    return this.#request<DeleteImpact>(
      `/management-api/venue-service/departments/${encodeURIComponent(id)}/delete-impact`,
      "GET",
    );
  }
  deleteDepartment(id: string): Promise<DeleteImpact> {
    return this.#request<DeleteImpact>(
      `/management-api/venue-service/departments/${encodeURIComponent(id)}`,
      "DELETE",
    );
  }
  getFloorPlan(setId: string, zoneId: string): Promise<FloorPlan> {
    return this.#request<FloorPlan>(layoutPath(setId, zoneId), "GET");
  }
  /** `ids` maps each saved table's `key` to its master table's id. */
  saveFloorPlan(setId: string, zoneId: string, body: FloorPlanSave): Promise<FloorPlanSaved> {
    return this.#request<FloorPlanSaved>(layoutPath(setId, zoneId), "PUT", body);
  }
  listTables(options: { includeDisabled?: true } = {}): Promise<DashboardTable[]> {
    return this.#request<DashboardTable[]>(
      options.includeDisabled
        ? "/management-api/tables?includeDisabled=true"
        : "/management-api/tables",
      "GET",
    );
  }
}
