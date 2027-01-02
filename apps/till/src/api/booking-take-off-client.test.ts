import { expect, it, vi } from "vitest";
import { TillApi } from "./client.js";

const response = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

const bodyOf = (fetcher: ReturnType<typeof vi.fn>) =>
  JSON.parse(fetcher.mock.calls[0]![1].body as string) as unknown;

it("puts a booking's payment on the bill, naming only that payment", async () => {
  const fetcher = vi.fn().mockResolvedValue(response({}));
  await new TillApi("", fetcher).takeOffBookingPayment("wo-4", "sale-f3");
  expect(fetcher.mock.calls[0]![0]).toBe("/api/working-orders/wo-4/booking-payments");
  expect(bodyOf(fetcher)).toEqual({ advanceSaleId: "sale-f3" });
});
