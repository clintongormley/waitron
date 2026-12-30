import { areaKey, type AreaRef } from "../slots.js";
import { t } from "./strings.js";

export function areaOptions(areas: readonly { area: AreaRef; name: string }[]) {
  const group = (kind: string) =>
    kind === "department" ? t("staffing.painter.departments") : t("staffing.painter.stations");
  return [...areas]
    .sort((a, b) => Number(a.area.kind === "station") - Number(b.area.kind === "station"))
    .map(({ area, name }) => ({ value: areaKey(area), label: name, group: group(area.kind) }));
}
