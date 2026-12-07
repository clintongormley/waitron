import type { DashboardSettingSearchDestination } from "@waitron/dashboard-kit";
import { encodePathSegment } from "@waitron/ui";
import type { DashboardApi } from "./api/client.js";
import type { StringKey } from "./i18n/strings.js";

export const printerSettingFields = [
  {
    id: "printer-detail-name",
    name: "printer-detail-name",
    labelKey: "printers.name",
    editor: "edit",
    rows: "all",
  },
  {
    id: "printer-detail-host",
    name: "printer-detail-host",
    labelKey: "printers.host",
    editor: "edit",
    rows: "network",
  },
  {
    id: "printer-detail-port",
    name: "printer-detail-port",
    labelKey: "printers.port",
    editor: "edit",
    rows: "network",
  },
  {
    id: "printer-ruler-number",
    name: "printer-ruler-number",
    labelKey: "printers.ruler_last_number",
    editor: "calibrate",
    step: 1,
    rows: "receipt",
  },
  {
    id: "paper-width",
    name: "printer-paper-width",
    labelKey: "printers.paper_width",
    editor: "edit",
    rows: "receipt",
  },
  {
    id: "printer-qr-square",
    name: "printer-qr-square",
    labelKey: "printers.qr_square",
    editor: "calibrate",
    step: 1,
    rows: "receipt",
  },
  {
    id: "resolution",
    name: "printer-resolution",
    labelKey: "printers.resolution",
    editor: "edit",
    rows: "receipt",
  },
  {
    id: "printer-cash-drawer",
    name: "printer-cash-drawer",
    labelKey: "printers.drawer_question",
    editor: "edit",
    rows: "fixed",
  },
  {
    id: "printer-portable",
    name: "printer-portable",
    labelKey: "printers.portable_question",
    editor: "edit",
    rows: "receipt",
  },
  {
    id: "printer-pickup-roles",
    name: "printer-pickup-roles",
    labelKey: "printers.pickup_roles",
    editor: "edit",
    rows: "portable",
  },
] as const satisfies readonly {
  id: string;
  name: string;
  labelKey: StringKey;
  editor: "edit" | "calibrate";
  step?: 1;
  rows: "all" | "network" | "receipt" | "portable" | "fixed";
}[];

export function printerSettingSearchDestinations(
  api: DashboardApi,
): readonly DashboardSettingSearchDestination[] {
  return printerSettingFields.map((field) => ({
    kind: "setting",
    id: `dashboard:printer:${field.id}`,
    screen: "printers",
    labelKey: field.labelKey,
    locationKey: field.editor === "edit" ? "action.edit" : "printers.calibrate",
    requiresPermission: "hardware.manage",
    async resolve() {
      const printers = await api.background.listPrinters();
      const pages = field.rows === "all" ? await api.background.listPagePrinters() : [];
      return [
        ...printers.filter((row) => {
          if (field.rows === "network") return row.transport === "network_tcp";
          if (field.rows === "portable") return row.portable;
          if (field.rows === "fixed") return !row.portable;
          return true;
        }),
        ...pages,
      ].map((row) => ({
        id: row.id,
        label: row.name,
        path: `/printers/view/printers/printer/${encodePathSegment(row.id)}/editor/${field.editor}${"step" in field ? `/step/${field.step}?measure=1` : ""}`,
      }));
    },
  }));
}
