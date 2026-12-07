import { tableNoMatches } from "@waitron/dashboard-kit";
import { foldForSearch, textSearch } from "@waitron/shared";
import { encodePathSegment, rowActionTail, type DataTableColumn } from "@waitron/ui";
import { css, html, nothing, type TemplateResult } from "lit";
import type {
  DeviceProfile,
  ProfileKitchenScreens,
  ProfileScopeChoices,
} from "../api/devices-api.js";
import { KITCHEN_SCREEN_KINDS } from "../api/devices-api.js";
import type { Station } from "../api/kitchen-api.js";
import {
  CAPABILITY_FLAGS,
  PROFILE_ACTIONS,
  isSharedDisplay,
  sharedDisplayMay,
  type CapabilityFlag,
} from "../device-profile-types.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { devicesAddress } from "../navigation.js";
import { KITCHEN_NAVIGATION, tillKitchenKind } from "../widgets/device-profile-kitchen.js";
import { phoneRow, phoneRowStyles } from "../widgets/phone-row.js";

export const deviceProfilesListStyles = [
  phoneRowStyles,
  css`
    wt-data-table::part(profile-line) {
      display: block;
      overflow-wrap: anywhere;
    }

    :host(:not([phone-rows])) wt-data-table::part(profile-identity) {
      white-space: nowrap;
    }

    wt-data-table::part(profile-device-link),
    wt-data-table::part(profile-device-status) {
      white-space: nowrap;
    }

    wt-data-table::part(profile-device-link) {
      display: inline-flex;
      align-items: center;
      min-block-size: var(--wt-tap-min);
      min-inline-size: var(--wt-tap-min);
      color: var(--wt-color-primary-text);
    }

    :host([phone-rows]) wt-data-table::part(profile-device-link) {
      /* Extend the target below its text so the title above it still opens the profile. */
      box-sizing: border-box;
      align-items: flex-start;
      padding-block-start: var(--wt-space-1);
      margin-block: calc(-1 * var(--wt-space-1)) calc(1lh + var(--wt-space-1) - var(--wt-tap-min));
    }

    wt-data-table::part(profile-device-link):focus-visible {
      outline: var(--wt-focus-ring);
      outline-offset: var(--wt-focus-offset);
    }

    wt-data-table::part(profile-device-status) {
      color: var(--wt-color-text-muted);
    }
  `,
];

const PHONE_HIDDEN = ["formFactor", "scope", "capabilities", "used-by"];
const SEPARATOR = "\u00a0· ";
const SUMMARY_LENGTH = 5;
const SHORT_CAPABILITIES: Partial<Record<CapabilityFlag, StringKey>> = {
  "take-orders": "device_profiles.list.orders",
  "take-cash": "device_profiles.list.cash",
  "integrated-card-payment": "device_profiles.list.cards",
  "hand-keyed-card-payment": "device_profiles.list.cards",
  "print-receipt": "device_profiles.printer_job.receipt",
  "open-cash-drawer": "device_profiles.printer_job.cash_drawer",
  "prepare-orders": "device_profiles.list.ready",
  "hand-over-orders": "device_profiles.list.hand_over",
};

interface DeviceProfilesList {
  profiles: DeviceProfile[];
  scopeChoices: ProfileScopeChoices | null;
  scopeUnavailable: boolean;
  stations: Station[] | null;
  stationsUnavailable: boolean;
  kitchenScreens: { profileId: string; screens: ProfileKitchenScreens }[] | null;
  kitchenScreensUnavailable: boolean;
  usage?: ReadonlyMap<string, string[]> | "loading" | "unavailable";
  tillCapabilityOrder: readonly CapabilityFlag[];
  phone: boolean;
  loading: boolean;
  search: string;
  onSearch: (value: string) => void;
  onEdit: (id: string, fromMenu?: boolean) => void;
  onCopy: (profile: DeviceProfile) => void;
  onDelete: (profile: DeviceProfile, event: Event) => void;
}

