import { customerOrderPath, parseCustomerMenuPath } from "@waitron/shared";
import type { CollectionAvailability } from "./customer-menu-place.js";

export function selectedCollection<T extends CollectionAvailability>(
  choices: T | T[],
  departmentId?: string,
) {
  if (Array.isArray(choices))
    return departmentId ? choices.find((item) => item.departmentId === departmentId) : undefined;
  if (departmentId && choices.departmentId !== departmentId) return;
  return { ...choices, departmentName: undefined };
}

export function collectionKeys(departmentId?: string) {
  const suffix = departmentId ? ":" + departmentId : "";
  return {
    departmentId,
    order: "collection-order-key" + suffix,
    menuOrder: "collection-menu-order" + suffix,
    storage: "collection-checkout" + suffix,
    active: "collection-active-payment" + suffix,
    starting: "collection-starting" + suffix,
    returned: "collection-return" + suffix,
    contact: "collection-contact" + suffix,
    time: "collection-time" + suffix,
    pending: "collection-pending" + suffix,
    last: "collection-last" + suffix,
  };
}

export function keysForOrder(key: string) {
  return collectionKeys(sessionStorage.getItem("collection-department:" + key) ?? undefined);
}

export type CollectionKeys = ReturnType<typeof collectionKeys>;

export function openSavedOrder(key: string, departmentId?: string) {
  if (departmentId) sessionStorage.setItem("collection-department:" + key, departmentId);
  const keys = keysForOrder(key);
  sessionStorage.setItem(keys.order, key);
  if (keys.departmentId) sessionStorage.setItem("collection-page", keys.departmentId);
  else sessionStorage.removeItem("collection-page");
  return keys;
}

export function openCollectionPage(departmentId?: string) {
  const entry = parseCustomerMenuPath(location.pathname);
  if (entry?.ordering && !departmentId) {
    history.replaceState(
      null,
      "",
      "/_order/collect" + (entry.language ? "#" + encodeURIComponent(entry.language) : ""),
    );
  }
  if (location.pathname.startsWith("/_order/o/")) {
    const key = location.pathname.slice("/_order/o/".length);
    history.replaceState(null, "", "/_order/collect" + location.hash);
    return openSavedOrder(key).departmentId;
  }
  if (location.pathname === "/_order/collect") {
    try {
      return sessionStorage.getItem("collection-page") ?? departmentId;
    } catch {
      return departmentId;
    }
  }
  return departmentId;
}

export function keepPendingPage(departmentId?: string) {
  if (!departmentId) return;
  const entry = parseCustomerMenuPath(location.pathname);
  if (!entry?.ordering) return;
  sessionStorage.setItem("collection-page", departmentId);
  const language = location.hash.slice(1).split("/")[0] || entry.language;
  history.replaceState(
    null,
    "",
    "/_order/collect" + (language ? "#" + encodeURIComponent(language) : ""),
  );
}

export function pageLanguage(fallback: string) {
  return (
    location.hash.slice(1).split("/")[0] ||
    parseCustomerMenuPath(location.pathname)?.language ||
    fallback
  );
}

export function backToCollection(defaultLanguage: string) {
  location.replace(customerOrderPath(defaultLanguage));
}
