import { t } from "./strings.js";
import type { ImageUsage } from "./client.js";
import {
  encodePathSegment,
  leftToBrowser,
  navigationGuardFor,
  type NavigationGuard,
  type UrlStateController,
} from "@waitron/ui";
import type { ImageShow } from "./image-read-feedback.js";

export const PAGE_SIZE = 24;
export const SHOW_OPTIONS = ["all", "unused", "low_resolution"] as const;

export const IMAGE_VIEW_QUERY = {
  search: "image-search",
  show: "image-show",
  sort: "image-sort",
  page: "image-page",
} as const;

export const SORT_OPTIONS = {
  "date-desc": { sort: "date", direction: "desc", label: "image.newest_first" },
  "date-asc": { sort: "date", direction: "asc", label: "image.oldest_first" },
  "name-asc": { sort: "name", direction: "asc", label: "image.name_ascending" },
  "name-desc": { sort: "name", direction: "desc", label: "image.name_descending" },
  relevance: { sort: "relevance", direction: undefined, label: "image.relevance" },
} as const;

export type ImageSort = keyof typeof SORT_OPTIONS;

interface ListView {
  search: string;
  sort: ImageSort;
  show: ImageShow;
  offset: number;
}

export function readListView(): ListView {
  const url = new URL(navigationGuardFor(window)?.href ?? location.href);
  const query = url.searchParams;
  const search = query.get(IMAGE_VIEW_QUERY.search) ?? "";
  const show = query.get(IMAGE_VIEW_QUERY.show);
  const sort = query.get(IMAGE_VIEW_QUERY.sort);
  const page = Number(query.get(IMAGE_VIEW_QUERY.page));
  const offset = (page - 1) * PAGE_SIZE;
  return {
    search: search.length <= 500 ? search : "",
    show: SHOW_OPTIONS.find((value) => value === show) ?? "all",
    sort: sort !== null && Object.hasOwn(SORT_OPTIONS, sort) ? (sort as ImageSort) : "relevance",
    offset: Number.isInteger(page) && Number.isSafeInteger(offset) && offset >= 0 ? offset : 0,
  };
}
export function saveListView(
  guard: NavigationGuard,
  list: ListView,
  followingUse: boolean,
): boolean {
  const url = new URL(guard.href);
  const view = url.searchParams;
  if (url.pathname !== "/images" && !url.pathname.startsWith("/images/photo/")) return true;
  if (!followingUse && !Object.values(IMAGE_VIEW_QUERY).some((key) => view.has(key))) return true;
  if (followingUse) url.pathname = "/images";
  view.set(IMAGE_VIEW_QUERY.search, list.search);
  view.set(IMAGE_VIEW_QUERY.show, list.show);
  view.set(IMAGE_VIEW_QUERY.sort, list.sort);
  view.set(IMAGE_VIEW_QUERY.page, String(list.offset / PAGE_SIZE + 1));
  return url.href === guard.href || guard.rewrite(url) === "proceeded";
}

/** Where a blocking use sends the operator: a variant opens its own product page. */
export function usageHref(use: ImageUsage): string {
  if (use.kind === "customer_menu_style") return "/menus";
  if (use.kind === "theme_logo") return "/appearance";
  if (use.kind === "department_receipt")
    return `/venue-operations/department/${encodeURIComponent(use.id)}/view/receipt`;
  if (use.kind === "section")
    return `/menus/menu/${encodeURIComponent(use.ownerMenuId)}/view/structure`;
  if (use.kind === "menu_include")
    return `/menus/menu/${encodeURIComponent(use.menuId)}/view/structure`;
  if (use.kind === "menu_version" || use.kind === "scheduled_menu_version")
    return `/menus/menu/${encodeURIComponent(use.menuId)}`;
  return `/products/product/${encodeURIComponent(use.id)}`;
}

export function photoHref(id: string, edit = false) {
  return "/images/photo/" + encodePathSegment(id) + (edit ? "/view/edit" : "");
}

export function framingHref(id: string) {
  return photoHref(id) + "/view/framing";
}

/** Moves this photo's framing address to Edit photo in place. A write would ask about the open draft. */
export function leaveFramingAddress(address: UrlStateController, id: string) {
  if (address.read("photo") !== id || address.read("view") !== "framing") return;
  const guard = navigationGuardFor(window);
  const url = new URL(guard?.href ?? location.href);
  url.pathname = photoHref(id, true);
  if (guard) guard.rewrite(url);
  else history.replaceState(history.state, "", url);
}

export function followPhoto(event: MouseEvent, open: () => void) {
  if (event.defaultPrevented || leftToBrowser(event)) return;
  event.preventDefault();
  open();
}

export const imagePath = {
  basePath: "",
  primary: "screen",
  children: { images: { photo: "photo", view: "view" } },
};

export function usageName(use: ImageUsage, kindShown: boolean): string {
  switch (use.kind) {
    case "department_receipt":
      return t("image.department_receipt_logo").replace("{department}", () => use.name);
    case "section":
      return use.internalName;
    case "menu_include":
      return t("image.included_menu_folder").replace(/\{(included|menu)\}/g, (_, slot: string) =>
        slot === "included" ? use.includedMenuName : use.menuName,
      );
    case "menu_version":
      return kindShown ? use.menuName : `${use.menuName} (${t("image.published_menu")})`;
    case "scheduled_menu_version":
      return kindShown ? use.menuName : `${use.menuName} (${t("image.scheduled_menu")})`;
    case "customer_menu_style":
      return t("image.customer_menu_style_logo").replace("{name}", () => use.name);
    case "theme_logo":
      return t("image.theme_logo").replace("{name}", () => use.name);
    default:
      return use.name;
  }
}
