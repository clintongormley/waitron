import { mayOpenRule } from "../access-rule.js";
import { html, type TemplateResult } from "lit";
import type { DashboardApi } from "../api/client.js";
import type { StringKey } from "../i18n/strings.js";
import type {
  DashboardRequest,
  VenueConnectionFailure,
  DashboardPermissionContinuation,
} from "@waitron/dashboard-kit";
import type { VenueSettingsTab } from "./venue-settings-screen.js";
import { HoursApi } from "../api/hours.js";
import "./venue-staff-hours-panel.js";
import "./venue-details-panel.js";
import "./venue-defaults-panel.js";
import "./venue-languages-panel.js";
import "./venue-payments-panel.js";
import "./venue-privacy-panel.js";

interface CoreSettingsPanel {
  key: string;
  tab: VenueSettingsTab;
  requiresPermission: string;
  render(
    api: DashboardApi,
    canConfigure: boolean,
    lateRefusalFor: (key: StringKey) => () => void,
    canTranslate: boolean,
    request: DashboardRequest,
    onConnectionFailure?: VenueConnectionFailure,
    continuation?: DashboardPermissionContinuation,
    changeTaxDetails?: () => void,
  ): TemplateResult;
}

export const CORE_SETTINGS_PANELS: readonly CoreSettingsPanel[] = [
  ...(["business", "venue"] as const).map((section): CoreSettingsPanel => ({
    key: section,
    tab: section,
    requiresPermission: "venue.view",
    render: (
      api,
      canConfigure,
      lateRefusalFor,
      _canTranslate,
      _request,
      onConnectionFailure,
      continuation,
      changeTaxDetails,
    ) =>
      html`<dashboard-venue-details-panel
        .section=${section}
        .changeTaxDetails=${changeTaxDetails}
        .permissionContinuation=${continuation}
        .api=${api}
        .lateRefusalFor=${lateRefusalFor}
        .readOnly=${!canConfigure}
        .onConnectionFailure=${onConnectionFailure}
      ></dashboard-venue-details-panel>`,
  })),
  {
    key: "defaults",
    tab: "venue",
    requiresPermission: "venue.view",
    render: (api, canConfigure, _lateRefusalFor, _canTranslate, _request, onConnectionFailure) =>
      html`<dashboard-venue-defaults-panel
        .api=${api}
        .readOnly=${!canConfigure}
        .onConnectionFailure=${onConnectionFailure}
      ></dashboard-venue-defaults-panel>`,
  },
  {
    key: "payments",
    tab: "venue",
    requiresPermission: "hardware.manage",
    render: (api, canConfigure, _lateRefusalFor, _canTranslate, _request, onConnectionFailure) =>
      html`<dashboard-venue-payments-panel
        .canConfigure=${canConfigure}
        .api=${api}
        .onConnectionFailure=${onConnectionFailure}
      ></dashboard-venue-payments-panel>`,
  },
  {
    key: "staff-hours",
    tab: "venue",
    requiresPermission: "system.manage",
    render: (api, _configure, _late, _translate, request, onConnectionFailure) =>
      html`<dashboard-venue-staff-hours-panel
        .api=${new HoursApi(request, api.liveData)}
        .onConnectionFailure=${onConnectionFailure}
      ></dashboard-venue-staff-hours-panel>`,
  },
  {
    key: "privacy",
    tab: "venue",
    requiresPermission: "venue.view",
    render: (api, canConfigure, _lateRefusalFor, _canTranslate, _request, onConnectionFailure) =>
      html`<dashboard-venue-privacy-panel
        .api=${api}
        .readOnly=${!canConfigure}
        .onConnectionFailure=${onConnectionFailure}
      ></dashboard-venue-privacy-panel>`,
  },
  {
    key: "languages",
    tab: "languages",
    requiresPermission: "venue.view",
    render: (api, canConfigure, _lateRefusalFor, canTranslate) =>
      html`<dashboard-venue-languages-panel
        .api=${api}
        .readOnly=${!canConfigure}
        .canTranslate=${canTranslate}
      ></dashboard-venue-languages-panel>`,
  },
];

export function coreSettingsPanels(
  api: DashboardApi,
  request: DashboardRequest,
  permissions: readonly string[],
  modules: readonly string[],
  lateRefusalFor: (key: StringKey) => () => void,
  continuation: DashboardPermissionContinuation,
  changeTaxDetails?: () => void,
) {
  return CORE_SETTINGS_PANELS.filter(
    (panel) =>
      mayOpenRule(permissions, panel) &&
      (panel.key !== "staff-hours" || modules.includes("workforce")),
  ).map((panel) => ({
    key: panel.key,
    tab: panel.tab,
    order: 0,
    render: (onConnectionFailure?: VenueConnectionFailure) =>
      panel.render(
        api,
        permissions.includes("venue.configure"),
        lateRefusalFor,
        permissions.includes("menu.manage"),
        request,
        onConnectionFailure,
        continuation,
        changeTaxDetails,
      ),
  }));
}
