import type {
  DashboardContribution,
  DashboardRequest,
  TableCodesView,
} from "@waitron/dashboard-kit";
import { compareLabels } from "@waitron/shared";
import { encodePathSegment } from "@waitron/ui";
import type { OpeningHoursMonth } from "../opening-hours-calendar.js";
import { joinPlacedRanges, zoneOwnHours } from "../zone-own-hours.js";
import { VenueServiceApi } from "./client.js";
import { browserToday } from "./hours-view.js";
import { QUERY_DEPENDENCIES } from "./live-queries.js";
import { ModelWatches } from "./model-watch.js";
import { printTableCodes } from "./table-codes-print.js";
import { layoutPath } from "./zone-paths.js";
import { departmentPath } from "./department-tabs.js";

const PAGE = "/ways-to-order/way/tables";

type Day = OpeningHoursMonth["days"][number];

/** The venue's business day, which after midnight can still be the last of the month before. */
async function readToday({ openingHours }: VenueServiceApi): Promise<Day | undefined> {
  const month = await openingHours.readMonth(browserToday().slice(0, 7));
  const today = month.currentBusinessDay;
  const on = ({ days }: OpeningHoursMonth) => days.find(({ date }) => date === today);
  return on(month) ?? (today ? on(await openingHours.readMonth(today.slice(0, 7))) : undefined);
}

function zoneHours(day: Day | undefined, departmentId: string, zoneId: string) {
  const department = day?.departments.find((read) => read.departmentId === departmentId);
  if (!day || !department) return [];
  const closed = department.zones.find((zone) => zone.zoneId === zoneId)?.closed ?? [];
  return joinPlacedRanges(zoneOwnHours(department.ranges, closed, day).ranges).map(
    ({ startsAt, endsAt }) => ({ startsAt, endsAt }),
  );
}

async function readAddress(
  request: DashboardRequest,
): Promise<Pick<TableCodesView, "address" | "publicAddressUrl">> {
  try {
    const { status, publicAddressUrl } = await request<{
      status: string;
      publicAddressUrl?: string;
    }>("/management-api/table-codes/address", "GET", undefined, { passive: true });
    if (status === "ready") return { address: status, publicAddressUrl };
    return { address: status === "disconnected" ? status : "not_ready" };
  } catch {
    return { address: "unknown" };
  }
}

async function readView(api: VenueServiceApi, request: DashboardRequest): Promise<TableCodesView> {
  const [areas, { departments }, day, address] = await Promise.all([
    api.tableOrderingAreas(),
    api.floorPlanSets(),
    readToday(api),
    readAddress(request),
  ]);
  const placed = new Map(
    departments.flatMap((department) =>
      department.zones.map(({ id, tableCount }) => [id, { department, tableCount }] as const),
    ),
  );
  return {
    ...address,
    zones: areas.flatMap(({ id, name, mode, tablePayFirst, devices, deviceId }) => {
      // A zone added between the two reads is listed by the next one.
      const place = placed.get(id);
      if (!place) return [];
      const { department, tableCount } = place;
      const plan = department.sets.find(({ isDefault }) => isDefault);
      return {
        id,
        name,
        mode,
        paidBeforeSending: tablePayFirst,
        tableCount,
        hours: zoneHours(day, department.id, id),
        devices,
        deviceId,
        settingsHref: `${departmentPath(department.id, "tables")}?back=${encodeURIComponent(`${PAGE}/zone/${encodePathSegment(id)}`)}`,
        floorPlanHref: plan
          ? layoutPath(plan.id, id, PAGE)
          : departmentPath(department.id, "floor-plans"),
      };
    }),
  };
}

export const tableCodes: NonNullable<DashboardContribution["tableCodes"]> = {
  available: false,
  requiresPermission: "venue.configure",
  create({ request, liveData }) {
    const api = new VenueServiceApi(request, liveData);
    const watches = new ModelWatches(liveData);
    return {
      watch(publish) {
        const stop = watches.watch(
          "venue-service:table-codes",
          QUERY_DEPENDENCIES["table-codes"],
          () => readView(api, request),
          publish,
          (error) => publish(null, error),
          () => {},
        );
        const onReturn = () => {
          if (document.visibilityState === "visible") watches.reread(["floor_zones"]);
        };
        document.addEventListener("visibilitychange", onReturn);
        return () => {
          document.removeEventListener("visibilitychange", onReturn);
          stop();
        };
      },
      async save(zoneId, mode, deviceId) {
        await api.saveTableOrdering(zoneId, mode, deviceId);
        watches.reread(["floor_zones"]);
      },
      async readCodes(zoneIds) {
        const sheets = await Promise.all(zoneIds.map((id) => api.tableCodeSheet(id)));
        if (sheets.some(({ origin }) => !origin)) return null;
        return sheets.map(({ tables }, index) => ({
          zoneId: zoneIds[index]!,
          tables: tables
            .map(({ id, label }) => ({ id, label }))
            .sort((a, b) => compareLabels(a.label, b.label)),
        }));
      },
      print: (zones) => printTableCodes(api, zones),
      readPrinters: () => api.tableCodePrinters(),
      printOn: async (id, tableIds) => (await api.printTableCodesOn(id, tableIds)).queued,
      replace: (tableIds) => api.replaceTableCodes(tableIds),
      watchSettings: (publish) =>
        watches.watch(
          "venue-service:table-codes-settings",
          QUERY_DEPENDENCIES["table-codes-settings"],
          () => api.tableCodesSettings(),
          publish,
          (error) => publish(null, error),
          () => {},
        ),
      readSettings: () => api.tableCodesSettings(),
      async saveLimits(limits) {
        const saved = await api.saveTableCodesLimits(limits);
        watches.reread(["settings.table_approval"]);
        return saved;
      },
      async savePayment(payment) {
        const saved = await api.saveTableCodesPayment(payment);
        watches.reread(["settings.payments"]);
        return saved;
      },
    };
  },
};
