import { encodePathSegment } from "@waitron/ui";

/** The floor plan editor's address; its Back goes to `back`. */
export function layoutPath(setId: string, zoneId: string, back: string): string {
  return `/floor-plan/set/${encodeURIComponent(setId)}/zone/${encodeURIComponent(zoneId)}?back=${encodeURIComponent(back)}`;
}

/** The zone editor's address. Save and Cancel go to `back`, or to Departments and zones without one. */
export const zonePath = (departmentId: string, zoneId: string, back?: string): string =>
  `/venue-operations/department/${encodePathSegment(departmentId)}/view/zones/zone/${encodePathSegment(zoneId)}${back ? `?back=${encodeURIComponent(back)}` : ""}`;
