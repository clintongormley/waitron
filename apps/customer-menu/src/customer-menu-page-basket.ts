import { postCollection } from "./collection-checkout.js";
export { pendingTableOrder } from "./guest-table-send.js";
import { sendTableOrder } from "./guest-table-send.js";
import type { CustomerMenuPage } from "./customer-menu-page.js";
export type Pause = { state: "paused"; opensAt: string | null };

export function basketRefresh(
  page: Pick<
    CustomerMenuPage,
    | "renderRoot"
    | "inert"
    | "seatingRefused"
    | "orderOutcome"
    | "onTableChange"
    | "onVisitEnded"
    | "orderRefusal"
    | "collection"
    | "orderState"
    | "lostTime"
    | "onCollectionSent"
    | "menuChanged"
    | "requestUpdate"
  >,
  onEmpty: () => void,
) {
  let restoreSend = false;
  return (empty?: boolean, change?: string | Pause) => {
    const sent = page.inert;
    page.inert = change === "sendingTable";
    if (page.inert) page.orderOutcome = undefined;
    if (typeof change === "object" && page.collection) {
      page.collection = { ...page.collection, ordering: change };
      page.orderState = "closed";
    }
    if (change === "timeUnavailable" || change === "time_full")
      page.lostTime = change === "time_full" ? "full" : "closed";
    if (change === "time_closed" || change === "ordering.not_open") page.orderState = "closed";
    if (change === "not_on_menu") page.menuChanged = true;
    if (change === "submitted" || change === "unanswered") page.onCollectionSent?.(change);
    if (sent && (change === "visitEnded" || change === "refreshTable"))
      page.orderRefusal = "orderRejected";
    if (change === "visitEnded") page.onVisitEnded?.();
    if (change === "table.seated") page.seatingRefused = true;
    if (change === "table.seated" || change === "showTableOrder" || change === "refreshTable")
      page.onTableChange?.(change === "showTableOrder");
    if (empty || change === "showTableOrder") onEmpty();
    page.requestUpdate();
    if (sent && !page.inert && change !== "showTableOrder" && change !== "table.seated")
      restoreSend = true;
    if (restoreSend || change === "dismissSheet" || change === "focusSend")
      requestAnimationFrame(() => {
        const selector = ".dish-warning wt-button, .order-bar wt-button[variant=primary]";
        const button = page.renderRoot.querySelector<HTMLElement>(selector);
        button?.focus();
        restoreSend = !!button?.hasAttribute("disabled");
      });
  };
}

export function focusStepper(row: Element | null) {
  const stepper =
    row instanceof HTMLButtonElement ? row : row?.querySelector<HTMLElement>("wt-stepper");
  if (stepper) focusAbove(stepper, row!.closest(".guest-order")?.nextElementSibling);
}

/** Focuses `field` and brings it into view above `foot`. */
export function focusAbove(field: HTMLElement, foot?: Element | null) {
  field.focus({ preventScroll: true });
  if (!foot) return;
  // The sticky foot covers the page's end, and its message changes its height.
  field.style.scrollMarginBlockEnd = `calc(${foot.getBoundingClientRect().height}px + var(--wt-space-2))`;
  field.scrollIntoView({ block: "nearest" });
}

export function tablePayment(payFirst?: boolean, quote?: BasketCheck) {
  if (!payFirst) return {};
  if (quote?.owed === "0.00") return { paid: quote.paid };
  return { paid: quote?.paid, owed: quote?.owed, needsWaiter: quote?.needsWaiter !== false };
}

export type Quote = {
  paid?: string;
  owed?: string;
  needsWaiter?: boolean;
  warnings?: { key: string; allergens: string[] }[];
  differences: { what: string; key: string | null }[];
  lines: { key: string; price: string }[];
};

export async function changedOrder(error: unknown): Promise<Quote | Pause> {
  if (!(error instanceof Response) || ![400, 409].includes(error.status)) throw error;
  const {
    error: { code, params },
  } = (await error.json()) as { error: { code: string; params: Quote | Pause } };
  if (code === "ordering.not_open" && "state" in params && params.state === "paused") return params;
  if (code === "ordering.not_open" || code === "request.invalid")
    return { differences: [{ what: code, key: null }], lines: [] };
  if (code !== "order.changed" || "state" in params) throw error;
  return params;
}

