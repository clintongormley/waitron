import { expect, it } from "vitest";
import { wipeRefusal } from "./start-again-wipe.js";

it.each([
  ...(["setup-finished", "kept-records"] as const).map((cause) => ({
    name: cause,
    error: { code: "setup.start_again_refused", params: { cause }, status: 409 },
    cause,
  })),
  { name: "setup.not_ready", error: { code: "setup.not_ready" }, cause: "unavailable" },
  ...(["may-have-filed", "unexpected", "too-large", "unreadable"] as const).map((cause) => ({
    name: `the box's setup.not_ready for ${cause}`,
    error: { code: "setup.not_ready", params: { cause }, status: 503 },
    cause,
  })),
  {
    name: "the box's setup.not_ready with no cause",
    error: { code: "setup.not_ready", params: {}, status: 503 },
    cause: "fault",
  },
  {
    name: "the box's setup.not_ready with an unknown cause",
    error: { code: "setup.not_ready", params: { cause: "something-new" }, status: 503 },
    cause: "fault",
  },
  { name: "setup.owner_required", error: { code: "setup.owner_required" }, cause: "unavailable" },
  {
    name: "setup.connection_insecure",
    error: { code: "setup.connection_insecure", params: {}, status: 403 },
    cause: "insecure",
  },
  {
    name: "an unknown refusal cause",
    error: { code: "setup.start_again_refused", params: { cause: "x" } },
    cause: undefined,
  },
  { name: "another code", error: { code: "setup.attempt_conflict" }, cause: undefined },
  { name: "storage.disk_full", error: { code: "storage.disk_full" }, cause: undefined },
  { name: "a thrown Error", error: new Error("no"), cause: undefined },
  { name: "null", error: null, cause: undefined },
])("wipeRefusal names $name as $cause", ({ error, cause }) => {
  expect(wipeRefusal(error)).toBe(cause);
});
