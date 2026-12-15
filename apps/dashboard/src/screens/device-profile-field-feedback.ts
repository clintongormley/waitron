import type { StringKey } from "../i18n/strings.js";

/** The editor's fields a check or a refusal can mark, in the order the form draws them. */
export const FIELDS = [
  "name",
  "inactivity",
  "department",
  "zones",
  "startingZone",
  "roles",
  "startingScreen",
  "actions",
  "kitchenScreens",
  "stationScreenStations",
  "passScreenStations",
  "passScreenZones",
  "passMonitorStations",
  "passMonitorZones",
  "receiptDefault",
  "slipDefault",
  "drawerList",
  "drawerDefault",
  "invoiceDefault",
  "readerDefault",
] as const;
export type EditorField = (typeof FIELDS)[number];
export type FieldErrors = Partial<Record<EditorField, string>>;

/** Where each field is drawn; a group of switches takes focus on its first switch. */
export const FIELD_TARGET: Record<EditorField, string> = {
  name: "[data-test=profile-name]",
  inactivity: "[data-test=profile-inactivity]",
  department: "[data-test=profile-department]",
  zones: "[data-test=profile-zones] wt-switch",
  startingZone: "[data-test=profile-starting-zone]",
  roles: "[data-test=profile-roles] wt-switch",
  actions: "[data-test=profile-actions] wt-switch",
  startingScreen: "[data-test=profile-starting-screen]",
  kitchenScreens: "wt-segmented-control[data-test=profile-kitchen-choice]",
  stationScreenStations: "[data-test=profile-station-screen-stations] wt-switch",
  passScreenStations: "[data-test=profile-pass-screen-stations] wt-switch",
  passScreenZones: "[data-test=profile-pass-screen-zones] wt-switch",
  passMonitorStations: "[data-test=profile-pass-monitor-stations] wt-switch",
  passMonitorZones: "[data-test=profile-pass-monitor-zones] wt-switch",
  receiptDefault: "[data-test=receipt-printers-error]",
  slipDefault: "[data-test=payment-slip-printers-error]",
  drawerList: "[data-test=cash-drawer-printers-error]",
  drawerDefault: "[data-test=cash-drawer-printers-error]",
  invoiceDefault: "[data-test=invoice-printers-error]",
  readerDefault: "[data-test=profile-readers-default]",
};

/** The request field a refusal names, as the editor field that shows it. */
export const FIELD_BY_PARAM: Record<string, EditorField> = {
  name: "name",
  inactivityTimeoutSeconds: "inactivity",
  capabilities: "actions",
  departmentId: "department",
  allowedZoneIds: "zones",
  startingZoneId: "startingZone",
  admittedStaffRoleIds: "roles",
  kitchenScreens: "kitchenScreens",
  stationScreenStations: "stationScreenStations",
  passScreenStations: "passScreenStations",
  passScreenZones: "passScreenZones",
  passMonitorStations: "passMonitorStations",
  passMonitorZones: "passMonitorZones",
  receiptPrinterDefaultId: "receiptDefault",
  paymentSlipPrinterDefaultId: "slipDefault",
  cashDrawerPrinterIds: "drawerList",
  cashDrawerPrinterDefaultId: "drawerDefault",
  invoicePrinterDefaultId: "invoiceDefault",
  defaultReaderId: "readerDefault",
};

/** What a refusal says under each field, when it is not the refusal's own sentence. */
export const FIELD_SENTENCE: Partial<Record<EditorField, StringKey>> = {
  department: "device_profiles.err_department",
  zones: "device_profiles.err_zones",
  startingZone: "device_profiles.err_starting_zone",
  roles: "device_profiles.err_roles",
  startingScreen: "device_profiles.err_starting_screen",
  receiptDefault: "device_profiles.err_printer_default_not_listed",
  slipDefault: "device_profiles.err_printer_default_not_listed",
  drawerDefault: "device_profiles.err_printer_default_not_listed",
  invoiceDefault: "device_profiles.err_printer_default_not_listed",
  readerDefault: "device_profiles.err_default_not_listed",
  drawerList: "device_profiles.err_no_cash_drawer",
};

/** `device_profile.invalid`'s reasons that are about one field. */
export const FIELD_BY_REASON: Record<string, EditorField> = {
  bad_inactivity_timeout: "inactivity",
  bad_capabilities: "actions",
  shared_display_action: "actions",
  bad_starting_screen: "startingScreen",
};
