import { afterEach, expect, it, vi } from "vitest";
import type { DashboardRequest } from "@waitron/dashboard-kit";
import { VenueApi } from "./venue-api.js";

const details = {
  legalName: "Sunny Deli",
  taxId: "B12345674",
  expected: { legalName: "Old Deli", taxId: "A12345674" },
};
const collision = { code: "sif.identity_change_waiting", params: { reason: "minute_in_use" } };

afterEach(() => {
  vi.useRealTimers();
});

it("saves the details and replacement together, retrying the same change at the next minute", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-29T09:00:57Z"));
  const body = {
    ...details,
    certificate: { pfxBase64: "AAEC", passphrase: "secret", expectedRevision: "rev-1" },
  };
  const answer = { model: { legalName: "Sunny Deli" } };
  const request = vi
    .fn<DashboardRequest>()
    .mockRejectedValueOnce(collision)
    .mockResolvedValueOnce(answer);
  const { signal } = new AbortController();
  const saved = new VenueApi(request as DashboardRequest).saveTaxDetails(body, signal);
  await vi.advanceTimersByTimeAsync(2999);
  expect(request).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await expect(saved).resolves.toEqual(answer);
  const put = [
    "/management-api/venue-details/tax-details",
    "PUT",
    body,
    { signal, timeLimitMs: 30_000, activity: "none" },
  ];
  expect(request.mock.calls).toEqual([put, put]);
});

it("cancels the minute wait without sending the tax ID again", async () => {
  vi.useFakeTimers();
  const request = vi.fn<DashboardRequest>().mockRejectedValue(collision);
  const controller = new AbortController();
  const saved = new VenueApi(request as DashboardRequest).saveTaxDetails(
    details,
    controller.signal,
  );
  await vi.advanceTimersByTimeAsync(0);
  expect(vi.getTimerCount()).toBe(1);
  controller.abort();
  const error = await saved.catch((reason: unknown) => reason);
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(180_000);
  expect(request).toHaveBeenCalledTimes(1);
  expect(error).toMatchObject({ name: "AbortError" });
  expect(request.mock.calls[0]![2]).toStrictEqual(details);
});
