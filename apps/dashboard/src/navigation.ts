import type { AccessRule } from "./access-rule.js";
import type { StringKey } from "./i18n/strings.js";
import {
  encodePathSegment,
  leftToBrowser,
  type UrlStateController,
  type UrlPathConfig,
} from "@waitron/ui";

export { leftToBrowser };

/** A link's `click`: a plain click opens it with `open`, anything else is the browser's. */
export const openHere = (open: () => void) => (event: MouseEvent) => {
  if (leftToBrowser(event)) return;
  event.preventDefault();
  open();
};

export function menuClashesAddress(menuId: string): string {
  return `/menus/menu/${encodeURIComponent(menuId)}/view/structure/filter/clashes`;
}

/** `itemKey` is the item's `targetKey`. */
export function menuPatchPath(menuId: string, itemKey?: string): string {
  const menu = `/menus/patch/${encodePathSegment(menuId)}`;
  return itemKey === undefined ? menu : `${menu}/item/${encodePathSegment(itemKey)}`;
}

export function setMenuAddress(id: string): string {
  return `/set-menus/menu/${encodePathSegment(id)}`;
}

export const venueDefaultStyle = "venue-default";

/** `styleId` is null for the venue default. */
export function customerStylePath(
  dashboard: "menus" | "set-menus",
  menuId: string,
  styleId: string | null,
  rename = false,
): string {
  const tab =
    dashboard === "menus"
      ? `/menus/menu/${encodePathSegment(menuId)}/view/customer-menu`
      : `${setMenuAddress(menuId)}/view/customer`;
  const style = `${tab}/style/${encodePathSegment(styleId ?? venueDefaultStyle)}`;
  return rename ? `${style}/edit/rename` : style;
}

export const dishVariantsEditor = "variants";

export function setMenuVariantsPath(setMenuId: string, menuItemId: string): string {
  return `${setMenuAddress(setMenuId)}/${dishVariantsEditor}/${encodePathSegment(menuItemId)}`;
}

export function invoicePreviewAddress(from: string, to: string, saleId: string): string {
  return `/invoices/from/${encodePathSegment(from)}/to/${encodePathSegment(to)}/invoice/${encodePathSegment(saleId)}`;
}

export function invoicePreviewHref(canOpen: boolean) {
  return canOpen
    ? (issueDay: string, saleId: string) => invoicePreviewAddress(issueDay, issueDay, saleId)
    : undefined;
}

export function purchaseAddress(id: string): string {
  return `/purchases/purchase/${encodePathSegment(id)}`;
}

export function deviceProfileAddress(id: string): string {
  return `/device-profiles/profile/${encodePathSegment(id)}`;
}

export function departmentReceiptAddress(id: string): string {
  return `/venue-operations/department/${encodePathSegment(id)}/view/receipt`;
}

export function printerAddress(view: "printers" | "queue", id: string): string {
  return `/printers/view/${view}/printer/${encodePathSegment(id)}`;
}

export function devicesAddress(profileId: string | null, deviceId?: string): string {
  const list = profileId === null ? "/devices" : `/devices/profile/${encodePathSegment(profileId)}`;
  return deviceId === undefined ? list : `${list}/device/${encodePathSegment(deviceId)}`;
}

export function productAddress(productId: string, categoryId: string | null = null): string {
  return productsPath("product", productId, categoryId);
}

export function productsPath(
  kind: "product" | "rename-folder" | "folder-color",
  id: string,
  categoryId: string | null,
) {
  const item = `/products/${kind}/${encodePathSegment(id)}`;
  return categoryId === null ? item : `${item}/category/${encodePathSegment(categoryId)}`;
}

export function requestProductEdit(target: EventTarget, productId: string): void {
  target.dispatchEvent(
    new CustomEvent("wt-edit-product", {
      detail: { productId },
      bubbles: true,
      composed: true,
    }),
  );
}

const dayAddressSuffix = { day: null, request: null };
export const dayAddressFields = Object.keys(dayAddressSuffix);
export const hoursTimesEditor = "times";
export const clearedDayAddress = { dayPerson: null, ...dayAddressSuffix, hoursEdit: null };

