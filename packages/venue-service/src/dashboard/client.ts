import type { TableFigures } from "@waitron/shared";
import { collection } from "./collection.js";
import type { DeleteImpact, Dining, DiningPolicy, TableWarningMinutes } from "@waitron/shared";
import type { FloorPlanSetDeleteImpact, FloorPlanSetsModel } from "../floor-plan-set-types.js";
import type { LocalDate } from "../hours-types.js";
import type {
  DashboardRequest,
  DepartmentPhone,
  ZonePhoneSettings,
  LiveData,
  TableCodesDevice,
  TableCodesAvailability,
  TableCodesPrinter,
  TableOrderingMode,
} from "@waitron/dashboard-kit";
import { QUERY_DEPENDENCIES } from "./live-queries.js";
import { ModelWatches } from "./model-watch.js";
import { OpeningHoursApi } from "./opening-hours-client.js";

export type ServiceMode = "table_tab" | "prepay" | "ticket_then_pay";
export interface Department {
  id: string;
  name: string;
  tradingName: string;
  active: boolean;
}

export function otherActiveDepartments(departments: readonly Department[], current?: string) {
  return departments.filter((department) => department.active && department.id !== current);
}
export interface ServiceZone extends ZonePhoneSettings {
  id: string;
  name: string;
  departmentId: string;
  departmentName: string;
  serviceMode: ServiceMode;
  active?: boolean;
}
export type PaidWhen = "prepay" | "ticket_then_pay";
export type CollectionNumber = "none" | "numbered";
export interface DepartmentSalePolicy {
  departmentId: string;
  paidWhen: PaidWhen;
  collectionNumber: CollectionNumber;
  printTradingName: boolean;
  dining?: DiningPolicy;
  diningStartsAs?: Dining;
}
export interface ZoneSalePolicy {
  orderStart: "table" | "counter" | null;
  zoneId: string;
  paidWhen: PaidWhen | null;
  collectionNumber: CollectionNumber | null;
  tablePayFirst?: boolean;
  effective: Omit<DepartmentSalePolicy, "departmentId" | "dining" | "diningStartsAs"> & {
    orderStart: "table" | "counter";
    tablePayFirst?: boolean;
  };
}
export type { DepartmentPhone } from "@waitron/dashboard-kit";
export interface DepartmentSettingsInput
  extends
    Partial<DepartmentPhone>,
    Pick<DepartmentSalePolicy, "paidWhen" | "collectionNumber" | "dining" | "diningStartsAs"> {
  name: string;
  tradingName: string;
  zones?: (ZoneEditInput & { id?: string })[];
  noOrderWarnMinutes?: number | null;
  quietWarnMinutes?: number | null;
  needsClearing?: boolean;
  lateSendNeedsManager?: boolean;
  /** A dot-decimal percent from 0 to 100 with at most two places; `null` clears it. */
  estimatedMargin?: string | null;
  transfers?: { receivingProfileId: string | null; destinationDepartmentIds: string[] };
}
export type DepartmentEditInput = DepartmentSettingsInput;
export type ZoneServiceSettingsInput = Omit<
  ZoneSalePolicy,
  "zoneId" | "effective" | "orderStart"
> & { orderStart: "table" | "counter" };
export type ZoneEditInput = ZoneServiceSettingsInput & ZonePhoneSettings & { name: string };

export type VenueReadinessIssue =
  | { code: "venue.default_station_missing" }
  | { code: "venue.department_missing" }
  | { code: "zone.department_missing"; zoneId: string; zoneName: string }
  | {
      code: "department.operation_description_required";
      departmentId: string;
      departmentName: string;
    }
  | { code: "department.no_periods"; departmentId: string; departmentName: string }
  | { code: "zone.menu_unpublished"; zoneId: string; zoneName: string }
  | {
      code: "zone.menu_empty";
      zoneId: string;
      zoneName: string;
      menuId: string;
      menuName: string;
    }
  | {
      code: "special_day.date_shared";
      date: LocalDate;
      specialDayId: string;
      specialDayName: string;
      otherSpecialDayId: string;
      otherSpecialDayName: string;
    };
