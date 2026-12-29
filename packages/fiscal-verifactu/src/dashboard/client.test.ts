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