export function hoursDayAddress(
  screen: "hours" | "approvals",
  personId: string,
  date: string,
  requestId?: string | null,
  edit?: typeof hoursTimesEditor,
): string {
  const day = `/${screen}/person/${encodePathSegment(personId)}/day/${encodePathSegment(date)}`;
  const address = requestId == null ? day : `${day}/request/${encodePathSegment(requestId)}`;
  return edit ? `${address}/edit/${edit}` : address;
}

export function ownDayAddress(date: string, edit?: typeof hoursTimesEditor): string {
  const day = `/my-hours/day/${encodePathSegment(date)}`;
  return edit ? `${day}/edit/${edit}` : day;
}

export function ownQuestionAddress(questionId: string): string {
  return `/my-hours/question/${encodePathSegment(questionId)}`;
}

export function modifierListPath(kind: "extras" | "options", id?: string): string {
  const base = `${dashboardPath.basePath}/${kind}`;
  return id === undefined ? base : `${base}/list/${encodePathSegment(id)}`;
}

export const usedBy = "used-by";

export function modifierUsagePath(kind: "extras" | "options", id: string): string {
  return `${modifierListPath(kind, id)}/view/${usedBy}`;
}

export const optionEditor = "edit-option";

export function optionEditorPath(listId: string, labelId: string): string {
  return `${modifierListPath("options", listId)}/${optionEditor}/${encodePathSegment(labelId)}`;
}

export const translationsNav = {
  screen: "translations",
  labelKey: "nav.translations" satisfies StringKey,
  order: 60,
  requiresPermission: "menu.manage",
} as const;

/** The sidebar's rows with no heading. */
export const overviewNav: {
  id: "overview";
  icon: string;
  items: (AccessRule & { screen: string; labelKey: StringKey; order: number; icon: string })[];
} = {
  id: "overview",
  icon: "section-overview",
  items: [
    { screen: "overview", labelKey: "nav.overview", order: 10, icon: "section-overview" },
    { screen: "find", labelKey: "find.title", order: 30, icon: "search", everyone: true },
  ],
};

export const venueLanguagesAddress = {
  dashboard: "venue-settings",
  view: "languages",
} as const;

export function pathScreen(url: URL): string | undefined {
  const segment = url.pathname.split("/")[1];
  try {
    return segment === undefined ? undefined : decodeURIComponent(segment);
  } catch {
    return undefined;
  }
}

export function removeOldInvitationDetails(url: URL): boolean {
  if (url.searchParams.get("purpose") !== "invitation" || !url.searchParams.has("token"))
    return false;
  url.searchParams.delete("token");
  url.searchParams.delete("purpose");
  const fragment = new URLSearchParams(url.hash.slice(1));
  if (fragment.has("email")) {
    fragment.delete("email");
    url.hash = fragment.toString();
  }
  return true;
}

export function movedDashboardPage(screen: string | null) {
  switch (screen) {
    case "planned-actual":
      return { screen: "hours", view: null };
    case "time-corrections":
      return { screen: "approvals", view: null };
    case "periods":
    case "floor-plans":
      return { screen: "venue-operations", view: screen };
    case "printing-rules":
      return { screen: "prep-stations", view: "stations" };
    case "seasons":
      return { screen: "opening-hours", view: "year" };
  }
}

export function boxStatusAddress(
  row?: "disk" | "clock" | "spare" | "upgrade" | "system" | "tax",
): string {
  const view =
    row === "upgrade" || row === "system" ? "upgrades" : row === "tax" ? "selling" : "box";
  return `/box-status/view/${view}${row ? "/row/" + row : ""}`;
}

