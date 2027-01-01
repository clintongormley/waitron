import { encodePathSegment } from "@waitron/ui";

export type RotaViewName = "week" | "month" | "year";

export const rotaFields = {
  view: "view",
  week: "week",
  month: "month",
  year: "year",
  area: "area",
  by: "by",
  shift: "shift",
  leave: "leave",
  painter: "painter",
  date: "date",
  season: "season",
  "special-day": "special-day",
} as const;

export function rotaPath(view: RotaViewName, params: Readonly<Record<string, string>> = {}) {
  const pairs = Object.entries(params)
    .filter(([key]) => key !== "view" && Object.hasOwn(rotaFields, key))
    .flatMap(([key, value]) => [key, encodePathSegment(value)]);
  return ["/rota", "view", view, ...pairs].join("/");
}
