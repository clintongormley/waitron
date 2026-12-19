export type { ReceiptConfig, ReceiptLogoRasters, StoredLogoRaster } from "./types.js";
export {
  MAX_RECEIPT_EMAIL_LENGTH,
  MAX_RECEIPT_FIELD_LENGTH,
  MAX_RECEIPT_PHONE_LENGTH,
} from "./receipt-limits.js";
export { validateReceiptConfig, validateDepartmentReceipt } from "./validate.js";

export {
  FORM_FACTORS,
  CAPABILITY_FLAGS,
  NAVIGATION_SCREENS,
  PROFILE_ACTIONS,
  PROFILE_SCREENS,
  kindOfFormFactor,
} from "./device-types.js";
export type {
  FormFactor,
  DeviceKind,
  CapabilityFlag,
  NavigationScreen,
  ProfileAction,
  ProfileScreen,
} from "./device-types.js";
export {
  isSharedDisplay,
  profileAllows,
  validateCapabilities,
  validateInactivityTimeout,
  validateStartingScreen,
  DEFAULT_PROFILE_CAPABILITIES,
  DEFAULT_DEVICE_PROFILES,
  STARTER_PROFILES,
} from "./device-profile.js";
export type { DefaultDeviceProfile, StarterProfile } from "./device-profile.js";
export {
  listDeviceProfiles,
  getDeviceProfile,
  getDeviceProfileWithPrinters,
  readProfileStartingScreen,
  createDeviceProfile,
  updateDeviceProfile,
  deleteDeviceProfile,
  listDevices,
} from "./device-profile-store.js";
export type {
  DeviceListRow,
  DeviceProfileRow,
  DeviceProfileSettings,
} from "./device-profile-store.js";
export {
  emptyPrinterLists,
  readProfilePrinterLists,
  readProfilesListingPrinter,
  setProfilePrinterLists,
} from "./device-printers.js";
export {
  PRINTER_ROLE_COLUMNS,
  checkDevicePrinterChoice,
  choicesClearedOnProfile,
  chosenPrinterOf,
  clearDeletedPagePrinter,
  clearDeletedPrinter,
  clearUnlistedPrinterChoices,
  readPrinterRoles,
  readPrinterEquipment,
  releaseDevicePrinters,
  resolveDevicePrinterId,
  resolveDevicePrinterIds,
  selectDevicePrinter,
  setPrinterPortable,
  settleDevicePrinters,
  settleProfilePrinterDevices,
} from "./device-equipment.js";
export type {
  DevicePrinterChoiceCheck,
  DevicePrinterChoiceInput,
  DevicePrinterChoices,
  ListedPrinter,
  PrinterEquipment,
  PrinterInfo,
  PrinterRoleState,
  SelectDevicePrinterInput,
  SelectDevicePrinterResult,
} from "./device-equipment.js";
export type { PrinterRole, ProfilePrinterRole, ProfilePrinterLists } from "./device-printers.js";
export { encodeLogoRaster, printableLogoRasters } from "./logo-rasters.js";
export { validateThemeConfiguration } from "./theme-configuration.js";
export {
  createCustomTheme,
  deleteCustomTheme,
  listCustomThemes,
  prepareThemeSave,
  readPrintedThemeLogo,
  readThemeInUse,
  savedThemeTypeface,
  renameCustomTheme,
  saveCustomTheme,
  setThemeInUse,
} from "./theme-store.js";
export type { PrintedThemeLogo, StoredTheme, ThemeInUse } from "./theme-store.js";

// Keeps errors.ts's `declare module "@waitron/shared"` augmentation reachable from the public
// barrel (the rule is in packages/shared/src/errors.ts).
import "./errors.js";
