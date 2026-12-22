import { AppError } from "@waitron/shared";
import "./errors.js";
export const draftLifetime = 30 * 24 * 60 * 60_000;

export function checkedDescription(text: string, local = false): string {
  if (local && text === "") return "";
  const description = text.replaceAll("\r\n", "\n");
  const bytes = Buffer.from(description, "utf8");
  if (
    !description.trim() ||
    [...description].length > 2000 ||
    bytes.length > 8192 ||
    bytes.toString("utf8") !== description ||
    [...description].some((character) => {
      const code = character.charCodeAt(0);
      return (code < 32 && code !== 9 && code !== 10) || (code >= 127 && code <= 159);
    })
  )
    throw new AppError(local ? "problem_report.invalid" : "cloud.request_invalid", {});
  return description;
}
