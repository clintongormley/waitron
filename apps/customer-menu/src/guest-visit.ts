import { billKey } from "./guest-first-order.js";
import type { GuestTable } from "./guest-table.js";

const visits = new WeakMap<HTMLElement, Promise<string | null>>();
const refusals = new WeakMap<HTMLElement, string>();

/** The words for a shared bill's link that did not open, given once. */
export function linkRefusal(main: HTMLElement) {
  const refusal = refusals.get(main);
  refusals.delete(main);
  return refusal;
}

export function guestVisit(main: HTMLElement, savedPass?: string) {
  let visit = visits.get(main);
  if (!visit) {
    visit = savedPass ? Promise.resolve(savedPass) : scan(main).catch(() => null);
    visits.set(main, visit);
  }
  return visit;
}

async function scan(main: HTMLElement) {
  const code = location.pathname.split("/").at(-1)!;
  const key = "guest-visit:" + code;
  const paymentId = location.hash.split("/payment/")[1];
  if (
    paymentId &&
    sessionStorage.getItem("guest-payment:" + paymentId) === location.pathname + location.hash
  ) {
    const saved = sessionStorage.getItem(key);
    const attempt = JSON.parse(sessionStorage.getItem("guest-pay:" + saved) ?? "null") as {
      payment?: { paymentId: string };
    } | null;
    if (attempt?.payment?.paymentId === paymentId) return saved;
    return null;
  }
  const navigation = performance.getEntriesByType("navigation")[0] as
    PerformanceNavigationTiming | undefined;
  const shared = location.pathname.startsWith("/_order/o/");
  if (shared && navigation?.type !== "back_forward") refusals.set(main, "checkFailed");
  // Only a new navigation can join another party. An expired pass still belongs to this tab.
  if (navigation && navigation.type !== "navigate") {
    const saved = sessionStorage.getItem(key);
    if (saved || navigation.type !== "reload") return saved;
  }
  sessionStorage.removeItem(key);
  const response = await fetch("/_order/api/visits", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(shared ? { billLink: code } : { tableCode: code }),
  });
  if (shared && response.status === 401) refusals.set(main, "pay.pass.invalid");
  if (!response.ok) return null;
  const { pass, table } = (await response.json()) as { pass: string; table: GuestTable };
  sessionStorage.setItem(key, pass);
  if (shared) sessionStorage.setItem(billKey(), pass + ":" + table.bill!.billId);
  return pass;
}
