import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export function customerMenuTestFont() {
  const bytes = readFileSync(
    new URL("../../../customer-menu/src/assets/menu-noto-sans.woff2", import.meta.url),
  );
  return {
    name: "Menu Noto.woff2",
    hash: createHash("sha256").update(bytes).digest("hex"),
    bytes,
  };
}
