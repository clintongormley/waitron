import type { CollectionAvailability } from "./customer-menu-place.js";

export function selectedCollection<T extends CollectionAvailability>(
  choices: T | T[],
  departmentId?: string,
) {
  if (Array.isArray(choices))
    return departmentId ? choices.find((item) => item.departmentId === departmentId) : undefined;
  if (departmentId && choices.departmentId !== departmentId) return;
  return { ...choices, departmentName: undefined };
}
