import type { FloorPlan } from "../api/venue-api.js";

export function joinPairs(plan: FloorPlan) {
  for (const table of [...plan.tables]) {
    table.partIds = [table.id + "a", table.id + "b"];
    for (const id of table.partIds) {
      plan.tables.push({
        ...table,
        id,
        label: id,
        placement: null,
        liveTableId: null,
        partIds: [],
      });
    }
    delete table.typeId;
  }
}
