import { html, type TemplateResult } from "lit";
import { deleteTargetName, type DeleteImpactItem } from "@waitron/shared";
import { encodePathSegment } from "@waitron/ui";
import type { DeleteDialogSummaryCopy } from "@waitron/ui";
import { codeOf } from "@waitron/dashboard-kit";
import type { StationDeleteImpact } from "../station-delete-settings.js";
import type { StationDeleteRoute } from "../station-delete-routing.js";
import { DEFAULT_ROUTE_ADDRESS } from "../routing-types.js";
import { format } from "./hours-view.js";
import { listOf, nameListParts } from "./painter-labels.js";
import { routeCellPath } from "./routing-grid-model.js";
import { t } from "./strings.js";

export const DEFAULT_CELL_PATH = routeCellPath(DEFAULT_ROUTE_ADDRESS);

const work = (count: number) =>
  format(count === 1 ? "prep.delete_work_one" : "prep.delete_work", { count: String(count) });

function withLinks(key: Parameters<typeof t>[0], values: Record<string, string | TemplateResult>) {
  return html`${t(key)
    .split(/\{(\w+)\}/)
    .map((part, index) => (index % 2 === 0 ? part : values[part]))}`;
}

function routeLine(route: StationDeleteRoute) {
  const { names, zones, periods, source, destination } = route;
  const label =
    names.length <= 4
      ? listOf(names)
      : format("prep.delete_more_names", {
          names: names.slice(0, 4).join(", "),
          count: String(names.length - 4),
        });
  const place =
    zones.length > 0
      ? format("prep.delete_routes_in", { names: label, zones: listOf(zones) })
      : label;
  const when =
    periods.length === 0
      ? ""
      : format(route.fromOtherStation ? "prep.delete_route_removed_at" : "prep.delete_route_at", {
          periods: listOf(periods),
        });
  const dishes = `${when}${place}`;
  if (destination === null) return format("prep.delete_routes_ask", { dishes });
  if (destination.kind === "no_preparation")
    return format("prep.delete_routes_no_prep", { dishes });
  let reason = t("routing.editor_reason_default");
  if (source?.kind === "disabled") {
    reason = format("routing.editor_reason_disabled", { station: source.name });
  } else if (source && source.kind !== "default") {
    const row =
      source.name ??
      t(source.kind === "no_category" ? "routing.no_category" : "routing.all_categories");
    reason =
      source.zone === null
        ? format(
            names.includes(row) ? "routing.editor_reason_every" : "routing.editor_reason_category",
            { row },
          )
        : format("routing.editor_reason_category_zone", { row, zone: source.zone });
  }
  return withLinks(names.length === 1 ? "prep.delete_route_one" : "prep.delete_route_many", {
    dishes,
    station: html`<strong>${destination.name}</strong>`,
    reason,
  });
}

function workLine(item: DeleteImpactItem) {
  const key =
    item.key === "station_unsent_lines"
      ? "prep.delete_station_unsent_lines"
      : "prep.delete_station_draft_lines";
  return format(item.count === 1 ? `${key}_one` : key, { count: String(item.count) });
}

const settingKeys = {
  staff_roles: "prep.delete_station_staff_roles",
  station_printers: "prep.delete_station_printers",
  station_made_here: "prep.delete_station_made_here",
  station_routing_cells: "prep.delete_station_routing_cells",
  station_routing_periods: "prep.delete_station_routing_periods",
  station_last_orders: "prep.delete_station_last_orders",
  station_profile_screens: "prep.delete_station_profile_screens",
  station_daily_states: "prep.delete_station_daily_states",
  station_daily_destinations: "prep.delete_station_daily_destinations",
  station_closed_defaults: "prep.delete_station_closed_defaults",
} as const;

function settingLine(item: DeleteImpactItem) {
  const key = settingKeys[item.key as keyof typeof settingKeys];
  return format(item.count === 1 ? `${key}_one` : key, {
    count: String(item.count),
    names: listOf(
      item.targets.map((target) => deleteTargetName(target, t("venue.delete_mark_deleted"))),
    ),
  });
}

