import { expect, it, vi } from "vitest";
import { TillApi } from "./client.js";

const response = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

const bodyOf = (fetcher: ReturnType<typeof vi.fn>) =>
  JSON.parse(fetcher.mock.calls[0]![1].body as string) as unknown;

it("takes a booking's payment off the bill with no keepDifference", async () => {
  const fetcher = vi.fn().mockResolvedValue(response({}));
  await new TillApi("", fetcher).takeOffBookingPayment("wo-4", "sub-1", "sale-f3");
  expect(fetcher.mock.calls[0]![0]).toBe("/api/working-orders/wo-4/booking-payments");
  expect(bodyOf(fetcher)).toEqual({ submissionId: "sub-1", advanceSaleId: "sale-f3" });
});
