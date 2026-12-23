interface GuestTable {
  table: { name: string; area: string };
  bills: { billId: string }[];
  bill?: { billId: string };
}

export function followTable(visit: Promise<string | null>, show: (table?: GuestTable) => void) {
  const key = "guest-bill:" + location.pathname.split("/").at(-1);
  let ended = false;
  let latest = 0;
  return async (signal: AbortSignal) => {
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
      let response = await read(chosen);
      if (chosen && (response.status === 409 || response.status === 400)) response = await read();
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
      show(table);
    } catch {
      // A missed refresh leaves the selection intact for the next visible read.
    }
  };
}