export function stationDeleteCopy(
  name: string,
  preview: StationDeleteImpact | null,
  navigate: (event: MouseEvent) => void,
): DeleteDialogSummaryCopy {
  const link = (href: string, label: string) =>
    html`<a data-own-click href=${href} @click=${navigate}>${label}</a>`;
  return {
    heading: format("prep.delete_heading", { station: name }),
    refusals: t("prep.delete_refusals"),
    ends: t("venue.delete_ends"),
    cancel: t("prep.cancel"),
    confirm: format("prep.delete_named", { station: name }),
    retry: t("prep.delete_retry"),
    loading: t("prep.delete_loading"),
    beforeRefusals: ({ refusals }) => {
      const isDefault = refusals.some(({ code }) => code === "station.is_default");
      const count =
        refusals.find(({ code }) => code === "station.screen_in_use")?.targets.length ?? 0;
      if (count === 0)
        return isDefault ? format("prep.delete_default_reason", { station: name }) : "";
      const screens = format(
        count === 1 ? "prep.delete_screen_reason_one" : "prep.delete_screen_reason",
        { count: String(count) },
      );
      const key =
        count === 1 ? "prep.delete_default_and_screens_one" : "prep.delete_default_and_screens";
      return format(isDefault ? key : "prep.delete_screen_only", { station: name, screens });
    },
    summary: (impact) => {
      if (impact.refusals.length) return { sentence: "", ends: [] };
      const paragraphs = (preview?.routes ?? []).map(routeLine);
      const settings: string[] = [];
      const work: string[] = [];
      let roles = "";
      for (const item of impact.removes) {
        if (item.key === "station_unsent_lines" || item.key === "station_draft_lines")
          work.push(workLine(item));
        else if (item.key === "station_printers" || item.key === "station_profile_screens")
          paragraphs.push(settingLine(item));
        else if (item.key === "staff_roles") roles = settingLine(item);
        else settings.push(settingLine(item));
      }
      if (settings.length || roles) {
        const other = settings.length
          ? format("prep.delete_other_settings", { settings: listOf(settings) })
          : "";
        paragraphs.push(
          format("prep.delete_settings", {
            settings: listOf([other, roles].filter(Boolean)),
          }),
        );
      }
      if (work.length) paragraphs.push(work.join(" "));
      const [sentence = "", ...remaining] = paragraphs;
      return {
        sentence,
        paragraphs: remaining,
        ends: [],
        irreversible: t("prep.delete_irreversible"),
      };
    },
    refusal: (item) => {
      if (item.code === "station.is_default")
        return withLinks("prep.delete_default_link", {
          cell: link(
            DEFAULT_CELL_PATH,
            format("routing.cell_place", {
              row: t("routing.all_categories"),
              zone: t("routing.every_zone"),
            }),
          ),
        });
      if (item.code !== "station.screen_in_use") return work(Number(item.params.count));
      const targets = preview?.refusals.find(({ code }) => code === item.code)?.targets ?? [];
      const pieces = nameListParts(targets.map(({ name }) => name));
      let index = 0;
      const devices = html`${pieces.map((part) => {
        if (part.type === "literal") return part.value;
        const profileId = targets[index++]?.profileId;
        return profileId === undefined
          ? part.value
          : link(
              `/device-profiles/profile/${encodePathSegment(profileId)}/view/kitchen`,
              part.value,
            );
      })}`;
      return withLinks(targets.length === 1 ? "prep.delete_screens_one" : "prep.delete_screens", {
        devices,
      });
    },
  };
}

export function stationDeleteError(error: unknown): string {
  const code = codeOf(error);
  if (code === "station.is_default") return t("prep.delete_default");
  if (code === "station.screen_in_use")
    return t(
      (error as { params?: { count?: number } }).params?.count === 1
        ? "prep.delete_screen_error_one"
        : "prep.delete_screen_error",
    );
  if (code === "station.work_in_progress")
    return work((error as { params: { count: number } }).params.count);
  return t("prep.save_error");
}
