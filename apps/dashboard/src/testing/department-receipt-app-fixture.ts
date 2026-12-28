import { SUPPORTED_LOCALES } from "@waitron/shared";
import { expect, vi } from "vitest";
import { createRequest } from "@waitron/dashboard-kit";
import { DashboardApi } from "../api/client.js";
import { type VenueDefaults, type VenueLanguages } from "../api/venue-api.js";
import { type SalesOverview } from "../api/reporting-api.js";
import type { DashboardApp } from "../dashboard-app.js";
import "../dashboard-app.js";
import { mountWidget, type Theme } from "../widgets/test-helpers.js";
import { receiptModel, preview } from "./department-receipt-editor-fixture.js";
import { venueDetailsFixture } from "./venue-details-fixture.js";

export function deep(root: ShadowRoot | Element, selector: string): Element | null {
  const found = root.querySelector(selector);
  if (found) return found;
  for (const node of root.querySelectorAll("*")) {
    if (node.shadowRoot) {
      const result = deep(node.shadowRoot, selector);
      if (result) return result;
    }
  }
  return null;
}
interface Zone {
  id: string;
  name: string;
  departmentId: string;
  departmentName: string;
  serviceMode: "table_tab" | "prepay" | "ticket_then_pay";
  active?: boolean;
}
export function venueServiceModel(
  departments: { id: string; name?: string; active?: boolean }[] = [{ id: "bar", name: "Bar" }],
  suppliedZones?: Zone[],
) {
  return {
    departments: departments.map((department) => ({
      ...department,
      tradingName: "Casa",
      active: department.active ?? true,
      isDefault: department.id === "bar",
    })),
    zones: suppliedZones ?? [],
    floorZones: [],
    readiness: [],
    salePolicies: {
      departments: departments.map(({ id }) => ({
        departmentId: id,
        orderStart: "counter",
        paidWhen: "prepay",
        collectionNumber: "none",
        printTradingName: true,
      })),
      zones: [],
    },
    needsClearingDepartmentIds: [],
    lateSendManagerDepartmentIds: [],
    warningMinutesByDepartment: {},
    estimatedMarginByDepartment: {},
  };
}
export async function mountReceiptApp(
  options: {
    permissions?: string[];
    modules?: string[];
    required?: boolean;
    path?: string;
    departments?: { id: string; name: string; active?: boolean }[];
    zones?: Zone[];
    locale?: string;
    venueCountry?: string;
    theme?: Theme;
    respond?: (path: string, init: RequestInit) => Promise<Response> | undefined;
  } = {},
) {
  const permissions = options.permissions ?? ["venue.configure", "venue.view"];
  history.replaceState(null, "", options.path ?? "/venue-operations/department/bar/view/receipt");
  const model = venueServiceModel(options.departments, options.zones);
  const content = { defaultLanguage: "es", languages: ["es", "ca"] };
  const fetchImpl = vi.fn(async (path: string, init: RequestInit) => {
    const answer = options.respond?.(path, init);
    if (answer) return answer;
    if (init.method === "PUT") {
      if (path.endsWith("/bar/receipt")) {
        const input = JSON.parse(init.body as string);
        model.salePolicies.departments[0] = {
          ...model.salePolicies.departments[0]!,
          ...input.policy,
        };
      }
      return new Response(null, { status: 204 });
    }
    const answers: Record<string, unknown> = {
      "/management-api/session/me": {
        personId: "p1",
        role: "manager",
        email: null,
        locale: options.locale ?? "en-GB",
        venueLocale: "en-GB",
        venueCountry: options.venueCountry,
        sessionDefault: "en-GB",
        venueName: "Casa SL",
        permissions,
        modules: options.modules ?? ["venue-service"],
      },
      "/management-api/locales": {
        locales: [
          { code: "en-GB", label: "English" },
          { code: "es-ES", label: SUPPORTED_LOCALES[0].label },
        ],
        venueDefault: "en-GB",
        loginDefault: "en-GB",
        venueName: "Casa SL",
      },
      "/management-api/google/config": { configured: false },
      "/legal/about": { release: null, build: "test" },
      "/api/content-languages": content,
      "/management-api/reports/overdue-orders": { orders: [] },
      "/management-api/reports/overview": {
        businessDay: "2026-08-30",
        takings: { tenderTotal: "0.00", tipTotal: "0.00", grossTotal: "0.00" },
        departmentTakings: [],
        closureSummary: {
          billsClosed: { count: 0, total: "0.00" },
          deferredPayments: "0.00",
          received: "0.00",
        },
        counts: { sales: 0, corrections: 0, voids: 0 },
        openTables: { open: 0, total: 0 },
        topSellers: [],
      } satisfies SalesOverview,
      "/management-api/venue-service": model,
      "/management-api/venue-service/departments-and-zones": {
        departments: model.departments,
        zones: [],
      },
      "/management-api/receipt-preview": preview(),
      "/management-api/receipt-preview/paper-widths": { paperWidths: preview().paperWidths },
      "/management-api/receipt": { receipt: {}, venueAddress: [] },
      "/management-api/receipt-settings": { settings: {} },
      "/management-api/venue-details": venueDetailsFixture(),
      "/management-api/venue-languages": {
        content,
        contentSaved: true,
        receiptLanguage: { language: "es-ES", choices: ["es-ES"], fixed: null, copies: [] },
        contentRules: { required: ["es"], official: ["es"] },
        requiredNote: null,
        kitchenLanguage: "es",
        kitchenLanguages: ["en", "es"],
      } satisfies VenueLanguages,
      "/management-api/venue-defaults": {
        defaultTakeawayVatRate: "10.00",
        takeawayVat: false,
        vatRates: ["0.00", "4.00", "10.00", "21.00"],
      } satisfies VenueDefaults,
      "/management-api/venue-privacy": { privacyNoticeUrl: null, privacyEmail: null },
      "/management-api/alerts": { visible: false, alerts: [] },
      "/management-api/disk-stop": { stopped: false, deleted: null },
      "/management-api/venue-service/opening-hours": {
        departments: [],
        menus: [],
        timeZone: "Europe/Madrid",
        clockReadable: true,
        dayCutover: "06:00",
        businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
        currentBusinessDay: "2026-10-12",
        clockRevision: 0,
        pending: null,
      },
    };
    return new Response(
      JSON.stringify(
        answers[path] ??
          (/^\/management-api\/venue-service\/departments\/[^/]+\/receipt$/.test(path)
            ? {
                ...receiptModel,
                venueDefaults: {},
                operationDescriptionRequired: options.required ?? true,
              }
            : undefined) ??
          (path.endsWith("/transfers")
            ? { departmentId: "bar", receivingProfileId: null, destinationDepartmentIds: [] }
            : []),
      ),
      { headers: { "content-type": "application/json" } },
    );
  });
  const api = new DashboardApi("", fetchImpl);
  const { el: app, host } = await mountWidget<DashboardApp>(
    "dashboard-app",
    { api, request: createRequest({ fetchImpl }) },
    options.theme,
  );
  await expect
    .poll(() =>
      deep(
        app.shadowRoot!,
        "department-viewer, venue-departments-shell, dashboard-venue-settings-screen, dashboard-overview-screen, dashboard-printers-screen, dashboard-devices-screen, dashboard-my-schedule-screen, dashboard-payments-screen, dashboard-device-profiles-screen",
      ),
    )
    .toBeTruthy();
  return { app, host, api, fetchImpl };
}
export async function mountReceiptTab(options: Parameters<typeof mountReceiptApp>[0] = {}): Promise<
  Awaited<ReturnType<typeof mountReceiptApp>> & {
    editor: NonNullable<ReturnType<typeof receiptTabEditor>>;
    department: HTMLElementTagNameMap["department-page"];
  }
> {
  const mounted = await mountReceiptApp(options);
  await expect
    .poll(() => receiptTabEditor(mounted.app)?.shadowRoot?.querySelector("[name=email]"))
    .toBeTruthy();
  const editor = receiptTabEditor(mounted.app)!;
  const department = departmentDialog(mounted.app)!;
  await department.updateComplete;
  return { ...mounted, editor, department };
}
export function receiptTabEditor(app: DashboardApp) {
  return deep(app.shadowRoot!, "dashboard-department-receipt-editor") as
    HTMLElementTagNameMap["dashboard-department-receipt-editor"] | null;
}
export function departmentDialog(app: DashboardApp) {
  return deep(app.shadowRoot!, "department-page") as
    HTMLElementTagNameMap["department-page"] | null;
}
export function departmentForm(app: DashboardApp) {
  return deep(app.shadowRoot!, "department-settings") as
    HTMLElementTagNameMap["department-settings"] | null;
}
