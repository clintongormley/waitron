import { expect, it, vi } from "vitest";
import { balanceOf, bill120 } from "../../test/bill-pay-app.js";
import { TillApi } from "../api/client.js";
import { readItemsSource } from "./items-paid.js";

it.each([false, true])(
  "leaves nothing due on a bill paid between its amount and its lines being read (counter: %s)",
  async (counter) => {
    const api = new TillApi();
    vi.spyOn(api, "getBillBalance").mockResolvedValue(balanceOf({ outstanding: "120.00" }));
    vi.spyOn(api, "retrievePlacedOrder").mockRejectedValue({ code: "working_order.not_open" });
    const lines = vi.spyOn(api, "getTabLines");
    const listed = { lines: bill120, revision: 1, receiptTradingName: null };

    lines.mockResolvedValueOnce(listed);
    expect(await readItemsSource(api, "wo-4", counter)).toEqual({ due: "120.00", lines: bill120 });
    lines.mockResolvedValueOnce({ ...listed, settled: true });
    expect(await readItemsSource(api, "wo-4", counter)).toEqual({ due: null, lines: [] });
  },
);

it("retries a discounted Counter bill when the order is missing or newer than the lines", async () => {
  const api = new TillApi();
  vi.spyOn(api, "getBillBalance").mockResolvedValue(
    balanceOf({ total: "108.00", outstanding: "108.00" }),
  );
  vi.spyOn(api, "getTabLines").mockResolvedValue({
    lines: bill120,
    revision: 0,
    receiptTradingName: null,
  });
  vi.spyOn(api, "retrievePlacedOrder")
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({
      revision: 1,
      discounts: [{ takes: "12.00", holds: "yes" }],
    } as Awaited<ReturnType<TillApi["retrievePlacedOrder"]>>);
  expect(await readItemsSource(api, "wo-4", true)).toBeNull();
  expect(await readItemsSource(api, "wo-4", true)).toBeNull();
});

it.each([false, true])(
  "offers Retry when payments cannot explain the balance (Counter %s)",
  async (counter) => {
    const api = new TillApi();
    vi.spyOn(api, "getBillBalance").mockResolvedValue(balanceOf({ outstanding: "119.99" }));
    vi.spyOn(api, "getTabLines").mockResolvedValue({
      lines: bill120,
      revision: 1,
      receiptTradingName: null,
    });
    vi.spyOn(api, "retrievePlacedOrder").mockRejectedValue(new Error());
    expect(await readItemsSource(api, "wo-4", counter)).toBeNull();
  },
);
