import { invalidRequest } from "./setup-request-fields.js";

export function isLiveCopyId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

export function cloudReviewPointId(value: unknown): string {
  return isLiveCopyId(value) ? value : cloudRestorePointId(value);
}

export function cloudRestorePointId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)
  )
    invalidRequest("pointId");
  return value;
}
