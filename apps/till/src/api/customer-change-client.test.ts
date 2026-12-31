import { expect, it, vi } from "vitest";
import { TillApi } from "./client.js";

const response = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

it("reads Change customer on the encoded sale", async () => {
  const body = { customer: null, latestNumber: "F/7", offered: false, delivery: {} };
  const fetcher = vi.fn().mockResolvedValue(response(body));
  const signal = new AbortController().signal;
  expect(await new TillApi("", fetcher).readCustomerChange("sale/1", { signal })).toEqual(body);
  expect(fetcher).toHaveBeenCalledExactlyOnceWith("/api/transactions/sale%2F1/customer-change", {
    method: "GET",
    credentials: "include",
    signal,
  });
});

it("sends a change of customer as the box reads it", async () => {
  const answer = { kind: "details", corrective: { number: "R/1", customer: "Acme", sent: null } };
  const fetcher = vi.fn().mockResolvedValue(response(answer));
  const request = {
    submissionId: "7f0c3c1e-8a0f-4d55-9a57-0d2b8f6f4a10",
    recipient: { taxId: "B12345674", legalName: "Acme", address: "Calle 1", countryCode: "ES" },
    latestNumber: "F/7",
    correctiveDelivery: { medium: "print" as const, printerId: "pp-1", byDefault: true as const },
    override: { personId: "boss", pin: "1234" },
  };
  expect(await new TillApi("", fetcher).changeCustomer("sale/1", request)).toEqual(answer);
  expect(fetcher).toHaveBeenCalledExactlyOnceWith("/api/transactions/sale%2F1/customer-change", {
    method: "POST",
    signal: expect.any(AbortSignal),
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      submissionId: "7f0c3c1e-8a0f-4d55-9a57-0d2b8f6f4a10",
      recipient: { taxId: "B12345674", legalName: "Acme", address: "Calle 1", countryCode: "ES" },
      latestNumber: "F/7",
      correctiveDelivery: { medium: "print", printerId: "pp-1", byDefault: true },
      override: { personId: "boss", pin: "1234" },
    }),
  });
});
