const RESERVED_PREFIXES = new Set([
  "api",
  "management-api",
  "setup-api",
  "setup-assets",
  "recovery-api",
  "print-api",
  "webhooks",
  "health",
  "help",
  "legal",
  "media",
  "public",
  "handover",
  "carry-on",
  "restore-clock",
  "setup",
  "app",
  // Retired device addresses must stay out of the dashboard fallback.
  "pos",
  "till",
  "assets",
]);

/** Classifies local dashboard pages; it grants no API access. */
export function isDashboardPath(path: string): boolean {
  if (
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("\\") ||
    [...path].some((character) => character.charCodeAt(0) <= 0x20)
  )
    return false;
  const pathname = new URL(path, "https://waitron.invalid").pathname;
  if (/%5c|%00/i.test(pathname)) return false;
  const parts = pathname.split("/");
  const first = parts[1]!;
  const searchable = first === "orders" || first === "activity-log";
  for (const [i, part] of parts.entries()) {
    if (searchable && i % 2 === 1 && parts[i - 1] === "q") continue;
    if (/%2f/i.test(part)) return false;
  }
  return !first.includes(".") && !RESERVED_PREFIXES.has(first);
}

export function isDashboardAssetPath(path: string): boolean {
  return (
    path.startsWith("/assets/") ||
    [
      "/favicon.ico",
      "/favicon.svg",
      "/apple-touch-icon.png",
      "/icon-192.png",
      "/icon-512.png",
    ].includes(path)
  );
}
