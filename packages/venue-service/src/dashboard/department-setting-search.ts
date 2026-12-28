import type { DashboardSettingSearchDestination } from "@waitron/dashboard-kit";
import { encodePathSegment } from "@waitron/ui";
import { VenueServiceApi } from "./client.js";
import {
  departmentFields,
  diningTab,
  offeredDepartmentTabs,
  offersReceiptEditor,
} from "./department-settings.js";

export const departmentSettingFields = [
  ...departmentFields,
  {
    name: "zoneName",
    labelKey: "venue.zone_name",
    tab: "details",
    requiresDescription: false,
    requiresTakeawayVat: false,
  } as const,
  {
    name: "orderStart",
    labelKey: "venue.zone_service",
    tab: "details",
    requiresDescription: false,
    requiresTakeawayVat: false,
  } as const,
  {
    name: "tablePayFirst",
    labelKey: "venue.table_pay_first",
    tab: "tables",
    requiresDescription: false,
    requiresTakeawayVat: false,
  } as const,
];

export const departmentSettingSearchDestinations: readonly DashboardSettingSearchDestination[] =
  departmentSettingFields.map((field) => ({
    kind: "setting",
    id: `venue-service:department:${field.name}`,
    screen: "venue-operations",
    labelKey: field.labelKey,
    locationKey: field.name === "dining" ? "venue.department" : `venue.department_tab.${field.tab}`,
    async resolve(ctx) {
      const model = await new VenueServiceApi(ctx.request, ctx.liveData).background.load();
      const departments = model.departments.filter(
        (row) =>
          row.active &&
          (!field.requiresTakeawayVat || model.takeawayVat) &&
          (field.name === "dining" || offeredDepartmentTabs(model, row.id).includes(field.tab)),
      );
      const first = departments[0];
      if (!first) return [];
      if (field.requiresDescription) {
        if (!offersReceiptEditor(ctx.renderPanel?.("department-receipt", first))) return [];
        const receipt = await ctx.request<{ operationDescriptionRequired: boolean }>(
          `/management-api/venue-service/departments/${encodeURIComponent(first.id)}/receipt`,
          "GET",
          undefined,
          { passive: true },
        );
        if (!receipt.operationDescriptionRequired) return [];
      }
      const shown =
        field.name === "diningStartsAs"
          ? departments.filter(
              (row) =>
                model.salePolicies.departments.find((policy) => policy.departmentId === row.id)
                  ?.dining === "till_choice",
            )
          : departments;
      return shown.map((row) => {
        const tab =
          field.name === "dining" ? diningTab(offeredDepartmentTabs(model, row.id)) : field.tab;
        return {
          id: row.id,
          label: row.name,
          path: `/venue-operations/department/${encodePathSegment(row.id)}${tab === "details" ? "" : `/view/${tab}`}`,
        };
      });
    },
  }));
