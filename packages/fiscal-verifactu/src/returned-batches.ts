import type { CanonicalValue } from "@waitron/membership";
import { AppError } from "@waitron/shared";
import type { ReturnedOriginals } from "./handover-return.js";

export function readReturnedBatch(raw: CanonicalValue): ReturnedOriginals {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new AppError("fiscal.return_invalid", { reason: "malformed batch" });
  const data = raw as Record<string, CanonicalValue>;
  const keys = [
    "records",
    "sales",
    "devices",
    "staff",
    "departments",
    "deliveries",
    "tenders",
    "refunds",
    "captures",
    "orders",
    "settlements",
    "voids",
    "reissues",
  ];
  if (
    Object.keys(data).some((key) => !keys.includes(key)) ||
    keys.some((key) => {
      const rows = data[key];
      return (
        !Array.isArray(rows) ||
        rows.some(
          (row) =>
            !row ||
            typeof row !== "object" ||
            Array.isArray(row) ||
            Object.values(row).some(
              (value) => value !== null && typeof value !== "string" && typeof value !== "number",
            ),
        )
      );
    })
  )
    throw new AppError("fiscal.return_invalid", { reason: "malformed batch" });
  return data as unknown as ReturnedOriginals;
}
