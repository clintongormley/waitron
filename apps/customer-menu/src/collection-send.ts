const pending = "collection-pending";

export async function sendCollection(basket?: object) {
  let body = sessionStorage.getItem(pending);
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
      remaining -= seconds;
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      continue;
    }
    if (!response.ok) {
      if (response.status === 409 || response.status === 400) sessionStorage.removeItem(pending);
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
