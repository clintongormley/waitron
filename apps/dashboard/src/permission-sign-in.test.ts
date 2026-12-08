import { afterEach, describe, expect, it, vi } from "vitest";
import type { DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import { refusedPermission, signInFor } from "./permission-sign-in.js";

const continuationAnswering = (outcome: "signed-in" | "stopped") => {
  const signIn = vi.fn<DashboardPermissionContinuation["signIn"]>(async () => outcome);
  return { signIn, continuation: { signIn } as unknown as DashboardPermissionContinuation };
};

describe("signInFor", () => {
  const host = document.createElement("div");
  afterEach(() => host.remove());

  it("answers true once the person signs in while the asking element is on the page", async () => {
    document.body.append(host);
    const { signIn, continuation } = continuationAnswering("signed-in");

    await expect(signInFor(continuation, "sale.refund", host)).resolves.toBe(true);
    expect(signIn).toHaveBeenCalledExactlyOnceWith({
      permission: "sale.refund",
      signal: expect.any(AbortSignal),
    });
  });

  it("answers false when the asking element left the page before the sign-in finished", async () => {
    const { signIn, continuation } = continuationAnswering("signed-in");
    document.body.append(host);
    signIn.mockImplementationOnce(async () => {
      host.remove();
      return "signed-in";
    });

    await expect(signInFor(continuation, "sale.refund", host)).resolves.toBe(false);
  });

  it("never stops the shell's sign-in when the asking element leaves the page", async () => {
    document.body.append(host);
    let signal: AbortSignal | undefined;
    const { signIn, continuation } = continuationAnswering("signed-in");
    signIn.mockImplementationOnce(async (args) => {
      signal = args.signal;
      host.remove();
      return "signed-in";
    });

    await signInFor(continuation, "sale.refund", host);
    expect(signal!.aborted).toBe(false);
  });

  it("answers false when the person stops", async () => {
    document.body.append(host);
    const { continuation } = continuationAnswering("stopped");

    await expect(signInFor(continuation, "sale.refund", host)).resolves.toBe(false);
  });
});

describe("refusedPermission", () => {
  it("names the permission a not-permitted refusal names", () => {
    expect(
      refusedPermission({
        code: "authorization.not_permitted",
        params: { permission: "sale.refund" },
      }),
    ).toBe("sale.refund");
  });

  it("names none for another refusal, or a not-permitted one naming none", () => {
    expect(refusedPermission({ code: "bill.refund_not_stuck", params: { permission: "x" } })).toBe(
      undefined,
    );
    expect(refusedPermission({ code: "authorization.not_permitted" })).toBe(undefined);
    expect(refusedPermission(null)).toBe(undefined);
  });
});
