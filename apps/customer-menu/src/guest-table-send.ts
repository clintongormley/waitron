import { formatMoney, formatNameWithQuantity, type HardwareUnit } from "@waitron/shared";
import { billKey, clearChoice, rememberChoice } from "./guest-first-order.js";
import { collectionValue } from "./collection-send.js";
import { postCollection, RetryUnavailable } from "./collection-checkout.js";

export type Pending = {
  waiting?: string;
  payable?: boolean;
  billAtSend?: string;
  summary?: {
    table: { name: string; area: string };
    originalTotal?: string;
    unavailable?: { name: string; count: number }[];
    rows: {
      original?: string;
      key?: string;
      count: number;
      price: string;
      name: string;
      description: string;
    }[];
    total: string;
    paid?: string;
    owed?: string;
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

type OrderWords = Record<string, string | undefined>;
export function orderRetryLabel(
  pending: Pending | null | false | undefined,
  text: OrderWords,
  language: string,
) {
  if (!pending) return text.tryAgain;
  const { summary } = pending;
  if (summary?.needsWaiter === undefined) return text.sendKitchen;
  return summary.needsWaiter
    ? text.sendOrder
    : text.payTotal!.replace("{price}", formatMoney(summary.owed ?? summary.total, language));
}

export function orderChanges(summary: Pending["summary"], text: OrderWords, language: string) {
  const gone = summary?.unavailable ?? [];
  const singular = gone.length === 1 && gone[0]!.count === 1;
  const price =
    summary?.originalTotal !== summary?.total &&
    summary?.rows.some((row) => row.original !== undefined && row.original !== row.price)
      ? text.priceChanged!.replace("{price}", formatMoney(summary.total, language))
      : undefined;
  return {
    heading: gone.length ? (singular ? text.unavailableOne : text.unavailableMany) : undefined,
    names: gone.map((row) => formatNameWithQuantity(String(row.count), row.name)).join(", "),
    price,
  };
}

export function orderAnnouncement(pending: Pending, text: OrderWords, language: string) {
  const message = !pending.payable
    ? text[waitingMessage(pending.summary)]
    : pending.summary?.needsWaiter
      ? text.orderAcceptedPay
      : "";
  const { heading, names, price } = orderChanges(pending.summary, text, language);
  return [message, heading, names, price].filter(Boolean).join(" ");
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
          owed?: string;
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
          if (pending.summary && result.state === "pay") pending.summary.owed = result.owed;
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
let applied = 0;
export async function tableDecision(action?: "withdraw", approved = false) {
  const pending = pendingTableOrder();
  if (!pending?.waiting) throw new Error();
  const read = ++lastRead;
  const url = "/_order/api/orders/" + encodeURIComponent(pending.waiting);
  const reply = action
    ? await postCollection(
        url + "/withdraw",
        JSON.stringify(approved ? { approved } : {}),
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
    if (read <= applied || pendingTableOrder()?.waiting !== pending.waiting) throw new Error();
    if (reply.status === 401 || reply.status === 410) sessionStorage.removeItem(storage());
    throw reply;
  }
  const decision = (await reply.json()) as {
    owed?: string;
    paid?: string;
    revision?: { total: string; lines: { key: string; price: string }[] };
    changes?: CheckoutChanges;
    submissionId: string;
    state: "waiting" | "pay" | "bill" | "paid" | "sent" | "withdrawn" | "declined" | "refused";
    reason?: string;
    billId?: string;
  };
  const current = pendingTableOrder();
  if (
    read <= applied ||
    decision.submissionId !== pending.waiting ||
    !["waiting", "pay", "bill", "paid", "sent", "withdrawn", "declined", "refused"].includes(
      decision.state,
    ) ||
    current?.waiting !== pending.waiting
  )
    throw new Error();
  applied = read;
  if (decision.state === "waiting" || decision.state === "pay") {
    const { revision } = decision;
    const { summary } = current;
    const payable = decision.state === "pay";
    let revised = false;
    if (revision && summary) {
      const { dishes } = JSON.parse(pending.body) as { dishes: { key: string }[] };
      const unavailable = [...(summary.unavailable ?? [])];
      const rows = summary.rows.flatMap((row, i) => {
        const key = row.key ?? dishes[i]!.key;
        const line = revision.lines.find((item) => item.key === key);
        if (line) return [{ ...row, key, original: row.original ?? row.price, price: line.price }];
        unavailable.push({ name: row.name, count: row.count });
        return [];
      });
      revised =
        !summary.needsWaiter ||
        summary.total !== revision.total ||
        rows.length !== summary.rows.length ||
        rows.some((row, i) => row.price !== summary.rows[i]!.price);
      current.summary = {
        ...summary,
        originalTotal: summary.originalTotal ?? summary.total,
        unavailable,
        rows,
        total: revision.total,
        needsWaiter: true,
      };
    }
    if (
      current.summary &&
      payable &&
      (current.summary.owed !== decision.owed || current.summary.paid !== decision.paid)
    ) {
      current.summary.paid = decision.paid;
      current.summary.owed = decision.owed;
      revised = true;
    }
    if (revised || payable !== current.payable)
      sessionStorage.setItem(storage(), JSON.stringify({ ...current, payable }));
    return { ...decision, updated: revised ? current.summary : undefined };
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