function namedScope(
  ids: readonly string[] | null,
  nameOf: (id: string) => string | undefined,
  labels: { every: StringKey; none: StringKey },
  inSentence = false,
): string {
  if (ids?.length) {
    const names = ids.map(nameOf);
    if (names.every((name) => name !== undefined)) return names.join(", ");
  }
  const label = t(
    ids === null
      ? labels.every
      : ids.length === 0
        ? labels.none
        : "device_profiles.scope_unavailable",
  );
  return inSentence ? label.toLocaleLowerCase(currentLocale()) : label;
}

const ZONES = {
  every: "device_profiles.every_zone_venue",
  none: "device_profiles.no_zones",
} as const;
const STATIONS = {
  every: "device_profiles.every_station",
  none: "device_profiles.list.no_stations",
} as const;

function zonesSummary(
  context: DeviceProfilesList,
  ids: readonly string[] | null,
  departmentId?: string,
  inSentence = false,
): string {
  if (ids?.length && context.scopeChoices === null && !context.scopeUnavailable) {
    const loading = t("device_profiles.scope_loading");
    return inSentence ? loading.toLocaleLowerCase(currentLocale()) : loading;
  }
  return namedScope(
    ids,
    (id) => {
      const zone = context.scopeChoices?.zones.find(
        (zone) =>
          zone.id === id && (departmentId === undefined || zone.departmentId === departmentId),
      );
      if (zone === undefined) return undefined;
      return zone.active ? zone.name : `${zone.name} (${t("device_profiles.zone_disabled_mark")})`;
    },
    ZONES,
    inSentence,
  );
}

function stationSummary(context: DeviceProfilesList, ids: readonly string[] | null): string {
  if (ids?.length && context.stations === null && !context.stationsUnavailable)
    return t("device_profiles.scope_loading").toLocaleLowerCase(currentLocale());
  const stations = context.stationsUnavailable ? null : context.stations;
  return namedScope(
    ids,
    (id) => stations?.find((station) => station.id === id)?.name,
    STATIONS,
    true,
  );
}

function scopeSummary(
  context: DeviceProfilesList,
  profile: DeviceProfile,
  screens: ProfileKitchenScreens | undefined,
): string {
  if (!isSharedDisplay(profile.formFactor)) {
    if (context.scopeUnavailable) return t("device_profiles.scope_unavailable");
    if (context.scopeChoices === null) return t("device_profiles.scope_loading");
    const department = context.scopeChoices.departments.find(
      ({ id }) => id === profile.departmentId,
    );
    if (!department) return t("device_profiles.department_unavailable");
    return zonesSummary(context, profile.allowedZoneIds, department.id);
  }
  if (context.kitchenScreensUnavailable) return t("device_profiles.scope_unavailable");
  if (context.kitchenScreens === null) return t("device_profiles.scope_loading");
  const parts = KITCHEN_SCREEN_KINDS.flatMap((kind) => {
    const scope = screens?.[kind];
    if (!scope) return [];
    const stations = stationSummary(context, scope.stationIds);
    if (kind === "station") return [`${t("device_profiles.list.station")}: ${stations}`];
    return [
      `${t(`device_profiles.kitchen_screen.${kind}`)}: ${stations}, ${zonesSummary(context, scope.zoneIds, undefined, true)}`,
    ];
  });
  return parts.length ? parts.join(SEPARATOR) : t("device_profiles.kitchen_screen.none");
}

function capabilityLabels(
  context: DeviceProfilesList,
  profile: DeviceProfile,
  screens: ProfileKitchenScreens | undefined,
) {
  const display = isSharedDisplay(profile.formFactor);
  const kind = !display && screens ? tillKitchenKind(screens, profile.capabilities) : undefined;
  const known = CAPABILITY_FLAGS.filter((flag) => {
    if (!profile.capabilities.includes(flag)) return false;
    if (display) return true;
    if (flag === "run-the-pass") return kind === "pass";
    if (flag === "show-station" || flag === "show-expo")
      return kind !== undefined && flag === KITCHEN_NAVIGATION[kind];
    return true;
  });
  const order = display ? PROFILE_ACTIONS.filter(sharedDisplayMay) : context.tillCapabilityOrder;
  const labels = [
    ...new Set(
      order.flatMap((flag) => {
        if (flag === "run-the-pass" && !display)
          return kind === undefined ? [] : [t(`device_profiles.kitchen_screen.${kind}`)];
        return known.includes(flag)
          ? [t(SHORT_CAPABILITIES[flag] ?? `device_profiles.capability.${flag}`)]
          : [];
      }),
    ),
  ];
  const extra = labels.length - SUMMARY_LENGTH;
  const compact = labels.slice(0, SUMMARY_LENGTH);
  if (extra > 0) compact.push(fill("device_profiles.more_capabilities", { count: String(extra) }));
  return {
    compact: compact.join(SEPARATOR) || t("device_profiles.no_capabilities"),
    full: [
      ...new Set([...labels, ...known.map((flag) => t(`device_profiles.capability.${flag}`))]),
    ].join(SEPARATOR),
  };
}

