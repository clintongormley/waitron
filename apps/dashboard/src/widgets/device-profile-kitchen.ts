import { type TemplateResult, css, html, nothing } from "lit";
import type {
  KitchenScreenKind,
  ProfileKitchenScreen,
  ProfileKitchenScreens,
} from "../api/devices-api.js";
import { KITCHEN_SCREEN_KINDS } from "../api/devices-api.js";
import type { CapabilityFlag } from "../device-profile-types.js";
import { t } from "../i18n/t.js";
import { radioChoiceStyles, renderRadioChoices } from "./radio-choice-row.js";
import { renderGroupError, renderSwitchGroup } from "./device-profile-switch-group.js";

export const KITCHEN_NAVIGATION = {
  station: "show-station",
  pass: "show-expo",
  pass_monitor: "show-expo",
} as const;

export function kitchenScreenKind(screens: ProfileKitchenScreens) {
  return KITCHEN_SCREEN_KINDS.find((kind) => screens[kind] !== undefined);
}

export function tillKitchenKind(screens: ProfileKitchenScreens, capabilities: readonly string[]) {
  const kind = kitchenScreenKind(screens);
  return kind !== undefined && capabilities.includes(KITCHEN_NAVIGATION[kind]) ? kind : undefined;
}

export const KITCHEN_ACTIONS = {
  station: [
    { flag: "prepare-orders", label: "device_profiles.till.marks_ready" },
    { flag: "take-orders", label: "device_profiles.kitchen_action.move" },
  ],
  pass: [{ flag: "run-the-pass", label: "device_profiles.till.pass_actions" }],
  pass_monitor: [],
} as const;

export function kitchenActionEnabled(flag: CapabilityFlag, capabilities: readonly string[]) {
  return (
    capabilities.includes(flag) &&
    (flag !== "run-the-pass" || capabilities.includes("prepare-orders"))
  );
}

type ListKey = "stationIds" | "zoneIds";

interface ListEntry {
  id: string;
  name: string;
  active: boolean;
}

export interface KitchenListsProps {
  kind: KitchenScreenKind;
  slug: string;
  stationsField: string;
  zonesField: string | null;
  scope: ProfileKitchenScreen;
  stations: readonly ListEntry[];
  zones: readonly ListEntry[];
  stationsError: string | undefined;
  zonesError: string | undefined;
  onEveryStation: (event: CustomEvent<{ checked: boolean }>) => void;
  onEveryZone: (event: CustomEvent<{ checked: boolean }>) => void;
  onListed: (event: CustomEvent<{ checked: boolean }>, key: ListKey, id: string) => void;
  onShowOtherStations: (event: CustomEvent<{ checked: boolean }>) => void;
}

interface KitchenScreensProps {
  selected: KitchenScreenKind | undefined;
  error: string;
  lists: KitchenListsProps | undefined;
  onKind: (kind: KitchenScreenKind | undefined) => void;
  kitchenDisplay?: boolean;
  passActions?: TemplateResult;
}

function listChoices(
  all: readonly ListEntry[],
  listed: readonly string[],
): { id: string; label: string; on: boolean }[] {
  return all
    .filter((entry) => entry.active)
    .map((entry) => ({
      id: entry.id,
      label: entry.name,
      on: listed.includes(entry.id),
    }));
}