export interface NamedRow {
  id: string;
  name: string;
}
export interface FloorZone extends NamedRow {
  active?: boolean;
}
export interface VenueServiceModel {
  departments: Department[];
  zones: ServiceZone[];
  collectionZoneIds?: string[];
  salePolicies: { departments: DepartmentSalePolicy[]; zones: ZoneSalePolicy[] };
  readiness: VenueReadinessIssue[];
  /** The active departments whose tables stay "Needs clearing" after the party leaves. */
  needsClearingDepartmentIds: string[];
  /** The active departments where a dish sent after its period ended needs someone holding
   * `venue.configure`: the sender, or a manager's PIN. */
  lateSendManagerDepartmentIds: string[];
  /** Each active department that has an estimated margin, as a two-place percent ("30.00"). */
  estimatedMarginByDepartment: Record<string, string>;
  phoneByDepartment?: Record<string, DepartmentPhone>;
  warningMinutesByDepartment: Record<string, TableWarningMinutes>;
  /** Whether the venue's region charges a different VAT rate on food taken away. */
  takeawayVat?: boolean;
}
export interface VenueServiceChoices {
  floorZones: FloorZone[];
}
export type VenueServiceView = VenueServiceModel & VenueServiceChoices;

export interface DepartmentTransfersView {
  departmentId: string;
  receivingProfileId: string | null;
  destinationDepartmentIds: string[];
  profiles: NamedRow[];
}

export interface TableOrderingArea {
  id: string;
  name: string;
  tablePayFirst: boolean;
  phonePayment: boolean;
  mode: TableOrderingMode;
  devices: TableCodesDevice[];
  deviceId: string | null;
}
export type TableCodeSheet =
  | { origin: null; tables: { id: string; label: string; code: string }[] }
  | {
      origin: string;
      venueName: string;
      /** The words under each code. */
      note: string;
      tables: { id: string; label: string; code: string }[];
    };

const TABLE_ORDERING = "/management-api/venue-service/table-ordering";
const FLOOR_PLAN_SETS = "/management-api/venue-service/floor-plan-sets";

export interface TableTypeInput extends TableFigures {
  name: string;
}

export interface TableType extends TableTypeInput {
  id: string;
  tables: number;
}

function typesPath(departmentId: string) {
  return `/management-api/departments/${encodeURIComponent(departmentId)}/table-types`;
}

