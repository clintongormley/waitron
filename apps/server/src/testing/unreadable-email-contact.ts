import { onTestFinished, vi } from "vitest";
import { VENUE_SERVICE } from "../modules.js";

/** Makes the read of the address the box emails receipts from throw until the case ends; how many
 * did. Any other reader of a retained department receipt meets the same fault. */
export function failEmailContactReads(): () => number {
  const spy = vi
    .spyOn(VENUE_SERVICE, "readRetainedDepartmentReceipt")
    .mockImplementation(() => Promise.reject(new Error("contact unreadable")));
  onTestFinished(() => spy.mockRestore());
  return () => spy.mock.calls.length;
}
