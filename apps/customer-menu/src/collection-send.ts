const pending = "collection-pending";

export const retryUntil = () => Date.now() + 300_000;

export async function sendCollection(basket?: object, until = retryUntil()) {
  let body = sessionStorage.getItem(pending);
  const retrying = !!body;
  if (!body) {
    if (!basket) return null;
    body = JSON.stringify({ ...basket, submissionId: crypto.randomUUID() });
    sessionStorage.setItem(pending, body);
  }

  // A lost reply can hide a saved order. Only a definite answer releases its submission ID.
  let remaining = 60;
  for (;;) {
    const response = await fetch("/_order/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    if (response.status === 429) {
      const header = response.headers.get("Retry-After") ?? "";
      const seconds = Number(header);
      if (!/^\d+$/.test(header) || seconds < 1 || seconds > remaining)
        throw new Error("Retry unavailable");
      if (Date.now() + seconds * 1000 >= until) throw new Error("Retry unavailable");
      remaining -= seconds;
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      if (Date.now() >= until) throw new Error("Retry unavailable");
      continue;
    }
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
    sessionStorage.setItem("collection-order-key", order.orderKey);
    sessionStorage.removeItem(pending);
    sessionStorage.removeItem("collection-time");
    sessionStorage.removeItem("collection-contact");
    return order;
  }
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
