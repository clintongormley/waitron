import { decodePathSegment, encodePathSegment } from "@waitron/ui";

export type RotaViewName = "week" | "month";

export const rotaFields = {
  view: "view",
  week: "week",
  month: "month",
  area: "area",
  painter: "painter",
  season: "season",
  "special-day": "special-day",
} as const;

export function rotaPath(view: RotaViewName, params: Readonly<Record<string, string>> = {}) {
  const pairs = Object.entries(params)
    .filter(([key]) => key !== "view" && Object.hasOwn(rotaFields, key))
    .flatMap(([key, value]) => [key, encodePathSegment(value)]);
  return ["/rota", "view", view, ...pairs].join("/");
}

export function rewriteCalendarRotaPath(pathname: string): string | undefined {
  const [, page, label, view, ...pairs] = pathname.split("/");
  if (!page || label !== "view" || !view) return;
  let oldView: string;
  try {
    if (decodePathSegment(page) !== "opening-hours") return;
    oldView = decodePathSegment(view);
  } catch {
    return;
  }
  if (oldView !== "rota" && oldView !== "staffing") return;
  const params: Record<string, string> = {};
  for (let index = 0; index + 1 < pairs.length; index += 2) {
    try {
      const key = decodePathSegment(pairs[index]!);
      if (Object.hasOwn(rotaFields, key)) params[key] = decodePathSegment(pairs[index + 1]!);
    } catch {
      // A malformed pair cannot name a selection. Keep the other pairs.
    }
  }
  return rotaPath(oldView === "rota" ? "week" : "month", params);
}