/** "Every station", or a switch per station; for a pass screen or monitor the same for zones. */
function renderKindLists(
  {
    kind,
    slug,
    stationsField,
    zonesField,
    scope,
    stations,
    zones,
    stationsError,
    zonesError,
    onEveryStation,
    onEveryZone,
    onListed,
    onShowOtherStations,
  }: KitchenListsProps,
  extra: TemplateResult | typeof nothing = nothing,
): TemplateResult {
  const list = (
    key: ListKey,
    field: string,
    error: string | undefined,
    every: {
      test: string;
      label: string;
      handler: (e: CustomEvent<{ checked: boolean }>) => void;
    },
    all: readonly ListEntry[],
    item: string,
    heading: string,
  ) => {
    const listed = scope[key];
    return renderSwitchGroup(
      `profile-${slug}-${key === "stationIds" ? "stations" : "zones"}`,
      heading,
      error,
      [
        html`<wt-switch
          data-test=${every.test}
          name=${field}
          label=${every.label}
          .checked=${listed === null}
          @wt-change=${every.handler}
        ></wt-switch>`,
        ...(key === "stationIds" && listed?.length === 0
          ? [
              html`<p class="hint" data-test="empty-station-selection">
                ${t("devices.empty_station_selection")}
              </p>`,
            ]
          : []),
        ...(listed === null
          ? []
          : listChoices(all, listed).map(
              (choice) =>
                html`<wt-switch
                  data-test="profile-${slug}-${item}-${choice.id}"
                  name=${field}
                  label=${choice.label}
                  .checked=${choice.on}
                  @wt-change=${(e: CustomEvent<{ checked: boolean }>) =>
                    onListed(e, key, choice.id)}
                ></wt-switch>`,
            )),
      ],
    );
  };
  return html`<div class="nested" data-test="profile-${slug}-lists">
    ${list(
      "stationIds",
      stationsField,
      stationsError,
      {
        test: `profile-${slug}-every-station`,
        label: t("device_profiles.every_station"),
        handler: onEveryStation,
      },
      stations,
      "station",
      t("device_profiles.kitchen_stations"),
    )}
    ${
      zonesField === null
        ? nothing
        : list(
            "zoneIds",
            zonesField,
            zonesError,
            {
              test: `profile-${slug}-every-zone`,
              label: t("device_profiles.every_zone_venue"),
              handler: onEveryZone,
            },
            zones,
            "zone",
            t("device_profiles.kitchen_zones"),
          )
    }
    ${extra}
    ${
      kind === "station"
        ? nothing
        : html`<wt-switch
            data-test="profile-${slug}-other-stations"
            name="showNonPassStations"
            label=${t("device_profiles.show_other_stations")}
            .checked=${scope.showNonPassStations ?? true}
            @wt-change=${onShowOtherStations}
          ></wt-switch>`
    }
  </div>`;
}

export const tillKitchenChoiceStyles = [
  radioChoiceStyles,
  css`
    .till-kitchen-choices {
      min-inline-size: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    .till-kitchen-choices .nested:has(+ .radio-choice) {
      margin-block-end: var(--wt-space-5);
    }
  `,
];

export function renderTillKitchenChoice({
  selected,
  error,
  lists,
  onKind,
  passActions,
  kitchenDisplay = false,
}: KitchenScreensProps): TemplateResult {
  return html`<fieldset
    class="till-kitchen-choices"
    data-test="profile-kitchen-choice"
    aria-labelledby=${kitchenDisplay ? "profile-kitchen-heading" : nothing}
  >
    ${kitchenDisplay ? nothing : html`<legend class="hint">${t("device_profiles.till.kitchen_question")}</legend>`}
    ${renderRadioChoices({
      name: "kitchenScreens",
      selected: selected ?? "",
      choices: (kitchenDisplay ? KITCHEN_SCREEN_KINDS : [undefined, ...KITCHEN_SCREEN_KINDS]).map(
        (kind) => ({
          value: kind ?? "",
          label:
            kind === undefined
              ? t("device_profiles.till.kitchen_none")
              : t(`device_profiles.kitchen_screen.${kind}`),
          hint:
            kitchenDisplay && kind === "station"
              ? t("device_profiles.kitchen_hint.station")
              : t(`device_profiles.till.kitchen_hint.${kind ?? "none"}`),
          test: `profile-kitchen-choice-${kind ?? "none"}`,
          details:
            kind === selected && lists !== undefined
              ? renderKindLists(lists, kind === "pass" ? passActions : undefined)
              : undefined,
        }),
      ),
      errorId: error ? "profile-kitchen-choice-error" : undefined,
      onChoice: (value) => onKind(KITCHEN_SCREEN_KINDS.find((kind) => kind === value)),
      onReselect: kitchenDisplay ? undefined : () => onKind(selected),
    })}
    ${renderGroupError("profile-kitchen-choice", error)}
  </fieldset>`;
}
