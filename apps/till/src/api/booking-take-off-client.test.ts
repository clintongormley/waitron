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

it("keeps the difference with keepDifference, the amount shown staying and, when given, the holder's PIN", async () => {
  const fetcher = vi.fn().mockResolvedValue(response({}));
  await new TillApi("", fetcher).takeOffBookingPayment("wo-4", "sub-1", "sale-f3", {
    expectedKept: "200.00",
  });
  expect(bodyOf(fetcher)).toEqual({
    submissionId: "sub-1",
    advanceSaleId: "sale-f3",
    keepDifference: true,
    expectedKept: "200.00",
  });

  const signed = vi.fn().mockResolvedValue(response({}));
  await new TillApi("", signed).takeOffBookingPayment("wo-4", "sub-2", "sale-f3", {
    override: { personId: "boss", pin: "1234" },
    expectedKept: "200.00",
  });
  expect(bodyOf(signed)).toEqual({
    submissionId: "sub-2",
    advanceSaleId: "sale-f3",
    keepDifference: true,
    override: { personId: "boss", pin: "1234" },
    expectedKept: "200.00",
  });
});

it("refunds the difference the way chosen, with no keepDifference", async () => {
  const fetcher = vi.fn().mockResolvedValue(response({}));
  const refund = { expectedKept: "4.00", refundDifference: "cash" } as const;
  await new TillApi("", fetcher).takeOffBookingPayment("wo-4", "sub-1", "sale-f3", refund);
  expect(bodyOf(fetcher)).toEqual({
    ...{ submissionId: "sub-1", advanceSaleId: "sale-f3" },
    ...refund,
  });
});