function actionsColumn(context: DeviceProfilesList): DataTableColumn<DeviceProfile> {
  return {
    key: "actions",
    label: t("device_profiles.row_actions"),
    pinned: "end",
    cell: (profile) =>
      html`<wt-row-actions
        align="end"
        label=${`${t("device_profiles.row_actions")}: ${profile.name}`}
      >
        <wt-button
          icon="menu-edit"
          data-test=${`edit-${profile.id}`}
          @click=${() => context.onEdit(profile.id, true)}
          >${t("action.edit")}</wt-button
        >
        <wt-button
          icon="menu-copy"
          data-test=${`duplicate-${profile.id}`}
          @click=${() => context.onCopy(profile)}
          >${t("device_profiles.duplicate")}</wt-button
        >
        ${rowActionTail(true, [
          html`<wt-button
            icon="menu-delete"
            variant="danger"
            data-test=${`delete-${profile.id}`}
            @click=${(event: Event) => context.onDelete(profile, event)}
            >${t("action.delete_dialog")}</wt-button
          >`,
        ])}
      </wt-row-actions>`,
  };
}

function usedBy(id: string, usage: NonNullable<DeviceProfilesList["usage"]>): TemplateResult {
  const count = typeof usage === "string" ? 0 : (usage.get(id)?.length ?? 0);
  if (count > 0)
    return html`<a part="profile-device-link" href=${devicesAddress(id)}>
      ${count === 1 ? t("device_profiles.one_device") : fill("device_profiles.device_count", { count: String(count) })}
    </a>`;
  const label =
    usage === "loading"
      ? "device_profiles.scope_loading"
      : usage === "unavailable"
        ? "device_profiles.scope_unavailable"
        : "device_profiles.not_used";
  return html`<span part="profile-device-status">${t(label)}</span>`;
}

