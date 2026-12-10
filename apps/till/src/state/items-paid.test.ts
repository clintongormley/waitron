import { expect, it, vi } from "vitest";
import { balanceOf, bill120 } from "../../test/bill-pay-app.js";
import { TillApi } from "../api/client.js";
import { readItemsSource } from "./items-paid.js";

it.each([false, true])(
  "leaves nothing due on a bill paid between its amount and its lines being read (counter: %s)",
  async (counter) => {
    const api = new TillApi();
    vi.spyOn(api, "getBillBalance").mockResolvedValue(balanceOf({ outstanding: "10.00" }));
    vi.spyOn(api, "retrievePlacedOrder").mockRejectedValue({ code: "working_order.not_open" });
    const lines = vi.spyOn(api, "getTabLines");
    const listed = { lines: bill120, revision: 1, receiptTradingName: null };

    lines.mockResolvedValueOnce(listed);
    expect(await readItemsSource(api, "wo-4", counter)).toEqual({ due: "10.00", lines: bill120 });
    lines.mockResolvedValueOnce({ ...listed, settled: true });
    expect(await readItemsSource(api, "wo-4", counter)).toEqual({ due: null, lines: [] });
  },
);
