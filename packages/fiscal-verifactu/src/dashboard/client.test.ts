import { describe, expect, it, vi } from "vitest";
import type { DashboardRequest } from "@waitron/dashboard-kit";
import { AeatCertificateClient, type InstallBody } from "./client.js";

describe("AeatCertificateClient", () => {
  it("read sends a passive GET", async () => {
    const answer = { filing: true, revision: null, timeZone: "Europe/Madrid", installed: null };
    const request = vi.fn<(...args: unknown[]) => Promise<never>>(async () => answer as never);
    const client = new AeatCertificateClient(request as unknown as DashboardRequest);

    await expect(client.read()).resolves.toBe(answer);
    expect(request).toHaveBeenCalledWith("/management-api/fiscal-certificate", "GET", undefined, {
      passive: true,
    });
  });

  it("install POSTs the body unchanged", async () => {
    const answer = { outcome: "installed", reason: "installed" };
    const request = vi.fn<(...args: unknown[]) => Promise<never>>(async () => answer as never);
    const client = new AeatCertificateClient(request as unknown as DashboardRequest);
    const body: InstallBody = {
      pfxBase64: "AAEC",
      passphrase: "secret",
      expectedRevision: "rev-1",
    };

    await expect(client.install(body)).resolves.toBe(answer);
    expect(request).toHaveBeenCalledWith("/management-api/fiscal-certificate", "POST", body);
    expect(request.mock.calls[0]![2]).toBe(body);
  });
});

it("reads the chosen file without installing it and lets Back cancel the request", async () => {
  const answer = { outcome: "refused", reason: "passphrase_wrong", field: "passphrase" };
  const request = vi.fn<DashboardRequest>().mockResolvedValue(answer);
  const client = new AeatCertificateClient(request as DashboardRequest);
  const { signal } = new AbortController();
  const file = { pfxBase64: "AAEC", passphrase: "secret" };
  await expect(client.readFile(file, signal)).resolves.toEqual(answer);
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/management-api/fiscal-certificate/read",
    "POST",
    file,
    { signal, timeLimitMs: 30_000, activity: "none" },
  );
});

it("checks proposed details with a chosen file or the installed certificate", async () => {
  const request = vi
    .fn<DashboardRequest>()
    .mockResolvedValueOnce({ reason: "valid", nameBound: true })
    .mockResolvedValueOnce({ reason: "tax_id_unknown", field: "taxId" });
  const client = new AeatCertificateClient(request as DashboardRequest);
  const { signal } = new AbortController();
  const details = { legalName: "Sunny Deli", taxId: "B12345674" };
  const file = { pfxBase64: "AAEC", passphrase: "secret" };
  await expect(client.check(details, file, signal)).resolves.toEqual({
    reason: "valid",
    nameBound: true,
  });
  await expect(client.check(details, undefined, signal)).resolves.toEqual({
    reason: "tax_id_unknown",
    field: "taxId",
  });
  const options = { signal, timeLimitMs: 90_000, activity: "none" };
  expect(request.mock.calls).toStrictEqual([
    ["/management-api/fiscal-certificate/check", "POST", { ...details, ...file }, options],
    ["/management-api/fiscal-certificate/check", "POST", details, options],
  ]);
});
