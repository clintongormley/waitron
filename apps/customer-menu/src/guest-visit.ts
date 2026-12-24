const visits = new WeakMap<HTMLElement, Promise<string | null>>();

export function guestVisit(main: HTMLElement, savedPass?: string) {
  let visit = visits.get(main);
  if (!visit) {
    visit = savedPass ? Promise.resolve(savedPass) : scan().catch(() => null);
    visits.set(main, visit);
  }
  return visit;
}

async function scan() {
  const tableCode = location.pathname.split("/").at(-1)!;
  const key = "guest-visit:" + tableCode;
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
  // Only a new navigation can join another party. An expired pass still belongs to this tab.
  if (navigation && navigation.type !== "navigate") {
    const saved = sessionStorage.getItem(key);
    if (saved || navigation.type !== "reload") return saved;
  }
  sessionStorage.removeItem(key);
  const response = await fetch("/_order/api/visits", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tableCode }),
  });
  if (!response.ok) return null;
  const { pass } = (await response.json()) as { pass: string };
  sessionStorage.setItem(key, pass);
  return pass;
}
