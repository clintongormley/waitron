import { requireNullableString } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import "./errors.js";

/**
 * A line's free-text kitchen note, trimmed, or `null` for none. The body is JSON, so a non-string is
 * screened out before it can reach `.trim()` as a TypeError.
 */
export function screenNote(value: unknown): string | null {
  const NOTE_LIMIT = 200;
  const screened = value === undefined ? null : requireNullableString(value, "note");
  const trimmed = screened?.trim() ?? "";
  if (trimmed.length > NOTE_LIMIT) {
    throw new AppError("working_order.note_too_long", {
      length: trimmed.length,
      limit: NOTE_LIMIT,
    });
  }
  return trimmed.length === 0 ? null : trimmed;
}
