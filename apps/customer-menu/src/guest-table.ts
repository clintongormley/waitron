import "@waitron/ui/src/components/wt-choice-tile.js";
import { html, nothing } from "lit";
import type { guestMenuWords } from "@waitron/shared";

interface BillLabel {
  billId: string;
  number: number;
  name: string | null;
}
export interface GuestTable {
  table: { name: string; area: string };
  bills: BillLabel[];
  movedAlone: boolean;
  bill?: BillLabel;
}

export function followTable(
  visit: Promise<string | null>,
  show: (table: GuestTable | undefined, selected: boolean) => void,
) {
  const key = "guest-bill:" + location.pathname.split("/").at(-1);
  let ended = false;
  let latest = 0;
  return async (signal: AbortSignal, selection?: string) => {
    const turn = ++latest;
    const pass = await visit;
    if (!pass || ended || signal.aborted) return;
    const saved = sessionStorage.getItem(key);
    const chosen = saved?.startsWith(pass + ":") ? saved.slice(pass.length + 1) : undefined;
    const read = (id?: string) =>
      fetch("/_order/api/table" + (id ? "/" + encodeURIComponent(id) : ""), {
        headers: { Authorization: "Bearer " + pass },
        cache: "no-store",
        signal,
      });
    try {
      let response = await read(selection ?? chosen);
      if ((selection ?? chosen) && (response.status === 409 || response.status === 400))
        response = await read();
      let table = response.ok ? ((await response.json()) as GuestTable) : undefined;
      if (table && !table.bill && table.bills.length === 1) {
        response = await read(table.bills[0]!.billId);
        table = response.ok ? ((await response.json()) as GuestTable) : undefined;
      }
      if (signal.aborted || turn !== latest) return;
      ended = response.status === 410 || response.status === 401;
      if (!table && !ended) return;
      if (table?.bill) sessionStorage.setItem(key, pass + ":" + table.bill.billId);
      else sessionStorage.removeItem(key);
      show(table, !!selection);
    } catch {
      // A missed refresh leaves the selection intact for the next visible read.
    }
  };
}

export function tableHeading(
  { text }: ReturnType<typeof guestMenuWords>,
  place: string | undefined,
  area: string | undefined,
  closed: boolean,
  table: GuestTable | undefined,
  choosing: boolean,
  toggle: () => void,
) {
  const billLabel = (bill: BillLabel) => text.billNumber!.replace("{n}", String(bill.number));
  const card = html`<div class="place" role="status" ?data-closed=${closed}>
    <wt-icon name="menu-map" size="lg" aria-hidden="true"></wt-icon>
    <div>
      <strong>${closed ? text.ordersClosed : place}</strong
      >${!closed && area ? html`<div>${area}</div>` : nothing}
    </div>
  </div>`;
  if (table?.bills.length && !table.movedAlone) {
    const bill = table.bill;
    return html`<div class="bill-list">
      ${
        bill
          ? html`<wt-choice-tile
              size="row"
              check-position="none"
              .label=${place!}
              .hint=${billLabel(bill)}
              @click=${toggle}
            >
              <wt-icon slot="leading" name="menu-map" size="lg" aria-hidden="true"></wt-icon>
              ${area ? html`<span slot="detail">${area}</span>` : nothing}
            </wt-choice-tile>`
          : card
      }
      ${
        !bill || choosing
          ? html`<h3>${text.whichBill}</h3>
              ${table.bills.map((item) => html`<wt-choice-tile size="row" check-position="none" chevron .label=${billLabel(item)} data-bill-id=${item.billId}>${item.name ? html`<span slot="detail">${item.name}</span>` : nothing}</wt-choice-tile>`)}`
          : nothing
      }
    </div>`;
  }
  return card;
}
