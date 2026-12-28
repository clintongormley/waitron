import type { DashboardSettingSearchDestination } from "@waitron/dashboard-kit";
import { VenueServiceApi } from "./client.js";
import { hasOtherCounter, zoneIsEditable, zoneSettingFields } from "./zone-edit-dialog.js";
import { zonePath } from "./zone-paths.js";

const windowFields = zoneSettingFields.filter((field) => field.name !== "tablePayFirst");
export const zoneSettingSearchDestinations: readonly DashboardSettingSearchDestination[] =
  windowFields.map((field) => ({
    kind: "setting",
    id: `venue-service:zone:${field.name}`,
    screen: "venue-operations",
    labelKey: field.labelKey,
    locationKey: "venue.edit_zone",
    async resolve(ctx) {
      const model = await new VenueServiceApi(ctx.request, ctx.liveData).background.load();
      return model.zones
        .filter((zone) => zoneIsEditable(model, zone))
        .filter((zone) => {
          if (field.name === "paidWhen" || field.name === "collectionNumber")
            return zone.serviceMode !== "table_tab" && hasOtherCounter(model, zone);
          return true;
        })
        .map((zone) => ({
          id: zone.id,
          label: `${model.departments.find((department) => department.id === zone.departmentId)!.name} / ${zone.name}`,
          path: zonePath(zone.departmentId, zone.id),
        }));
    },
  }));
