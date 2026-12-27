import type { HardwareUnit } from "@waitron/shared";
import { billKey, clearChoice, rememberChoice } from "./guest-first-order.js";
import { collectionValue } from "./collection-send.js";
import { postCollection, RetryUnavailable } from "./collection-checkout.js";

export type Pending = {
  waiting?: string;
  payable?: boolean;
  billAtSend?: string;
  summary?: {
    table: { name: string; area: string };
    rows: { key?: string; count: number; price: string; name: string; description: string }[];
    total: string;
    needsWaiter?: boolean;
    draftKey: string;
  };
  pass: string;
  language: string;
  body: string;
  retryUntil: number;
};
export function waitingMessage(summary: Pending["summary"]) {
  return summary?.needsWaiter === undefined ? "orderWaiting" : "orderWaitingPay";
}

export function orderAnnouncement(pending: Pending, text: Record<string, string | undefined>) {
  if (!pending.payable) return text[waitingMessage(pending.summary)]!;
  return pending.summary?.needsWaiter ? text.orderAcceptedPay! : "";
}

const storage = () => "guest-send:" + location.pathname;

export function pendingTableOrder(): Pending | null {
  return JSON.parse(collectionValue(storage()) ?? "null") as Pending | null;
}

export function forgetChangedOrder(id: string) {
  if (pendingTableOrder()?.waiting !== id) return false;
  sessionStorage.removeItem(storage());
  return true;
}

let sending = false;
export async function sendTableOrder(
  input?: { pass: string; language: string; basket: object } | "retry",
) {
  if (sending) return null;
  let pending = pendingTableOrder();
  if (pending?.waiting) return null;
  if (!pending) {
    if (!input || input === "retry") return null;
    pending = {
      summary: JSON.parse(sessionStorage.getItem("table-summary") ?? "null"),
      billAtSend: sessionStorage.getItem(billKey()) ?? undefined,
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
          state?: string;
          submissionId?: string;
          table?: { bill?: { billId: string } };
          lineIds?: string[];
          error?: { code?: string; params?: { field?: string } };
        } | null;
        if (reply.status === 200 && result?.table && Array.isArray(result.lineIds)) {
          sessionStorage.removeItem(storage());
          rememberBill(pending.pass, result.table.bill?.billId);
          return result;
        }
        if (
          reply.ok &&
          (result?.state === "waiting" || result?.state === "pay") &&
          result.submissionId &&
          result.submissionId ===
            (JSON.parse(pending.body) as { submissionId: string }).submissionId
        ) {
          sessionStorage.setItem(
            storage(),
            JSON.stringify({
              ...pending,
              waiting: result.submissionId,
              payable: result.state === "pay",
            }),
          );
          return null;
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

function rememberBill(pass: string, billId?: string) {
  clearChoice();
  if (billId) sessionStorage.setItem(billKey(), pass + ":" + billId);
}

type DishCount = {
  names: Record<string, string>;
  quantity: number;
  hardwareUnit?: HardwareUnit;
  unitName?: Record<string, string>;
};
export type CheckoutChanges = { kept: DishCount[]; unavailable: DishCount[]; held: string };
let lastRead = 0;
export async function tableDecision(action?: "withdraw", approved = false) {
  const pending = pendingTableOrder();
  if (!pending?.waiting) throw new Error();
  const read = ++lastRead;
  const url = "/_order/api/orders/" + encodeURIComponent(pending.waiting);
  const reply = action
    ? await postCollection(
        url + "/withdraw" + (approved ? "?approved=true" : ""),
        "{}",
        pending.pass,
        {
          language: pending.language,
          retryUntil: Date.now() + 30000,
        },
      )
    : await fetch(url, {
        headers: { Authorization: "Bearer " + pending.pass, "Accept-Language": pending.language },
        signal: AbortSignal.timeout(10000),
        cache: "no-store",
      });
  if (!reply.ok) {
    if (read !== lastRead || pendingTableOrder()?.waiting !== pending.waiting) throw new Error();
    if (reply.status === 401 || reply.status === 410) sessionStorage.removeItem(storage());
    throw reply;
  }
  const decision = (await reply.json()) as {
    revision?: { total: string; lines: { key: string; price: string }[] };
    changes?: CheckoutChanges;
    submissionId: string;
    state: "waiting" | "pay" | "bill" | "paid" | "sent" | "withdrawn" | "declined" | "refused";
    reason?: string;
    billId?: string;
  };
  if (
    read !== lastRead ||
    decision.submissionId !== pending.waiting ||
    !["waiting", "pay", "bill", "paid", "sent", "withdrawn", "declined", "refused"].includes(
      decision.state,
    ) ||
    pendingTableOrder()?.waiting !== pending.waiting
  )
    throw new Error();
  if (decision.state === "waiting" || decision.state === "pay") {
    const { revision } = decision;
    const { summary } = pending;
    const payable = decision.state === "pay";
    let revised = false;
    if (revision && summary) {
      const { dishes } = JSON.parse(pending.body) as { dishes: { key: string }[] };
      const rows = summary.rows.flatMap((row, i) => {
        const key = row.key ?? dishes[i]!.key;
        const line = revision.lines.find((item) => item.key === key);
        return line ? [{ ...row, key, price: line.price }] : [];
      });
      revised =
        !summary.needsWaiter ||
        summary.total !== revision.total ||
        rows.length !== summary.rows.length ||
        rows.some((row, i) => row.price !== summary.rows[i]!.price);
      pending.summary = { ...summary, rows, total: revision.total, needsWaiter: true };
    }
    if (revision || payable !== pending.payable)
      sessionStorage.setItem(storage(), JSON.stringify({ ...pending, payable }));
    return { ...decision, updated: revised ? pending.summary : undefined };
  } else {
    sessionStorage.removeItem(storage());
    if (decision.state === "sent" || decision.state === "paid" || decision.state === "bill") {
      const selected = sessionStorage.getItem(billKey());
      rememberBill(
        pending.pass,
        !selected || selected === pending.billAtSend ? decision.billId : undefined,
      );
    }
    if (decision.state === "refused" && decision.reason === "table.seated") {
      sessionStorage.removeItem(billKey());
      rememberChoice(pending.pass, pending.body);
    }
  }
  return { ...decision, updated: undefined };
}
