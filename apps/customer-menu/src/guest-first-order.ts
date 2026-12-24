import type { GuestTable } from "./guest-table.js";

export function orderBill(table?: GuestTable) {
  if (!table || table.payFirst !== false) return;
  if (
    table.askGuests &&
    table.guests == null &&
    !table.bills.length &&
    !table.movedAlone &&
    !table.bill
  )
    return { newBill: { name: null, knownSeated: false } };
  const selected = table.bills.find((bill) => bill.billId === table.bill?.billId);
  if (selected?.paid === false) return { billId: selected.billId };
}

const key = () => "guest-first:" + location.pathname.split("/dish/")[0];

export function rememberChoice(pass: string, body: string) {
  const { table } = JSON.parse(body);
  sessionStorage.setItem(key(), JSON.stringify({ pass, table: { party: table.party } }));
}

export function awaitingChoice(pass: string) {
  const saved = sessionStorage.getItem(key());
  return saved && JSON.parse(saved).pass === pass ? saved : undefined;
}

export function clearChoice() {
  sessionStorage.removeItem(key());
}