export function basketMessage(
  result: BasketCheck | undefined,
  sameBasket: boolean,
  total: string,
  atTable: boolean,
  text: Record<string, string | undefined>,
) {
  return result?.what === "request.invalid"
    ? text.orderRejected
    : result?.what === "failed"
      ? text.checkFailed
      : sameBasket && (result?.what === "price" || result?.priceChanged)
        ? text.priceChanged!.replace("{price}", total)
        : result &&
            ((!result.key && ["sold_out", "choice"].includes(result.what)) ||
              (result.key && result.what === "time_closed"))
          ? text.choiceChanged
          : atTable && result
            ? tableMessage(result.what, text)
            : "";
}

function tableMessage(code: string, text: Record<string, string | undefined>) {
  return code.startsWith("bill.") ||
    code === "ordersClosed" ||
    code === "table.declined" ||
    code === "table.waiting"
    ? text[code]
    : "";
}

export async function tableRefusal(error: unknown, more = false) {
  if (error instanceof Response && (error.status === 401 || error.status === 410))
    return "visitEnded";
  if (!(error instanceof Response) || ![400, 409].includes(error.status)) return "failed";
  const reply = (await error.json().catch(() => null)) as {
    error?: { code?: string; params?: { reason?: string; field?: string } };
  } | null;
  const code = reply?.error?.code;
  if (more && code === "order.changed") return code;
  if (error.status === 400)
    return code === "request.invalid" && reply?.error?.params?.field === "table.bill"
      ? "noBill"
      : "failed";
  if (code === "bill.closed" && reply?.error?.params?.reason === "bill.presented")
    return "bill.presented";
  if (code === "table.seated" || code === "table.declined" || code === "table.waiting") return code;
  if (code === "submission.id_reused") return "showTableOrder";
  if (code === "bill.closed" || code === "table.not_open" || code === "table.guests_needed")
    return "refreshTable";
  if (code === "ordering.not_open") return "ordersClosed";
  if (
    code === "bill.limit_reached" ||
    code === "bill.payment_in_progress" ||
    code === "bill.refund_in_progress"
  )
    return code;
  return "failed";
}

export async function checkBasket(
  body: object,
  pass?: string,
  language?: string,
  send?: boolean,
  current?: () => boolean,
): Promise<Quote | "sent"> {
  if (send && pass && language) {
    try {
      if (await sendTableOrder({ pass, language, basket: body })) return "sent";
      throw new Error();
    } catch (error) {
      if (error instanceof Response && error.status === 409) {
        const { error: refusal } = (await error.clone().json()) as {
          error: { code: string; params: Quote };
        };
        if (refusal.code === "order.changed") return refusal.params;
      }
      throw error;
    }
  }
  const response = await postCollection("/_order/api/check", JSON.stringify(body), pass, {
    language: language ?? "",
    retryUntil: Infinity,
    current,
  });
  if (!response.ok) throw response;
  return (await response.json()) as Quote;
}

export type BasketCheck = {
  paid?: string;
  owed?: string;
  needsWaiter?: boolean;
  warnings?: Quote["warnings"];
  what: string;
  key?: string | null;
  priceChanged?: boolean;
  lines?: { key: string; price: string }[];
};

export function unavailableDish({ what }: { what: string }) {
  return ["sold_out", "choice", "not_on_menu", "time_closed"].includes(what);
}

export function applyQuote(
  current: BasketCheck,
  quote: Quote,
  ids: string[],
  rejected: Set<string>,
  pass: string | undefined,
  pay: boolean,
) {
  for (const { key, what } of quote.differences) {
    const id = key === null ? undefined : ids[Number(key)];
    if (id && unavailableDish({ what })) rejected.add(id);
  }
  const first = quote.differences[0];
  if (!pass && first?.key === null && first.what === "time_closed")
    Object.assign(current, {
      what: "timeUnavailable",
      key: null,
    });
  else Object.assign(current, first ?? { what: "checked", key: null });
  if (quote.lines.length) Object.assign(current, { lines: quote.lines });
  if (pay)
    Object.assign(current, {
      priceChanged: quote.differences.some(({ what }) => what === "price"),
    });
  Object.assign(current, {
    warnings: quote.warnings,
    needsWaiter: quote.needsWaiter,
    paid: quote.paid,
    owed: quote.owed,
  });
}

export type SubmittedRow = {
  id: string;
  dish:
    | Extract<import("@waitron/shared").GuestMember, { kind: "product" }>
    | import("./guest-set-menu.js").GuestSet;
  description: string;
  selection: object;
  entry:
    | import("./customer-menu-basket.js").DishEntry
    | { picks: import("./guest-set-menu.js").SetSelection["picks"] };
};
