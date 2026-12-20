import { foldForUniqueness } from "../fold-for-uniqueness.js";
import { pickStaffText } from "../staff-catalogue.js";
import { BUILT_IN_ROLE_NAMES } from "./access-role-names.js";

export const BUILT_IN_LABEL = {
  en: "Built in",
  es: "Integrado",
  "ca-ES": "Integrat",
  "gl-ES": "Integrado",
};

// Every entry in BUILT_IN_ROLE_NAMES is reserved when a venue names a custom role.
export const PERSON_ROLE_NAMES = {
  staff: { ...BUILT_IN_ROLE_NAMES.staff, "ca-ES": "Personal", "gl-ES": "Persoal" },
  supervisor: { ...BUILT_IN_ROLE_NAMES.supervisor, "ca-ES": "Supervisor", "gl-ES": "Supervisor" },
  manager: { ...BUILT_IN_ROLE_NAMES.manager, "ca-ES": "Responsable", "gl-ES": "Responsable" },
  admin: { ...BUILT_IN_ROLE_NAMES.admin, "ca-ES": "Administrador", "gl-ES": "Administrador" },
} as const satisfies Record<
  keyof typeof BUILT_IN_ROLE_NAMES,
  Record<"en" | "es" | "ca-ES" | "gl-ES", string>
>;

type RoleName = { builtInKey: keyof typeof PERSON_ROLE_NAMES | null; name: string | null };

export function shownRoleName(
  role: RoleName,
  venueRoles: readonly RoleName[],
  locale: string,
): { name: string; qualifier?: string; label: string } {
  if (role.builtInKey === null) return { name: role.name!, label: role.name! };
  const name = pickStaffText(PERSON_ROLE_NAMES[role.builtInKey], locale);
  const key = foldForUniqueness(name);
  const clash = venueRoles.some(
    (other) =>
      other.builtInKey === null && other.name !== null && foldForUniqueness(other.name) === key,
  );
  if (!clash) return { name, label: name };
  const qualifier = pickStaffText(BUILT_IN_LABEL, locale);
  return { name, qualifier, label: `${name} (${qualifier.toLowerCase()})` };
}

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