export class VenueServiceApi {
  watchTableTypes(
    departmentId: string,
    apply: (rows: TableType[]) => void,
    failed: (error: unknown) => void,
    recovered: () => void,
  ) {
    return this.#watches.watch(
      `venue-service:table-types:${departmentId}`,
      QUERY_DEPENDENCIES["table-types"],
      () => this.request<TableType[]>(typesPath(departmentId), "GET", undefined, { passive: true }),
      apply,
      failed,
      recovered,
    );
  }

  rereadTableTypes() {
    this.#watches.reread(QUERY_DEPENDENCIES["table-types"]);
  }

  addTableType(departmentId: string, input: TableTypeInput) {
    return this.request<{ id: string }>(typesPath(departmentId), "POST", input);
  }

  changeTableType(id: string, input: TableTypeInput) {
    return this.request<void>(
      `/management-api/table-types/${encodeURIComponent(id)}`,
      "PATCH",
      input,
    );
  }

  deleteTableType(id: string) {
    return this.request<void>(`/management-api/table-types/${encodeURIComponent(id)}`, "DELETE");
  }

  readonly openingHours: OpeningHoursApi;
  readonly #watches: ModelWatches;
  constructor(
    readonly request: DashboardRequest,
    readonly liveData?: LiveData,
    private readonly passive = false,
  ) {
    this.openingHours = new OpeningHoursApi(request, liveData);
    this.#watches = new ModelWatches(liveData);
  }

  collectionFor(departmentId: string) {
    return collection.create({ request: this.request, liveData: this.liveData }, departmentId);
  }

  getZoneDeleteImpact(id: string): Promise<DeleteImpact> {
    return this.#read(`/management-api/zones/${encodeURIComponent(id)}/delete-impact`);
  }

  deleteZone(id: string): Promise<DeleteImpact> {
    return this.request<DeleteImpact>(`/management-api/zones/${encodeURIComponent(id)}`, "DELETE");
  }

  watchZoneDeleteImpact(
    id: string,
    apply: (impact: DeleteImpact) => void,
    failed: (error: unknown) => void,
    recovered: () => void,
  ): () => void {
    return this.#watches.watch(
      `venue-service:zone-delete-impact:${id}`,
      QUERY_DEPENDENCIES["zone-delete-impact"],
      () =>
        this.request<DeleteImpact>(
          `/management-api/zones/${encodeURIComponent(id)}/delete-impact`,
          "GET",
          undefined,
          { passive: true },
        ),
      apply,
      failed,
      recovered,
    );
  }

  getDepartmentDeleteImpact(id: string): Promise<DeleteImpact> {
    return this.#read(
      `/management-api/venue-service/departments/${encodeURIComponent(id)}/delete-impact`,
    );
  }

  deleteDepartment(id: string): Promise<DeleteImpact> {
    return this.request<DeleteImpact>(
      `/management-api/venue-service/departments/${encodeURIComponent(id)}`,
      "DELETE",
    );
  }

  watchDepartmentDeleteImpact(
    id: string,
    apply: (impact: DeleteImpact) => void,
    failed: (error: unknown) => void,
    recovered: () => void,
  ): () => void {
    return this.#watches.watch(
      `venue-service:department-delete-impact:${id}`,
      QUERY_DEPENDENCIES["department-delete-impact"],
      () =>
        this.request<DeleteImpact>(
          `/management-api/venue-service/departments/${encodeURIComponent(id)}/delete-impact`,
          "GET",
          undefined,
          { passive: true },
        ),
      apply,
      failed,
      recovered,
    );
  }

  floorPlanSets(): Promise<FloorPlanSetsModel> {
    return this.request<FloorPlanSetsModel>(FLOOR_PLAN_SETS, "GET", undefined, { passive: true });
  }

  /** Keeps `apply` fed with the Floor plans page's model; every read is passive. */
  watchFloorPlanSets(
    apply: (model: FloorPlanSetsModel) => void,
    failed: (error: unknown) => void,
    recovered: () => void,
  ): () => void {
    return this.#watches.watch(
      "venue-service:floor-plan-sets",
      QUERY_DEPENDENCIES["floor-plan-sets"],
      () => this.floorPlanSets(),
      apply,
      failed,
      recovered,
    );
  }

  /** A department's first set takes no `fromSetId`; a later one starts as a copy of it. */
  createFloorPlanSet(input: {
    departmentId: string;
    name: string;
    fromSetId?: string;
  }): Promise<{ setId: string }> {
    return this.request(FLOOR_PLAN_SETS, "POST", input);
  }

  renameFloorPlanSet(setId: string, name: string): Promise<void> {
    return this.request(`${FLOOR_PLAN_SETS}/${encodeURIComponent(setId)}`, "PATCH", { name });
  }

  copyFloorPlanSet(setId: string, name: string): Promise<{ setId: string }> {
    return this.request(`${FLOOR_PLAN_SETS}/${encodeURIComponent(setId)}/copy`, "POST", { name });
  }

  makeDefaultFloorPlanSet(setId: string): Promise<void> {
    return this.request(`${FLOOR_PLAN_SETS}/${encodeURIComponent(setId)}/make-default`, "POST");
  }

  readFloorPlanSetDeleteImpact(
    setId: string,
    options?: { passive?: boolean },
  ): Promise<FloorPlanSetDeleteImpact> {
    return this.request(
      `${FLOOR_PLAN_SETS}/${encodeURIComponent(setId)}/delete-impact`,
      "GET",
      undefined,
      options,
    );
  }

  /** A null `replaceWith` hands the set's periods to the department's default. */
  deleteFloorPlanSet(setId: string, replaceWith: string | null): Promise<void> {
    return this.request(`${FLOOR_PLAN_SETS}/${encodeURIComponent(setId)}/delete`, "POST", {
      replaceWith,
    });
  }

  /** After a set write, so the page shows it even when the change feed delivers nothing. */
  rereadFloorPlanSets(): void {
    this.#watches.reread(QUERY_DEPENDENCIES["floor-plan-sets"]);
  }

  get background(): VenueServiceApi {
    return new VenueServiceApi(this.request, this.liveData, true);
  }

  tableOrderingAreas(): Promise<TableOrderingArea[]> {
    return this.request(TABLE_ORDERING, "GET", undefined, { passive: true });
  }

  tableCodeSheet(id: string): Promise<TableCodeSheet> {
    return this.request("/management-api/zones/" + encodeURIComponent(id) + "/table-codes", "POST");
  }

  tableCodePrinters(): Promise<TableCodesPrinter[]> {
    return this.request("/management-api/table-codes/printers", "GET", undefined, {
      passive: true,
    });
  }

  printTableCodesOn(printerId: string, tables: readonly string[]): Promise<{ queued: number }> {
    return this.request("/management-api/table-codes/print", "POST", { printerId, tables });
  }

  replaceTableCodes(tables: readonly string[]): Promise<void> {
    return this.request("/management-api/table-codes/replace", "POST", { tables });
  }

  tableCodesAvailability(): Promise<TableCodesAvailability> {
    return this.request("/management-api/table-codes/availability", "GET", undefined, {
      passive: true,
    });
  }

  #read<T>(path: string): Promise<T> {
    return this.request<T>(path, "GET", undefined, { passive: this.passive });
  }

  async load(): Promise<VenueServiceView> {
    const [model, floorZones] = await Promise.all([
      this.#read<VenueServiceModel>("/management-api/venue-service"),
      this.#read<FloorZone[]>("/management-api/zones"),
    ]);
    return { ...model, floorZones };
  }

  async loadDepartmentTransfers(departmentId: string): Promise<DepartmentTransfersView> {
    const path = `/management-api/venue-service/departments/${departmentId}/transfers`;
    const [settings, profiles] = await Promise.all([
      this.#read<Omit<DepartmentTransfersView, "profiles">>(path),
      this.#read<NamedRow[]>(`${path}/profiles`),
    ]);
    return { ...settings, profiles };
  }

  saveDepartmentTransfers(
    departmentId: string,
    input: Pick<DepartmentTransfersView, "receivingProfileId" | "destinationDepartmentIds">,
  ): Promise<void> {
    return this.request(
      `/management-api/venue-service/departments/${departmentId}/transfers`,
      "PUT",
      input,
    );
  }

  saveDepartmentSettings(
    departmentId: string,
    input: DepartmentSettingsInput,
  ): Promise<VenueServiceModel> {
    return this.request(
      `/management-api/venue-service/departments/${departmentId}/settings`,
      "PUT",
      input,
    );
  }

  saveZoneServiceSettings(zoneId: string, input: ZoneServiceSettingsInput): Promise<void> {
    return this.request(
      `/management-api/venue-service/zones/${zoneId}/service-settings`,
      "PUT",
      input,
    );
  }

  createDepartment(input: { name: string; tradingName?: string }): Promise<Department> {
    return this.request("/management-api/venue-service/departments", "POST", input);
  }

  updateDepartment(
    departmentId: string,
    input: { name?: string; tradingName?: string },
  ): Promise<void> {
    return this.request(
      `/management-api/venue-service/departments/${departmentId}`,
      "PATCH",
      input,
    );
  }

  configureZone(zoneId: string, input: { departmentId: string }): Promise<void> {
    return this.request(`/management-api/venue-service/zones/${zoneId}`, "PUT", input);
  }

  createZone(input: {
    name: string;
    departmentId: string;
    orderStart: "table" | "counter";
  }): Promise<{ id: string }> {
    return this.request("/management-api/venue-service/zones", "POST", input);
  }

  updateZone(zoneId: string, patch: { name: string }): Promise<void> {
    return this.request(`/management-api/zones/${zoneId}`, "PATCH", patch);
  }

  setDepartmentSalePolicyField<K extends keyof Omit<DepartmentSalePolicy, "departmentId">>(
    departmentId: string,
    field: K,
    value: DepartmentSalePolicy[K],
  ): Promise<void> {
    return this.request(
      `/management-api/venue-service/departments/${departmentId}/sale-policy/${field}`,
      "PATCH",
      { value },
    );
  }

  setZoneSalePolicyOverride<K extends "orderStart" | "paidWhen" | "collectionNumber">(
    zoneId: string,
    field: K,
    value: ZoneServiceSettingsInput[K],
  ): Promise<void> {
    return this.request(
      `/management-api/venue-service/zones/${zoneId}/sale-policy/${field}`,
      "PATCH",
      { value },
    );
  }
}
