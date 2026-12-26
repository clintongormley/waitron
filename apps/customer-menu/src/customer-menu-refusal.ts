import type { CustomerMenuPage } from "./customer-menu-page.js";
import type { GuestBasket } from "./guest-basket.js";

export function applyRefusal(
  page: CustomerMenuPage,
  basket: GuestBasket,
  response: Response | string,
  text: Record<string, string>,
) {
  if (response === "table.seated") page.seatingRefused = true;
  else if (typeof response === "string") {
    page.orderRefusal =
      response === "visit.ended" && page.table?.bill
        ? "orderNotSent"
        : recheckMessage(response, text);
    basket.focusSend();
  } else if (!page.seatingRefused)
    basket.resumeRefusal(response, page.recoveredBody, page.orderRefusal);
}

function recheckMessage(code: string, text: Record<string, string | undefined>) {
  if (code === "expired") return "orderUnpaid";
  if (code === "bill.closed") return "pay.bill.closed";
  if (code === "table.not_open" || code === "ordering.not_open") return "ordersClosed";
  if (text[code]) return code;
  return text["pay." + code] ? "pay." + code : "orderRejected";
}
