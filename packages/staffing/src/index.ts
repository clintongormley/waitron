export { staffRoles, personStaffRoles } from "@waitron/db";
import "./errors.js";

export { staffingBlocks, staffingDays } from "@waitron/workforce";
export type * from "./staffing-types.js";
export { STAFFING_TABLES, STAFFING_CHANGE_SOURCES } from "./classification.js";
export { STAFFING_CONFIGURATION_TRANSFER } from "./configuration-transfer.js";
export { STAFFING_PERMISSIONS } from "./permissions.js";
export { STAFFING_ROUTES } from "./routes.js";
export { parseArea, parseBlocks } from "./paint-rules.js";
export {
  listStaffingAreas,
  readSeasonStaffing,
  readSpecialDayStaffing,
  resolveStaffing,
  saveSeasonStaffing,
  saveSpecialDayStaffing,
  type ResolveStaffingGiven,
  type SeasonStaffingEdit,
  type SpecialDayStaffingEdit,
} from "./paint.js";
export { readStaffingMonth } from "./month.js";
export {
  createStaffRole,
  createStarterStaffRole,
  deleteStaffRole,
  listStaffRoles,
  setStaffRoleHolders,
  setPersonStaffRoles,
  updateStaffRole,
  type StaffRoleInput,
} from "./staff-roles.js";
export { describeShifts } from "./describe-shifts.js";
export {
  readRotaWeek,
  addRotaShift,
  updateRotaShift,
  removeRotaShift,
  copyPreviousWeek,
  changeRotaWeek,
} from "./rota.js";
export { STAFFING_BACKUP_VERIFICATION } from "./backup-verification.js";
export { STAFFING_PERSONAL_DATA } from "./personal-data.js";

export { readRotaRows } from "./rota-data.js";
export { areaKey, placeShift } from "./slots.js";
