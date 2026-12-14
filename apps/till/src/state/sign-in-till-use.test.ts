import { expect, it, vi } from "vitest";
import { diag } from "../diagnostics.js";
import { SignInTillUse } from "./sign-in-till-use.js";

const failed = (fields: Record<string, string>) =>
  expect.objectContaining({ level: "warn", event: "till_use.request_failed", fields });

it.each<[unknown, Record<string, string>]>([
  [{ code: "session.required", status: 401 }, { code: "session.required" }],
  [new TypeError("Failed to fetch"), { errorType: "TypeError" }],
  [null, { errorType: "Unknown" }],
])("logs a refused till-use request (%o) and throws nothing", async (refusal, fields) => {
  const noteTillUse = vi.fn().mockRejectedValue(refusal);
  new SignInTillUse(() => ({ noteTillUse })).record();
  expect(noteTillUse).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(diag.snapshot()).toContainEqual(failed(fields)));
});

it("records a held-back sign-in once, and nothing once dropped", () => {
  const noteTillUse = vi.fn().mockResolvedValue(undefined);
  const tillUse = new SignInTillUse(() => ({ noteTillUse }));
  tillUse.release();
  expect(noteTillUse).not.toHaveBeenCalled();
  tillUse.hold(true);
  tillUse.release();
  tillUse.release();
  expect(noteTillUse).toHaveBeenCalledTimes(1);
  tillUse.hold(true);
  tillUse.drop();
  tillUse.release();
  expect(noteTillUse).toHaveBeenCalledTimes(1);
});
