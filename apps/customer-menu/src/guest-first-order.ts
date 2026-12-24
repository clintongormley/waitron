import type { GuestTable } from "./guest-table.js";

export function orderBill(table?: GuestTable, pass?: string) {
  if (!table || table.payFirst !== false) return;
  if (!table.movedAlone) {
    const name = pass && ownName(pass);
    if (name || (table.bills.length && table.bills.every((bill) => bill.paid)))
      return { newBill: { name: name || null, knownSeated: true } };
  }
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

export const billKey = () =>
  "guest-bill:" + location.pathname.split("/dish/")[0]!.split("/").at(-1);

export function ownName(pass: string): string | undefined {
  const saved = awaitingChoice(pass);
  return saved ? JSON.parse(saved).name : undefined;
}

export function chooseOwn(pass: string, name?: string) {
  const saved = awaitingChoice(pass);
  sessionStorage.setItem(
    key(),
    JSON.stringify({ ...(saved ? JSON.parse(saved) : { pass, table: {} }), name }),
  );
  if (name) sessionStorage.removeItem(billKey());
}

export function clearChoice() {
  sessionStorage.removeItem(key());
}
