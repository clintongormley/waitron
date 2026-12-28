import { parseCustomerMenuPath } from "@waitron/shared";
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
    contact: "collection-contact" + suffix,
    time: "collection-time" + suffix,
    pending: "collection-pending" + suffix,
    last: "collection-last" + suffix,
  };
}

export type CollectionKeys = ReturnType<typeof collectionKeys>;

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
    sessionStorage.setItem("collection-order-key", key);
  }
}
