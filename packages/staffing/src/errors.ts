import type { ErrorParams } from "@waitron/shared";

declare module "@waitron/shared" {
  interface ErrorParams {
    "roster.week_not_empty": Record<string, never>;
    "shift.changed": Record<string, never>;
    "staff_role.not_found": { staffRoleId: string };
    "staff_role.name_taken": { name: string };
    "staff_role.places_required": Record<string, never>;
    "staff_role.areas_in_use": {
      role: string;
      places: { areaLabel: string; kind: "department" | "station" }[];
    };
    "person.job_roles_changed": Record<string, never>;
    "staffing.invalid": { field: string };
    "staffing_area.not_found": { area: string };
  }
}

export type StaffRoleAreasInUse = ErrorParams["staff_role.areas_in_use"];
