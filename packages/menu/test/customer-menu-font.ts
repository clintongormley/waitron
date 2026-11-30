import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const menuFontBytes = readFileSync(
  new URL("../../../apps/customer-menu/src/assets/menu-noto-sans.woff2", import.meta.url),
);
export const menuFontHash = createHash("sha256").update(menuFontBytes).digest("hex");
export const menuFontName = "Menu Noto.woff2";
