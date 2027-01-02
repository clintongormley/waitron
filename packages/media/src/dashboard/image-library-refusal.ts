import { codeOf } from "@waitron/dashboard-kit";

const PHOTO_REFUSALS = new Set([
  "image.too_large",
  "image.invalid_file",
  "image.too_many_pixels",
  "media.unsupported_type",
]);

/** The editor field a refused save names — `file` or `name-<language>` — or `_form` for none. */
export function refusalField(error: unknown): string {
  const code = codeOf(error);
  if (PHOTO_REFUSALS.has(code)) return "file";
  const language = (error as { params?: { language?: unknown } }).params?.language;
  if (
    (code === "image.translation_required" || code === "image.invalid_metadata") &&
    typeof language === "string"
  )
    return `name-${language}`;
  return "_form";
}
