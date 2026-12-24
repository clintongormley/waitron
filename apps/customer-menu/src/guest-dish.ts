export interface SavedDish {
  moveTo?: { courseId: string; name: string }[];
  lineId: string;
  menuItemId: string;
  variantId: string | null;
  options: { listId: string; labelId: string }[];
  extras: { listId: string; picks: { productId: string; quantity: number }[] }[];
  quantity: number;
}
export interface DishEdit extends SavedDish {
  billId: string;
  send: (request: DishRequest) => void;
  result?: string;
}

export interface DishRequest {
  lineId: string;
  billId: string;
  change: { kind: "cancel" } | ({ kind: "edit" } & Record<string, unknown>);
}

export async function sendDish(
  pass: string,
  language: string,
  signal: AbortSignal,
  request: DishRequest | undefined,
  saved: string | null,
) {
  const key = "guest-dish:" + pass;
  try {
    const entry =
      saved ??
      JSON.stringify({
        lineId: request!.lineId,
        body: JSON.stringify({
          submissionId: crypto.randomUUID(),
          billId: request!.billId,
          change: request!.change,
        }),
      });
    if (!saved) sessionStorage.setItem(key, entry);
    const { lineId, body } = JSON.parse(entry) as { lineId: string; body: string };
    const reply = await fetch("/_order/api/dishes/" + encodeURIComponent(lineId), {
      method: "POST",
      headers: {
        Authorization: "Bearer " + pass,
        "Accept-Language": language,
        "Content-Type": "application/json",
      },
      body,
      signal,
    });
    const result = (await reply.json()) as { table?: unknown; error?: { code: string } };
    if (reply.status >= 500 || !(reply.ok ? result.table : result.error)) return "pending";
    if (sessionStorage.getItem(key) === entry) sessionStorage.removeItem(key);
    return reply.ok ? "saved" : result.error!.code;
  } catch {
    return sessionStorage.getItem(key) ? "pending" : "failed";
  }
}
