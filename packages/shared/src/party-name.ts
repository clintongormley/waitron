import { AppError } from "./errors.js";

export const TABLE_SEPARATOR = ", ";
export const PARTY_NAME_MAX = 40;

export function partyTablesName(
  labels: readonly string[],
  separator: string = TABLE_SEPARATOR,
): string {
  return labels.join(separator);
}

export function partyDisplayName(name: string | null, labels: readonly string[]): string {
  return name ?? partyTablesName(labels);
}

export function partyReceiptLabel(name: string | null, labels: readonly string[]): string {
  const tables = partyTablesName(labels);
  return name === null ? tables : `${name} · ${tables}`;
}

export function normalisePartyName(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = typeof value === "string" ? value.trim() : null;
  if (trimmed === null || trimmed.length > PARTY_NAME_MAX) {
    throw new AppError("management.request_invalid", { field: "name" });
  }
  return trimmed === "" ? null : trimmed;
}
