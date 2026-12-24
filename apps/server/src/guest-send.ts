import type { Transaction } from "@waitron/db";
import { isUuid } from "@waitron/shared";
import { invalid, object } from "./menu-request-fields.js";
import { runServiceCommand } from "./parties.js";

export function runTableSubmission<T>(
  tx: Transaction,
  pass: string,
  value: unknown,
  place: (body: Record<string, unknown>) => Promise<T>,
) {
  const body = object(value, "body");
  const { submissionId } = body;
  if (typeof submissionId !== "string" || !isUuid(submissionId) || /[A-F]/.test(submissionId))
    invalid("submissionId");
  // Nest the body so the staff command's revision exclusions cannot hide a changed request.
  return runServiceCommand(
    tx,
    { kind: "guest" },
    submissionId,
    "guest.table",
    { path: "/_order/api/orders", pass, body },
    () => place(body),
  );
}
