import { keysForOrder, type CollectionKeys } from "./collection-page.js";

export function prepareCheckout(orderKey: string, body: string, keys: CollectionKeys) {
  const { expectedTotal, collection } = JSON.parse(body) as {
    expectedTotal: string;
    collection: { name: string; email: string };
  };
  const { name, email } = collection;
  const { entries, draftKey, draft, summary, dishes } = JSON.parse(
    sessionStorage.getItem(keys.contact) ?? "{}",
  ) as Pick<Checkout, "entries" | "draft" | "draftKey" | "summary" | "dishes">;
  if (keys.departmentId)
    sessionStorage.setItem("collection-department:" + orderKey, keys.departmentId);
  sessionStorage.setItem(
    keys.storage,
    JSON.stringify({
      orderKey,
      expectedTotal,
      name,
      email,
      summary,
      dishes,
      entries,
      draftKey,
      draft,
      time: sessionStorage.getItem(keys.time),
    }),
  );
}

export function rememberPaidCollection(key: string) {
  const checkout = checkoutFor(key);
  if (!checkout) return;
  const { active, storage, last } = keysForOrder(key);
  const { name, email, entries, draftKey, paymentId } = checkout;
  try {
    if (paymentId && localStorage.getItem(active) === paymentId) localStorage.removeItem(active);
    if (entries) localStorage.setItem(last, JSON.stringify({ name, email, entries }));
  } catch {
    // Refused storage must not hide a confirmed order.
  }
  if (!entries) return;
  if (draftKey && sessionStorage.getItem(draftKey) === checkout.draft) {
    sessionStorage.removeItem(draftKey);
    sessionStorage.removeItem("collection-changed:" + draftKey);
  }
  delete checkout.entries;
  delete checkout.draftKey;
  delete checkout.draft;
  sessionStorage.setItem(storage, JSON.stringify(checkout));
}

export class LinkWait extends Error {
  constructor(readonly seconds: number) {
    super("Payment link pending");
  }
}

export class RetryUnavailable extends Error {}

export async function postCollection(
  url: string,
  body: string,
  key?: string,
  limit: number | { language: string; retryUntil: number; current?: () => boolean } = Infinity,
) {
  const table = typeof limit === "number" ? undefined : limit;
  const until = typeof limit === "number" ? limit : limit.retryUntil;
  let remaining = 60;
  for (;;) {
    const response = await fetch(url, {
      method: "POST",
      signal: AbortSignal.timeout(10000),
      headers: {
        "Content-Type": "application/json",
        ...(table?.language ? { "Accept-Language": table.language } : {}),
        ...(key ? { Authorization: "Bearer " + key } : {}),
      },
      body,
    });
    if (response.status === 429) {
      const header = response.headers.get("Retry-After") ?? "";
      const seconds = Number(header);
      if (!/^\d+$/.test(header) || seconds < 1 || seconds > remaining)
        throw new RetryUnavailable("Retry unavailable");
      if (Date.now() + seconds * 1000 >= until) throw new RetryUnavailable("Retry unavailable");
      if (key && url === "/_order/api/payments" && checkoutFor(key)?.paymentId)
        throw new LinkWait(seconds);
      remaining -= seconds;
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      if ((table?.current && !table.current()) || Date.now() >= until)
        throw new RetryUnavailable("Retry unavailable");
      continue;
    }
    return response;
  }
}

type Checkout = {
  orderKey: string;
  expectedTotal: string;
  name: string;
  email: string;
  summary?: string;
  dishes?: string[];
  entries?: unknown[];
  draftKey?: string;
  draft?: string;
  submissionId?: string;
  paymentId?: string;
  statusOnly?: boolean;
  time?: string;
  stopping?: boolean;
};

export type PaymentStatus = {
  state: "starting" | "waiting" | "paid" | "stopped" | "refunded";
  declined: boolean;
  emailQueued?: true;
};

type Payment = PaymentStatus & {
  paymentId: string;
  payUrl: string | null;
};

export function checkoutFor(key: string) {
  const checkout = JSON.parse(
    sessionStorage.getItem(keysForOrder(key).storage) ?? "null",
  ) as Checkout | null;
  return checkout?.orderKey === key ? checkout : null;
}

class UnknownPayment extends Error {}

export async function readPayment(id: string, signal: AbortSignal) {
  const response = await fetch("/_order/api/payments/" + encodeURIComponent(id), {
    signal,
    cache: "no-store",
  });
  const result = (await response.json()) as PaymentStatus & {
    version: number;
    error?: { code: string };
  };
  if (response.status === 404 && result?.error?.code === "payment.unknown")
    throw new UnknownPayment();
  if (!response.ok || result.version !== 1) throw new Error("Payment unavailable");
  return result;
}

export async function stopPayment(key: string, id: string, alreadyStopped: boolean) {
  const markStopping = () => {
    const checkout = checkoutFor(key);
    if (checkout?.paymentId === id)
      sessionStorage.setItem(
        keysForOrder(key).storage,
        JSON.stringify({ ...checkout, stopping: true }),
      );
  };
  if (!alreadyStopped) markStopping();
  const response = await postCollection(
    "/_order/api/payments/" + encodeURIComponent(id) + "/stop",
    JSON.stringify({ leave: true }),
    key,
  );
  if (!response.ok) throw response;
  const { payment } = (await response.json()) as { payment: Payment };
  if (alreadyStopped) markStopping();
  return payment;
}

type Refusal =
  | { code: "payment.amount_changed"; params: { toBill: string; owed: string } }
  | { code: "payment.in_progress"; params: { paymentId: string } }
  | { code: "order.not_payable"; params: { state: "paid" | "cancelled" | "expired" } }
  | { code: "invoice_delivery.email_unavailable" | "submission.id_reused" }
  | { code: "copied_bill.unanswered" };

