import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export { GUIDE_LANGUAGES } from "@waitron/shared";
export const GUIDE_PAGES = [
  "products",
  "modules",
  "modifiers",
  "content-and-images",
  "kitchen-service",
  "appearance",
  "aeat-certificate",
  "table-service",
  "staff",
  "data-protection",
  "purchases",
  "invoices",
  "sales",
  "till-notices",
  "box-status",
  "fiscal-filing",
  "backup-recovery",
  "another-box",
  "backups",
  "time-zone",
  "opening-hours",
  "servers",
  "going-live",
  "printers",
  "devices",
  "card-readers",
  "email",
  "about",
] as const;

export function guideRoot(): string {
  return fileURLToPath(new URL("./guide/", import.meta.url));
}

export function readGuide(root: string, lang: string, page: string): string | undefined {
  try {
    return readFileSync(join(root, lang, `${page}.md`), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}
