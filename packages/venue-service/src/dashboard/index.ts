import { createRef, ref } from "lit/directives/ref.js";
import type { VenueOperationsScreen } from "./venue-operations-screen.js";
import { html } from "lit";
import type {
  CollectionView,
  DashboardContribution,
  DashboardFurtherScreen,
} from "@waitron/dashboard-kit";
import { PrepStationsApi } from "./routing-client.js";
import type { PrepStationsScreen } from "./prep-stations-screen.js";
import "./prep-stations-screen.js";
import { zoneSettingSearchDestinations } from "./zone-setting-search.js";
import { departmentSettingSearchDestinations } from "./department-setting-search.js";
import { VenueServiceApi } from "./client.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";
import "./venue-operations-screen.js";
import { OpeningHoursApi } from "./opening-hours-client.js";
import "./opening-hours-screen.js";
import "./periods-list.js";
import type { FloorPlansScreen } from "./floor-plans-screen.js";
import "./floor-plans-screen.js";
import { ModelWatches } from "./model-watch.js";
import { QUERY_DEPENDENCIES } from "./live-queries.js";
import { periodPath } from "./opening-hours-paths.js";

export const VENUE_SERVICE_DASHBOARD: DashboardContribution & DashboardFurtherScreen = {
  module: "venue-service",
  screen: {
    id: "venue-operations",
    navLabelKey: "nav.departments_zones",
    group: "operations",
    order: 20,
    requiresPermission: "venue.configure",
  },
  searchDestinations: [
    ...departmentSettingSearchDestinations,
    ...zoneSettingSearchDestinations,
    {
      id: "venue-service:year",
      screen: "opening-hours",
      labelKey: "opening.view.year",
      path: "/opening-hours/view/year",
    },
    {
      id: "venue-service:seasons",
      screen: "opening-hours",
      labelKey: "season.seasons",
      path: "/opening-hours/view/year",
    },
    {
      id: "venue-service:month",
      screen: "opening-hours",
      labelKey: "opening.view.month",
      path: "/opening-hours/view/month",
    },
    {
      id: "venue-service:week",
      screen: "opening-hours",
      labelKey: "opening.view.week",
      path: "/opening-hours/view/week",
    },
    ...(["stations", "routing"] as const).map((view) => ({
      id: `venue-service:prep:${view}`,
      screen: "prep-stations",
      labelKey: `prep.tab.${view}`,
      path: `/prep-stations/view/${view}`,
    })),
  ],
  strings: VENUE_SERVICE_STRINGS,
  create(ctx) {
    const api = new VenueServiceApi(ctx.request, ctx.liveData);
    const screen = createRef<VenueOperationsScreen>();
    return {
      navigationScopes: (destination) => screen.value?.navigationScopes(destination),
      render: () =>
        html`<dashboard-venue-operations-screen
          ${ref(screen)}
          .api=${api}
          .renderPanel=${ctx.renderPanel}
        ></dashboard-venue-operations-screen>`,
    };
  },
  collection: {
    readPermission: "venue.view",
    editPermission: "venue.configure",
    create({ request, liveData }) {
      const watches = new ModelWatches(liveData);
      const url = "/management-api/venue-service/collection";
      return {
        watch: (publish) =>
          watches.watch(
            "venue-service:collection",
            QUERY_DEPENDENCIES.collection,
            () => request<CollectionView>(url, "GET", undefined, { passive: true }),
            publish,
            (error) => publish(null, error),
            () => {},
          ),
        async save(doc, expectedRevision) {
          await request(url, "PUT", { doc, expectedRevision });
          watches.reread(["settings.collection"]);
        },
      };
    },
  },
  menuPeriodUsage: {
    readPermission: "venue.view",
    editPermission: "venue.configure",
    create(ctx, canEdit) {
      const api = new OpeningHoursApi(ctx.request, ctx.liveData);
      const watches = new ModelWatches(ctx.liveData);
      return {
        watch: (publish) =>
          watches.watch(
            "venue-service:menu-period-usage",
            QUERY_DEPENDENCIES["menu-period-usage"],
            () => api.readOpeningHours(),
            ({ departments, collectionAvailable }) => {
              const periods = departments
                .filter((department) => department.active)
                .flatMap(({ name, periods }) =>
                  periods.map((period) => ({ department: name, period })),
                );
              const counts = new Map<string, number>();
              for (const { period } of periods)
                counts.set(period.name, (counts.get(period.name) ?? 0) + 1);
              publish(
                periods.map(({ department, period }) => ({
                  periodId: period.id,
                  label:
                    counts.get(period.name) === 1 ? period.name : `${department}: ${period.name}`,
                  menuId: period.menuId,
                  staffMenuIds: period.staffMenuIds,
                  ...(collectionAvailable && period.onlineMenu?.menuId !== null
                    ? { onlineMenuId: period.onlineMenu?.menuId ?? period.menuId }
                    : {}),
                  ...(canEdit ? { href: periodPath(period.id) } : {}),
                })),
              );
            },
            (error) => publish(null, error),
            () => {},
          ),
      };
    },
  },
  moreScreens: [
    {
      screen: {
        id: "prep-stations",
        navLabelKey: "nav.prep_stations",
        group: "operations",
        order: 60,
        requiresPermission: "venue.configure",
      },
      create(ctx) {
        const api = new PrepStationsApi(ctx.request, ctx.liveData);
        const screen = createRef<PrepStationsScreen>();
        return {
          blocksNavigation: () => screen.value?.blocksNavigation() ?? false,
          render: () =>
            html`<dashboard-prep-stations-screen
              ${ref(screen)}
              .api=${api}
            ></dashboard-prep-stations-screen>`,
        };
      },
    },
    {
      screen: {
        id: "floor-plans",
        navLabelKey: "nav.floor_plans",
        group: "operations",
        order: 70,
        requiresPermission: "venue.configure",
        readPermission: "venue.view",
      },
      create(ctx) {
        const api = new VenueServiceApi(ctx.request, ctx.liveData);
        const screen = createRef<FloorPlansScreen>();
        return {
          blocksNavigation: () => screen.value?.blocksNavigation() ?? false,
          render: (readOnly = false) =>
            html`<dashboard-floor-plans-screen
              ${ref(screen)}
              .api=${api}
              .readOnly=${readOnly}
            ></dashboard-floor-plans-screen>`,
        };
      },
    },
    {
      screen: {
        id: "opening-hours",
        navLabelKey: "nav.calendar",
        group: "operations",
        order: 30,
        requiresPermission: "venue.configure",
        readPermission: "venue.view",
      },
      create(ctx) {
        const api = new OpeningHoursApi(ctx.request, ctx.liveData);
        const calendar = { ctx, views: ctx.calendarViews ?? [] };
        return {
          render: (readOnly = false) =>
            html`<dashboard-opening-hours-screen
              .api=${api}
              .readOnly=${readOnly}
              .calendar=${calendar}
            ></dashboard-opening-hours-screen>`,
        };
      },
    },
    {
      screen: {
        id: "periods",
        navLabelKey: "period.title",
        group: "operations",
        order: 50,
        requiresPermission: "venue.configure",
        readPermission: "venue.view",
      },
      create(ctx) {
        const api = new OpeningHoursApi(ctx.request, ctx.liveData);
        return {
          render: (readOnly = false) =>
            html`<periods-list .api=${api} .readOnly=${readOnly}></periods-list>`,
        };
      },
    },
  ],
};