// Only the public status reference crosses tabs. The order key stays in its tab.
async function otherPayment(active: string, own?: string) {
  const id = localStorage.getItem(active);
  if (!id || id === own) return;
  const status = await readPayment(id, AbortSignal.timeout(10000)).catch((error) => {
    if (!(error instanceof UnknownPayment)) throw error;
  });
  if (
    !status ||
    status.state === "paid" ||
    status.state === "stopped" ||
    status.state === "refunded"
  ) {
    if (localStorage.getItem(active) === id) localStorage.removeItem(active);
    return;
  }
  return { ...status, paymentId: id };
}

const unanswered = new Map<string, () => Promise<void>>();

export class PaymentPending extends Error {}

export function hasOtherPayment(savedOrder: string | null, { active, starting }: CollectionKeys) {
  try {
    const id = localStorage.getItem(active);
    if (savedOrder) {
      const checkout = checkoutFor(savedOrder);
      if (
        id &&
        (checkout?.paymentId === id ||
          sessionStorage.getItem("collection-payment:" + id) === savedOrder)
      )
        return false;
      if (!id && checkout?.submissionId && !checkout.paymentId) return false;
    }
    return id || localStorage.getItem(starting);
  } catch {
    return false;
  }
}

export async function checkOtherPayment({ active, starting }: CollectionKeys) {
  if (!localStorage.getItem(starting)) return otherPayment(active);
  return withPaymentLock(active, () => {
    localStorage.removeItem(starting);
    return otherPayment(active);
  });
}

function withPaymentLock<T>(active: string, action: () => Promise<T>) {
  return navigator.locks.request(active, { ifAvailable: true }, (lock) => {
    if (!lock) throw new PaymentPending("Payment pending");
    return action();
  });
}

export async function releaseUnanswered(key: string) {
  const release = unanswered.get(key);
  if (!release) return;
  unanswered.delete(key);
  const { starting } = keysForOrder(key);
  localStorage.removeItem(starting);
  await release();
}

export async function payCollection(key: string, restart = false, confirmed?: string) {
  await releaseUnanswered(key);
  const { active, starting } = keysForOrder(key);
  return withPaymentLock(active, async () => {
    const other = await otherPayment(
      active,
      restart || confirmed ? undefined : checkoutFor(key)?.paymentId,
    );
    if (other) return { other };
    localStorage.setItem(starting, "1");
    try {
      const result = await startPayment(key, restart, confirmed);
      localStorage.removeItem(starting);
      return result;
    } catch (error) {
      if (error instanceof LinkWait) localStorage.removeItem(starting);
      // Until we have a public reference, only this tab can recover the attempt.
      if (checkoutFor(key)?.submissionId && !checkoutFor(key)?.paymentId) {
        let release!: () => void;
        const hold = new Promise<void>((resolve) => {
          release = resolve;
        });
        const held = navigator.locks.request(active, () => hold);
        unanswered.set(key, () => {
          release();
          return held;
        });
      }
      throw error;
    }
  });
}

async function startPayment(key: string, restart: boolean, confirmed?: string) {
  const checkout = checkoutFor(key);
  if (!checkout) throw new Error("Missing checkout");
  const { storage, active, returned } = keysForOrder(key);
  const stopped = restart && checkout.paymentId ? { ...checkout } : undefined;
  if (confirmed) checkout.expectedTotal = confirmed;
  if (restart || confirmed) {
    sessionStorage.removeItem(returned);
    delete checkout.statusOnly;
    delete checkout.paymentId;
    delete checkout.submissionId;
  }
  checkout.submissionId ??= crypto.randomUUID();
  sessionStorage.setItem(storage, JSON.stringify(checkout));
  const body = JSON.stringify({
    submissionId: checkout.submissionId,
    collection: { expectedTotal: checkout.expectedTotal },
  });
  const response = await postCollection("/_order/api/payments", body, key);
  if (response.status === 409) {
    const { error } = (await response.json()) as { error: Refusal };
    if (
      error.code === "payment.amount_changed" &&
      stopped &&
      checkoutFor(key)?.submissionId === checkout.submissionId
    )
      sessionStorage.setItem(storage, JSON.stringify(stopped));
    if (error.code === "payment.in_progress") localStorage.setItem(active, error.params.paymentId);
    if (
      error.code === "payment.in_progress" &&
      checkoutFor(key)?.submissionId === checkout.submissionId
    )
      sessionStorage.setItem(
        storage,
        JSON.stringify({ ...checkout, paymentId: error.params.paymentId, statusOnly: true }),
      );
    return error;
  }
  if (!response.ok) throw response;
  const { payment } = (await response.json()) as { payment: Payment };
  localStorage.setItem(active, payment.paymentId);
  sessionStorage.setItem("collection-payment:" + payment.paymentId, key);
  if (checkoutFor(key)?.submissionId === checkout.submissionId)
    sessionStorage.setItem(
      storage,
      JSON.stringify({
        ...checkout,
        paymentId: payment.paymentId,
        statusOnly: false,
      }),
    );
  return payment;
}

export function paymentMessage(payment: PaymentStatus | undefined, text: Record<string, string>) {
  switch (payment?.state) {
    case "paid":
      return text.paymentReceived;
    case "refunded":
      return text.paymentRefunded;
    case "stopped":
      return text.paymentStopped;
    case "waiting":
    case "starting":
      return text.waitingForPayment;
    default:
      return text.statusUnavailable;
  }
}

export function paymentSummary(status: PaymentStatus | undefined, text: Record<string, string>) {
  return status?.state === "waiting" && status.declined
    ? text.cardDeclined
    : paymentMessage(status, text);
}
