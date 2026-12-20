import { BUILT_IN_ROLE_NAMES } from "./access-role-names.js";

// Regional display names must remain available to custom roles.
export const PERSON_ROLE_NAMES = {
  staff: { ...BUILT_IN_ROLE_NAMES.staff, "ca-ES": "Personal", "gl-ES": "Persoal" },
  supervisor: { ...BUILT_IN_ROLE_NAMES.supervisor, "ca-ES": "Supervisor", "gl-ES": "Supervisor" },
  manager: { ...BUILT_IN_ROLE_NAMES.manager, "ca-ES": "Responsable", "gl-ES": "Responsable" },
  admin: { ...BUILT_IN_ROLE_NAMES.admin, "ca-ES": "Administrador", "gl-ES": "Administrador" },
} as const;

export const PERSON_STATUS_NAMES = {
  pending: { en: "Pending", es: "Pendiente", "ca-ES": "Pendent", "gl-ES": "Pendente" },
  active: { en: "Active", es: "Activo", "ca-ES": "Actiu", "gl-ES": "Activo" },
  suspended: { en: "Disabled", es: "Deshabilitado", "ca-ES": "Desactivat", "gl-ES": "Desactivado" },
} as const;

export const NO_ACCESS_ROLE_NAMES = {
  en: "No access role",
  es: "Sin rol de acceso",
  "ca-ES": "Sense rol d’accés",
  "gl-ES": "Sen rol de acceso",
} as const;
