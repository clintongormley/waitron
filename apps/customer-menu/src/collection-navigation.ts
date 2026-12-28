import { keysForOrder, openSavedOrder, type CollectionKeys } from "./collection-page.js";
import { saveCollectionValue } from "./collection-send.js";

const prefix = "collection-number:";

export function rememberOrder(key: string, number: number | null) {
  if (number == null) sessionStorage.removeItem(prefix + key);
  else saveCollectionValue(prefix + key, String(number));
}

export function orderLinks(
  page: HTMLElement,
  title: string,
  current: string | null,
  latest: string | null,
  openOrder: (earlier?: string) => void,
  keys: CollectionKeys,
) {
  const link = (label: string, open: () => void) => {
    const reopen = page.ownerDocument.createElement("wt-button");
    reopen.slot = "header-actions";
    reopen.textContent = label;
    reopen.addEventListener("click", open);
    page.append(reopen);
  };

  if (latest && latest !== current)
    link(title, () => {
      sessionStorage.setItem(keys.order, latest);
      openOrder();
    });
  try {
    const entries = Object.keys(sessionStorage).filter((entry) => entry.startsWith(prefix));
    const number = (entry: string) => Number(sessionStorage.getItem(entry));
    for (const entry of entries.sort((a, b) => number(a) - number(b))) {
      const key = entry.slice(prefix.length);
      if (key === current || key === latest || keysForOrder(key).departmentId !== keys.departmentId)
        continue;
      link(title + " " + sessionStorage.getItem(entry), () => openOrder(key));
    }
  } catch {
    // A browser blocking storage can still show the menu.
  }
}

export function redirectAfterPayment(id: string) {
  const table = sessionStorage.getItem("guest-payment:" + id);
  if (table && /^\/_order\/[ot]\//.test(table)) {
    location.replace(table);
    return true;
  }
  const key = sessionStorage.getItem("collection-payment:" + id);
  if (key) {
    const keys = openSavedOrder(key);
    sessionStorage.setItem(keys.returned, id);
    const selected = sessionStorage.getItem("collection-language:" + id);
    location.replace("/_order/collect" + (selected ? "#" + encodeURIComponent(selected) : ""));
    return true;
  }
  return false;
}
