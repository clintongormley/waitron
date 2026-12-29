import { checkOtherPayment, postCollection, prepareCheckout } from "./collection-checkout.js";
import { collectionKeys, keepPendingPage } from "./collection-page.js";

export const retryUntil = () => Date.now() + 300_000;

export async function sendCollection(
  basket?: object,
  until = retryUntil(),
  keys = collectionKeys(),
) {
  const { pending } = keys;
  let body = sessionStorage.getItem(pending);
  const retrying = !!body;
  if (!body) {
    if (!basket) return null;
    if (await checkOtherPayment(keys)) throw new Error("Payment pending");
    localStorage.setItem("collection-storage-check", "1");
    localStorage.removeItem("collection-storage-check");
    body = JSON.stringify({ ...basket, submissionId: crypto.randomUUID() });
    sessionStorage.setItem(pending, body);
  }

  keepPendingPage(keys.departmentId);
  // A lost reply can hide a saved order. Only a definite answer releases its submission ID.
  const response = await postCollection("/_order/api/orders", body, undefined, until);
  if (!response.ok) {
    if (
      [400, 409, 413].includes(response.status) ||
      (!retrying && [401, 403, 404].includes(response.status))
    )
      sessionStorage.removeItem(pending);
    throw response;
  }
  const order = (await response.json()) as { workingOrderId: string; orderKey: string };
  if (typeof order.orderKey !== "string" || !order.orderKey) throw new Error("Missing order key");
  prepareCheckout(order.orderKey, body, keys);
  sessionStorage.setItem(keys.order, order.orderKey);
  sessionStorage.removeItem(pending);
  sessionStorage.removeItem(keys.time);
  sessionStorage.removeItem(keys.contact);
  return order;
}

export function collectionValue(key: string) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function saveCollectionValue(key: string, value: string) {
  try {
    sessionStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