export const dashboardPath: UrlPathConfig = {
  basePath: "",
  primary: "dashboard",
  children: {
    "*": { view: "view" },
    "box-status": { view: "view", row: "row" },
    periods: { period: "period", view: "view" },
    "floor-plans": { rename: "rename" },
    diagnostics: { report: "report" },
    email: { message: "message" },
    products: {
      product: "product",
      editor: "editor",
      "rename-folder": "rename-folder",
      "folder-color": "folder-color",
      category: "category",
      "edit-variant": "edit-variant",
    },
    "opening-hours": {
      view: "view",
      season: "season",
      department: "department",
      zone: "zone",
      "special-day": "special-day",
      date: "date",
      year: "year",
      month: "month",
    },
    "venue-operations": {
      department: "department",
      view: "view",
      zone: "zone",
      period: "period",
      rename: "rename",
      "table-type": "table-type",
    },
    menus: {
      rename: "rename",
      patch: "patch",
      "patch-item": "item",
      menu: "menu",
      view: "view",
      style: "style",
      "style-edit": "edit",
      section: "section",
      "price-filter": "filter",
      "edit-section": "edit-section",
      "edit-placement": "edit-placement",
      "edit-product": "edit-product",
      "product-field": "product-field",
      "edit-variant": "edit-variant",
    },
    "set-menus": {
      setMenu: "menu",
      view: "view",
      style: "style",
      "style-edit": "edit",
      [dishVariantsEditor]: dishVariantsEditor,
    },
    units: { view: "view", unit: "unit" },
    contracts: { view: "view", person: "person", profile: "profile" },
    sales: { "daily-report": "daily-report", view: "view", order: "order" },
    staff: { person: "person", contract: "contract" },
    hours: {
      tab: "tab",
      period: "period",
      month: "month",
      dayPerson: "person",
      totalsPerson: "totals-person",
      changeLeave: "change-leave",
      day: "day",
      request: "request",
      hoursEdit: "edit",
      view: "view",
    },
    "my-hours": { ownTotals: "totals", day: "day", hoursEdit: "edit", question: "question" },
    approvals: { dayPerson: "person", day: "day", request: "request" },
    "time-corrections": { dayPerson: "person", day: "day", request: "request" },
    "access-roles": { role: "role" },
    appearance: { theme: "theme", "theme-rename": "rename" },
    translations: { language: "language", view: "view" },
    courses: { course: "course", names: "names" },
    extras: { list: "list", view: "view" },
    options: { list: "list", [optionEditor]: optionEditor, view: "view" },
    "activity-log": {
      period: "period",
      from: "from",
      to: "to",
      who: "who",
      group: "group",
      q: "q",
    },
    orders: {
      order: "order",
      status: "status",
      closed: "closed",
      from: "from",
      to: "to",
      dates: "dates",
      credited: "credited",
      staff: "staff",
      table: "table",
      q: "q",
    },
    find: { order: "order", booking: "booking" },
    invoices: {
      from: "from",
      to: "to",
      invoice: "invoice",
      q: "q",
      rate: "rate",
      amount: "amount",
      operationFrom: "operation-from",
      operationTo: "operation-to",
      kind: "kind",
    },
    modules: { provider: "provider", view: "view", state: "state", returnTo: "return-to" },
    printers: {
      view: "view",
      printout: "printout",
      page: "page",
      agent: "agent",
      printer: "printer",
      editor: "editor",
      step: "step",
    },
    devices: { "devices-profile": "profile", device: "device" },
    payments: { view: "view", reader: "reader", editor: "editor" },
    purchases: { purchase: "purchase" },
    "device-profiles": { profile: "profile", editor: "editor", view: "view" },
    "floor-plan": { set: "set", zone: "zone" },
  },
  // A Calendar view a module adds names its own address words, which no list here can know.
  keepUnlisted: ["opening-hours"],
};

export function orderDetailPath(
  url: UrlStateController,
  screen: "sales" | "orders",
  id: string | null,
) {
  const pairs = Object.entries(dashboardPath.children[screen]!).flatMap(([key, label]) => {
    const value = key === "order" ? id : url.read(key);
    return value === null ? [] : [label, encodePathSegment(value)];
  });
  return [`${dashboardPath.basePath}/${screen}`, ...pairs].join("/");
}