function profileColumns(context: DeviceProfilesList): DataTableColumn<DeviceProfile>[] {
  const { usage } = context;
  const search = textSearch(context.search);
  const summaries = new Map(
    context.profiles.map((profile) => {
      const screens = context.kitchenScreensUnavailable
        ? undefined
        : context.kitchenScreens?.find((entry) => entry.profileId === profile.id)?.screens;
      const kind = t(`device_profiles.kind.${profile.formFactor}`);
      const scope = scopeSummary(context, profile, screens);
      const caps = capabilityLabels(context, profile, screens);
      return [profile, { kind, scope, caps }] as const;
    }),
  );
  const summary = (profile: DeviceProfile) => summaries.get(profile)!;
  const matches = (parts: string[]) =>
    !search || search.rank(parts.map(foldForSearch)) !== undefined;
  return [
    {
      key: "name",
      label: t("device_profiles.name"),
      searchValue: (profile) => profile.name,
      sortValue: (profile) => profile.name,
      cell: (profile) => {
        const name = html`<span
          part="profile-line profile-identity"
          data-test=${`profile-name-${profile.id}`}
          >${profile.name}</span
        >`;
        if (!context.phone) return name;
        const { kind, scope, caps } = summary(profile);
        const kitchen = isSharedDisplay(profile.formFactor);
        let details = kitchen ? scope : caps.compact;
        if (!matches([profile.name, kind, details])) {
          if (kitchen) details = `${scope}${SEPARATOR}${caps.full}`;
          else if (matches([profile.name, kind, caps.full])) details = caps.full;
          else if (matches([profile.name, kind, caps.compact, scope]))
            details = `${caps.compact}${SEPARATOR}${scope}`;
          else details = `${caps.full}${SEPARATOR}${scope}`;
        }
        return phoneRow({
          title: name,
          end: "",
          detail: html`<span part="profile-line"
              >${kind}${usage === undefined ? nothing : html`${SEPARATOR}${usedBy(profile.id, usage)}`}</span
            ><span part="profile-line">${details}</span>`,
        });
      },
    },
    {
      key: "formFactor",
      label: t("device_profiles.kind"),
      searchValue: (profile) => summary(profile).kind,
      cell: (profile) => html`<span part="profile-identity">${summary(profile).kind}</span>`,
    },
    {
      key: "scope",
      label: t("device_profiles.where_serves"),
      searchValue: (profile) => summary(profile).scope,
      cell: (profile) =>
        html`<span part="profile-line" data-test=${`profile-scope-${profile.id}`}
          >${summary(profile).scope}</span
        >`,
    },
    {
      key: "capabilities",
      label: t("device_profiles.tab.capabilities"),
      searchValue: (profile) => summary(profile).caps.full || summary(profile).caps.compact,
      cell: (profile) => {
        const { kind, scope, caps } = summary(profile);
        return html`<span part="profile-line" data-test=${`profile-caps-${profile.id}`}
          >${matches([profile.name, kind, scope, caps.compact]) ? caps.compact : caps.full}</span
        >`;
      },
    },
    ...(usage === undefined
      ? []
      : [
          {
            key: "used-by",
            label: t("device_profiles.used_by"),
            cell: (profile: DeviceProfile) => usedBy(profile.id, usage),
          },
        ]),
    actionsColumn(context),
  ];
}

export function renderDeviceProfilesTable(context: DeviceProfilesList): TemplateResult {
  return html`<wt-data-table
    aria-label=${t("device_profiles.title")}
    noMatchesMessage=${tableNoMatches()}
    emptyMessage=${t("device_profiles.empty")}
    viewKey="waitron.device-profiles.table"
    customiseColumnsLabel=${t("table.customise_columns")}
    customiseLabel=${t("table.customise")}
    restoreColumnsLabel=${t("table.restore_columns")}
    doneLabel=${t("table.done")}
    moveColumnLabel=${t("table.move_column")}
    showColumnLabel=${t("table.show_column")}
    hideColumnLabel=${t("table.hide_column")}
    alwaysShownColumnLabel=${t("table.column_always_shown")}
    lastShownColumnLabel=${t("table.column_last_shown")}
    columnPositionLabel=${t("table.column_position")}
    filtersLabel=${t("table.filters")}
    filteredColumnLabel=${t("table.filtered_column")}
    filtersClearAllLabel=${t("table.filters_clear_all")}
    filtersCloseLabel=${t("table.filters_close")}
    filterSearchPlaceholder=${t("categories.combobox_search")}
    filterNoResultsLabel=${t("categories.combobox_no_results")}
    sortKey="name"
    sortDirection="ascending"
    .searchTerm=${context.search}
    .rows=${context.profiles}
    .columns=${profileColumns(context)}
    .layoutHiddenColumns=${context.phone ? PHONE_HIDDEN : undefined}
    .rowCellParts=${() => "phone-row-cell"}
    wrap-to-fit
    .rowKey=${(profile: DeviceProfile) => profile.id}
    .rowHref=${(profile: DeviceProfile) => `/device-profiles/profile/${encodePathSegment(profile.id)}`}
    .rowLinkDraggable=${false}
    .rowClick=${(profile: DeviceProfile) => context.onEdit(profile.id)}
    .rowClickLabel=${(profile: DeviceProfile) => `${t("action.edit")}: ${profile.name}`}
    .loading=${context.loading}
  >
    <wt-input
      slot="toolbar-search"
      name="search"
      type="search"
      variant="outlined"
      label=${t("device_profiles.search")}
      placeholder=${t("device_profiles.search")}
      clear-label=${t("search.clear")}
      .value=${context.search}
      @wt-change=${(event: CustomEvent<{ value: string }>) => context.onSearch(event.detail.value)}
    ></wt-input>
  </wt-data-table>`;
}
