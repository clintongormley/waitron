import "@waitron/shared";
import type { AreaRef } from "./slots.js";

declare module "@waitron/shared" {
  interface ErrorParams {
    "staff_role.not_found": { staffRoleId: string };
    "staff_role.name_taken": { name: string };
    "staff_role.areas_in_use": { role: string; places: { name: string; kind: AreaRef["kind"] }[] };
    "person.job_roles_changed": Record<string, never>;
    "staffing.invalid": { field: string };
    "staffing_area.not_found": { area: string };
  }
}
