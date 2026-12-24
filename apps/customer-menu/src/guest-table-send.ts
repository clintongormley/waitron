import { billKey, clearChoice, rememberChoice } from "./guest-first-order.js";
import { collectionValue } from "./collection-send.js";
import { postCollection, RetryUnavailable } from "./collection-checkout.js";

export type Pending = {
  summary?: {
    table: { name: string; area: string };
    rows: { count: number; price: string; name: string; description: string }[];
    total: string;
    draftKey: string;
  };
  pass: string;
  language: string;
  body: string;
  retryUntil: number;
};
const storage = () => "guest-send:" + location.pathname;

export function pendingTableOrder(): Pending | null {
  return JSON.parse(collectionValue(storage()) ?? "null") as Pending | null;
}

let sending = false;
export async function sendTableOrder(
  input?: { pass: string; language: string; basket: object } | "retry",
) {
  if (sending) return null;
  let pending = pendingTableOrder();
  if (!pending) {
    if (!input || input === "retry") return null;
    pending = {
      summary: JSON.parse(sessionStorage.getItem("table-summary") ?? "null"),
      pass: input.pass,
      language: input.language,
      body: JSON.stringify({ ...input.basket, submissionId: crypto.randomUUID() }),
      retryUntil: Date.now() + 300000,
    };
    sessionStorage.setItem(storage(), JSON.stringify(pending));
    sessionStorage.removeItem("table-summary");
  }
  if (!input && Date.now() >= pending.retryUntil) return null;
  const until = Math.min(Date.now() + 30000, pending.retryUntil);
  sending = true;
  try {
    let delay = 1000;
    do {
      try {
        const reply = await postCollection("/_order/api/orders", pending.body, pending.pass, {
          language: pending.language,
          retryUntil: until,
        });
        const result = (await reply
          .clone()
          .json()
          .catch(() => null)) as {
          table?: { bill?: { billId: string } };
          lineIds?: string[];
          error?: { code?: string; params?: { field?: string } };
        } | null;
        if (reply.status === 200 && result?.table && Array.isArray(result.lineIds)) {
          sessionStorage.removeItem(storage());
          clearChoice();
          if (result.table.bill)
            sessionStorage.setItem(billKey(), pending.pass + ":" + result.table.bill.billId);
          return result;
        }
        const error = result?.error;
        if (
          error?.code &&
          (reply.status === 409 ||
            reply.status === 410 ||
            (reply.status === 401 && error.code === "pass.invalid") ||
            (reply.status === 400 && error.params?.field))
        ) {
          sessionStorage.removeItem(storage());
          if (error.code === "table.seated") rememberChoice(pending.pass, pending.body);
          throw reply;
        }
      } catch (error) {
        if (error instanceof Response) throw error;
        if (error instanceof RetryUnavailable) {
          sessionStorage.setItem(storage(), JSON.stringify({ ...pending, retryUntil: 0 }));
          return null;
        }
      }
      if (Date.now() + delay >= until) return null;
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(delay * 2, 30000);
    } while (Date.now() < until);
    return null;
  } finally {
    sending = false;
  }
}
